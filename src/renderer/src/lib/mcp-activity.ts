import type { McpActivityEvent } from '@shared/ipc'
import { applyActivity, type AgentCall } from '@shared/mcp-activity'

export type { AgentCall }

type Listener = (calls: readonly AgentCall[]) => void

let calls: readonly AgentCall[] = []
const listeners = new Set<Listener>()
let unsubscribe: (() => void) | null = null

/** Acompanha as chamadas do agente; a primeira inscrição liga o canal com o processo principal. */
export function subscribeAgentCalls(listener: Listener): () => void {
  listeners.add(listener)
  unsubscribe ??= window.vvpost.onMcpActivity((events) => {
    calls = applyActivity(calls, events)
    for (const l of listeners) l(calls)
  })
  listener(calls)
  return () => {
    listeners.delete(listener)
    if (!listeners.size && unsubscribe) {
      unsubscribe()
      unsubscribe = null
    }
  }
}

export function clearAgentCalls(): void {
  calls = []
  for (const l of listeners) l(calls)
}

/** A linha da chamada, como o agente a fez: `write_docs_page { file: "docs/guia.md", edits }`. */
export const callLine = (c: AgentCall): string => (c.args ? `${c.tool} ${c.args}` : c.tool)
