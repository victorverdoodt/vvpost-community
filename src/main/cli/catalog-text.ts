import { resolveConnector } from '@vvpost/core/connectors/resolve'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import type { Endpoint } from '@vvpost/schemas'
import { t } from '../i18n'

/**
 * O catálogo para chamar, numa tela: ambientes, endpoints com a query padrão, o corpo e a forma da resposta, e os
 * schemas citados. É o que o agente precisa para acertar a chamada de primeira (o mesmo no `vvpost call` sem
 * argumentos e no get_api_catalog { view: "summary" }), e o que a pessoa lê para consultar a API sem montar a requisição.
 */

/** Query do endpoint numa linha: a padrão com o valor e as documentadas (? quando opcional). */
export function querySummary(e: Endpoint): string[] {
  return [
    ...Object.entries(e.query ?? {}).map(([k, v]) => (v === '' ? k : `${k} (${t('padrão')} ${v})`)),
    ...(e.queryParams ?? []).filter((q) => !(q.name in (e.query ?? {}))).map((q) => `${q.name}${q.required ? '' : '?'}${enumOf(q.schema)}`)
  ]
}

/** A forma da resposta de sucesso (pelo schema do exemplo 2xx, ou pelas chaves do corpo dele). */
export function responseShape(e: Endpoint, shared: Map<string, Record<string, unknown>>): string {
  const ok = (e.examples ?? []).find((x) => x.status >= 200 && x.status < 300)
  if (!ok) return ''
  return ok.schema ? shape(ok.schema, shared, 0) : ok.body !== undefined ? shapeOfValue(ok.body) : ''
}

/** Os conectores com as citações de schema ainda por nome (Pedido em vez do schema copiado). */
export function endpointsByConnector(ws: LoadedWorkspace): Map<string, Endpoint[]> {
  const raw = new Map([...ws.connectors, ...(ws.unresolved ?? [])])
  const out = new Map<string, Endpoint[]>()
  for (const id of ws.connectors.keys()) {
    try {
      out.set(id, resolveConnector(id, raw).endpoints)
    } catch {
      // conector com erro: o catálogo já reporta
    }
  }
  return out
}

/** Os schemas compartilhados citados (e os que eles citam), uma linha cada. */
export function schemaLines(ws: LoadedWorkspace, shared: Map<string, Record<string, unknown>>): string[] {
  const done = new Set<string>()
  const lines: string[] = []
  for (let changed = true; changed; ) {
    changed = false
    for (const [name] of [...shared]) {
      if (done.has(name)) continue
      done.add(name)
      changed = true
      const s = ws.schemas?.get(name)?.schema
      if (s) lines.push(`${name}: ${shape(s, shared, 1, true)}`)
    }
  }
  return lines.sort()
}

/** `vvpost call` sem argumentos: ambientes, endpoints com a query e a forma da resposta, e os schemas citados. */
export function catalogText(ws: LoadedWorkspace): string {
  const out: string[] = []
  const envs = [...ws.environments.values()]
  out.push(`${t('Ambientes')}: ${envs.length ? envs.map((e) => (isProtectedEnvironment(e) ? `${e.id} (${t('protegido: só --plan')})` : e.id)).join(', ') : t('nenhum')}`)
  const shared = new Map<string, Record<string, unknown>>()
  const byConnector = endpointsByConnector(ws)
  for (const id of [...byConnector.keys()].sort()) {
    const endpoints = byConnector.get(id)!
    if (!endpoints.length) continue
    const name = ws.connectors.get(id)?.name
    out.push('', `${id}${name && name !== id ? ` (${name})` : ''}`)
    for (const e of endpoints) out.push(`  ${id}.${endpointLine(e, shared)}`)
  }
  const lines = schemaLines(ws, shared)
  if (lines.length) out.push('', `${t('Schemas')}:`, ...lines.map((l) => `  ${l}`))
  out.push('', t('Chamar: vvpost call <conector>.<endpoint> --env <amb> -q k=v --select campo --count --sum campo --where k=v'))
  return `${out.join('\n')}\n`
}

/** `<id>  MÉTODO /caminho ?query body <forma> → <resposta>`. */
export function endpointLine(e: Endpoint, shared: Map<string, Record<string, unknown>>): string {
  const query = querySummary(e)
  const body = e.bodySchema ? ` body ${shape(e.bodySchema, shared, 0)}` : ''
  const resp = responseShape(e, shared)
  return `${e.id}  ${e.method} ${e.path}${query.length ? ` ?${query.join('&')}` : ''}${body}${resp ? ` → ${resp}` : ''}`
}

const enumOf = (s: Record<string, unknown> | undefined) => (Array.isArray(s?.['enum']) ? `(${(s!['enum'] as unknown[]).join('|')})` : '')

/** A forma de um JSON Schema numa linha: {id, total:int, itens[]{...}}, com os schemas compartilhados pelo nome. */
export function shape(s: Record<string, unknown>, shared: Map<string, Record<string, unknown>>, depth: number, top = false): string {
  const ref = s['$ref']
  if (typeof ref === 'string') {
    const name = ref.replace(/^schema:/, '').replace(/^#\/components\/schemas\//, '')
    shared.set(name, s)
    return name
  }
  if (Array.isArray(s['enum'])) return (s['enum'] as unknown[]).join('|')
  const type = Array.isArray(s['type']) ? (s['type'] as string[]).find((x) => x !== 'null') : (s['type'] as string | undefined)
  if (type === 'array') {
    const items = s['items'] as Record<string, unknown> | undefined
    return `${items ? shape(items, shared, depth, false) : 'any'}[]`
  }
  if (type === 'object' || s['properties']) {
    const props = Object.entries((s['properties'] ?? {}) as Record<string, Record<string, unknown>>)
    if (!props.length) return 'object'
    if (depth > 2 && !top) return '{…}'
    return `{${props.map(([k, v]) => field(k, v, shared, depth + 1)).join(', ')}}`
  }
  return type === 'integer' ? 'int' : (type ?? 'any')
}

function field(name: string, s: Record<string, unknown>, shared: Map<string, Record<string, unknown>>, depth: number): string {
  const inner = shape(s ?? {}, shared, depth)
  if (inner === 'string') return name
  if (inner.endsWith('[]') && inner.startsWith('{')) return `${name}[]${inner.slice(0, -2)}`
  if (inner.startsWith('{')) return `${name}${inner}`
  return `${name}:${inner}`
}

function shapeOfValue(v: unknown): string {
  if (Array.isArray(v)) return `${v.length ? shapeOfValue(v[0]) : 'any'}[]`
  if (v && typeof v === 'object') return `{${Object.keys(v).join(', ')}}`
  return typeof v
}
