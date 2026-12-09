import { useCallback, useEffect, useState } from 'react'
import { History, RefreshCw } from 'lucide-react'
import type { EndpointHistory, HistoryOutcome, PluginEndpointHistoryItem } from '@shared/ipc'
import { Badge, cx, EmptyState, formatDateTime, formatMs, IconButton, OutcomeTotals, type Tone } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { OriginBadge, OriginLinks, originSentence } from '../../lib/history-origin'
import { useWorkspace } from '../../panels/useWorkspace'
import { t } from '../../i18n'

const OUTCOME: Record<HistoryOutcome, { label: string; tone: Tone }> = {
  passed: { label: 'ok', tone: 'success' },
  failed: { label: t('falhou'), tone: 'danger' },
  error: { label: t('erro'), tone: 'danger' },
  canceled: { label: t('cancelado'), tone: 'neutral' }
}

const ITEM_TONE: Record<NonNullable<PluginEndpointHistoryItem['tone']>, Tone> = { success: 'success', warning: 'warning', danger: 'danger', muted: 'neutral', running: 'info' }

const when = (at: string | undefined) => {
  if (!at) return ''
  const n = /^\d+$/.test(at) ? Number(at) : Date.parse(at)
  return Number.isFinite(n) && n > 0 ? formatDateTime(n) : at
}

/**
 * A história de um endpoint no Catálogo: as execuções do Histórico que passaram por ele (o resultado só dos testes dele,
 * com o selo da origem) e, para cada plugin com history (o VVBuilder), as execuções dele que mexeram no endpoint, com o
 * estado de cada uma e o link para o chat ou a página.
 */
export function EndpointHistoryView({ connectorId, endpointId }: { connectorId: string; endpointId: string }) {
  const ws = useWorkspace()
  const environmentId = ws.selection.environmentId
  const [data, setData] = useState<EndpointHistory | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const load = useCallback(() => {
    setLoading(true)
    void window.vvpost
      .getEndpointHistory({ connectorId, endpointId, ...(environmentId && { environmentId }) })
      .then((r) => {
        if (r.ok) {
          setData(r.value)
          setError(null)
        } else setError(r.message)
      })
      .finally(() => setLoading(false))
  }, [connectorId, endpointId, environmentId])
  useEffect(load, [load])

  if (!data) {
    return error ? <p className="text-xs text-danger">{error}</p> : <p className="text-xs text-muted">{t('Lendo a história do endpoint…')}</p>
  }
  return (
    <div className="flex flex-col gap-3" aria-label={t('História do endpoint')}>
      <div className="flex items-center gap-2">
        <h4 className="text-xs font-semibold">{t('Execuções no Histórico')}</h4>
        <span className="text-xs text-muted">{data.runs.length}</span>
        <IconButton label={t('Recarregar a história')} className="ml-auto" disabled={loading} onClick={load}>
          <RefreshCw size={13} aria-hidden className={cx(loading && 'animate-spin')} />
        </IconButton>
      </div>
      {data.runs.length === 0 ? (
        <EmptyState icon={<History size={18} aria-hidden />} title={t('Nenhuma execução passou por este endpoint')} description={t('Os cenários, os testes do CLI e as execuções dos plugins (como o VVBuilder) aparecem aqui quando rodam.')} />
      ) : (
        // Lista, não tabela: o cartão do endpoint é estreito e o título da execução precisa caber.
        <ul className="flex flex-col gap-1" aria-label={t('Execuções do endpoint')}>
          {data.runs.map((r) => (
            <li key={r.run.id}>
              <button
                type="button"
                onClick={() => navigate({ module: 'history', runId: r.run.id })}
                title={[r.run.origin ? originSentence(r.run.origin) : r.run.title, ...r.tests].join('\n')}
                className="flex w-full flex-col gap-0.5 rounded-[var(--radius-control)] border border-border-subtle px-2 py-1 text-left text-xs hover:bg-elevated"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Badge tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Badge>
                  {r.run.origin && <OriginBadge origin={r.run.origin} />}
                  {r.run.agent && <Badge tone="info">{t('Agente')}</Badge>}
                  <span className="min-w-0 truncate font-medium">{r.run.title}</span>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-muted">
                  <span>{formatDateTime(r.run.createdAt)}</span>
                  <OutcomeTotals passed={r.totals.passed} failed={r.totals.failed} error={r.totals.error} />
                  <span>{formatMs(r.run.durationMs)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {data.plugins.map((p) => (
        <section key={`${p.pluginId}/${p.pageId}`} className="flex flex-col gap-1.5" aria-label={t('Execuções do {label} neste endpoint', { label: p.label })}>
          <h4 className="text-xs font-semibold">{t('Execuções do {label} neste endpoint', { label: p.label })}</h4>
          {p.error ? (
            <p className="text-xs text-danger">{p.error}</p>
          ) : p.items.length === 0 ? (
            <p className="text-xs text-muted">{t('O {label} não tem execução que mexeu neste endpoint.', { label: p.label })}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {p.items.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-[var(--radius-control)] border border-border-subtle px-2 py-1 text-xs">
                  {i.state && <Badge tone={i.tone ? ITEM_TONE[i.tone] : 'neutral'}>{i.state}</Badge>}
                  <span className="min-w-0 truncate font-medium">{i.title}</span>
                  {i.detail && <span className="text-muted">{i.detail}</span>}
                  {i.at && <span className="text-faint">{when(i.at)}</span>}
                  <OriginLinks
                    className="ml-auto inline-flex gap-2"
                    origin={{ pluginId: p.pluginId, pageId: p.pageId, label: p.label, ...(i.chat && p.chat && { chat: i.chat }), ...(i.route && { route: i.route }) }}
                  />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
