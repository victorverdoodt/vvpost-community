// O modo relay do MCP visto por uma página de plugin (vvpost.relay): sem dependência do main, para o renderer importar.

/**
 * As páginas que leem o modo relay do MCP (vvpost.relay): só a do VVBuilder, a mesma que mostra o pedido de acesso no
 * balão (services.ts, relayPairingFor). Outra página não fica sabendo que há um chat ligado ao VVPost.
 */
export const RELAY_PAGE_PLUGINS: readonly string[] = ['vvpost-vvbuilder']

/** O modo relay como a página o vê (vvpost.relay.status): sem o endereço do túnel, que leva o token, nem o log. */
export interface PageRelayState {
  status: 'off' | 'running' | 'ready' | 'error'
  tunnel: 'devtunnel' | 'cloudflare' | null
  /** O pedido de acesso do chat esperando a pessoa: o código e quanto falta para expirar. */
  pairing: { code: string; expiresInS: number } | null
  /** Por quanto tempo o acesso do chat segue liberado sem uso (0: travado). */
  unlockedForS: number
  /**
   * A campainha do relay (o Slack que acorda o agente): se está ligada e quando o agente respondeu ao último teste
   * (a linha Eventos do Início). Nunca o webhook.
   */
  bell: { on: boolean; eventsOkAt: string | null }
}

/** A campainha do McpRelayState reduzida a ligada e a data do último teste respondido. */
function pageBell(raw: unknown): PageRelayState['bell'] {
  const b = (raw ?? {}) as { on?: unknown; eventsOk?: { at?: unknown } | null }
  const at = b.eventsOk && typeof b.eventsOk.at === 'string' && !Number.isNaN(Date.parse(b.eventsOk.at)) ? new Date(b.eventsOk.at).toISOString() : null
  return { on: b.on === true, eventsOkAt: b.on === true ? at : null }
}

/** O estado do relay (McpRelayState) reduzido ao que a página pode ver. */
export function pageRelayState(raw: unknown): PageRelayState {
  const r = (raw ?? {}) as Record<string, unknown>
  const status = r.status === 'running' || r.status === 'ready' || r.status === 'error' ? r.status : 'off'
  const p = (r.pairing ?? null) as { code?: unknown; expiresInS?: unknown } | null
  const code = p && typeof p.code === 'string' ? p.code.trim().slice(0, 32) : ''
  const secs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0)
  return {
    status,
    tunnel: r.tunnel === 'devtunnel' || r.tunnel === 'cloudflare' ? r.tunnel : null,
    pairing: code ? { code, expiresInS: secs(p?.expiresInS) } : null,
    unlockedForS: secs(r.unlockedForS),
    bell: pageBell(r.bell)
  }
}
