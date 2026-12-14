import type { Assertion, Endpoint, ResponseExample, Scenario } from '@vvpost/schemas'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { MCP_MAX_REQUESTS, withBudget } from '@vvpost/core/policy/request-policy'
import { runScenarios } from '@vvpost/core/scenarios/run'
import { applyProjectOps, type ProjectOp } from '../project'
import { hideSensitiveCaptures, maskedForAssertions } from './batch'
import { load, ToolError, type ToolContext } from './tools'

/**
 * Cenários derivados da spec (import_openapi com derive): para cada endpoint novo, o VVPost monta os
 * candidatos que a spec permite afirmar sem olhar a resposta (sucesso com o schema do exemplo, campo
 * obrigatório ausente esperando o 4xx documentado, id inexistente esperando o 404 documentado, e o
 * encadeamento criar → ler/agir por capture), roda na homologação e grava só os que passam. O que a
 * spec documenta e nenhum candidato cobre volta em gaps: é o que o agente escreve. A expectativa vem
 * sempre da spec, nunca do que a API respondeu.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const MISSING_ID = 'nao-existe-vvpost'

interface Candidate {
  endpointId: string
  scenario: Scenario
  /** O status que a spec documenta e este candidato afirma. */
  status: number
}

const statusesOf = (e: Endpoint) => [...new Set((e.examples ?? []).map((x) => x.status))].sort((a, b) => a - b)
const exampleWithSchema = (e: Endpoint, status: number): ResponseExample | undefined => e.examples?.find((x) => x.status === status && isObj(x.schema))
const pathParams = (path: string) => [...path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]!)

/** Os campos obrigatórios do topo do bodySchema (resolvido), seguindo um $ref local. */
function requiredFields(schema: unknown): string[] {
  if (!isObj(schema)) return []
  let at: unknown = schema
  for (let i = 0; i < 10 && isObj(at) && typeof at['$ref'] === 'string' && at['$ref'].startsWith('#/'); i++) {
    at = at['$ref']
      .slice(2)
      .split('/')
      .reduce<unknown>((cur, k) => (isObj(cur) ? cur[k] : undefined), schema)
  }
  return isObj(at) && Array.isArray(at['required']) ? at['required'].filter((r): r is string => typeof r === 'string') : []
}

/** O campo da resposta de sucesso do criador que dá o valor do parâmetro (o próprio nome, ou id). */
function idField(e: Endpoint, param: string): string | undefined {
  const ok = statusesOf(e).find((s) => s >= 200 && s < 300)
  const body = e.examples?.find((x) => x.status === ok)?.body
  if (!isObj(body)) return undefined
  return [param, 'id'].find((k) => typeof body[k] === 'string' || typeof body[k] === 'number')
}

/**
 * O formato de um corpo de exemplo sem schema (coleção do Postman com a resposta salva): os campos
 * presentes viram obrigatórios, com o tipo, até três níveis, e o primeiro item dá o formato da lista.
 * Campo a mais na resposta não falha. Sem isso, o sucesso só confere o status e não pega a resposta
 * que mudou de formato.
 */
export function shapeOf(value: unknown, depth = 0): Record<string, unknown> {
  if (value === null || value === undefined) return {}
  if (Array.isArray(value)) return depth >= 3 || !value.length ? { type: 'array' } : { type: 'array', items: shapeOf(value[0], depth + 1) }
  if (isObj(value)) {
    if (depth >= 3) return { type: 'object' }
    const keys = Object.keys(value)
    return { type: 'object', ...(keys.length && { required: keys }), properties: Object.fromEntries(keys.map((k) => [k, shapeOf(value[k], depth + 1)])) }
  }
  return { type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string' }
}

/** A asserção do corpo: o schema do exemplo, ou o formato do corpo do exemplo quando ele não tem schema. */
function bodyAssertion(e: Endpoint, status: number): Assertion[] {
  if (exampleWithSchema(e, status)) return [{ target: 'body', operator: 'matchesExample' }]
  let body = e.examples?.find((x) => x.status === status)?.body
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body)
    } catch {
      return []
    }
  }
  return isObj(body) || (Array.isArray(body) && body.length) ? [{ target: 'body', operator: 'matchesSchema', expected: shapeOf(body) }] : []
}

/** O valor literal de um parâmetro de rota que um cenário do endpoint já usa. */
function knownPathValue(e: Endpoint, param: string): string | undefined {
  for (const s of e.scenarios ?? []) {
    const v = s.overrides?.pathParams?.[param]
    if (typeof v === 'string' && v && !v.includes('{{')) return v
  }
  return undefined
}

export function deriveCandidates(endpoints: readonly Endpoint[], only: ReadonlySet<string>): Candidate[] {
  const out: Candidate[] = []
  const creators = new Map<string, { endpoint: Endpoint; field: string; capture: string }>()
  const taken = (e: Endpoint, id: string) => (e.scenarios ?? []).some((s) => s.id === id)
  const successOf = (e: Endpoint) => statusesOf(e).find((s) => s >= 200 && s < 300)
  for (const e of endpoints) {
    if (!only.has(e.id) || e.plugin) continue
    const params = pathParams(e.path)
    const statuses = statusesOf(e)
    const ok = successOf(e)
    let pathValues: Record<string, string> | undefined = {}
    let dependsOn: string[] | undefined
    for (const param of params) {
      // O criador: POST no caminho até o parâmetro, com o valor na resposta de sucesso.
      const base = e.path.slice(0, e.path.indexOf(`{${param}}`)).replace(/\/$/, '')
      const creator = endpoints.find((c) => c.method === 'POST' && c.path.replace(/\/$/, '') === base && idField(c, param))
      if (!creator || !successOf(creator)) {
        // Sem criador, o valor que um cenário do endpoint já guarda (o id concreto da coleção importada).
        const known = knownPathValue(e, param)
        if (known === undefined) {
          pathValues = undefined
          break
        }
        pathValues[param] = known
        continue
      }
      const field = idField(creator, param)!
      const capture = `${creator.id}_${field}`.replace(/[^A-Za-z0-9_]/g, '_')
      creators.set(creator.id, { endpoint: creator, field, capture })
      pathValues[param] = `{{$capture.${capture}}}`
      dependsOn = [...(dependsOn ?? []), `${creator.id}/ok`]
    }
    if (ok !== undefined && pathValues && !taken(e, 'ok')) {
      out.push({
        endpointId: e.id,
        status: ok,
        scenario: {
          id: 'ok',
          name: `Sucesso (${ok})`,
          ...(dependsOn && { dependsOn }),
          ...(params.length && { overrides: { pathParams: pathValues } }),
          assertions: [{ target: 'status', operator: 'equals', expected: ok }, ...bodyAssertion(e, ok)]
        }
      })
    }
    // Campo obrigatório ausente: cada 4xx de validação documentado vira um candidato; o que a API cumprir fica.
    const required = requiredFields(e.bodySchema)
    if (required.length && isObj(e.body) && pathValues) {
      const field = required[0]!
      const { [field]: _gone, ...body } = e.body
      for (const status of statuses.filter((s) => s === 400 || s === 422)) {
        const id = `sem-${field}-${status}`.toLowerCase().replace(/[^a-z0-9_.-]/g, '-')
        if (taken(e, id)) continue
        out.push({
          endpointId: e.id,
          status,
          scenario: {
            id,
            name: `Sem ${field} (${status})`,
            ...(dependsOn && { dependsOn }),
            overrides: { body, ...(params.length && { pathParams: pathValues }) },
            assertions: [{ target: 'status', operator: 'equals', expected: status }]
          }
        })
      }
    }
    if (params.length && statuses.includes(404) && !taken(e, 'nao-encontrado')) {
      out.push({
        endpointId: e.id,
        status: 404,
        scenario: {
          id: 'nao-encontrado',
          name: 'Id que não existe (404)',
          overrides: { pathParams: Object.fromEntries(params.map((p) => [p, MISSING_ID])) },
          assertions: [{ target: 'status', operator: 'equals', expected: 404 }, ...(exampleWithSchema(e, 404) ? [{ target: 'body', operator: 'matchesExample' as const }] : [])]
        }
      })
    }
  }
  // O sucesso do criador guarda o valor que os dependentes usam.
  for (const { endpoint, field, capture } of creators.values()) {
    const c = out.find((x) => x.endpointId === endpoint.id && x.scenario.id === 'ok')
    if (c) c.scenario.capture = { ...c.scenario.capture, [capture]: `body.${field}` }
  }
  return out
}

export interface DeriveResult {
  environmentId: string
  /** Gravados: "<endpoint>/<cenário>", só os que passaram. */
  written: string[]
  /** Candidatos que não passaram: a API diverge da spec, ou o caso precisa de massa que a spec não dá. */
  failed?: { scenario: string; expected: number; got?: number; reason: string }[]
  /** Conectores que não rodam no ambiente (falta variável ou credencial): nada foi gravado neles. */
  skipped?: { connectorId: string; reason: string }[]
  /** Status documentados sem nenhum caso que passe (fora 401/403, do gate de acesso): o que falta escrever. */
  gaps?: { endpointId: string; statuses: number[] }[]
}

/** Roda os candidatos dos endpoints novos no ambiente e grava os que passam. */
export async function deriveScenarios(ctx: ToolContext, connectors: { id: string; newEndpoints: string[] }[], environmentId: string): Promise<DeriveResult> {
  const ws = await load(ctx)
  if (!ws.environments.has(environmentId)) {
    throw new ToolError(`derive: o ambiente "${environmentId}" não existe`, { code: 'NOT_FOUND', hint: `ambientes: ${[...ws.environments.keys()].join(', ')}` })
  }
  const out: DeriveResult = { environmentId, written: [] }
  const ops: ProjectOp[] = []
  for (const c of connectors) {
    if (!c.newEndpoints.length || !ws.connectors.has(c.id)) continue
    const endpoints = resolveConnector(c.id, ws.connectors).endpoints
    const candidates = deriveCandidates(endpoints, new Set(c.newEndpoints))
    if (!candidates.length) continue
    const report = await runScenarios(
      { runId: `mcp:${crypto.randomUUID()}`, connectorId: c.id, environmentIds: [environmentId], accessCheck: false },
      {
        workspace: ws,
        auth: ctx.auth,
        http: ctx.http,
        ...(ctx.signal && { signal: ctx.signal }),
        ...(ctx.guard && { guard: withBudget(ctx.guard, ctx.maxRequests ?? MCP_MAX_REQUESTS) }),
        adhoc: candidates.map((x) => ({ endpointId: x.endpointId, scenario: x.scenario })),
        assertOn: maskedForAssertions(ctx),
        onCapture: hideSensitiveCaptures(ctx.sanitizer)
      }
    )
    if (report.error) throw new ToolError(`derive: ${ctx.pii.text(report.error)}`)
    const passed = new Set(report.results.filter((r) => r.outcome === 'passed').map((r) => `${r.endpointId}/${r.scenarioId}`))
    // O conector nem roda no ambiente (credencial ou variável que ele não tem): um aviso só, sem falhas nem gaps.
    const config = report.results.find((r) => r.error?.code === 'CONFIG_ERROR')
    if (!passed.size && config && report.results.every((r) => r.error?.code === 'CONFIG_ERROR' || r.error?.code === 'DEPENDENCY_FAILED')) {
      ;(out.skipped ??= []).push({ connectorId: c.id, reason: ctx.sanitizer.text(ctx.pii.text(config.error!.message)) })
      continue
    }
    for (const x of candidates) {
      const key = `${x.endpointId}/${x.scenario.id}`
      if (passed.has(key)) {
        ops.push({ op: 'upsertScenario', connectorId: c.id, endpointId: x.endpointId, scenario: x.scenario })
        out.written.push(`${c.id}/${key}`)
        continue
      }
      // Dos dois 4xx de validação, só um vale; o outro não é falha se o irmão passou.
      if (/^sem-.+-(400|422)$/.test(x.scenario.id) && [...passed].some((k) => k.startsWith(`${x.endpointId}/${x.scenario.id.replace(/-(400|422)$/, '-')}`))) continue
      const r = report.results.find((y) => y.endpointId === x.endpointId && y.scenarioId === x.scenario.id)
      // Só o formato tirado do corpo do exemplo não bateu (um campo do exemplo é opcional na API): grava sem ele.
      const failedAssertions = r?.assertions.filter((a) => !a.passed) ?? []
      if (r && !r.error && failedAssertions.length && failedAssertions.every((a) => a.operator === 'matchesSchema')) {
        const scenario = { ...x.scenario, assertions: x.scenario.assertions!.filter((a) => a.operator !== 'matchesSchema') as Scenario['assertions'] }
        ops.push({ op: 'upsertScenario', connectorId: c.id, endpointId: x.endpointId, scenario })
        out.written.push(`${c.id}/${key}`)
        passed.add(key)
        continue
      }
      const reason = r?.error ? `${r.error.code}: ${r.error.message}` : (r?.assertions.find((a) => !a.passed)?.message ?? 'não rodou')
      ;(out.failed ??= []).push({ scenario: `${c.id}/${key}`, expected: x.status, ...(r?.status !== undefined && { got: r.status }), reason: ctx.sanitizer.text(ctx.pii.text(reason)) })
    }
    for (const e of endpoints) {
      if (!c.newEndpoints.includes(e.id)) continue
      const covered = new Set(candidates.filter((x) => passed.has(`${x.endpointId}/${x.scenario.id}`) && x.endpointId === e.id).map((x) => x.status))
      const missing = statusesOf(e).filter((s) => !covered.has(s) && s !== 401 && s !== 403 && s < 500)
      if (missing.length) (out.gaps ??= []).push({ endpointId: `${c.id}/${e.id}`, statuses: missing })
    }
  }
  if (ops.length) {
    const result = await applyProjectOps(ctx.workspaceDir, ops, { actor: 'ai' })
    if (!result.ok) throw new ToolError(`derive: os cenários que passaram não foram gravados: ${result.errors.map((e) => e.message).join('; ')}`)
  }
  return out
}
