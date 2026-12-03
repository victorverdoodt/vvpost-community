import type { AssertionResult, FlowRunReport, ScenarioRunReport } from '../types'
import { t } from '../i18n'
import type { ReportComparison } from './compare'

/**
 * Relatório de execução (plano de perfis, histórico e relatórios, etapa 2): o resultado de um
 * `vvpost run` (ou de uma execução da tela de Testes e do Histórico) e o resumo calculado aqui. JUnit,
 * JSON, HTML e Markdown saem do mesmo objeto, depois do Secret Sanitizer e da máscara de PII.
 */
export interface RunReportInput {
  workspace?: string
  startedAt: number
  durationMs: number
  environments: string[]
  scenarios: ScenarioRunReport[]
  flows: { file: string; environmentId: string; report: FlowRunReport }[]
  /** Testes que o filtro tirou (--exclude-tag, --skip). */
  excluded?: { kind: 'scenario' | 'flow'; id: string; connector?: string; reason: string }[]
  canceled: boolean
}

/** De onde e como a execução rodou: vai para o topo do HTML e do Markdown e para as properties do JUnit. */
export interface RunReportMeta {
  title?: string
  profile?: { id: string; name?: string }
  /** O filtro efetivo, como o `--filter` (tags, exclusões e expressão juntos). */
  filter?: string
  git?: { commit?: string; branch?: string }
  /** Versão do VVPost que rodou. */
  version?: string
  /** Onde o HTML vai estar (artefato do job): o Markdown aponta para ele. */
  htmlLink?: string
  /** A comparação com a execução de referência (--baseline, Comparar com… do Histórico). */
  comparison?: ReportComparison
}

export type ReportOutcome = 'passed' | 'failed' | 'error' | 'excluded' | 'skipped'

export interface ReportAssertion {
  target: string
  operator: string
  expected?: unknown
  actual?: unknown
  message: string
}

/** Uma linha da matriz teste × ambiente: um cenário (com iteração) ou um fluxo (com caso). */
export interface ReportTest {
  /** Chave estável sem o ambiente: scenario:<conector>/<endpoint>/<cenário>[#n] ou flow:<fluxo>[#<caso>]. */
  key: string
  kind: 'scenario' | 'flow'
  label: string
  /** Por ambiente ("" sem ambiente). */
  results: Record<string, ReportCell>
}

export interface ReportCell {
  outcome: ReportOutcome
  durationMs: number
  status?: number
}

export interface ReportFailure {
  /** A chave estável com o ambiente: <chave>@<ambiente>. */
  key: string
  kind: 'scenario' | 'flow'
  label: string
  environmentId: string
  outcome: 'failed' | 'error'
  /** Código do motivo (HTTP_STATUS, TIMEOUT, ASSERTION...), para agrupar. */
  reason: string
  message: string
  request?: string
  assertions: ReportAssertion[]
  bodyPreview?: string
  durationMs: number
}

export interface EnvironmentSummary {
  environmentId: string
  scenarios: { passed: number; failed: number; error: number }
  flows: { success: number; failed: number; skipped: number }
  excluded: number
  assertions: { passed: number; failed: number }
  durationMs: number
  p50Ms: number
  p95Ms: number
}

export interface ReportSummary {
  outcome: 'passed' | 'failed' | 'error' | 'canceled'
  totals: { tests: number; passed: number; failed: number; error: number; excluded: number }
  assertions: { passed: number; failed: number }
  durations: { totalMs: number; p50Ms: number; p95Ms: number }
  environments: EnvironmentSummary[]
  tests: ReportTest[]
  /** Os 10 mais lentos (cenário ou fluxo, em cada ambiente). */
  slowest: { key: string; label: string; environmentId: string; durationMs: number }[]
  /** Falhas agrupadas pelo motivo, o grupo maior primeiro. */
  failureGroups: { reason: string; failures: ReportFailure[] }[]
  /** Arquivos ignorados e lotes ou fluxos que nem rodaram. */
  configErrors: string[]
}

/** Percentil pelo método do vizinho mais próximo (o mesmo p50/p95 do lote no MCP). */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return Math.round(sorted[index]!)
}

const toAssertion = (a: AssertionResult): ReportAssertion => ({
  target: a.target,
  operator: a.operator,
  ...(a.expected !== undefined && { expected: a.expected }),
  ...(a.actual !== undefined && { actual: a.actual }),
  message: a.message
})

const at = (environmentId: string) => (environmentId ? `@${environmentId}` : '')

interface Sample {
  environmentId: string
  durationMs: number
}

export function summarizeReport(input: RunReportInput): ReportSummary {
  const envIds: string[] = [...input.environments]
  const env = new Map<string, EnvironmentSummary & { samples: number[] }>()
  const envOf = (id: string) => {
    let e = env.get(id)
    if (!e) {
      e = {
        environmentId: id,
        scenarios: { passed: 0, failed: 0, error: 0 },
        flows: { success: 0, failed: 0, skipped: 0 },
        excluded: 0,
        assertions: { passed: 0, failed: 0 },
        durationMs: 0,
        p50Ms: 0,
        p95Ms: 0,
        samples: []
      }
      env.set(id, e)
      if (!envIds.includes(id)) envIds.push(id)
    }
    return e
  }
  for (const id of input.environments) envOf(id)

  const tests = new Map<string, ReportTest>()
  const row = (key: string, kind: ReportTest['kind'], label: string) => {
    let r = tests.get(key)
    if (!r) tests.set(key, (r = { key, kind, label, results: {} }))
    return r
  }
  const failures: ReportFailure[] = []
  const samples: (Sample & { key: string; label: string })[] = []
  const configErrors: string[] = []

  for (const batch of input.scenarios) {
    if (batch.error !== undefined) configErrors.push(`${batch.connectorId}: ${batch.error}`)
    for (const r of batch.results) {
      const iteration = r.iteration !== undefined ? `#${r.iteration}` : ''
      const scenario = `${r.scenarioId}${r.row !== undefined ? `[${r.row}]` : ''}`
      const label = `${batch.connectorId}/${r.endpointId}/${scenario}${iteration ? ` ${iteration}` : ''}`
      const key = `scenario:${batch.connectorId}/${r.endpointId}/${scenario}${iteration}`
      row(key, 'scenario', label).results[r.environmentId] = { outcome: r.outcome, durationMs: r.durationMs, ...(r.status !== undefined && { status: r.status }) }
      const e = envOf(r.environmentId)
      e.scenarios[r.outcome]++
      e.samples.push(r.durationMs)
      e.durationMs += r.durationMs
      samples.push({ key: `${key}${at(r.environmentId)}`, label, environmentId: r.environmentId, durationMs: r.durationMs })
      for (const a of r.assertions) e.assertions[a.passed ? 'passed' : 'failed']++
      if (r.outcome === 'passed') continue
      const failed = r.assertions.filter((a) => !a.passed)
      const reason = r.error ? r.error.code : `ASSERTION ${failed[0]?.target ?? ''}`.trim()
      failures.push({
        key: `${key}${at(r.environmentId)}`,
        kind: 'scenario',
        label,
        environmentId: r.environmentId,
        outcome: r.outcome,
        reason,
        message: r.error ? r.error.message : failed.map((a) => `${a.target} ${a.operator}: ${a.message}`).join('; ') || t('asserção falhou'),
        request: `${r.request.method} ${r.request.url}${r.status !== undefined ? ` → ${r.status}` : ''}`,
        assertions: failed.map(toAssertion),
        ...(r.bodyPreview && { bodyPreview: r.bodyPreview }),
        durationMs: r.durationMs
      })
    }
  }

  for (const { report, environmentId, file } of input.flows) {
    const flowId = report.flowId || file
    const label = report.case ? `${flowId} · ${report.case.name}` : flowId
    const key = `flow:${flowId}${report.case ? `#${report.case.id}` : ''}`
    const e = envOf(environmentId)
    const expected = report.case?.expectedError
    const broken = report.results.filter((n) => n.status === 'error' && n.name !== expected)
    const outcome: ReportOutcome = report.skipped ? 'skipped' : report.error !== undefined ? 'error' : report.outcome === 'success' ? 'passed' : 'failed'
    row(key, 'flow', label).results[environmentId] = { outcome, durationMs: report.durationMs }
    if (report.error !== undefined) configErrors.push(`${flowId}: ${report.error}`)
    if (outcome === 'passed') e.flows.success++
    else if (outcome === 'skipped') e.flows.skipped++
    else e.flows.failed++
    if (!report.skipped) {
      e.samples.push(report.durationMs)
      e.durationMs += report.durationMs
      samples.push({ key: `${key}${at(environmentId)}`, label, environmentId, durationMs: report.durationMs })
    }
    // Asserções de fluxo: os testes dos scripts, as condições com failWhenFalse e o que o caso confere.
    for (const n of report.results) {
      for (const test of n.tests ?? []) e.assertions[test.passed ? 'passed' : 'failed']++
      if (n.error?.code === 'ASSERTION_FAILED') e.assertions.failed++
    }
    e.assertions.failed += report.case?.failures.length ?? 0
    if (outcome === 'passed') continue
    const first = broken[0]
    const reason = report.skipped ? report.skipped.code : report.error !== undefined ? 'CONFIG_ERROR' : first?.error ? first.error.code : report.case?.failures.length ? 'CASE' : 'FAILED'
    const message = report.skipped
      ? report.skipped.message
      : (report.error ??
        [first?.error && `${first.name}: ${first.error.message}`, ...(report.case?.failures ?? [])].filter(Boolean).join('; ')) ||
        t('fluxo falhou')
    const assertions: ReportAssertion[] = [
      ...report.results.flatMap((n) => (n.tests ?? []).filter((x) => !x.passed).map((x) => ({ target: n.name, operator: x.name, message: x.message }))),
      ...(report.case?.failures ?? []).map((f) => ({ target: t('caso {name}', { name: report.case!.name }), operator: '', message: f }))
    ]
    failures.push({
      key: `${key}${at(environmentId)}`,
      kind: 'flow',
      label,
      environmentId,
      outcome: outcome === 'error' ? 'error' : 'failed',
      reason,
      message,
      ...(first?.request && { request: `${first.request.method} ${first.request.url}${first.output?.status !== undefined ? ` → ${first.output.status}` : ''}` }),
      assertions,
      durationMs: report.durationMs
    })
  }

  for (const x of input.excluded ?? []) {
    const key = x.kind === 'scenario' ? `scenario:${x.connector ?? ''}/${x.id}` : `flow:${x.id}`
    const label = x.kind === 'scenario' ? `${x.connector ?? ''}/${x.id}` : x.id
    const r = row(key, x.kind, label)
    for (const id of envIds.length ? envIds : ['']) {
      r.results[id] ??= { outcome: 'excluded', durationMs: 0 }
      envOf(id).excluded++
    }
  }

  const environments = envIds.map((id) => {
    const { samples: s, ...e } = envOf(id)
    return { ...e, p50Ms: percentile(s, 50), p95Ms: percentile(s, 95) }
  })
  const sum = <K extends 'passed' | 'failed'>(k: K) => environments.reduce((n, e) => n + e.assertions[k], 0)
  const all = samples.map((s) => s.durationMs)
  const totals = { tests: 0, passed: 0, failed: 0, error: 0, excluded: 0 }
  for (const test of tests.values()) {
    for (const cell of Object.values(test.results)) {
      totals.tests++
      if (cell.outcome === 'passed') totals.passed++
      else if (cell.outcome === 'error') totals.error++
      else if (cell.outcome === 'excluded') totals.excluded++
      else totals.failed++
    }
  }
  const groups = new Map<string, ReportFailure[]>()
  for (const f of failures) groups.set(f.reason, [...(groups.get(f.reason) ?? []), f])
  const outcome = input.canceled ? 'canceled' : configErrors.length ? 'error' : totals.failed || totals.error ? 'failed' : 'passed'
  return {
    outcome,
    totals,
    assertions: { passed: sum('passed'), failed: sum('failed') },
    durations: { totalMs: input.durationMs, p50Ms: percentile(all, 50), p95Ms: percentile(all, 95) },
    environments,
    tests: [...tests.values()],
    slowest: [...samples].sort((a, b) => b.durationMs - a.durationMs).slice(0, 10),
    failureGroups: [...groups].map(([reason, list]) => ({ reason, failures: list })).sort((a, b) => b.failures.length - a.failures.length),
    configErrors
  }
}

/** Duração legível: 820 ms, 1,4 s. */
export function formatDuration(ms: number, decimal = ','): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1).replace('.', decimal)} s` : `${Math.round(ms)} ms`
}

/** Valor de asserção como texto curto (o esperado e o recebido). */
export function showValue(value: unknown): string {
  if (value === undefined) return '—'
  if (typeof value === 'string') return JSON.stringify(value)
  try {
    return JSON.stringify(value) ?? String(value)
  } catch {
    return String(value)
  }
}
