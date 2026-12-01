import type { Flow, FlowCase } from '@vvpost/schemas'
import type { FlowRunReport } from '../types'
import { t } from '../i18n'

// Ordem entre fluxos (flow.dependsOn e cases[].dependsOn): um fluxo, ou um caso dele, só roda
// depois dos que ele cita, no mesmo ambiente; se um deles não passar, ele nem roda
// (DEPENDENCY_FAILED). O mesmo plano e o mesmo agendador servem ao vvpost run, à tela de Testes,
// ao Executar do Flow Studio e ao execute_flow do MCP. Sem Node: o renderer usa.

/** Uma linha da execução: o fluxo inteiro, ou um caso dele num fluxo com casos. */
export interface FlowRow {
  flow: Flow
  case?: FlowCase
}

/** "<fluxo>" ou "<fluxo>#<caso>", como no dependsOn e na matriz de Testes. */
export const flowRowId = (flowId: string, caseId?: string): string => (caseId === undefined ? flowId : `${flowId}#${caseId}`)
const idOf = (row: FlowRow) => flowRowId(row.flow.id, row.case?.id)

/** As linhas de um fluxo: uma por caso, ou o fluxo inteiro sem casos. */
export function rowsOfFlow(flow: Flow): FlowRow[] {
  return flow.cases?.length ? flow.cases.map((c) => ({ flow, case: c })) : [{ flow }]
}

/** O que a linha cita: o dependsOn do fluxo e o do caso. */
export function rowDependsOn(row: FlowRow): string[] {
  return [...new Set([...(row.flow.dependsOn ?? []), ...(row.case?.dependsOn ?? [])])]
}

export interface FlowPlan {
  /** O que roda, em ordem de dependência (quem é esperado vem antes), com as dependências fora da seleção. */
  rows: FlowRow[]
  /** Por linha, as linhas que ela espera. */
  deps: ReadonlyMap<string, readonly string[]>
  /** Linhas que entraram só por serem dependência de uma escolhida. */
  added: ReadonlySet<string>
  /** Linhas escolhidas que não rodam: dependência que não existe ou ciclo. */
  errors: { row: FlowRow; error: string }[]
}

/**
 * Monta a execução das linhas escolhidas. `catalog` são os fluxos que podem ser citados (os comuns
 * do workspace); um fluxo escolhido vale na versão escolhida (o canvas com edições não salvas).
 */
export function planFlowRows(selected: readonly FlowRow[], catalog: readonly Flow[]): FlowPlan {
  const flows = new Map(catalog.map((f) => [f.id, f]))
  for (const row of selected) flows.set(row.flow.id, row.flow)
  const rowById = new Map<string, FlowRow>()
  for (const flow of flows.values()) for (const row of rowsOfFlow(flow)) rowById.set(idOf(row), row)
  // Uma linha escolhida (um caso tirado da lista, por exemplo) também conta.
  for (const row of selected) rowById.set(idOf(row), row)

  const resolve = (row: FlowRow, ref: string): string[] | { error: string } => {
    const [name, caseId] = ref.startsWith('#') ? [row.flow.id, ref.slice(1)] : (ref.split('#') as [string, string?])
    const flow = flows.get(name)
    const self = idOf(row)
    if (!flow) return { error: t('{row} depende de {ref}, que não é um fluxo comum do workspace', { row: self, ref }) }
    if (caseId === undefined) return rowsOfFlow(flow).map(idOf)
    if (!flow.cases?.some((c) => c.id === caseId)) return { error: t('{row} depende de {ref}, mas o fluxo {flow} não tem o caso {caseId}', { row: self, ref, flow: name, caseId }) }
    return [flowRowId(name, caseId)]
  }

  const deps = new Map<string, string[]>()
  const order: string[] = []
  const memo = new Map<string, string | null>()
  const visiting: string[] = []
  const visit = (id: string): string | undefined => {
    const known = memo.get(id)
    if (known !== undefined) return known ?? undefined
    if (visiting.includes(id)) return t('dependsOn em ciclo: {x1}', { x1: [...visiting.slice(visiting.indexOf(id)), id].join(' → ') })
    const row = rowById.get(id)!
    visiting.push(id)
    let problem: string | undefined
    const mine: string[] = []
    for (const ref of rowDependsOn(row)) {
      const found = resolve(row, ref)
      if (!Array.isArray(found)) problem = found.error
      else for (const dep of found) problem ??= visit(dep)
      if (problem) break
      mine.push(...(found as string[]))
    }
    visiting.pop()
    memo.set(id, problem ?? null)
    if (!problem) {
      deps.set(id, [...new Set(mine)])
      order.push(id)
    }
    return problem
  }

  const errors: FlowPlan['errors'] = []
  const chosen = new Set(selected.map(idOf))
  for (const row of selected) {
    const problem = visit(idOf(row))
    if (problem) errors.push({ row, error: problem })
  }
  return {
    rows: order.map((id) => rowById.get(id)!),
    deps,
    added: new Set(order.filter((id) => !chosen.has(id))),
    errors
  }
}

export interface FlowJob {
  row: FlowRow
  rowId: string
  environmentId: string
}

export interface FlowPlanRun {
  plan: FlowPlan
  /** Ambientes; [''] roda sem ambiente. */
  environmentIds: readonly string[]
  /** Linhas × ambientes ao mesmo tempo. */
  concurrency: number
  /** Roda uma linha num ambiente; undefined quando nem começou (cancelado). */
  run(job: FlowJob): Promise<FlowRunReport | undefined>
  /** true para de começar trabalho novo (o que está rodando termina). */
  stopped?(): boolean
  /** Cada resultado assim que sai, também o de uma linha pulada. */
  onReport?(job: FlowJob, report: FlowRunReport): void
}

const hasWebhook = (job: FlowJob) => job.row.flow.nodes.some((n) => n.type === 'webhook')

/**
 * Roda o plano: cada linha em cada ambiente, até `concurrency` ao mesmo tempo, uma linha só depois
 * das que ela espera no mesmo ambiente. Uma dependência que não passou deixa a linha pulada, sem
 * ocupar vaga. Fluxo com nó webhook roda um de cada vez e só quando não há outro fluxo rodando ou
 * pronto para rodar (dois esperando pegariam o mesmo evento). Os resultados vêm na ordem do plano.
 */
export function runFlowPlan(o: FlowPlanRun): Promise<{ job: FlowJob; report: FlowRunReport }[]> {
  const jobs: FlowJob[] = o.plan.rows.flatMap((row) => o.environmentIds.map((environmentId) => ({ row, rowId: idOf(row), environmentId })))
  const byKey = new Map(jobs.map((j) => [`${j.rowId}\0${j.environmentId}`, j]))
  const waits = new Map(jobs.map((j) => [j, (o.plan.deps.get(j.rowId) ?? []).flatMap((d) => byKey.get(`${d}\0${j.environmentId}`) ?? [])]))
  const reports = new Map<FlowJob, FlowRunReport>()
  const finished = new Set<FlowJob>()
  const pending = [...jobs]
  const width = Math.max(1, o.concurrency)
  let running = 0
  let runningPlain = 0
  let webhookBusy = false

  return new Promise((done) => {
    const settle = (job: FlowJob, report: FlowRunReport | undefined) => {
      finished.add(job)
      if (!report) return
      reports.set(job, report)
      o.onReport?.(job, report)
    }
    const ready = (job: FlowJob) => waits.get(job)!.every((d) => finished.has(d))
    const start = (job: FlowJob) => {
      const hook = hasWebhook(job)
      running++
      if (hook) webhookBusy = true
      else runningPlain++
      void o
        .run(job)
        .catch((err: Error): FlowRunReport => ({ ...base(job), outcome: 'failed', error: err.message }))
        .then((report) => settle(job, report))
        .finally(() => {
          running--
          if (hook) webhookBusy = false
          else runningPlain--
          pump()
        })
    }
    const pump = () => {
      if (o.stopped?.()) pending.length = 0
      for (;;) {
        // Quem espera uma dependência que não passou sai pulado na hora.
        for (let i = 0; i < pending.length; i++) {
          const job = pending[i]!
          if (!ready(job)) continue
          const bad = waits.get(job)!.find((d) => reports.get(d)?.outcome !== 'success')
          if (!bad) continue
          pending.splice(i--, 1)
          settle(job, skippedReport(job, bad.rowId, reports.get(bad)))
        }
        if (running >= width) break
        const candidates = pending.filter(ready)
        const pick = candidates.find((j) => !hasWebhook(j)) ?? (!webhookBusy && runningPlain === 0 ? candidates[0] : undefined)
        if (!pick) break
        pending.splice(pending.indexOf(pick), 1)
        start(pick)
      }
      if (running > 0) return
      // Sem nada rodando, o que sobrou não tem como ficar pronto: não acontece num plano sem ciclo.
      for (const job of pending.splice(0)) settle(job, undefined)
      done(jobs.flatMap((job) => (reports.has(job) ? [{ job, report: reports.get(job)! }] : [])))
    }
    pump()
  })
}

function base(job: FlowJob): Omit<FlowRunReport, 'outcome'> {
  const c = job.row.case
  return {
    runId: '',
    flowId: job.row.flow.id,
    startedAt: Date.now(),
    durationMs: 0,
    results: [],
    ...(c && { case: { id: c.id, name: c.name, failures: [] } })
  }
}

function skippedReport(job: FlowJob, dependency: string, report: FlowRunReport | undefined): FlowRunReport {
  const what = !report ? t('não rodou') : report.skipped ? t('foi pulado') : report.outcome === 'canceled' ? t('foi cancelado') : t('não passou')
  return {
    ...base(job),
    outcome: 'failed',
    skipped: { code: 'DEPENDENCY_FAILED', dependency, message: t('depende de {dependency}, que {what}; não rodou', { dependency, what }) }
  }
}
