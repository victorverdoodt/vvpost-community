import type { BaselineInfo, ReportOutcome, TestResultRow } from '@vvpost/core/report'
import type { HistoryStore } from './store'
import { t } from '../i18n'

/** A referência de uma comparação no Histórico: os resultados por teste, de onde vieram e a linha do tempo para os instáveis. */
export interface HistoryBaseline {
  rows: TestResultRow[]
  info: BaselineInfo
  /** Por chave, os resultados das execuções anteriores da mesma seleção (a mais antiga primeiro, até 9). */
  timeline: Map<string, ReportOutcome[]>
}

/** A última execução terminada da mesma seleção (`--baseline last`, `baseline: "last"` do MCP); null sem nenhuma. */
export async function historyBaseline(store: HistoryStore, selection: string): Promise<HistoryBaseline | null> {
  const run = await store.lastRun(selection)
  if (!run) return null
  const rows = await store.results(run.id)
  const points = await store.timeline(
    rows.map((r) => r.key),
    { limit: 9, selection }
  )
  return {
    rows,
    info: {
      label: t('Histórico #{id}', { id: run.id }),
      startedAt: run.createdAt,
      runId: run.id,
      ...((run.gitCommit || run.gitBranch) && { git: { ...(run.gitCommit && { commit: run.gitCommit }), ...(run.gitBranch && { branch: run.gitBranch }) } }),
      ...(run.profileId && { profileId: run.profileId })
    },
    timeline: new Map([...points].map(([k, list]) => [k, list.map((p) => p.outcome)]))
  }
}
