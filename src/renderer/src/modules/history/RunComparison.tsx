import { useEffect, useState } from 'react'
import type { HistoryComparisonEntry, HistoryRunComparison, HistoryRunDetail, HistoryRunSummary, HistoryTestOutcome } from '@shared/ipc'
import { Badge, Button, controlClass, cx, EmptyState, formatDateTime, formatMs, table } from '../../design-system'
import { DiffView } from '../git/DiffView'
import { t } from '../../i18n'

const OUTCOME: Record<HistoryTestOutcome, string> = {
  passed: 'ok',
  failed: t('falhou'),
  error: t('erro'),
  excluded: t('excluído'),
  skipped: t('pulado')
}

const tone = (o: HistoryTestOutcome | undefined) => (o === 'passed' ? 'text-success' : o === 'excluded' || o === undefined ? 'text-muted' : 'text-danger')

/**
 * Comparar com…: a execução contra a referência (padrão: a anterior do mesmo perfil ou da mesma
 * seleção), teste a teste, com Regressões, Corrigidos, Instáveis, Mais lentos, Novos e Removidos. Numa
 * regressão de cenário, o corpo das duas respostas lado a lado (quando o nível do histórico guardou).
 */
export function RunComparison({ run }: { run: HistoryRunDetail }) {
  const [candidates, setCandidates] = useState<HistoryRunSummary[] | null>(null)
  const [baselineId, setBaselineId] = useState<number | undefined>(undefined)
  const [result, setResult] = useState<HistoryRunComparison | null | undefined>(undefined)
  const [diff, setDiff] = useState<HistoryComparisonEntry | null>(null)

  useEffect(() => {
    setBaselineId(undefined)
    setDiff(null)
    let alive = true
    void window.vvpost.listComparableRuns(run.id).then((list) => alive && setCandidates(list))
    return () => {
      alive = false
    }
  }, [run.id])

  useEffect(() => {
    let alive = true
    setResult(undefined)
    void window.vvpost.compareHistoryRuns(run.id, baselineId).then((r) => alive && setResult(r))
    return () => {
      alive = false
    }
  }, [run.id, baselineId])

  const picker = (
    <label className="flex items-center gap-2 text-xs">
      <span className="text-muted">{t('Comparar com')}</span>
      <select
        aria-label={t('Execução de referência')}
        className={cx(controlClass, 'max-w-96')}
        value={baselineId ?? ''}
        onChange={(e) => setBaselineId(e.target.value ? Number(e.target.value) : undefined)}
      >
        <option value="">{t('a anterior da mesma seleção')}</option>
        {(candidates ?? []).map((c) => (
          <option key={c.id} value={c.id}>
            {`#${c.id} · ${formatDateTime(c.createdAt)} · ${c.title}${c.selection === run.selection ? '' : ` (${t('outra seleção')})`}`}
          </option>
        ))}
      </select>
    </label>
  )

  if (result === undefined) return <div className="flex flex-col gap-2 p-3">{picker}</div>
  if (result === null) {
    return (
      <div className="flex min-h-0 flex-1 flex-col p-3">
        {picker}
        <EmptyState
          title={t('Nada para comparar')}
          description={
            run.selection
              ? t('Não há execução anterior com resultado por teste desta seleção. Escolha outra referência acima, ou rode de novo.')
              : t('Esta execução foi gravada antes do histórico comparado e não tem resultado por teste.')
          }
        />
      </div>
    )
  }
  const c = result.comparison
  const sections: { id: keyof typeof c; title: string; badge: 'danger' | 'success' | 'warning' | 'neutral'; detail: (e: HistoryComparisonEntry) => React.ReactNode }[] = [
    { id: 'regressions', title: t('Regressões'), badge: 'danger', detail: (e) => <Why e={e} /> },
    { id: 'fixed', title: t('Corrigidos'), badge: 'success', detail: (e) => <Change e={e} /> },
    { id: 'flaky', title: t('Instáveis'), badge: 'warning', detail: (e) => t('alternou {n} vezes nas últimas execuções', { n: e.flips ?? 0 }) },
    { id: 'slower', title: t('Mais lentos'), badge: 'warning', detail: (e) => `${formatMs(e.beforeMs ?? 0)} → ${formatMs(e.afterMs ?? 0)}` },
    { id: 'added', title: t('Novos'), badge: 'neutral', detail: (e) => <span className={tone(e.after)}>{e.after ? OUTCOME[e.after] : ''}</span> },
    { id: 'removed', title: t('Removidos'), badge: 'neutral', detail: (e) => <span className={tone(e.before)}>{e.before ? OUTCOME[e.before] : ''}</span> },
    { id: 'stillFailing', title: t('Continuam falhando'), badge: 'danger', detail: (e) => <Why e={e} /> }
  ]
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3" aria-label={t('Comparação com a referência')}>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {picker}
        <span className="text-xs text-muted">
          {t('Referência #{id} de {when}', { id: result.baseline.id, when: formatDateTime(result.baseline.createdAt) })}
          {result.baseline.gitCommit && ` · ${t('commit {commit}', { commit: result.baseline.gitCommit.slice(0, 12) })}`}
        </span>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5" aria-label={t('Totais da comparação')}>
        {sections.map((s) => (
          <Badge key={s.id} tone={(c[s.id] as HistoryComparisonEntry[]).length ? s.badge : 'neutral'}>
            {`${s.title}: ${(c[s.id] as HistoryComparisonEntry[]).length}`}
          </Badge>
        ))}
      </div>
      {!c.regressions.length && <p className="mb-2 text-xs text-success">{t('Nenhuma regressão.')}</p>}
      {sections.map((s) => {
        const list = c[s.id] as HistoryComparisonEntry[]
        if (!list.length) return null
        return (
          <section key={s.id} className="mb-3" aria-label={s.title}>
            <h3 className="mb-1 text-xs font-semibold">{`${s.title} (${list.length})`}</h3>
            <table className={table.root}>
              <tbody>
                {list.map((e) => (
                  <tr key={e.key} className={table.row}>
                    <td className={cx(table.td, 'font-mono')}>{e.label}</td>
                    <td className={cx(table.td, 'whitespace-nowrap text-muted')}>{e.environmentId}</td>
                    <td className={cx(table.td, 'w-full')}>{s.detail(e)}</td>
                    <td className={table.td}>
                      {s.id === 'regressions' && e.kind === 'scenario' && (
                        <Button size="sm" variant="ghost" onClick={() => setDiff(diff?.key === e.key ? null : e)}>
                          {diff?.key === e.key ? t('Fechar o diff') : t('Ver o diff')}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {s.id === 'regressions' && diff && <BodyDiff entry={diff} runId={run.id} baselineId={result.baseline.id} />}
          </section>
        )
      })}
    </div>
  )
}

function Change({ e }: { e: HistoryComparisonEntry }) {
  return (
    <span>
      <span className={tone(e.before)}>{e.before ? OUTCOME[e.before] : '—'}</span>
      {' → '}
      <span className={tone(e.after)}>{e.after ? OUTCOME[e.after] : '—'}</span>
    </span>
  )
}

function Why({ e }: { e: HistoryComparisonEntry }) {
  return (
    <span className="flex flex-col">
      <span>
        <Change e={e} />
        {e.reason && <span className="ml-2 font-mono text-muted">{e.reason}</span>}
      </span>
      {e.message && <span className="text-muted">{e.message}</span>}
    </span>
  )
}

/** A requisição do cenário numa execução: o rótulo "<endpoint>/<cenário>[ #n]" e o ambiente. */
function exchangeFor(run: HistoryRunDetail, e: HistoryComparisonEntry) {
  const scenario = e.label.split('/').slice(1).join('/')
  return run.exchanges.find((x) => x.label === scenario && (x.environmentId ?? '') === e.environmentId)
}

const bodyText = (x: ReturnType<typeof exchangeFor>) => {
  if (!x) return null
  if (x.response?.body !== undefined) return x.response.body
  return x.errorCode ? `${x.errorCode}: ${x.errorMessage ?? ''}` : null
}

function BodyDiff(props: { entry: HistoryComparisonEntry; runId: number; baselineId: number }) {
  const [bodies, setBodies] = useState<{ before: string | null; after: string | null; labels: [string, string] } | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    setBodies(undefined)
    void Promise.all([window.vvpost.getHistoryRun(props.baselineId), window.vvpost.getHistoryRun(props.runId)]).then(([b, a]) => {
      if (!alive) return
      const xb = b ? exchangeFor(b, props.entry) : undefined
      const xa = a ? exchangeFor(a, props.entry) : undefined
      const before = bodyText(xb)
      const after = bodyText(xa)
      if (before === null && after === null) return setBodies(null)
      const label = (x: typeof xa, id: number) => `#${id}${x?.status !== null && x?.status !== undefined ? ` · ${x.status}` : ''}`
      setBodies({ before, after, labels: [label(xb, props.baselineId), label(xa, props.runId)] })
    })
    return () => {
      alive = false
    }
  }, [props.entry, props.runId, props.baselineId])
  if (bodies === undefined) return null
  if (bodies === null) return <p className="mt-1 text-xs text-faint">{t('O nível do histórico não guardou o corpo das respostas.')}</p>
  return (
    <div className="mt-2 flex max-h-96 min-h-0 flex-col overflow-hidden rounded border border-border">
      <DiffView diff={{ path: t('resposta'), before: bodies.before, after: bodies.after }} labels={bodies.labels} />
    </div>
  )
}
