import { t } from './i18n'

/**
 * Downloads internos do motor (catálogo e pacotes de plugins, drivers, kit de build, specs por URL, modelo da busca).
 * Fora do app vale o fetch do Node. O app troca pelo net.fetch do Electron, que usa o proxy do sistema (com PAC e
 * autenticação integrada) e os certificados do Windows, como o navegador: atrás de proxy corporativo o fetch do Node
 * não sai.
 */
let current: FetchImpl | null = null

export function setNetworkFetch(impl: FetchImpl | null): void {
  current = impl
}

const ENV_PROXY = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy']
let envProxyFetch: Promise<FetchImpl> | null = null

/**
 * Fora do app (CLI, MCP): o fetch do Node, ou o do undici pelo proxy de HTTPS_PROXY/HTTP_PROXY/NO_PROXY quando o
 * ambiente define um, como as requisições do CLI. Os certificados do sistema entram com NODE_USE_SYSTEM_CA=1.
 */
const nodeFetch: FetchImpl = async (url, init) => {
  if (!ENV_PROXY.some((k) => process.env[k])) return fetch(url, init)
  envProxyFetch ??= import('undici').then(({ fetch: undiciFetch, EnvHttpProxyAgent }) => {
    const dispatcher = new EnvHttpProxyAgent()
    return (u: string, i: RequestInit) => undiciFetch(u, { ...(i as object), dispatcher } as never) as unknown as Promise<Response>
  })
  return (await envProxyFetch)(url, init)
}

export const networkFetch: FetchImpl = (url, init) => (current ?? nodeFetch)(url, init)

/** Uma implementação de fetch. */
export type FetchImpl = (url: string, init: RequestInit) => Promise<Response>

/**
 * Por que a conexão falhou, em palavras de gente. O fetch do Node só diz "fetch failed" e guarda o motivo
 * em cause (código do undici ou do OpenSSL); o do Electron diz net::ERR_…. Os dois viram a mesma explicação.
 */
export function describeNetworkError(err: unknown): string {
  const e = err as { message?: string; code?: string; cause?: { code?: string; message?: string; cause?: { code?: string; message?: string } } }
  const code = e.cause?.code ?? e.cause?.cause?.code ?? e.code ?? ''
  const detail = e.cause?.message ?? e.cause?.cause?.message ?? e.message ?? String(err)
  const text = `${code} ${detail}`
  if (/CERT|SSL|TLS|ISSUER|SELF_SIGNED|ERR_CERT_|ERR_SSL_/i.test(text)) {
    return t('o certificado HTTPS não foi reconhecido ({detail}); um antivírus ou proxy que inspeciona HTTPS costuma causar isso', { detail: code || detail })
  }
  if (/ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED/i.test(text)) return t('o endereço não foi encontrado (DNS); confira a conexão com a internet')
  if (/ERR_INTERNET_DISCONNECTED|ENETUNREACH/i.test(text)) return t('sem conexão com a internet')
  if (/PROXY|ERR_TUNNEL/i.test(text)) return t('o proxy do sistema recusou a conexão ({detail})', { detail: code || detail })
  if (/ETIMEDOUT|TIMEOUT|TIMED_OUT|AbortError|TimeoutError/i.test(`${text} ${(err as Error)?.name ?? ''}`)) return t('a conexão demorou demais e foi cancelada')
  if (/ECONNREFUSED|ECONNRESET|ERR_CONNECTION_/i.test(text)) return t('a conexão foi recusada ou interrompida ({detail})', { detail: code || detail })
  return code && !detail.includes(code) ? `${detail} (${code})` : detail
}

