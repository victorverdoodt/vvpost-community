import type { CatalogConnector } from '@shared/ipc'

/**
 * Bancos de dados no explorador e no editor de consultas: um banco é um conector do catálogo cuja
 * baseUrl usa o esquema do banco (postgres://) ou cujas consultas rodam pelo driver de banco. Uma
 * consulta com nome é um endpoint com plugin.adapter do driver (docs/databases.md).
 */

/** Esquema da baseUrl → protocolo do driver oficial (packages/core/src/database/drivers.ts). */
const SCHEMES: Readonly<Record<string, string>> = { postgres: 'postgres', postgresql: 'postgres', mysql: 'mysql', mariadb: 'mysql', sqlserver: 'sqlserver', mssql: 'sqlserver', oracle: 'oracle', mongodb: 'mongodb', 'mongodb+srv': 'mongodb' }

/** Protocolos dos drivers de banco oficiais. */
export const DATABASE_ADAPTERS: ReadonlySet<string> = new Set(Object.values(SCHEMES))

type Endpoint = CatalogConnector['endpoints'][number]

export const isQueryEndpoint = (e: Pick<Endpoint, 'plugin'>): boolean => !!e.plugin && DATABASE_ADAPTERS.has(e.plugin.adapter)

/** O protocolo do driver do banco, ou undefined quando o conector não é um banco. */
export function databaseEngine(c: Pick<CatalogConnector, 'baseUrl' | 'endpoints'>): string | undefined {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(c.baseUrl ?? '')?.[1]?.toLowerCase()
  if (scheme && SCHEMES[scheme]) return SCHEMES[scheme]
  return c.endpoints.find(isQueryEndpoint)?.plugin?.adapter
}

/** Os conectores que são bancos, na ordem do catálogo. */
export const databaseConnectors = (connectors: readonly CatalogConnector[]): CatalogConnector[] => connectors.filter((c) => !!databaseEngine(c))

/**
 * Valor digitado num parâmetro: vai como texto (o banco converte pelo tipo da coluna, sem perder o zero
 * à esquerda de um CEP), e `null` sozinho vira NULL.
 */
export const paramValue = (text: string): string | null => (text.trim() === 'null' ? null : text)

/** O inverso de paramValue, para mostrar um parâmetro salvo no campo. */
export const paramText = (value: unknown): string => (typeof value === 'string' ? value : (JSON.stringify(value) ?? ''))

/** Id livre para uma consulta nova a partir do nome, no padrão dos arquivos .sql: pedidos-abertos, pedidos-abertos-2... */
export { querySlug as queryId } from '@vvpost/core/database/query-file'

/**
 * A pasta de uma consulta dentro do banco ("relatorios/" para databases/db.loja/relatorios/x.sql), ou ""
 * para a consulta na raiz do banco ou no .connector.vvpost.json.
 */
export function queryFolderOf(connectorId: string, e: Pick<Endpoint, 'sqlFile'>): string {
  const prefix = `databases/${connectorId}/`
  if (!e.sqlFile?.startsWith(prefix)) return ''
  const inside = e.sqlFile.slice(prefix.length)
  const cut = inside.lastIndexOf('/')
  return cut < 0 ? '' : inside.slice(0, cut + 1)
}

export interface QueryTreeNode<E> {
  /** Caminho da pasta, com a barra no fim ("relatorios/mensal/"); "" na raiz. */
  path: string
  name: string
  folders: QueryTreeNode<E>[]
  queries: E[]
}

/** As consultas do banco nas pastas dos .sql: pastas primeiro, por nome; consultas na ordem do catálogo. */
export function queryTree<E extends Pick<Endpoint, 'sqlFile'>>(connectorId: string, endpoints: readonly E[]): QueryTreeNode<E> {
  const root: QueryTreeNode<E> = { path: '', name: '', folders: [], queries: [] }
  for (const e of endpoints) {
    let node = root
    for (const part of queryFolderOf(connectorId, e).split('/').filter(Boolean)) {
      const path = `${node.path}${part}/`
      let next = node.folders.find((f) => f.path === path)
      if (!next) {
        next = { path, name: part, folders: [], queries: [] }
        node.folders.push(next)
        node.folders.sort((a, b) => a.name.localeCompare(b.name))
      }
      node = next
    }
    node.queries.push(e)
  }
  return root
}

/** "relatorios/Vendas do mês" → a pasta e o nome; sem barra, a pasta é a padrão. */
export function splitQueryName(text: string, folder = ''): { folder: string; name: string } {
  const parts = text.split('/').map((p) => p.trim())
  const name = parts.pop() ?? ''
  const dirs = parts.filter(Boolean)
  return { folder: dirs.length ? `${dirs.join('/')}/` : folder, name }
}
