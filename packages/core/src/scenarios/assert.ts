import { validateJsonSchema } from '@vvpost/schemas'
import type { ResponseExample } from '@vvpost/schemas'
import type { AssertionResult, HttpResponseData, ScenarioAssertion } from '../types'
import { t } from '../i18n'

const PREVIEW_CHARS = 200

/** Resposta já lida uma vez: o corpo é parseado só uma vez para todas as asserções do cenário. */
export interface AssertionSubject {
  status: number
  responseTimeMs: number
  headers: HttpResponseData['headers']
  /** Corpo como JSON quando dá para parsear, senão o texto; undefined com corpo vazio. */
  body: unknown
  bodyIsJson: boolean
  truncated: boolean
}

export function toSubject(res: HttpResponseData): AssertionSubject {
  let body: unknown = res.body === '' ? undefined : res.body
  let bodyIsJson = false
  if (res.body.trim() && !res.truncated) {
    try {
      body = JSON.parse(res.body)
      bodyIsJson = true
    } catch {
      // texto puro
    }
  }
  return {
    status: res.status,
    responseTimeMs: res.timings.totalMs,
    headers: res.headers,
    body,
    bodyIsJson,
    truncated: res.truncated
  }
}

/**
 * Motor de asserções declarativas. Alvos: status, responseTimeMs, body,
 * body.<caminho> (com .chave e [índice]) e headers.<nome> (sem diferenciar maiúsculas).
 * Nunca lança: problema na asserção vira falha com a explicação. `examples` são as respostas de
 * exemplo do endpoint, que matchesExample usa (o schema do exemplo do mesmo status da resposta).
 */
export function evaluateAssertion(assertion: ScenarioAssertion, subject: AssertionSubject, examples: readonly ResponseExample[] = []): AssertionResult {
  const { target, operator, expected } = assertion
  const found = readTarget(target, subject)
  const actual = found.value
  const result = (passed: boolean, message: string): AssertionResult => ({
    ...assertion,
    passed,
    ...(actual !== undefined && { actual: actualValue(actual) }),
    message
  })
  if (found.problem && operator !== 'notExists') return result(false, found.problem)

  // Headers sempre chegam como texto: "42" vale como 42 neles, e só neles.
  const loose = target.startsWith('headers.')
  const want = preview(expected)

  switch (operator) {
    case 'exists':
      return actual === undefined ? result(false, t('{target} não existe na resposta', { target })) : result(true, `${target} existe`)
    case 'notExists':
      return actual === undefined ? result(true, t('{target} não existe', { target })) : result(false, t('{target} existe na resposta', { target }))
    case 'equals':
    case 'notEquals': {
      if (actual === undefined) return result(false, t('{target} não existe na resposta', { target }))
      const same = sameValue(actual, expected, loose)
      if (operator === 'equals') return same ? result(true, `${target} = ${want}`) : result(false, t('esperado {want}, recebido {actual}', { want, actual: preview(actual) }))
      return same ? result(false, t('{target} não deveria ser {want}', { target, want })) : result(true, `${target} ≠ ${want}`)
    }
    case 'lessThan':
    case 'lessThanOrEqual':
    case 'greaterThan':
    case 'greaterThanOrEqual': {
      const n = toNumber(actual, loose)
      if (typeof expected !== 'number') return result(false, t('expected deve ser um número'))
      if (n === undefined) {
        return result(false, actual === undefined ? t('{target} não existe na resposta', { target }) : t('{target} não é um número', { target }))
      }
      const [ok, symbol] = compare(operator, n, expected)
      return ok ? result(true, `${n} ${symbol} ${expected}`) : result(false, t('esperado {want}, recebido {actual}', { want: `${symbol} ${expected}`, actual: n }))
    }
    case 'contains': {
      if (actual === undefined) return result(false, t('{target} não existe na resposta', { target }))
      return contains(actual, expected)
        ? result(true, t('{target} contém {want}', { target, want }))
        : result(false, t('{target} não contém {want}', { target, want }))
    }
    case 'matches': {
      if (typeof expected !== 'string') return result(false, t('expected deve ser uma expressão regular em texto'))
      let regex: RegExp
      try {
        regex = toRegExp(expected)
      } catch (err) {
        return result(false, t('expressão regular inválida: {message}', { message: (err as Error).message }))
      }
      if (typeof actual !== 'string' && typeof actual !== 'number') {
        return result(false, actual === undefined ? t('{target} não existe na resposta', { target }) : t('{target} não é texto', { target }))
      }
      return regex.test(String(actual)) ? result(true, t('{target} casa com {regex}', { target, regex: String(regex) })) : result(false, t('{x1} não casa com {regex}', { x1: preview(actual), regex: String(regex) }))
    }
    case 'matchesSchema': {
      if (!isRecord(expected)) return result(false, t('expected deve ser um JSON Schema (objeto)'))
      if (actual === undefined) return result(false, t('{target} não existe na resposta', { target }))
      return followsSchema(expected, actual, t('{target} segue o schema', { target }), t('fora do schema'), result)
    }
    case 'matchesExample': {
      // O exemplo do mesmo status que tem schema (ou, sem schema, o que declara Content-Type); vários
      // com o mesmo status: vale o primeiro. O Content-Type do exemplo também é contrato: a resposta
      // traz um só, com o mesmo tipo (header duplicado ou outro tipo falha).
      const example =
        examples.find((e) => e.status === subject.status && isRecord(e.schema)) ?? examples.find((e) => e.status === subject.status && exampleContentType(e) !== undefined)
      if (!example) return result(false, t('nenhum exemplo de resposta {status} com schema neste endpoint', { status: subject.status }))
      const want = exampleContentType(example)
      if (want !== undefined) {
        const got = subject.headers.filter((h) => h.name.toLowerCase() === 'content-type').flatMap((h) => h.value.split(/,(?=\s*[\w.+-]+\/)/))
        const media = (v: string) => v.split(';')[0]!.trim().toLowerCase()
        if (got.length !== 1 || media(got[0]!) !== media(want)) {
          return result(false, t('o Content-Type da resposta ({got}) não é o do exemplo "{name}" ({want})', { got: got.map((v) => v.trim()).join(', ') || '—', name: example.name, want }))
        }
      }
      if (!isRecord(example.schema)) return result(true, t('o Content-Type da resposta é o do exemplo "{name}"', { name: example.name }))
      if (actual === undefined) return result(false, t('{target} não existe na resposta', { target }))
      return followsSchema(example.schema, actual, t('{target} segue o schema do exemplo "{name}"', { target, name: example.name }), t('fora do schema do exemplo "{name}"', { name: example.name }), result)
    }
    default:
      return result(false, `operador desconhecido "${String(operator)}"`)
  }
}

function exampleContentType(e: ResponseExample): string | undefined {
  return Object.entries(e.headers ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1]
}

function followsSchema(
  schema: Record<string, unknown>,
  actual: unknown,
  ok: string,
  failed: string,
  result: (passed: boolean, message: string) => AssertionResult
): AssertionResult {
  const validation = validateJsonSchema(schema, actual)
  if (validation.ok) return result(true, ok)
  const issues = validation.issues.slice(0, 3).map((i) => `${i.path || '/'}: ${i.message}`)
  const more = validation.issues.length > 3 ? ` (+${validation.issues.length - 3})` : ''
  return result(false, `${failed}: ${issues.join('; ')}${more}`)
}

/** Lê um alvo (status, body, body.<caminho>, headers.<nome>) da resposta; usado também pelo capture dos cenários. */
export function readTarget(target: string, s: AssertionSubject): { value: unknown; problem?: string } {
  if (target === 'status') return { value: s.status }
  if (target === 'responseTimeMs') return { value: s.responseTimeMs }
  if (target === 'body') return { value: s.body }
  if (target.startsWith('headers.')) {
    const name = target.slice('headers.'.length).toLowerCase()
    const values = s.headers.filter((h) => h.name.toLowerCase() === name).map((h) => h.value)
    return { value: values.length ? values.join(', ') : undefined }
  }
  if (target.startsWith('body.') || target.startsWith('body[')) {
    if (!s.bodyIsJson) {
      const problem =
        s.body === undefined
          ? t('resposta sem corpo')
          : s.truncated
            ? t('corpo grande demais para ler como JSON (cortado em 10 MB)')
            : t('o corpo da resposta não é JSON')
      return { value: undefined, problem }
    }
    let current = s.body
    for (const part of target.slice('body'.length).match(/[^.[\]]+/g) ?? []) {
      const key = part.replace(/^(["'])(.*)\1$/, '$2')
      if (Array.isArray(current) && /^\d+$/.test(key)) current = current[Number(key)]
      // body.itens.length: o tamanho da lista (os agentes escrevem assim; antes caía em "sem valor").
      else if (Array.isArray(current) && key === 'length') current = current.length
      else if (isRecord(current) && Object.hasOwn(current, key)) current = current[key]
      else return { value: undefined }
    }
    return { value: current }
  }
  return { value: undefined, problem: `alvo desconhecido "${target}"` }
}

function sameValue(actual: unknown, expected: unknown, loose: boolean): boolean {
  if (loose && typeof actual === 'string' && (typeof expected === 'number' || typeof expected === 'boolean')) {
    return actual.trim() === String(expected)
  }
  return deepEqual(actual, expected)
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]))
  if (isRecord(a) && isRecord(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && deepEqual(a[k], b[k]))
  }
  return false
}

/**
 * Texto contém o trecho; lista contém o item; objeto contém as chaves e valores
 * de `expected` (subconjunto) ou, com `expected` em texto, a chave.
 */
function contains(actual: unknown, expected: unknown): boolean {
  if (typeof actual === 'string') return actual.includes(typeof expected === 'string' ? expected : JSON.stringify(expected))
  if (Array.isArray(actual)) return actual.some((item) => deepEqual(item, expected) || (isRecord(expected) && isSubset(item, expected)))
  if (isRecord(actual)) return typeof expected === 'string' ? Object.hasOwn(actual, expected) : isSubset(actual, expected)
  return false
}

function isSubset(actual: unknown, expected: unknown): boolean {
  if (!isRecord(expected)) return deepEqual(actual, expected)
  return isRecord(actual) && Object.entries(expected).every(([k, v]) => Object.hasOwn(actual, k) && isSubset(actual[k], v))
}

function toNumber(value: unknown, loose: boolean): number | undefined {
  if (typeof value === 'number') return value
  if (loose && typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value)
  return undefined
}

function compare(operator: 'lessThan' | 'lessThanOrEqual' | 'greaterThan' | 'greaterThanOrEqual', a: number, b: number): [boolean, string] {
  switch (operator) {
    case 'lessThan':
      return [a < b, '<']
    case 'lessThanOrEqual':
      return [a <= b, '≤']
    case 'greaterThan':
      return [a > b, '>']
    case 'greaterThanOrEqual':
      return [a >= b, '≥']
  }
}

/** Aceita "padrão" ou "/padrão/flags". */
function toRegExp(text: string): RegExp {
  const literal = /^\/(.+)\/([dgimsuvy]*)$/s.exec(text)
  return literal ? new RegExp(literal[1]!, literal[2]!.replace(/[gy]/g, '')) : new RegExp(text)
}

/**
 * O valor encontrado com o tipo da resposta (500, não "500"). Texto longo é cortado;
 * objeto ou lista grande demais para mostrar inteiro vira o resumo em JSON (texto).
 */
function actualValue(value: unknown): unknown {
  if (typeof value === 'string') return value.length > PREVIEW_CHARS ? `${value.slice(0, PREVIEW_CHARS)}…` : value
  if (value === null || typeof value !== 'object') return value
  return (JSON.stringify(value) ?? '').length > PREVIEW_CHARS ? preview(value) : value
}

export function preview(value: unknown): string {
  const text = value === undefined ? 'undefined' : typeof value === 'string' ? JSON.stringify(value) : (JSON.stringify(value) ?? String(value))
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
