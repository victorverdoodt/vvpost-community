import { relative, resolve, sep } from 'node:path'
import type { DriftItem } from '../architecture'
import { repoRoot } from '../codemap'
import { factSources } from '../backend-facts'
import { databaseSchemaSource } from './db-schema'
import { readBackendFacts } from './read'

/** As fontes do código (os extratores dos plugins) de um tipo: o schema guardado do banco não conta como código. */
const codeSources = (kind: string) => factSources().filter((s) => s !== databaseSchemaSource && s.kinds.includes(kind))

/** Tabelas que as ferramentas de migration criam para si: não são do modelo do código. */
const BOOKKEEPING = /^(__efmigrationshistory|schema_migrations|ar_internal_metadata|flyway_schema_history|alembic_version|_prisma_migrations|knex_migrations(_lock)?|sequelizemeta|django_migrations|goose_db_version|migrations)$/i

const bare = (name: string) => name.replace(/["`[\]]/g, '').toLowerCase()
const last = (name: string) => bare(name).split('.').pop()!

/**
 * Código × banco, pelo schema guardado (databases/*.schema.json) e pelas tabelas que o modelo do código declara
 * (fonte orm-tables): `db-table-missing` quando o código mapeia uma tabela que nenhum banco guardado tem, e
 * `db-table-unmapped` (info) quando o banco tem uma tabela que nenhuma entidade do código mapeia. Sem schema
 * guardado, nada; sem tabela no código, só o primeiro não se aplica e o segundo seria ruído.
 */
export async function databaseDrift(ws: { dir: string; root?: string }): Promise<DriftItem[]> {
  const snapshot = (await readBackendFacts(ws.dir, { sources: [databaseSchemaSource], kinds: ['table', 'view'] })).facts
  if (!snapshot.length) return []
  const root = repoRoot(ws.root ?? ws.dir)
  const inside = resolve(root) === resolve(ws.dir)
  const code = (await readBackendFacts(root, { skipDirs: inside ? [] : [ws.dir], sources: codeSources('table'), kinds: ['table'] })).facts.filter((f) => f.kind === 'table')
  if (!code.length) return []
  const fromWs = (file: string) => relative(ws.dir, resolve(root, file)).split(sep).join('/')
  const inDb = new Set(snapshot.flatMap((f) => [bare(f.name), last(f.name)]))
  const inCode = new Set(code.flatMap((f) => [bare(f.name), last(f.name)]))
  const items: DriftItem[] = []
  const databases = [...new Set(snapshot.map((f) => f.detail).filter(Boolean))].join(', ')
  for (const f of code) {
    if (inDb.has(bare(f.name)) || inDb.has(last(f.name))) continue
    items.push({
      code: 'db-table-missing',
      message: `o código mapeia a tabela ${f.name}, que o banco (${databases}) não tem`,
      hint: 'Rode a migration que cria a tabela, ou atualize o schema guardado (vvpost db schema <conector>) se o banco já mudou.',
      file: fromWs(f.file),
      line: f.line,
      label: f.name
    })
  }
  for (const f of snapshot) {
    if (f.kind !== 'table' || BOOKKEEPING.test(last(f.name)) || inCode.has(bare(f.name)) || inCode.has(last(f.name))) continue
    items.push({
      code: 'db-table-unmapped',
      message: `a tabela ${f.name} do banco ${f.detail ?? ''} não tem entidade no código`,
      hint: 'Se o código usa a tabela por SQL direto, tudo certo; se ela sobrou de uma versão antiga, a migration que a remove fecha o achado.',
      file: f.file,
      line: f.line,
      label: f.name
    })
  }
  return items
}

/** Uma coluna do modelo do EF Core, lida do snapshot das migrations (`*ModelSnapshot.cs`). */
export interface EfColumn {
  table: string
  schema?: string
  column: string
  type?: string
  line: number
}

/**
 * As colunas que o snapshot do EF Core diz que o banco tem: em cada `modelBuilder.Entity("...", b => {...})` com
 * `b.ToTable(...)`, cada `b.Property<T>("Nome")` com o `HasColumnName` (o nome da coluna, quando a convenção troca)
 * e o `HasColumnType`. Tipos próprios (`b1.Property`) e entidades sem tabela ficam de fora.
 */
export function efSnapshotColumns(text: string): EfColumn[] {
  const out: EfColumn[] = []
  const starts = [...text.matchAll(/modelBuilder\.Entity\("[^"]+",\s*b\s*=>/g)].map((m) => m.index ?? 0)
  starts.forEach((start, i) => {
    const block = text.slice(start, starts[i + 1] ?? text.length)
    const table = /\bb\.ToTable\(\s*"([^"]+)"(?:\s*,\s*"([^"]+)")?/.exec(block)
    if (!table) return
    for (const m of block.matchAll(/\bb\.Property<[^>]*>\("(\w+)"\)([\s\S]*?);/g)) {
      const chain = m[2] ?? ''
      out.push({
        table: table[1]!,
        ...(table[2] && { schema: table[2] }),
        column: /\.HasColumnName\("([^"]+)"\)/.exec(chain)?.[1] ?? m[1]!,
        ...(/\.HasColumnType\("([^"]+)"\)/.test(chain) && { type: /\.HasColumnType\("([^"]+)"\)/.exec(chain)![1]! }),
        line: text.slice(0, start + (m.index ?? 0)).split('\n').length
      })
    }
  })
  return out
}

/** O tipo do Postgres na forma longa, para comparar o que o EF escreve com o que o banco devolve. */
export function sameColumnType(a: string, b: string): boolean {
  const norm = (t: string) =>
    t
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^varchar\b/, 'character varying')
      .replace(/^timestamptz\b/, 'timestamp with time zone')
      .replace(/^timestamp(\(\d+\))?$/, 'timestamp$1 without time zone')
      .replace(/^int4$|^int$/, 'integer')
      .replace(/^int8$/, 'bigint')
      .replace(/^int2$/, 'smallint')
      .replace(/^bool$/, 'boolean')
      .replace(/^float8$/, 'double precision')
      .replace(/^float4$/, 'real')
      .replace(/^decimal\b/, 'numeric')
      .replace(/\s*,\s*/g, ',')
  return norm(a) === norm(b)
}

/**
 * O modelo do EF Core × o schema guardado: `db-column-drift` para a coluna que o modelo tem e o banco não, ou com
 * outro tipo; e `db-snapshot-stale` quando o código tem migration mais nova que a última aplicada no banco guardado.
 */
export async function modelDrift(ws: { dir: string; root?: string }): Promise<DriftItem[]> {
  const { readFile } = await import('node:fs/promises')
  const { readSchemaSnapshot } = await import('../../database/schema')
  const files = (await readBackendFacts(ws.dir, { sources: [databaseSchemaSource], kinds: ['table'] })).facts.map((f) => f.file)
  const ids = [...new Set(files)].map((f) => /([^/]+)\.schema\.json$/.exec(f)?.[1]).filter((id): id is string => !!id)
  const schemas = (await Promise.all(ids.map((id) => readSchemaSnapshot(ws.dir, id).catch(() => undefined)))).filter((s) => !!s)
  if (!schemas.length) return []
  const root = repoRoot(ws.root ?? ws.dir)
  const inside = resolve(root) === resolve(ws.dir)
  const skipDirs = inside ? [] : [ws.dir]
  const fromWs = (file: string) => relative(ws.dir, resolve(root, file)).split(sep).join('/')
  const items: DriftItem[] = []

  // As colunas do modelo do EF: o snapshot das migrations é o que o EF acha que o banco tem.
  const snapshotFiles = (await readBackendFacts(root, { skipDirs, sources: [efSnapshotSource] })).facts
  const tables = schemas.flatMap((s) => s.tables.map((t) => ({ ...t, db: s.connectorId })))
  for (const file of [...new Set(snapshotFiles.map((f) => f.file))]) {
    const text = await readFile(resolve(root, file), 'utf8').catch(() => '')
    for (const c of efSnapshotColumns(text)) {
      const table = tables.find((t) => t.name === c.table && (!c.schema || t.schema === c.schema)) ?? tables.find((t) => t.name.toLowerCase() === c.table.toLowerCase())
      if (!table) continue
      const col = table.columns.find((x) => x.name === c.column) ?? table.columns.find((x) => x.name.toLowerCase() === c.column.toLowerCase())
      if (!col) {
        items.push({
          code: 'db-column-drift',
          message: `a coluna ${c.table}.${c.column} está no modelo do EF e não no banco ${table.db}`,
          hint: 'Aplique a migration que cria a coluna, ou atualize o schema guardado (vvpost db schema <conector>) se o banco já mudou.',
          file: fromWs(file),
          line: c.line,
          label: `${c.table}.${c.column}`
        })
      } else if (c.type && !sameColumnType(c.type, col.type)) {
        items.push({
          code: 'db-column-drift',
          message: `a coluna ${c.table}.${c.column} é ${c.type} no modelo do EF e ${col.type} no banco ${table.db}`,
          hint: 'Uma migration que muda o tipo alinha os dois; se o banco está certo, ajuste o HasColumnType no modelo.',
          file: fromWs(file),
          line: c.line,
          label: `${c.table}.${c.column}`
        })
      }
    }
  }

  // A migration mais nova do código × a última aplicada no banco guardado.
  const migrations = (await readBackendFacts(root, { skipDirs, sources: codeSources('migration'), kinds: ['migration'] })).facts.filter((f) => f.kind === 'migration')
  const stamp = (name: string) => /^(\d{14})/.exec(name)?.[1] ?? /^(\d{8,})/.exec(name)?.[1]
  const newest = migrations.filter((m) => stamp(m.name)).sort((a, b) => stamp(a.name)!.localeCompare(stamp(b.name)!)).at(-1)
  if (newest) {
    for (const s of schemas) {
      if (!s.lastMigration || !stamp(s.lastMigration)) continue
      if (stamp(newest.name)!.localeCompare(stamp(s.lastMigration)!) <= 0) continue
      items.push({
        code: 'db-snapshot-stale',
        message: `o schema guardado de ${s.connectorId} vai até a migration ${s.lastMigration}, e o código já tem a ${newest.name}`,
        hint: `Aplique a migration no banco e rode vvpost db schema ${s.connectorId} (ou Atualizar o schema no editor de consultas).`,
        file: `databases/${s.connectorId}.schema.json`,
        line: 1,
        label: s.connectorId
      })
    }
  }
  return items
}

/** Só acha os arquivos de snapshot do EF Core (as colunas saem de efSnapshotColumns). */
const efSnapshotSource = {
  id: 'ef-snapshot',
  kinds: ['ef-snapshot'],
  matches: (file: string) => /ModelSnapshot\.cs$/i.test(file),
  facts: (file: string, text: string) => (/modelBuilder\.Entity\(/.test(text) ? [{ kind: 'ef-snapshot', name: file, file, line: 1 }] : [])
}
