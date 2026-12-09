import { argsFromTool, commandInMcp, commandInputSchema, commandToolName, type PluginCommandEntry } from '@vvpost/core/plugins/commands'
import { CommandError, runPluginCommand, type CommandInvoker } from '../plugin-commands'
import { load, ToolError, type McpTool } from './tools'

/**
 * As ferramentas que os plugins ligados acrescentam ao MCP (contributes.commands): <namespace>_<comando>, lidas dos
 * manifestos na listagem (nenhum processo sobe para isso) e rodadas no processo do plugin na chamada. Comando "person"
 * nunca vira ferramenta; num servidor somente leitura ou sem escrita, só os "read" entram. Os "destructive" vão com
 * destructiveHint, para o cliente do agente pedir confirmação.
 */
export interface McpPluginCommands {
  list(): Promise<PluginCommandEntry[]>
  invoker: CommandInvoker
}

export function pluginCommandTool(entry: PluginCommandEntry, invoker: CommandInvoker): McpTool {
  const { command } = entry
  const write = command.access !== 'read'
  return {
    name: commandToolName(entry.namespace, command.name),
    title: command.title ?? `${entry.pluginName}: ${command.name}`,
    description: `${command.description}\n(Plugin ${entry.pluginName} ${entry.version}; no terminal: vvpost ${entry.namespace} ${command.name}.${entry.connector ? ` Fala com o conector ${entry.connector} do workspace.` : ''})`,
    inputSchema: commandInputSchema(entry),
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
            ...(ctx.protectedEnvironments && { protectedEnvironments: ctx.protectedEnvironments })
          },
          ...(ctx.signal && { signal: ctx.signal })
        })
        // A resposta estruturada do MCP é um objeto: lista, texto e número vão em result.
        return value && typeof value === 'object' && !Array.isArray(value) ? value : { result: value ?? null }
      } catch (err) {
        if (err instanceof CommandError) throw new ToolError(err.message, { code: err.code === 'USAGE' ? 'INVALID_ARGS' : err.code, ...(err.hint && { hint: err.hint }) })
        const e = err as Error & { code?: string }
        throw new ToolError(e.message, { code: typeof e.code === 'string' ? e.code : 'PLUGIN_ERROR' })
      }
    }
  }
}

/** As ferramentas de agora: a lista dos plugins ligados, filtrada pelo modo do servidor. */
export async function pluginCommandTools(source: McpPluginCommands, readOnly: boolean): Promise<McpTool[]> {
  const entries = await source.list()
  return entries.filter((e) => commandInMcp(e.command, readOnly)).map((e) => pluginCommandTool(e, source.invoker))
}
