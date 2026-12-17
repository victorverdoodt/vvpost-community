import type { AuthEngine } from '@vvpost/core/connectors/auth'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import type { HttpDispatcher } from '@vvpost/core/http/dispatcher'
import type { PluginCommandEntry } from '@vvpost/core/plugins/commands'
import type { PluginHttpRequest, PluginHttpResult } from '@vvpost/core/plugins/protocol'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { t } from './i18n'

/**
 * Roda um comando de plugin (contributes.commands) para a CLI e para o MCP: escolhe o ambiente do conector, confere o
 * que só vale para o agente (--allow-env e ambiente protegido) e chama o plugin com ctx.http preso ao conector, pela
 * mesma guarda das páginas (URL relativa, a auth no host, teto de taxa).
 */

export interface CommandInvoker {
  invokeCommand(
    pluginId: string,
    name: string,
    args: Record<string, unknown>,
    onHttp: (request: PluginHttpRequest, signal: AbortSignal) => Promise<PluginHttpResult>,
    signal?: AbortSignal,
    origin?: 'central',
    workspaceDir?: string
  ): Promise<unknown>
}

export class CommandError extends Error {
  constructor(
    message: string,
    readonly code: 'USAGE' | 'CONNECTOR_MISSING' | 'POLICY_DENIED',
    readonly hint?: string
  ) {
    super(message)
  }
}

/**
 * A leitura do Git da página do plugin, a mesma que o Explorador faz a cada 30 s (pages[id].call com method "explorer"):
 * o plugin cadastra o repositório e pede o envio dos commits (sync), e quem manda é o app. No app, ela roda no processo
 * principal, sem a página aberta nem a janela visível; a CLI e o `vvpost mcp` não têm (o Git e o envio são do app).
 */
export type RepoPump = (entry: PluginCommandEntry, environmentId: string | undefined, workspaceDir: string) => Promise<unknown>

/** De quanto em quanto tempo o app relê o Git do plugin enquanto um comando que abre trabalho roda. */
export const REPO_PUMP_MS = 3_000
/** Quanto o comando espera a primeira leitura (cadastro e commits): passou disso, o comando roda e a leitura segue. */
export const REPO_PUMP_FIRST_MS = 15_000

export interface CommandRun {
  invoker: CommandInvoker
  entry: PluginCommandEntry
  args: Record<string, unknown>
  workspace: LoadedWorkspace
  auth: AuthEngine
  http: Pick<HttpDispatcher, 'send' | 'cancel'>
  environment?: string
  /** Chamada de um agente (MCP): --allow-env e ambientes protegidos valem; a pessoa (CLI) escolhe qualquer ambiente. */
  agent?: { allowEnvironments?: ReadonlySet<string>; protectedEnvironments?: ReadonlySet<string>; origin?: 'central' }
  signal?: AbortSignal
  /** No app: a leitura do Git do plugin antes e durante um comando que abre trabalho (effect start). */
  repoPump?: RepoPump
}

/** O ambiente da chamada: o pedido, o único liberado para o agente ou o único que não é protegido. */
export function commandEnvironment(ws: LoadedWorkspace, wanted: string | undefined, agent?: CommandRun['agent']): string | undefined {
  const all = [...ws.environments.values()]
  const label = (id: string) => id + (isProtectedEnvironment(ws.environments.get(id)) ? t(' (protegido)') : '')
  if (wanted !== undefined) {
    if (!ws.environments.has(wanted)) throw new CommandError(t('o workspace não tem o ambiente {env} (tem: {envs})', { env: wanted, envs: all.map((e) => e.id).join(', ') || t('nenhum') }), 'USAGE')
    return wanted
  }
  if (!all.length) return undefined
  if (agent?.allowEnvironments?.size === 1) return [...agent.allowEnvironments][0]
  const open = all.filter((e) => !isProtectedEnvironment(e) && !agent?.protectedEnvironments?.has(e.id))
  if (open.length === 1) return open[0]!.id
  throw new CommandError(t('escolha o ambiente: {envs}', { envs: all.map((e) => label(e.id)).join(', ') }), 'USAGE', agent ? t('mande environment') : t('use --env'))
}

export async function runPluginCommand(run: CommandRun): Promise<unknown> {
  const { entry, workspace } = run
  let environmentId: string | undefined
  if (entry.connector) {
    if (!workspace.connectors.has(entry.connector)) {
      throw new CommandError(
        t('o workspace não tem o conector {connector}, que os comandos vvpost {namespace} usam', { connector: entry.connector, namespace: entry.namespace }),
        'CONNECTOR_MISSING',
        t('crie o conector {connector} (a página do plugin {plugin} no app costuma oferecer) ou rode na pasta do workspace certo', { connector: entry.connector, plugin: entry.pluginName })
      )
    }
    environmentId = commandEnvironment(workspace, run.environment, run.agent)
    if (run.agent && environmentId !== undefined) {
      if (run.agent.allowEnvironments && !run.agent.allowEnvironments.has(environmentId)) {
        throw new CommandError(t('o ambiente {env} está bloqueado para a IA pela configuração do servidor MCP', { env: environmentId }), 'POLICY_DENIED')
      }
      const env = workspace.environments.get(environmentId)
      if (isProtectedEnvironment(env) || run.agent.protectedEnvironments?.has(environmentId)) {
        throw new CommandError(t('{env} é ambiente protegido (produção): pela IA, os comandos de plugin não rodam nele; a pessoa roda pela CLI', { env: environmentId }), 'POLICY_DENIED')
      }
    }
  }
  const { createPageSender } = await import('@vvpost/core/plugins/pages')
  const send = createPageSender({ pluginId: entry.pluginId, id: `${entry.namespace} ${entry.command.name}`, ...(entry.connector && { connector: entry.connector }) }, `command:${entry.pluginId}:${entry.command.name}`)
  const ctx = { workspace, auth: run.auth, http: run.http }
  const invoke = () => run.invoker.invokeCommand(entry.pluginId, entry.command.name, run.args, (request, signal) => send(request, environmentId, ctx, signal), run.signal, run.agent?.origin, workspace.dir)
  if (!run.repoPump || entry.command.effect !== 'start') return invoke()
  return withRepoPump(() => run.repoPump!(entry, environmentId, workspace.dir), invoke)
}

/**
 * Um comando que abre trabalho (effect start: pedir, iniciar um projeto) num plugin com Git precisa do repositório no
 * serviço: o plugin não tem o Git nem como mandar os commits, e antes contava com a página aberta (o Explorador visível
 * ou a caixa da central) para isso. Aqui o app lê o Git do plugin antes de chamar (o cadastro e os commits que faltam,
 * até REPO_PUMP_FIRST_MS) e de novo a cada REPO_PUMP_MS enquanto o comando roda (o projeto que o comando marca no meio
 * da chamada). Uma leitura por vez; a que falha não derruba o comando, que diz o que faltou.
 */
export async function withRepoPump<T>(read: () => Promise<unknown>, invoke: () => Promise<T>, everyMs = REPO_PUMP_MS, firstMs = REPO_PUMP_FIRST_MS): Promise<T> {
  let reading: Promise<unknown> = read().catch(() => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([reading, new Promise((resolve) => (timer = setTimeout(resolve, firstMs)))])
  clearTimeout(timer)
  let running = true
  let wake: (() => void) | undefined
  const loop = (async () => {
    while (running) {
      await new Promise<void>((resolve) => {
        wake = resolve
        timer = setTimeout(resolve, everyMs)
      })
      clearTimeout(timer)
      if (!running) break
      await reading
      if (!running) break
      reading = read().catch(() => undefined)
    }
  })()
  try {
    return await invoke()
  } finally {
    running = false
    wake?.()
    void loop
  }
}
