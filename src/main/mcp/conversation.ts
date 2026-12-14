import { AsyncLocalStorage } from 'node:async_hooks'
import type { IncomingHttpHeaders } from 'node:http'

/**
 * A conversa do agente que fez a chamada, para as liberações "nesta conversa" (install_plugins): a central passa a
 * conversa dela na URL (`?conversa=<id>`, a URL é do app, não do agente), um cliente com sessão manda o
 * Mcp-Session-Id, e no HTTP+SSE vale a sessão do stream. Sem nada disso, a chamada não tem conversa e só cabem
 * "só desta vez" e "sempre".
 */

const scope = new AsyncLocalStorage<string>()
const KEY = /^[A-Za-z0-9._:-]{1,120}$/

export function conversationKey(url: URL, headers: IncomingHttpHeaders): string | undefined {
  const header = headers['mcp-session-id']
  const candidates: [string, string | null | undefined][] = [
    ['conversa', url.searchParams.get('conversa')],
    ['sessao', Array.isArray(header) ? header[0] : header],
    ['sse', url.searchParams.get('sessionId')]
  ]
  for (const [kind, value] of candidates) if (value && KEY.test(value)) return `${kind}:${value}`
  return undefined
}

export function inConversation<T>(key: string | undefined, fn: () => T): T {
  return key ? scope.run(key, fn) : fn()
}

/** A conversa da chamada em andamento; undefined fora do servidor HTTP do app ou sem conversa. */
export const currentConversation = (): string | undefined => scope.getStore()
