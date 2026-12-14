import { t } from '../i18n'

/**
 * "Exigir TLS pós-quântico": toda requisição https só fecha o handshake com troca de chaves híbrida
 * com ML-KEM (X25519MLKEM768) em TLS 1.3, e http sem TLS só vai ao próprio computador. Contra o
 * "guardar agora, decifrar depois", quem grava o tráfego hoje não o abre com um computador
 * quântico amanhã.
 *
 * Quem exige: a configuração do cliente (Configurações › Rede no app, `--require-pq-tls` no CLI), a
 * variável VVPOST_REQUIRE_PQ_TLS e a política da organização (módulo Enterprise, setTlsPolicy).
 * Todas só ligam: nenhuma desliga o que outra exigiu.
 */
export const REQUIRE_PQ_TLS_ENV = 'VVPOST_REQUIRE_PQ_TLS'

export interface TlsPolicy {
  requirePostQuantum: boolean
  /** Quem exigiu, para a mensagem ("política da organização (cp.contoso.com/org)"). */
  source: string
}

let central: (() => TlsPolicy | null) | null = null

/** O módulo Enterprise diz se a organização exige TLS pós-quântico; null volta a valer só o local. */
export function setTlsPolicy(read: (() => TlsPolicy | null) | null): void {
  central = read
}

function envOn(): boolean {
  const raw = globalThis.process?.env?.[REQUIRE_PQ_TLS_ENV]?.trim().toLowerCase()
  return !!raw && raw !== '0' && raw !== 'false' && raw !== 'no'
}

/** Quem exige TLS pós-quântico agora, ou null quando ninguém exige. A organização vence na mensagem. */
export function postQuantumRequirement(local = false): string | null {
  const policy = central?.()
  if (policy?.requirePostQuantum) return policy.source
  if (envOn()) return t('variável {REQUIRE_PQ_TLS_ENV}', { REQUIRE_PQ_TLS_ENV })
  if (local) return t('configuração de rede')
  return null
}

/** Origem no próprio computador: http sem TLS segue valendo (servidor mock, webhooks, API local). */
export function isLoopbackHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || /^127\./.test(h)
}
