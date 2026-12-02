import type { McpActivityEvent } from './ipc'

/** Uma chamada do agente: o início e, quando responde, o resumo ou o erro. */
export interface AgentCall {
  call: string
  tool: string
  args?: string
  at: string
  done: boolean
  result?: string
  error?: string
  ms?: number
  surface?: 'app' | 'stdio'
  /** Só lê (ferramenta com readOnlyHint, resource, skill ou prompt): o log agrupa as seguidas. */
  readOnly?: boolean
}

/** Chamadas guardadas na sessão do app (o painel MCP & IA mostra todas; a caixa ao vivo, as últimas). */
const MAX_CALLS = 200

/** Junta os eventos às chamadas já vistas, na ordem de início. O fim sem início vira uma chamada só. */
export function applyActivity(calls: readonly AgentCall[], events: readonly McpActivityEvent[]): AgentCall[] {
  const next = [...calls]
  for (const e of events) {
    // As execuções que a chamada disparou vão para as telas delas (agent-runs), não para a lista de chamadas.
    if (e.phase === 'run') continue
    const at = next.findIndex((c) => c.call === e.call)
    const base: AgentCall = at >= 0 ? next[at]! : { call: e.call, tool: e.tool, at: e.at, done: false, ...(e.surface && { surface: e.surface }), ...(e.readOnly && { readOnly: true }) }
    // O fim traz os argumentos (já sanitizados), além do resultado.
    const withArgs = e.args !== undefined ? { ...base, args: e.args } : base
    const merged: AgentCall =
      e.phase === 'start'
        ? withArgs
        : { ...withArgs, done: true, ...(e.result !== undefined && { result: e.result }), ...(e.error !== undefined && { error: e.error }), ...(e.ms !== undefined && { ms: e.ms }) }
    if (at >= 0) next[at] = merged
    else next.push(merged)
  }
  return next.length > MAX_CALLS ? next.slice(-MAX_CALLS) : next
}
