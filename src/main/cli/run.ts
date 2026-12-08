import { isAbsolute, relative, resolve, sep } from 'node:path'
import type { Flow } from '@vvpost/schemas'
import type { FlowRunReport, ScenarioRunInput, ScenarioRunReport } from '@shared/ipc'
import { ConfigError } from '@vvpost/core/connectors/errors'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { accessCheckScenario } from '@vvpost/core/scenarios/access'
import { retiredJsonMessage, type LoadedWorkspace, type WorkspaceIssue } from '@vvpost/core/connectors/workspace'
import type { CoreSession } from '@vvpost/core/session'
import type { FlowCatalog } from '@vvpost/core/types'
import { plainFlows } from '@vvpost/core/flows/workspace'
import { planFlowRows, rowsOfFlow, runFlowPlan } from '@vvpost/core/flows/dependencies'
import { applyFilter, compileFilter, filterFlowRows, scenarioItem, type TestFilter, type TestItem } from '@vvpost/core/scenarios/filter'
import { t } from '../i18n'

/** Erro de uso ou de configuração antes de qualquer disparo: o CLI sai com código 2. */
export class UsageError extends Error {}

export interface RunSelection {
  /** Ids de conector cujos cenários rodam; vazio com `flows` também vazio: tudo. */
  connectors: string[]
  /** Fluxos por id ou caminho do arquivo. */
  flows: string[]
  /** Filtro de cenários, "<endpoint>" ou "<endpoint>/<cenário>", em todo conector escolhido. */
  scenarios: string[]
  /** Ambientes; "all" expande para todos. Vazio: roda sem ambiente. */
  environments: string[]
  /** Linhas do arquivo de `--data`: cada uma é uma iteração dos cenários. */
  data?: ScenarioRunInput['data']
  /** Fluxos × ambientes rodando ao mesmo tempo (`--concurrency`); padrão FLOW_CONCURRENCY. */
  concurrency?: number
  /** Grupos e testes específicos: --tag, --exclude-tag, --skip e --filter (docs/tests.md, Grupos e filtros). */
  filter?: TestFilter
}

/** Um teste que o filtro tirou (--exclude-tag, --skip) ou que depende de um tirado: não roda e não conta como falha. */
export interface ExcludedTest {
  kind: 'scenario' | 'flow'
  /** "<endpoint>/<cenário>" (com connector) ou "<fluxo>" / "<fluxo>#<caso>". */
  id: string
  connector?: string
  reason: string
  /** Quando saiu por depender de um tirado: o teste tirado. */
  dependency?: string
}

/** Fluxos rodando ao mesmo tempo no `vvpost run` sem `--concurrency`, como os cenários (4 por vez). */
export const FLOW_CONCURRENCY = 4

export interface FlowRun {
  file: string
  environmentId: string
  report: FlowRunReport
}

export interface CliRunResult {
  workspace: string
  startedAt: number
  durationMs: number
  environments: string[]
  scenarios: ScenarioRunReport[]
  flows: FlowRun[]
  /** Arquivos do workspace (conectores, ambientes, fluxos) ignorados por erro de JSON ou schema. */
  issues: WorkspaceIssue[]
  /** Testes escolhidos que o filtro tirou, com o motivo (só com --exclude-tag ou --skip). */
  excluded?: ExcludedTest[]
  canceled: boolean
}

export type RunOutcome = 'passed' | 'failed' | 'error' | 'canceled'

export interface RunSummary {
  outcome: RunOutcome
  scenarios: { passed: number; failed: number; error: number }
  /** skipped: não rodou porque um fluxo do dependsOn não passou (conta como falha no código de saída). */
  flows: { success: number; failed: number; skipped: number }
  /** Lotes ou fluxos que nem rodaram (conector com herança quebrada, fluxo inválido...). */
  configErrors: number
}

export function summarize(result: CliRunResult): RunSummary {
  const scenarios = { passed: 0, failed: 0, error: 0 }
  let configErrors = 0
  for (const r of result.scenarios) {
    scenarios.passed += r.totals.passed
    scenarios.failed += r.totals.failed
    scenarios.error += r.totals.error
    if (r.error !== undefined) configErrors++
  }
  const flows = { success: 0, failed: 0, skipped: 0 }
  for (const f of result.flows) {
    if (f.report.error !== undefined) configErrors++
    if (f.report.outcome === 'success') flows.success++
    else if (f.report.skipped) flows.skipped++
    else flows.failed++
  }
  const outcome: RunOutcome = result.canceled
    ? 'canceled'
    : configErrors
      ? 'error'
      : scenarios.failed || scenarios.error || flows.failed || flows.skipped
        ? 'failed'
        : 'passed'
  return { outcome, scenarios, flows, configErrors }
}

/** Código de saída para o CI: 0 passou, 1 teste falhou, 2 configuração ou uso, 130 interrompido. */
export function exitCode(summary: RunSummary): number {
  return { passed: 0, failed: 1, error: 2, canceled: 130 }[summary.outcome]
}

const hasScenarios = (ws: LoadedWorkspace, id: string): boolean => {
  try {
    // O gate de acesso (requiresAuth) também conta: um conector sem cenários escritos ainda roda o $sem-credencial.
    return resolveConnector(id, ws.connectors).endpoints.some((e) => e.scenarios?.length || accessCheckScenario(e))
  } catch (err) {
    // Herança quebrada: entra no lote para o relatório mostrar o erro.
    if (err instanceof ConfigError) return true
    throw err
  }
}

/** Um lote de cenários do plano: o conector e o recorte (sem recorte, todos os cenários dele). */
export interface ScenarioJob {
  connectorId: string
  endpointIds?: string[]
  scenarioKeys?: string[]
  /** Quantos cenários o lote escolhe (com o gate de acesso); undefined: o conector não resolve. */
  count?: number
}

/** O que o `vvpost run` vai rodar, sem rodar nada: o mesmo plano conta os testes de um perfil. */
export interface TestPlan {
  environments: string[]
  scenarios: ScenarioJob[]
  flowPlan: ReturnType<typeof planFlowRows>
  /** Arquivo de cada fluxo do catálogo, pelo id. */
  flowFiles: Map<string, string>
  excluded: ExcludedTest[]
  issues: WorkspaceIssue[]
}

/**
 * Escolhe os lotes de cenários e os fluxos da seleção. Erro de uso (ambiente, conector ou fluxo que
 * não existe, filtro que não escolhe nada) sai como UsageError, antes de qualquer requisição.
 */
export function planTests(ws: LoadedWorkspace, catalog: FlowCatalog, selection: RunSelection): TestPlan {
  // O que falta pode estar num arquivo em JSON, que o VVPost não abre mais: a mensagem aponta a conversão.
  const notFound = (message: string) =>
    new UsageError(ws.retiredJson?.length ? `${message}. ${retiredJsonMessage(ws.retiredJson.length)}` : message)
  const environments = selection.environments.includes('all') ? [...ws.environments.keys()] : selection.environments
  for (const id of environments) {
    if (!ws.environments.has(id)) {
      throw notFound(t('ambiente "{id}" não existe no workspace ({available})', { id, available: list(ws.environments.keys()) }))
    }
  }
  if (selection.environments.includes('all') && environments.length === 0) {
    throw new UsageError(t('--env all: o workspace não tem ambientes em environments/'))
  }

  const everything = selection.connectors.length === 0 && selection.flows.length === 0
  for (const id of selection.connectors) {
    if (!ws.connectors.has(id)) throw notFound(t('conector "{id}" não existe no workspace ({available})', { id, available: list(ws.connectors.keys()) }))
  }
  const connectorIds = everything ? [...ws.connectors.keys()].filter((id) => hasScenarios(ws, id)).sort() : selection.connectors

  const flows: { file: string; flow: Flow }[] = []
  // Sem filtros, os fluxos comuns: os de requisição rodam pelos cenários do endpoint que eles são.
  if (everything) flows.push(...plainFlows(catalog, ws.flowSources))
  for (const ref of selection.flows) {
    const found = catalog.flows.find((f) => f.flow.id === ref || f.file === workspacePath(ws.dir, ref))
    if (!found) {
      const invalid = catalog.issues.find((i) => i.file === workspacePath(ws.dir, ref))
      if (invalid) throw new UsageError(t('fluxo {file} é inválido: {message}', { file: invalid.file, message: invalid.message }))
      throw notFound(t('fluxo "{id}" não existe no workspace ({available})', { id: ref, available: list(catalog.flows.map((f) => f.flow.id)) }))
    }
    if (!flows.includes(found)) flows.push(found)
  }
  if (connectorIds.length === 0 && flows.length === 0) {
    throw new UsageError(t('nada para rodar: o workspace não tem cenários de teste nem fluxos'))
  }

  const excluded: ExcludedTest[] = []
  const filter = compileFilter(selection.filter)
  const filtering = filter.chooses || filter.removes
  // Com filtro, quantos testes ele escolheu (rodando ou tirados): nenhum é erro de uso (tag com erro de digitação no CI).
  let matched = 0
  const filters = selection.scenarios
  const jobs: ScenarioJob[] = []

  for (const connectorId of connectorIds) {
    let endpointIds: string[] | undefined
    let scenarioKeys: string[] | undefined
    if (filters.length) {
      endpointIds = filters.filter((f) => !f.includes('/'))
      scenarioKeys = filters.filter((f) => f.includes('/'))
      // Os dois filtros juntos são "ou": um cenário pedido pelo nome não é excluído pelo filtro de endpoint.
      if (endpointIds.length && scenarioKeys.length) {
        scenarioKeys = [...scenarioKeys, ...expandEndpoints(ws, connectorId, endpointIds)]
        endpointIds = undefined
      } else if (!endpointIds.length) endpointIds = undefined
      else scenarioKeys = undefined
    }
    if (filtering) {
      const picked = filterScenarios(ws, connectorId, filter, endpointIds, scenarioKeys)
      if (picked) {
        matched += picked.chosen.length + picked.excluded.length
        excluded.push(...picked.excluded.map((e) => ({ kind: 'scenario' as const, connector: connectorId, ...e })))
        if (!picked.chosen.length) continue
        endpointIds = undefined
        scenarioKeys = picked.chosen
      }
    }
    const count = countScenarios(ws, connectorId, endpointIds, scenarioKeys)
    jobs.push({ connectorId, ...(endpointIds && { endpointIds }), ...(scenarioKeys && { scenarioKeys }), ...(count !== undefined && { count }) })
  }
  if (filters.length && connectorIds.length && jobs.every((j) => j.count === 0) && !matched) {
    throw new UsageError(t('nenhum cenário corresponde a --scenario {filters}', { filters: filters.join(', ') }))
  }

  // Cada fluxo (um por caso, num fluxo com casos) em cada ambiente é um trabalho; cada um roda depois
  // dos fluxos do dependsOn dele (que entram mesmo fora do filtro).
  const flowCatalog = plainFlows(catalog, ws.flowSources).map((f) => f.flow)
  let rows = flows.flatMap(({ flow }) => rowsOfFlow(flow))
  if (filtering) {
    const picked = filterFlowRows(rows, flowCatalog, filter)
    matched += picked.chosen.length + picked.excluded.length
    excluded.push(...picked.excluded.map((e) => ({ kind: 'flow' as const, ...e })))
    rows = picked.chosen
    if (filter.chooses && !matched) {
      throw new UsageError(t('nenhum teste corresponde ao filtro ({filter})', { filter: describeFilter(selection.filter!) }))
    }
  }
  return {
    environments,
    scenarios: jobs,
    flowPlan: planFlowRows(rows, flowCatalog),
    flowFiles: new Map(catalog.flows.map((f) => [f.flow.id, f.file])),
    excluded,
    issues: [...ws.issues, ...catalog.issues]
  }
}

/** Quantos testes o plano roda em cada ambiente: cenários (sem as iterações da massa) e fluxos (um por caso). */
export function planSize(plan: TestPlan): { scenarios: number; flows: number; excluded: number } {
  return {
    scenarios: plan.scenarios.reduce((n, j) => n + (j.count ?? 0), 0),
    flows: plan.flowPlan.rows.length,
    excluded: plan.excluded.length
  }
}

/**
 * `vvpost run`: escolhe os lotes de cenários e os fluxos, roda tudo pelo motor e
 * devolve os relatórios como o app os mostra. Sem filtros, roda os cenários de todo
 * conector que tem cenários e todo fluxo do workspace.
 */
export async function runWorkspace(core: CoreSession, selection: RunSelection, signal?: AbortSignal): Promise<CliRunResult> {
  const startedAt = Date.now()
  const start = performance.now()
  const ws = await core.load()
  const catalog = await core.loadFlows()
  const plan = planTests(ws, catalog, selection)
  const envIds = plan.environments.length ? plan.environments : ['']

  const result: CliRunResult = {
    workspace: ws.dir,
    startedAt,
    durationMs: 0,
    environments: plan.environments,
    scenarios: [],
    flows: [],
    issues: plan.issues,
    canceled: false
  }

  const { destinationGate } = await import('../project/destinations')
  for (const job of plan.scenarios) {
    if (signal?.aborted) break
    // A chave do cofre só vai para os destinos aprovados: um baseUrl trocado no disco não roda.
    const offTarget = await destinationGate(ws, job.connectorId, plan.environments)
    if (offTarget) {
      result.scenarios.push({ runId: `cli:${job.connectorId}`, connectorId: job.connectorId, startedAt: Date.now(), durationMs: 0, results: [], totals: { passed: 0, failed: 0, error: 0 }, canceled: false, error: offTarget })
      continue
    }
    const report = await core.runScenarios(
      {
        runId: `cli:${job.connectorId}`,
        connectorId: job.connectorId,
        environmentIds: envIds,
        ...(selection.data && { data: selection.data }),
        ...(job.endpointIds && { endpointIds: job.endpointIds }),
        ...(job.scenarioKeys && { scenarioKeys: job.scenarioKeys })
      },
      ws,
      signal
    )
    // Um conector sem nenhum cenário depois do filtro não entra no relatório.
    if (report.results.length || report.error !== undefined) result.scenarios.push(report)
  }

  // N fluxos rodam ao mesmo tempo e o relatório sai na ordem de dependência. Fluxos com nó webhook
  // rodam um de cada vez, no fim: dois esperando ao mesmo tempo pegariam o mesmo evento
  // (docs/flows.md, Ordem entre fluxos).
  const fileOf = plan.flowFiles
  for (const { row, error } of plan.flowPlan.errors) {
    for (const environmentId of envIds) {
      result.flows.push({
        file: fileOf.get(row.flow.id) ?? '',
        environmentId,
        report: { runId: '', flowId: row.flow.id, startedAt: Date.now(), durationMs: 0, results: [], outcome: 'failed', error, ...(row.case && { case: { id: row.case.id, name: row.case.name, failures: [] } }) }
      })
    }
  }
  const runs = await runFlowPlan({
    plan: plan.flowPlan,
    environmentIds: envIds,
    concurrency: selection.concurrency ?? FLOW_CONCURRENCY,
    stopped: () => !!signal?.aborted,
    run: async ({ row, environmentId }) => {
      if (signal?.aborted) return undefined
      const caseId = row.case?.id
      const runId = `cli:${row.flow.id}${caseId ? `#${caseId}` : ''}:${environmentId}`
      return core.runFlow({ runId, flow: row.flow, environmentId, ...(caseId !== undefined && { caseId }) }, ws, { ...(signal && { signal }) })
    }
  })
  for (const { job, report } of runs) result.flows.push({ file: fileOf.get(job.row.flow.id) ?? '', environmentId: job.environmentId, report })

  if (plan.excluded.length) result.excluded = plan.excluded
  result.canceled = !!signal?.aborted
  result.durationMs = Math.round(performance.now() - start)
  return result
}

/** Quantos cenários (com o gate de acesso) um lote escolhe; undefined se o conector não resolve. */
function countScenarios(ws: LoadedWorkspace, connectorId: string, endpointIds?: string[], scenarioKeys?: string[]): number | undefined {
  let endpoints
  try {
    endpoints = resolveConnector(connectorId, ws.connectors).endpoints
  } catch {
    return undefined
  }
  const byEndpoint = endpointIds && new Set(endpointIds)
  const byKey = scenarioKeys && new Set(scenarioKeys)
  let n = 0
  for (const e of endpoints) {
    if (byEndpoint && !byEndpoint.has(e.id)) continue
    for (const s of [...(e.scenarios ?? []), accessCheckScenario(e)]) if (s && (!byKey || byKey.has(`${e.id}/${s.id}`))) n++
  }
  return n
}

/**
 * Os cenários de um conector que o filtro escolhe ("<endpoint>/<cenário>"), dentro do --scenario,
 * e os tirados com o motivo. undefined: o conector não resolve (o motor mostra o erro).
 */
function filterScenarios(ws: LoadedWorkspace, connectorId: string, filter: ReturnType<typeof compileFilter>, endpointIds?: string[], scenarioKeys?: string[]) {
  let endpoints
  try {
    endpoints = resolveConnector(connectorId, ws.connectors).endpoints
  } catch {
    return undefined
  }
  const items = new Map<string, TestItem>()
  const deps = new Map<string, readonly string[]>()
  for (const e of endpoints) {
    for (const s of [...(e.scenarios ?? []), accessCheckScenario(e)]) {
      if (!s) continue
      const key = `${e.id}/${s.id}`
      items.set(key, scenarioItem(connectorId, e.id, s))
      deps.set(key, s.dependsOn ?? [])
    }
  }
  const byEndpoint = endpointIds && new Set(endpointIds)
  const byKey = scenarioKeys && new Set(scenarioKeys)
  return applyFilter(items, (id) => deps.get(id) ?? [], filter, (id) => (!byEndpoint || byEndpoint.has(id.slice(0, id.indexOf('/')))) && (!byKey || byKey.has(id)))
}

/** O filtro como foi pedido, para a mensagem de erro. */
export function describeFilter(f: TestFilter): string {
  return [
    ...(f.tags ?? []).map((x) => `--tag ${x}`),
    ...(f.excludeTags ?? []).map((x) => `--exclude-tag ${x}`),
    ...(f.skip ?? []).map((x) => `--skip ${x}`),
    ...(f.expression ? [`--filter "${f.expression}"`] : [])
  ].join(' ')
}

function expandEndpoints(ws: LoadedWorkspace, connectorId: string, endpointIds: string[]): string[] {
  try {
    const wanted = new Set(endpointIds)
    return resolveConnector(connectorId, ws.connectors)
      .endpoints.filter((e) => wanted.has(e.id))
      .flatMap((e) => [...(e.scenarios ?? []), accessCheckScenario(e)].flatMap((s) => (s ? [`${e.id}/${s.id}`] : [])))
  } catch {
    return []
  }
}

/** Caminho como o catálogo guarda (relativo ao workspace, com "/"), aceitando relativo à pasta atual ou absoluto. */
function workspacePath(dir: string, ref: string): string {
  const abs = isAbsolute(ref) ? ref : resolve(ref)
  const rel = relative(dir, abs)
  // Em outro drive (Windows), relative() devolve o caminho absoluto.
  return (rel.startsWith('..') || isAbsolute(rel) ? ref : rel).split(sep).join('/')
}

const list = (ids: Iterable<string>): string => {
  const all = [...ids]
  return all.length ? t('disponíveis: {ids}', { ids: all.join(', ') }) : t('nenhum no workspace')
}
