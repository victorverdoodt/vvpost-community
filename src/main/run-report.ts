import type { FlowNodeResult, FlowRunReport, HistoryRunDetail, ScenarioResult, ScenarioRunReport } from '@shared/ipc'
import type { RunReportInput, RunReportMeta } from '@vvpost/core/report'
import { t } from './i18n'

/** Os formatos de "Exportar relatório" (tela de Testes e Histórico): os do CLI e o PDF do HTML. */
export const RUN_REPORT_FORMATS = ['html', 'markdown', 'junit', 'json', 'pdf'] as const
export type RunReportFormat = (typeof RUN_REPORT_FORMATS)[number]

export const RUN_REPORT_EXTENSION: Record<RunReportFormat, string> = { html: 'html', markdown: 'md', junit: 'xml', json: 'json', pdf: 'pdf' }

/** O texto de um formato; o PDF imprime o HTML (quem imprime é o main, pela janela oculta da documentação). */
export async function renderRunReport(input: RunReportInput, meta: RunReportMeta, format: RunReportFormat): Promise<string> {
  const [{ htmlReport, markdownReport, summarizeReport }, reporters, run] = await Promise.all([
    import('@vvpost/core/report'),
    import('./cli/reporters'),
    import('./cli/run')
  ])
  const result = { workspace: input.workspace ?? '', issues: [], ...input }
  const report = summarizeReport(result)
  if (format === 'html' || format === 'pdf') return htmlReport(result, report, meta, { expand: format === 'pdf' })
  if (format === 'markdown') return markdownReport(result, report, meta)
  if (format === 'junit') return reporters.junitReport(result, meta)
  return reporters.jsonReport(result, run.summarize(result), meta, report)
}

/** Nome sugerido do arquivo: o título sem acento, com a data. */
export function runReportFileName(title: string, startedAt: number, format: RunReportFormat): string {
  const base = title.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'relatorio'
  const day = new Date(startedAt).toISOString().slice(0, 16).replace(/[:T]/g, '-')
  return `${base}-${day}.${RUN_REPORT_EXTENSION[format]}`
}

const iterationOf = (label: string | null) => {
  const m = label ? / #(\d+)$/.exec(label) : null
  return m ? Number(m[1]) : undefined
}

/**
 * Uma execução do Histórico como relatório: os cenários pelas requisições gravadas (status, erro e
 * asserções) e os fluxos pelos nós do relatório. Requisição avulsa do Quick Request não é teste: não exporta.
 */
export function historyRunReport(detail: HistoryRunDetail): { input: RunReportInput; meta: RunReportMeta } {
  if (detail.source === 'request') throw new Error(t('requisição avulsa não tem relatório de testes; exporte uma execução de cenários, de fluxo ou do vvpost run'))
  const report = (detail.report ?? {}) as {
    environments?: string[]
    canceled?: boolean
    error?: string
    outcome?: FlowRunReport['outcome']
    nodes?: FlowNodeResult[]
    flows?: { file: string; environmentId: string; outcome?: FlowRunReport['outcome']; error?: string; nodes?: FlowNodeResult[] }[]
    batches?: { connectorId: string; error?: string }[]
  }
  const batches = new Map<string, ScenarioRunReport>()
  const batch = (connectorId: string) => {
    let b = batches.get(connectorId)
    if (!b) {
      b = { runId: `history-${detail.id}`, connectorId, startedAt: detail.createdAt, durationMs: 0, results: [], totals: { passed: 0, failed: 0, error: 0 }, canceled: detail.outcome === 'canceled' }
      batches.set(connectorId, b)
    }
    return b
  }
  if (detail.source !== 'flow') {
    for (const x of detail.exchanges) {
      if (!x.ref?.scenarioId || !x.ref.endpointId) continue
      const outcome: ScenarioResult['outcome'] = x.outcome === 'passed' ? 'passed' : x.outcome === 'failed' ? 'failed' : 'error'
      const iteration = iterationOf(x.label)
      const r: ScenarioResult = {
        endpointId: x.ref.endpointId,
        scenarioId: x.ref.scenarioId,
        environmentId: x.environmentId ?? '',
        ...(iteration !== undefined && { iteration }),
        outcome,
        request: { method: x.method, url: x.url },
        ...(x.status !== null && { status: x.status }),
        durationMs: x.durationMs,
        ...(x.errorCode && { error: { code: x.errorCode as never, message: x.errorMessage ?? x.errorCode } }),
        assertions: x.assertions ?? [],
        ...(x.response?.body && { bodyPreview: x.response.body.slice(0, 2000) })
      }
      const b = batch(x.connectorId ?? detail.connectorId ?? '')
      b.results.push(r)
      b.totals[outcome]++
      b.durationMs += x.durationMs
    }
    for (const e of report.batches ?? []) if (e.error !== undefined) batch(e.connectorId).error = e.error
    if (detail.source === 'scenarios' && report.error !== undefined && detail.connectorId) batch(detail.connectorId).error = report.error
  }
  const flowReport = (flowId: string, nodes: FlowNodeResult[] = [], outcome?: FlowRunReport['outcome'], error?: string): FlowRunReport => ({
    runId: `history-${detail.id}`,
    flowId,
    startedAt: detail.createdAt,
    durationMs: nodes.reduce((n, x) => n + x.durationMs, 0),
    results: nodes,
    outcome: outcome ?? (nodes.some((n) => n.status === 'error') ? 'failed' : 'success'),
    ...(error !== undefined && { error })
  })
  const flows: RunReportInput['flows'] = []
  if (detail.source === 'flow') {
    const r = flowReport(detail.flowId ?? detail.title, report.nodes, report.outcome, report.error)
    flows.push({ file: detail.flowId ?? '', environmentId: detail.environmentId ?? '', report: { ...r, durationMs: detail.durationMs } })
  }
  for (const f of report.flows ?? []) flows.push({ file: f.file, environmentId: f.environmentId, report: flowReport('', f.nodes, f.outcome, f.error) })
  const environments = report.environments ?? [...new Set([...[...batches.values()].flatMap((b) => b.results.map((r) => r.environmentId)), ...flows.map((f) => f.environmentId)].filter(Boolean))]
  return {
    input: {
      startedAt: detail.createdAt,
      durationMs: detail.durationMs,
      environments,
      scenarios: [...batches.values()],
      flows,
      canceled: detail.outcome === 'canceled' || report.canceled === true
    },
    meta: { title: detail.title }
  }
}
