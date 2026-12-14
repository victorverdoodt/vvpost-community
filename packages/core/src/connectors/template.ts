import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { ConfigError } from './errors'
import { t } from '../i18n'

/** Uma referência {{NOME}} sem valor no ambiente ativo. */
export class UnresolvedVariableError extends ConfigError {
  constructor(
    readonly variable: string,
    detail?: string,
    where: { environment?: string; secret?: boolean } = {}
  ) {
    // Variável dinâmica ({{$uuid}}, {{$totp}}) não se define no ambiente: sem atalho.
    super(
      detail ?? t('variável {ref} não definida no ambiente ativo', { ref: `{{${variable}}}` }),
      variable.startsWith('$') ? undefined : { kind: 'variable', name: variable, ...(where.environment && { environmentId: where.environment }), ...(where.secret && { secret: true }) }
    )
  }
}

export interface VariableScope {
  /** Valores do ambiente ativo, com os segredos já trocados pelos valores locais. */
  values: ReadonlyMap<string, string>
  /** Segredos declarados no ambiente mas sem valor no arquivo local. */
  missingSecrets?: ReadonlySet<string>
  /** Valores extras só deste contexto, ex.: $token na injeção do login. */
  extra?: Readonly<Record<string, string>>
  /** Id do ambiente ativo ('': sem ambiente; ausente: escopo que não vem de um ambiente), para a mensagem da variável que falta. */
  environment?: string
  /** Os ambientes do projeto que definem cada variável: a mensagem diz onde ela existe. */
  definedIn?: ReadonlyMap<string, readonly string[]>
}

/**
 * {{$webhookUrl}}: raiz do servidor de webhooks (a do túnel, se aberto). O fluxo com nó webhook
 * a recebe como extra; fora dele, a referência falha com a explicação.
 */
export const WEBHOOK_URL_VARIABLE = '$webhookUrl'

const PATTERN = /\{\{\s*([^{}]+?)\s*\}\}/g

/**
 * Troca {{VAR}} pelos valores do escopo. Variáveis dinâmicas começam com $:
 * $uuid, $timestamp (segundos), $isoTimestamp, $randomInt, $totp:VAR (código
 * TOTP de 6 dígitos a partir da semente base32 em VAR, para logins com MFA) e $webhookUrl.
 */
export function interpolate(text: string, scope: VariableScope): string {
  return resolve(text, scope, [])
}

/** Quantos níveis uma variável pode citar outra ({{A}} = "{{B}}/x"). */
const NESTING = 5

function resolve(text: string, scope: VariableScope, chain: readonly string[]): string {
  return text.replace(PATTERN, (_, raw: string) => {
    const name = raw.trim()
    const extra = scope.extra?.[name]
    if (extra !== undefined) return extra
    if (name.startsWith('$')) return dynamic(name, scope)
    const value = scope.values.get(name)
    if (value === undefined) throw unresolved(name, scope)
    // O valor de um ambiente pode citar outra variável (RESERVAS_URL = "{{BASE_URL}}/api"), e o --var da linha de comando
    // entra no mesmo escopo: resolve aqui, para a URL não sair com a chave crua.
    if (!value.includes('{{')) return value
    if (chain.includes(name) || chain.length >= NESTING) throw new ConfigError(t('variável {ref} cita a si mesma: {chain}', { ref: `{{${name}}}`, chain: [...chain, name].join(' → ') }))
    return resolve(value, scope, [...chain, name])
  })
}

/** Interpola todas as strings de um valor JSON (chaves ficam como estão). */
export function interpolateDeep(value: unknown, scope: VariableScope): unknown {
  if (typeof value === 'string') return interpolate(value, scope)
  if (Array.isArray(value)) return value.map((v) => interpolateDeep(v, scope))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, interpolateDeep(v, scope)]))
  }
  return value
}

function unresolved(name: string, scope: VariableScope): UnresolvedVariableError {
  const ref = `{{${name}}}`
  if (scope.missingSecrets?.has(name)) return new UnresolvedVariableError(name, t('segredo {ref} sem valor no cofre local', { ref }), { ...(scope.environment && { environment: scope.environment }), secret: true })
  // Escopo montado à mão (sem ambiente conhecido): a mensagem genérica.
  if (scope.environment === undefined) return new UnresolvedVariableError(name)
  const similar = similarVariable(name, [...scope.values.keys(), ...(scope.missingSecrets ?? [])])
  return new UnresolvedVariableError(name, missingVariableMessage(name, scope.environment, scope.definedIn?.get(name) ?? [], similar), { environment: scope.environment })
}

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]!
}

/**
 * A variável do ambiente com nome parecido com a que falta (LOJA_APIKEY para {{LOJA_API_KEY}}): igual
 * sem caixa, `_` e `-`, ou a até 2 letras de distância num nome de 6 ou mais. Só o nome, nunca o valor.
 */
export function similarVariable(name: string, candidates: Iterable<string>): string | undefined {
  const target = squash(name)
  let best: { name: string; d: number } | undefined
  for (const c of candidates) {
    if (c === name || c.startsWith('$')) continue
    const sc = squash(c)
    const d = sc === target ? 0 : target.length >= 6 ? distance(sc, target) : Infinity
    if (d <= 2 && (!best || d < best.d)) best = { name: c, d }
  }
  return best?.name
}

/**
 * A mensagem da variável que o ambiente ativo não define, a mesma no envio e na prontidão: diz se
 * falta escolher o ambiente ou em quais ambientes do projeto a variável existe.
 */
export function missingVariableMessage(name: string, environment: string | undefined, definedIn: readonly string[], similar?: string): string {
  const ref = `{{${name}}}`
  const base = missingVariableBase(ref, environment, definedIn)
  // O nome parecido vem antes de qualquer outra saída: corrigir a referência ou o nome é o que resolve, sem ir atrás do valor.
  return similar && environment
    ? `${base}; ${t('o ambiente tem {similar}, de nome parecido: corrija a referência no conector ou o nome no ambiente', { similar: `{{${similar}}}` })}`
    : base
}

function missingVariableBase(ref: string, environment: string | undefined, definedIn: readonly string[]): string {
  const list = definedIn.map((id) => `"${id}"`).join(', ')
  if (!environment) {
    return definedIn.length
      ? t('variável {ref} sem ambiente ativo: escolha um ambiente do projeto que a define ({list})', { ref, list })
      : t('variável {ref} sem ambiente ativo, e nenhum ambiente do projeto a define', { ref })
  }
  return definedIn.length
    ? t('variável {ref} não definida no ambiente "{env}" (definida em {list})', { ref, env: environment, list })
    : t('variável {ref} não definida no ambiente "{env}"', { ref, env: environment })
}

function dynamic(name: string, scope: VariableScope): string {
  switch (name) {
    case '$uuid':
    case '$guid':
      return randomUUID()
    case '$timestamp':
      return String(Math.floor(Date.now() / 1000))
    case '$isoTimestamp':
      return new Date().toISOString()
    case '$randomInt':
      return String(randomInt(0, 1001))
  }
  if (name === WEBHOOK_URL_VARIABLE) {
    throw new UnresolvedVariableError(
      name,
      t('{ref} só tem valor num fluxo com nó webhook, com o servidor de webhooks ligado (o fluxo liga o servidor sozinho)', { ref: `{{${name}}}` })
    )
  }
  if (name.startsWith('$capture.')) {
    throw new UnresolvedVariableError(
      name,
      t('{ref}: nenhum cenário de dependsOn capturou "{name}" (confira capture e dependsOn)', { ref: `{{${name}}}`, name: name.slice('$capture.'.length) })
    )
  }
  if (name.startsWith('$totp:')) {
    const variable = name.slice('$totp:'.length).trim()
    const seed = scope.values.get(variable)
    if (seed === undefined) throw unresolved(variable, scope)
    return totp(seed)
  }
  throw new UnresolvedVariableError(name, t('variável dinâmica desconhecida {ref}', { ref: `{{${name}}}` }))
}

/** TOTP (RFC 6238) com SHA-1, passo de 30 s e 6 dígitos: o padrão dos apps autenticadores. */
export function totp(base32Seed: string, now = Date.now()): string {
  const key = decodeBase32(base32Seed)
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 1000 / 30)))
  const hmac = createHmac('sha1', key).update(counter).digest()
  const offset = hmac[hmac.length - 1]! & 0x0f
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(code).padStart(6, '0')
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

function decodeBase32(text: string): Buffer {
  const clean = text.replace(/[\s=-]/g, '').toUpperCase()
  const bytes: number[] = []
  let bits = 0
  let acc = 0
  for (const ch of clean) {
    const v = BASE32.indexOf(ch)
    if (v < 0) throw new UnresolvedVariableError('$totp', t('semente TOTP inválida: use base32 (A-Z, 2-7)'))
    acc = (acc << 5) | v
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes.push((acc >> bits) & 0xff)
    }
  }
  return Buffer.from(bytes)
}
