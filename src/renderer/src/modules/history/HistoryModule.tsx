import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Copy, ExternalLink, FlaskConical, History, RefreshCw, RotateCcw, Server, Settings2, Terminal, Trash2, Workflow } from 'lucide-react'
import type {
  FlowNodeResult,
  HistoryExchange,
  HistoryOutcome,
  HistoryQuery,
  HistoryRunDetail,
  HistoryRunSummary,
  HistorySettings,
  HistorySource,
  HistoryStats,
  HttpErrorCode,
  HttpResult
} from '@shared/ipc'
import {
  AssertionList,
  Badge,
  Button,
  CodeEditor,
  controlClass,
  cx,
  EmptyState,
  Field,
  formatBytes,
  formatJson,
  formatMs,
  IconButton,
  InspectorPanel,
  InspectorSection,
  MethodBadge,
  OutcomeCell,
  failureKind,
  OutcomeTotals,
  ResponseViewer,
  SegmentedControl,
  table,
  separator,
  Shortcut,
  Tabs,
  useContextMenu,
  useMenuCommands,
  usePromptDialog,
  useToast,
  type ContextMenuEntries,
  type Outcome,
  formatDateTime,
  formatTime,
  ResizablePane
} from '../../design-system'
import { copyText } from '../../lib/clipboard'
import { subscribeAgentRuns } from '../../lib/mcp-activity'
import { navigate, useNavigation } from '../../lib/navigate'
import { openInQuickRequest } from '../../lib/open-request'
import { toCode } from '../../lib/request-code'
import { HistorySettingsView, LEVEL_LABEL } from './HistorySettings'
import { outcomeCounts } from './overview'
import { confirmProtected } from '../../lib/protected'
import { useWorkspace } from '../../panels/useWorkspace'
import { t, tr } from '../../i18n'
import { ExportReportButton } from '../tests/ExportReport'
import { RunComparison } from './RunComparison'
import { OriginBadge, OriginLinks, originSentence, useHistoryOrigins } from '../../lib/history-origin'

/**
 * remote: as execuções de um Execution Runner, de qualquer origem; agent: as do agente pelo MCP; origin:<plugin>/<página>:
 * as que um plugin trouxe (o VVBuilder).
 */
type SourceFilter = HistorySource | 'all' | 'remote' | 'agent' | `origin:${string}`

export const SOURCE_LABEL: Record<HistorySource, string> = {
  request: 'Quick Request',
  scenarios: t('Cenários'),
  flow: t('Fluxo'),
  cli: 'CLI'
}

const OUTCOME_LABEL: Record<HistoryOutcome, string> = {
  passed: 'ok',
  failed: t('falhou'),
  error: t('erro'),
  canceled: t('cancelado')
}

/** Cancelado aparece como erro na célula (com o texto dizendo "cancelado"). */
const cellOutcome = (o: HistoryOutcome | null): Outcome | undefined => (o === null ? undefined : o === 'canceled' ? 'error' : o)

const PAGE = 100

/**
 * Histórico: toda execução do app (Quick Request, cenários, fluxos) e do CLI com
 * `--history`, com as requisições como foram montadas e como foram para a rede, a resposta, as
 * asserções e os logs, no nível de riqueza de cada origem. Daqui uma requisição é reaberta no
 * Quick Request ou reproduzida, com {{VAR}} e auth resolvidos de novo.
 */
export default function HistoryModule() {
  const [source, setSource] = useState<SourceFilter>('all')
  const [outcome, setOutcome] = useState<HistoryOutcome | ''>('')
  const [search, setSearch] = useState('')
  const [profile, setProfile] = useState('')
  const [profiles, setProfiles] = useState<string[]>([])
  const [runs, setRuns] = useState<HistoryRunSummary[] | null>(null)
  const [more, setMore] = useState(false)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [detail, setDetail] = useState<HistoryRunDetail | null>(null)
  const [exchangeId, setExchangeId] = useState<number | null>(null)
  const [view, setView] = useState<'runs' | 'settings'>('runs')
  const root = useRef<HTMLDivElement>(null)
  useNavigation('history', (target) => {
    setView('runs')
    if (target.runId !== undefined) {
      setSource('all')
      setOutcome('')
      setSearch('')
      setProfile('')
      setSelectedId(target.runId)
    }
  })

  const query = useMemo<HistoryQuery>(
    () => ({
      ...(source === 'remote'
        ? { remote: true }
        : source === 'agent'
          ? { agent: true }
          : source.startsWith('origin:')
            ? { origin: source.slice('origin:'.length) }
            : source !== 'all' && { source: source as HistorySource }),
      ...(outcome && { outcome }),
      ...(search.trim() && { search: search.trim() }),
      ...(profile && { profileId: profile }),
      limit: PAGE
    }),
    [source, outcome, search, profile]
  )

  const refresh = useCallback(() => {
    void window.vvpost.listHistory(query).then((rows) => {
      setRuns(rows)
      setMore(rows.length === PAGE)
    })
    void window.vvpost.listHistoryProfiles().then(setProfiles)
  }, [query])

  // As execuções dos plugins com history (o VVBuilder) entram quando o Histórico está à vista: o main respeita o intervalo
  // de cada origem, então chamar a cada volta do relógio não chama o plugin a cada vez.
  const origins = useHistoryOrigins()
  const ws = useWorkspace()
  const environmentId = ws.selection.environmentId
  const syncOrigins = useCallback(
    (force = false) => {
      if (!origins.length) return
      void window.vvpost.syncHistoryOrigins(environmentId || undefined, force).then((r) => {
        if (r.imported > 0) refresh()
      })
    },
    [origins.length, environmentId, refresh]
  )
  useEffect(() => {
    if (root.current?.offsetParent) syncOrigins()
  }, [syncOrigins])
  // Um filtro de origem que saiu (plugin desligado) volta para Tudo.
  useEffect(() => {
    if (source.startsWith('origin:') && !origins.some((o) => `origin:${o.pluginId}/${o.pageId}` === source)) setSource('all')
  }, [origins, source])

  // A busca espera a digitação parar; os filtros recarregam na hora.
  useEffect(() => {
    const timer = setTimeout(refresh, search ? 200 : 0)
    return () => clearTimeout(timer)
  }, [refresh, search])

  // O módulo fica montado quando oculto: só relê enquanto está visível (execuções de outros módulos).
  useEffect(() => {
    const tick = () => {
      if (!root.current?.offsetParent) return
      refresh()
      syncOrigins()
    }
    const interval = setInterval(tick, 4000)
    window.addEventListener('focus', tick)
    return () => {
      clearInterval(interval)
      window.removeEventListener('focus', tick)
    }
  }, [refresh, syncOrigins])

  // Uma execução do agente pelo MCP entrou no histórico: aparece na hora, como as do app.
  useEffect(
    () =>
      subscribeAgentRuns(({ run }) => {
        if ('historyId' in run && run.historyId !== null && root.current?.offsetParent) refresh()
      }),
    [refresh]
  )

  useEffect(() => {
    if (selectedId === null) {
      setDetail(null)
      return
    }
    let alive = true
    void window.vvpost.getHistoryRun(selectedId).then((d) => {
      if (!alive) return
      setDetail(d)
      setExchangeId(d?.exchanges[0]?.id ?? null)
    })
    return () => {
      alive = false
    }
  }, [selectedId])

  const loadMore = () => {
    const last = runs?.at(-1)
    if (!last) return
    void window.vvpost.listHistory({ ...query, beforeId: last.id }).then((rows) => {
      setRuns((all) => [...(all ?? []), ...rows])
      setMore(rows.length === PAGE)
    })
  }

  const exchange = detail?.exchanges.find((x) => x.id === exchangeId) ?? null

  // Menus de contexto da lista de execuções e das requisições de uma execução.
  const ctx = useContextMenu()
  const notify = useToast()
  const dialog = usePromptDialog()
  // Reproduzir num ambiente protegido pede confirmação, como qualquer disparo (docs/security-model.md).
  const confirmReplay = (x: HistoryExchange) =>
    confirmProtected(dialog.confirm, [ws.workspace?.environments.find((e) => e.id === x.environmentId)], t('Reproduzir a requisição'))
  const copy = (text: string, what: string) =>
    void copyText(text, what).then((m) => notify(m, 'success'), () => notify(t('Não deu para copiar.'), 'danger'))
  const firstExchange = async (id: number) => {
    const run = id === detail?.id ? detail : await window.vvpost.getHistoryRun(id)
    const x = run?.exchanges[0]
    if (!x) notify(t('A execução não tem requisições guardadas.'), 'warning')
    return x ?? null
  }
  const replay = async (x: HistoryExchange) => {
    if (!x.replayable) return notify(t('Reproduzir indisponível: {reason}.', { reason: x.replayBlocked ?? t('nível de histórico baixo') }), 'warning')
    if (!(await confirmReplay(x))) return
    const r = await window.vvpost.replayHistory(x.id)
    if (!r.ok) return notify(r.message, 'warning')
    notify(r.result.ok ? t('Reproduzida: HTTP {status}', { status: r.result.response.status }) : t('Reproduzida com erro: {code}', { code: r.result.error.code }), r.result.ok && r.result.response.status < 400 ? 'success' : 'warning')
    refresh()
    if (r.runId !== null) setSelectedId(r.runId)
  }
  const exchangeEntries = (x: HistoryExchange): ContextMenuEntries => [
    { id: 'reopen', label: t('Reabrir no Quick Request'), icon: <ExternalLink size={14} aria-hidden />, shortcut: Shortcut.openInNewTab, run: () => reopenExchange(x, notify) },
    { id: 'replay', label: t('Reproduzir'), icon: <RotateCcw size={14} aria-hidden />, shortcut: Shortcut.run, disabled: !x.replayable, hint: x.replayable ? undefined : x.replayBlocked, run: () => void replay(x) },
    separator,
    { id: 'copy-url', label: t('Copiar URL'), icon: <Copy size={14} aria-hidden />, shortcut: Shortcut.copy, run: () => copy(x.sent?.url ?? x.url, t('URL copiada')) },
    { id: 'copy-curl', label: t('Copiar como cURL'), icon: <Terminal size={14} aria-hidden />, shortcut: Shortcut.copyAsCurl, run: () => copy(exchangeCurl(x), t('cURL copiado (segredos mascarados)')) },
    x.response?.body !== undefined && { id: 'copy-body', label: t('Copiar o corpo da resposta'), run: () => copy(x.response!.body!, t('Corpo copiado')) }
  ]
  const runEntries = (r: HistoryRunSummary): ContextMenuEntries => [
    { id: 'open', label: t('Ver a execução'), run: () => setSelectedId(r.id) },
    {
      id: 'reopen',
      label: t('Reabrir no Quick Request'),
      icon: <ExternalLink size={14} aria-hidden />,
      shortcut: Shortcut.openInNewTab,
      disabled: r.exchangeCount === 0,
      run: () => void firstExchange(r.id).then((x) => x && reopenExchange(x, notify))
    },
    {
      id: 'replay',
      label: r.exchangeCount > 1 ? t('Reproduzir a primeira requisição') : t('Reproduzir'),
      icon: <RotateCcw size={14} aria-hidden />,
      shortcut: Shortcut.run,
      disabled: r.exchangeCount === 0,
      run: () => void firstExchange(r.id).then((x) => x && replay(x))
    },
    separator,
    r.url && { id: 'copy-url', label: t('Copiar URL'), icon: <Copy size={14} aria-hidden />, shortcut: Shortcut.copy, run: () => copy(r.url!, t('URL copiada')) },
    {
      id: 'copy-curl',
      label: t('Copiar como cURL'),
      icon: <Terminal size={14} aria-hidden />,
      shortcut: Shortcut.copyAsCurl,
      disabled: r.exchangeCount === 0,
      run: () => void firstExchange(r.id).then((x) => x && copy(exchangeCurl(x), t('cURL copiado (segredos mascarados)')))
    },
    separator,
    r.flowId && { id: 'flow', label: t('Abrir o fluxo no Flow Studio'), icon: <Workflow size={14} aria-hidden />, run: () => navigate({ module: 'flows', flowId: r.flowId! }) },
    r.source === 'scenarios' && r.connectorId && { id: 'tests', label: t('Abrir os cenários em Tests'), icon: <FlaskConical size={14} aria-hidden />, run: () => navigate({ module: 'scenarios', connectorId: r.connectorId! }) },
    r.connectorId && { id: 'catalog', label: t('Abrir o conector no Catálogo'), run: () => navigate({ module: 'catalog', connectorId: r.connectorId! }) },
    r.replayOf !== null && { id: 'original', label: t('Ver a execução original (#{replayOf})', { replayOf: r.replayOf }), run: () => setSelectedId(r.replayOf) },
    separator,
    {
      id: 'delete',
      label: t('Apagar…'),
      icon: <Trash2 size={14} aria-hidden />,
      shortcut: Shortcut.remove,
      danger: true,
      run: async () => {
        const ok = await dialog.confirm({ title: t('Apagar esta execução do histórico?'), message: r.url ?? r.title, confirmLabel: t('Apagar'), danger: true })
        if (!ok) return
        await window.vvpost.deleteHistoryRun(r.id)
        if (r.id === selectedId) setSelectedId(null)
        refresh()
      }
    }
  ]
  const selectedRun = runs?.find((r) => r.id === selectedId)
  useMenuCommands(t('Histórico'), [
    {
      id: 'reload',
      label: t('Recarregar o histórico'),
      icon: <RefreshCw size={14} aria-hidden />,
      run: () => {
        refresh()
        syncOrigins(true)
      }
    },
    { id: 'settings', label: view === 'settings' ? t('Voltar às execuções') : t('Configurar o histórico'), icon: <Settings2 size={14} aria-hidden />, run: () => setView(view === 'settings' ? 'runs' : 'settings') },
    ...(selectedRun && view === 'runs' ? runEntries(selectedRun).filter((e) => e && 'id' in e && e.id !== 'open') : [])
  ], { shortcuts: true })

  const afterDelete = () => {
    setSelectedId(null)
    refresh()
  }

  return (
    <div ref={root} className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border px-3 py-1.5">
          <SegmentedControl<SourceFilter>
            label={t('Origem')}
            value={source}
            onChange={setSource}
            options={[
              { value: 'all', label: t('Tudo') },
              { value: 'request', label: t('Requisições') },
              { value: 'scenarios', label: t('Cenários') },
              { value: 'flow', label: t('Fluxos') },
              { value: 'cli', label: 'CLI' },
              { value: 'remote', label: t('Remotas') },
              { value: 'agent', label: t('Agente') },
              ...origins.map((o) => ({ value: `origin:${o.pluginId}/${o.pageId}` as SourceFilter, label: o.label }))
            ]}
          />
          <select
            aria-label={t('Resultado')}
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as HistoryOutcome | '')}
            className={cx(controlClass, 'shrink-0')}
          >
            <option value="">{t('Qualquer resultado')}</option>
            <option value="passed">{t('Ok')}</option>
            <option value="failed">{t('Falhou')}</option>
            <option value="error">{t('Erro')}</option>
            <option value="canceled">{t('Cancelado')}</option>
          </select>
          {(profiles.length > 0 || profile) && (
            <select aria-label={t('Perfil')} value={profile} onChange={(e) => setProfile(e.target.value)} className={controlClass}>
              <option value="">{t('Qualquer perfil')}</option>
              {[...new Set([...profiles, ...(profile ? [profile] : [])])].map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}
          <input
            type="search"
            aria-label={t('Procurar no histórico')}
            placeholder={t('Procurar por URL, cenário ou título')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cx(controlClass, 'w-72 shrink-0 font-mono')}
          />
          <span className="flex-1" />
          <IconButton label={t('Recarregar')} onClick={refresh}>
            <RefreshCw size={14} aria-hidden />
          </IconButton>
          <Button
            size="sm"
            variant={view === 'settings' ? 'primary' : 'secondary'}
            icon={<Settings2 size={14} aria-hidden />}
            aria-pressed={view === 'settings'}
            onClick={() => setView(view === 'settings' ? 'runs' : 'settings')}
          >
            {t('Configurar')}
          </Button>
        </div>

        {view === 'settings' ? (
          <HistorySettingsView onChanged={refresh} />
        ) : runs === null ? null : runs.length === 0 ? (
          <EmptyState
            icon={<History size={20} aria-hidden />}
            title={query.source || query.outcome || query.search || query.profileId ? t('Nada encontrado') : t('Histórico vazio')}
            description={
              query.source || query.outcome || query.search || query.profileId
                ? t('Nenhuma execução corresponde aos filtros.')
                : t('Requisições do Quick Request, lotes de cenários e fluxos aparecem aqui, com request e response no nível escolhido em Configurar.')
            }
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <ResizablePane
              id="history.runs"
              edge="bottom"
              unit="%"
              label={t('Altura da lista de execuções')}
              defaultSize={40}
              min={12}
              max={85}
              className="overflow-auto border-b border-border"
            >
              <RunsTable runs={runs} selectedId={selectedId} onSelect={setSelectedId} menu={(r) => ctx.bind(t('Execução {name}', { name: r.url ?? r.title }), () => runEntries(r))} />
              {more && (
                <div className="p-2 text-center">
                  <Button size="sm" variant="ghost" onClick={loadMore}>
                    {t('Carregar mais')}
                  </Button>
                </div>
              )}
            </ResizablePane>
            {detail ? (
              <RunView run={detail} exchange={exchange} onSelectExchange={setExchangeId} menu={(x) => ctx.bind(t('Requisição {name}', { name: x.label ?? x.url }), () => exchangeEntries(x))} />
            ) : (
              <EmptyState title={t('Nenhuma execução selecionada')} description={t('Escolha uma linha para ver as requisições, a resposta e as asserções.')} />
            )}
          </div>
        )}
      </div>
      {ctx.menu}
      {dialog.element}
      <InspectorPanel id="history" title={t('Inspector')}>
        {detail && view === 'runs' ? (
          <RunInspector
            run={detail}
            exchange={exchange}
            onOpenRun={(id) => setSelectedId(id)}
            confirmReplay={confirmReplay}
            onReplayed={(id) => {
              refresh()
              if (id !== null) setSelectedId(id)
            }}
            onDeleted={afterDelete}
          />
        ) : (
          <HistoryOverview runs={runs ?? []} more={more} onConfigure={() => setView('settings')} />
        )}
      </InspectorPanel>
    </div>
  )
}

type MenuBinding = ReturnType<ReturnType<typeof useContextMenu>['bind']>

function RunsTable(props: {
  runs: HistoryRunSummary[]
  selectedId: number | null
  onSelect: (id: number) => void
  menu: (r: HistoryRunSummary) => MenuBinding
}) {
  return (
    <table className={table.root} aria-label={t('Execuções')}>
      <thead className={table.head}>
        <tr>
          <th className={table.th}>{t('Quando')}</th>
          <th className={table.th}>{t('Origem')}</th>
          <th className={table.th}>{t('Execução')}</th>
          <th className={table.th}>{t('Resultado')}</th>
          <th className={cx(table.th, 'text-right')}>{t('Duração')}</th>
          <th className={cx(table.th, 'text-right')}>{t('Requisições')}</th>
        </tr>
      </thead>
      <tbody>
        {props.runs.map((r) => {
          const active = r.id === props.selectedId
          return (
            <tr
              key={r.id}
              className={cx(table.row, 'cursor-pointer', active && 'bg-accent/10')}
              onClick={() => props.onSelect(r.id)}
              {...props.menu(r)}
            >
              <td className={cx(table.td, 'whitespace-nowrap text-muted')} title={formatDateTime(r.createdAt)}>
                {formatWhen(r.createdAt)}
              </td>
              <td className={cx(table.td, 'whitespace-nowrap')}>
                <span className="flex items-center gap-1">
                  <Badge tone={r.source === 'request' ? 'info' : r.source === 'cli' ? 'neutral' : 'accent'}>{SOURCE_LABEL[r.source]}</Badge>
                  {r.remote && (
                    <Badge tone="warning" title={t('Execution Runner de {source}, execução #{runId}', { source: r.remote.source, runId: r.remote.runId })}>
                      <Server size={11} aria-hidden />{' '}{t('Remota')}
                    </Badge>
                  )}
                  {r.agent && (
                    <Badge tone="info" title={t('Disparada pelo agente de IA pelo MCP ({tool})', { tool: r.agent.tool })}>
                      <Bot size={11} aria-hidden />{' '}{t('Agente')}
                    </Badge>
                  )}
                  {r.origin && <OriginBadge origin={r.origin} />}
                </span>
              </td>
              <td className={cx(table.td, 'max-w-0 w-full')}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.onSelect(r.id)
                  }}
                  className="flex w-full min-w-0 items-center gap-2 text-left"
                >
                  {r.source === 'request' && r.method && <MethodBadge method={r.method} className="w-14" />}
                  <span className={cx('min-w-0 truncate', r.source === 'request' && 'font-mono')}>
                    {r.source === 'request' ? r.url : r.title}
                  </span>
                  {r.replayOf !== null && <Badge tone="cyan">{t('reproduzida')}</Badge>}
                  {r.profileId && <Badge tone="neutral" title={t('Perfil de execução {id}', { id: r.profileId })}>{r.profileId}</Badge>}
                </button>
              </td>
              <td className={cx(table.td, 'whitespace-nowrap')}>
                <OutcomeCell
                  outcome={cellOutcome(r.outcome)}
                  kind={r.errorCode ? failureKind(r.errorCode) : undefined}
                  text={runCellText(r)}
                  label={t('Resultado: {outcome}', { outcome: OUTCOME_LABEL[r.outcome] })}
                />
              </td>
              <td className={cx(table.td, 'text-right font-mono whitespace-nowrap text-muted')}>{formatMs(r.durationMs)}</td>
              <td className={cx(table.td, 'text-right font-mono text-muted')}>{r.exchangeCount}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function runCellText(r: HistoryRunSummary): string {
  if (r.outcome === 'canceled') return t('cancelado')
  if (r.source === 'request') return r.status !== null ? String(r.status) : (r.errorCode ?? t('erro'))
  if (r.totals) return `${r.totals.passed}/${r.totals.passed + r.totals.failed + r.totals.error}`
  return OUTCOME_LABEL[r.outcome]
}

type DetailTab = 'response' | 'request' | 'assertions' | 'logs' | 'nodes' | 'compare'

function RunView(props: {
  run: HistoryRunDetail
  exchange: HistoryExchange | null
  onSelectExchange: (id: number) => void
  menu: (x: HistoryExchange) => MenuBinding
}) {
  const { run, exchange } = props
  const nodes = flowNodes(run.report)
  const [tab, setTab] = useState<DetailTab>('response')
  const tabs: { id: DetailTab; label: string }[] = [
    { id: 'response', label: t('Resposta') },
    { id: 'request', label: t('Requisição') },
    ...(exchange?.assertions?.length ? [{ id: 'assertions' as const, label: t('Asserções ({length})', { length: exchange.assertions.length }) }] : []),
    ...(exchange?.logs ? [{ id: 'logs' as const, label: t('Logs') }] : []),
    ...(nodes.length ? [{ id: 'nodes' as const, label: t('Nós ({length})', { length: nodes.length }) }] : []),
    // Comparar com…: lote de cenários, fluxo e vvpost run (uma requisição avulsa não é teste).
    ...(run.source !== 'request' ? [{ id: 'compare' as const, label: t('Comparar com…') }] : [])
  ]
  const current = tabs.some((item) => item.id === tab) ? tab : 'response'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {run.totals && run.source !== 'request' && (
        <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
          <div className="min-w-0 flex-1">
            <OutcomeTotals {...run.totals}>
              {run.outcome === 'canceled' && <Badge tone="warning">{t('cancelado')}</Badge>}
              <span className="text-muted">{t('nível {toLowerCase}', { toLowerCase: LEVEL_LABEL[run.level].toLowerCase() })}</span>
            </OutcomeTotals>
          </div>
          <ExportReportButton source={() => ({ historyId: run.id })} />
        </div>
      )}
      {run.exchanges.length > 1 && (
        <div className="max-h-40 shrink-0 overflow-auto border-b border-border">
          <table className={table.root} aria-label={t('Requisições da execução')}>
            <tbody>
              {run.exchanges.map((x) => (
                <tr key={x.id} className={cx(table.row, x.id === exchange?.id && 'bg-accent/10')} {...props.menu(x)}>
                  <td className="px-3 py-1.5 whitespace-nowrap text-muted">{x.label ?? `#${x.seq + 1}`}</td>
                  <td className="w-full max-w-0 px-3 py-1.5">
                    <button
                      type="button"
                      aria-current={x.id === exchange?.id ? 'true' : undefined}
                      onClick={() => props.onSelectExchange(x.id)}
                      className="flex w-full min-w-0 items-center gap-2 text-left font-mono"
                    >
                      <MethodBadge method={x.method} className="w-14" />
                      <span className="truncate">{x.url}</span>
                    </button>
                  </td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-muted">{x.environmentId}</td>
                  <td className="px-2 py-1 whitespace-nowrap">
                    <OutcomeCell
                      outcome={cellOutcome(x.outcome)}
                      kind={x.errorCode ? failureKind(x.errorCode) : undefined}
                      text={x.status !== null ? String(x.status) : (x.errorCode ?? '—')}
                      label={`${x.label ?? x.url}: ${x.outcome ? OUTCOME_LABEL[x.outcome] : t('sem resultado')}`}
                      active={x.id === exchange?.id}
                      onClick={() => props.onSelectExchange(x.id)}
                    />
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono whitespace-nowrap text-muted">{formatMs(x.durationMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {exchange || nodes.length || run.source !== 'request' ? (
        <>
          <Tabs label={t('Detalhe')} value={current} onChange={setTab} tabs={tabs} />
          {current === 'response' &&
            (exchange ? (
              <ResponseViewer
                result={toResult(exchange)}
                pending={false}
                meta={!exchange.response && exchange.status !== null ? <span className="text-faint">{t('headers e corpo não gravados (nível {toLowerCase})', { toLowerCase: LEVEL_LABEL[run.level].toLowerCase() })}</span> : undefined}
                emptyHint={t('Esta execução não disparou requisições.')}
              />
            ) : (
              <EmptyState title={t('Sem requisições')} description={t('Os nós deste fluxo não dispararam requisições HTTP.')} />
            ))}
          {current === 'request' &&
            (exchange ? <RequestView exchange={exchange} level={run.level} /> : <EmptyState title={t('Sem requisições')} />)}
          {current === 'assertions' && exchange?.assertions && (
            <div className="min-h-0 flex-1 overflow-auto p-3">
              <AssertionList
                rows={exchange.assertions.map((a) => ({
                  passed: a.passed,
                  label: `${a.target} ${a.operator}`,
                  message: a.message
                }))}
              />
            </div>
          )}
          {current === 'logs' && exchange?.logs && (
            <pre className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap">{exchange.logs}</pre>
          )}
          {current === 'nodes' && <NodesTable nodes={nodes} />}
          {current === 'compare' && <RunComparison run={run} />}
        </>
      ) : (
        <EmptyState title={t('Sem requisições')} description={t('Esta execução não disparou requisições.')} />
      )}
    </div>
  )
}

function RequestView({ exchange, level }: { exchange: HistoryExchange; level: HistoryRunSummary['level'] }) {
  const tpl = exchange.template
  const s = exchange.sent
  const options = [
    tpl?.inheritHeaders === false && t('sem headers nem auth do conector'),
    tpl?.anonymous && t('sem credencial (sem a auth do conector e sem os headers de credencial)'),
    tpl?.dropHeaders?.length && `headers herdados retirados: ${tpl.dropHeaders.join(', ')}`,
    tpl?.extra && t('{length} valores de $nodes', { length: Object.keys(tpl.extra).length })
  ].filter(Boolean)
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <section className="border-b border-border-subtle p-3" aria-label={t('Modelo da requisição')}>
        <h3 className="mb-2 text-xs font-semibold">{tr('Como foi montada {span}', { span: <span className="font-normal text-muted">{t('(com {text}, como o Quick Request reabre)', { text: '{{VAR}}' })}</span> })}</h3>
        <div className="mb-2 flex items-center gap-2 font-mono text-xs">
          <MethodBadge method={exchange.method} />
          <span className="break-all">{exchange.url}</span>
        </div>
        {options.length > 0 && <p className="mb-2 text-xs text-muted">{options.join(' · ')}</p>}
        {tpl?.headers ? <HeadersTable headers={tpl.headers} label={t('Headers do modelo')} /> : <LevelNote level={level} what={t('os headers')} />}
        {tpl && 'body' in tpl && tpl.body ? (
          <CodeEditor ariaLabel={t('Corpo do modelo')} value={pretty(tpl.body)} language={looksJson(tpl.body) ? 'json' : 'text'} className="mt-2 max-h-64" />
        ) : null}
      </section>
      <section className="p-3" aria-label={t('Requisição enviada')}>
        <h3 className="mb-2 text-xs font-semibold">{tr('Como foi para a rede {span}', { span: <span className="font-normal text-muted">{t('(herança, auth e variáveis resolvidas; segredos mascarados)')}</span> })}</h3>
        {s ? (
          <>
            <div className="mb-2 font-mono text-xs break-all">{s.url}</div>
            <HeadersTable headers={s.headers} label={t('Headers enviados')} />
            {s.body ? <CodeEditor ariaLabel={t('Corpo enviado')} value={pretty(s.body)} language={looksJson(s.body) ? 'json' : 'text'} className="mt-2 max-h-64" /> : null}
          </>
        ) : (
          <LevelNote level={level} what={t('a requisição resolvida')} />
        )}
      </section>
    </div>
  )
}

function LevelNote({ level, what }: { level: HistoryRunSummary['level']; what: string }) {
  return <p className="text-xs text-faint">{t('O nível {toLowerCase} não guarda {what}.', { toLowerCase: LEVEL_LABEL[level].toLowerCase(), what })}</p>
}

function HeadersTable({ headers, label }: { headers: { name: string; value: string }[]; label: string }) {
  if (!headers.length) return <p className="text-xs text-faint">{t('Sem headers.')}</p>
  return (
    <table className="w-full font-mono text-xs" aria-label={label}>
      <tbody>
        {headers.map((h, i) => (
          <tr key={i} className="border-b border-border-subtle last:border-b-0">
            <td className="w-1/3 py-1 pr-3 align-top text-muted">{h.name}</td>
            <td className="py-1 break-all">{h.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function NodesTable({ nodes }: { nodes: FlowNodeResult[] }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className={table.root} aria-label={t('Nós do fluxo')}>
        <thead className={table.head}>
          <tr>
            <th className={table.th}>{t('Nó')}</th>
            <th className={table.th}>{t('Estado')}</th>
            <th className={cx(table.th, 'text-right')}>{t('Duração')}</th>
            <th className={table.th}>{t('Detalhe')}</th>
          </tr>
        </thead>
        <tbody>
          {nodes.map((n, i) => (
            <tr key={`${n.nodeId}-${i}`} className={table.row}>
              <td className={table.td}>{n.name}</td>
              <td className={table.td}>
                <OutcomeCell
                  outcome={n.status === 'success' ? 'passed' : n.status === 'error' ? 'failed' : undefined}
                  text={n.status === 'success' ? 'ok' : n.status === 'error' ? (n.error?.code ?? t('erro')) : undefined}
                  label={`${n.name}: ${n.status}`}
                />
                {n.status === 'skipped' && <span className="text-muted">{t('pulado')}</span>}
              </td>
              <td className={cx(table.td, 'text-right font-mono text-muted')}>{formatMs(n.durationMs)}</td>
              <td className={cx(table.td, 'text-muted')}>
                {n.error?.message ?? n.reason ?? (n.output ? <span className="font-mono">{preview(n.output.data)}</span> : '')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Inspector sem execução escolhida: em vez de um segundo estado vazio ao lado do da lista
 * (auditoria R12), o resumo do que a lista mostra e do que o histórico grava e guarda.
 */
function HistoryOverview(props: { runs: HistoryRunSummary[]; more: boolean; onConfigure: () => void }) {
  const [settings, setSettings] = useState<HistorySettings | null>(null)
  const [stats, setStats] = useState<HistoryStats | null>(null)
  useEffect(() => {
    void window.vvpost.getHistorySettings().then(setSettings)
    void window.vvpost.getHistoryStats().then(setStats)
  }, [props.runs])
  const counts = outcomeCounts(props.runs)
  return (
    <>
      <InspectorSection title={t('Na lista')} count={props.runs.length}>
        {counts.length === 0 ? (
          <p className="pb-1 text-xs text-muted">{t('Nenhuma execução com estes filtros.')}</p>
        ) : (
          counts.map(([o, n]) => (
            <Field key={o} label={OUTCOME_LABEL[o]}>
              {n}
            </Field>
          ))
        )}
        {props.runs.length > 0 && (
          <p className="pt-1 text-xs text-muted">
            {props.more ? t('Mais antigas em Carregar mais. Escolha uma linha para ver a execução.') : t('Escolha uma linha para ver a execução, com reproduzir e reabrir.')}
          </p>
        )}
      </InspectorSection>
      {settings && (
        <InspectorSection title={t('O que é gravado')}>
          <Field label="Quick Request">{LEVEL_LABEL[settings.levels.request]}</Field>
          <Field label={SOURCE_LABEL.scenarios}>{LEVEL_LABEL[settings.levels.scenarios]}</Field>
          <Field label={SOURCE_LABEL.flow}>{LEVEL_LABEL[settings.levels.flow]}</Field>
          {stats && (
            <>
              <Field label={t('Guardadas')}>{t('{n} de até {max}', { n: stats.runs, max: settings.maxRuns })}</Field>
              <Field label={t('Espaço')}>{t('{size} de até {max} MB', { size: formatBytes(stats.bytes), max: settings.maxSizeMB })}</Field>
            </>
          )}
          <div className="pt-2">
            <Button size="sm" variant="secondary" icon={<Settings2 size={14} aria-hidden />} onClick={props.onConfigure}>
              {t('Configurar')}
            </Button>
          </div>
        </InspectorSection>
      )}
    </>
  )
}

function RunInspector(props: {
  run: HistoryRunDetail
  exchange: HistoryExchange | null
  onOpenRun: (id: number) => void
  confirmReplay: (x: HistoryExchange) => Promise<boolean>
  onReplayed: (runId: number | null) => void
  onDeleted: () => void
}) {
  const { run, exchange } = props
  const notify = useToast()
  const [replaying, setReplaying] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => setConfirmDelete(false), [run.id])

  const replay = async () => {
    if (!exchange || !(await props.confirmReplay(exchange))) return
    setReplaying(true)
    try {
      const r = await window.vvpost.replayHistory(exchange.id)
      if (!r.ok) notify(r.message, 'warning')
      else {
        notify(
          r.result.ok ? t('Reproduzida: HTTP {status} em {ms}', { status: r.result.response.status, ms: formatMs(r.result.response.timings.totalMs) }) : t('Reproduzida com erro: {code}', { code: r.result.error.code }),
          r.result.ok && r.result.response.status < 400 ? 'success' : 'warning'
        )
        props.onReplayed(r.runId)
      }
    } finally {
      setReplaying(false)
    }
  }

  const reopen = () => exchange && reopenExchange(exchange, notify)

  return (
    <>
      <InspectorSection title={t('Execução')}>
        <Field label={t('Origem')}>{SOURCE_LABEL[run.source]}</Field>
        {run.agent && (
          <Field label={t('Quem')}>
            {tr('O agente de IA, pelo MCP ({span}, {surface}).', {
              span: <span className="font-mono">{run.agent.tool}</span>,
              surface: run.agent.surface === 'app' ? t('servidor do app') : t('vvpost-mcp por stdio')
            })}
          </Field>
        )}
        {run.origin && (
          <Field label={t('De onde')}>
            <span className="flex flex-col gap-1">
              <span>
                {originSentence(run.origin)}
                {run.origin.ref.detail && <span className="text-muted"> · {run.origin.ref.detail}</span>}
              </span>
              <OriginLinks origin={{ pluginId: run.origin.pluginId, pageId: run.origin.pageId, label: run.origin.label, ...(run.origin.ref.chat && { chat: run.origin.ref.chat }), ...(run.origin.ref.route && { route: run.origin.ref.route }) }} />
            </span>
          </Field>
        )}
        {run.remote && (
          <Field label={t('Onde')}>
            {tr('Execution Runner de {span}, execução #{runId}. As requisições rodaram no runner: nenhuma reproduz daqui.', { span: <span className="font-mono">{run.remote.source}</span>, runId: run.remote.runId })}
          </Field>
        )}
        <Field label={t('Quando')}>{formatDateTime(run.createdAt)}</Field>
        <Field label={t('Resultado')}>{OUTCOME_LABEL[run.outcome]}</Field>
        <Field label={t('Nível')}>{LEVEL_LABEL[run.level]}</Field>
        {run.connectorId && (
          <Field label={t('Conector')}>
            <span className="font-mono">{run.connectorId}</span>
          </Field>
        )}
        {run.environmentId && (
          <Field label={t('Ambiente')}>
            <span className="font-mono">{run.environmentId}</span>
          </Field>
        )}
        {run.flowId && (
          <Field label={t('Fluxo')}>
            <span className="font-mono">{run.flowId}</span>
          </Field>
        )}
        <Field label={t('Duração')}>{formatMs(run.durationMs)}</Field>
        <Field label={t('Requisições')}>{run.exchangeCount}</Field>
        <Field label={t('Guardado')}>{formatBytes(run.bytes)}</Field>
        {run.replayOf !== null && (
          <Field label={t('Reproduz')}>
            <button type="button" className="text-cyan hover:underline" onClick={() => props.onOpenRun(run.replayOf!)}>
              {t('execução #{replayOf}', { replayOf: run.replayOf })}
            </button>
          </Field>
        )}
        {reportError(run.report) && <p className="pt-1 text-xs text-danger">{reportError(run.report)}</p>}
      </InspectorSection>

      {exchange && (
        <InspectorSection title={t('Requisição')}>
          {exchange.label && <Field label={t('Cenário ou nó')}>{exchange.label}</Field>}
          <Field label={t('Status')}>{exchange.status ?? exchange.errorCode ?? '—'}</Field>
          {exchange.errorMessage && <p className="py-1 text-xs text-danger">{exchange.errorMessage}</p>}
          {exchange.auth && (
            <Field label="Auth">
              {tr('{type} de {from} ({source}{retried})', { type: exchange.auth.type, from: <span className="font-mono">{exchange.auth.from}</span>, source: exchange.auth.source, retried: exchange.auth.retried ? t(', repetida após 401') : '' })}
            </Field>
          )}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button
              size="sm"
              variant="primary"
              icon={<RotateCcw size={14} aria-hidden />}
              disabled={!exchange.replayable || replaying}
              title={exchange.replayable ? t('Envia de novo, resolvendo {{VAR}} e a auth no ambiente atual') : exchange.replayBlocked}
              onClick={() => void replay()}
            >
              {replaying ? t('Reproduzindo…') : t('Reproduzir')}
            </Button>
            <Button size="sm" icon={<ExternalLink size={14} aria-hidden />} onClick={reopen}>
              {t('Reabrir no Quick Request')}
            </Button>
          </div>
          {!exchange.replayable && exchange.replayBlocked && (
            <p className="pt-2 text-xs text-muted">{t('Reproduzir indisponível: {replayBlocked}.', { replayBlocked: exchange.replayBlocked })}</p>
          )}
        </InspectorSection>
      )}

      <InspectorSection title={t('Apagar')}>
        <Button
          size="sm"
          variant="danger"
          icon={<Trash2 size={14} aria-hidden />}
          onClick={() => {
            if (!confirmDelete) return setConfirmDelete(true)
            void window.vvpost.deleteHistoryRun(run.id).then(props.onDeleted)
          }}
        >
          {confirmDelete ? t('Confirmar: apagar esta execução') : t('Apagar esta execução')}
        </Button>
      </InspectorSection>
    </>
  )
}

/** Reabre a requisição gravada numa aba nova do Quick Request (com o modelo, não o que foi para a rede). */
function reopenExchange(exchange: HistoryExchange, notify: ReturnType<typeof useToast>) {
  openInQuickRequest({
    method: exchange.method,
    url: exchange.url,
    headers: exchange.template?.headers ?? [],
    body: exchange.template?.body ?? '',
    connectorId: exchange.connectorId,
    environmentId: exchange.environmentId,
    endpointId: exchange.template?.endpointId ?? null,
    prepareFlowId: exchange.template?.prepareFlowId ?? null,
    ...(exchange.template?.scripts && { scripts: exchange.template.scripts })
  })
  const tpl = exchange.template
  if (tpl?.inheritHeaders === false || tpl?.anonymous || tpl?.dropHeaders?.length || tpl?.extra) {
    notify(t('Aberta no Quick Request. Ajustes de herança e valores de $nodes do cenário ou fluxo não vão junto; Reproduzir os mantém.'), 'info')
  }
}

/** cURL do que foi para a rede (URL completa, segredos mascarados), ou do modelo no nível baixo. */
function exchangeCurl(x: HistoryExchange): string {
  const sent = x.sent
  return toCode('curl', {
    method: x.method,
    url: sent?.url ?? x.url,
    headers: sent?.headers ?? x.template?.headers ?? [],
    body: (sent ? sent.body : x.template?.body) ?? undefined
  })
}

/** Resposta gravada no formato do ResponseViewer; sem headers e corpo no nível metadados. */
function toResult(x: HistoryExchange): HttpResult {
  const timing = x.timings
  const timings = timing && 'ttfbMs' in timing ? timing : { ttfbMs: 0, downloadMs: 0, totalMs: timing?.totalMs ?? x.durationMs }
  if (x.status === null) {
    return { ok: false, error: { code: (x.errorCode ?? 'NETWORK_ERROR') as HttpErrorCode, message: x.errorMessage ?? '' }, timings: { totalMs: timings.totalMs }, ...(x.auth && { auth: x.auth }) }
  }
  const r = x.response
  return {
    ok: true,
    response: {
      status: x.status,
      statusText: r?.statusText ?? '',
      headers: r?.headers ?? [],
      body: r?.body ?? '',
      ...(r?.bodyBase64 !== undefined && { bodyBase64: r.bodyBase64 }),
      sizeBytes: r?.sizeBytes ?? x.sizeBytes ?? 0,
      truncated: !!(r?.truncated || r?.bodyCut),
      timings
    },
    ...(x.auth && { auth: x.auth })
  }
}

/** Nós do fluxo no relatório (fluxo do app ou fluxos de um `vvpost run`). */
function flowNodes(report: unknown): FlowNodeResult[] {
  if (!report || typeof report !== 'object') return []
  const r = report as { nodes?: FlowNodeResult[]; flows?: { nodes?: FlowNodeResult[] }[] }
  if (Array.isArray(r.nodes)) return r.nodes
  if (Array.isArray(r.flows)) return r.flows.flatMap((f) => f.nodes ?? [])
  return []
}

function reportError(report: unknown): string | undefined {
  const error = report && typeof report === 'object' ? (report as { error?: unknown }).error : undefined
  return typeof error === 'string' ? error : undefined
}

function formatWhen(at: number): string {
  const d = new Date(at)
  const today = new Date()
  return d.toDateString() === today.toDateString() ? formatTime(d) : formatDateTime(d)
}

const looksJson = (text: string) => /^\s*[{[]/.test(text)
const pretty = (text: string) => (looksJson(text) ? formatJson(text) : text)

function preview(value: unknown): string {
  const text = JSON.stringify(value) ?? ''
  return text.length > 120 ? `${text.slice(0, 120)}…` : text
}
