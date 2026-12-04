import { relative, resolve, sep } from 'node:path'
import type { DriftItem } from '../architecture'
import { repoRoot } from '../codemap'
import { databaseSchemaSource } from './db-schema'
import { readBackendFacts } from './read'
import { tablesSource } from './tables'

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
  const code = (await readBackendFacts(root, { skipDirs: inside ? [] : [ws.dir], sources: [tablesSource] })).facts.filter((f) => f.kind === 'table')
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
