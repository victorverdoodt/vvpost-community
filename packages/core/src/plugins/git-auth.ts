/**
 * A autenticação do Git dos plugins: o clone do índice de uma fonte Git e o fetch do commit de um plugin usam as
 * credenciais do git da máquina e, quando o app as liga, as variáveis da conta do GitHub entrada no VVPost
 * (`GIT_CONFIG_*` com o cabeçalho só do host do GitHub, passadas ao processo e nunca gravadas). Assim um índice
 * privado e os plugins dele instalam com a mesma conta do Explorador e do `vvpost git`, sem credencial na máquina.
 * O core não conhece a conta: quem a tem (o main) registra o provedor.
 */
export type PluginGitAuth = () => Record<string, string> | Promise<Record<string, string>>

let provider: PluginGitAuth | null = null

/** Liga (ou desliga, com null) as variáveis de autenticação que o Git dos plugins soma ao ambiente. */
export function setPluginGitAuth(next: PluginGitAuth | null): void {
  provider = next
}

/** As variáveis de agora; sem provedor, ou se ele falhar, nada (valem as credenciais da máquina). */
export async function pluginGitEnv(): Promise<Record<string, string>> {
  if (!provider) return {}
  try {
    return { ...(await provider()) }
  } catch {
    return {}
  }
}
