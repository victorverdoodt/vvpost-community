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

/** Id livre para uma consulta nova a partir do nome: pedidosAbertos, pedidosAbertos2... */
export function queryId(name: string, taken: readonly string[]): string {
  const words = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
  const base = words.map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w.toLowerCase())).join('') || 'consulta'
  const start = /^[A-Za-z]/.test(base) ? base : `q${base}`
  let id = start
  for (let n = 2; taken.includes(id); n++) id = `${start}${n}`
  return id
}
