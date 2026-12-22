import type { PluginCommand, PluginCommandArg } from '@vvpost/schemas'
import { t } from '../i18n'

/**
 * Comandos de plugin (contributes.commands): `vvpost <namespace> <comando>` na CLI e `<namespace>_<comando>` no MCP.
 * Aqui fica o que a CLI e o MCP dividem: os nomes que um plugin não toma, o nome da ferramenta, o inputSchema e a
 * leitura dos argumentos. Quem roda é o PluginManager (invokeCommand), no processo do plugin.
 */

/**
 * Os comandos do VVPost e nomes guardados para os próximos: um plugin não usa nenhum deles como namespace. O teste
 * test/plugin-commands.test.ts confere que todo comando da ajuda da CLI está aqui.
 */
export const RESERVED_NAMESPACES: ReadonlySet<string> = new Set([
  'run', 'report', 'list', 'projects', 'project', 'migrate', 'validate', 'doctor', 'lint', 'export', 'import', 'sync',
  'docs', 'schema', 'webhooks', 'mock', 'guard', 'connect', 'secrets', 'login', 'logout', 'plugin', 'plugins', 'call',
  'db', 'search', 'backend', 'git', 'help', 'version', 'mcp', 'app', 'init', 'new', 'open', 'config', 'update',
  'install', 'uninstall', 'vault', 'tunnel', 'agent', 'agents', 'vvpost', 'catalog', 'flow', 'flows', 'env', 'test',
  'tools', 'skills', 'brand', 'history', 'workspace', 'enterprise', 'cloud', 'org', 'release', 'certify'
])

/** Um comando de um plugin ligado, como o gerenciador lista. */
export interface PluginCommandEntry {
  pluginId: string
  pluginName: string
  version: string
  namespace: string
  /** O conector do workspace por onde ctx.http vai (contributes.commands.connector). */
  connector?: string
  command: PluginCommand
}

/** Tempo de uma chamada de comando de plugin: o mesmo teto de uma requisição pelo host. */
export const COMMAND_TIMEOUT_MS = 120_000

const snake = (name: string) => name.replaceAll('-', '_')

/** O nome da ferramenta no MCP: <namespace>_<comando>, com - trocado por _ (vvbuilder_request_changes). */
/** Os nomes em português de antes do contrato em inglês (0.5.56-beta) → os de agora; o MCP aceita os antigos por um ciclo. */
export const COMMAND_TOOL_RENAMES: Readonly<Record<string, string>> = {
  "vvbuilder_pedir": "vvbuilder_create_job",
  "vvbuilder_iniciar_projeto": "vvbuilder_start_project",
  "vvbuilder_montar_esteira": "vvbuilder_configure_pipeline",
  "vvbuilder_responder": "vvbuilder_answer_job",
  "vvbuilder_mensagem": "vvbuilder_send_message",
  "vvbuilder_caixa": "vvbuilder_inbox",
  "vvbuilder_aprovar": "vvbuilder_approve",
  "vvbuilder_pedir_mudanca": "vvbuilder_request_changes",
  "vvbuilder_recusar": "vvbuilder_reject",
  "vvbuilder_cancelar": "vvbuilder_cancel",
  "vvbuilder_liberar": "vvbuilder_release",
  "vvbuilder_tentar_de_novo": "vvbuilder_retry",
  "vvbuilder_contas": "vvbuilder_list_accounts",
  "vvbuilder_cota": "vvbuilder_set_quota",
  "vvbuilder_regras": "vvbuilder_get_rules",
  "vvbuilder_regras_aplicar": "vvbuilder_apply_rules",
  "vvbuilder_simular": "vvbuilder_simulate",
  "vvbuilder_estado_da_esteira": "vvbuilder_pipeline_status",
  "vvbuilder_modo_relay": "vvbuilder_set_relay_mode",
  "vvbuilder_listar_tarefas": "vvbuilder_list_tasks",
  "vvbuilder_pegar_tarefa": "vvbuilder_claim_task",
  "vvbuilder_instrucoes_da_etapa": "vvbuilder_stage_instructions",
  "vvbuilder_listar_arquivos": "vvbuilder_list_files",
  "vvbuilder_ler_arquivo": "vvbuilder_read_file",
  "vvbuilder_buscar": "vvbuilder_search",
  "vvbuilder_escrever_arquivo": "vvbuilder_write_file",
  "vvbuilder_trocar_trecho": "vvbuilder_replace_text",
  "vvbuilder_rodar_comando": "vvbuilder_run_command",
  "vvbuilder_ferramentas_do_passo": "vvbuilder_list_step_tools",
  "vvbuilder_esquema_da_ferramenta": "vvbuilder_get_tool_schema",
  "vvbuilder_chamar_ferramenta_do_passo": "vvbuilder_call_step_tool",
  "vvbuilder_aguardar_resultado": "vvbuilder_wait_for_result",
  "vvbuilder_entregar": "vvbuilder_submit_task",
  "vvbuilder_aguardar_tarefa": "vvbuilder_wait_for_task",
  "vvbuilder_desistir": "vvbuilder_abandon_task",
  "aseprite_grade": "aseprite_compile_grid"
}
export function commandToolName(namespace: string, name: string): string {
  const id = snake(namespace) + '_' + snake(name)
  return COMMAND_TOOL_RENAMES[id] ?? id
}

/** Vai ao MCP? person é só da pessoa (CLI); write e destructive saem num servidor somente leitura. */
export function commandInMcp(command: Pick<PluginCommand, 'access'>, readOnly: boolean): boolean {
  if (command.access === 'person') return false
  return !readOnly || command.access === 'read'
}

function argSchema(arg: PluginCommandArg): Record<string, unknown> {
  return {
    type: arg.type,
    ...(arg.description && { description: arg.description }),
    ...(arg.enum && { enum: [...arg.enum] })
  }
}

/** O inputSchema da ferramenta: um campo por argumento (com - trocado por _) e environment, quando há conector. */
export function commandInputSchema(entry: Pick<PluginCommandEntry, 'connector' | 'command'>): Record<string, unknown> {
  const args = entry.command.args ?? []
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      ...Object.fromEntries(args.map((a) => [snake(a.name), argSchema(a)])),
      ...(entry.connector && { environment: { type: 'string', description: t('Ambiente do conector {connector} (padrão: o único que não é protegido)', { connector: entry.connector }) } })
    },
    ...(args.some((a) => a.required) && { required: args.filter((a) => a.required).map((a) => snake(a.name)) })
  }
}

/** Os argumentos de uma chamada do MCP (já validados pelo inputSchema) com os nomes do manifesto. */
export function argsFromTool(command: PluginCommand, input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const a of command.args ?? []) {
    const value = input[snake(a.name)]
    if (value !== undefined) out[a.name] = value
  }
  return out
}

function convert(arg: PluginCommandArg, text: string): unknown {
  if (arg.type === 'string') return text
  if (arg.type === 'boolean') {
    if (/^(true|1|sim|yes)$/i.test(text)) return true
    if (/^(false|0|nao|não|no)$/i.test(text)) return false
    throw new Error(t('--{name} espera true ou false, veio "{value}"', { name: arg.name, value: text }))
  }
  const n = Number(text)
  if (text.trim() === '' || !Number.isFinite(n) || (arg.type === 'integer' && !Number.isInteger(n))) {
    throw new Error(arg.type === 'integer' ? t('--{name} espera um número inteiro, veio "{value}"', { name: arg.name, value: text }) : t('--{name} espera um número, veio "{value}"', { name: arg.name, value: text }))
  }
  return n
}

/**
 * Lê os argumentos da CLI de um comando: --nome valor, --nome=valor, --flag (boolean) e os posicionais na ordem. Lança
 * com a frase para a pessoa quando falta um obrigatório, sobra um posicional ou o valor não é do tipo.
 */
export function parseCommandArgv(command: PluginCommand, argv: readonly string[]): Record<string, unknown> {
  const args = command.args ?? []
  const byName = new Map(args.map((a) => [a.name, a]))
  const positionals = args.filter((a) => a.positional)
  const out: Record<string, unknown> = {}
  let next = 0
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!
    if (token.startsWith('--') && token.length > 2) {
      const eq = token.indexOf('=')
      const name = token.slice(2, eq === -1 ? undefined : eq)
      const arg = byName.get(name)
      if (!arg) throw new Error(t('opção desconhecida --{name} em vvpost {command}', { name, command: command.name }))
      if (arg.type === 'boolean' && eq === -1) {
        out[name] = true
        continue
      }
      const text = eq === -1 ? argv[++i] : token.slice(eq + 1)
      if (text === undefined) throw new Error(t('--{name} precisa de um valor', { name }))
      out[name] = convert(arg, text)
      continue
    }
    while (next < positionals.length && out[positionals[next]!.name] !== undefined) next++
    const arg = positionals[next++]
    if (!arg) throw new Error(t('argumento inesperado "{arg}"', { arg: token }))
    out[arg.name] = convert(arg, token)
  }
  for (const a of args) {
    if (a.enum && out[a.name] !== undefined && !a.enum.includes(out[a.name] as string | number)) {
      throw new Error(t('--{name} aceita {values}', { name: a.name, values: a.enum.join(', ') }))
    }
  }
  const missing = args.filter((a) => a.required && out[a.name] === undefined)
  if (missing.length) throw new Error(t('falta {args}', { args: missing.map((a) => (a.positional ? `<${a.name}>` : `--${a.name}`)).join(', ') }))
  return out
}

/** A linha de uso de um comando na ajuda: vvpost vvbuilder job <id> [--eventos]. */
export function commandUsage(namespace: string, command: PluginCommand): string {
  const args = command.args ?? []
  const parts = [
    ...args.filter((a) => a.positional).map((a) => (a.required ? `<${a.name}>` : `[${a.name}]`)),
    ...args.filter((a) => !a.positional).map((a) => {
      const flag = a.type === 'boolean' ? `--${a.name}` : `--${a.name} <${a.enum ? a.enum.join('|') : a.type}>`
      return a.required ? flag : `[${flag}]`
    })
  ]
  return ['vvpost', namespace, command.name, ...parts].join(' ')
}

/** O texto que a pessoa vê de uma resposta: { text } quando o plugin manda, senão o JSON indentado. */
export function commandOutputText(value: unknown): string {
  if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { text?: unknown }).text === 'string') {
    return (value as { text: string }).text
  }
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
}
