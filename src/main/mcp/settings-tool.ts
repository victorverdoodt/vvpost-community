import { ToolError, type McpTool } from './tools'

/** Uma configuração do app que o agente pode ler e mudar: o valor de agora e o que ela faz. */
export interface McpSettingEntry {
  key: string
  description: string
  value: unknown
}

/**
 * As configurações do app pelo agente (a central opera o VVPost por você): o app diz quais são, e cada `set` passa
 * pelo mesmo caminho da tela de Configurações. Credenciais (proxy, chaves, tokens) e a verificação TLS nunca entram.
 */
export interface McpAppSettings {
  list(): Promise<McpSettingEntry[]>
  set(key: string, value: unknown): Promise<unknown>
}

export const appSettings: McpTool = {
  name: 'app_settings',
  title: 'Configurações do VVPost',
  description:
    'Lê e muda configurações do app (histórico, servidores de mock e de webhooks). Sem key: lista com os valores. Com key e value: grava (objeto é mesclado). Projeto: edit_project; VVBuilder: ferramentas vvbuilder_*.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      key: { type: 'string' },
      value: {}
    }
  },
  annotations: { idempotentHint: true },
  async call(args, ctx) {
    if (!ctx.settings) throw new ToolError('as configurações do app só existem no servidor do app (barra de status)', { code: 'UNAVAILABLE' })
    const entries = await ctx.settings.list()
    const key = typeof args['key'] === 'string' ? args['key'] : undefined
    if (!key) return { settings: entries }
    const entry = entries.find((e) => e.key === key)
    if (!entry) throw new ToolError(`configuração desconhecida: ${key}`, { code: 'NOT_FOUND', hint: `use uma destas: ${entries.map((e) => e.key).join(', ')}` })
    if (!('value' in args)) return entry
    if (ctx.readOnly || ctx.noWrite) throw new ToolError('servidor em modo só leitura', { code: 'POLICY_DENIED' })
    const value = args['value']
    const merged = value && typeof value === 'object' && !Array.isArray(value) && entry.value && typeof entry.value === 'object' ? { ...(entry.value as object), ...(value as object) } : value
    try {
      return { key, value: await ctx.settings.set(key, merged) }
    } catch (err) {
      throw new ToolError((err as Error).message, { code: 'INVALID_ARGUMENT' })
    }
  }
}

export const SETTINGS_TOOLS: readonly McpTool[] = [appSettings]
