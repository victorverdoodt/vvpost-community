import { argsFromTool, commandInMcp, commandInputSchema, commandToolName, type PluginCommandEntry } from '@vvpost/core/plugins/commands'
import type { PluginPageEntry } from '@vvpost/core/plugins/manager'
import type { RuntimeReport } from '../containers/runtime'
import type { ContainerStatus } from '../containers/setup'
import { CommandError, runPluginCommand, type CommandInvoker, type RepoPump } from '../plugin-commands'
import { load, TOOL_IMAGES, ToolError, type McpTool, type ToolImage } from './tools'
import { MCP_UPFRONT_CUT } from '@shared/mcp-tools'

/**
 * As ferramentas que os plugins ligados acrescentam ao MCP (contributes.commands): <namespace>_<comando>, lidas dos
 * manifestos na listagem (nenhum processo sobe para isso) e rodadas no processo do plugin na chamada. Comando "person"
 * nunca vira ferramenta; num servidor somente leitura ou sem escrita, só os "read" entram. Os "destructive" vão com
 * destructiveHint, para o cliente do agente pedir confirmação; os de efeito "reserved" (teto de gasto, liberar
 * permissões) vão marcados para só a pessoa responder (anthropic/requiresUserInteraction), mesmo num agente em modo auto.
 */
export interface McpPluginCommands {
  list(): Promise<PluginCommandEntry[]>
  invoker: CommandInvoker
  /** As páginas dos plugins ligados: a que declara containers dá <namespace>_containers_status. */
  pages?(): Promise<PluginPageEntry[]>
  /** O runtime e a instalação da página agora, pelo mesmo src/main/containers do app e da CLI. */
  containerStatus?(page: PluginPageEntry): Promise<{ runtime: RuntimeReport; status: ContainerStatus }>
  /** No app: a leitura do Git do plugin (cadastro e envio dos commits) em volta dos comandos que abrem trabalho. */
  repoPump?: RepoPump
}

/** O status da instalação para o agente: sem as linhas do Compose (a saída do docker) nem o caminho do runtime. */
export function agentContainerStatus(namespace: string, runtime: RuntimeReport, status: ContainerStatus): Record<string, unknown> {
  const op = status.op
  return {
    project: status.project,
    runtime: runtime.runtime ? { name: runtime.runtime.name, version: runtime.runtime.version } : null,
    problem: runtime.problem ? { code: runtime.problem.code, message: runtime.problem.message, ...(runtime.problem.hint && { hint: runtime.problem.hint }) } : null,
    configured: status.configured,
    url: status.url,
    port: status.port,
    services: status.services,
    lastOperation: op ? { kind: op.kind, running: op.running, step: op.step, ...(op.error && { error: op.error }), ...(op.code && { code: op.code }) } : null,
    ...(status.login && { login: status.login }),
    outdated: status.services.some((s) => s.outdated),
    // Subir, parar e remover mexem na máquina da pessoa: ficam com ela, no app ou no terminal.
    hint: `subir, parar e remover ficam com a pessoa: vvpost ${namespace} containers up|stop|down, ou a aba Instalação no app`
  }
}

/** <namespace>_containers_status: a instalação da página com containers, só leitura (a ajuda da CLI tem as outras operações). */
export function containerStatusTool(namespace: string, page: PluginPageEntry, read: NonNullable<McpPluginCommands['containerStatus']>): McpTool {
  const spec = page.containers!
  return {
    name: commandToolName(namespace, 'containers_status'),
    plugin: { id: page.pluginId, command: 'containers_status' },
    title: `${page.title}: instalação`,
    description:
      `A instalação de ${page.title} no Docker desta máquina (projeto ${spec.project}): o runtime, cada serviço com o estado, a saúde e se roda uma imagem antiga, o endereço e a última operação. ` +
      `Só leitura: subir, parar e remover ficam com a pessoa (no terminal: vvpost ${namespace} containers up|stop|down).`,
    inputSchema: { type: 'object', additionalProperties: false, properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async call() {
      try {
        const { runtime, status } = await read(page)
        return agentContainerStatus(namespace, runtime, status)
      } catch (err) {
        throw new ToolError((err as Error).message, { code: 'CONTAINERS_ERROR' })
      }
    }
  }
}

/**
 * A descrição do comando com a origem no fim, dentro do corte do cliente para ferramenta carregada de início
 * (Claude Code: 4.096 caracteres; o que passa some sem aviso): o texto do plugin encurta, a origem fica.
 */
export function pluginCommandDescription(entry: PluginCommandEntry): string {
  const { command } = entry
  const origin = `\n(Plugin ${entry.pluginName} ${entry.version}; no terminal: vvpost ${entry.namespace} ${command.name}.${entry.connector ? ` Fala com o conector ${entry.connector} do workspace.` : ''})`
  const room = MCP_UPFRONT_CUT - origin.length
  const text = command.description.length > room ? `${command.description.slice(0, Math.max(0, room - 1)).trimEnd()}…` : command.description
  return `${text}${origin}`
}

export function pluginCommandTool(entry: PluginCommandEntry, invoker: CommandInvoker, repoPump?: RepoPump): McpTool {
  const { command } = entry
  const write = command.access !== 'read'
  return {
    name: commandToolName(entry.namespace, command.name),
    title: command.title ?? `${entry.pluginName}: ${command.name}`,
    description: pluginCommandDescription(entry),
    inputSchema: commandInputSchema(entry),
    fromPlugin: true,
    plugin: { id: entry.pluginId, command: command.name },
    ...(command.effect && { effect: command.effect }),
    ...(command.effect === 'reserved' && { requiresPerson: true }),
    annotations: {
      readOnlyHint: !write,
      ...(write && { destructiveHint: command.access === 'destructive' }),
      openWorldHint: !!entry.connector
    },
    async call(input, ctx) {
      const workspace = await load(ctx)
      try {
        const value = await runPluginCommand({
          invoker,
          entry,
          args: argsFromTool(command, input),
          workspace,
          auth: ctx.auth,
          http: ctx.http,
          ...(typeof input['environment'] === 'string' && input['environment'] !== '' && { environment: input['environment'] }),
          agent: {
            ...(ctx.allowEnvironments && { allowEnvironments: ctx.allowEnvironments }),
            ...(ctx.protectedEnvironments && { protectedEnvironments: ctx.protectedEnvironments }),
            ...(ctx.origin && { origin: ctx.origin })
          },
          ...(ctx.signal && { signal: ctx.signal }),
          ...(repoPump && { repoPump })
        })
        // A resposta estruturada do MCP é um objeto: lista, texto e número vão em result.
        return value && typeof value === 'object' && !Array.isArray(value) ? withImages(value as Record<string, unknown>) : { result: value ?? null }
      } catch (err) {
        if (err instanceof CommandError) throw new ToolError(err.message, { code: err.code === 'USAGE' ? 'INVALID_ARGS' : err.code, ...(err.hint && { hint: err.hint }) })
        const e = err as Error & { code?: string }
        throw new ToolError(e.message, { code: typeof e.code === 'string' ? e.code : 'PLUGIN_ERROR' })
      }
    }
  }
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
/** Base64 de até ~1,5 MB por imagem e 4 imagens por resposta: um render para o chat ver, não um arquivo. */
const IMAGE_MAX_CHARS = 2_000_000
const IMAGES_MAX = 4
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

/**
 * O comando do plugin pode devolver imagens no campo imagens ([{mimeType, data}], data em base64), como o ler-arquivo
 * do relay do VVBuilder com um render: elas saem do JSON e vão como conteúdo image do MCP (TOOL_IMAGES). Só os tipos
 * de imagem de raster e até o teto; com qualquer item fora disso, o campo fica no JSON como veio e nada vira imagem.
 */
export function withImages(value: Record<string, unknown>): Record<string, unknown> {
  const raw = value['imagens']
  if (!Array.isArray(raw) || !raw.length || raw.length > IMAGES_MAX) return value
  const images: ToolImage[] = []
  for (const item of raw as unknown[]) {
    const o = item && typeof item === 'object' ? (item as Record<string, unknown>) : {}
    const mimeType = o['mimeType']
    const data = o['data']
    if (typeof mimeType !== 'string' || !IMAGE_TYPES.has(mimeType) || typeof data !== 'string' || !data || data.length > IMAGE_MAX_CHARS || data.length % 4 !== 0 || !BASE64.test(data)) return value
    images.push({ mimeType, data })
  }
  const { imagens: _imagens, ...rest } = value
  return { ...rest, imagens_anexadas: images.length, [TOOL_IMAGES]: images }
}

/** As ferramentas de agora: a lista dos plugins ligados, filtrada pelo modo do servidor. */
export async function pluginCommandTools(source: McpPluginCommands, readOnly: boolean): Promise<McpTool[]> {
  const entries = await source.list()
  const tools = entries.filter((e) => commandInMcp(e.command, readOnly)).map((e) => pluginCommandTool(e, source.invoker, source.repoPump))
  // Como na CLI: a página com containers de um plugin que tem comandos ganha o status no namespace dele.
  if (source.pages && source.containerStatus && entries.length) {
    const pages = await source.pages()
    const namespaces = new Map(entries.map((e) => [e.pluginId, e.namespace]))
    for (const [pluginId, namespace] of namespaces) {
      const page = pages.find((p) => p.pluginId === pluginId && p.containers)
      if (!page) continue
      const tool = containerStatusTool(namespace, page, source.containerStatus)
      if (!tools.some((t) => t.name === tool.name)) tools.push(tool)
    }
  }
  return tools
}
