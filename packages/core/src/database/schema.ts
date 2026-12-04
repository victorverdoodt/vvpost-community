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

export type IntrospectResult = { ok: true; schema: DatabaseSchema } | { ok: false; error: HttpError }

/** Lê o schema do banco do conector pelo driver (só leitura, pelo gate, sem o limite de linhas). */
export async function introspectDatabase(
  input: { adapter: string; connectorId: string; environmentId?: string },
  ctx: AdapterRequestContext,
  now: () => Date = () => new Date()
): Promise<IntrospectResult> {
  if (input.adapter !== 'postgres') {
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
        stream: async (chunk) => {
          if (chunk.fields) names = chunk.fields.map((f) => f.name)
          for (const row of chunk.rows ?? []) rows.push(Object.fromEntries(names.map((n, i) => [n, row[i]])))
        }
      },
      ctx
    )
    return r.ok ? { ok: true, rows } : { ok: false, error: r.error }
  }
  const cols = await read(PG_COLUMNS)
  if (!cols.ok) return cols
  const keys = await read(PG_KEYS)
  if (!keys.ok) return keys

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
      type: String(r['ty']),
      nullable: r['nl'] === true || r['nl'] === 't' || r['nl'] === 'true',
      ...(text(r['df']) && { default: text(r['df'])! }),
      ...(text(r['cc']) && { comment: text(r['cc'])! }),
      ...(pii && { pii })
    })
  }
  for (const r of keys.rows) {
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
    // i18n-ignore-next-line: SQL da tabela de controle das migrations
    const r = await read(`select ${quote(column)} as m from ${quote(found.schema)}.${quote(found.name)} order by 1 desc limit 1`)
    const m = r.ok ? r.rows[0]?.['m'] : undefined
    if (typeof m === 'string' || typeof m === 'number') lastMigration = String(m).replace(/\.(js|ts|cjs|mjs)$/, '')
    break
  }
  return {
    ok: true,
    schema: {
      connectorId: input.connectorId,
      engine: input.adapter,
      ...(input.environmentId && { environmentId: input.environmentId }),
      readAt: now().toISOString(),
      ...(lastMigration && { lastMigration }),
      tables: [...tables.values()]
    }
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

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`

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
