import type { HistoryOutcome, HistoryRunSummary } from '@shared/ipc'

/** Contagem das execuções na lista por resultado, na ordem em que o inspector mostra, sem os zerados. */
export function outcomeCounts(runs: readonly Pick<HistoryRunSummary, 'outcome'>[]): [HistoryOutcome, number][] {
  const order: HistoryOutcome[] = ['passed', 'failed', 'error', 'canceled']
  const counts = new Map<HistoryOutcome, number>()
  for (const r of runs) counts.set(r.outcome, (counts.get(r.outcome) ?? 0) + 1)
  return order.filter((o) => counts.has(o)).map((o) => [o, counts.get(o)!])
}
