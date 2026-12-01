import type { AgentRunEvent } from '@shared/ipc'
import { applyActivity, type AgentCall } from '@shared/mcp-activity'

export type { AgentCall }

type Listener = (calls: readonly AgentCall[]) => void
/** Uma execução que o agente disparou: a chamada, a ferramenta e o que ela fez. */
export interface AgentRun {
  call: string
  tool: string
  at: string
  surface?: 'app' | 'stdio'
  run: AgentRunEvent
}
type RunListener = (run: AgentRun) => void

let calls: readonly AgentCall[] = []
const listeners = new Set<Listener>()
const runListeners = new Set<RunListener>()
let unsubscribe: (() => void) | null = null

/** Um canal só com o processo principal, ligado enquanto alguém acompanha chamadas ou execuções. */
function connect(): void {
  unsubscribe ??= window.vvpost.onMcpActivity((events) => {
    calls = applyActivity(calls, events)
    for (const l of listeners) l(calls)
    for (const e of events) {
      if (e.phase !== 'run' || !e.run) continue
      const run: AgentRun = { call: e.call, tool: e.tool, at: e.at, ...(e.surface && { surface: e.surface }), run: e.run }
      for (const l of runListeners) l(run)
    }
  })
}

function disconnect(): void {
  if (!listeners.size && !runListeners.size && unsubscribe) {
    unsubscribe()
    unsubscribe = null
  }
}

/** Acompanha as chamadas do agente; a primeira inscrição liga o canal com o processo principal. */
export function subscribeAgentCalls(listener: Listener): () => void {
  listeners.add(listener)
  connect()
  listener(calls)
  return () => {
    listeners.delete(listener)
    disconnect()
  }
}

/**
 * Acompanha as execuções do agente (execute_flow, execute_dry_run) para as telas que mostram as do
 * app: o Flow Studio acende os nós, os Testes preenchem a matriz e o Histórico relê.
 */
export function subscribeAgentRuns(listener: RunListener): () => void {
  runListeners.add(listener)
  connect()
  return () => {
    runListeners.delete(listener)
    disconnect()
  }
}

export function clearAgentCalls(): void {
  calls = []
  for (const l of listeners) l(calls)
}

/** A linha da chamada, como o agente a fez: `write_docs_page { file: "docs/guia.md", edits }`. */
export const callLine = (c: AgentCall): string => (c.args ? `${c.tool} ${c.args}` : c.tool)

