import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Bot, Copy, FileSearch, FileSpreadsheet, FlaskConical, FolderOpen, Network, Pencil, Play, Plus, RotateCw, Terminal, Workflow, X, Zap } from 'lucide-react'
import type {
  AgentRunEvent,
  CatalogConnector,
  CatalogScenario,
  DataFile,
  FlowRunReport,
  RunReportSource,
  ScenarioResult,
  ScenarioRunInput,
  ScenarioRunReport
} from '@shared/ipc'
import {
  AssertionList,
  Badge,
  Collapsible,
  FAILURE_LABEL,
  FAILURE_SHORT,
  FailedAssertion,
  failureKind,
  Button,
  CodeEditor,
  controlClass,
  ContextSelector,
  cx,
  EmptyState,
  ErrorNotice,
  ExecutionToolbar,
  Field,
  formatJson,
  formatShortcut,
  formatMs,
  IconButton,
  InspectorHint,
  InspectorPanel,
  InspectorSection,
  MethodBadge,
  OutcomeCell,
  OutcomeTotals,
  statusTone,
  separator,
  Shortcut,
  table,
  useContextMenu,
  useMenuCommands,
  usePromptDialog,
  useToast,
  DockablePane,
  type ContextMenuEntries
} from '../../design-system'
import { openInQuickRequest, type OpenRequest } from '../../lib/open-request'
import { docsMenuItems } from '../docs/open'
import { scenarioMenu } from '../connectors/menus'
import { copyText } from '../../lib/clipboard'
import { navigate, useNavigation } from '../../lib/navigate'
import { timedRun } from '../../lib/perf'
import { toCode } from '../../lib/request-code'
import { useWorkspace } from '../../panels/useWorkspace'
import { ScenarioEditor } from '../connectors/editor/ScenarioEditor'
import { ExportReportButton } from './ExportReport'
import { describeRemoteRun, RemoteRunButton, RemoteRunStrip, useRemoteRun, useRemoteRunTarget } from './RemoteRun'
import { confirmProtected } from '../../lib/protected'
import { accessCheckScenario, ACCESS_CHECK_ID } from '@vvpost/core/scenarios/access'
import { describeAssertion, Overrides, ScenarioDetail } from './ScenarioDetail'
import { FlowBadge, FlowChecks, FlowDetail, flowCellText, flowCellTitle } from './FlowDetail'
import { HintList } from './Hints'
import { ProfileControl, useProfileChoice, useProfiles } from './Profiles'
import { CellMarks, flowHistoryKey, scenarioHistoryKey, timelineMarks, TimelineSection, useTimelines } from './Timeline'
import { profileEnvironments, profileFromScreen, profileModified, profileScope, type ScreenState } from './profile-rules'
import { profileIdFromName } from '@vvpost/core/scenarios/profiles'
import { planFlowRows, flowRowId, runFlowPlan } from '@vvpost/core/flows/dependencies'
import { flowCellKey, flowKey, flowOutcome, flowRows, flowsForConnector, reportRowId, rowId, rowName, type TestFlow } from './flows'
import { subscribeAgentCalls, subscribeAgentRuns } from '../../lib/mcp-activity'
import { locale, t, tr } from '../../i18n'

type CatalogEndpoint = CatalogConnector['endpoints'][number]

/** O endpoint com o gate de acesso (requiresAuth) entre os cenários: o VVPost acrescenta ao rodar, e a linha não se edita. */
function withAccessCheck(e: CatalogEndpoint): CatalogEndpoint {
  const access = accessCheckScenario(e)
  return access ? { ...e, scenarios: [...e.scenarios, access as CatalogScenario] } : e
}

const cellKey = (endpointId: string, scenarioId: string, environmentId: string) =>
  `${endpointId}/${scenarioId}@${environmentId}`
const scenarioKey = (endpointId: string, scenarioId: string) => `${endpointId}/${scenarioId}`

/**
 * Tests: a matriz de cenários. Os cenários table-driven de cada endpoint, como
 * escritos no arquivo do conector, rodam em lote em um ou mais ambientes pelo mesmo ciclo de
 * execução do Quick Request (ExecutionToolbar). Cada célula é um cenário num ambiente; o
 * inspector mostra asserção por asserção, a requisição e o corpo da resposta.
 */
export default function TestsModule() {
  const ws = useWorkspace()
  const { workspace } = ws
  const connector = ws.selection.connector
  const [endpointId, setEndpointId] = useState('')
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null)
  const [results, setResults] = useState<ReadonlyMap<string, ScenarioResult>>(new Map())
  const [running, setRunning] = useState<{ runId: string; keys: ReadonlySet<string> } | null>(null)
  const [report, setReport] = useState<ScenarioRunReport | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  /** Cenário em foco no inspector (clique na linha): mostra o cenário mesmo antes de rodar. */
  const [focused, setFocused] = useState<string | null>(null)
  /** Cenários desmarcados: ficam fora do "Rodar". Guardar os de fora faz um cenário novo já entrar marcado. */
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set())
  const [onlyFailures, setOnlyFailures] = useState(false)
  /** Arquivo de dados: com ele, cada cenário roda uma vez por linha, e a célula junta as iterações. */
  const [data, setData] = useState<DataFile | null>(null)
  const [iterations, setIterations] = useState<ReadonlyMap<string, ScenarioResult[]>>(new Map())
  const [iterationPick, setIterationPick] = useState<number | null>(null)
  /** Editor aberto: num cenário, num cenário novo do endpoint, ou no primeiro cenário. */
  const [editing, setEditing] = useState<{ endpointId?: string; scenarioId?: string } | null>(null)
  /** Fluxos comuns do workspace: os que usam o conector entram na lista, marcados como fluxo. */
  const [allFlows, setAllFlows] = useState<TestFlow[]>([])
  /** Fluxo escolhido na lista (no lugar de um endpoint). */
  const [flowPick, setFlowPick] = useState('')
  const [flowRuns, setFlowRuns] = useState<ReadonlyMap<string, FlowRunReport>>(new Map())
  const [flowRunning, setFlowRunning] = useState<{ keys: ReadonlySet<string> } | null>(null)
  /** Execuções de fluxo em andamento, para cancelar todas de uma vez. */
  const flowRunIds = useRef(new Set<string>())
  const stopFlows = useRef(false)
  /** Quantos fluxos (cada um em cada ambiente) rodam ao mesmo tempo. */
  const [flowConcurrency, setFlowConcurrency] = useFlowConcurrency()
  /** Fluxo em foco no inspector e, dentro dele, o ambiente cujo resultado está aberto. */
  const [flowFocused, setFlowFocused] = useState<{ flowId: string; environmentId?: string } | null>(null)

  // Colunas da matriz: os ambientes marcados, na ordem do workspace. Sem escolha, o ambiente do Quick Request.
  const envOptions = useMemo(() => [{ id: '', name: t('Sem ambiente') }, ...(workspace?.environments ?? [])], [workspace])
  const chosen = picked ?? new Set([ws.selection.environmentId])
  const columns = envOptions.filter((e) => chosen.has(e.id))

  /** Filtro por tag (grupo): só os cenários e fluxos com ela; '' mostra todos. */
  const [tagPick, setTagPick] = useState('')
  const withTag = (tags: readonly (string[] | undefined)[]) => !tagPick || tags.some((list) => list?.some((x) => x.toLowerCase() === tagPick.toLowerCase()))
  /** Perfis de execução (.vvpost/profiles.json): o escolhido filtra a matriz como o vvpost run --profile. */
  const [profiles, setProfiles, profilesError] = useProfiles(workspace)
  const [profileId, setProfileId] = useProfileChoice()
  const activeProfile = profiles.find((p) => p.profile.id === profileId)?.profile
  const scope = useMemo(() => profileScope(activeProfile), [activeProfile])
  const endpoints = useMemo(
    () =>
      (connector?.endpoints ?? [])
        .map(withAccessCheck)
        .map((e) =>
          tagPick || scope
            ? {
                ...e,
                scenarios: e.scenarios.filter(
                  (s) => (!tagPick || s.tags?.some((x) => x.toLowerCase() === tagPick.toLowerCase())) && (!scope || scope.scenario(connector!.id, e.id, s))
                )
              }
            : e
        )
        .filter((e) => e.scenarios.length > 0),
    [connector, tagPick, scope]
  )
  const shown = flowPick ? [] : endpointId ? endpoints.filter((e) => e.id === endpointId) : endpoints
  useEffect(() => {
    if (!workspace) return setAllFlows([])
    let live = true
    void window.vvpost.listFlows().then((r) => live && setAllFlows(r.ok && r.value ? r.value.flows : []))
    return () => {
      live = false
    }
  }, [workspace])
  const flows = useMemo(
    () => (connector ? flowsForConnector(allFlows, workspace?.flowFiles, connector.id) : []),
    [allFlows, workspace, connector]
  )
  // Linhas da matriz: um fluxo com casos vira uma linha por caso.
  const allFlowRows = useMemo(() => flowRows(flows), [flows])
  const shownFlows = flowRows(flowPick ? flows.filter((f) => f.flow.id === flowPick) : endpointId ? [] : flows).filter(
    (f) => withTag([f.flow.tags, f.case?.tags]) && (!scope || scope.flow(f))
  )
  // As tags em uso no conector e nos fluxos dele, para o filtro.
  const tagOptions = useMemo(() => {
    const seen = new Map<string, string>()
    const add = (list?: string[]) => list?.forEach((x) => seen.has(x.toLowerCase()) || seen.set(x.toLowerCase(), x))
    for (const e of connector?.endpoints ?? []) for (const s of e.scenarios) add(s.tags)
    for (const f of flows) {
      add(f.flow.tags)
      for (const c of f.flow.cases ?? []) add(c.tags)
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b))
  }, [connector, flows])
  const shownFlowKeys = shownFlows.map((f) => flowKey(rowId(f)))
  const checkedFlows = shownFlows.filter((f) => !unchecked.has(flowKey(rowId(f))))
  const isFlowFailing = (f: TestFlow) =>
    columns.some((c) => {
      const r = flowRuns.get(flowCellKey(rowId(f), c.id))
      const o = r && flowOutcome(r)
      return o && o !== 'passed'
    })
  const total = shown.reduce((n, e) => n + e.scenarios.length, 0)
  // Os cenários marcados entre os que estão na tela: é o que o botão Rodar executa.
  const shownKeys = shown.flatMap((e) => e.scenarios.map((s) => scenarioKey(e.id, s.id)))
  const checkedKeys = shownKeys.filter((k) => !unchecked.has(k))
  const allChecked = checkedKeys.length === shownKeys.length
  // O checkbox do cabeçalho marca cenários e fluxos da tela.
  const allKeys = [...shownKeys, ...shownFlowKeys]
  const allKeysChecked = checkedKeys.length + checkedFlows.length
  const toggleScenarios = (keys: string[], check: boolean) =>
    setUnchecked((prev) => {
      const next = new Set(prev)
      for (const k of keys) {
        if (check) next.delete(k)
        else next.add(k)
      }
      return next
    })
  // Todos marcados roda como antes (pelo endpoint ou o conector inteiro); senão, só os marcados.
  // Os fluxos marcados rodam depois dos cenários, um por ambiente.
  const runChecked = async () => {
    const list = checkedFlows
    if (checkedKeys.length === 0 && list.length === 0) return
    if (!(await confirmProtected(dialog.confirm, columns, t('Rodar os testes')))) return
    if (checkedKeys.length > 0)
      await run(allChecked ? (endpointId ? { endpointIds: [endpointId] } : {}) : { scenarioKeys: checkedKeys }, columns, true, true)
    if (list.length > 0 && !stopFlows.current) await runFlows(list, columns, true, true)
  }

  // Resultados de um relatório (local ou do runner) entram na matriz pelas mesmas chaves.
  // Com iterações, a célula mostra a primeira que não passou (ou a última) e guarda todas para o inspector.
  const applyReport = (outcome: ScenarioRunReport) => {
    setReport(outcome)
    const byCell = new Map<string, ScenarioResult[]>()
    for (const r of outcome.results) {
      const key = cellKey(r.endpointId, r.scenarioId, r.environmentId)
      byCell.set(key, [...(byCell.get(key) ?? []), r])
    }
    setResults((prev) => {
      const next = new Map(prev)
      for (const [key, list] of byCell) next.set(key, list.find((r) => r.outcome !== 'passed') ?? list.at(-1)!)
      return next
    })
    setIterations((prev) => {
      const next = new Map(prev)
      for (const [key, list] of byCell) {
        if (list.some((r) => r.iteration !== undefined)) next.set(key, list)
        else next.delete(key)
      }
      return next
    })
    setIterationPick(null)
  }

  // Exportar relatório: o que a matriz mostra (todas as células com resultado, com as iterações) e os fluxos.
  const reportSource = (): RunReportSource | null => {
    const scenarios: ScenarioResult[] = []
    for (const [key, r] of results) scenarios.push(...(iterations.get(key) ?? [r]))
    const flows = [...flowRuns].map(([key, r]) => ({ file: r.flowId, environmentId: key.slice(key.lastIndexOf('@') + 1), report: r }))
    if (!scenarios.length && !flows.length) return null
    const totals = { passed: 0, failed: 0, error: 0 }
    for (const r of scenarios) totals[r.outcome]++
    const startedAt = Math.min(report?.startedAt ?? Date.now(), ...flows.map((f) => f.report.startedAt))
    return {
      run: {
        title: connector ? t('Testes de {name}', { name: connector.name }) : t('Testes'),
        ...(activeProfile && { profile: { id: activeProfile.id, name: activeProfile.name } }),
        startedAt,
        durationMs: (report?.durationMs ?? 0) + flows.reduce((n, f) => n + f.report.durationMs, 0),
        environments: columns.map((c) => c.id),
        scenarios: scenarios.length && connector ? [{ runId: report?.runId ?? 'app', connectorId: connector.id, startedAt, durationMs: report?.durationMs ?? 0, results: scenarios, totals, canceled: !!report?.canceled }] : [],
        flows,
        canceled: !!report?.canceled
      }
    }
  }

  const pickData = async () => {
    const picked = await window.vvpost.pickDataFile()
    if (!picked) return
    if (!picked.ok) return toast(t('Arquivo de dados: {message}', { message: picked.message }), 'danger')
    setData(picked.value)
    toast(t('{n} linha de {name}: cada cenário roda uma vez por linha', { n: picked.value.rows.length, name: picked.value.name, plural: '{n} linhas de {name}: cada cenário roda uma vez por linha' }), 'success')
  }

  // Escolher um perfil aplica ambientes, concorrência e massa; o filtro dele vale enquanto estiver escolhido.
  const allEnvironmentIds = (workspace?.environments ?? []).map((e) => e.id)
  const screen: ScreenState = { environments: [...chosen], allEnvironments: allEnvironmentIds, tag: tagPick, concurrency: flowConcurrency, data }
  const profileChanged = !!activeProfile && profileModified(activeProfile, screen)
  /** Muda ao fim de cada execução: a linha do tempo e as marcas da matriz releem o Histórico. */
  const [historyVersion, setHistoryVersion] = useState(0)
  /** O perfil que vai para o Histórico: só o escolhido e não alterado (a mesma seleção do vvpost run --profile). */
  const historyProfile = activeProfile && !profileChanged ? activeProfile.id : undefined
  const applyProfile = (id: string) => {
    setProfileId(id)
    const view = profiles.find((p) => p.profile.id === id)
    if (!view) return
    const p = view.profile
    setPicked(new Set(profileEnvironments(p, allEnvironmentIds)))
    setTagPick('')
    if (p.concurrency !== undefined) setFlowConcurrency(p.concurrency)
    if (!p.data) return setData(null)
    void window.vvpost.readProfileData(p.data).then((r) => {
      if (r.ok) setData(r.value)
      else toast(t('Massa do perfil: {message}', { message: r.message }), 'danger')
    })
  }
  // O último perfil escolhido (preferência desta máquina) volta aplicado quando os perfis chegam.
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current || !profiles.length) return
    restored.current = true
    if (activeProfile) applyProfile(activeProfile.id)
  })
  const storeProfile = async (profile: Parameters<typeof window.vvpost.saveProfile>[0]) => {
    if (data && !data.path) toast(t('{name} fica fora do projeto: o perfil fica sem a massa', { name: data.name }), 'warning')
    const r = await window.vvpost.saveProfile(profile)
    if (!r.ok) return toast(t('Perfil não salvo: {message}', { message: r.message }), 'danger')
    setProfiles(r.value)
    setProfileId(profile.id)
    setTagPick('')
    toast(t('Perfil {name} salvo em .vvpost/profiles.json', { name: profile.name }), 'success')
  }
  const saveProfile = () => activeProfile && void storeProfile(profileFromScreen(activeProfile, activeProfile.id, activeProfile.name, screen))
  const saveProfileAs = async () => {
    const name = await dialog.prompt({
      title: t('Salvar como perfil'),
      message: t('Ambientes, filtro, concorrência e massa desta tela, em .vvpost/profiles.json (vai para o Git; nenhum segredo entra). O vvpost run --profile e o MCP usam o mesmo perfil.'),
      label: t('Nome do perfil'),
      initial: activeProfile ? t('{name} (cópia)', { name: activeProfile.name }) : '',
      validate: (v) => (profiles.some((p) => p.profile.name.toLowerCase() === v.toLowerCase()) ? t('Já existe um perfil com esse nome.') : undefined)
    })
    if (!name) return
    const id = profileIdFromName(name, profiles.map((p) => p.profile.id))
    await storeProfile(profileFromScreen(activeProfile, id, name, screen))
  }

  const remoteTarget = useRemoteRunTarget()
  const remote = useRemoteRun((reports, flowReports) => {
    const mine = reports.filter((r) => r.connectorId === connector?.id)
    if (mine.length) applyReport(mine.length === 1 ? mine[0]! : mergeReports(mine))
    if (flowReports.length)
      setFlowRuns((prev) => {
        const next = new Map(prev)
        for (const f of flowReports) next.set(flowCellKey(reportRowId(f.report), f.environmentId ?? ''), f.report)
        return next
      })
  })
  // O runner leva o que está na tela: os cenários (do conector ou do endpoint) e os fluxos.
  const remoteScenarios = shown.length > 0
  const runRemote = async () => {
    if (!connector) return
    const flowIds = [...new Set(shownFlows.map((f) => f.flow.id))]
    const selection = {
      // Sem ambiente vira run sem --env; os ids de ambiente viram --env.
      environments: columns.map((c) => c.id).filter(Boolean),
      // No CLI, --flow sem --connector roda só os fluxos, e --connector sem --flow só os cenários.
      connectors: remoteScenarios ? [connector.id] : [],
      scenarios: remoteScenarios && endpointId ? [endpointId] : [],
      flows: flowIds
    }
    // Antes de sair da máquina: destino, ambiente, projeto e segredos, para confirmar.
    const preview = await window.vvpost.previewRemoteRun(selection)
    if (!preview.ok) return toast(preview.message, 'danger')
    const endpointName = connector.endpoints.find((e) => e.id === endpointId)?.name
    const scope = [
      remoteScenarios && (endpointName ? t('cenários de {endpointName}', { endpointName }) : t('todos os cenários do conector')),
      flowIds.length > 0 && (flowIds.length === 1 ? t('o fluxo {name}', { name: shownFlows[0]!.flow.name }) : t('{n} fluxos ({names})', { n: flowIds.length, names: [...new Set(shownFlows.map((f) => f.flow.name))].join(', ') }))
    ]
      .filter(Boolean)
      .join(t(' e '))
    const ok = await dialog.confirm({
      title: t('Enviar ao runner de {source}?', { source: preview.value.source }),
      message: describeRemoteRun(preview.value, scope),
      confirmLabel: t('Enviar ao runner')
    })
    if (ok) void remote.start(selection)
  }

  const toggleEnv = (id: string) => {
    const next = new Set(chosen)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setPicked(next)
  }

  // whole: a tela inteira (Rodar os testes), que é o que o perfil escolhe; um cenário avulso não entra no Histórico como o perfil.
  const run = async (scope: Pick<ScenarioRunInput, 'endpointIds' | 'scenarioKeys'>, envs = columns, confirmed = false, whole = false) => {
    if (!connector || running || flowRunning || envs.length === 0) return
    stopFlows.current = false
    if (!confirmed && !(await confirmProtected(dialog.confirm, envs, t('Rodar os cenários')))) return
    const runId = crypto.randomUUID()
    const keys = new Set<string>()
    for (const e of endpoints) {
      if (scope.endpointIds && !scope.endpointIds.includes(e.id)) continue
      for (const s of e.scenarios) {
        if (scope.scenarioKeys && !scope.scenarioKeys.includes(`${e.id}/${s.id}`)) continue
        for (const c of envs) keys.add(cellKey(e.id, s.id, c.id))
      }
    }
    setRunning({ runId, keys })
    try {
      const outcome = await timedRun('scenarios', () =>
        window.vvpost.runScenarios({
          runId,
          connectorId: connector.id,
          ...scope,
          environmentIds: envs.map((c) => c.id),
          ...(data && { data: { name: data.name, rows: data.rows } }),
          ...(whole && historyProfile && { profileId: historyProfile })
        })
      )
      applyReport(outcome)
    } finally {
      setRunning(null)
      setHistoryVersion((v) => v + 1)
    }
  }

  /**
   * Roda cada fluxo em cada ambiente pelo mesmo motor e pelo mesmo agendador do vvpost run e do MCP,
   * até N ao mesmo tempo (o controle de paralelismo): cada fluxo depois dos do dependsOn dele, que
   * entram mesmo fora da seleção, e pulado se um deles não passar. Fluxo com nó webhook roda sozinho
   * no fim: o receptor é um só.
   */
  const runFlows = async (list: TestFlow[], envs = columns, confirmed = false, whole = false) => {
    if (running || flowRunning || envs.length === 0 || list.length === 0) return
    if (!confirmed && !(await confirmProtected(dialog.confirm, envs, t('Rodar os fluxos')))) return
    stopFlows.current = false
    const compiled = new Set(workspace?.flowFiles ?? [])
    const plan = planFlowRows(
      list.map((f) => ({ flow: f.flow, ...(f.case && { case: f.case }) })),
      allFlows.filter((f) => !compiled.has(f.file)).map((f) => f.flow)
    )
    const cell = (flowId: string, caseId: string | undefined, environmentId: string) => flowCellKey(flowRowId(flowId, caseId), environmentId)
    const failed = new Map<string, FlowRunReport>()
    for (const { row, error } of plan.errors) {
      for (const c of envs) {
        failed.set(cell(row.flow.id, row.case?.id, c.id), {
          runId: '', flowId: row.flow.id, startedAt: Date.now(), durationMs: 0, results: [], outcome: 'failed', error,
          ...(row.case && { case: { id: row.case.id, name: row.case.name, failures: [] } })
        })
      }
    }
    if (failed.size) setFlowRuns((prev) => new Map([...prev, ...failed]))
    const pending = new Set(plan.rows.flatMap((row) => envs.map((c) => cell(row.flow.id, row.case?.id, c.id))))
    setFlowRunning({ keys: new Set(pending) })
    try {
      await runFlowPlan({
        plan,
        environmentIds: envs.map((c) => c.id),
        concurrency: flowConcurrency,
        stopped: () => stopFlows.current,
        onReport: (job, report) => setFlowRuns((prev) => new Map(prev).set(cell(job.row.flow.id, job.row.case?.id, job.environmentId), report)),
        run: async ({ row, environmentId }) => {
          const key = cell(row.flow.id, row.case?.id, environmentId)
          if (stopFlows.current) return undefined
          const runId = crypto.randomUUID()
          flowRunIds.current.add(runId)
          try {
            return await timedRun('flows', () =>
              window.vvpost.runFlow({ runId, flow: row.flow, environmentId, ...(row.case && { caseId: row.case.id }), ...(whole && historyProfile && { profileId: historyProfile }) })
            )
          } finally {
            flowRunIds.current.delete(runId)
            pending.delete(key)
            setFlowRunning({ keys: new Set(pending) })
          }
        }
      })
    } finally {
      setFlowRunning(null)
      setHistoryVersion((v) => v + 1)
    }
  }
  const cancelRun = () => {
    if (running) void window.vvpost.cancelScenarios(running.runId)
    stopFlows.current = true
    for (const id of flowRunIds.current) void window.vvpost.cancelFlow(id)
  }

  // O resumo conta a matriz que está na tela, não só o último disparo (que pode ter sido um cenário).
  const matrixTotals = { passed: 0, failed: 0, error: 0 }
  for (const f of allFlowRows) {
    for (const c of columns) {
      const r = flowRuns.get(flowCellKey(rowId(f), c.id))
      const o = r && flowOutcome(r)
      if (o) matrixTotals[o]++
    }
  }
  for (const e of endpoints) {
    for (const s of e.scenarios) {
      for (const c of columns) {
        const r = results.get(cellKey(e.id, s.id, c.id))
        if (r) matrixTotals[r.outcome]++
      }
    }
  }

  const focusedFlow = flowFocused ? allFlowRows.find((f) => rowId(f) === flowFocused.flowId) : undefined
  const pickedFlowRun = (() => {
    const envId = flowFocused?.environmentId
    if (!focusedFlow || envId === undefined) return undefined
    const report = flowRuns.get(flowCellKey(rowId(focusedFlow), envId))
    return report && { environmentId: envId, report }
  })()
  const selectedIterations = selected ? iterations.get(selected) : undefined
  const selectedResult = selected
    ? (selectedIterations?.find((r) => r.iteration === iterationPick) ?? results.get(selected))
    : undefined
  const focusedScenario = (() => {
    if (!focused) return undefined
    for (const e of endpoints)
      for (const s of e.scenarios) if (scenarioKey(e.id, s.id) === focused) return { endpoint: e, scenario: s }
    return undefined
  })()
  // Histórico comparado: as linhas do tempo das células da tela, relidas ao fim de cada execução.
  const timelineKeys = useMemo(
    () => [
      ...(connector ? shown.flatMap((e) => e.scenarios.flatMap((s) => columns.map((c) => scenarioHistoryKey(connector.id, e.id, s.id, c.id)))) : []),
      ...shownFlows.flatMap((f) => columns.map((c) => flowHistoryKey(f.flow.id, f.case?.id, c.id)))
    ],
    [connector, shown, shownFlows, columns]
  )
  const timelines = useTimelines(timelineKeys, historyVersion, 10)
  const isFailing = (e: CatalogEndpoint, s: CatalogScenario) =>
    columns.some((c) => {
      const r = results.get(cellKey(e.id, s.id, c.id))
      return r && r.outcome !== 'passed'
    })

  // Menus de contexto: endpoint, cenário (os mesmos itens do Catálogo) e célula de resultado.
  const ctx = useContextMenu()
  const toast = useToast()
  const dialog = usePromptDialog()

  // O agente de IA rodando pelo MCP (execute_dry_run, execute_flow): as células ficam "rodando" como no play
  // enquanto a execução anda, e o resultado entra pelas mesmas chaves das execuções daqui (cada fluxo ou caso
  // quando termina), com o aviso de que veio dele.
  const [agentRun, setAgentRun] = useState<{ at: number; tool: string; what: string } | null>(null)
  /** Células que o agente está rodando agora, por execução (runId), com a chamada que a disparou. */
  const [agentPending, setAgentPending] = useState<ReadonlyMap<string, { call: string; keys: ReadonlySet<string> }>>(new Map())
  const agentKeys = useMemo(() => new Set([...agentPending.values()].flatMap((p) => [...p.keys])), [agentPending])
  const agentCall = useRef('')
  const pendingFor = (runId: string, keys?: Iterable<string>) =>
    setAgentPending((prev) => {
      const next = new Map(prev)
      if (keys) next.set(runId, { call: agentCall.current, keys: new Set(keys) })
      else next.delete(runId)
      return next
    })
  // A chamada respondeu (ou o processo do agente caiu e ela terminou com erro): nada dela fica "rodando".
  useEffect(
    () =>
      subscribeAgentCalls((calls) => {
        const done = new Set(calls.filter((c) => c.done).map((c) => c.call))
        setAgentPending((prev) => {
          const next = new Map([...prev].filter(([, p]) => !done.has(p.call)))
          return next.size === prev.size ? prev : next
        })
      }),
    []
  )
  const agentApply = useRef<(run: AgentRunEvent, tool: string) => void>(() => undefined)
  agentApply.current = (run, tool) => {
    // O lote avulso do agente (requests, massa) vai para o Histórico, não para a matriz dos cenários salvos.
    if (run.type === 'scenarios' && run.batch) pendingFor(run.report.runId)
    else if (run.type === 'scenariosStart' && run.batch) return
    else if (run.type === 'scenariosStart' && run.connectorId === connector?.id) {
      pendingFor(
        run.runId,
        run.scenarioKeys.flatMap((k) => {
          const at = k.indexOf('/')
          return run.environmentIds.map((env) => cellKey(k.slice(0, at), k.slice(at + 1), env))
        })
      )
      setAgentRun({ at: Date.now(), tool, what: t('cenários de {connector}', { connector: connector.name }) })
    } else if (run.type === 'scenarios') {
      pendingFor(run.report.runId)
      if (run.report.connectorId !== connector?.id) return
      applyReport(run.report)
      setAgentRun({ at: Date.now(), tool, what: t('cenários de {connector}', { connector: connector.name }) })
    } else if (run.type === 'flowStart' && allFlows.some((f) => f.flow.id === run.flowId)) {
      pendingFor(run.runId, [flowCellKey(flowRowId(run.flowId, run.caseId), run.environmentId)])
      setAgentRun({ at: Date.now(), tool, what: t('fluxo {flowId}', { flowId: run.flowId }) })
    } else if (run.type === 'flowEnd') {
      pendingFor(run.report.runId)
      if (!allFlows.some((f) => f.flow.id === run.flowId)) return
      setFlowRuns((prev) => new Map(prev).set(flowCellKey(reportRowId(run.report), run.environmentId), run.report))
      setAgentRun({ at: Date.now(), tool, what: t('fluxo {flowId}', { flowId: run.flowId }) })
    }
  }
  useEffect(
    () =>
      subscribeAgentRuns(({ run, tool, call }) => {
        agentCall.current = call
        agentApply.current(run, tool)
      }),
    []
  )
  const copy = (text: string, what: string) =>
    void copyText(text, what).then((m) => toast(m, 'success'), () => toast(t('Não deu para copiar.'), 'danger'))
  const apply = async (ops: Parameters<typeof window.vvpost.editProject>[0], done: string) => {
    const r = await window.vvpost.editProject(ops)
    if (!r.ok) {
      toast(r.message, 'danger')
      return false
    }
    ws.reload()
    toast(done, 'success')
    return true
  }
  const openEndpoint = (e: CatalogEndpoint) =>
    connector &&
    openInQuickRequest({
      method: e.method,
      url: e.path,
      headers: e.headers,
      body: e.body ?? '',
      connectorId: connector.id,
      environmentId: ws.selection.environmentId || null,
      endpointId: e.id
    })
  const endpointCurl = (e: CatalogEndpoint) =>
    toCode('curl', { method: e.method, url: `${connector?.baseUrl ?? ''}${e.path}`, headers: e.headers, ...(e.body && { body: e.body }) })
  const canRun = !running && !flowRunning && columns.length > 0 && !editing

  const endpointEntries = (e: CatalogEndpoint): ContextMenuEntries =>
    connector
      ? [
          { id: 'run', label: t('Executar os cenários'), icon: <Play size={14} aria-hidden />, shortcut: Shortcut.run, disabled: !canRun, run: () => void run({ endpointIds: [e.id] }) },
          { id: 'new', label: t('Novo cenário'), icon: <Plus size={14} aria-hidden />, run: () => setEditing({ endpointId: e.id }) },
          { id: 'quick', label: t('Abrir no Quick Request'), icon: <Zap size={14} aria-hidden />, shortcut: Shortcut.openInNewTab, run: () => openEndpoint(e) },
          { id: 'copy-curl', label: t('Copiar como cURL'), icon: <Terminal size={14} aria-hidden />, shortcut: Shortcut.copyAsCurl, run: () => copy(endpointCurl(e), t('cURL copiado (sem a auth do conector)')) },
          { id: 'catalog', label: t('Abrir no Catálogo'), run: () => navigate({ module: 'catalog', connectorId: connector.id, endpointId: e.id }) },
          separator,
          ...docsMenuItems({ kind: 'endpoint', connectorId: connector.id, endpointId: e.id })
        ]
      : []

  const scenarioEntries = (e: CatalogEndpoint, s: CatalogScenario): ContextMenuEntries =>
    connector
      ? scenarioMenu({
          connectorId: connector.id,
          endpointId: e.id,
          scenario: s,
          apply,
          dialog,
          openInQuick: () => openEndpoint(e),
          copyCurl: () => copy(endpointCurl(e), t('cURL do endpoint copiado')),
          onEdit: () => setEditing({ endpointId: e.id, scenarioId: s.id }),
          onRun: () => void run({ scenarioKeys: [`${e.id}/${s.id}`] })
        })
      : []

  const cellEntries = (e: CatalogEndpoint, s: CatalogScenario, env: { id: string; name: string }): ContextMenuEntries => {
    const r = results.get(cellKey(e.id, s.id, env.id))
    const failed = r?.assertions.filter((a) => !a.passed) ?? []
    return [
      {
        id: 'rerun',
        label: r ? t('Executar de novo só esta célula') : t('Executar só esta célula'),
        icon: <RotateCw size={14} aria-hidden />,
        shortcut: Shortcut.run,
        disabled: !!running || !!editing,
        run: () => void run({ scenarioKeys: [`${e.id}/${s.id}`] }, [env])
      },
      r && {
        id: 'detail',
        label: t('Ver o detalhe'),
        run: () => {
          setFlowFocused(null)
          setFocused(scenarioKey(e.id, s.id))
          setSelected(cellKey(e.id, s.id, env.id))
        }
      },
      separator,
      r?.bodyPreview && { id: 'copy-body', label: t('Copiar o corpo da resposta'), icon: <Copy size={14} aria-hidden />, shortcut: Shortcut.copy, run: () => copy(r.bodyPreview!, t('Corpo copiado')) },
      failed.length > 0 && {
        id: 'copy-failed',
        label: t('Copiar as asserções que falharam'),
        run: () => copy(failed.map((a) => `✗ ${describeAssertion(a)}: ${a.message}`).join('\n'), t('Asserções copiadas'))
      },
      r && {
        id: 'quick',
        label: t('Abrir a requisição no Quick Request'),
        icon: <Zap size={14} aria-hidden />,
        shortcut: Shortcut.openInNewTab,
        run: () => connector && openInQuickRequest(scenarioAsRequest(connector.id, r, e, s))
      }
    ]
  }

  // Vindo do Catálogo ou do Quick Request: seleciona o conector e executa ou abre o editor.
  const [pendingRun, setPendingRun] = useState<Pick<ScenarioRunInput, 'endpointIds' | 'scenarioKeys'> | null>(null)
  useNavigation('scenarios', (target) => {
    if (connector?.id !== target.connectorId) ws.selectConnector(target.connectorId)
    setSelected(null)
    setFlowFocused(null)
    setFlowPick('')
    setEndpointId(target.endpointId ?? '')
    if (target.action === 'edit' || target.action === 'new') {
      setEditing({ endpointId: target.endpointId, ...(target.action === 'edit' && { scenarioId: target.scenarioId }) })
      return
    }
    setEditing(null)
    if (target.action === 'run')
      setPendingRun(target.scenarioId && target.endpointId ? { scenarioKeys: [`${target.endpointId}/${target.scenarioId}`] } : target.endpointId ? { endpointIds: [target.endpointId] } : {})
  })
  useEffect(() => {
    if (!pendingRun || !connector || running) return
    setPendingRun(null)
    void run(pendingRun)
  })

  const selectedEndpoint = shown.length === 1 ? shown[0] : undefined
  useMenuCommands('Tests', [ // i18n-ignore
    connector && {
      id: 'run-all',
      label: t('Rodar os cenários de {x1}', { x1: selectedEndpoint?.name ?? connector.name }),
      icon: <Play size={14} aria-hidden />,
      // Ctrl+Enter já é da barra de execução; aqui só a dica.
      hint: formatShortcut(Shortcut.run),
      keywords: ['testar', 'endpoint', 'executar', 'cenario'],
      disabled: !canRun || checkedKeys.length === 0,
      run: runChecked
    },
    connector && !connector.error && { id: 'edit', label: t('Editar cenários'), icon: <Pencil size={14} aria-hidden />, run: () => setEditing({}) },
    selectedEndpoint && { id: 'new', label: t('Novo cenário em {name}', { name: selectedEndpoint.name }), icon: <Plus size={14} aria-hidden />, run: () => setEditing({ endpointId: selectedEndpoint.id }) },
    { id: 'only-failures', label: onlyFailures ? t('Mostrar todos os cenários') : t('Mostrar só as falhas'), run: () => setOnlyFailures(!onlyFailures) }
  ], { shortcuts: true })

  const runCount = checkedKeys.length * columns.length * (data?.rows.length ?? 1)
  const flowCount = checkedFlows.length * columns.length
  const runLabel =
    flowCount === 0
      ? runCount
        ? t('Rodar {n} cenário', { n: runCount, plural: 'Rodar {n} cenários' })
        : t('Rodar cenários')
      : runCount
        ? t('Rodar {scenarios} e {n} fluxo', { scenarios: t('{n} cenário', { n: runCount, plural: '{n} cenários' }), n: flowCount, plural: 'Rodar {scenarios} e {n} fluxos' })
        : t('Rodar {n} fluxo', { n: flowCount, plural: 'Rodar {n} fluxos' })
  const changeConnector = (id: string) => {
    ws.selectConnector(id)
    setEditing(null)
    setEndpointId('')
    setSelected(null)
    setFocused(null)
    setFlowPick('')
    setFlowFocused(null)
  }
  const pickEndpoint = (id: string) => {
    setFlowPick('')
    setEndpointId(id)
  }

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-end gap-x-4 gap-y-3 border-b border-border px-4 py-3">
          {!workspace ? (
            <div className="flex items-center gap-3 text-xs text-muted">
              <Button size="sm" icon={<FolderOpen size={14} aria-hidden />} onClick={ws.open}>
                {t('Abrir workspace…')}
              </Button>
              <span>{t('Os cenários ficam nos arquivos de conector do workspace.')}</span>
              {ws.result && !ws.result.ok && <span className="text-danger">{ws.result.message}</span>}
            </div>
          ) : (
            <>
              <ContextSelector
                label={t('Contexto dos testes')}
                fields={[
                  {
                    label: t('Conector'),
                    ariaLabel: t('Conector'),
                    icon: <Network size={13} aria-hidden />,
                    value: connector?.id ?? '',
                    onFocus: ws.reload,
                    onChange: changeConnector,
                    options: [
                      { value: '', label: t('Escolha…') },
                      ...workspace.connectors.map((c) => ({
                        value: c.id,
                        label: c.error ? t('{name} (erro)', { name: c.name }) : c.name,
                        disabled: !!c.error
                      }))
                    ]
                  }
                ]}
              >
                <fieldset className="flex min-w-0 flex-col gap-1" aria-label={t('Ambientes da matriz')}>
                  <legend className="mb-1 text-[10px] font-medium tracking-wider text-muted uppercase">
                    {t('Ambientes')}
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {envOptions.map((e) => (
                      <label
                        key={e.id}
                        className={cx(
                          'flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-xs',
                          chosen.has(e.id)
                            ? 'border-accent/50 bg-accent/10 text-fg'
                            : 'border-border bg-elevated text-muted'
                        )}
                      >
                        <input type="checkbox" checked={chosen.has(e.id)} onChange={() => toggleEnv(e.id)} />
                        {e.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </ContextSelector>
              <ProfileControl
                profiles={profiles}
                value={profileId}
                modified={profileChanged}
                disabled={!!running || !!flowRunning}
                error={profilesError}
                onPick={applyProfile}
                onSave={saveProfile}
                onSaveAs={() => void saveProfileAs()}
              />
              <DataFileControl data={data} disabled={!!running} onPick={() => void pickData()} onClear={() => setData(null)} />
              {flows.length > 0 && <FlowConcurrencyControl value={flowConcurrency} disabled={!!flowRunning} onChange={setFlowConcurrency} />}
              <div className="ml-auto flex items-center gap-2">
                {connector && !editing && !connector.error && (
                  <Button icon={<Pencil size={14} aria-hidden />} onClick={() => setEditing({})}>
                    {t('Editar cenários')}
                  </Button>
                )}
                {remoteTarget && (
                  <RemoteRunButton
                    target={remoteTarget}
                    disabled={!connector || allKeys.length === 0 || allKeysChecked < allKeys.length || columns.length === 0 || !!editing || remote.active || !!data}
                    onClick={() => void runRemote()}
                  />
                )}
                <ExecutionToolbar
                  state={running || flowRunning ? 'running' : 'idle'}
                  runLabel={runLabel}
                  canRun={!!connector && checkedKeys.length + checkedFlows.length > 0 && columns.length > 0 && !editing}
                  onRun={() => void runChecked()}
                  onCancel={running || flowRunning ? cancelRun : undefined}
                />
              </div>
            </>
          )}
        </div>

        {remote.run && (
          <RemoteRunStrip
            run={remote.run}
            lines={remote.lines}
            active={remote.active}
            source={remoteTarget?.source ?? 'Control Plane'}
            onCancel={() => void remote.cancel()}
            onDismiss={remote.dismiss}
          />
        )}

        {agentRun && (
          <section aria-label={t('Execução do agente')} className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-4 py-2 text-xs">
            <Bot size={13} className="text-info" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-muted" title={agentRun.tool}>
              {agentKeys.size
                ? t('O agente de IA está rodando {what} pelo MCP ({tool})…', { what: agentRun.what, tool: agentRun.tool })
                : t('O agente de IA rodou {what} pelo MCP ({tool}) às {time}: o resultado está na matriz e no Histórico.', {
                    what: agentRun.what,
                    tool: agentRun.tool,
                    time: new Date(agentRun.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
                  })}
            </span>
            <Button size="sm" variant="ghost" onClick={() => setAgentRun(null)} aria-label={t('Dispensar')}>
              <X size={12} aria-hidden />
            </Button>
          </section>
        )}

        {(report || flowRuns.size > 0) && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-4 py-2">
            <div className="min-w-0 flex-1">
              {report ? <RunSummary report={report} totals={matrixTotals} running={!!running || !!flowRunning} /> : <OutcomeTotals {...matrixTotals} dim={!!flowRunning} />}
            </div>
            <ExportReportButton disabled={!!running || !!flowRunning} source={reportSource} />
          </div>
        )}

        {connector && editing ? (
          <div className="flex min-h-0 flex-1 flex-col p-4">
            <ScenarioEditor
              key={`${connector.id}/${editing.endpointId ?? ''}/${editing.scenarioId ?? ''}`}
              connectorId={connector.id}
              environments={workspace?.environments ?? []}
              {...editing}
              onDone={(saved) => {
                setEditing(null)
                if (saved) {
                  // Resultados antigos podem não valer mais para o cenário editado.
                  setResults(new Map())
                  setReport(null)
                  setSelected(null)
                  setFocused(null)
                  ws.reload()
                }
              }}
            />
          </div>
        ) : !connector ? (
          <EmptyState
            icon={<FlaskConical size={20} aria-hidden />}
            title={workspace ? t('Escolha um conector') : t('Nenhum workspace aberto')}
            description={
              workspace
                ? t('Os cenários ficam em endpoints[].scenarios no arquivo *.connector.vvpost.json.')
                : t('Abra o workspace para ver os cenários de teste dos conectores.')
            }
          />
        ) : endpoints.length === 0 && flows.length === 0 ? (
          <EmptyState icon={<FlaskConical size={20} aria-hidden />} title={t('{name} não tem cenários', { name: connector.name })}>
            {connector.endpoints.length > 0 && !connector.error && (
              <Button
                variant="primary"
                icon={<Plus size={14} aria-hidden />}
                onClick={() => setEditing({ endpointId: connector.endpoints[0]!.id })}
              >
                {t('Criar cenário')}
              </Button>
            )}
          </EmptyState>
        ) : (
          <div className="flex min-h-0 flex-1">
            <DockablePane
              as="nav"
              id="tests.endpoints"
              title="Endpoints"
              dockLabel={t('a lista de endpoints')}
              inspector="tests"
              label={t('Largura da lista de endpoints')}
              defaultSize={208}
              min={160}
              max={480}
              className="flex flex-col gap-0.5 overflow-auto border-r border-border-subtle p-2 text-xs"
              aria-label="Endpoints"
            >
              <EndpointButton active={!endpointId && !flowPick} onClick={() => pickEndpoint('')}>
                <span>{flows.length ? t('Todos os testes') : t('Todos os endpoints')}</span>
                <span className="ml-auto text-muted">{endpoints.reduce((n, e) => n + e.scenarios.length, 0) + flows.length}</span>
              </EndpointButton>
              {endpoints.map((e) => (
                <EndpointButton
                  key={e.id}
                  active={e.id === endpointId}
                  onClick={() => pickEndpoint(e.id)}
                  menu={ctx.bind(`Endpoint ${e.name}`, () => endpointEntries(e))}
                >
                  <MethodBadge method={e.method} className="w-14" />
                  <span className="truncate" title={`${e.path} · ${e.name}`}>
                    {e.name}
                  </span>
                  <span className="ml-auto text-muted">{e.scenarios.length}</span>
                </EndpointButton>
              ))}
              {flows.map((f) => (
                <EndpointButton
                  key={`flow:${f.flow.id}`}
                  active={f.flow.id === flowPick}
                  onClick={() => {
                    setEndpointId('')
                    setFlowPick(f.flow.id)
                  }}
                >
                  <FlowBadge className="w-14" />
                  <span className="truncate" title={`${f.file} · ${f.flow.name}`}>
                    {f.flow.name}
                  </span>
                </EndpointButton>
              ))}
              <label className="mt-3 flex items-center gap-2 px-2 text-muted">
                <input type="checkbox" checked={onlyFailures} onChange={(e) => setOnlyFailures(e.target.checked)} />
                {t('Só falhas')}
              </label>
              {(tagOptions.length > 0 || tagPick) && (
                <label className="mt-2 flex items-center gap-2 px-2 text-muted">
                  {t('Tag')}
                  <select aria-label={t('Filtrar por tag')} className="min-w-0 flex-1 border px-1 py-0.5 text-xs" value={tagPick} onChange={(e) => setTagPick(e.target.value)}>
                    <option value="">{t('Todas')}</option>
                    {tagOptions.map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </DockablePane>

            <div className="min-h-0 min-w-0 flex-1 overflow-auto">
              <table className={table.root} aria-label={t('Matriz de cenários')}>
                <thead className={table.head}>
                  <tr>
                    <th className="w-8 pl-3">
                      <input
                        type="checkbox"
                        aria-label={t('Selecionar todos os cenários')}
                        checked={allKeys.length > 0 && allKeysChecked === allKeys.length}
                        ref={(el) => {
                          if (el) el.indeterminate = allKeysChecked > 0 && allKeysChecked < allKeys.length
                        }}
                        onChange={(ev) => toggleScenarios(allKeys, ev.target.checked)}
                      />
                    </th>
                    <th className={table.th}>{t('Cenário e overrides')}</th>
                    <th className={table.th}>{t('Asserções')}</th>
                    {columns.map((c) => (
                      <th key={c.id} className={`${table.th} text-center`}>
                        {c.name}
                      </th>
                    ))}
                    <th className="w-16" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => {
                    const rows = onlyFailures ? e.scenarios.filter((s) => isFailing(e, s)) : e.scenarios
                    if (rows.length === 0) return null
                    const groupKeys = e.scenarios.map((s) => scenarioKey(e.id, s.id))
                    const groupChecked = groupKeys.filter((k) => !unchecked.has(k)).length
                    return (
                      <Fragment key={e.id}>
                        <tr className={table.group} {...ctx.bind(`Endpoint ${e.name}`, () => endpointEntries(e))}>
                          <td className="pl-3">
                            <input
                              type="checkbox"
                              aria-label={t('Selecionar os cenários de {name}', { name: e.name })}
                              checked={groupChecked === groupKeys.length}
                              ref={(el) => {
                                if (el) el.indeterminate = groupChecked > 0 && groupChecked < groupKeys.length
                              }}
                              onChange={(ev) => toggleScenarios(groupKeys, ev.target.checked)}
                            />
                          </td>
                          <td colSpan={2 + columns.length} className="px-3 py-1.5 font-mono">
                            <span className="inline-flex items-center gap-2">
                              <MethodBadge method={e.method} />
                              {e.path}
                              <span className="font-sans text-muted">{e.name}</span>
                            </span>
                          </td>
                          <td className="px-2 text-right whitespace-nowrap">
                            <IconButton
                              label={t('Novo cenário em {name}', { name: e.name })}
                              onClick={() => setEditing({ endpointId: e.id })}
                            >
                              <Plus size={13} aria-hidden />
                            </IconButton>
                            <IconButton
                              label={t('Rodar os cenários de {name}', { name: e.name })}
                              disabled={!!running || columns.length === 0}
                              onClick={() => void run({ endpointIds: [e.id] })}
                            >
                              <Play size={13} aria-hidden />
                            </IconButton>
                          </td>
                        </tr>
                        {rows.map((s) => {
                          const sKey = scenarioKey(e.id, s.id)
                          const focus = () => {
                            setFlowFocused(null)
                            setSelected(null)
                            setFocused(focused === sKey && !selected ? null : sKey)
                          }
                          return (
                            <tr
                              key={s.id}
                              className={cx(table.row, 'cursor-pointer', focused === sKey && !selected && 'bg-accent/10')}
                              onClick={(ev) => {
                                // Botões, checkbox e células de resultado cuidam do próprio clique.
                                if ((ev.target as HTMLElement).closest('button, input, a, label')) return
                                focus()
                              }}
                              {...(s.id !== ACCESS_CHECK_ID && ctx.bind(t('Cenário {name}', { name: s.name }), () => scenarioEntries(e, s)))}
                            >
                              <td className="w-8 pt-2 pl-3 align-top">
                                <input
                                  type="checkbox"
                                  aria-label={t('Selecionar {name}', { name: s.name })}
                                  checked={!unchecked.has(sKey)}
                                  onChange={(ev) => toggleScenarios([sKey], ev.target.checked)}
                                />
                              </td>
                              <td className={table.td} title={s.description}>
                                <button
                                  type="button"
                                  className="max-w-64 text-left text-fg hover:underline"
                                  aria-label={t('Ver o cenário {name}', { name: s.name })}
                                  aria-pressed={focused === sKey && !selected}
                                  onClick={focus}
                                >
                                  {s.name}
                                </button>
                                <div className="font-mono text-muted">
                                  <Overrides scenario={s} />
                                </div>
                              </td>
                              <td className={`${table.td} font-mono text-muted`}>
                                {s.assertions.map((a, i) => (
                                  <div key={i} className="max-w-56 truncate" title={describeAssertion(a)}>
                                    {describeAssertion(a)}
                                  </div>
                                ))}
                              </td>
                              {columns.map((c) => {
                                const key = cellKey(e.id, s.id, c.id)
                                const r = results.get(key)
                                const list = iterations.get(key)
                                return (
                                  <td
                                    key={c.id}
                                    className="px-2 py-2 text-center"
                                    {...ctx.bind(t('{scenario} em {connector}', { scenario: s.name, connector: c.name }), () => cellEntries(e, s, c))}
                                  >
                                    <OutcomeCell
                                      outcome={r?.outcome}
                                      pending={!!running?.keys.has(key) || agentKeys.has(key)}
                                      text={r && (list ? iterationsText(list) : cellText(r))}
                                      kind={r && r.outcome === 'error' ? failureKind(r.error?.code) : undefined}
                                      label={t('{scenario} em {connector}', { scenario: s.name, connector: c.name })}
                                      title={r && (list ? iterationsTitle(list) : cellTitle(r))}
                                      active={selected === key}
                                      onClick={() => {
                                        setIterationPick(null)
                                        setFlowFocused(null)
                                        setFocused(sKey)
                                        setSelected(selected === key ? null : key)
                                      }}
                                    />
                                    {r && !list && connector && <CellMarks marks={timelineMarks(timelines.get(scenarioHistoryKey(connector.id, e.id, s.id, c.id)))} />}
                                  </td>
                                )
                              })}
                              <td className="px-2 py-2 text-right whitespace-nowrap">
                                {s.id !== ACCESS_CHECK_ID && (
                                  <IconButton
                                    label={t('Editar {name}', { name: s.name })}
                                    onClick={() => setEditing({ endpointId: e.id, scenarioId: s.id })}
                                  >
                                    <Pencil size={13} aria-hidden />
                                  </IconButton>
                                )}
                                <IconButton
                                  label={t('Rodar {name}', { name: s.name })}
                                  disabled={!!running || columns.length === 0}
                                  onClick={() => void run({ scenarioKeys: [`${e.id}/${s.id}`] })}
                                >
                                  <Play size={13} aria-hidden />
                                </IconButton>
                              </td>
                            </tr>
                          )
                        })}
                      </Fragment>
                    )
                  })}
                  {(() => {
                    const rows = onlyFailures ? shownFlows.filter(isFlowFailing) : shownFlows
                    if (rows.length === 0) return null
                    const groupChecked = shownFlowKeys.filter((k) => !unchecked.has(k)).length
                    return (
                      <Fragment key="flows">
                        <tr className={table.group}>
                          <td className="pl-3">
                            <input
                              type="checkbox"
                              aria-label={t('Selecionar os fluxos')}
                              checked={groupChecked === shownFlowKeys.length}
                              ref={(el) => {
                                if (el) el.indeterminate = groupChecked > 0 && groupChecked < shownFlowKeys.length
                              }}
                              onChange={(ev) => toggleScenarios(shownFlowKeys, ev.target.checked)}
                            />
                          </td>
                          <td colSpan={2 + columns.length} className="px-3 py-1.5">
                            <span className="inline-flex items-center gap-2">
                              <FlowBadge />
                              {tr('Fluxos{span}', { span: <span className="text-muted">{t('vários nós, cada um roda inteiro e confere as asserções dele')}</span> })}
                            </span>
                          </td>
                          <td className="px-2 text-right whitespace-nowrap">
                            <IconButton
                              label={t('Rodar os fluxos')}
                              disabled={!canRun}
                              onClick={() => void runFlows(shownFlows)}
                            >
                              <Play size={13} aria-hidden />
                            </IconButton>
                          </td>
                        </tr>
                        {rows.map((f) => {
                          const fKey = flowKey(rowId(f))
                          const focusFlow = (environmentId?: string) => {
                            setSelected(null)
                            setFocused(null)
                            setFlowFocused({ flowId: rowId(f), ...(environmentId !== undefined && { environmentId }) })
                          }
                          const isFocused = flowFocused?.flowId === rowId(f)
                          return (
                            <tr
                              key={fKey}
                              className={cx(table.row, 'cursor-pointer', isFocused && flowFocused?.environmentId === undefined && 'bg-accent/10')}
                              onClick={(ev) => {
                                if ((ev.target as HTMLElement).closest('button, input, a, label')) return
                                focusFlow()
                              }}
                            >
                              <td className="w-8 pt-2 pl-3 align-top">
                                <input
                                  type="checkbox"
                                  aria-label={t('Selecionar {x1}', { x1: rowName(f) })}
                                  checked={!unchecked.has(fKey)}
                                  onChange={(ev) => toggleScenarios([fKey], ev.target.checked)}
                                />
                              </td>
                              <td className={table.td} title={f.case?.description ?? f.flow.description}>
                                <span className="inline-flex items-center gap-2">
                                  <FlowBadge />
                                  <button
                                    type="button"
                                    className="max-w-64 text-left text-fg hover:underline"
                                    aria-label={t('Ver o fluxo {x1}', { x1: rowName(f) })}
                                    aria-pressed={isFocused}
                                    onClick={() => focusFlow()}
                                  >
                                    {f.flow.name}
                                    {f.case && <span className="text-muted"> · {f.case.name}</span>}
                                  </button>
                                </span>
                                <div className="max-w-64 truncate font-mono text-muted" title={f.file}>
                                  {t('{length} nós · {file}', { length: f.flow.nodes.length, file: f.file })}
                                </div>
                              </td>
                              <td className={`${table.td} font-mono text-muted`}>
                                <FlowChecks flow={f.flow} {...(f.case && { flowCase: f.case })} />
                              </td>
                              {columns.map((c) => {
                                const key = flowCellKey(rowId(f), c.id)
                                const r = flowRuns.get(key)
                                const outcome = r && flowOutcome(r)
                                return (
                                  <td key={c.id} className="px-2 py-2 text-center">
                                    <OutcomeCell
                                      outcome={outcome}
                                      pending={!!flowRunning?.keys.has(key) || agentKeys.has(key)}
                                      text={r && outcome ? flowCellText(r) : undefined}
                                      kind={r && outcome === 'error' ? failureKind(r.error ? 'CONFIG_ERROR' : r.results.find((n) => n.status === 'error')?.error?.code) : undefined}
                                      label={t('{scenario} em {connector}', { scenario: rowName(f), connector: c.name })}
                                      title={r && flowCellTitle(r)}
                                      active={isFocused && flowFocused?.environmentId === c.id}
                                      onClick={() => (isFocused && flowFocused?.environmentId === c.id ? setFlowFocused(null) : focusFlow(c.id))}
                                    />
                                    {r && <CellMarks marks={timelineMarks(timelines.get(flowHistoryKey(f.flow.id, f.case?.id, c.id)))} />}
                                  </td>
                                )
                              })}
                              <td className="px-2 py-2 text-right whitespace-nowrap">
                                <IconButton
                                  label={t('Abrir {x1} no Flow Studio', { x1: rowName(f) })}
                                  onClick={() => navigate({ module: 'flows', flowId: f.flow.id })}
                                >
                                  <Workflow size={13} aria-hidden />
                                </IconButton>
                                <IconButton
                                  label={t('Rodar {name}', { name: f.flow.name })}
                                  disabled={!canRun}
                                  onClick={() => void runFlows([f])}
                                >
                                  <Play size={13} aria-hidden />
                                </IconButton>
                              </td>
                            </tr>
                          )
                        })}
                      </Fragment>
                    )
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
      {ctx.menu}
      {dialog.element}
      <InspectorPanel id="tests" title={t('Inspector')}>
        {focusedFlow && (
          <FlowDetail
            flow={focusedFlow}
            environments={columns}
            resultFor={(envId) => flowRuns.get(flowCellKey(rowId(focusedFlow), envId))}
            {...(pickedFlowRun && { picked: pickedFlowRun })}
            onPickResult={(envId) => setFlowFocused({ flowId: rowId(focusedFlow), environmentId: envId })}
            canRun={canRun}
            onRun={() => void runFlows([focusedFlow])}
            onOpen={() => navigate({ module: 'flows', flowId: focusedFlow.flow.id })}
            onClose={() => setFlowFocused(null)}
            timeline={
              <TimelineSection
                version={historyVersion}
                rows={columns.map((c) => ({ environmentId: c.id, name: c.name, key: flowHistoryKey(focusedFlow.flow.id, focusedFlow.case?.id, c.id) }))}
              />
            }
          />
        )}
        {!focusedFlow && (
          <>
            {selectedResult && selectedIterations && (
              <IterationPicker results={selectedIterations} current={selectedResult.iteration} onPick={setIterationPick} />
            )}
            {selectedResult ? (
              <ResultDetail
                result={selectedResult}
                scenario={endpoints.find((e) => e.id === selectedResult.endpointId)?.scenarios.find((s) => s.id === selectedResult.scenarioId)}
                environment={envOptions.find((e) => e.id === selectedResult.environmentId)?.name ?? ''}
                onOpenEndpoint={
                  connector ? () => navigate({ module: 'catalog', connectorId: connector.id, endpointId: selectedResult.endpointId }) : undefined
                }
                onEdit={() => setEditing({ endpointId: selectedResult.endpointId, scenarioId: selectedResult.scenarioId })}
                onOpenInQuick={
                  connector
                    ? () => {
                        const endpoint = endpoints.find((e) => e.id === selectedResult.endpointId)
                        const scenario = endpoint?.scenarios.find((s) => s.id === selectedResult.scenarioId)
                        openInQuickRequest(scenarioAsRequest(connector.id, selectedResult, endpoint, scenario), 'scenario')
                      }
                    : undefined
                }
                onClose={() => setSelected(null)}
              />
            ) : focusedScenario ? (
              <ScenarioDetail
                endpoint={focusedScenario.endpoint}
                scenario={focusedScenario.scenario}
                environments={columns}
                resultFor={(envId) => results.get(cellKey(focusedScenario.endpoint.id, focusedScenario.scenario.id, envId))}
                onPickResult={(envId) => {
                  setIterationPick(null)
                  setSelected(cellKey(focusedScenario.endpoint.id, focusedScenario.scenario.id, envId))
                }}
                canRun={canRun}
                onRun={() => void run({ scenarioKeys: [scenarioKey(focusedScenario.endpoint.id, focusedScenario.scenario.id)] })}
                onEdit={
                  focusedScenario.scenario.id !== ACCESS_CHECK_ID
                    ? () => setEditing({ endpointId: focusedScenario.endpoint.id, scenarioId: focusedScenario.scenario.id })
                    : undefined
                }
                onOpenEndpoint={
                  connector ? () => navigate({ module: 'catalog', connectorId: connector.id, endpointId: focusedScenario.endpoint.id }) : undefined
                }
                onClose={() => setFocused(null)}
                timeline={
                  connector && (
                    <TimelineSection
                      version={historyVersion}
                      rows={columns.map((c) => ({
                        environmentId: c.id,
                        name: c.name,
                        key: scenarioHistoryKey(connector.id, focusedScenario.endpoint.id, focusedScenario.scenario.id, c.id)
                      }))}
                    />
                  )
                }
              />
            ) : (
              <InspectorHint title={t('Nenhum cenário selecionado')}>
                {t('Clique num cenário para ver o que ele manda e confere, ou numa célula da matriz para ver asserções, requisição e resposta.')}
              </InspectorHint>
            )}
          </>
        )}
      </InspectorPanel>
    </div>
  )
}

/** Arquivo de dados das iterações: escolher, ver quantas linhas e colunas, tirar. */
const CONCURRENCY_KEY = 'vvpost.tests.flowConcurrency'
const FLOW_CONCURRENCY_MAX = 16

/** Paralelismo dos fluxos, lembrado nesta máquina (padrão 4, como o vvpost run). */
function useFlowConcurrency(): [number, (n: number) => void] {
  const [value, setValue] = useState(() => {
    try {
      const n = Number(localStorage.getItem(CONCURRENCY_KEY))
      return Number.isInteger(n) && n >= 1 && n <= FLOW_CONCURRENCY_MAX ? n : 4
    } catch {
      return 4
    }
  })
  const set = (n: number) => {
    const v = Math.min(FLOW_CONCURRENCY_MAX, Math.max(1, Math.round(n) || 1))
    setValue(v)
    try {
      localStorage.setItem(CONCURRENCY_KEY, String(v))
    } catch {
      // Sem armazenamento, vale só nesta sessão.
    }
  }
  return [value, set]
}

function FlowConcurrencyControl(props: { value: number; disabled: boolean; onChange: (n: number) => void }) {
  return (
    <label className="flex flex-col gap-1" title={t('Quantos fluxos (cada um em cada ambiente) rodam ao mesmo tempo. Fluxo com webhook roda sozinho.')}>
      <span className="text-[10px] font-medium tracking-wider text-muted uppercase">{t('Fluxos em paralelo')}</span>
      <input
        type="number"
        min={1}
        max={FLOW_CONCURRENCY_MAX}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => props.onChange(Number(e.target.value))}
        aria-label={t('Fluxos em paralelo')}
        className={cx(controlClass, 'h-8 w-16 font-mono')}
      />
    </label>
  )
}

function DataFileControl(props: { data: DataFile | null; disabled: boolean; onPick: () => void; onClear: () => void }) {
  const { data } = props
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-[10px] font-medium tracking-wider text-muted uppercase">{t('Dados')}</span>
      {data ? (
        <div className="flex h-8 items-center gap-1.5" aria-label={t('Arquivo de dados')}>
          <Badge tone="info" title={t('Colunas: {x1}', { x1: data.columns.join(', ') })}>
            <FileSpreadsheet size={12} aria-hidden /> {data.name} · {data.rows.length} {data.rows.length === 1 ? t('iteração') : t('iterações')}
          </Badge>
          <IconButton label={t('Rodar sem o arquivo de dados')} disabled={props.disabled} onClick={props.onClear}>
            <X size={13} aria-hidden />
          </IconButton>
        </div>
      ) : (
        <Button
          icon={<FileSpreadsheet size={14} aria-hidden />}
          disabled={props.disabled}
          onClick={props.onPick}
          title={t('CSV com cabeçalho ou JSON: cada linha vira uma iteração, com as colunas em {{coluna}}')}
        >
          {t('Arquivo de dados…')}
        </Button>
      )}
    </div>
  )
}

/** As iterações da célula: cada uma com o resultado; escolher troca o detalhe abaixo. */
function IterationPicker(props: { results: ScenarioResult[]; current?: number; onPick: (n: number) => void }) {
  return (
    <InspectorSection title={t('Iterações')} count={props.results.length}>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t('Iterações do arquivo de dados')}>
        {props.results.map((r) => (
          <button
            key={r.iteration}
            type="button"
            aria-pressed={r.iteration === props.current}
            title={r.outcome === 'passed' ? t('Linha {iteration}: passou', { iteration: r.iteration }) : t('Linha {iteration}: {x2}', { iteration: r.iteration, x2: r.outcome === 'failed' ? t('falhou') : t('erro') })}
            onClick={() => r.iteration !== undefined && props.onPick(r.iteration)}
            className={cx(
              'h-6 min-w-8 rounded-[var(--radius-control)] border px-1.5 font-mono text-[11px]',
              r.outcome === 'passed' ? 'border-success/40 text-success' : 'border-danger/40 text-danger',
              r.iteration === props.current && 'bg-accent/15 text-fg'
            )}
          >
            #{r.iteration}
          </button>
        ))}
      </div>
    </InspectorSection>
  )
}

function EndpointButton(props: {
  active: boolean
  onClick: () => void
  menu?: ReturnType<ReturnType<typeof useContextMenu>['bind']>
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      {...props.menu}
      aria-current={props.active ? 'true' : undefined}
      className={cx(
        'flex items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left',
        props.active ? 'bg-accent/15 text-fg' : 'text-muted hover:bg-elevated hover:text-fg'
      )}
    >
      {props.children}
    </button>
  )
}

function RunSummary(props: { report: ScenarioRunReport; totals: ScenarioRunReport['totals']; running: boolean }) {
  const { report, running } = props
  if (report.error) return <div className="text-xs text-danger">{report.error}</div>
  return (
    <OutcomeTotals {...props.totals} dim={running}>
      <span className="text-muted" title={t('Duração do último disparo')}>
        {t('último disparo: {length} em {x}', { length: report.results.length, x: formatMs(report.durationMs) })}
      </span>
      {report.canceled && <Badge tone="warning">{t('cancelado')}</Badge>}
    </OutcomeTotals>
  )
}

/** Vários lotes do mesmo conector (um por ambiente no runner) num só relatório para a matriz. */
function mergeReports(reports: ScenarioRunReport[]): ScenarioRunReport {
  const totals = { passed: 0, failed: 0, error: 0 }
  for (const r of reports) {
    totals.passed += r.totals.passed
    totals.failed += r.totals.failed
    totals.error += r.totals.error
  }
  const errors = reports.map((r) => r.error).filter(Boolean)
  return {
    ...reports[0]!,
    durationMs: reports.reduce((n, r) => n + r.durationMs, 0),
    results: reports.flatMap((r) => r.results),
    totals,
    canceled: reports.some((r) => r.canceled),
    ...(errors.length ? { error: errors.join('; ') } : {})
  }
}

function cellText(r: ScenarioResult): string {
  if (r.outcome === 'passed') return String(r.status ?? '')
  if (r.outcome === 'failed') return `${r.assertions.filter((a) => !a.passed).length}/${r.assertions.length}`
  return FAILURE_SHORT[failureKind(r.error?.code)]
}

/** Célula com iterações: quantas passaram de quantas. */
function iterationsText(list: ScenarioResult[]): string {
  return `${list.filter((r) => r.outcome === 'passed').length}/${list.length}`
}

function iterationsTitle(list: ScenarioResult[]): string {
  const failing = list.filter((r) => r.outcome !== 'passed').map((r) => `#${r.iteration}`)
  return failing.length
    ? t('{length} de {length2} iterações não passaram: {x3}{x4}', { length: failing.length, length2: list.length, x3: failing.slice(0, 10).join(', '), x4: failing.length > 10 ? '…' : '' })
    : t('{length} iterações passaram', { length: list.length })
}

/** Dica da célula: tempo e status, ou o tipo de falha e o código. */
function cellTitle(r: ScenarioResult): string {
  const timing = `${formatMs(r.durationMs)}${r.status ? ` · HTTP ${r.status}` : ''}`
  const tip = r.hints?.[0] ? ` · dica: ${r.hints[0].title}` : ''
  if (r.outcome === 'error') return `${FAILURE_LABEL[failureKind(r.error?.code)]}: ${r.error?.code ?? t('erro')} · ${timing}${tip}`
  if (r.outcome === 'failed') return `${FAILURE_LABEL.assertion} · ${timing}${tip}`
  return `${timing}${tip}`
}

function ResultDetail(props: {
  result: ScenarioResult
  scenario?: CatalogScenario
  environment: string
  onOpenInQuick?: () => void
  onOpenEndpoint?: () => void
  onEdit?: () => void
  onClose: () => void
}) {
  const { result } = props
  const failures = result.assertions.filter((a) => !a.passed)
  const first = failures[0]
  const kind = result.outcome === 'passed' ? null : result.outcome === 'failed' ? 'assertion' : failureKind(result.error?.code)
  const showBody = () =>
    document.getElementById('scenario-response-body')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const hasBody = result.bodyPreview !== undefined && result.bodyPreview !== ''
  return (
    <section aria-label={t('Detalhe do cenário')}>
      <InspectorSection
        title={props.scenario?.name ?? result.scenarioId}
        actions={
          props.onOpenInQuick && (
            <Button
              size="sm"
              variant="ghost"
              onClick={props.onOpenInQuick}
              title={t('Abrir numa aba nova do Quick Request, no mesmo conector e ambiente')}
            >
              {t('Abrir no Quick Request')}
            </Button>
          )
        }
      >
        {kind && (
          <div className="mb-2 flex flex-wrap items-center gap-2" aria-label={t('Tipo de falha')}>
            <Badge tone={kind === 'policy' ? 'info' : kind === 'config' ? 'warning' : kind === 'canceled' ? 'neutral' : 'danger'}>
              {FAILURE_LABEL[kind]}
            </Badge>
            {kind === 'assertion' && (
              <span className="text-xs text-muted">
                {t('{failed} de {n} asserção falhou', { failed: failures.length, n: result.assertions.length, plural: '{failed} de {n} asserções falharam' })}
              </span>
            )}
          </div>
        )}
        {first && (
          <FailedAssertion
            label={describeAssertion(first)}
            expected={first.expected}
            actual={first.actual}
            message={first.message}
            showExpected={first.operator !== 'exists' && first.operator !== 'notExists' && first.operator !== 'matchesExample'}
          />
        )}
        <HintList hints={result.hints} className="my-2" />
        <div className="my-2 flex flex-wrap gap-1.5" aria-label={t('Ações do cenário')}>
          {props.onOpenEndpoint && (
            <Button size="sm" variant="ghost" icon={<Network size={13} aria-hidden />} onClick={props.onOpenEndpoint}>
              {t('Abrir endpoint')}
            </Button>
          )}
          {hasBody && (
            <Button size="sm" variant="ghost" icon={<FileSearch size={13} aria-hidden />} onClick={showBody}>
              {t('Inspecionar resposta')}
            </Button>
          )}
          {props.onEdit && (
            <Button size="sm" variant="ghost" icon={<Pencil size={13} aria-hidden />} onClick={props.onEdit}>
              {t('Editar cenário')}
            </Button>
          )}
        </div>
        <Field label={t('Ambiente')}>{props.environment}</Field>
        <Field label={t('Requisição')}>
          <span className="inline-flex min-w-0 items-center gap-2">
            <MethodBadge method={result.request.method} />
            <span className="truncate font-mono">{result.request.url}</span>
          </span>
        </Field>
        <Field label="Status">
          {result.status !== undefined ? (
            <Badge tone={statusTone(result.status)} mono>
              HTTP {result.status}
            </Badge>
          ) : (
            '—'
          )}
        </Field>
        <Field label={t('Duração')}>
          <span className="font-mono">{formatMs(result.durationMs)}</span>
        </Field>
        {result.error && (
          <ErrorNotice
            compact
            className="mt-2"
            title={t('O cenário não rodou')}
            code={result.error.code}
            message={result.error.message}
            location={props.environment || undefined}
            environmentId={result.environmentId}
          />
        )}
      </InspectorSection>
      {result.assertions.length > 0 && (
        <InspectorSection title={t('Asserções')} count={result.assertions.length}>
          {/* Com uma falha em destaque, o resto fica a um clique. */}
          <Collapsible
            label={first ? t('Ver todas as {length} asserções', { length: result.assertions.length }) : t('{length} asserções', { length: result.assertions.length })}
            defaultOpen={!first}
          >
            <AssertionList
              rows={result.assertions.map((a) => ({ passed: a.passed, label: describeAssertion(a), message: a.message }))}
            />
          </Collapsible>
        </InspectorSection>
      )}
      {hasBody && (
        <InspectorSection title={t('Corpo da resposta')} id="scenario-response-body">
          <div className="-mx-3 flex h-56 border-y border-border-subtle">
            <CodeEditor
              ariaLabel={t('Corpo da resposta do cenário')}
              value={formatJson(result.bodyPreview ?? '')}
              language="json"
            />
          </div>
        </InspectorSection>
      )}
      <div className="p-3">
        <Button size="sm" variant="ghost" onClick={props.onClose}>
          {t('Fechar detalhe')}
        </Button>
      </div>
    </section>
  )
}

/**
 * Cenário como requisição editável do Quick Request: a URL já montada (path params e
 * query), os headers do endpoint com os overrides e o corpo do cenário, no mesmo conector e
 * ambiente. Os {{VAR}} ficam para o envio, como no cenário.
 */
function scenarioAsRequest(
  connectorId: string,
  result: ScenarioResult,
  endpoint: CatalogConnector['endpoints'][number] | undefined,
  scenario: CatalogScenario | undefined
): OpenRequest {
  const overrides = scenario?.overrides ?? {}
  let headers = overrides.headers === null ? [] : [...(endpoint?.headers ?? [])]
  for (const [name, value] of Object.entries(overrides.headers ?? {})) {
    headers = headers.filter((h) => h.name.toLowerCase() !== name.toLowerCase())
    if (value !== null) headers.push({ name, value })
  }
  const body =
    'body' in overrides
      ? overrides.body === null || overrides.body === undefined
        ? ''
        : typeof overrides.body === 'string'
          ? overrides.body
          : JSON.stringify(overrides.body, null, 2)
      : (endpoint?.body ?? '')
  return {
    method: result.request.method,
    url: result.request.url,
    headers,
    body,
    connectorId,
    environmentId: result.environmentId || null
  }
}
