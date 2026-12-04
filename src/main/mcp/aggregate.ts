/**
 * aggregate do execute_dry_run: contagem, soma, mínimo, máximo, média e distintos sobre uma lista da
 * resposta, calculados pelo VVPost e não pelo modelo. Uma conta de 200 pedidos feita de cabeça erra;
 * aqui ela vem pronta, com quantas linhas entraram. Roda sobre a resposta já mascarada (dado pessoal
 * e segredo), como o select e as asserções da IA: agrupar ou contar distintos por um campo mascarado
 * é recusado, porque todos os valores viraram o mesmo marcador e o número enganaria.
 */

export interface AggregateSpec {
  /**
   * A lista: "pedidos[]", "lojas[].pedidos[]" junta as internas. Sem from, a resposta: a lista, ou o
   * objeto como uma linha (no lote de GET /pedidos/{id}, cada resposta é uma linha).
   */
  from?: string
  /** Só as linhas em que cada campo vale isto: um valor, uma lista (qualquer um) ou {operador: valor}. */
  filter?: Record<string, unknown>
  groupBy?: string
  sum?: string[]
  min?: string[]
  max?: string[]
  avg?: string[]
  distinct?: string[]
}

const KEYS = ['from', 'filter', 'groupBy', 'sum', 'min', 'max', 'avg', 'distinct'] as const
const NUMERIC = ['sum', 'min', 'max', 'avg'] as const
/** Grupos na resposta; o resto conta em moreGroups. */
export const AGGREGATE_MAX_GROUPS = 100
const MASKED = /^\[REDACTED_(?:PII:[A-Za-z]+|SECRET)\]$/
const NO_VALUE = '(sem valor)'
const OPERATORS = ['equals', 'ne', 'in', 'notIn', 'gt', 'gte', 'lt', 'lte', 'contains', 'icontains', 'exists'] as const
const FILTER_FORM = `{campo: valor}, {campo: [v1, v2]} (qualquer um) ou {campo: {${OPERATORS.join('|')}: valor}}`

/** Os nomes de operador das asserções do VVPost, que o agente já conhece do where, no filter. */
const OPERATOR_ALIASES: Record<string, string> = {
  notEquals: 'ne',
  greaterThan: 'gt',
  greaterThanOrEqual: 'gte',
  lessThan: 'lt',
  lessThanOrEqual: 'lte'
}

/**
 * Uma condição em forma de asserção ({target, operator, expected}, ou field e value, ou {field, equals}),
 * como o agente escreve no where: vira {campo: {operador: valor}}.
 */
function conditionEntry(c: unknown): [string, unknown] | undefined {
  if (!isOperator(c)) return undefined
  const path = c['target'] ?? c['field'] ?? c['path']
  if (typeof path !== 'string') return undefined
  const value = 'expected' in c ? c['expected'] : c['value']
  if (typeof c['operator'] === 'string') {
    if (c['operator'] === 'notExists') return [path, { exists: false }]
    if (c['operator'] === 'exists') return [path, { exists: true }]
    return [path, { [OPERATOR_ALIASES[c['operator']] ?? c['operator']]: value }]
  }
  const ops = Object.fromEntries(Object.entries(c).filter(([k]) => !['target', 'field', 'path'].includes(k)))
  return Object.keys(ops).length ? [path, ops] : undefined
}

/**
 * Confere o aggregate da IA e o devolve na forma que o Aggregator lê; um texto é o que está errado.
 * Aceita as formas que os agentes tentam (medido no benchmark): o filter como lista de asserções e um
 * campo só em sum, min, max, avg e distinct.
 */
export function normalizeAggregate(value: unknown): AggregateSpec | string {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'aggregate precisa ser um objeto ({from: "pedidos[]", sum: ["total"]})'
  const a = { ...(value as Record<string, unknown>) }
  const unknown = Object.keys(a).filter((k) => !(KEYS as readonly string[]).includes(k))
  if (unknown.length) return `aggregate não tem ${unknown.join(', ')}; campos: ${KEYS.join(', ')}`
  if (a['from'] !== undefined && typeof a['from'] !== 'string') return 'aggregate.from é o caminho da lista ("pedidos[]"); sem from, a própria resposta'
  if (a['groupBy'] !== undefined && typeof a['groupBy'] !== 'string') return 'aggregate.groupBy é o caminho de um campo da linha'
  let filter = a['filter']
  if (Array.isArray(filter)) {
    const entries = filter.map(conditionEntry)
    if (entries.some((e) => !e)) return `aggregate.filter é ${FILTER_FORM}`
    filter = {} as Record<string, unknown>
    for (const [k, v] of entries as [string, unknown][]) {
      const prev = (filter as Record<string, unknown>)[k]
      ;(filter as Record<string, unknown>)[k] = isOperator(prev) && isOperator(v) ? { ...prev, ...v } : v
    }
    a['filter'] = filter
  }
  if (filter !== undefined) {
    if (!filter || typeof filter !== 'object') return `aggregate.filter é ${FILTER_FORM}`
    for (const [k, v] of Object.entries(filter)) {
      if (!isOperator(v)) continue
      const renamed = Object.fromEntries(Object.entries(v).map(([op, x]) => [OPERATOR_ALIASES[op] ?? op, x]))
      ;(filter as Record<string, unknown>)[k] = renamed
      const bad = Object.keys(renamed).filter((op) => !(OPERATORS as readonly string[]).includes(op))
      if (bad.length) return `aggregate.filter.${k}: operador ${bad.join(', ')} não existe; o filter é ${FILTER_FORM}`
    }
  }
  for (const k of [...NUMERIC, 'distinct'] as const) {
    if (typeof a[k] === 'string') a[k] = [a[k]]
    const v = a[k]
    if (v !== undefined && (!Array.isArray(v) || !v.length || v.some((x) => typeof x !== 'string'))) return `aggregate.${k} é uma lista de campos da linha`
  }
  return a as AggregateSpec
}

const segments = (path: string) => path.replace(/\[\]/g, '.[]').split('.').filter(Boolean)
const isOperator = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * As linhas do from; undefined quando o caminho não leva a uma lista. No fim do caminho, uma lista dá
 * as linhas dela e um objeto é uma linha.
 */
function rowsAt(value: unknown, segs: string[]): unknown[] | undefined {
  if (!segs.length) return Array.isArray(value) ? value : value && typeof value === 'object' ? [value] : undefined
  const [head, ...rest] = segs as [string, ...string[]]
  if (head === '[]') {
    if (!Array.isArray(value)) return undefined
    if (!rest.length) return value
    const inner = value.map((v) => rowsAt(v, rest))
    return inner.some((x) => x) ? inner.flatMap((x) => x ?? []) : undefined
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return rowsAt((value as Record<string, unknown>)[head], rest)
}

/** Quantas linhas o from tem neste corpo (0 sem JSON ou sem a lista): para seguir as páginas. */
export function rowCount(body: string, from = ''): number {
  try {
    return rowsAt(JSON.parse(body), segments(from))?.length ?? 0
  } catch {
    return 0
  }
}

function field(row: unknown, path: string): unknown {
  let v = row
  for (const s of path.split('.').filter(Boolean)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined
    v = (v as Record<string, unknown>)[s]
  }
  return v
}

/** Número ou texto de número ("12.50", como muitas APIs mandam decimal); o resto não entra na conta. */
function numeric(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(v)) return Number(v)
  return undefined
}

/** Igual, com número e texto de número equivalentes nos dois sentidos (12 e "12"). */
const same = (a: unknown, b: unknown) =>
  a === b || (a == null && b == null) || ((typeof a === 'number' || typeof b === 'number') && typeof a !== typeof b && numeric(a) !== undefined && numeric(a) === numeric(b))
const compare = (v: unknown, w: unknown) => {
  const a = numeric(v)
  const b = numeric(w)
  if (a !== undefined && b !== undefined) return a - b
  return typeof v === 'string' && typeof w === 'string' ? v.localeCompare(w) : undefined
}

/** O valor da linha passa no filter do campo: valor, lista (qualquer um) ou {operador: valor}, todos juntos. */
function passes(v: unknown, want: unknown): boolean {
  if (Array.isArray(want)) return want.some((w) => same(v, w))
  if (!isOperator(want)) return same(v, want)
  return Object.entries(want).every(([op, w]) => {
    const list = Array.isArray(w) ? w : [w]
    const c = compare(v, w)
    switch (op) {
      case 'equals':
        return same(v, w)
      case 'ne':
        return !same(v, w)
      case 'in':
        return list.some((x) => same(v, x))
      case 'notIn':
        return !list.some((x) => same(v, x))
      case 'gt':
        return c !== undefined && c > 0
      case 'gte':
        return c !== undefined && c >= 0
      case 'lt':
        return c !== undefined && c < 0
      case 'lte':
        return c !== undefined && c <= 0
      case 'contains':
        return typeof v === 'string' ? v.includes(String(w)) : Array.isArray(v) && v.some((x) => same(x, w))
      case 'icontains':
        return typeof v === 'string' && v.toLowerCase().includes(String(w).toLowerCase())
      case 'exists':
        return (v !== undefined && v !== null) === (w !== false)
      default:
        return false
    }
  })
}
const round = (n: number) => Math.round(n * 1e9) / 1e9
const keyOf = (v: unknown) => (v === undefined || v === null ? NO_VALUE : typeof v === 'object' ? JSON.stringify(v) : String(v))

interface Bucket {
  count: number
  num: Record<string, { n: number; sum: number; min: number; max: number }>
  distinct: Record<string, Set<string>>
}

/**
 * Acumula linhas de uma ou mais respostas (no lote, as páginas e as iterações somam) e dá o
 * resultado no fim. Quem chama dá o corpo mascarado.
 */
export class Aggregator {
  private readonly spec: AggregateSpec
  private readonly groups = new Map<string, Bucket>()
  private readonly total: Bucket = { count: 0, num: {}, distinct: {} }
  private rows = 0
  private responses = 0
  private ignored: Record<string, number> = {}
  private problem?: string

  constructor(spec: AggregateSpec) {
    this.spec = spec
  }

  /** Uma resposta; devolve o erro desta (sem JSON, sem a lista), que não para as outras do lote. */
  add(body: string): string | undefined {
    if (this.problem) return this.problem
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      return 'a resposta não é JSON'
    }
    const rows = rowsAt(parsed, segments(this.spec.from ?? ''))
    if (!rows) return this.spec.from ? `"${this.spec.from}" não é uma lista nesta resposta` : 'a resposta não é uma lista nem um objeto'
    this.responses++
    this.rows += rows.length
    const s = this.spec
    // Campo mascarado em groupBy, distinct ou filter: todas as linhas teriam o mesmo marcador.
    for (const path of [...(s.groupBy ? [s.groupBy] : []), ...(s.distinct ?? []), ...Object.keys(s.filter ?? {})]) {
      const v = rows.map((r) => field(r, path)).find((x) => typeof x === 'string' && MASKED.test(x))
      if (v !== undefined) {
        this.problem = `"${path}" vem mascarado (${v}): agrupar, contar distintos ou filtrar por ele daria um número errado, e o valor não sai do VVPost. Use outro campo`
        return this.problem
      }
    }
    for (const row of rows) {
      if (s.filter && !Object.entries(s.filter).every(([path, want]) => passes(field(row, path), want))) continue
      this.ingest(this.total, row)
      if (s.groupBy) {
        const k = keyOf(field(row, s.groupBy))
        let b = this.groups.get(k)
        if (!b) this.groups.set(k, (b = { count: 0, num: {}, distinct: {} }))
        this.ingest(b, row, false)
      }
    }
    return undefined
  }

  private ingest(b: Bucket, row: unknown, countIgnored = true) {
    b.count++
    const s = this.spec
    const numericFields = [...new Set(NUMERIC.flatMap((k) => s[k] ?? []))]
    for (const path of numericFields) {
      const raw = field(row, path)
      const n = numeric(raw)
      if (n === undefined) {
        if (countIgnored && raw !== undefined && raw !== null) this.ignored[path] = (this.ignored[path] ?? 0) + 1
        continue
      }
      const acc = (b.num[path] ??= { n: 0, sum: 0, min: n, max: n })
      acc.n++
      acc.sum += n
      acc.min = Math.min(acc.min, n)
      acc.max = Math.max(acc.max, n)
    }
    for (const path of s.distinct ?? []) (b.distinct[path] ??= new Set()).add(keyOf(field(row, path)))
  }

  private view(b: Bucket) {
    const s = this.spec
    const pick = (k: (typeof NUMERIC)[number], f: (a: { n: number; sum: number; min: number; max: number }) => number) =>
      s[k]?.length ? { [k]: Object.fromEntries(s[k].map((p) => [p, b.num[p] ? round(f(b.num[p])) : null])) } : {}
    return {
      count: b.count,
      ...pick('sum', (a) => a.sum),
      ...pick('min', (a) => a.min),
      ...pick('max', (a) => a.max),
      ...pick('avg', (a) => a.sum / a.n),
      ...(s.distinct?.length && { distinct: Object.fromEntries(s.distinct.map((p) => [p, b.distinct[p]?.size ?? 0])) })
    }
  }

  /** O resultado: linhas lidas, as que passaram no filter, os totais e, com groupBy, os grupos (os maiores primeiro). */
  result() {
    if (this.problem) return { aggregateError: this.problem }
    const groups = [...this.groups.entries()].sort((a, b) => b[1].count - a[1].count)
    return {
      ...(this.responses > 1 && { responses: this.responses }),
      rows: this.rows,
      ...(this.spec.filter && { matched: this.total.count }),
      ...this.view(this.total),
      ...(this.spec.groupBy && {
        groups: Object.fromEntries(groups.slice(0, AGGREGATE_MAX_GROUPS).map(([k, b]) => [k, this.view(b)])),
        ...(groups.length > AGGREGATE_MAX_GROUPS && { moreGroups: groups.length - AGGREGATE_MAX_GROUPS })
      }),
      ...(Object.keys(this.ignored).length && { notNumeric: this.ignored })
    }
  }
}

/** Uma resposta só: o resultado ou o erro. */
export function aggregateBody(body: string, spec: AggregateSpec) {
  const a = new Aggregator(spec)
  const error = a.add(body)
  return error ? { aggregateError: error } : a.result()
}
