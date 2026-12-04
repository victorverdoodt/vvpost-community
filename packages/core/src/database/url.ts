/**
 * Esquemas de URL de banco de dados: o conector com uma baseUrl assim é um banco (docs/databases.md),
 * fica no formato .connector.vvpost.json (o fluxo-base não representa consulta) e não conta como
 * conector antigo para converter em fluxos.
 */
const SCHEMES = new Set(['postgres', 'postgresql', 'mysql', 'mariadb', 'sqlserver', 'mssql', 'oracle', 'sqlite', 'mongodb', 'mongodb+srv', 'redis', 'rediss'])

/** O esquema de banco da baseUrl (postgres, mysql...), ou undefined para HTTP e o resto. */
export function databaseScheme(baseUrl: string | undefined): string | undefined {
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(baseUrl ?? '')?.[1]?.toLowerCase()
  return scheme && SCHEMES.has(scheme) ? scheme : undefined
}

/** Esquema → protocolo do driver oficial (os apelidos de drivers.ts), para quem não carrega os drivers. */
const PROTOCOLS: Readonly<Record<string, string>> = { postgresql: 'postgres', mariadb: 'mysql', mssql: 'sqlserver', 'mongodb+srv': 'mongodb', rediss: 'redis' }

/** O adapter do driver pela baseUrl (postgres://... → postgres), ou undefined quando não é banco. */
export function databaseAdapterOf(baseUrl: string | undefined): string | undefined {
  const scheme = databaseScheme(baseUrl)
  return scheme && (PROTOCOLS[scheme] ?? scheme)
}
