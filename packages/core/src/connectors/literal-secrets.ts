import type { Connector } from '@vvpost/schemas'
import { SENSITIVE_HEADERS } from '../secrets'

const hasVariable = (value: string) => /\{\{\s*[^}]+\}\}/.test(value)

/**
 * Campos de credencial com valor literal (sem nenhuma {{VAR}}): auth, passphrase do
 * mTLS e headers de nome sensível, inclusive os dos cenários.
 */
export function literalSecrets(connector: Connector): string[] {
  const found: string[] = []
  const check = (path: string, value: unknown) => {
    if (typeof value === 'string' && value.trim() && !hasVariable(value)) found.push(path)
  }
  const headers = (path: string, h: Record<string, string | null> | null | undefined) => {
    for (const [name, value] of Object.entries(h ?? {})) {
      if (SENSITIVE_HEADERS.has(name.toLowerCase())) check(`${path}.${name}`, value)
    }
  }
  const auth = connector.config?.auth
  if (auth?.type === 'bearer') check('auth.token', auth.token)
  if (auth?.type === 'apiKey') check('auth.value', auth.value)
  if (auth?.type === 'basic') check('auth.password', auth.password)
  if (auth?.type === 'oauth2') {
    check('auth.clientSecret', auth.clientSecret)
    check('auth.password', auth.password)
  }
  if (auth?.type === 'login') headers('auth.request.headers', auth.request.headers)
  if (auth?.type === 'digest' || auth?.type === 'ntlm') check('auth.password', auth.password)
  if (auth?.type === 'awsSigV4') {
    check('auth.secretAccessKey', auth.secretAccessKey)
    check('auth.sessionToken', auth.sessionToken)
  }
  if (auth?.type === 'oauth1') {
    check('auth.consumerSecret', auth.consumerSecret)
    check('auth.tokenSecret', auth.tokenSecret)
  }
  check('tls.passphrase', connector.config?.tls?.passphrase)
  headers('headers', connector.config?.headers)
  for (const e of connector.endpoints ?? []) {
    headers(`${e.id}.headers`, e.headers)
    for (const s of e.scenarios ?? []) headers(`${e.id}/${s.id}.headers`, rejectsAuth(s) ? placeholdersOut(s.overrides?.headers) : s.overrides?.headers)
  }
  return found
}

/**
 * O cenário que confere a recusa da auth (status 401 ou 403): o token errado de propósito ("Bearer invalido") não é
 * credencial. Benchmark de 14/12, mudar-auth: o teste do 401 voltava recusado em 3 de 4 rodadas.
 */
export function rejectsAuth(s: { assertions?: readonly unknown[] }): boolean {
  return (s.assertions ?? []).some((a) => {
    const x = a as { target?: unknown; operator?: unknown; expected?: unknown }
    return x.target === 'status' && (x.operator === undefined || x.operator === 'equals') && (x.expected === 401 || x.expected === 403 || x.expected === '401' || x.expected === '403')
  })
}

/**
 * Valor que diz que é inválido (invalido, token-errado, expired, fake, xxx): só letras, hífen ou sublinhado, até 32, sem
 * dígito, e com uma palavra de recusa. "Bearer abc" segue sendo credencial.
 */
export function isPlaceholderCredential(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const token = value.trim().replace(/^(bearer|basic|token|apikey)\s+/i, '')
  return /^[\p{L}_-]{1,32}$/u.test(token) && /inv[aá]lid|errad|wrong|incorret|expir|venci|revog|revok|fake|fals|bogus|dummy|inexist|^x+$/iu.test(token)
}

/** Os headers sem os valores que não têm como ser chave (para o cenário que confere a recusa da auth). */
export function placeholdersOut<T>(h: Record<string, T> | null | undefined): Record<string, T> | undefined {
  return h ? Object.fromEntries(Object.entries(h).filter(([, v]) => !isPlaceholderCredential(v))) : undefined
}
