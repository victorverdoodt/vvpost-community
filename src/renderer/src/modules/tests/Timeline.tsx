import { useEffect, useMemo, useState } from 'react'
import type { HistoryTimelinePoint } from '@shared/ipc'
import { flipCount, isFailing, FLAKY_MIN_FLIPS, FLAKY_WINDOW } from '@vvpost/core/report/compare'
import { Badge, cx, formatDateTime, formatMs, InspectorSection } from '../../design-system'
import { t } from '../../i18n'

/**
 * Linha do tempo de um teste na tela de Testes (histórico comparado): as últimas execuções de cada
 * cenário e fluxo em cada ambiente, lidas do Histórico pela chave estável (a mesma do relatório e do
 * --skip), com as marcas "regrediu" (falhou agora e passava na anterior) e "instável" (alternou entre
 * passar e falhar 3 ou mais vezes nas últimas 10).
 */

const at = (environmentId: string) => (environmentId ? `@${environmentId}` : '')

/** A chave do Histórico de um cenário num ambiente. */
export const scenarioHistoryKey = (connectorId: string, endpointId: string, scenarioId: string, environmentId: string) =>
  `scenario:${connectorId}/${endpointId}/${scenarioId}${at(environmentId)}`

/** A chave do Histórico de um fluxo (ou de um caso dele) num ambiente. */
export const flowHistoryKey = (flowId: string, caseId: string | undefined, environmentId: string) => `flow:${flowId}${caseId ? `#${caseId}` : ''}${at(environmentId)}`

export type TimelineMark = 'regressed' | 'flaky'

/** As marcas da última execução: regrediu (passava na anterior) e instável. */
export function timelineMarks(points: readonly HistoryTimelinePoint[] | undefined): TimelineMark[] {
  if (!points?.length) return []
  const ran = points.filter((p) => p.outcome !== 'excluded')
  const marks: TimelineMark[] = []
  const last = ran.at(-1)
  const previous = ran.at(-2)
  if (last && previous && isFailing(last.outcome) && !isFailing(previous.outcome)) marks.push('regressed')
  if (flipCount(ran.slice(-FLAKY_WINDOW).map((p) => p.outcome)) >= FLAKY_MIN_FLIPS) marks.push('flaky')
  return marks
}

/** As linhas do tempo das chaves, relidas quando `version` muda (fim de uma execução). */
export function useTimelines(keys: readonly string[], version: unknown, limit = 20): ReadonlyMap<string, HistoryTimelinePoint[]> {
  const joined = useMemo(() => [...new Set(keys)].sort().join('\n'), [keys])
  const [points, setPoints] = useState<ReadonlyMap<string, HistoryTimelinePoint[]>>(new Map())
  useEffect(() => {
    const list = joined ? joined.split('\n') : []
    if (!list.length) return setPoints(new Map())
    let alive = true
    // Sem o Histórico (ou num teste sem a API), a tela só fica sem as marcas.
    void Promise.resolve(window.vvpost.getTestTimeline?.(list, limit))
      .then((r) => alive && r && setPoints(new Map(Object.entries(r))))
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [joined, version, limit])
  return points
}

/** A marca ao lado da célula da matriz. */
export function CellMarks({ marks }: { marks: TimelineMark[] }) {
  if (!marks.length) return null
  return (
    <span className="ml-1 inline-flex gap-0.5 align-middle">
      {marks.includes('regressed') && (
        <Badge tone="danger" title={t('Passava na execução anterior e falhou agora')}>
          {t('regrediu')}
        </Badge>
      )}
      {marks.includes('flaky') && (
        <Badge tone="warning" title={t('Alternou entre passar e falhar 3 ou mais vezes nas últimas 10 execuções')}>
          {t('instável')}
        </Badge>
      )}
    </span>
  )
}

const DOT: Record<HistoryTimelinePoint['outcome'], string> = {
  passed: 'bg-success',
  failed: 'bg-danger',
  error: 'bg-danger',
  skipped: 'bg-danger',
  excluded: 'bg-border'
}

const OUTCOME_TEXT: Record<HistoryTimelinePoint['outcome'], string> = {
  passed: 'ok',
  failed: t('falhou'),
  error: t('erro'),
  skipped: t('pulado'),
  excluded: t('excluído')
}

/** Inspector: uma linha de bolinhas por ambiente, a mais antiga à esquerda. */
export function TimelineSection(props: { rows: { environmentId: string; name: string; key: string }[]; version: unknown }) {
  const points = useTimelines(
    props.rows.map((r) => r.key),
    props.version
  )
  if (!props.rows.length) return null
  const any = props.rows.some((r) => points.get(r.key)?.length)
  return (
    <InspectorSection title={t('Linha do tempo')}>
      {!any ? (
        <p className="text-xs text-muted">{t('Sem execuções no Histórico ainda. Cada execução da tela (e do vvpost run --history) entra aqui.')}</p>
      ) : (
        <ul className="flex flex-col gap-1.5" aria-label={t('Últimas execuções por ambiente')}>
          {props.rows.map((r) => {
            const list = points.get(r.key) ?? []
            return (
              <li key={r.key} className="flex items-center gap-2 text-xs">
                <span className="w-24 shrink-0 truncate text-muted" title={r.name}>
                  {r.name}
                </span>
                <span className="flex flex-wrap gap-0.5" aria-label={t('{n} execuções', { n: list.length })}>
                  {list.map((p) => (
                    <span
                      key={p.runId}
                      className={cx('inline-block size-2.5 rounded-full', DOT[p.outcome])}
                      title={`#${p.runId} · ${formatDateTime(p.createdAt)} · ${OUTCOME_TEXT[p.outcome]} · ${formatMs(p.durationMs)}`}
                    />
                  ))}
                </span>
                <CellMarks marks={timelineMarks(list)} />
              </li>
            )
          })}
        </ul>
      )}
    </InspectorSection>
  )
}
