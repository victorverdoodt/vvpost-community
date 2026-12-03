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
