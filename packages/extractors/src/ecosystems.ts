import { CFN_FILE } from './infra'
import { DASHBOARD_FILE } from './observability'

/** Os ecossistemas dos extratores oficiais (official/vvpost-extractor-<ecossistema> do vvpost-plugins). */
export type Ecosystem = 'dotnet' | 'node' | 'python' | 'java' | 'go' | 'ruby' | 'php' | 'iac' | 'contratos'

/**
 * O extrator oficial que lê um arquivo: cada arquivo cai em um só, para que a união dos oficiais dê os mesmos fatos que
 * todas as fontes juntas (test/official-extractors.test.ts). A configuração vai com a linguagem que a lê (appsettings
 * com o .NET, application.yml com o Java); o que é de nenhuma linguagem (SQL, Prisma, .env.example) vai com os contratos.
 */
/** O .env de exemplo e o de cada ambiente (o valor das flags; o .env e o .env.local, que guardam segredos, não). */
export const ENV_FILE = /(^|\/)\.env\.(example|sample|template|development|dev|production|prod|staging|homolog|hml|test|qa)$/

export function ecosystemOf(file: string): Ecosystem | undefined {
  const f = file.toLowerCase()
  if (/\.(cs|fs|vb)$/.test(f) || /(^|\/)appsettings[^/]*\.json$/.test(f)) return 'dotnet'
  if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f)) return 'node'
  if (/\.py$/.test(f)) return 'python'
  if (/\.(java|kt|kts|scala)$/.test(f) || /(^|\/)application[^/]*\.(properties|ya?ml)$/.test(f)) return 'java'
  if (/\.go$/.test(f)) return 'go'
  if (/\.rb$/.test(f)) return 'ruby'
  if (/\.php$/.test(f)) return 'php'
  if (/\.(tf|template|ya?ml)$/.test(f) || CFN_FILE.test(f) || DASHBOARD_FILE.test(f)) return 'iac'
  if (/\.(sql|prisma|proto|graphqls?|gql)$/.test(f) || ENV_FILE.test(f)) return 'contratos'
  return undefined
}
