import type { HttpMethod } from '../types'
import { t } from '../i18n'

/**
 * Permissões e limites de quem dispara requisições sem um humano olhando cada uma
 *: a IA pelo MCP e os plugins. Valem para a requisição
 * do chamador, já com a herança aplicada; o fluxo de auth do conector (token
 * endpoint, login) foi escrito no workspace e não passa por aqui.
 */
export interface RequestPolicy {
  /** Quem dispara, para as mensagens: "a IA (MCP)", "o plugin acme". */
  actor: string
  /** Métodos permitidos; ausente: todos. */
  allowMethods?: ReadonlySet<HttpMethod>
  /**
   * Origens permitidas ("https://api.exemplo.com", "https://*.exemplo.com",
   * "http://localhost:*"); ausente: qualquer uma.
   */
  allowOrigins?: readonly string[]
  /** Ambientes em que pode disparar ("" é sem ambiente); ausente: todos. */
  allowEnvironments?: ReadonlySet<string>
  /** Total de requisições na vida do guard (uma chamada de ferramenta, uma execução de nó). */
  maxRequests?: number
  /** Janela deslizante: no máximo `requests` em `perMs`. */
  rate?: { requests: number; perMs: number }
  /**
   * Com a janela cheia, espera a vaga (no máximo `perMs`) em vez de recusar: um lote grande ou um
   * polling longo fica mais lento, não falha. Sem ele, passar da taxa é recusa.
   */
  throttle?: boolean
  /** Requisições ao mesmo tempo; as outras esperam a vez. */
  maxConcurrent?: number
  /**
   * maxConcurrent vale por ambiente: cada ambiente é outra API, e um lote em três ambientes não põe
   * um na fila do outro. A taxa e o orçamento continuam valendo para o guard inteiro.
   */
  concurrencyPerEnvironment?: boolean
  /** Teto do timeout pedido pelo chamador. */
  maxTimeoutMs?: number
}

export interface PolicyRequest {
  method: HttpMethod
  url: string
  environmentId?: string
  timeoutMs?: number
}

export type PolicyDecision = { ok: true; timeoutMs?: number; release: () => void } | { ok: false; message: string }

export interface RequestGuard {
  readonly policy: RequestPolicy
  /**
   * Confere a requisição e espera a vez dela. Com ok, `release` precisa ser chamado
   * quando a resposta chegar; `timeoutMs` é o timeout já limitado pelo teto.
   */
  admit(request: PolicyRequest, signal?: AbortSignal): Promise<PolicyDecision>
  /** Quantas requisições passaram. */
  readonly count: number
}

/** Limites padrão da IA pelo MCP: um agente em laço não vira teste de carga. */
export const MCP_POLICY_DEFAULTS = {
  rate: { requests: 60, perMs: 60_000 },
  throttle: true,
  maxConcurrent: 4,
  concurrencyPerEnvironment: true,
  maxTimeoutMs: 60_000
} as const satisfies Partial<RequestPolicy>

/**
 * Limites padrão dos disparos por webhook (um guard por servidor): um remetente em laço,
 * ou um fluxo que manda evento para o próprio servidor, não vira teste de carga.
 */
export const WEBHOOK_POLICY_DEFAULTS = {
  rate: { requests: 60, perMs: 60_000 },
  maxConcurrent: 4,
  maxTimeoutMs: 60_000
} as const satisfies Partial<RequestPolicy>

/** Limites padrão de uma execução de nó de plugin. */
export const PLUGIN_POLICY_DEFAULTS = {
  maxRequests: 100,
  maxConcurrent: 6,
  maxTimeoutMs: 120_000
} as const satisfies Partial<RequestPolicy>

export function createRequestGuard(policy: RequestPolicy, now: () => number = Date.now): RequestGuard {
  const origins = policy.allowOrigins?.map(parseOriginPattern)
  const recent: number[] = []
  /** Vagas de concorrência por ambiente (concurrencyPerEnvironment) ou uma só, na chave "". */
  const lanes = new Map<string, { active: number; waiting: (() => void)[] }>()
  const laneOf = (req: PolicyRequest) => {
    const key = policy.concurrencyPerEnvironment ? (req.environmentId ?? '') : ''
    let lane = lanes.get(key)
    if (!lane) lanes.set(key, (lane = { active: 0, waiting: [] }))
    return lane
  }
  let count = 0

  function check(req: PolicyRequest): string | null {
    if (policy.allowMethods && !policy.allowMethods.has(req.method)) {
      return t('{actor} não pode usar {method} (permitidos: {x3})', { actor: policy.actor, method: req.method, x3: [...policy.allowMethods].join(', ') || t('nenhum') })
    }
    const env = req.environmentId ?? ''
    if (policy.allowEnvironments && !policy.allowEnvironments.has(env)) {
      return t('{actor} não pode disparar no ambiente {env}', { actor: policy.actor, env: env ? `"${env}"` : t('(sem ambiente)') })
    }
    if (origins) {
      let url: URL
      try {
        url = new URL(req.url)
      } catch {
        return t('URL inválida: {url}', { url: req.url })
      }
      if (!origins.some((o) => o(url))) return t('{actor} não pode enviar para {origin} (fora das origens permitidas)', { actor: policy.actor, origin: url.origin })
    }
    if (policy.maxRequests !== undefined && count >= policy.maxRequests) {
      return t('{actor} passou do limite de {maxRequests} requisições por execução', { actor: policy.actor, maxRequests: policy.maxRequests })
    }
    const wait = rateWaitMs()
    if (wait > 0 && !policy.throttle) return rateMessage(wait)
    return null
  }

  /** Quanto falta para abrir uma vaga na janela da taxa; 0 com vaga. */
  function rateWaitMs(): number {
    if (!policy.rate) return 0
    const cutoff = now() - policy.rate.perMs
    while (recent.length && recent[0]! <= cutoff) recent.shift()
    return recent.length >= policy.rate.requests ? Math.max(1, recent[0]! + policy.rate.perMs - now()) : 0
  }

  const rateMessage = (waitMs: number) =>
    t('{actor} passou do limite de {requests} requisições em {x3} s; tente de novo em {x4} s', { actor: policy.actor, requests: policy.rate!.requests, x3: policy.rate!.perMs / 1000, x4: Math.ceil(waitMs / 1000) })

  /** Com throttle, espera a janela abrir (cancelável); devolve false se cancelada. */
  async function waitForRate(signal?: AbortSignal): Promise<boolean> {
    for (let wait = rateWaitMs(); wait > 0; wait = rateWaitMs()) {
      if (signal?.aborted) return false
      const ok = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', cancel)
          resolve(true)
        }, wait)
        const cancel = () => {
          clearTimeout(timer)
          resolve(false)
        }
        signal?.addEventListener('abort', cancel, { once: true })
      })
      if (!ok) return false
    }
    return true
  }

  /** Reserva uma vaga de concorrência; a vaga de quem termina passa direto para o próximo da fila. */
  async function acquire(lane: { active: number; waiting: (() => void)[] }, signal?: AbortSignal): Promise<boolean> {
    const { waiting } = lane
    if (policy.maxConcurrent === undefined || lane.active < policy.maxConcurrent) {
      lane.active++
      return true
    }
    return new Promise((resolve) => {
      const go = () => {
        signal?.removeEventListener('abort', cancel)
        resolve(true)
      }
      const cancel = () => {
        const i = waiting.indexOf(go)
        if (i >= 0) waiting.splice(i, 1)
        resolve(false)
      }
      waiting.push(go)
      signal?.addEventListener('abort', cancel, { once: true })
    })
  }

  function releaseSlot(lane: { active: number; waiting: (() => void)[] }): void {
    const next = lane.waiting.shift()
    if (next) next()
    else lane.active--
  }

  return {
    policy,
    get count() {
      return count
    },
    async admit(req, signal) {
      // Conferido antes e depois da fila: um limite alcançado enquanto esperava também vale.
      const early = check(req)
      if (early) return { ok: false, message: early }
      const lane = laneOf(req)
      if (!(await acquire(lane, signal))) return { ok: false, message: t('Requisição cancelada') }
      // Com throttle, a vaga de concorrência espera a janela da taxa abrir.
      // Da última conferência até reservar a vaga na janela não há await: dois na fila não pegam a mesma vaga.
      if (policy.throttle) {
        do {
          if (!(await waitForRate(signal))) {
            releaseSlot(lane)
            return { ok: false, message: t('Requisição cancelada') }
          }
        } while (rateWaitMs() > 0)
      }
      const late = check(req)
      if (late) {
        releaseSlot(lane)
        return { ok: false, message: late }
      }
      count++
      if (policy.rate) recent.push(now())
      let released = false
      const timeoutMs =
        policy.maxTimeoutMs === undefined ? req.timeoutMs : Math.min(req.timeoutMs ?? policy.maxTimeoutMs, policy.maxTimeoutMs)
      return {
        ok: true,
        ...(timeoutMs !== undefined && { timeoutMs }),
        release() {
          if (released) return
          released = true
          releaseSlot(lane)
        }
      }
    }
  }
}

/**
 * "https://api.exemplo.com" (origem exata), "https://*.exemplo.com" (subdomínios,
 * não o domínio puro) e "http://localhost:*" (qualquer porta). Sem porta, vale a
 * padrão do esquema.
 */
export function parseOriginPattern(pattern: string): (url: URL) => boolean {
  const m = /^(https?):\/\/(\*\.)?([^/:*]+)(?::(\d+|\*))?\/?$/i.exec(pattern.trim())
  if (!m) throw new Error(t('origem inválida "{pattern}": use https://host, https://*.dominio ou http://host:porta', { pattern }))
  const [, scheme, wildcard, host, port] = m
  const defaultPort = scheme!.toLowerCase() === 'https' ? '443' : '80'
  const wantPort = port ?? defaultPort
  const wantHost = host!.toLowerCase()
  return (url) => {
    if (url.protocol !== `${scheme!.toLowerCase()}:`) return false
    const urlPort = url.port || defaultPort
    if (wantPort !== '*' && urlPort !== wantPort) return false
    const h = url.hostname.toLowerCase()
    return wildcard ? h.endsWith(`.${wantHost}`) : h === wantHost
  }
}

/**
 * Orçamento padrão de uma chamada da IA pelo MCP (--max-requests troca): execuções de cenário num
 * lote, ou requisições de um fluxo com as tentativas de polling. A taxa por minuto do guard continua
 * valendo entre as chamadas, então um orçamento maior deixa a chamada mais longa, não mais rápida.
 */
export const MCP_MAX_REQUESTS = 200

/**
 * Um orçamento por chamada sobre um guard compartilhado: a taxa e a concorrência continuam do
 * guard, e esta chamada manda no máximo `max` requisições (as tentativas de polling contam).
 */
export function withBudget(guard: RequestGuard, max: number): RequestGuard {
  let used = 0
  return {
    policy: guard.policy,
    get count() {
      return used
    },
    async admit(req, signal) {
      if (used >= max) return { ok: false, message: t('{actor} passou do limite de {max} requisições por chamada', { actor: guard.policy.actor, max }) }
      used++
      const decision = await guard.admit(req, signal)
      if (!decision.ok) used--
      return decision
    }
  }
}
