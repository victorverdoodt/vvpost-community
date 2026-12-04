import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { runAdapterRequest, type AdapterRequestContext } from '../flows/adapter-request'
import { t } from '../i18n'
import type { PiiType } from '../pii'
import { sensitiveColumn } from './gate'
import type { HttpError } from '../types'

/**
 * O schema de um banco (tabelas, colunas, chaves), lido do catálogo do próprio banco e guardado no
 * Git em `databases/<conector>.schema.json`: a documentação cita a tabela ou o diagrama inteiro
 * ({{> schema ...}}) sem abrir conexão, e a mudança de schema aparece no diff. Só estrutura, nunca
 * dado de linha.
 */

export interface SchemaColumn {
  name: string
  type: string
  nullable: boolean
  default?: string
  comment?: string
  /** Dado pessoal pelo nome da coluna (cpf, email...): o valor sai mascarado em todo resultado. */
  pii?: PiiType
}

export interface SchemaForeignKey {
  name: string
  columns: string[]
  references: { schema: string; table: string; columns: string[] }
}

export interface SchemaTable {
  schema: string
  name: string
  kind: 'table' | 'view'
  comment?: string
  columns: SchemaColumn[]
  primaryKey?: string[]
  unique?: string[][]
  foreignKeys?: SchemaForeignKey[]
}

export interface DatabaseSchema {
  connectorId: string
  engine: string
  /** O ambiente de onde o schema foi lido. */
  environmentId?: string
  readAt: string
  /** A última migration aplicada, pela tabela de controle da ferramenta (EF Core, Knex, Rails, Prisma, Alembic). */
  lastMigration?: string
  tables: SchemaTable[]
}

/** O arquivo do schema no workspace. */
export function schemaFile(connectorId: string): string {
  // i18n-ignore-next-line: caminho de arquivo
  return `databases/${connectorId}.schema.json`
}

/**
 * Pelo pg_catalog: o nome da coluna de cada resultado é curto de propósito, para a máscara de dado
 * pessoal (pelo nome da coluna) não confundir um metadado com um CPF.
 */
// i18n-ignore-next-line: SQL do catálogo do Postgres
const PG_COLUMNS = `select n.nspname as s, c.relname as t, c.relkind as k, a.attname as c, format_type(a.atttypid, a.atttypmod) as ty,
  not a.attnotnull as nl, pg_get_expr(ad.adbin, ad.adrelid) as df, obj_description(c.oid, 'pg_class') as tc, col_description(c.oid, a.attnum) as cc
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
left join pg_attrdef ad on ad.adrelid = c.oid and ad.adnum = a.attnum
where c.relkind in ('r', 'p', 'v', 'm', 'f')
  and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_toast%' and n.nspname not like 'pg\\_temp%'
  and not c.relispartition
order by n.nspname, c.relname, a.attnum`

// i18n-ignore-next-line: SQL do catálogo do Postgres
const PG_KEYS = `select n.nspname as s, c.relname as t, k.contype as ct, k.conname as nm,
  to_json(array(select a.attname from unnest(k.conkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n order by u.i)) as cs,
  rn.nspname as rs, rc.relname as rt,
  to_json(array(select a.attname from unnest(k.confkey) with ordinality u(n, i) join pg_attribute a on a.attrelid = k.confrelid and a.attnum = u.n order by u.i)) as rc
from pg_constraint k
join pg_class c on c.oid = k.conrelid
join pg_namespace n on n.oid = c.relnamespace
left join pg_class rc on rc.oid = k.confrelid
left join pg_namespace rn on rn.oid = rc.relnamespace
where k.contype in ('p', 'f', 'u') and n.nspname not in ('pg_catalog', 'information_schema') and not c.relispartition
order by n.nspname, c.relname, k.contype, k.conname`

/** Pelo information_schema do MySQL e do MariaDB, no banco da conexão, com os mesmos nomes curtos. */
// i18n-ignore-next-line: SQL do catálogo do MySQL
const MY_COLUMNS = `select c.table_schema as s, c.table_name as t, case when t.table_type = 'VIEW' then 'v' else 'r' end as k, c.column_name as c,
  c.column_type as ty, c.is_nullable = 'YES' as nl, c.column_default as df, t.table_comment as tc, c.column_comment as cc
from information_schema.columns c
join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
where c.table_schema = database()
order by c.table_schema, c.table_name, c.ordinal_position`

/** Uma linha por coluna de cada chave; o host junta as colunas na ordem. */
// i18n-ignore-next-line: SQL do catálogo do MySQL
const MY_KEYS = `select k.table_schema as s, k.table_name as t,
  case tc.constraint_type when 'PRIMARY KEY' then 'p' when 'UNIQUE' then 'u' else 'f' end as ct, k.constraint_name as nm,
  k.column_name as c, k.referenced_table_schema as rs, k.referenced_table_name as rt, k.referenced_column_name as r
from information_schema.key_column_usage k
join information_schema.table_constraints tc
  on tc.constraint_schema = k.constraint_schema and tc.table_schema = k.table_schema and tc.table_name = k.table_name and tc.constraint_name = k.constraint_name
where k.table_schema = database() and tc.constraint_type in ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY')
order by k.table_schema, k.table_name, ct, k.constraint_name, k.ordinal_position`

/** As linhas por coluna do MY_KEYS no formato do PG_KEYS (cs e rc com as colunas da chave). */
function groupKeys(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  const out = new Map<string, Record<string, unknown> & { cs: string[]; rc: string[] }>()
  for (const r of rows) {
    const id = `${r['s']}\u0000${r['t']}\u0000${r['ct']}\u0000${r['nm']}`
    let key = out.get(id)
    if (!key) {
      key = { s: r['s'], t: r['t'], ct: r['ct'], nm: r['nm'], rs: r['rs'], rt: r['rt'], cs: [], rc: [] }
      out.set(id, key)
    }
    key.cs.push(String(r['c']))
    if (r['r'] !== null && r['r'] !== undefined) key.rc.push(String(r['r']))
  }
  return [...out.values()]
}

/** Pelo sys do SQL Server, no banco da conexão; o tipo com o tamanho como o banco escreve (nvarchar(50)). */
// i18n-ignore-next-line: SQL do catálogo do SQL Server
const MS_COLUMNS = `select s.name as s, o.name as t, case when o.type = 'V' then 'v' else 'r' end as k, c.name as c,
  type_name(c.user_type_id) + case
    when type_name(c.user_type_id) in ('varchar', 'char', 'varbinary', 'binary') then '(' + case when c.max_length = -1 then 'max' else cast(c.max_length as varchar(10)) end + ')'
    when type_name(c.user_type_id) in ('nvarchar', 'nchar') then '(' + case when c.max_length = -1 then 'max' else cast(c.max_length / 2 as varchar(10)) end + ')'
    when type_name(c.user_type_id) in ('decimal', 'numeric') then '(' + cast(c.precision as varchar(10)) + ',' + cast(c.scale as varchar(10)) + ')'
    when type_name(c.user_type_id) in ('datetime2', 'time', 'datetimeoffset') then '(' + cast(c.scale as varchar(10)) + ')'
    else '' end as ty,
  c.is_nullable as nl, object_definition(c.default_object_id) as df,
  cast(tp.value as nvarchar(4000)) as tc, cast(cp.value as nvarchar(4000)) as cc
from sys.objects o
join sys.schemas s on s.schema_id = o.schema_id
join sys.columns c on c.object_id = o.object_id
left join sys.extended_properties tp on tp.class = 1 and tp.major_id = o.object_id and tp.minor_id = 0 and tp.name = 'MS_Description'
left join sys.extended_properties cp on cp.class = 1 and cp.major_id = o.object_id and cp.minor_id = c.column_id and cp.name = 'MS_Description'
where o.type in ('U', 'V') and o.is_ms_shipped = 0
order by s.name, o.name, c.column_id`

/** Uma linha por coluna de cada chave, como o MY_KEYS. */
// i18n-ignore-next-line: SQL do catálogo do SQL Server
const MS_KEYS = `select s.name as s, o.name as t, case when i.is_primary_key = 1 then 'p' else 'u' end as ct, i.name as nm,
  c.name as c, null as rs, null as rt, null as r, ic.key_ordinal as n
from sys.indexes i
join sys.objects o on o.object_id = i.object_id
join sys.schemas s on s.schema_id = o.schema_id
join sys.index_columns ic on ic.object_id = i.object_id and ic.index_id = i.index_id and ic.key_ordinal > 0
join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
where (i.is_primary_key = 1 or i.is_unique_constraint = 1) and o.is_ms_shipped = 0
union all
select s.name, o.name, 'f', fk.name, c.name, rs.name, ro.name, rc.name, fkc.constraint_column_id
from sys.foreign_keys fk
join sys.objects o on o.object_id = fk.parent_object_id
join sys.schemas s on s.schema_id = o.schema_id
join sys.foreign_key_columns fkc on fkc.constraint_object_id = fk.object_id
join sys.columns c on c.object_id = fkc.parent_object_id and c.column_id = fkc.parent_column_id
join sys.objects ro on ro.object_id = fk.referenced_object_id
join sys.schemas rs on rs.schema_id = ro.schema_id
join sys.columns rc on rc.object_id = fkc.referenced_object_id and rc.column_id = fkc.referenced_column_id
order by 1, 2, 3, 4, 9`

/**
 * Pelo ALL_* do Oracle, no schema corrente da sessão; o tipo como o banco escreve (varchar2(80), number(10,2)),
 * em minúsculas como nos outros bancos. Os apelidos vão entre aspas porque o Oracle devolve o resto em maiúsculas.
 */
// i18n-ignore-next-line: SQL do catálogo do Oracle
const ORA_COLUMNS = `select c.owner as "s", c.table_name as "t", case when o.object_type = 'VIEW' then 'v' else 'r' end as "k", c.column_name as "c",
  lower(case
    when c.data_type in ('VARCHAR2', 'NVARCHAR2', 'CHAR', 'NCHAR') then c.data_type || '(' || c.char_length || ')'
    when c.data_type = 'RAW' then 'raw(' || c.data_length || ')'
    when c.data_type = 'NUMBER' and c.data_precision is not null and nvl(c.data_scale, 0) = 0 then 'number(' || c.data_precision || ')'
    when c.data_type = 'NUMBER' and c.data_precision is not null then 'number(' || c.data_precision || ',' || c.data_scale || ')'
    else c.data_type end) as "ty",
  case when c.nullable = 'Y' then 1 else 0 end as "nl", c.data_default as "df", tc.comments as "tc", cc.comments as "cc"
from all_tab_columns c
join all_objects o on o.owner = c.owner and o.object_name = c.table_name and o.object_type in ('TABLE', 'VIEW')
left join all_tab_comments tc on tc.owner = c.owner and tc.table_name = c.table_name
left join all_col_comments cc on cc.owner = c.owner and cc.table_name = c.table_name and cc.column_name = c.column_name
where c.owner = sys_context('USERENV', 'CURRENT_SCHEMA') and c.table_name not like 'BIN$%'
order by c.owner, c.table_name, c.column_id`

/** Uma linha por coluna de cada chave, como o MY_KEYS. */
// i18n-ignore-next-line: SQL do catálogo do Oracle
const ORA_KEYS = `select k.owner as "s", k.table_name as "t", case k.constraint_type when 'P' then 'p' when 'U' then 'u' else 'f' end as "ct",
  k.constraint_name as "nm", kc.column_name as "c", rk.owner as "rs", rk.table_name as "rt", rc.column_name as "r", kc.position as "n"
from all_constraints k
join all_cons_columns kc on kc.owner = k.owner and kc.constraint_name = k.constraint_name and kc.table_name = k.table_name
left join all_constraints rk on rk.owner = k.r_owner and rk.constraint_name = k.r_constraint_name
left join all_cons_columns rc on rc.owner = rk.owner and rc.constraint_name = rk.constraint_name and rc.position = kc.position
where k.owner = sys_context('USERENV', 'CURRENT_SCHEMA') and k.constraint_type in ('P', 'U', 'R') and k.table_name not like 'BIN$%'
order by 1, 2, 3, 4, 9`

/** O SQL do catálogo de cada banco que o VVPost sabe ler. */
interface Catalog {
  columns: string
  keys: string
  group?: (rows: Record<string, unknown>[]) => Record<string, unknown>[]
  type?: (type: string) => string
  quote: (name: string) => string
  /** A maior linha da tabela de controle das migrations, no SQL do banco. */
  latest?: (column: string, table: string) => string
}

const CATALOGS: Readonly<Record<string, Catalog>> = {
  postgres: { columns: PG_COLUMNS, keys: PG_KEYS, quote: (name) => `"${name.replace(/"/g, '""')}"` },
  mysql: {
    columns: MY_COLUMNS,
    keys: MY_KEYS,
    group: groupKeys,
    // A largura de exibição dos inteiros (int(11) do MariaDB e do MySQL antigo) não muda o tipo: sai, para o
    // schema ser o mesmo nos dois; tinyint(1) fica, porque é o booleano.
    type: (type) => (/^tinyint\(1\)/.test(type) ? type : type.replace(/^(tinyint|smallint|mediumint|int|bigint)\(\d+\)/, '$1')),
    quote: (name) => `\`${name.replace(/`/g, '``')}\``
  },
  sqlserver: {
    columns: MS_COLUMNS,
    keys: MS_KEYS,
    group: groupKeys,
    quote: (name) => `[${name.replace(/]/g, ']]')}]`,
    // i18n-ignore-next-line: SQL da tabela de controle das migrations
    latest: (column, table) => `select top 1 ${column} as m from ${table} order by 1 desc`
  },
  oracle: {
    columns: ORA_COLUMNS,
    keys: ORA_KEYS,
    group: groupKeys,
    quote: (name) => `"${name.replace(/"/g, '""')}"`,
    // i18n-ignore-next-line: SQL da tabela de controle das migrations
    latest: (column, table) => `select ${column} as "m" from ${table} order by 1 desc fetch first 1 rows only`
  }
}

export type IntrospectResult = { ok: true; schema: DatabaseSchema } | { ok: false; error: HttpError }

/** Lê o schema do banco do conector pelo driver (só leitura, pelo gate, sem o limite de linhas). */
export async function introspectDatabase(
  input: { adapter: string; connectorId: string; environmentId?: string },
  ctx: AdapterRequestContext,
  now: () => Date = () => new Date()
): Promise<IntrospectResult> {
  const catalog = CATALOGS[input.adapter]
  if (!catalog && input.adapter !== 'mongodb') {
    return { ok: false, error: { code: 'PLUGIN_UNAVAILABLE', message: t('ler o schema ainda não vale para o banco "{adapter}"', { adapter: input.adapter }) } as HttpError }
  }
  const read = async (sql: string): Promise<{ ok: true; rows: Record<string, unknown>[] } | { ok: false; error: HttpError }> => {
    let names: string[] = []
    const rows: Record<string, unknown>[] = []
    const r = await runAdapterRequest(
      {
        id: 'schema',
        adapter: input.adapter,
        connectorId: input.connectorId,
        ...(input.environmentId && { environmentId: input.environmentId }),
        config: { sql },
        catalog: true,
        stream: async (chunk) => {
          if (chunk.fields) names = chunk.fields.map((f) => f.name)
          for (const row of chunk.rows ?? []) rows.push(Object.fromEntries(names.map((n, i) => [n, row[i]])))
        }
      },
      ctx
    )
    return r.ok ? { ok: true, rows } : { ok: false, error: r.error }
  }
  const done = (tables: SchemaTable[], lastMigration?: string): IntrospectResult => ({
    ok: true,
    schema: {
      connectorId: input.connectorId,
      engine: input.adapter,
      ...(input.environmentId && { environmentId: input.environmentId }),
      readAt: now().toISOString(),
      ...(lastMigration && { lastMigration }),
      tables
    }
  })
  if (!catalog) {
    const r = await introspectMongo(read)
    return r.ok ? done(r.tables) : r
  }
  const cols = await read(catalog.columns)
  if (!cols.ok) return cols
  const keys = await read(catalog.keys)
  if (!keys.ok) return keys
  const keyRows = catalog.group ? catalog.group(keys.rows) : keys.rows

  const tables = new Map<string, SchemaTable>()
  for (const r of cols.rows) {
    const id = `${r['s']}.${r['t']}`
    let table = tables.get(id)
    if (!table) {
      table = { schema: String(r['s']), name: String(r['t']), kind: r['k'] === 'v' || r['k'] === 'm' ? 'view' : 'table', ...(text(r['tc']) && { comment: text(r['tc'])! }), columns: [] }
      tables.set(id, table)
    }
    const pii = sensitiveColumn(String(r['c']))
    table.columns.push({
      name: String(r['c']),
      type: catalog.type ? catalog.type(String(r['ty'])) : String(r['ty']),
      nullable: r['nl'] === true || r['nl'] === 't' || r['nl'] === 'true' || r['nl'] === 1 || r['nl'] === '1',
      ...(text(r['df']) && { default: text(r['df'])! }),
      ...(text(r['cc']) && { comment: text(r['cc'])! }),
      ...(pii && { pii })
    })
  }
  for (const r of keyRows) {
    const table = tables.get(`${r['s']}.${r['t']}`)
    if (!table) continue
    const columns = list(r['cs'])
    if (r['ct'] === 'p') table.primaryKey = columns
    else if (r['ct'] === 'u') (table.unique ??= []).push(columns)
    else if (r['ct'] === 'f' && r['rt']) {
      ;(table.foreignKeys ??= []).push({ name: String(r['nm']), columns, references: { schema: String(r['rs']), table: String(r['rt']), columns: list(r['rc']) } })
    }
  }
  // A última migration aplicada no banco, pela tabela de controle que existir (o lint compara com o código).
  let lastMigration: string | undefined
  for (const [table, column] of MIGRATION_TABLES) {
    const found = [...tables.values()].find((t) => t.name === table && t.columns.some((c) => c.name === column))
    if (!found) continue
    const from = `${catalog.quote(found.schema)}.${catalog.quote(found.name)}`
    // i18n-ignore-next-line: SQL da tabela de controle das migrations
    const r = await read(catalog.latest ? catalog.latest(catalog.quote(column), from) : `select ${catalog.quote(column)} as m from ${from} order by 1 desc limit 1`)
    const m = r.ok ? r.rows[0]?.['m'] : undefined
    if (typeof m === 'string' || typeof m === 'number') lastMigration = String(m).replace(/\.(js|ts|cjs|mjs)$/, '')
    break
  }
  return done([...tables.values()], lastMigration)
}

/** Coleções lidas no MongoDB por vez (cada uma entra no aggregate como um $unionWith). */
const MONGO_COLLECTIONS = 200
/** Documentos de amostra por coleção: o schema do MongoDB é o que os documentos têm. */
const MONGO_SAMPLE = 50

type Read = (sql: string) => Promise<{ ok: true; rows: Record<string, unknown>[] } | { ok: false; error: HttpError }>

/**
 * O schema do MongoDB: as coleções e visões do banco (listCollections) e os campos de primeiro nível de
 * uma amostra de documentos de cada uma, com o tipo BSON que o próprio banco dá ($type), num aggregate só.
 * Campo que falta ou é nulo em algum documento da amostra é anulável; a chave é o _id.
 */
async function introspectMongo(read: Read): Promise<{ ok: true; tables: SchemaTable[] } | { ok: false; error: HttpError }> {
  const db = await read('{ "dbStats": 1, "scale": 1 }')
  if (!db.ok) return db
  const schema = String(db.rows[0]?.['db'] ?? '')
  const list = await read('{ "listCollections": 1, "authorizedCollections": true }')
  if (!list.ok) return list
  const collections = list.rows
    .map((r) => ({ name: String(r['name'] ?? ''), kind: r['type'] === 'view' ? ('view' as const) : ('table' as const) }))
    .filter((c) => c.name && !c.name.startsWith('system.'))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, MONGO_COLLECTIONS)
  if (!collections.length) return { ok: true, tables: [] }
  // Cada documento vira { c: coleção, t: [[campo, tipo], ...] }: lista, para a máscara de dado pessoal não trocar o tipo.
  const sample = (name: string) => [
    { $sample: { size: MONGO_SAMPLE } },
    // Pela ordem do _id, os campos saem na ordem do documento mais antigo da amostra, e não ao acaso.
    { $sort: { _id: 1 } },
    { $replaceWith: { c: { $literal: name }, t: { $map: { input: { $objectToArray: '$$ROOT' }, in: ['$$this.k', { $type: '$$this.v' }] } } } }
  ]
  const [first, ...rest] = collections
  const pipeline = [...sample(first!.name), ...rest.map((c) => ({ $unionWith: { coll: c.name, pipeline: sample(c.name) } }))]
  const docs = await read(JSON.stringify({ aggregate: first!.name, pipeline, cursor: {} }))
  if (!docs.ok) return docs
  const seen = new Map<string, { total: number; fields: Map<string, { type: string; count: number; nulls: number }> }>()
  for (const row of docs.rows) {
    const name = String(row['c'])
    let col = seen.get(name)
    if (!col) seen.set(name, (col = { total: 0, fields: new Map() }))
    col.total++
    for (const pair of Array.isArray(row['t']) ? row['t'] : []) {
      if (!Array.isArray(pair)) continue
      const [key, type] = [String(pair[0]), String(pair[1])]
      let f = col.fields.get(key)
      if (!f) col.fields.set(key, (f = { type: 'null', count: 0, nulls: 0 }))
      f.count++
      if (type === 'null') f.nulls++
      else if (f.type === 'null') f.type = type
      else if (f.type !== type && !f.type.includes(type)) f.type = `${f.type}|${type}`
    }
  }
  return {
    ok: true,
    tables: collections.map((c) => {
      const found = seen.get(c.name)
      const fields = [...(found?.fields.entries() ?? [])].sort(([a], [b]) => (a === '_id' ? -1 : b === '_id' ? 1 : 0))
      const columns: SchemaColumn[] = fields.map(([name, f]) => {
        const pii = sensitiveColumn(name)
        return { name, type: f.type, nullable: f.nulls > 0 || f.count < (found?.total ?? 0), ...(pii && { pii }) }
      })
      return { schema, name: c.name, kind: c.kind, columns, ...(columns.some((col) => col.name === '_id') && { primaryKey: ['_id'] }) }
    })
  }
}

/** Tabelas de controle das ferramentas de migration e a coluna com o nome (ou a versão) de cada uma. */
const MIGRATION_TABLES: readonly [string, string][] = [
  ['__EFMigrationsHistory', 'MigrationId'],
  ['knex_migrations', 'name'],
  ['schema_migrations', 'version'],
  ['_prisma_migrations', 'migration_name'],
  ['alembic_version', 'version_num']
]


function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v : undefined
}

/** json do driver: já objeto, ou texto JSON, ou o literal de array do Postgres ({a,b}). */
function list(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(String)
  if (typeof v !== 'string') return []
  try {
    const parsed: unknown = JSON.parse(v)
    if (Array.isArray(parsed)) return parsed.map(String)
  } catch {
    // segue para o literal de array
  }
  return v.replace(/^\{|\}$/g, '').split(',').filter(Boolean).map((s) => s.replace(/^"|"$/g, ''))
}

/**
 * Grava o schema no workspace (troca atômica). Sem mudança nas tabelas, o arquivo fica como está
 * (nem a data de leitura muda), para o Git só mostrar diff quando o schema mudou.
 */
export async function writeSchemaSnapshot(dir: string, schema: DatabaseSchema): Promise<{ file: string; changed: boolean }> {
  const rel = schemaFile(schema.connectorId)
  const path = join(dir, rel)
  const before = await readSchemaSnapshot(dir, schema.connectorId).catch(() => undefined)
  if (before && JSON.stringify(before.tables) === JSON.stringify(schema.tables) && before.environmentId === schema.environmentId && before.lastMigration === schema.lastMigration) {
    return { file: rel, changed: false }
  }
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, `${JSON.stringify(schema, null, 2)}\n`)
  await rename(tmp, path)
  return { file: rel, changed: true }
}

/** O schema guardado, ou undefined se o conector ainda não tem. */
export async function readSchemaSnapshot(dir: string, connectorId: string): Promise<DatabaseSchema | undefined> {
  let raw: string
  try {
    raw = await readFile(join(dir, schemaFile(connectorId)), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw err
  }
  const data = JSON.parse(raw) as DatabaseSchema
  if (!data || !Array.isArray(data.tables)) throw new Error(t('{file} não é um schema de banco do VVPost', { file: schemaFile(connectorId) }))
  return data
}
