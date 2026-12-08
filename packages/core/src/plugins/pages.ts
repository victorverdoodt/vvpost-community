import type { LoadedWorkspace } from '../connectors/workspace'
import { sendHeadless } from '../connectors/headless'
import type { AuthEngine } from '../connectors/auth'
import type { HttpDispatcher } from '../http/dispatcher'
import { headerRecord } from '../flows/plugin-node'
import { createRequestGuard, type RequestPolicy } from '../policy/request-policy'
import { isHttpMethod, type PluginHttpRequest, type PluginHttpResult } from './protocol'
import type { PluginPageEntry } from './manager'
import { t } from '../i18n'

/**
 * Limites de uma página de plugin aberta (um guard por página, somando vvpost.request e o ctx.http do vvpost.call):
 * uma tela em laço não vira teste de carga contra a API do conector.
 */
export const PAGE_POLICY_DEFAULTS = {
  rate: { requests: 120, perMs: 60_000 },
  maxConcurrent: 6,
  maxTimeoutMs: 120_000
} as const satisfies Partial<RequestPolicy>

export interface PageSendContext {
  workspace: LoadedWorkspace
  auth: AuthEngine
  http: Pick<HttpDispatcher, 'send' | 'cancel'>
}

/** Chave de extra que vale "{{": o texto da página vai como está, sem virar {{VARIAVEL}} do ambiente. */
const OPEN = '$page:open'

/**
 * O que a página escreve nunca é interpolado: um `{{TOKEN}}` na URL, num header ou no corpo vai literal para a API,
 * para a página não pedir um segredo do ambiente e ler o eco dele na resposta. Só a baseUrl, os headers e a auth do
 * conector passam pelas variáveis.
 */
const literal = (text: string): string => text.split('{{').join(`{{${OPEN}}}`)

const denied = (message: string): PluginHttpResult => ({ ok: false, error: { code: 'POLICY_DENIED', message } })

/**
 * O envio de uma página: só pelo conector que o manifesto dela declara, só com URL relativa (a baseUrl e a auth são as
 * do conector, no ambiente escolhido) e com os limites de PAGE_POLICY_DEFAULTS. A página nunca vê a credencial: recebe
 * a resposta, como um nó de plugin.
 */
export function createPageSender(page: Pick<PluginPageEntry, 'pluginId' | 'id' | 'connector'>, idPrefix: string) {
  const guard = createRequestGuard({ actor: t('a página {pageId} do plugin {pluginId}', { pageId: page.id, pluginId: page.pluginId }), ...PAGE_POLICY_DEFAULTS })
  let sent = 0
  return async (request: PluginHttpRequest, environmentId: string | undefined, ctx: PageSendContext, signal: AbortSignal): Promise<PluginHttpResult> => {
    if (!page.connector) return denied(t('a página {pageId} não declara um conector (connector no manifesto)', { pageId: page.id }))
    if (!isHttpMethod(request.method)) return { ok: false, error: { code: 'INVALID_REQUEST', message: t('método HTTP inválido: {method}', { method: request.method }) } }
    if (!request.url.startsWith('/') || request.url.startsWith('//')) {
      return denied(t('a página só manda URL relativa ao conector {connector} (começando com /)', { connector: page.connector }))
    }
    if (!ctx.workspace.connectors.has(page.connector)) {
      return { ok: false, error: { code: 'CONNECTOR_MISSING', message: t('o workspace não tem o conector {connector}, que a página {pageId} usa', { connector: page.connector, pageId: page.id }) } }
    }
    const id = `${idPrefix}:${sent++}`
    const onAbort = () => ctx.http.cancel(id)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      const result = await sendHeadless(
        {
          id,
          method: request.method,
          url: literal(request.url),
          headers: request.headers.map((h) => ({ name: h.name, value: literal(h.value) })),
          ...(request.body !== undefined && { body: literal(request.body) }),
          ...(request.timeoutMs && { timeoutMs: request.timeoutMs }),
          connectorId: page.connector,
          ...(environmentId && { environmentId })
        },
        { workspace: ctx.workspace, auth: ctx.auth, http: ctx.http, signal, guard },
        { extra: { [OPEN]: '{{' } }
      )
      if (!result.ok) return { ok: false, error: result.error }
      const r = result.response
      return {
        ok: true,
        response: { status: r.status, statusText: r.statusText, headers: headerRecord(r.headers), body: r.body, truncated: r.truncated, durationMs: r.timings.totalMs }
      }
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  }
}

/**
 * O pedido que o HTML da página mandou (vvpost.request), conferido no host: método, URL em texto, headers como lista
 * ou objeto, corpo em texto ou objeto (vira JSON). Volta o motivo quando não serve.
 */
export function normalizePageRequest(raw: unknown): PluginHttpRequest | string {
  if (!raw || typeof raw !== 'object') return t('vvpost.request espera { method, url, headers, body }')
  const r = raw as Record<string, unknown>
  if (typeof r['url'] !== 'string' || !r['url'].trim()) return t('vvpost.request: url é obrigatória')
  const method = String(r['method'] ?? 'GET').toUpperCase()
  const headers: { name: string; value: string }[] = []
  const h = r['headers']
  if (Array.isArray(h)) {
    for (const x of h) if (x && typeof x === 'object' && 'name' in x) headers.push({ name: String(x.name), value: String((x as { value?: unknown }).value ?? '') })
  } else if (h && typeof h === 'object') {
    for (const [name, value] of Object.entries(h)) if (value !== undefined && value !== null) headers.push({ name, value: String(value) })
  }
  let body: string | undefined
  if (r['body'] !== undefined && r['body'] !== null) {
    if (typeof r['body'] === 'string') body = r['body']
    else {
      body = JSON.stringify(r['body'])
      if (!headers.some((x) => x.name.toLowerCase() === 'content-type')) headers.push({ name: 'content-type', value: 'application/json' })
    }
  }
  const timeoutMs = typeof r['timeoutMs'] === 'number' && r['timeoutMs'] > 0 ? Math.floor(r['timeoutMs']) : undefined
  return { method, url: r['url'], headers, ...(body !== undefined && { body }), ...(timeoutMs && { timeoutMs }) }
}
