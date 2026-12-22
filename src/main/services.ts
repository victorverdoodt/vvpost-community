import { LOG_PROTOCOLS, type LogCommand, type LogView } from '@shared/live-logs'
import { LiveLog, liveLogs, correlateLogs } from './live-logs'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { app, clipboard, dialog, net, shell, type BrowserWindow, type OpenDialogOptions, type SaveDialogOptions } from 'electron'
import { featureDenial } from '@vvpost/core/policy/features'
import { enterprisePolicy, refreshIdentity } from './identity'
import {
  PROJECT_EDIT_OPS,
  type BodyValidation,
  type ConflictFile,
  type ConflictResolution,
  type Connector,
  type CatalogConnector,
  type ConnectorCatalog,
  type ConnectorSource,
  type SharedSchemaSource,
  type AiReviewDiff,
  type AiReviewItem,
  type ConnectorRegistry,
  type DiagramFixReport,
  type LintReport,
  type DataFile,
  type ProfileView,
  type DocScope,
  type DocsCompileResult,
  type DocsConfig,
  type DocsDraft,
  type DocsProjectState,
  type BackendApplyResult,
  type BackendOverview,
  type ContractImportResult,
  type DocsSaveResult,
  type RunReportExportFormat,
  type RunReportSource,
  type DocsTemplateInput,
  type DiagramCatalog,
  type DiagramSaveInput,
  type DocsFileList,
  type MarkdownSaveInput,
  type DocTemplateSummary,
  type FileDiff,
  type GeneratedDocs,
  type Flow,
  type FlowCatalog,
  type FlowRunEvent,
  type FlowRunInput,
  type FlowRunReport,
  type GitCommitOutcome,
  type GitSyncAction,
  type HistoryQuery,
  type HistoryReplayResult,
  type HistoryRunDetail,
  type HistoryRunSummary,
  type HistorySettings,
  type HistoryStats,
  type HistoryRunComparison,
  type HistoryTimelinePoint,
  type HttpRequestInput,
  type HttpSettings,
  type CookieEntry,
  type PluginRequestInput,
  type PluginPageRequestInput,
  type PluginPageCallInput,
  type PluginPageRepoInput,
  type PluginPageFindingsInput,
  type PluginPageContainersInput,
  type PluginPageSecretsInput,
  type PluginPageEntry,
  type PluginExplorerSection,
  type PluginChatInfo,
  type PluginChatThread,
  type PluginChatView,
  type PluginChatInput,
  type PluginDocsSection,
  type PluginMenuInfo,
  type PluginStatusItem,
  type HistoryOriginInfo,
  type HistoryOriginSync,
  type EndpointHistory,
  type PluginMenuInput,
  type PluginNativeOutcome,
  type PluginReview,
  type PluginReviewActionInput,
  type PluginPageResponse,
  type DatabaseExportInput,
  type DatabaseExportResult,
  type HttpResult,
  type McpServerState,
  type SearchIndexState,
  type AppSearchResult,
  type CodeSyncResult,
  type ReadinessReport,
  type ConnectRepoResult,
  type MockServerState,
  type RealtimeEvent,
  type RealtimeOpenInput,
  type PluginCatalog,
  type PluginSettingsView,
  type PluginInstallPreview,
  type PluginRegistryListing,
  type PluginCatalogListing,
  type PluginCatalogReadme,
  type PluginCatalogStep,
  type ExportOptions,
  type ExportPreview,
  type ExportSaveResult,
  type ResponseSaveInput,
  type ResponseSaveResult,
  type ExportSelection,
  type ExportFormat,
  type ImportPlanInput,
  type PostmanImportPreview,
  type PostmanWriteResult,
  type RemoteRun,
  type RemoteRunPoll,
  type RemoteRunPreview,
  type RemoteRunSelection,
  type RemoteRunTarget,
  type ScenarioRunInput,
  type ScenarioRunReport,
  type SecretEngineState,
  type SecretInventory,
  type GeneratedSecretInfo,
  type SensitiveInventory,
  type ProjectEdit,
  type ProjectMigration,
  type ObkMigrationResult,
  type ProjectTemplate,
  type WebhookChangeEvent,
  type WebhookEventSummary,
  type WebhookServerState,
  type WebhookTunnelState,
  type DemoProjectOpened,
  type WorkspaceInfo,
  type WorkspaceResult,
  type WorkspaceFilesChange,
  type WorkspaceState,
  type ArchiveExportPreview,
  type ArchiveExportSaveResult,
  type ArchiveImportChoice,
  type ArchiveImportPreview,
  type ArchiveImportResult,
  type ArchiveKind,
  type PublishApplied,
  type PublishApproval,
  type PublishPlan,
  type PublishPrepared,
  type PublisherSession,
  type PublishTargetsState,
  type McpActivityEvent,
  type CertificationView
} from '@shared/ipc'
import type { AuthEngine, LoadedWorkspace } from '@vvpost/core/connectors'
import { pluginLocations } from '@vvpost/core/paths'
import { setPluginDocFolders } from '@vvpost/core/docs/plugin-folders'
import { setPluginDocTypes } from '@vvpost/core/docs/doc-types'
import type { HttpDispatcher } from '@vvpost/core/http/dispatcher'
import type { HistoryStore, NewHistoryRun } from './history/store'
import type { ExchangeRecorder, RecordedExchange, RecorderLimits } from '@vvpost/core/recorder'
import type { SecretSanitizer } from '@vvpost/core/sanitizer'
import type { PiiMasker } from '@vvpost/core/pii'
import type { FlowPluginRunner, PluginManager } from '@vvpost/core/plugins'
import type { PluginCommandEntry } from '@vvpost/core/plugins/commands'
import type { ImportTarget, PreparedImport } from './importers'
import type { RunningAppMcp } from './mcp/app'
import { setSharedConnectors } from '@vvpost/core/connectors/shared'
import { auditHost, recordActivity, sharedConnectors } from './enterprise/control-plane'
import { readOrganization } from './enterprise/organization'
import { loadEnterpriseModule, type OrganizationRef } from './secret-engine/backend'
import type { RunningEngine } from './secret-engine/server'
import type { RunningWebhookServer } from './webhooks/server'
import type { WebhookEvent } from '@vvpost/core/types'
import type { ExecutionProfile, SecretsEngineMode } from '@vvpost/schemas'
import type { ProjectOp } from './project/ops'
import { watchWorkspace, type WorkspaceWatcher } from './workspace/watch'
import type { ExternalEdit } from './workspace/external-edits'
import { locale, t } from './i18n'

/** OAuth2 authorization_code: o login do provedor abre no navegador do sistema (o motor só aceita http e https). */
const AUTH_HOOKS = { openBrowser: (url: string) => shell.openExternal(url) }

/**
 * Dispatcher HTTP (undici) e histórico (Kysely + SQLite) são chunks separados,
 * carregados via import() no primeiro uso de cada um, fora do caminho do cold
 * start. Abrir o histórico não carrega o undici, e vice-versa.
 */
let http: Promise<HttpDispatcher> | null = null
let history: Promise<HistoryStore> | null = null

const getHttp = () =>
  (http ??= Promise.all([import('@vvpost/core/http/dispatcher'), import('./http-settings')]).then(async ([m, settings]) =>
    m.createHttpDispatcher({}, await settings.httpClientConfig())
  ))
const getHttpSettingsModule = () => import('./http-settings')
const getHistory = () =>
  (history ??= import('./history/store').then(async (m) => {
    const store = await m.openHistoryStore(join(app.getPath('userData'), 'vvpost.db'))
    recordLimits = limitsFor(store.settings())
    return store
  }))
/** O gravador só guarda o que o histórico vai gravar; até o banco abrir, o padrão (256 KB). */
let recordLimits: RecorderLimits = { enabled: true, maxBody: 256 * 1024 }
const limitsFor = (s: HistorySettings): RecorderLimits => ({
  enabled: Object.values(s.levels).some((level) => level !== 'off'),
  maxBody: s.maxBodyKB * 1024
})
const getRecord = () => import('./history/record')

/**
 * Histórico rico: todo disparo do app passa por um sanitizer que aprende as
 * credenciais vistas (segredos do workspace, tokens dos fluxos de auth) e por um gravador
 * que guarda, por id, o modelo da requisição, o que foi para a rede e a resposta. Quem
 * dispara tira as suas requisições do gravador ao terminar e grava a execução no nível
 * configurado para a origem.
 */
interface Traced {
  http: HttpDispatcher
  recorder: ExchangeRecorder<HttpDispatcher>
  sanitizer: SecretSanitizer
}
let traced: Promise<Traced> | null = null
const getTraced = () =>
  (traced ??= Promise.all([
    getHttp(),
    import('@vvpost/core/sanitizer'),
    import('@vvpost/core/recorder'),
    getProtect()
  ]).then(([base, { createSecretSanitizer }, { createExchangeRecorder }, { protectWorkspace }]) => {
    const sanitizer = createSecretSanitizer()
    if (catalog) protectWorkspace(sanitizer, catalog)
    const recorder = createExchangeRecorder(sanitizer.track(base, { remember: 0 }), () => recordLimits)
    return { http: recorder.http, recorder, sanitizer }
  }))
const getProtect = () => import('@vvpost/core/protect')

/** O histórico não pode derrubar quem disparou: uma falha de disco só vai para o log. */
async function saveRun(run: NewHistoryRun, sanitizer: SecretSanitizer): Promise<number | null> {
  try {
    const pii = await peopleView()
    return await (await getHistory()).addRun(run, { sanitizer, ...(pii && { pii }) })
  } catch (err) {
    console.error('Falha ao gravar histórico:', err)
    return null
  }
}

/**
 * Conectores e auth headless: outro chunk sob demanda. Os arquivos do
 * workspace aberto ficam em memória como foram lidos por último; o Quick Request
 * pede para reler ao ganhar foco, e toda operação do Git Workspace descarta a cópia.
 */
let connectors: Promise<typeof import('@vvpost/core/connectors')> | null = null
let auth: AuthEngine | null = null
let catalog: LoadedWorkspace | null = null
const getConnectors = () => (connectors ??= import('@vvpost/core/connectors'))
// Catálogo centralizado (módulo Enterprise): os conectores corporativos entram em todo
// loadWorkspace como somente leitura. Sem módulo, a lista é vazia.
setSharedConnectors(() => sharedConnectors())
/** Fase de auth das requisições em andamento, para o cancelamento alcançar também o login/OAuth2. */
const authPhase = new Map<string, AbortController>()

/**
 * Uma leitura do workspace em andamento. Pedidos "fresh" que chegam logo depois que ela começou (a janela
 * voltou ao foco e cada módulo aberto relê o catálogo ao mesmo tempo) esperam essa mesma leitura em vez de
 * abrir outra: num workspace grande, cada leitura paralela segurava a sua cópia de todos os arquivos e o
 * main process passava de 400 MB a cada foco.
 */
let catalogLoad: { dir: string; generation: number; startedAt: number; promise: Promise<LoadedWorkspace> } | null = null
/** Muda a cada invalidação: uma leitura que começou antes de uma escrita nunca atende quem pediu depois dela. */
let catalogGeneration = 0
/** Até quanto tempo depois do início uma leitura atende um pedido novo de catálogo fresco. */
const CATALOG_COALESCE_MS = 250

/** O catálogo em memória ficou velho (o app ou outro processo gravou no workspace). */
function invalidateCatalog(): void {
  catalog = null
  catalogGeneration++
}

async function loadCatalog({ fresh = false } = {}): Promise<LoadedWorkspace> {
  const dir = await currentWorkspaceDir()
  if (!dir) throw new Error(t('Nenhum workspace aberto. Abra a pasta do workspace no Quick Request.'))
  if (!fresh && catalog?.dir === dir) return catalog
  const pending = catalogLoad
  if (
    pending?.dir === dir &&
    pending.generation === catalogGeneration &&
    (!fresh || Date.now() - pending.startedAt <= CATALOG_COALESCE_MS)
  )
    return pending.promise
  const generation = catalogGeneration
  const promise = getConnectors().then((m) => m.loadWorkspace(dir))
  catalogLoad = { dir, generation, startedAt: Date.now(), promise }
  try {
    const loaded = await promise
    // Uma invalidação no meio da leitura (ou outra pasta) não deixa o resultado velho no cache.
    if (generation === catalogGeneration && (await currentWorkspaceDir()) === dir) catalog = loaded
    return withProtection(loaded)
  } finally {
    if (catalogLoad?.promise === promise) catalogLoad = null
  }
}

function withProtection(loaded: LoadedWorkspace): LoadedWorkspace {
  // O sanitizer do histórico conhece os segredos de todo workspace que o app leu (se ainda não
  // existe, nasce com o catálogo atual: ler o workspace não carrega o undici).
  if (traced) void Promise.all([traced, getProtect()]).then(([tt, { protectWorkspace }]) => protectWorkspace(tt.sanitizer, loaded))
  return loaded
}

/**
 * Fluxo de preparação do Quick Request: roda o fluxo salvo no disco pelo
 * mesmo dispatcher e cache de tokens, sem entrar no histórico como execução à parte (as
 * requisições dele saem do gravador aqui); a requisição lê a saída pelos $nodes.
 */
async function prepare(input: HttpRequestInput, ws: LoadedWorkspace, tt: Traced, engine: AuthEngine, signal: AbortSignal) {
  const [flows, core, { prepareRequest }] = await Promise.all([getFlows(), getCore(), import('@vvpost/core/flows/prepare')])
  const flow = input.prepareFlow ?? (await flows.loadFlows(ws.dir)).flows.find((f) => f.flow.id === input.prepareFlowId)?.flow
  const runId = `prepare:${input.id}`
  try {
    return await prepareRequest(input, flow, (f) =>
      core.runFlowWith({ runId, flow: f, ...(input.environmentId && { environmentId: input.environmentId }) }, ws, {
        auth: engine,
        http: tt.http,
        signal,
        plugins: async () => (await getPlugins()).runner()
      })
    )
  } finally {
    tt.recorder.take(runId)
  }
}

/**
 * Variáveis que os scripts da requisição definiram (vv.variables.set), por ambiente: valem para
 * as próximas requisições até o app fechar. Só em memória; nunca vão para um arquivo.
 */
const scriptVariables = new Map<string, Record<string, string>>()

/**
 * Envia pela herança e auth headless; com scripts (da requisição, do endpoint ou do conector), pelo
 * fluxo script → requisição → script no motor do Flow Studio (fase 13).
 */
async function send(
  input: HttpRequestInput,
  ws: LoadedWorkspace,
  ctx: import('@vvpost/core/connectors/headless').HeadlessContext & { http: Pick<HttpDispatcher, 'send' | 'cancel'> },
  options: import('@vvpost/core/connectors/headless').HeadlessOptions
): Promise<HttpResult> {
  const scripts = await import('@vvpost/core/flows/scripted-send')
  if (!scripts.stepsFor(input, ws).length) return (await getConnectors()).sendHeadless(input, ctx, options)
  const key = input.environmentId ?? ''
  const result = await scripts.sendWithScripts(
    input,
    { ...ctx, plugins: await (await getPlugins()).runner(), variables: scriptVariables.get(key) ?? {} },
    options
  )
  if (result?.scripts && Object.keys(result.scripts.variables).length) {
    scriptVariables.set(key, { ...scriptVariables.get(key), ...result.scripts.variables })
  }
  return result ?? (await getConnectors()).sendHeadless(input, ctx, options)
}

/** O fluxo que roda por trás de uma requisição com scripts, para abrir no Flow Studio ("Ver como fluxo"). */
export async function requestScriptFlow(input: HttpRequestInput): Promise<WorkspaceResult<Flow>> {
  try {
    const ws = (await currentWorkspaceDir()) ? await loadCatalog() : (await getCore()).emptyWorkspace()
    const { requestScriptFlow: build } = await import('@vvpost/core/flows/scripted-send')
    return { ok: true, value: build(input, ws) }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

/** Dispara pelo gravador: com conector, ambiente ou preparação, pela herança e auth headless. */
async function dispatch(
  input: HttpRequestInput,
  options: import('@vvpost/core/connectors/headless').HeadlessOptions = {}
): Promise<{ result: HttpResult; traced: Traced }> {
  const tt = await getTraced()
  let result: HttpResult
  if (input.connectorId || input.environmentId || input.prepareFlowId || input.prepareFlow || input.scripts?.pre?.trim() || input.scripts?.post?.trim()) {
    const controller = new AbortController()
    authPhase.set(input.id, controller)
    try {
      const mod = await getConnectors()
      // Só scripts, sem conector nem ambiente: roda mesmo sem workspace aberto.
      const ws = (await currentWorkspaceDir()) || input.connectorId || input.environmentId || input.prepareFlowId || input.prepareFlow
        ? await loadCatalog().catch((err: Error) => err)
        : (await getCore()).emptyWorkspace()
      const ctx = () => ({
        workspace: ws as LoadedWorkspace,
        auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)),
        http: tt.http,
        signal: controller.signal
      })
      if (ws instanceof Error) {
        result = { ok: false, error: { code: 'CONFIG_ERROR', message: ws.message }, timings: { totalMs: 0 } }
      } else if (input.prepareFlowId || input.prepareFlow) {
        const prepared = await prepare(input, ws, tt, ctx().auth, controller.signal)
        result = prepared.ok
          ? { ...(await send(prepared.input, ws, ctx(), { ...options, extra: { ...options.extra, ...prepared.extra } })), prepare: prepared.prepare }
          : prepared.result
      } else {
        result = await send(input, ws, ctx(), options)
      }
    } finally {
      authPhase.delete(input.id)
    }
  } else {
    result = await tt.http.send(input)
  }
  recordActivity({
    at: new Date().toISOString(),
    kind: 'request',
    method: input.method,
    host: input.connectorId ? null : auditHost(input.url),
    connectorId: input.connectorId ?? null,
    environmentId: input.environmentId ?? null,
    status: result.ok ? result.response.status : null,
    errorCode: result.ok ? null : result.error.code,
    durationMs: result.ok ? result.response.timings.totalMs : result.timings.totalMs
  })
  return { result, traced: tt }
}

/** Endpoint público sem o pedido da auth: vai sem credencial (o histórico grava assim, e Reproduzir repete). */
async function publicEndpoint(input: HttpRequestInput): Promise<boolean> {
  if (input.withAuth || !input.connectorId || !input.endpointId) return false
  const ws = await loadCatalog().catch(() => null)
  return !!ws && (await getConnectors()).anonymousRequest(input, ws)
}

/**
 * Com preparação, o histórico guarda a requisição como digitada (com os {{ $nodes... }}) e o
 * fluxo, não os valores do fluxo daquela vez: reproduzir roda a preparação de novo.
 */
function withPrepareTemplate(input: HttpRequestInput, recorded: RecordedExchange[]): RecordedExchange[] {
  if (!input.prepareFlowId && !input.prepareFlow) return recorded
  return recorded.map((x) => ({ ...x, trace: { template: input } }))
}

export async function sendRequest(input: HttpRequestInput): Promise<HttpResult> {
  const { result, traced: tt } = await dispatch(input, (await publicEndpoint(input)) ? { anonymous: true } : {})
  // Com scripts, a requisição é o nó Requisicao do fluxo (<id>:request), e o histórico guarda a
  // requisição como digitada, com os scripts: reproduzir roda os scripts de novo.
  const taken = tt.recorder.take(input.id)
  const main = taken.find((x) => x.id === input.id || x.id === `${input.id}:request`)
  const [recorded] = withPrepareTemplate(input, main ? [result.scripts ? { ...main, trace: { template: input } } : main] : [])
  // É aguardado para que o renderer já encontre a entrada ao recarregar a lista.
  await saveRun((await getRecord()).requestRun(input, result, recorded), tt.sanitizer)
  // A requisição enviada, ao lado da resposta: o Quick Request distingue o
  // modelo editável do que foi para a rede. Mascarada como no histórico.
  if (!recorded) return result
  const { method, url, headers } = recorded.sent
  return { ...result, sent: tt.sanitizer.sanitize({ method, url, headers }) }
}

/**
 * Protocolo de plugin no Quick Request (gRPC, Kafka...): o adapter roda pelo mesmo caminho do
 * nó de plugin, com o conector e o ambiente escolhidos; cancelar é o mesmo `cancelRequest`.
 * As requisições que o plugin fizer pelo host não vão para o histórico.
 */
export async function sendPluginRequest(input: PluginRequestInput): Promise<HttpResult> {
  const controller = new AbortController()
  authPhase.set(input.id, controller)
  try {
    const [tt, mod, core, plugins, { runAdapterRequest }] = await Promise.all([
      getTraced(),
      getConnectors(),
      getCore(),
      getPlugins(),
      import('@vvpost/core/flows/adapter-request')
    ])
    const ws = (await currentWorkspaceDir()) ? await loadCatalog().catch((err: Error) => err) : core.emptyWorkspace()
    if (ws instanceof Error) return { ok: false, error: { code: 'CONFIG_ERROR', message: ws.message }, timings: { totalMs: 0 } }
    try {
      return await runAdapterRequest(
        {
          id: String(input.id),
          adapter: String(input.adapter),
          ...(input.config && typeof input.config === 'object' && { config: input.config }),
          ...(input.connectorId && { connectorId: input.connectorId }),
          ...(input.environmentId && { environmentId: input.environmentId }),
          ...(typeof input.timeoutMs === 'number' && { timeoutMs: input.timeoutMs }),
          ...(typeof input.query === 'string' && input.query && { query: input.query })
        },
        { workspace: ws, auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)), http: tt.http, plugins: await queryRunner(String(input.adapter), plugins), signal: controller.signal }
      )
    } finally {
      tt.recorder.take(input.id)
    }
  } finally {
    authPhase.delete(input.id)
  }
}

/**
 * Exportação do editor de consultas: pergunta onde salvar e grava o resultado inteiro, lote a lote
 * (database/export-query.ts). O driver oficial antigo sobe para a versão que exporta aos poucos.
 */
export async function exportDatabaseQuery(
  win: BrowserWindow | null,
  input: DatabaseExportInput,
  onProgress: (progress: { id: string; rows: number }) => void
): Promise<WorkspaceResult<DatabaseExportResult | null>> {
  return attempt(async () => {
    const [{ EXPORT_EXTENSIONS, isExportFormat }, { exportQuery }, { driverRunner }] = await Promise.all([
      import('@vvpost/core/database/export'),
      import('@vvpost/core/database/export-query'),
      import('./database-call')
    ])
    if (!isExportFormat(input.format)) throw new Error(t('formato de exportação desconhecido: {format}', { format: String(input.format) }))
    const ext = EXPORT_EXTENSIONS[input.format]
    const base = (input.name || 'resultado').replace(/[\\/:*?"<>|]+/g, '-').trim() || 'resultado'
    const options: SaveDialogOptions = {
      title: t('Exportar o resultado'),
      buttonLabel: t('Exportar'),
      defaultPath: join(app.getPath('documents'), `${base}.${ext}`),
      filters: [{ name: input.format.toUpperCase(), extensions: [ext] }]
    }
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return null
    const file = picked.filePath
    const controller = new AbortController()
    authPhase.set(input.id, controller)
    try {
      const [tt, mod, plugins] = await Promise.all([getTraced(), getConnectors(), getPlugins()])
      const ws = await loadCatalog()
      const runner = await driverRunner(plugins, String(input.adapter), {
        stagingDir: join(app.getPath('temp'), 'vvpost-drivers'),
        ...(await places()),
        requireLatest: true,
        signal: controller.signal
      })
      const people = await peopleView()
      const { createWriteStream } = await import('node:fs')
      const out = createWriteStream(file)
      const closed = new Promise<void>((ok, ko) => {
        out.once('finish', ok)
        out.once('error', ko)
      })
      let last = 0
      const result = await exportQuery(
        {
          id: String(input.id),
          adapter: String(input.adapter),
          connectorId: String(input.connectorId),
          ...(input.environmentId && { environmentId: input.environmentId }),
          ...(typeof input.query === 'string' && input.query && { query: input.query }),
          config: input.config
        },
        { workspace: ws, auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)), http: tt.http, plugins: runner, signal: controller.signal },
        {
          format: input.format,
          out,
          ...(input.table && { table: input.table }),
          ...(input.delimiter && { delimiter: input.delimiter }),
          ...(input.bom && { bom: true }),
          // Com a máscara para pessoas (política Enterprise), o arquivo sai como a grade mostra.
          ...(people && { transform: (rows: unknown[][]) => people.sanitize(rows) }),
          onProgress: (rows) => {
            // No máximo umas dez notícias por segundo para a tela.
            if (Date.now() - last < 100) return
            last = Date.now()
            onProgress({ id: input.id, rows })
          }
        }
      )
      out.end()
      await closed
      tt.recorder.take(input.id)
      if (!result.ok) throw new Error(`[${result.error.code}] ${result.error.message}${result.rows ? ` (${t('{n} linha ficou no arquivo', { n: result.rows, plural: '{n} linhas ficaram no arquivo' })})` : ''}`)
      onProgress({ id: input.id, rows: result.rows })
      return { file, rows: result.rows, masked: result.masked, durationMs: result.durationMs }
    } finally {
      authPhase.delete(input.id)
    }
  })
}

/** "Atualizar o schema" do editor de consultas: o schema do banco no Git (database/schema.ts). */
export async function refreshDatabaseSchema(input: { adapter: string; connectorId: string; environmentId?: string }): Promise<WorkspaceResult<{ file: string; tables: number; changed: boolean }>> {
  return attempt(async () => {
    const [{ introspectDatabase, writeSchemaSnapshot }, { driverRunner }] = await Promise.all([import('@vvpost/core/database/schema'), import('./database-call')])
    const [tt, mod, plugins] = await Promise.all([getTraced(), getConnectors(), getPlugins()])
    const ws = await loadCatalog()
    const runner = await driverRunner(plugins, String(input.adapter), { stagingDir: join(app.getPath('temp'), 'vvpost-drivers'), ...(await places()), requireLatest: true })
    const result = await introspectDatabase(
      { adapter: String(input.adapter), connectorId: String(input.connectorId), ...(input.environmentId && { environmentId: String(input.environmentId) }) },
      { workspace: ws, auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)), http: tt.http, plugins: runner }
    )
    tt.recorder.take('schema')
    if (!result.ok) throw new Error(`[${result.error.code}] ${result.error.message}`)
    const saved = await writeSchemaSnapshot(ws.dir, result.schema)
    return { ...saved, tables: result.schema.tables.length }
  })
}

export async function cancelRequest(id: string): Promise<void> {
  authPhase.get(id)?.abort()
  // Sem dispatcher carregado não há nada em andamento para cancelar.
  if (http) (await http).cancel(id)
}

// --- Conexões realtime (fase 15): WebSocket, SSE e Socket.IO no Quick Request ---

type RealtimeModule = typeof import('@vvpost/core/realtime')
const realtime = new Map<string, import('@vvpost/core/realtime').RealtimeConnection>()
const realtimeListeners = new Set<(events: RealtimeEvent[]) => void>()
let realtimeQueue: RealtimeEvent[] = []
let realtimeFlush: NodeJS.Timeout | null = null
/** Conexões abertas ao mesmo tempo: cada uma segura um socket. */
const MAX_REALTIME = 20

export function onRealtimeEvents(listener: (events: RealtimeEvent[]) => void): () => void {
  realtimeListeners.add(listener)
  return () => void realtimeListeners.delete(listener)
}

/** Um servidor que manda milhares de mensagens por segundo não inunda o IPC: os eventos vão em lotes. */
function emitRealtime(event: RealtimeEvent): void {
  realtimeQueue.push(event)
  realtimeFlush ??= setTimeout(() => {
    const batch = realtimeQueue
    realtimeQueue = []
    realtimeFlush = null
    for (const listener of realtimeListeners) listener(batch)
  }, 30)
}

/**
 * Abre a conexão de uma aba com o conector e o ambiente do contexto. As mensagens e os estados
 * chegam por onRealtimeEvents, já pelo Secret Sanitizer do histórico (que aprende os headers de
 * credencial da abertura). As conexões não entram no histórico.
 */
export function logControl(input: LogCommand): Promise<WorkspaceResult<LogView>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (input.op === 'correlate') {
      if (!dir || dir !== input.workspace || !Array.isArray(input.ids)) throw Error('INVALID_LOG_SCOPE')
      return correlateLogs(dir, input.environmentId, input.ids)
    }
    const id = input.id
    if (!dir || typeof id !== 'string' || !/^logs-[a-f0-9-]{36}$/.test(id)) throw Error('INVALID_LOG_STREAM')
    if (input.op === 'start') {
      if (dir !== input.workspace || !Object.hasOwn(LOG_PROTOCOLS,input.endpointId)) throw Error('INVALID_LOG_STREAM')
      const [ws, tt, mod, { openRealtime: open }, { resolveConnector }] = await Promise.all([
        loadCatalog({fresh:true}), getTraced(), getConnectors(), import('@vvpost/core/realtime'), import('@vvpost/core/connectors/resolve')
      ])
      if (ws.dir !== dir || dir !== await currentWorkspaceDir() || liveLogs.has(id) || realtime.has(id) || liveLogs.size >= 6 || realtime.size >= MAX_REALTIME) throw Error('LOG_LIMIT')
      if (input.environmentId && !ws.environments.has(input.environmentId)) throw Error('INVALID_ENVIRONMENT')
      const endpoint = resolveConnector(input.connectorId,ws.connectors).endpoints.find(e => e.id === input.endpointId)
      if (!endpoint || endpoint.method !== 'GET' || !/^\/(?![\/\\])/.test(endpoint.path)) throw Error('INVALID_LOG_ENDPOINT')
      const stream = new LiveLog(dir,input.connectorId,input.endpointId,input.environmentId ?? '')
      const conn = open({id,protocol:LOG_PROTOCOLS[input.endpointId],connectorId:input.connectorId,url:endpoint.path,headers:[],
        ...(input.environmentId && {environmentId:input.environmentId})},
        {workspace:ws,auth:(auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)),http:tt.http,sanitizer:tt.sanitizer},
        e => stream.event(e))
      liveLogs.set(id,stream)
      realtime.set(id,conn)
      void conn.done.then(() => { if (realtime.get(id) === conn) realtime.delete(id) })
      return stream.read({})
    }
    const stream = liveLogs.get(id)
    if (!stream || stream.workspace !== dir) throw Error('LOG_CLOSED')
    if (input.op === 'stop') {
      liveLogs.delete(id)
      stream.shared = false
      stream.clear()
      realtime.get(id)?.close()
    } else if (input.op === 'clear') stream.clear()
    else if (input.op === 'share') stream.shared = input.enabled === true
    return stream.read(input.op === 'read' ? input.filter : {})
  })
}

export function openRealtime(input: RealtimeOpenInput): Promise<WorkspaceResult<null>> {
  return attempt(async () => {
    const id = String(input?.id ?? '')
    const { REALTIME_PROTOCOLS, openRealtime: open } = (await import('@vvpost/core/realtime')) as RealtimeModule
    if (!id || realtime.has(id)) throw new Error(t('Id de conexão inválido ou já em uso.'))
    if (!(REALTIME_PROTOCOLS as readonly string[]).includes(input.protocol)) throw new Error(t('Protocolo desconhecido: {x1}', { x1: String(input.protocol) }))
    if (realtime.size >= MAX_REALTIME) throw new Error(t('Já há {MAX_REALTIME} conexões abertas; feche uma antes de abrir outra.', { MAX_REALTIME }))
    const [tt, mod, core] = await Promise.all([getTraced(), getConnectors(), getCore()])
    const ws = (await currentWorkspaceDir()) ? await loadCatalog() : core.emptyWorkspace()
    const conn = open(
      {
        id,
        protocol: input.protocol,
        url: String(input.url ?? ''),
        headers: Array.isArray(input.headers) ? input.headers.map((h) => ({ name: String(h.name), value: String(h.value) })) : [],
        ...(input.connectorId && { connectorId: String(input.connectorId) }),
        ...(input.environmentId && { environmentId: String(input.environmentId) }),
        ...(input.method && { method: input.method }),
        ...(typeof input.body === 'string' && { body: input.body }),
        ...(Array.isArray(input.subprotocols) && { subprotocols: input.subprotocols.map(String).filter(Boolean) })
      },
      { workspace: ws, auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)), http: tt.http, sanitizer: tt.sanitizer },
      emitRealtime
    )
    realtime.set(id, conn)
    void conn.done.then(() => realtime.delete(id))
    return null
  })
}

export function sendRealtime(id: unknown, message: unknown): Promise<WorkspaceResult<null>> {
  return attempt(async () => {
    if (liveLogs.has(String(id))) throw Error('LOG_READ_ONLY')
    const conn = realtime.get(String(id))
    if (!conn) throw new Error(t('A conexão já foi fechada.'))
    const m = (message && typeof message === 'object' ? message : {}) as { data?: unknown; event?: unknown }
    conn.send({ data: String(m.data ?? ''), ...(typeof m.event === 'string' && { event: m.event }) })
    return null
  })
}

export async function closeRealtime(id: unknown): Promise<void> {
  realtime.get(String(id))?.close()
}

export function closeLogStreams(): void {
  for (const id of liveLogs.keys()) realtime.get(id)?.close()
  liveLogs.clear()
}

function closeAllRealtime(): void {
  liveLogs.clear()
  for (const conn of realtime.values()) conn.close()
}

export async function listHistory(query?: HistoryQuery): Promise<HistoryRunSummary[]> {
  return (await getHistory()).list(query && typeof query === 'object' ? query : {})
}

export async function getHistoryRun(id: number): Promise<HistoryRunDetail | null> {
  return (await getHistory()).get(Number(id))
}

export async function deleteHistoryRun(id: number): Promise<void> {
  await (await getHistory()).delete(Number(id))
}

export async function clearHistory(): Promise<void> {
  await (await getHistory()).clear()
}

export async function getHistorySettings(): Promise<HistorySettings> {
  return (await getHistory()).settings()
}

export async function setHistorySettings(settings: unknown): Promise<HistorySettings> {
  const saved = await (await getHistory()).setSettings(settings)
  recordLimits = limitsFor(saved)
  return saved
}

export async function getHistoryStats(): Promise<HistoryStats> {
  return (await getHistory()).stats()
}

/** Os limites de "mais lento" do perfil da execução, se ele ainda existe em .vvpost/profiles.json. */
async function compareOptions(profileId: string | null): Promise<{ slowerRatio?: number; slowerMinMs?: number }> {
  const dir = profileId ? await currentWorkspaceDir() : null
  if (!dir) return {}
  try {
    const p = ((await (await import('./profiles')).loadProfiles(dir))?.profiles ?? []).find((x) => x.id === profileId)
    return { ...(p?.compare?.slowerRatio !== undefined && { slowerRatio: p.compare.slowerRatio }), ...(p?.compare?.slowerMinMs !== undefined && { slowerMinMs: p.compare.slowerMinMs }) }
  } catch {
    return {}
  }
}

export async function compareHistoryRuns(runId: unknown, baselineId: unknown): Promise<HistoryRunComparison | null> {
  if (typeof runId !== 'number') return null
  const store = await getHistory()
  const run = await store.get(runId)
  if (!run) return null
  return store.compare(runId, typeof baselineId === 'number' ? baselineId : undefined, await compareOptions(run.profileId))
}

export async function listComparableRuns(runId: unknown): Promise<HistoryRunSummary[]> {
  return typeof runId === 'number' ? (await getHistory()).comparable(runId) : []
}

export async function getTestTimeline(keys: unknown, limit: unknown): Promise<Record<string, HistoryTimelinePoint[]>> {
  if (!Array.isArray(keys)) return {}
  const list = keys.filter((k): k is string => typeof k === 'string').slice(0, 2000)
  const points = await (await getHistory()).timeline(list, { limit: typeof limit === 'number' ? limit : 20 })
  return Object.fromEntries(points)
}

export async function listHistoryProfiles(): Promise<string[]> {
  return (await getHistory()).profiles()
}

/**
 * Reproduzir: refaz a requisição pelo modelo gravado, com {{VAR}}, herança e
 * auth resolvidos de novo no ambiente atual dos arquivos; nunca reenvia um valor mascarado.
 * A nova execução entra no histórico apontando para a original.
 */
export async function replayHistory(exchangeId: number): Promise<HistoryReplayResult> {
  const store = await getHistory()
  const x = await store.getExchange(Number(exchangeId))
  if (!x) return { ok: false, message: t('Esta entrada não está mais no histórico.') }
  if (!x.replayable || !x.template) return { ok: false, message: t('Não dá para reproduzir: {x1}.', { x1: x.replayBlocked ?? t('sem o modelo da requisição') }) }
  const tt = x.template
  const input: HttpRequestInput = {
    id: `replay:${crypto.randomUUID()}`,
    method: x.method,
    url: x.url,
    headers: tt.headers ?? [],
    ...(tt.body && { body: tt.body }),
    ...(tt.payload && { payload: tt.payload }),
    ...(x.connectorId && { connectorId: x.connectorId }),
    ...(x.environmentId && { environmentId: x.environmentId }),
    ...(tt.prepareFlowId && { prepareFlowId: tt.prepareFlowId }),
    ...(tt.endpointId && { endpointId: tt.endpointId }),
    ...(tt.scripts && { scripts: tt.scripts })
  }
  const { result, traced: tr } = await dispatch(input, {
    ...(tt.inheritHeaders === false && { inheritHeaders: false }),
    ...(tt.dropHeaders && { dropHeaders: tt.dropHeaders }),
    ...(tt.extra && { extra: tt.extra }),
    ...(tt.anonymous && { anonymous: true })
  })
  const [recorded] = withPrepareTemplate(input, tr.recorder.take(input.id))
  const runId = await saveRun((await getRecord()).requestRun(input, result, recorded, x.runId), tr.sanitizer)
  return { ok: true, result, runId }
}

/**
 * Import do Postman: a prévia converte e guarda o resultado aqui (com os valores de
 * segredo, que nunca vão ao renderer); a revisão reaplica os ajustes sobre ele e a
 * gravação usa o mesmo resultado. O destino padrão é o workspace aberto. Só o
 * último import fica em memória.
 */
let pendingImport: { prepared: PreparedImport; target: ImportTarget | null } | null = null

const showOpen = (win: BrowserWindow | null, options: OpenDialogOptions) =>
  win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options)

const getImporters = () => import('./importers')

function pendingFor(id: string) {
  if (pendingImport?.prepared.id !== id) {
    throw new Error(t('Esta importação não está mais disponível. Escolha os arquivos de novo.'))
  }
  return pendingImport
}

export async function previewPostmanImport(win: BrowserWindow | null, folder = false): Promise<PostmanImportPreview | null> {
  const picked = await showOpen(
    win,
    folder
      ? { title: t('Importar a pasta de uma coleção do Bruno'), buttonLabel: 'Importar', properties: ['openDirectory'] }
      : {
          title: t('Importar no projeto'),
          buttonLabel: 'Importar',
          properties: ['openFile', 'multiSelections'],
          filters: [
            {
              name: t('Pacotes do VVPost, Postman, OpenAPI, AsyncAPI, .proto, GraphQL, Insomnia, Bruno, HAR e WSDL'),
              extensions: ['json', 'yaml', 'yml', 'bru', 'har', 'wsdl', 'xml', 'proto', 'graphql', 'graphqls', 'gql']
            },
            { name: t('Todos os arquivos'), extensions: ['*'] }
          ]
        }
  )
  if (picked.canceled || picked.filePaths.length === 0) return null
  const importers = await getImporters()
  const prepared = await importers.preparePostmanImport(picked.filePaths)
  const dir = await currentWorkspaceDir()
  pendingImport = { prepared, target: dir ? { dir, isWorkspace: true } : null }
  return importers.previewImport(prepared, pendingImport.target)
}

export async function previewUrlImport(url: string): Promise<PostmanImportPreview> {
  const importers = await getImporters()
  const prepared = await importers.prepareUrlImport(url.trim())
  const dir = await currentWorkspaceDir()
  pendingImport = { prepared, target: dir ? { dir, isWorkspace: true } : null }
  return importers.previewImport(prepared, pendingImport.target)
}

/** Reimportação da spec de um conector do projeto aberto, pela mesma revisão do import. */
export async function previewSpecReimport(connectorId: string): Promise<PostmanImportPreview> {
  const dir = await currentWorkspaceDir()
  if (!dir) throw new Error(t('Abra o projeto para reimportar a spec.'))
  const importers = await getImporters()
  const prepared = await importers.prepareSpecReimport(dir, connectorId)
  pendingImport = { prepared, target: { dir, isWorkspace: true } }
  return importers.previewImport(prepared, pendingImport.target)
}

export async function planPostmanImport(id: string, input: ImportPlanInput): Promise<PostmanImportPreview> {
  const pending = pendingFor(id)
  return (await getImporters()).previewImport(pending.prepared, pending.target, input)
}

export async function choosePostmanImportTarget(
  win: BrowserWindow | null,
  id: string,
  input: ImportPlanInput
): Promise<PostmanImportPreview | null> {
  const pending = pendingFor(id)
  const picked = await showOpen(win, {
    title: t('Pasta do projeto VVPost'),
    buttonLabel: 'Importar aqui',
    properties: ['openDirectory', 'createDirectory']
  })
  if (picked.canceled || !picked.filePaths[0]) return null
  const dir = picked.filePaths[0]
  pending.target = { dir, isWorkspace: dir === (await currentWorkspaceDir()) }
  return (await getImporters()).previewImport(pending.prepared, pending.target, input)
}

export async function writePostmanImport(
  win: BrowserWindow | null,
  id: string,
  input: ImportPlanInput
): Promise<PostmanWriteResult> {
  try {
    const pending = pendingFor(id)
    if (!pending.target) {
      const preview = await choosePostmanImportTarget(win, id, input)
      if (!preview) return { ok: false, reason: 'canceled' }
    }
    const target = pending.target!
    const { written } = await (await getImporters()).writeImport(pending.prepared, target, input)
    pendingImport = null
    if (target.isWorkspace) invalidateCatalog()
    return { ok: true, dir: target.dir, written }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/**
 * Exportação do projeto aberto como pacote do VVPost (bundle.json). O módulo só é
 * carregado quando o painel pede; nenhum valor de segredo sai (ver bundle/export.ts).
 */
const getBundle = () => import('./bundle/export')

async function exportDir(): Promise<string> {
  const dir = await currentWorkspaceDir()
  if (!dir) throw new Error(t('Abra um projeto para exportar.'))
  return dir
}

export async function getExportOptions(): Promise<ExportOptions | null> {
  const dir = await currentWorkspaceDir()
  return dir ? (await getBundle()).exportOptions(dir) : null
}

export async function previewExport(selection: ExportSelection): Promise<ExportPreview> {
  try {
    const { summary, warnings } = await (await getBundle()).exportAs(await exportDir(), selection)
    return { ok: true, summary, warnings }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

const saveDialog = (): Record<ExportFormat, { title: string; filters: SaveDialogOptions['filters'] }> => ({
  vvpost: { title: t('Exportar pacote do VVPost'), filters: [{ name: t('Pacote do VVPost'), extensions: ['json'] }] },
  postman: { title: t('Exportar coleção do Postman'), filters: [{ name: t('Coleção do Postman v2.1'), extensions: ['json'] }] },
  openapi: {
    title: t('Exportar spec OpenAPI'),
    filters: [
      { name: t('OpenAPI em JSON'), extensions: ['json'] },
      { name: t('OpenAPI em YAML'), extensions: ['yaml', 'yml'] }
    ]
  }
})

export async function saveExport(
  win: BrowserWindow | null,
  selection: ExportSelection,
  meta: { name?: string; description?: string }
): Promise<ExportSaveResult> {
  try {
    const dir = await exportDir()
    const bundle = await getBundle()
    const format = selection.format ?? 'vvpost'
    const generator = `VVPost ${app.getVersion()}`
    // Primeiro monta (e recusa se houver segredo), depois pergunta onde salvar.
    const probe = await bundle.exportAs(dir, selection, { ...meta, generator })
    const fileName = `${(meta.name || basename(dir)).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'projeto'}${probe.files[0].suffix}`
    const options: SaveDialogOptions = {
      title: saveDialog()[format].title,
      buttonLabel: 'Exportar',
      defaultPath: join(app.getPath('documents'), fileName),
      filters: saveDialog()[format].filters
    }
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return { ok: false, reason: 'canceled' }
    const target = picked.filePath
    const yaml = format === 'openapi' && /\.ya?ml$/i.test(target)
    const result = yaml ? await bundle.exportAs(dir, selection, { ...meta, generator, yaml }) : probe
    const [main, ...extra] = result.files
    // Os ambientes do Postman vão ao lado da coleção, com o mesmo começo de nome.
    const stem = target.endsWith(main.suffix) ? target.slice(0, -main.suffix.length) : target.replace(/\.(json|ya?ml)$/i, '')
    await writeFile(target, main.text)
    const files: string[] = []
    for (const f of extra) {
      await writeFile(`${stem}${f.suffix}`, f.text)
      files.push(`${stem}${f.suffix}`)
    }
    return { ok: true, path: target, files, summary: result.summary, warnings: result.warnings }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/**
 * Zip do VVPost (bundle/archive.ts): a pasta do projeto aberto ou do workspace inteiro, sem
 * nenhum valor de segredo. Importar abre o zip como workspace novo ou acrescenta como projeto.
 */
const getArchive = () => import('./bundle/archive')

export async function previewArchiveExport(scope: ArchiveKind): Promise<ArchiveExportPreview> {
  try {
    const { manifest, folder, summary, warnings } = await (await getArchive()).exportArchive(await exportDir(), scope)
    return { ok: true, kind: manifest.kind, name: manifest.name, folder, summary, warnings }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

export async function saveArchiveExport(win: BrowserWindow | null, scope: ArchiveKind, meta: { name?: string }): Promise<ArchiveExportSaveResult> {
  try {
    const archive = await getArchive()
    // Primeiro monta (e recusa se houver segredo), depois pergunta onde salvar.
    const result = await archive.exportArchive(await exportDir(), scope, { ...meta, generator: `VVPost ${app.getVersion()}` })
    const fileName = `${result.manifest.name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'workspace'}${archive.ARCHIVE_SUFFIX}`
    const options: SaveDialogOptions = {
      title: result.manifest.kind === 'project' ? t('Exportar o projeto em .zip') : t('Exportar o workspace em .zip'),
      buttonLabel: 'Exportar',
      defaultPath: join(app.getPath('documents'), fileName),
      filters: [{ name: t('Zip do VVPost'), extensions: ['zip'] }]
    }
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return { ok: false, reason: 'canceled' }
    await writeFile(picked.filePath, result.data)
    return { ok: true, path: picked.filePath, kind: result.manifest.kind, summary: result.summary, warnings: result.warnings }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/** O zip lido na prévia, à espera da escolha (workspace novo ou projeto). */
let pendingArchive: { id: string; file: string } | null = null

export async function previewArchiveImport(win: BrowserWindow | null): Promise<ArchiveImportPreview | null> {
  const picked = await showOpen(win, {
    title: t('Importar um .zip do VVPost'),
    buttonLabel: 'Abrir',
    properties: ['openFile'],
    filters: [{ name: t('Zip do VVPost'), extensions: ['zip'] }]
  })
  const file = picked.filePaths[0]
  if (picked.canceled || !file) return null
  const archive = await getArchive()
  const read = archive.readWorkspaceArchive(await readFile(file), basename(file))
  const dir = await currentWorkspaceDir()
  const target = dir
    ? archive.projectTarget(read, (await import('@vvpost/core/projects')).projectLayout(dir).root)
    : { id: read.manifest.project?.id ?? '', name: read.manifest.name, blocked: t('abra um workspace para acrescentar o zip como projeto') }
  pendingArchive = { id: crypto.randomUUID(), file }
  return {
    id: pendingArchive.id,
    file,
    kind: read.manifest.kind,
    name: read.manifest.name,
    projects: read.projects.map(({ id, name }) => ({ id, name })),
    summary: read.summary,
    warnings: read.warnings,
    hasWorkspace: !!dir,
    asProject: target
  }
}

export async function writeArchiveImport(win: BrowserWindow | null, id: string, choice: ArchiveImportChoice): Promise<ArchiveImportResult> {
  try {
    if (!pendingArchive || pendingArchive.id !== id) throw new Error(t('A prévia expirou: escolha o zip de novo.'))
    const archive = await getArchive()
    const read = archive.readWorkspaceArchive(await readFile(pendingArchive.file), basename(pendingArchive.file))
    if (choice.mode === 'project') {
      const dir = await currentWorkspaceDir()
      const root = await currentRootDir()
      if (!dir || !root) throw new Error(t('Abra um workspace para acrescentar o zip como projeto.'))
      const result = await archive.importArchiveAsProject(read, dir, { id: choice.id, name: choice.name })
      pendingArchive = null
      await setWorkspaceDir(root, result.dir)
      return { ok: true, mode: 'project', dir: result.dir, written: result.written.length, pendingSecrets: result.pendingSecrets, warnings: result.warnings }
    }
    const picked = await showOpen(win, {
      title: t('Pasta do workspace "{name}" (vazia)', { name: read.manifest.name }),
      buttonLabel: t('Abrir o zip aqui'),
      properties: ['openDirectory', 'createDirectory']
    })
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, reason: 'canceled' }
    const result = await archive.importArchiveAsWorkspace(read, picked.filePaths[0])
    pendingArchive = null
    const { dir, content } = await foldersFor(result.dir)
    await setWorkspaceDir(dir, content)
    return { ok: true, mode: 'workspace', dir: result.dir, written: result.written.length, pendingSecrets: result.pendingSecrets, warnings: result.warnings }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/** Arquivo para o corpo (binário, campo do multipart) ou para uma CA extra; o caminho absoluto. */
export async function pickFile(win: BrowserWindow | null, purpose: 'body' | 'ca'): Promise<string | null> {
  const options: OpenDialogOptions = {
    title: purpose === 'ca' ? t('Escolher certificado da CA (PEM)') : t('Escolher arquivo do corpo'),
    properties: ['openFile'],
    ...(purpose === 'ca' && { filters: [{ name: 'Certificado PEM', extensions: ['pem', 'crt', 'cer'] }, { name: 'Todos', extensions: ['*'] }] })
  }
  const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  return picked.canceled ? null : (picked.filePaths[0] ?? null)
}

/** Configurações do cliente HTTP (proxy, TLS, cookies): salvar já vale para a próxima requisição. */
export async function getHttpSettings(): Promise<HttpSettings> {
  return (await getHttpSettingsModule()).getHttpSettings()
}

export async function setHttpSettings(input: unknown): Promise<HttpSettings> {
  const mod = await getHttpSettingsModule()
  const saved = await mod.setHttpSettings(input)
  if (http) (await http).configure(await mod.httpClientConfig())
  return saved
}

export async function listCookies(): Promise<CookieEntry[]> {
  return (await getHttpSettingsModule()).listCookies()
}

export async function setCookie(input: unknown): Promise<CookieEntry[]> {
  return (await getHttpSettingsModule()).setCookie(input)
}

export async function deleteCookies(filter: unknown): Promise<CookieEntry[]> {
  return (await getHttpSettingsModule()).deleteCookies(filter)
}

/** Salvar resposta em arquivo: o nome sugerido vira só um nome de arquivo, sem pastas. */
export async function saveResponse(win: BrowserWindow | null, input: ResponseSaveInput): Promise<ResponseSaveResult> {
  try {
    const fileName = basename(input.fileName.replace(/\\/g, '/')).replace(/[<>:"|?*\x00-\x1f]+/g, '-').slice(0, 120) || 'resposta'
    const ext = /\.(svg|png)$/i.exec(fileName)?.[1]?.toLowerCase()
    const diagram = input.purpose === 'diagram'
    const options: SaveDialogOptions = {
      title: diagram ? t('Exportar diagrama') : t('Salvar resposta'),
      buttonLabel: 'Salvar',
      defaultPath: join(app.getPath(diagram ? 'documents' : 'downloads'), fileName),
      ...(diagram && ext && { filters: [{ name: ext.toUpperCase(), extensions: [ext] }] })
    }
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return { ok: false, reason: 'canceled' }
    await writeFile(picked.filePath, Buffer.from(input.data, input.encoding))
    return { ok: true, path: picked.filePath }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/**
 * Git Workspace. O módulo (git pelo executável do sistema e o vault
 * de segredos) é carregado no primeiro uso do painel Git, fora do cold start.
 * A pasta aberta é lembrada em userData/workspace.json.
 */
let workspaceDir: string | null = null
/**
 * Pasta do conteúdo (conectores, fluxos, ambientes, docs) quando não é a do Git: um projeto do
 * workspace (docs/git-workspace.md, Projetos) ou um workspace com projetos dentro de um
 * repositório maior. null: o conteúdo é a própria pasta do workspace.
 */
let contentDir: string | null = null
/** Leitura de workspace.json, uma só: chamadas simultâneas no boot esperam a mesma. */
let workspaceLoading: Promise<string | null> | null = null

const getWorkspace = () => import('./workspace')
const workspaceFile = () => join(app.getPath('userData'), 'workspace.json')

async function setWorkspaceDir(dir: string, content: string | null = null): Promise<void> {
  invalidateCatalog()
  const nextContent = content && content !== dir ? content : null
  const rootChanged = workspaceDir !== dir
  const changed = rootChanged || contentDir !== nextContent
  workspaceDir = dir
  contentDir = nextContent
  workspaceLoading = Promise.resolve(dir)
  // O mock serve o workspace aberto: trocar de pasta reinicia o engine na nova.
  if (changed && engine) void setSecretEngine(false).then(() => setSecretEngine(true))
  // Trocar de projeto no mesmo workspace não reinicia o MCP: o agente conectado segue, agora no projeto da janela
  // (e é o que acontece quando ele mesmo abre um projeto e o app acompanha).
  if (changed && mcp && rootChanged) void setMcpServer(false).then(() => setMcpServer(true))
  else if (changed && mcp) {
    const now = contentDir ?? dir
    void mcp.then((running) => running.setWorkspaceDir(now)).catch(() => undefined)
    if (mcpState.workspace) mcpState = { ...mcpState, workspace: now }
  }
  // O MCP do modo relay acompanha do mesmo jeito: outra raiz religa o ouvinte na mesma porta (o túnel segue).
  if (changed && relayMcp && rootChanged) void relayInstance?.relisten().catch(() => undefined)
  else if (changed && relayMcp) relayMcp.setWorkspaceDir(contentDir ?? dir)
  if (changed && webhooks) void setWebhookServer(false).then(() => setWebhookServer(true))
  if (changed && mock) void setMockServer(false).then(() => setMockServer(true))
  // As conexões abertas usam o conector e os segredos da pasta anterior.
  if (changed) closeAllRealtime()
  // Outra pasta pode declarar outra organização (ou nenhuma): a política do agente reabre.
  if (changed) {
    appAgent = null
    void applyWorkspaceOrganization().then(() => connectFeaturePolicy())
  }
  await writeFile(workspaceFile(), `${JSON.stringify({ dir, ...(contentDir && { content: contentDir }) })}\n`).catch((err) =>
    console.error('Falha ao lembrar o workspace:', err)
  )
  void ensureWatcher()
  void ensureActivityWatcher()
  if (rootChanged) followDemoApi(dir)
}

/** A API de mentira acompanha o workspace: sobe com o projeto de demonstração, desce com qualquer outro. */
let demoApi: Promise<typeof import('./demo/demo-project')> | null = null
function followDemoApi(dir: string | null): void {
  if (!demoApi && !(dir && existsSync(join(dir, '.vvpost', 'demo.json')))) return
  demoApi ??= import('./demo/demo-project')
  void demoApi.then((m) => m.followWorkspace(dir)).catch((err) => console.error('API de demonstração:', err))
}

/**
 * A quarta porta da tela inicial: copia o projeto de demonstração que vem com o app para
 * Documentos/VVPost (ou reabre a cópia que já está lá), abre como workspace, preenche o segredo de
 * Development e sobe a API de mentira. `api` diz se a porta 4010 ficou com ela.
 */
export function openDemoProject(): Promise<WorkspaceResult<DemoProjectOpened>> {
  return attempt(async () => {
    demoApi ??= import('./demo/demo-project')
    const demo = await demoApi
    const lang = locale() === 'en' ? 'en' : 'pt-BR'
    const source = demo.demoSource(lang, { packaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })
    const { dir, created } = await demo.ensureDemoCopy(source, join(app.getPath('documents'), 'VVPost'), lang)
    const ws = await getWorkspace()
    if (created && !(await ws.readState(dir)).isRepo) await ws.initRepository(dir).catch(() => undefined)
    await setWorkspaceDir(dir)
    // Só enche o que está vazio: o segredo que a pessoa trocou na cópia fica.
    await ws.saveSecrets(dir, [demo.DEMO_SECRET], dir)
    const api = await demo.startDemoApi()
    return { dir, created, api, state: await ws.readState(dir) }
  })
}

/**
 * O que uma gravação do app deixou para trás e o `vvpost validate` reprova (diretiva quebrada no
 * documento do projeto, corpo padrão fora do bodySchema): o mesmo aviso que o MCP devolve ao
 * agente. Só o que a gravação causou: o estado de antes é lido antes de gravar.
 */
const problemListeners = new Set<(problems: string[]) => void>()

export function onWriteProblems(listener: (problems: string[]) => void): () => void {
  problemListeners.add(listener)
  return () => void problemListeners.delete(listener)
}

async function problemsOf(dir: string): Promise<string[]> {
  const [{ writeProblems }, connectors, flows] = await Promise.all([import('@vvpost/core/docs/write-check'), getConnectors(), getFlows()])
  return writeProblems(await connectors.loadWorkspace(dir), await flows.loadFlows(dir))
}

async function reportNewProblems<T>(dir: string, write: () => Promise<T>): Promise<T> {
  const before = problemListeners.size ? await problemsOf(dir).catch(() => null) : null
  const value = await write()
  if (before) {
    void problemsOf(dir)
      .then((after) => {
        const fresh = after.filter((p) => !before.includes(p))
        if (fresh.length) for (const listener of problemListeners) listener(fresh)
      })
      .catch(() => undefined)
  }
  return value
}

/**
 * Arquivos do workspace mudados no disco por quem quer que seja (o MCP de um agente, o CLI, um
 * editor, o Git): o catálogo em memória cai e as abas abertas releem. O watcher começa na primeira
 * leitura do catálogo, fora do cold start, e acompanha a troca de pasta.
 */
const fileListeners = new Set<(change: WorkspaceFilesChange) => void>()
let watcher: { root: string; handle: WorkspaceWatcher } | null = null

export function onWorkspaceFilesChanged(listener: (change: WorkspaceFilesChange) => void): () => void {
  fileListeners.add(listener)
  return () => void fileListeners.delete(listener)
}

async function ensureWatcher(): Promise<void> {
  const root = await currentRootDir()
  if (!root || !fileListeners.size || watcher?.root === root) return
  watcher?.handle.close()
  knownVersions.clear()
  watcher = {
    root,
    handle: watchWorkspace(root, (files) => {
      invalidateCatalog()
      // Relativos à pasta do conteúdo, como as abas os conhecem: o Compartilhado de um projeto sai com "../".
      const content = contentDir ?? root
      const change = { files: files.map((f) => relative(content, join(root, f)).split(sep).join('/')) }
      for (const listener of fileListeners) listener(change)
      void noticeExternalEdits(content, change.files)
    })
  }
}

/**
 * Fluxos e conectores gravados no disco sem passar pelo VVPost (um editor, um script, um agente que escreveu o JSON
 * em vez de usar o MCP): o app avisa e diz o que o `vvpost validate` reprova neles. O arquivo inválido já fica fora do
 * catálogo; o aviso diz por quê. O que o VVPost gravou (write-ledger) e o que veio do Git não avisam.
 */
const externalEditListeners = new Set<(edits: ExternalEdit[]) => void>()
const knownVersions = new Map<string, string | null>()

export function onExternalEdits(listener: (edits: ExternalEdit[]) => void): () => void {
  externalEditListeners.add(listener)
  return () => void externalEditListeners.delete(listener)
}

async function noticeExternalEdits(dir: string, files: string[]): Promise<void> {
  if (!externalEditListeners.size) return
  try {
    const { externallyEdited, problemsIn } = await import('./workspace/external-edits')
    const edited = await externallyEdited(dir, files, knownVersions)
    if (!edited.length) return
    const edits = await problemsIn(dir, edited)
    for (const listener of externalEditListeners) listener(edits)
  } catch {
    // aviso de cortesia: sem ele, a aba ainda relê o arquivo
  }
}

/**
 * O que o agente faz pelo MCP neste workspace, ao vivo: o servidor do app e o vvpost-mcp que o
 * cliente iniciou por stdio gravam no mesmo arquivo (mcp/activity.ts), e o app o acompanha.
 */
const activityListeners = new Set<(events: McpActivityEvent[]) => void>()
let activityWatcher: { root: string; handle: { close(): void } } | null = null

export function onMcpActivity(listener: (events: McpActivityEvent[]) => void): () => void {
  activityListeners.add(listener)
  void ensureActivityWatcher()
  return () => void activityListeners.delete(listener)
}

async function ensureActivityWatcher(): Promise<void> {
  const root = await currentRootDir()
  if (!root || !activityListeners.size || activityWatcher?.root === root) return
  const { watchActivity } = await import('./mcp/activity')
  if (activityWatcher?.root === root) return
  activityWatcher?.handle.close()
  activityWatcher = {
    root,
    handle: watchActivity(root, (events) => {
      if (events.some((e) => e.surface === 'stdio')) lastStdioCall = Date.now()
      for (const listener of activityListeners) listener(events)
    })
  }
}

/** Benchmark (src/main/bench.ts): abre um workspace temporário sem o diálogo de pasta. */
export const useWorkspaceForBench = (dir: string): Promise<void> => setWorkspaceDir(dir)

/** A pasta do conteúdo: o projeto escolhido, ou a pasta do workspace. É a de quase tudo, menos do Git. */
import { EngineHub } from './mcp/engines'
export const editorHub = new EngineHub(currentWorkspaceDir)
async function currentWorkspaceDir(): Promise<string | null> {
  const root = await currentRootDir()
  return root && (contentDir ?? root)
}

/** A pasta do workspace aberto, a do Git (estado, commits, branches). */
async function currentRootDir(): Promise<string | null> {
  // Uma promessa compartilhada: antes, a segunda chamada do boot (o shell junto com o módulo)
  // via a leitura em andamento como concluída e voltava sem workspace.
  workspaceLoading ??= readFile(workspaceFile(), 'utf8')
    .then((text) => {
      const saved = JSON.parse(text) as { dir?: unknown; content?: unknown }
      if (typeof saved.dir === 'string' && workspaceDir === null) {
        workspaceDir = saved.dir
        // Um projeto que sumiu (apagado, outra branch) volta para a pasta do workspace.
        if (typeof saved.content === 'string' && saved.content !== saved.dir && existsSync(saved.content)) contentDir = saved.content
      }
      // Reaberto o app com o projeto de demonstração, a API de mentira volta com ele.
      followDemoApi(workspaceDir)
      return workspaceDir
    })
    // Primeiro uso, ou arquivo ilegível: começa sem workspace.
    .catch(() => workspaceDir)
  await workspaceLoading
  return workspaceDir
}

/** Erros do Git e do disco voltam como mensagem para o painel. */
async function attempt<T>(task: () => Promise<T>): Promise<WorkspaceResult<T>> {
  try {
    return { ok: true, value: await task() }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

/**
 * Roda a operação do Git no workspace aberto (na pasta do repositório). `content` é a pasta do
 * conteúdo, para o que grava segredos e ambientes; o estado devolvido conta os segredos dela.
 */
function inWorkspace<T>(task: (ws: typeof import('./workspace'), dir: string, content: string) => Promise<T>) {
  return attempt(async () => {
    const dir = await currentRootDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    // Segredos, branch ou pull mudam os arquivos que o Quick Request usa.
    invalidateCatalog()
    const ws = await getWorkspace()
    const content = contentDir ?? dir
    const result = await task(ws, dir, content)
    return content !== dir ? ws.withContentSecrets(result, content) : result
  })
}

/**
 * O repositório que o painel Git mostra: a raiz do workspace, ou um Git dentro dela que a pessoa escolheu no painel (o
 * de um projeto, a pasta de onde um job saiu). Vale só para o workspace em que foi escolhido.
 */
let gitPanel: { root: string; dir: string } | null = null

async function gitPanelDir(root: string): Promise<string> {
  if (!gitPanel || gitPanel.root !== root) return root
  const { checkPanelRepo } = await import('./workspace/git-panel')
  // A pasta sumiu ou deixou de ser um Git: o painel volta à raiz.
  return checkPanelRepo(root, gitPanel.dir).catch(() => {
    gitPanel = null
    return root
  })
}

/** As operações do painel Git: no repositório que ele mostra. Segredos e ambientes seguem na pasta do workspace. */
function inGitPanel<T>(task: (ws: typeof import('./workspace'), dir: string) => Promise<T>) {
  return inWorkspace(async (ws, root) => task(ws, await gitPanelDir(root)))
}

export function gitPanelState(): Promise<WorkspaceResult<WorkspaceState | null>> {
  return attempt(async () => {
    const root = await currentRootDir()
    if (!root) return null
    const dir = await gitPanelDir(root)
    if (dir === root) {
      const r = await getWorkspaceState()
      if (!r.ok) throw new Error(r.message)
      return r.value
    }
    const ws = await getWorkspace()
    return ws.withContentSecrets(await ws.readState(dir), contentDir ?? root)
  })
}

export function gitPanelRepos() {
  return attempt(async () => {
    const root = await currentRootDir()
    if (!root) throw new Error(t('Nenhum workspace aberto.'))
    const { repoChoices } = await import('./workspace/git-panel')
    return { current: await gitPanelDir(root), repos: await repoChoices(root) }
  })
}

export function selectGitPanelRepo(dir: string | null): Promise<WorkspaceResult<WorkspaceState | null>> {
  return attempt(async () => {
    const root = await currentRootDir()
    if (!root) throw new Error(t('Nenhum workspace aberto.'))
    const { checkPanelRepo } = await import('./workspace/git-panel')
    gitPanel = dir && dir !== root ? { root, dir: await checkPanelRepo(root, dir) } : null
    const r = await gitPanelState()
    if (!r.ok) throw new Error(r.message)
    return r.value
  })
}

export async function getWorkspaceInfo(): Promise<WorkspaceInfo | null> {
  const dir = await currentRootDir()
  if (!dir) return null
  const info: WorkspaceInfo = { dir, name: basename(dir), branch: await readBranch(dir) }
  const { projectLayout } = await import('@vvpost/core/projects')
  const layout = projectLayout(contentDir ?? dir)
  if (!layout.projects.length) return info
  return {
    ...info,
    projects: {
      root: layout.root,
      list: layout.projects.map(({ id, name, description }) => ({ id, name, ...(description && { description }) })),
      current: layout.current?.id ?? null
    }
  }
}

/** A pasta escolhida no diálogo: a do Git e, num projeto ou num workspace com projetos, a do conteúdo. */
async function foldersFor(picked: string): Promise<{ dir: string; content: string | null }> {
  const ws = await getWorkspace()
  const { enclosingProjectDir, projectLayout } = await import('@vvpost/core/projects')
  const repo = await ws.resolveWorkspaceDir(picked)
  const project = enclosingProjectDir(picked)
  // Sem Git, a pasta do workspace é a raiz dos projetos, não o projeto escolhido.
  const dir = repo === picked && project ? projectLayout(project).root : repo
  if (project) return { dir, content: project }
  if (picked !== dir && projectLayout(picked).projects.length) return { dir, content: picked }
  return { dir, content: null }
}

/**
 * Troca o projeto aberto no workspace (null: o Compartilhado, na raiz). Recarrega o catálogo e os
 * servidores locais, como trocar de pasta.
 */
export function switchProject(id: unknown): Promise<WorkspaceResult<WorkspaceInfo | null>> {
  return attempt(async () => {
    const dir = await currentRootDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const { projectDir, projectLayout } = await import('@vvpost/core/projects')
    const root = projectLayout(contentDir ?? dir).root
    await setWorkspaceDir(dir, id === null ? root : projectDir(root, String(id)))
    return getWorkspaceInfo()
  })
}

/** Cria um projeto no workspace (subpasta com vvpost.project.json) e já abre nele. */
export function createWorkspaceProject(input: unknown): Promise<WorkspaceResult<WorkspaceInfo | null>> {
  return attempt(async () => {
    const dir = await currentRootDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const { name, description } = (input ?? {}) as { name?: unknown; description?: unknown }
    if (typeof name !== 'string' || !name.trim()) throw new Error(t('Dê um nome ao projeto.'))
    const { createProject } = await import('./workspace/projects')
    const { projectLayout } = await import('@vvpost/core/projects')
    const folder = await createProject(projectLayout(contentDir ?? dir).root, name.trim(), typeof description === 'string' ? description.trim() : undefined)
    await setWorkspaceDir(dir, folder)
    return getWorkspaceInfo()
  })
}

/**
 * O Git dos projetos e o conector Git pelo Explorador (docs/git-workspace.md): as mesmas operações do vvpost git e do
 * project_git do MCP. "new" cria um projeto já com o Git escolhido e abre nele.
 */
// O device flow em andamento: um por vez, no main (o código e o cancelamento).
let githubDevice: { code: import('./workspace/github-account').DeviceCode; abort: AbortController; wait?: Promise<unknown> } | null = null

/** A conta do GitHub no VVPost (docs/git-workspace.md, Conta do GitHub no VVPost). */
export function githubAccount(input: unknown): Promise<WorkspaceResult<import('@shared/ipc').GitHubAccountView>> {
  return attempt(async () => {
    const req = (input ?? {}) as Record<string, unknown>
    const m = await import('./workspace/github-account')
    const view = async () => {
      const status = await m.gitHubAccountStatus()
      const p = githubDevice?.code
      return { ...status, ...(p && { pending: { userCode: p.userCode, verificationUri: p.verificationUri, expiresIn: p.expiresIn } }) }
    }
    switch (req['op']) {
      case 'status':
        return view()
      case 'token':
        await m.saveGitHubToken(String(req['token'] ?? ''))
        return view()
      case 'logout':
        githubDevice?.abort.abort()
        githubDevice = null
        await m.forgetGitHubAccount()
        return view()
      case 'device-start': {
        githubDevice?.abort.abort()
        const code = await m.startDeviceLogin()
        githubDevice = { code, abort: new AbortController() }
        void shell.openExternal(code.verificationUri)
        return view()
      }
      case 'device-wait': {
        const current = githubDevice
        if (!current) throw new Error(t('Nenhum login em andamento.'))
        current.wait ??= m.finishDeviceLogin(current.code, { signal: current.abort.signal })
        try {
          await current.wait
        } finally {
          if (githubDevice === current) githubDevice = null
        }
        return view()
      }
      case 'device-cancel':
        githubDevice?.abort.abort()
        githubDevice = null
        return view()
      default:
        throw new Error(t('Operação de conta desconhecida.'))
    }
  })
}

/**
 * A pasta que as ferramentas dos plugins (contributes.tools) veem só leitura em /work: a do código do projeto aberto, a
 * mesma do grupo Código do Explorador, para o caminho de vvpost.file valer dentro da ferramenta.
 */
async function toolWorkspaceDir(): Promise<string | undefined> {
  const dir = await currentRootDir().catch(() => null)
  if (!dir) return undefined
  return (await import('./workspace/project-files')).codeRoot(contentDir ?? dir)
}

/** O grupo Código do Explorador (docs/interface.md): listar uma pasta, ler e gravar um arquivo da pasta do código. */
export function codeFiles(input: unknown): Promise<WorkspaceResult<unknown>> {
  return attempt(async () => {
    const dir = await currentRootDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const req = (input ?? {}) as Record<string, unknown>
    const files = await import('./workspace/project-files')
    const root = files.codeRoot(contentDir ?? dir)
    if (req['op'] === 'list') return files.listCodeDir(root, req['dir'])
    if (req['op'] === 'read') return files.readCodeFile(root, req['file'])
    if (req['op'] === 'write') return files.writeCodeFile(root, { file: req['file'], text: req['text'], version: req['version'] })
    if (req['op'] === 'changes') {
      const project = contentDir ?? dir
      const [inProject, inCode] = await Promise.all([files.changedFiles(project), root === project ? null : files.changedFiles(root)])
      return { project: inProject, code: inCode ?? inProject }
    }
    throw new Error(t('Operação de arquivo desconhecida.'))
  })
}

export function projectGit(input: unknown): Promise<WorkspaceResult<unknown>> {
  return attempt(async () => {
    const dir = await currentRootDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const req = (input ?? {}) as Record<string, unknown>
    const [{ projectLayout }, ops] = await Promise.all([import('@vvpost/core/projects'), import('./workspace/project-git-op')])
    const root = projectLayout(contentDir ?? dir).root
    const str = (k: string) => (typeof req[k] === 'string' ? (req[k] as string) : undefined)
    if (req['op'] === 'setup') {
      const format = str('format')
      if (!format || !(ops.WORKSPACE_FORMATS as readonly string[]).includes(format)) throw new Error(t('Formato de workspace desconhecido: {format}', { format: String(format) }))
      const projects = Array.isArray(req['projects']) ? (req['projects'] as unknown[]).map(String) : undefined
      const result = await ops.setupWorkspace(root, { format: format as 'unico', ...(projects && { projects }), ...(str('base') && { base: str('base') }) })
      await setWorkspaceDir(dir, contentDir)
      return result
    }
    if (req['op'] === 'new') {
      const name = str('name')?.trim()
      if (!name) throw new Error(t('Dê um nome ao projeto.'))
      const result = await ops.newProject(root, { name, ...(str('git') && { git: str('git') }), ...(str('pasta') !== undefined && { pasta: str('pasta') }) })
      await setWorkspaceDir(dir, result.folder)
      return result
    }
    if (!ops.isProjectGitOp(req['op'])) throw new Error(t('Operação de Git desconhecida.'))
    const result = await ops.runProjectGit(root, {
      op: req['op'],
      ...(str('project') && { project: str('project') }),
      ...(str('pasta') !== undefined && { pasta: str('pasta') }),
      ...(str('repo') && { repo: str('repo') }),
      ...(str('name') && { name: str('name') }),
      ...(str('owner') && { owner: str('owner') }),
      ...(typeof req['private'] === 'boolean' && { private: req['private'] }),
      ...(str('query') && { query: str('query') }),
      ...(str('message') && { message: str('message') }),
      ...(str('branch') && { branch: str('branch') })
    })
    if (req['op'] !== 'status' && req['op'] !== 'list') invalidateCatalog()
    return result
  })
}

/** Lê a branch direto de .git/HEAD (também em worktrees, onde .git é um arquivo `gitdir:`). */
async function readBranch(dir: string): Promise<string | null> {
  try {
    let gitDir = join(dir, '.git')
    const pointer = await readFile(gitDir, 'utf8').catch(() => null)
    const match = pointer?.match(/^gitdir:\s*(.+)$/m)
    if (match) gitDir = resolve(dir, match[1]!.trim())
    const head = (await readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
    return head.startsWith('ref: refs/heads/') ? head.slice('ref: refs/heads/'.length) : null
  } catch {
    return null
  }
}

/** Campos marcados com x-sensitive e o .vvpost/privacy.json, para o módulo Secrets. */
export function getSensitiveInventory(): Promise<WorkspaceResult<SensitiveInventory | null>> {
  return attempt(async () => {
    if (!(await currentWorkspaceDir())) return null
    const [ws, { sensitiveInventory }] = await Promise.all([loadCatalog(), import('./workspace/sensitive')])
    return sensitiveInventory(ws, {
      agentDetect: enterprisePolicy()?.agentPiiDetection === true,
      peopleMask: featureDenial('piiVisible') !== null
    })
  })
}

/** Liga ou desliga a detecção para o agente e a máscara para pessoas no .vvpost/privacy.json da pasta aberta. */
export function setPrivacy(input: unknown): Promise<WorkspaceResult<SensitiveInventory | null>> {
  return attempt(async () => {
    if (!(await currentWorkspaceDir())) return null
    const { parsePrivacyChange, writePrivacy } = await import('./workspace/sensitive')
    const change = parsePrivacyChange(input)
    const ws = await loadCatalog()
    await writePrivacy(ws.dir, change)
    // A máscara para pessoas e o MCP relêem o arquivo: a próxima resposta já sai com o estado novo.
    people = null
    const result = await getSensitiveInventory()
    if (!result.ok) throw new Error(result.message)
    return result.value
  })
}

export function getSecretInventory(): Promise<WorkspaceResult<SecretInventory | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return null
    const { secretInventory } = await import('./workspace/vault')
    return secretInventory(dir)
  })
}

export function getWorkspaceState(): Promise<WorkspaceResult<WorkspaceState | null>> {
  return attempt(async () => {
    const dir = await currentRootDir()
    if (!dir) return null
    const ws = await getWorkspace()
    try {
      return await ws.withContentSecrets(await ws.readState(dir), contentDir ?? dir)
    } catch (err) {
      // A pasta lembrada sumiu (apagada, disco removido): volta para a tela inicial. O Git dá NO_FOLDER (antes saía
      // como "Git não encontrado", porque o ENOENT do processo é o mesmo para pasta e executável).
      const code = (err as { code?: unknown }).code
      if (code === 'ENOENT' || code === 'NO_FOLDER') return null
      throw err
    }
  })
}

export function openWorkspace(win: BrowserWindow | null): Promise<WorkspaceResult<WorkspaceState | null>> {
  return attempt(async () => {
    const picked = await showOpen(win, {
      title: t('Abrir workspace'),
      buttonLabel: 'Abrir',
      properties: ['openDirectory', 'createDirectory']
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    const ws = await getWorkspace()
    const { dir, content } = await foldersFor(picked.filePaths[0])
    await setWorkspaceDir(dir, content)
    return ws.withContentSecrets(await ws.readState(dir), content ?? dir)
  })
}

export function cloneWorkspace(win: BrowserWindow | null, url: string): Promise<WorkspaceResult<WorkspaceState | null>> {
  return attempt(async () => {
    const ws = await getWorkspace()
    const picked = await showOpen(win, {
      title: t('Clonar {x1} em…', { x1: ws.repoNameFromUrl(url) }),
      buttonLabel: 'Clonar aqui',
      properties: ['openDirectory', 'createDirectory']
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    const dir = await ws.cloneInto(picked.filePaths[0], url)
    await setWorkspaceDir(dir)
    return ws.readState(dir)
  })
}

export const initWorkspace = () => inWorkspace((ws, dir) => ws.initRepository(dir))

const getTemplates = () => import('./workspace/templates')

export const listProjectTemplates = async (): Promise<ProjectTemplate[]> => (await getTemplates()).projectTemplates()

export function createProject(
  win: BrowserWindow | null,
  template: unknown,
  git: boolean,
  shape: { format?: unknown; projects?: string[]; base?: unknown; baseMode?: 'editar' } = {}
): Promise<WorkspaceResult<WorkspaceState | null>> {
  return attempt(async () => {
    const templates = await getTemplates()
    const base = typeof shape.base === 'string' ? shape.base.trim() : ''
    if (!base && !templates.isProjectTemplate(template)) throw new Error(t('Modelo de projeto desconhecido.'))
    const picked = await showOpen(win, {
      title: t('Pasta do projeto novo (vazia)'),
      buttonLabel: t('Criar o projeto aqui'),
      properties: ['openDirectory', 'createDirectory']
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    const dir = picked.filePaths[0]
    const ops = await import('./workspace/project-git-op')
    const format = typeof shape.format === 'string' && (ops.WORKSPACE_FORMATS as readonly string[]).includes(shape.format) ? (shape.format as 'unico') : null
    // O assistente (docs/git-workspace.md, Formatos do workspace): começar de um repositório do VVPost que já existe
    // (editar: só o clone; estender: o clone vira o Compartilhado e os projetos nascem no formato) ou de um modelo.
    if (base) {
      const { readdir } = await import('node:fs/promises')
      if ((await readdir(dir).catch(() => [])).length) throw new Error(t('Escolha uma pasta vazia para clonar {repo}.', { repo: base }))
      if (shape.baseMode === 'editar') await ops.runProjectGit(dir, { op: 'clone', project: '/', repo: base })
      else await ops.setupWorkspace(dir, { format: format ?? 'hibrido', base, ...(shape.projects && { projects: shape.projects }) })
    } else {
      await templates.createFromTemplate(dir, template as Parameters<typeof templates.createFromTemplate>[1])
      if (format) await ops.setupWorkspace(dir, { format, ...(shape.projects && { projects: shape.projects }) })
    }
    const ws = await getWorkspace()
    // Dentro de um repositório que já existe (monorepo), o projeto entra nele em vez de aninhar outro.
    const state = await ws.readState(dir)
    await setWorkspaceDir(dir)
    return git && !format && !base && !state.isRepo ? ws.initRepository(dir) : format || base ? ws.readState(dir) : state
  })
}

export const diffWorkspaceFile = (path: string): Promise<WorkspaceResult<FileDiff>> =>
  inGitPanel((ws, dir) => ws.diffFile(dir, path))

export const saveWorkspaceSecrets = (values: { environmentId: string; variable: string; value: string }[]) =>
  inWorkspace((ws, dir, content) => ws.saveSecrets(content, values, dir))

/** Um segredo trocado muda credenciais: o cache de tokens da auth headless é descartado. */
export const replaceWorkspaceSecret = (value: { environmentId: string; variable: string; value: string }) =>
  inWorkspace(async (ws, dir, content) => {
    const state = await ws.replaceSecret(content, value, dir)
    auth?.clear()
    return state
  })

/**
 * O botão Gerar do módulo Secrets: as mesmas regras do `vvpost secrets gen` (o core é um só), no cofre do projeto aberto.
 * A entrada vem do renderer: confere tipos antes. Rotação troca credencial: o cache de tokens sai, como no replace.
 */
export const generateWorkspaceSecret = (input: unknown) =>
  inWorkspace(async (_ws, _dir, content): Promise<GeneratedSecretInfo> => {
    const i = (input ?? {}) as Record<string, unknown>
    const { isSecretFormat } = await import('@vvpost/core/secret-recipes')
    if (typeof i['environmentId'] !== 'string' || typeof i['variable'] !== 'string' || typeof i['format'] !== 'string' || !isSecretFormat(i['format'])) {
      throw new Error(t('Pedido de geração inválido.'))
    }
    if (i['size'] !== undefined && typeof i['size'] !== 'number') throw new Error(t('Pedido de geração inválido.'))
    const [{ loadWorkspace }, { generateSecret }] = await Promise.all([import('@vvpost/core/connectors/workspace'), import('./project/generated-secrets')])
    const r = await generateSecret(await loadWorkspace(content), {
      environmentId: i['environmentId'],
      variable: i['variable'],
      format: i['format'],
      ...(typeof i['size'] === 'number' && { size: i['size'] }),
      ...(i['rotate'] === true && { rotate: true })
    })
    if (r.rotated) auth?.clear()
    return { format: r.format, length: r.length, rotated: r.rotated, ...(r.publicKey && { publicKey: r.publicKey }) }
  })

export const setEnvironmentVariable = (input: { environmentId: string; name: string; value: string | number | boolean }) =>
  inWorkspace((ws, _dir, content) => ws.setEnvironmentVariable(content, input))

export const commitWorkspace = (message: string, paths: string[]): Promise<WorkspaceResult<GitCommitOutcome>> =>
  inGitPanel((ws, dir) => ws.commitPaths(dir, message, paths))

/**
 * Hook de pre-commit com o leak guard: commits do terminal ou da IDE passam pela mesma
 * conferência do commit pelo app. Sem `vvpost` no PATH, o hook roda o CLI deste app.
 */
export const installCommitHook = () =>
  inWorkspace(async (_ws, dir) => {
    const { installPreCommitHook } = await import('./workspace/commit-guard')
    return installPreCommitHook(dir, [process.execPath, join(__dirname, 'cli.js')])
  })

export const checkoutBranch = (name: string) => inGitPanel((ws, dir) => ws.checkout(dir, name))

export const fastForwardBranch = (name: string) => inWorkspace((ws, dir) => ws.fastForward(dir, name))

export const createBranch = (name: string) => inGitPanel((ws, dir) => ws.createBranch(dir, name))

export const syncWorkspace = (action: GitSyncAction) => inGitPanel((ws, dir) => ws.sync(dir, action))

export const readConflict = (path: string): Promise<WorkspaceResult<ConflictFile>> =>
  inGitPanel((ws, dir) => ws.readConflict(dir, path))

export const resolveConflict = (path: string, resolution: ConflictResolution) =>
  inGitPanel((ws, dir) => ws.resolveConflict(dir, path, resolution))

export const finishMerge = () => inGitPanel((ws, dir) => ws.finishMerge(dir))

export const abortMerge = () => inGitPanel((ws, dir) => ws.abortMerge(dir))

/** Conectores e ambientes do workspace aberto, relidos do disco. null sem workspace. */
export function getConnectorCatalog(): Promise<WorkspaceResult<ConnectorCatalog | null>> {
  return attempt(async () => {
    if (!(await currentWorkspaceDir())) return null
    void ensureWatcher()
    return (await getConnectors()).summarizeWorkspace(await loadCatalog({ fresh: true }))
  })
}

/**
 * Bases dos outros projetos do workspace, com id "<projeto>:<id>", para o Flow Studio oferecer
 * no conector de um nó. Vazio fora de um projeto. Lidas só quando o Flow Studio pede.
 */
export function getProjectBases(): Promise<WorkspaceResult<CatalogConnector[]>> {
  return attempt(async () => {
    if (!(await currentWorkspaceDir())) return []
    const mod = await getConnectors()
    const { ws, ids } = await mod.otherProjectBases(await loadCatalog())
    if (!ids.length) return []
    const wanted = new Set(ids)
    return mod.summarizeWorkspace(ws).connectors.filter((c) => wanted.has(c.id))
  })
}

/**
 * Connector Registry e documentação viva: o mesmo catálogo do Quick Request,
 * com a camada de cada arquivo, os *.connector.vvpost.md e os corpos conferidos com o bodySchema.
 */
export function getConnectorRegistry(): Promise<WorkspaceResult<ConnectorRegistry | null>> {
  return attempt(async () => {
    if (!(await currentWorkspaceDir())) return null
    // O que a IA mudou em auth ou destino vem por listAiReview (painel de revisão do Catálogo).
    return (await getConnectors()).buildRegistry(await loadCatalog({ fresh: true }))
  })
}

/** O lint do projeto (lint/index.ts), para o painel do Catálogo. Carregado só quando o painel pede. */
export function lintWorkspace(): Promise<WorkspaceResult<LintReport | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return null
    const result = await (await import('./lint')).lintWorkspace(dir, { ws: await loadCatalog({ fresh: true }) })
    const { drift: _drift, ...report } = result
    return { ...report, findings: result.findings.map(({ pointer: _pointer, path: _path, documentationUrl: _url, ...f }) => f) }
  })
}

/** Corrige os diagramas de arquitetura que o lint achou divergentes (botão do painel Lint). */
export function fixDiagrams(apply: boolean): Promise<WorkspaceResult<DiagramFixReport | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return null
    const ws = await loadCatalog({ fresh: true })
    const lint = await import('./lint')
    const { drift } = await lint.lintWorkspace(dir, { ws, noHistory: true })
    const plan = await (await import('./lint/architecture')).fixDiagrams(dir, drift, { apply, ws })
    return plan
  })
}

/** Alterações da IA pelo MCP aguardando a revisão do usuário (project/review.ts). */
export function listAiReview(): Promise<WorkspaceResult<AiReviewItem[]>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return []
    const review = await import('./project/review')
    // Fluxos com código ainda não revisado nesta máquina (de antes da marca, ou vindos do Git) também aparecem.
    await review.markUnreviewedFlows(dir)
    // Com a revisão no console, o pedido sai daqui também (a IA pode nem ter chamado o MCP de novo).
    const central = await centralReview(dir)
    const marks = await review.readReviewMarks(dir)
    if (!Object.keys(marks).length) return []
    const [ws, flows] = await Promise.all([loadCatalog({ fresh: true }), (await getFlows()).loadFlows(dir)])
    return Object.entries(marks)
      .map(([key, mark]): AiReviewItem => {
        const flow = key.startsWith('flow:')
        const id = flow ? key.slice('flow:'.length) : key
        const name = flow ? flows.flows.find((f) => f.flow.id === id)?.flow.name : ws.connectors.get(id)?.name
        return {
          key,
          kind: flow ? 'flow' : 'connector',
          id,
          ...(name && { name }),
          at: mark.at,
          ...(mark.reason && { reason: mark.reason }),
          ...(central && { central: true }),
          ...(mark.request !== undefined && { request: mark.request }),
          ...(mark.file && { file: mark.file }),
          ...(mark.unreviewed && { unreviewed: true })
        }
      })
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id))
  })
}

/** Teto do diff do aviso de revisão: acima disso, o app só abre o recurso. */
const MAX_REVIEW_DIFF_BYTES = 512 * 1024

/**
 * O arquivo de uma alteração da IA antes dela (guardado na marca) e agora, para o aviso de revisão
 * mostrar o diff. null quando a marca não existe mais ou não sabe o arquivo.
 */
export function diffAiReview(key: string): Promise<WorkspaceResult<AiReviewDiff | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return null
    const mark = (await (await import('./project/review')).readReviewMarks(dir))[key]
    if (!mark?.file) return null
    const path = resolve(dir, mark.file)
    // A marca é um arquivo local que outro processo grava: o caminho não sai da raiz do workspace.
    const root = (await currentRootDir()) ?? dir
    const rel = relative(root, path)
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null
    const hasBefore = mark.before !== undefined
    const size = await stat(path).then((s) => s.size, () => null)
    if (size !== null && size > MAX_REVIEW_DIFF_BYTES) return { key, path: mark.file, before: null, after: null, hasBefore, tooLarge: true }
    const after = size === null ? null : await readFile(path, 'utf8')
    return { key, path: mark.file, before: mark.before ?? null, after, hasBefore }
  })
}

/** O usuário confirmou no app as alterações da IA: sem `keys`, todas. */
export function approveAiReview(keys?: string[]): Promise<WorkspaceResult<string[]>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    if (await centralReview(dir)) {
      throw new Error(t('POLICY_DENIED: a política do agente da organização manda aprovar no console do Control Plane. O pedido de revisão foi aberto lá.'))
    }
    return (await import('./project/review')).clearReviewMarks(dir, keys)
  })
}

/**
 * Política do agente vinda do Control Plane (mcp/central.ts), para o MCP do app e a revisão das
 * alterações da IA. Aberta uma vez, com a conta corporativa do app; null sem Control Plane.
 */
let appAgent: Promise<import('./mcp/central').CentralAgentPolicy | null> | null = null
function appAgentPolicy(): Promise<import('./mcp/central').CentralAgentPolicy | null> {
  appAgent ??= import('./mcp/central').then(async (c) => {
    const log = (line: string) => console.error(`[vvpost-mcp] ${line}`)
    let declared: OrganizationRef | null
    try {
      declared = await workspaceOrganization()
    } catch (err) {
      // Um organization.json inválido não vira "sem política".
      return c.centralAgentPolicy(c.unavailableSession((err as Error).message), log)
    }
    const session = await c
      .openAgentSession({ surface: 'app' }, undefined, declared)
      .catch((err: Error) => c.unavailableSession(t('módulo Enterprise: {message}', { message: err.message })))
    return session ? c.centralAgentPolicy(session, log) : null
  })
  return appAgent
}

/** A organização que o workspace aberto declara (.vvpost/organization.json): o projeto vence a raiz. */
async function workspaceOrganization(): Promise<OrganizationRef | null> {
  const [dir, root] = await Promise.all([currentWorkspaceDir(), currentRootDir()])
  if (!dir || !root) return null
  return readOrganization([...new Set([dir, root])])
}

let organizationApplied = false

/** Passa ao módulo Enterprise a organização do workspace, para a conta corporativa do app seguir o Control Plane dela. */
export async function applyWorkspaceOrganization(): Promise<void> {
  const declared = await workspaceOrganization().catch((err: Error) => {
    console.error(err.message)
    return null
  })
  // Sem organização declarada agora nem antes, o módulo nem é carregado (fora do caminho do boot).
  if (!declared && !organizationApplied) return
  organizationApplied = declared !== null
  const mod = await loadEnterpriseModule().catch(() => null)
  try {
    mod?.organization?.use(declared)
  } catch (err) {
    console.error((err as Error).message)
  }
}

/**
 * Dados pessoais também para quem usa o app (@vvpost/core/pii-people): com o people.mask do
 * .vvpost/privacy.json ou com piiVisible desligado pela organização (ou VVPOST_DISABLE_FEATURES),
 * o que chega à interface e ao histórico vem mascarado. null: nada a mascarar.
 */
let people: { ws: LoadedWorkspace; policy: boolean; masker: Promise<PiiMasker | null> } | null = null
export async function peopleView(): Promise<PiiMasker | null> {
  let ws: LoadedWorkspace
  try {
    ws = await loadCatalog()
  } catch {
    return null
  }
  const { featureDenial } = await import('@vvpost/core/policy/features')
  const policy = featureDenial('piiVisible') !== null
  if (people?.ws !== ws || people.policy !== policy) {
    const dirs = [ws.dir, ...(ws.root ? [ws.root] : [])]
    const masker = import('@vvpost/core/pii').then((p) =>
      // Um privacy.json inválido não derruba a tela: erra para o lado seguro, com os campos marcados
      // mascarados (sem detecção), e fica no log.
      p.peopleMasker(ws, dirs, policy).catch((err: Error) => (console.error('privacy.json:', err.message), p.peopleMasker(ws, [], true)))
    )
    people = { ws, policy, masker }
  }
  return people.masker
}

/**
 * Recursos desligados pela organização (enterprise/features.ts): a sessão do módulo segue a conta
 * do app e a organização do workspace aberto, e reabre quando o workspace muda. A interface lê o
 * estado no IdentityState e é avisada a cada mudança.
 */
let features: { session: import('./enterprise/control-plane').FeaturePolicySession | null; off?: () => void } | null = null
let featuresOpening: Promise<void> | null = null
export function connectFeaturePolicy(): Promise<void> {
  const run = (featuresOpening ?? Promise.resolve()).then(async () => {
    const f = await import('./enterprise/features')
    let session: import('./enterprise/control-plane').FeaturePolicySession | null
    try {
      session = await f.openFeaturePolicy({ surface: 'app' }, undefined, await workspaceOrganization())
    } catch (err) {
      // Um organization.json inválido não vira "sem política".
      session = f.unavailableFeatures((err as Error).message)
    }
    const previous = features
    const changed = () => {
      enforceFeatures()
      refreshIdentity()
    }
    features = { session, ...(session?.onChange && { off: session.onChange(changed) }) }
    f.applyFeaturePolicy(session)
    previous?.off?.()
    await previous?.session?.close().catch(() => undefined)
    changed()
  })
  featuresOpening = run.catch((err: Error) => console.error('Política de recursos:', err.message))
  return featuresOpening
}

/** O que estava ligado e a política acabou de desligar para (servidores locais e conexões realtime). */
function enforceFeatures(): void {
  if (mcp && featureDenial('mcp')) void setMcpServer(false)
  if (relayInstance?.active() && featureDenial('mcp')) void relayInstance.down()
  if (mock && featureDenial('mockServer')) void setMockServer(false)
  if (webhooks && featureDenial('webhooks')) void setWebhookServer(false)
  if (engine && engineState.mode !== 'enterpriseProxy' && featureDenial('secretEmulator')) void setSecretEngine(false)
  if (realtime.size && featureDenial('protocols')) closeAllRealtime()
}

/** A revisão é aprovada no console (ou, sem a política, não pode ser aprovada aqui). Abre o pedido. */
async function centralReview(dir: string): Promise<boolean> {
  const central = await appAgentPolicy()
  if (!central) return false
  const { effectiveAgentPolicy } = await import('./mcp/central')
  if (!effectiveAgentPolicy({}, central.state()).centralReview) return false
  await central.syncReviews(dir)
  return true
}

/** Documentação rica (core/docs): outro chunk sob demanda, como o registry. */
const getDocs = () => import('@vvpost/core/docs')

/** O modelo do projeto e o logo; um logo que não dá para ler vira problema, não erro. */
async function docsTemplate(dir: string, config?: DocsConfig, output = false) {
  const docs = await getDocs()
  const project = await docs.loadDocsProject(dir)
  // output: o formato da saída, com o do tipo da página por baixo do modelo (contributes.docTypes[].output).
  const use = config ?? (output ? (await docs.typeOutputConfig(project.config, project.source)).config : project.config)
  const issues = [...project.configIssues]
  let logo: string | undefined
  if (use.logo) {
    try {
      logo = await docs.readDocsLogo(dir, use.logo)
    } catch (err) {
      issues.push({ file: use.logo, message: (err as Error).message })
    }
  }
  // Os tokens da marca (theme.tokens): resolvidos sempre que o projeto tem um arquivo, para o editor
  // mostrar o que viria; o PDF e a visualização só usam com theme.tokens no modelo.
  const resolved = await (await import('@vvpost/core/brand')).loadDocsBrand(dir, use).catch((err: Error) => ({
    theme: null,
    issues: [{ file: 'brand', message: err.message }]
  }))
  if (use.theme?.tokens) issues.push(...resolved.issues)
  const brand = resolved.theme ?? undefined
  return { project, config: use, logo, issues, ...(brand && { brand }) }
}

async function generateDocsFor(scope: DocScope, generated = false, diagramOrigins = false, lang?: string): Promise<GeneratedDocs & { ws: LoadedWorkspace }> {
  const dir = await currentWorkspaceDir()
  if (!dir) throw new Error(t('Nenhum workspace aberto.'))
  const [docs, flows] = await Promise.all([getDocs(), getFlows()])
  const ws = await loadCatalog({ fresh: true })
  const flowCatalog = await flows.loadFlows(dir)
  const [{ project, logo, brand }, files] = await Promise.all([docsTemplate(dir), docs.listDocsFiles(dir)])
  // O idioma pedido vale quando alguma página tem a tradução; senão, sai o nativo.
  const native = docs.normalizeLanguage(project.config.language ?? '') ?? docs.DEFAULT_DOCS_LANGUAGE
  const available = [native, ...docs.translatedLanguages([...files.markdown.map((f) => f.file), ...files.diagrams], native)]
  const asked = lang ? docs.normalizeLanguage(lang) : null
  const current = asked && available.includes(asked) ? asked : native
  const translated = current !== native ? { lang: current } : {}
  const options = { generator: `VVPost ${app.getVersion()}` }
  const result = await docs.generateDocumentation(ws, flowCatalog, scope, { ...options, ...translated })
  // O documento do projeto (docs/projeto.md) é a documentação do projeto quando existe.
  const composed =
    scope.kind === 'project' && project.source !== null && !generated
      ? await docs.composeDocumentation(ws, flowCatalog, {
          ...options,
          ...translated,
          source: project.source,
          sourceFile: project.sourceFile,
          config: project.config,
          diagramOrigins
        })
      : undefined
  return {
    ...result,
    template: { config: composed?.output?.config ?? project.config, ...(logo && { logo }), ...(brand && { brand }) },
    ...(composed && { composed }),
    languages: { native, available, current },
    ws
  }
}

/** Documentação de um nível da hierarquia: o modelo para a visualização e o Markdown. */
export function generateDocs(scope: DocScope, lang?: string): Promise<WorkspaceResult<GeneratedDocs>> {
  return attempt(async () => {
    // Na tela, cada diagrama escrito sai com a origem, para o botão Editar gravar no lugar certo.
    const { ws: _ws, ...docs } = await generateDocsFor(scope, false, true, lang)
    return docs
  })
}

/** Nome sugerido: o título sem acento; numa tradução, com o idioma antes da extensão (guia.en.pdf). */
const docsFileName = (title: string, ext: string, lang?: string) =>
  `${title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'documentacao'}${lang ? `.${lang}` : ''}.${ext}`

async function askDocsPath(win: BrowserWindow | null, title: string, ext: 'md' | 'pdf', lang?: string): Promise<string | null> {
  const options: SaveDialogOptions = {
    title: ext === 'md' ? t('Salvar documentação em Markdown') : t('Salvar documentação em PDF'),
    buttonLabel: 'Salvar',
    defaultPath: join(app.getPath('documents'), docsFileName(title, ext, lang)),
    filters: [ext === 'md' ? { name: 'Markdown', extensions: ['md'] } : { name: 'PDF', extensions: ['pdf'] }]
  }
  const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  return picked.canceled || !picked.filePath ? null : picked.filePath
}

/** Grava o .md gerado de novo no main (o conteúdo não vem do renderer). */
export async function saveDocsMarkdown(win: BrowserWindow | null, scope: DocScope, generated = false, lang?: string): Promise<DocsSaveResult> {
  try {
    const { document, markdown, composed, languages } = await generateDocsFor(scope, generated, false, lang)
    const suffix = languages.current !== languages.native ? languages.current : undefined
    const path = await askDocsPath(win, composed?.title ?? document.title, 'md', suffix)
    if (!path) return { ok: false, reason: 'canceled' }
    await writeFile(path, composed?.markdown ?? markdown)
    return { ok: true, path }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/**
 * Página de impressão no formato do modelo, conferida contra os segredos do workspace: o HTML
 * vem do renderer (Markdown sanitizado e diagramas em SVG), o estilo, a capa, o cabeçalho e o
 * rodapé vêm do modelo, lido aqui.
 */
async function printableDocs(title: string, html: string, cover: boolean, config?: DocsConfig) {
  const pdf = await import('./docs/pdf')
  if (Buffer.byteLength(html) > pdf.MAX_PDF_HTML_BYTES) throw new Error(t('documento grande demais para o PDF'))
  const dir = await currentWorkspaceDir()
  if (!dir) throw new Error(t('Nenhum workspace aberto.'))
  const [{ createSecretSanitizer }, { printDate, printLayout }, ws, template] = await Promise.all([
    import('@vvpost/core/sanitizer'),
    import('@vvpost/core/docs/theme'),
    loadCatalog({ fresh: true }),
    docsTemplate(dir, config, true)
  ])
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  // Com design, o estilo e as fontes vêm dele (conferidos no core): a Página paginada e o PDF usam a mesma página.
  const design = template.config.design ? { css: await (await getDocs()).loadDesignCss(dir, template.config.design, await designSourcesFor(dir)) } : undefined
  const layout = printLayout(
    template.config,
    { title, project: basename(dir), date: printDate(template.config.language), lang: template.config.language, ...(template.logo && { logo: template.logo }) },
    { cover: cover && template.config.cover !== false, ...(template.config.theme?.tokens && template.brand && { brand: template.brand }), ...(design && { design }) }
  )
  const page = pdf.printDocument(title, html, layout)
  if (sanitizer.leaks(page.replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/g, '')) || sanitizer.leaks(title)) {
    throw new Error(t('o documento teria o valor de uma credencial; nada foi gravado'))
  }
  return { page, layout, pdf }
}

/**
 * PDF da visualização, no formato do modelo do projeto: o renderer manda o HTML do documento
 * (Markdown sanitizado e os diagramas já em SVG), conferido aqui contra os segredos do workspace
 * antes de imprimir. `cover`: o documento do projeto, com a capa do modelo.
 */
export async function saveDocsPdf(win: BrowserWindow | null, title: string, html: string, cover = false, lang?: string): Promise<DocsSaveResult> {
  try {
    const { page, layout, pdf } = await printableDocs(title, html, cover)
    const path = await askDocsPath(win, title, 'pdf', lang ? ((await getDocs()).normalizeLanguage(lang) ?? undefined) : undefined)
    if (!path) return { ok: false, reason: 'canceled' }
    await writeFile(path, await pdf.htmlToPdf(page, layout))
    return { ok: true, path }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }
}

/** Rascunho do editor vindo do renderer: o modelo validado pelo schema e o texto. */
async function parseDocsDraft(draft: unknown): Promise<DocsDraft> {
  const d = draft as Partial<DocsDraft> | null
  if (!d || typeof d !== 'object' || typeof d.source !== 'string') throw new Error(t('rascunho de documentação inválido'))
  if (Buffer.byteLength(d.source) > 1024 * 1024) throw new Error(t('o documento passa de 1 MB'))
  return { config: (await getDocs()).parseDocsConfig(d.config), source: d.source }
}

/** A aba Backend da Documentação (backend-view.ts): cobertura, contrato e o sync pendente, sem gravar. */
export function backendOverview(): Promise<WorkspaceResult<BackendOverview>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    return (await import('./backend-view')).backendOverview(dir, await loadCatalog({ fresh: true }))
  })
}

/** Grava o contrato do backend como o `vvpost backend init|sync|migrate` (botões da aba Backend). */
export function backendApply(action: unknown): Promise<WorkspaceResult<BackendApplyResult>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    if (action !== 'init' && action !== 'sync' && action !== 'migrate') throw new Error(t('ação do contrato inválida: {action}', { action: String(action) }))
    return (await import('./backend-view')).backendApply(dir, action)
  })
}

/** Importar AsyncAPI da aba Backend: a spec escolhida entra no contrato como objetos declared (backend-import.ts). */
export function backendImportAsyncApi(win: BrowserWindow | null): Promise<WorkspaceResult<ContractImportResult | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const picked = await showOpen(win, {
      title: t('Importar AsyncAPI no contrato do backend'),
      buttonLabel: t('Importar'),
      properties: ['openFile'],
      filters: [{ name: 'AsyncAPI', extensions: ['yaml', 'yml', 'json'] }]
    })
    const path = picked.canceled ? undefined : picked.filePaths[0]
    if (!path) return null
    const [{ readImportFile }, { importAsyncApiToContract }] = await Promise.all([import('./importers/source'), import('./backend-import')])
    return importAsyncApiToContract(dir, { file: basename(path), data: await readImportFile(path) })
  })
}

/** Exportar AsyncAPI da aba Backend: o `vvpost docs asyncapi --out` no arquivo que a pessoa escolher. */
export function backendExportAsyncApi(win: BrowserWindow | null): Promise<WorkspaceResult<{ file: string; channels: number } | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const options: SaveDialogOptions = {
      title: t('Exportar o AsyncAPI da mensageria do código'),
      buttonLabel: t('Exportar'),
      defaultPath: join(dir, 'asyncapi.yaml'),
      filters: [
        { name: 'YAML', extensions: ['yaml', 'yml'] },
        { name: 'JSON', extensions: ['json'] }
      ]
    }
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    if (picked.canceled || !picked.filePath) return null
    const { asyncApiText } = await import('./cli/docs-asyncapi')
    const built = await asyncApiText(dir, { json: /\.json$/i.test(picked.filePath) })
    if (!built) throw new Error(t('Nenhuma fila ou tópico no código do repositório.'))
    await writeFile(picked.filePath, built.text, 'utf8')
    return { file: picked.filePath, channels: built.channels }
  })
}

/** O `vvpost sync --code` da aba Backend: sem apply só lista; com apply troca nas páginas o nome que mudou no código. */
export function syncCode(apply: boolean): Promise<WorkspaceResult<CodeSyncResult>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const result = await (await import('./terminal-parity')).syncCode(dir, apply, await loadCatalog())
    if (apply && result.applied.length) invalidateCatalog()
    return result
  })
}

/** O `vvpost sync --done` da aba Backend. */
export function markCodeSynced(): Promise<WorkspaceResult<{ commit: string; file: string }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    return (await import('./terminal-parity')).markCodeSynced(dir)
  })
}

/** A busca da Documentação: a mesma do `vvpost search` e do `search_docs`. */
export function searchDocs(query: unknown): Promise<WorkspaceResult<AppSearchResult>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const text = typeof query === 'string' ? query.trim().slice(0, 500) : ''
    if (!text) return { hits: [], matched: 0, units: 0 }
    const [ws, flows] = await Promise.all([loadCatalog(), getFlows().then((f) => f.loadFlows(dir))])
    return (await import('./terminal-parity')).searchDocs(dir, ws, flows.flows, text)
  })
}

/** A prontidão do módulo Secrets: o `vvpost doctor`, com o proxy das configurações do app. */
export function checkReadiness(probe: boolean): Promise<WorkspaceResult<ReadinessReport>> {
  return attempt(async () => {
    const [ws, config] = await Promise.all([loadCatalog({ fresh: true }), getHttpSettingsModule().then((m) => m.httpClientConfig())])
    return (await import('./terminal-parity')).readiness(ws, { probe, ...(config.proxy && { proxy: config.proxy }) })
  })
}

/** Modelo, documento-fonte e arquivos do workspace para o editor de documentação. */
export function docsProject(): Promise<WorkspaceResult<DocsProjectState>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const docs = await getDocs()
    const [{ project, logo, issues, brand }, files, templates] = await Promise.all([
      docsTemplate(dir),
      docs.listDocsFiles(dir),
      docs.listDocTemplates(dir, userDocTemplatesDir())
    ])
    return {
      config: project.config,
      ...(logo && { logo }),
      ...(brand && { brand }),
      configExists: project.configExists,
      configIssues: [...issues, ...templates.issues],
      sourceFile: project.sourceFile,
      source: project.source,
      starter: docs.DOCS_STARTER_SOURCE,
      markdownFiles: files.markdown,
      imageFiles: files.images,
      diagramFiles: files.diagrams,
      directives: [...docs.DOC_DIRECTIVES],
      templates: templates.templates.map(templateSummary)
    }
  })
}

/**
 * Grava o modelo (vvpost.docs.json) e o documento-fonte. Os dois vão para o Git: nada com
 * valor de segredo do workspace é gravado.
 */
export function saveDocsProject(draft: unknown): Promise<WorkspaceResult<{ files: string[] }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const draftValue = await parseDocsDraft(draft)
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    const { files } = await docs.writeDocsProject(ws, draftValue)
    return { files }
  })
}

/** Modelos de documentação do usuário: valem em todo projeto aberto neste computador. */
const userDocTemplatesDir = () => join(app.getPath('userData'), 'doc-templates')

const templateSummary = (tt: { id: string; name: string; description: string; origin: DocTemplateSummary['origin']; file?: string }): DocTemplateSummary => ({
  id: tt.id,
  name: tt.name,
  description: tt.description,
  origin: tt.origin,
  ...(tt.file && { file: tt.file })
})

/** Rascunho que um modelo dá ao projeto, mantendo o que identifica o projeto. */
export function applyDocsTemplate(id: string, current: unknown): Promise<WorkspaceResult<DocsDraft>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const docs = await getDocs()
    const { templates } = await docs.listDocTemplates(dir, userDocTemplatesDir())
    const template = templates.find((tt) => tt.id === id)
    if (!template) throw new Error(t('modelo "{id}" não existe', { id }))
    return docs.applyDocTemplate(template, docs.parseDocsConfig(current))
  })
}

/** Grava o documento atual como modelo próprio, no projeto ou na pasta do usuário. */
export function saveDocsTemplate(input: unknown): Promise<WorkspaceResult<DocTemplateSummary>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const i = input as Partial<DocsTemplateInput> | null
    if (!i || typeof i !== 'object' || (i.origin !== 'project' && i.origin !== 'user')) throw new Error(t('modelo inválido'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    const saved = await docs.saveDocTemplate(
      ws,
      { name: String(i.name ?? ''), ...(typeof i.description === 'string' && { description: i.description }), config: i.config, source: String(i.source ?? '') },
      i.origin === 'user' ? { origin: 'user', dir: userDocTemplatesDir() } : { origin: 'project' }
    )
    return templateSummary(saved)
  })
}

/** Ícones e blocos dos plugins ligados para o editor de diagramas (só dados; nenhum processo sobe). */
export const diagramCatalog = (): Promise<WorkspaceResult<DiagramCatalog>> => attempt(async () => (await getPlugins()).diagramCatalog())

/** Um diagrama .mmd do workspace, para o editor de diagramas. */
export function readDiagram(file: unknown): Promise<WorkspaceResult<string>> {
  return attempt(async () => {
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return docs.readDiagram(ws, String(file ?? ''))
  })
}

/**
 * Grava um diagrama do editor onde ele vive (bloco ```mermaid de um Markdown ou arquivo .mmd),
 * conferindo que nada mudou desde a abertura. Recusa segredo e caminho fora do workspace.
 */
export function saveDiagram(input: unknown): Promise<WorkspaceResult<{ file: string; line?: number }>> {
  return attempt(async () => {
    const i = input as Partial<DiagramSaveInput> | null
    if (!i || typeof i !== 'object' || typeof i.file !== 'string' || typeof i.code !== 'string') throw new Error(t('diagrama inválido'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return docs.writeDiagram(ws, {
      file: i.file,
      code: i.code,
      ...(typeof i.line === 'number' && { line: i.line }),
      ...(typeof i.previous === 'string' && { previous: i.previous }),
      ...(i.create === true && { create: true })
    })
  })
}

/** Documentos .md e diagramas .mmd do workspace, para o explorador (sem modelos nem logo). */
export function artifact(input: import('@shared/ipc').ArtifactInput): Promise<WorkspaceResult<import('@shared/ipc').ArtifactView>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const ws = await loadCatalog({ fresh:true })
    const { openArtifact } = await import('./artifacts')
    const valid = async () => (await currentWorkspaceDir()) === dir
    if(ws.dir !== dir || !(await valid())) throw Error('ARTIFACT_PROJECT_CHANGED')
    return openArtifact(ws,input,valid,appMcpOptions)
  })
}

export function docsFiles(): Promise<WorkspaceResult<DocsFileList>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const docs = await getDocs()
    const [files, project, brand] = await Promise.all([
      docs.listDocsFiles(dir),
      docs.loadDocsProject(dir),
      import('@vvpost/core/brand').then((b) => b.listBrandFiles(dir)).catch(() => [] as string[])
    ])
    return {
      markdown: files.markdown.map((f) => f.file),
      diagrams: files.diagrams,
      artifacts: files.artifacts,
      sourceFile: project.sourceFile,
      language: docs.normalizeLanguage(project.config.language ?? '') ?? docs.DEFAULT_DOCS_LANGUAGE,
      staleTranslations: files.markdown.filter((f) => f.translationOf?.stale).map((f) => f.file),
      extendsOf: Object.fromEntries(files.markdown.flatMap((f) => (f.extends ? [[f.file, f.extends]] : []))),
      brand
    }
  })
}

/** Um arquivo de tokens da marca para a aba própria (só os da lista do projeto). */
export function readBrandFile(file: unknown): Promise<WorkspaceResult<import('@vvpost/core/brand').BrandFileView>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    return (await import('@vvpost/core/brand')).readBrandFile(dir, String(file ?? ''))
  })
}

/** O código do frontend contra os tokens, sob pedido da aba (pode ler milhares de arquivos). */
export function brandFindings(): Promise<WorkspaceResult<{ items: import('@vvpost/core/brand').BrandItem[]; scanned: number }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    return (await import('@vvpost/core/brand')).brandCodeFindings(dir)
  })
}

/** Grava o arquivo de tokens da aba: JSON válido, sem segredo do workspace, sem sobrescrever mudança feita fora. */
export function saveBrandFile(input: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => {
    const i = input as { file?: unknown; text?: unknown; previous?: unknown } | null
    if (!i || typeof i.file !== 'string' || typeof i.text !== 'string') throw new Error(t('arquivo de tokens inválido'))
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const [brand, { createSecretSanitizer }, ws] = await Promise.all([import('@vvpost/core/brand'), import('@vvpost/core/sanitizer'), loadCatalog({ fresh: true })])
    const sanitizer = createSecretSanitizer()
    sanitizer.addWorkspace(ws)
    return brand.writeBrandFile(dir, { file: i.file, text: i.text, ...(typeof i.previous === 'string' && { previous: i.previous }) }, (tt) => sanitizer.leaks(tt))
  })
}

// "Enviar para…": o pacote e o plano ficam no main; o publicador vem do módulo Enterprise.
let publishService: Promise<ReturnType<typeof import('./docs/publish').createPublishService>> | null = null
function publishing() {
  publishService ??= Promise.all([import('./docs/publish'), import('./docs/svg-png'), import('./docs/publisher-credentials')]).then(([m, png, creds]) =>
    m.createPublishService({
      dir: currentWorkspaceDir,
      workspace: () => loadCatalog({ fresh: true }),
      flows: async (dir) => (await getFlows()).loadFlows(dir),
      openExternal: (url) => shell.openExternal(url),
      svgToPng: png.svgToPng,
      pluginExporters: async () => (await getPlugins()).exporters(),
      pluginPublishers: async () => (await getPlugins()).publishers(),
      // O cliente do app (proxy e CA da pessoa), fora do histórico: a publicação não é um disparo.
      send: async (input) => (await getHttp()).send(input),
      cancel: (id) => void getHttp().then((h) => h.cancel(id)),
      credentials: creds.vaultCredentials(join(app.getPath('userData'), 'publishers'))
    })
  )
  return publishService
}

const publishText = (v: unknown, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '')

export function publishTargets(): Promise<WorkspaceResult<PublishTargetsState>> {
  return attempt(async () => (await publishing()).targets())
}

export function publishInit(provider: unknown, destination: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => (await publishing()).init(publishText(provider), publishText(destination, 500)))
}

export function publishSignIn(target: unknown, credential?: unknown): Promise<WorkspaceResult<PublisherSession>> {
  return attempt(async () => (await publishing()).signIn(publishText(target), publishText(credential, 4096) || undefined))
}

export function publishSignOut(target: unknown): Promise<WorkspaceResult<void>> {
  return attempt(async () => (await publishing()).signOut(publishText(target)))
}

export function publishPrepare(target: unknown): Promise<WorkspaceResult<PublishPrepared>> {
  return attempt(async () => (await publishing()).prepare(publishText(target)))
}

export function publishPlan(id: unknown, images: unknown): Promise<WorkspaceResult<PublishPlan>> {
  return attempt(async () => {
    const list = Array.isArray(images)
      ? images.filter((i): i is { id: string; svg: string } => typeof i?.id === 'string' && typeof i?.svg === 'string')
      : []
    return (await publishing()).plan(publishText(id), list)
  })
}

export function publishApply(id: unknown, approval: unknown): Promise<WorkspaceResult<PublishApplied>> {
  return attempt(async () => (await publishing()).apply(publishText(id), (approval ?? {}) as PublishApproval))
}

/** Um documento .md do workspace, para a aba de documento. */
export function readMarkdownFile(file: unknown): Promise<WorkspaceResult<string>> {
  return attempt(async () => {
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return docs.readMarkdownFile(ws, String(file ?? ''))
  })
}

async function certificationRef(ref: unknown) {
  const m = await import('@vvpost/core/docs/certified')
  const parsed = typeof ref === 'string' ? m.parseCertifiedRef(ref) : null
  if (!parsed) throw new Error(t('item inválido para certificar'))
  return { m, ref: parsed }
}

/** Quem certificou a página, o endpoint ou o cenário e se ele mudou depois (a aba mostra o selo). */
export function certification(ref: unknown): Promise<WorkspaceResult<CertificationView>> {
  return attempt(async () => {
    const [{ m, ref: parsed }, ws] = await Promise.all([certificationRef(ref), loadCatalog({ fresh: true })])
    const s = await m.certifiedStatus(ws, parsed)
    return s ? { state: s.state === 'certified' ? 'certified' : 'changed', by: s.certification.by, at: s.certification.at } : { state: 'none' }
  })
}

/** Certifica (ou tira a certificação) pela aba: a pessoa no app, com o user.name do Git. */
export function certify(input: unknown): Promise<WorkspaceResult<CertificationView>> {
  return attempt(async () => {
    const i = (input ?? {}) as { ref?: unknown; remove?: unknown }
    const [{ m, ref: parsed }, ws] = await Promise.all([certificationRef(i.ref), loadCatalog({ fresh: true })])
    if (i.remove === true) {
      await m.uncertify(ws.dir, [parsed])
      return { state: 'none' }
    }
    const [s] = await m.certify(ws, { refs: [parsed], by: m.certifierName(ws.dir) })
    return { state: 'certified', by: s!.certification.by, at: s!.certification.at }
  })
}

/** Grava um .md da aba de documento. Recusa segredo, caminho fora do workspace e mudança feita fora. */
export function saveMarkdownFile(input: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => {
    const i = input as Partial<MarkdownSaveInput> | null
    if (!i || typeof i !== 'object' || typeof i.file !== 'string' || typeof i.text !== 'string') throw new Error(t('documento inválido'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return docs.writeMarkdownFile(ws, {
      file: i.file,
      text: i.text,
      ...(typeof i.previous === 'string' && { previous: i.previous }),
      ...(i.create === true && { create: true })
    })
  })
}

/** Renomeia ou move um .md/.mmd pelo explorador. */
export function renameDocsFile(input: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => {
    const i = input as { from?: unknown; to?: unknown } | null
    if (!i || typeof i.from !== 'string' || typeof i.to !== 'string') throw new Error(t('arquivo inválido'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return docs.renameDocsFile(ws, { from: i.from, to: i.to })
  })
}

/** Exclui um .md/.mmd pelo explorador. */
export function deleteDocsFile(file: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => {
    if (typeof file !== 'string') throw new Error(t('arquivo inválido'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return docs.deleteDocsFile(ws, file)
  })
}

/** Cria a tradução de uma página ou diagrama pelo explorador ou pela aba, com o texto nativo. */
export function translateDocsFile(file: unknown, lang: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => {
    if (typeof file !== 'string' || typeof lang !== 'string') throw new Error(t('arquivo inválido'))
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    const project = await docs.loadDocsProject(dir)
    const created = await docs.createTranslation(ws, { file, lang, nativeLanguage: project.config.language ?? docs.DEFAULT_DOCS_LANGUAGE })
    return { file: created.file }
  })
}

/** A pessoa conferiu a tradução: ela fica em dia com a página nativa de agora. */
export function markTranslationCurrent(file: unknown): Promise<WorkspaceResult<{ file: string }>> {
  return attempt(async () => {
    if (typeof file !== 'string') throw new Error(t('arquivo inválido'))
    const [docs, ws] = await Promise.all([getDocs(), loadCatalog({ fresh: true })])
    return { file: (await docs.markTranslationCurrent(ws, file)).file }
  })
}

/** Monta o documento do projeto a partir do rascunho do editor, sem gravar nada. */
export function compileDocs(draft: unknown): Promise<WorkspaceResult<DocsCompileResult>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const { config, source } = await parseDocsDraft(draft)
    const [docs, flows] = await Promise.all([getDocs(), getFlows()])
    const ws = await loadCatalog({ fresh: true })
    const composed: DocsCompileResult = await docs.composeDocumentation(ws, await flows.loadFlows(dir), {
      generator: `VVPost ${app.getVersion()}`,
      source,
      sourceFile: docs.normalizeRel(config.source ?? docs.DEFAULT_DOCS_SOURCE),
      config,
      // A prévia do editor liga cada bloco à linha do texto (clique, rolagem e prévias inline).
      sourceMap: true
    })
    // Com design (do modelo ou do tipo da página): a capa, a moldura, os ícones e as imagens para a montagem do HTML.
    const output = composed.output?.config ?? config
    if (output.design) {
      try {
        const sourceFile = docs.normalizeRel(config.source ?? docs.DEFAULT_DOCS_SOURCE)
        const { markup, problems } = await docs.loadDesignMarkup(dir, output, source, sourceFile, { date: (await import('@vvpost/core/docs/theme')).printDate(config.language) }, await designSourcesFor(dir))
        composed.design = markup
        for (const message of problems) composed.diagnostics.push({ file: sourceFile, line: 1, severity: 'warning', message })
      } catch (err) {
        composed.diagnostics.push({ file: docs.DOCS_CONFIG_FILE, line: 1, severity: 'error', message: `design: ${(err as Error).message}` })
      }
    }
    // O logo que não dá para ler aparece no log do editor, como os outros problemas.
    if (config.logo) {
      await docs.readDocsLogo(dir, config.logo).catch((err: Error) =>
        composed.diagnostics.push({ file: docs.DOCS_CONFIG_FILE, line: 1, severity: 'warning', message: `logo: ${err.message}` })
      )
    }
    return composed
  })
}

/** Página paginada da prévia do editor (modelo com design): o mesmo documento de impressão que o PDF imprime. */
/** De onde o design lê além do workspace: plugin:<id>/... dos plugins ligados e os renderers de figura. */
async function designSourcesFor(dir: string): Promise<import('@vvpost/core/docs').DesignSources> {
  return (await import('./docs/design-sources')).designSources(await getPlugins(), dir, app.getPath('userData'))
}

export function previewDocsPage(config: unknown, title: string, html: string): Promise<WorkspaceResult<string>> {
  return attempt(async () => (await printableDocs(title, html, true, (await getDocs()).parseDocsConfig(config))).page)
}

/** PDF da prévia do editor, no formato do rascunho do modelo (com a capa), sem gravar. */
export function previewDocsPdf(config: unknown, title: string, html: string): Promise<WorkspaceResult<Uint8Array>> {
  return attempt(async () => {
    const { page, layout, pdf } = await printableDocs(title, html, true, (await getDocs()).parseDocsConfig(config))
    return new Uint8Array(await pdf.htmlToPdf(page, layout))
  })
}

export function readConnector(connectorId: string): Promise<WorkspaceResult<ConnectorSource>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const source = await (await getConnectors()).readConnectorSource(dir, connectorId)
    return { ...source, version: await connectorVersion(dir, connectorId) }
  })
}

/**
 * Versão do que o editor de conector abriu: o arquivo do conector, ou o fluxo-base e os fluxos de
 * requisição dele. Ao salvar, uma versão diferente quer dizer que alguém gravou no meio.
 */
async function connectorVersion(dir: string, connectorId: string): Promise<string | null> {
  const ws = await (await getConnectors()).loadWorkspace(dir)
  const file = ws.connectorFiles.get(connectorId)
  if (!file) return null
  const flows = ws.flowSources?.get(connectorId) === file
    ? [...ws.flowSources!].filter(([key]) => key === connectorId || key.startsWith(`${connectorId}/`)).map(([, f]) => f)
    : [file]
  return (await import('./workspace/file-version')).filesVersion(flows.map((f) => join(dir, f)))
}

/**
 * Grava o conector editado no app; a cópia em memória é descartada para todos relerem.
 * `expected`: a versão de quando o editor abriu (readConnector); diferente do disco, recusa.
 */
export function saveConnector(connector: Connector, file?: string, expected?: string | null): Promise<WorkspaceResult<{ file: string; version?: string | null }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    // Pelo arquivo que o editor abriu: o id pode ter mudado na edição.
    const opened = file === undefined ? undefined : [...(await (await getConnectors()).loadWorkspace(dir)).connectorFiles].find(([, f]) => f === file)?.[0]
    if (expected !== undefined && opened !== undefined && (await connectorVersion(dir, opened)) !== expected) {
      throw new Error((await import('./workspace/file-version')).changedOnDisk(`O conector "${connector.name}"`))
    }
    const { saveConnectorInFormat } = await import('./project/save-connector')
    const saved = await reportNewProblems(
      dir,
      async () => (await saveConnectorInFormat(dir, connector, file)) ?? (await (await getConnectors()).saveConnector(dir, connector, file))
    )
    // Salvar no editor é a revisão do usuário das mudanças que a IA fez nesse conector (sem a revisão central).
    if (!(await centralReview(dir))) {
      await (await import('./project/review')).clearReviewMarks(dir, [connector.id])
      // Salvar no editor também aprova o destino de agora para a chave (mesmo sem marca: a pessoa mudou o baseUrl).
      await (await import('./project/destinations')).approveDestinationsIn(dir, { connectors: [connector.id] })
    }
    invalidateCatalog()
    // A auth pode ter mudado: o token em cache não vale mais.
    auth?.clear(connector.id)
    return { ...saved, version: await connectorVersion(dir, connector.id) }
  })
}

export function readSharedSchema(name: string): Promise<WorkspaceResult<SharedSchemaSource>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const ws = await (await getConnectors()).loadWorkspace(dir)
    const s = ws.schemas?.get(name)
    if (!s) throw new Error(t('O schema compartilhado "{name}" não existe.', { name }))
    const { versionOf } = await import('./workspace/file-version')
    return {
      name,
      file: s.file,
      schema: s.schema,
      uses: ws.schemaUses?.get(name) ?? [],
      ...(s.shared && { readOnly: s.shared }),
      version: versionOf(await readFile(join(dir, s.file), 'utf8').catch(() => null))
    }
  })
}

/** Grava um schema compartilhado pela camada de escrita do projeto (a mesma do MCP): vale para todos os usos. */
export function saveSharedSchema(name: string, schema: unknown, expected?: string | null): Promise<WorkspaceResult<{ file: string; version: string | null }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new Error(t('O schema precisa ser um objeto JSON Schema.'))
    const { newProjectFile } = await import('@vvpost/core/open-backend/files')
    const file = newProjectFile(`schemas/${name}.schema.json`)
    const { applyProjectOps } = await import('./project/apply')
    const result = await reportNewProblems(dir, () =>
      applyProjectOps(dir, [{ op: 'upsertSchema', name, schema: schema as Record<string, unknown> }], {
        actor: 'app',
        ...(expected !== undefined && { expect: { [file]: expected } })
      })
    )
    if (result.conflicts?.length) throw new Error((await import('./workspace/file-version')).changedOnDisk(`O schema "${name}"`))
    if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n') || t('O schema não foi gravado.'))
    invalidateCatalog()
    const { versionOf } = await import('./workspace/file-version')
    return { file, version: versionOf(await readFile(join(dir, file), 'utf8').catch(() => null)) }
  })
}

export async function validateEndpointBody(
  connectorId: string,
  endpointId: string,
  body: string
): Promise<BodyValidation> {
  try {
    return (await getConnectors()).validateEndpointBody(await loadCatalog(), connectorId, endpointId, body)
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

/** Arquivo de dados dos cenários (CSV ou JSON): lido aqui, as linhas vão para o renderer mostrar e reenviar no lote. */
export async function pickDataFile(win: BrowserWindow | null): Promise<WorkspaceResult<DataFile> | null> {
  const picked = await showOpen(win, {
    title: t('Escolher arquivo de dados'),
    buttonLabel: t('Usar nas iterações'),
    properties: ['openFile'],
    filters: [{ name: t('CSV ou JSON'), extensions: ['csv', 'tsv', 'txt', 'json'] }, { name: 'Todos', extensions: ['*'] }]
  })
  const path = picked.canceled ? undefined : picked.filePaths[0]
  if (!path) return null
  try {
    const [{ dataFormatOf, parseDataFile }, text] = await Promise.all([import('@vvpost/core/scenarios/data'), readFile(path, 'utf8')])
    const { columns, rows } = parseDataFile(text, dataFormatOf(path))
    // Dentro do projeto, o caminho relativo: é o que "Salvar como perfil…" grava em data.
    const dir = await currentWorkspaceDir()
    const rel = dir ? relative(dir, path) : ''
    const inProject = !!rel && !rel.startsWith('..') && !isAbsolute(rel)
    return { ok: true, value: { name: basename(path), ...(inProject && { path: rel.split(sep).join('/') }), columns, rows } }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

/** Os perfis de execução do projeto aberto, cada um conferido contra o workspace (tela de Testes). */
export function listProfiles(): Promise<WorkspaceResult<ProfileView[]>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return []
    const [{ loadProfiles, checkProfile }, ws, flows] = await Promise.all([import('./profiles'), loadCatalog(), (await getFlows()).loadFlows(dir)])
    return ((await loadProfiles(dir))?.profiles ?? []).map((profile) => {
      const { errors, warnings, tests } = checkProfile(profile, ws, flows)
      return { profile, errors, warnings, ...(tests && { tests }) }
    })
  })
}

/** "Salvar" e "Salvar como perfil…" da tela de Testes: troca o perfil de mesmo id ou acrescenta. */
export function saveProfile(profile: ExecutionProfile): Promise<WorkspaceResult<ProfileView[]>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const [{ loadProfiles, saveProfiles, secretProfileVars }, { upsertProfile }] = await Promise.all([import('./profiles'), import('@vvpost/core/scenarios/profiles')])
    const secret = secretProfileVars(await loadCatalog(), profile)
    if (secret.length) throw new Error(t('vars não aceita variável secreta ({names}): o perfil vai para o Git', { names: secret.join(', ') }))
    await saveProfiles(dir, upsertProfile(await loadProfiles(dir), profile))
    const listed = await listProfiles()
    if (!listed.ok) throw new Error(listed.message)
    return listed.value
  })
}

/** A massa de um perfil (data), lida da pasta do projeto. */
export function readProfileData(path: string): Promise<WorkspaceResult<DataFile>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const [{ profileDataPath }, { dataFormatOf, parseDataFile }] = await Promise.all([import('./profiles'), import('@vvpost/core/scenarios/data')])
    const full = profileDataPath(dir, path)
    const { columns, rows } = parseDataFile(await readFile(full, 'utf8'), dataFormatOf(full))
    return { name: basename(full), path, columns, rows }
  })
}

export async function clearAuthCache(connectorId?: string): Promise<void> {
  auth?.clear(connectorId)
}

/** Lotes de cenários em andamento, para o cancelamento alcançar todas as requisições do lote. */
const scenarioRuns = new Map<string, AbortController>()

/**
 * Matriz de cenários: relê o workspace (os cenários são editados nos
 * arquivos) e roda o lote pelo dispatcher e pela auth headless do Quick Request,
 * dividindo o cache de tokens com ele. O lote entra no histórico como uma execução.
 */
export async function runScenarios(input: ScenarioRunInput): Promise<ScenarioRunReport> {
  const controller = new AbortController()
  scenarioRuns.set(input.runId, controller)
  try {
    const [tt, mod, core] = await Promise.all([getTraced(), getConnectors(), getCore()])
    const ws = await loadCatalog({ fresh: true }).catch((err: Error) => err)
    const report = await core.runScenarioBatch(input, ws, {
      auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)),
      http: tt.http,
      signal: controller.signal,
      plugins: async () => (await getPlugins()).runner()
    })
    const recorded = tt.recorder.take(input.runId)
    if (ws instanceof Error) return report
    const name = ws.connectors.get(input.connectorId)?.name
    const origin = typeof input.profileId === 'string' && input.profileId ? { profileId: input.profileId } : undefined
    await saveRun((await getRecord()).scenarioRun(report, recorded, name && t('Cenários de {name}', { name }), origin), tt.sanitizer)
    recordActivity({
      at: new Date().toISOString(),
      kind: 'scenarioRun',
      connectorId: report.connectorId,
      environments: [...new Set(report.results.map((r) => r.environmentId))],
      ...report.totals,
      canceled: report.canceled
    })
    return report
  } finally {
    scenarioRuns.delete(input.runId)
  }
}

export async function cancelScenarios(runId: string): Promise<void> {
  scenarioRuns.get(runId)?.abort()
}

/**
 * Flow Studio: o Context Engine e o executor Python são outro chunk,
 * carregado na primeira vez que o painel lista, grava ou roda um fluxo.
 */
const getFlows = () => import('@vvpost/core/flows')
/** Execução de cenários e fluxos dividida com o CLI (core/run.ts), no mesmo chunk sob demanda. */
const getCore = () => import('@vvpost/core/run')
const flowRuns = new Map<string, AbortController>()

export function listFlows(): Promise<WorkspaceResult<FlowCatalog | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) return null
    const catalog = await (await getFlows()).loadFlows(dir)
    // A versão de cada arquivo, para o Flow Studio mandar ao salvar (saveFlow `expected`).
    const { diskText, versionOf } = await import('./workspace/file-version')
    const versions = await Promise.all(catalog.flows.map((f) => diskText(join(dir, f.file)).then(versionOf)))
    return { ...catalog, flows: catalog.flows.map((f, i) => ({ ...f, version: versions[i] ?? null })) }
  })
}

/**
 * Grava o fluxo do Flow Studio ou do Quick Request. `expected`: a versão do arquivo de quando a
 * aba abriu (listFlows); se o disco tem outra (a IA ou outra pessoa gravou), recusa em vez de
 * sobrescrever. Devolve a versão nova.
 */
export function saveFlow(flow: Flow, file?: string, expected?: string | null): Promise<WorkspaceResult<{ file: string; version?: string | null }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const fileVersion = await import('./workspace/file-version')
    if (expected !== undefined && file !== undefined && fileVersion.versionOf(await fileVersion.diskText(join(dir, file))) !== expected) {
      throw new Error(fileVersion.changedOnDisk(`O fluxo "${flow.name}" (${file})`))
    }
    const flows = await getFlows()
    // O arquivo do fluxo vai para o Git: nenhum valor do vault nem credencial digitada no nó.
    const { describeLeaks, findSecretLeaks } = await import('./workspace/leak-guard')
    const { newProjectFile } = await import('@vvpost/core/open-backend/files')
    const target = file ?? newProjectFile(`flows/${flow.id}.flow.vvpost.json`)
    const leaks = [
      ...(await findSecretLeaks(dir, [{ path: target, content: JSON.stringify(flow) }])),
      ...flows.literalFlowSecrets(flow).map((where) => ({ file: target, reason: t('credencial literal no {where}', { where }) }))
    ]
    if (leaks.length) {
      throw new Error(
        describeLeaks(leaks)
          .replace(/^Commit bloqueado/, t('Gravação bloqueada'))
          .replace(t('ou tire o arquivo do commit.'), t('ou use {{ $nodes... }} de um nó anterior.'))
      )
    }
    const saved = await reportNewProblems(dir, () => flows.saveFlow(dir, flow, file))
    // Salvar no Flow Studio é a revisão do usuário dos nós de código (da IA ou de quem for), sem a revisão central.
    const review = await import('./project/review')
    if (!(await centralReview(dir))) {
      await review.clearReviewMarks(dir, [review.flowReviewKey(flow.id)])
      await review.recordReviewedFlows(dir, [flow])
    }
    return { ...saved, version: fileVersion.versionOf(await fileVersion.diskText(join(dir, saved.file))) }
  })
}

/**
 * Roda o fluxo do canvas pelo dispatcher e pela auth headless do Quick Request
 * (cache de tokens dividido). O progresso de cada nó vai para o renderer por
 * `onEvent`; a execução entra no histórico.
 */
export async function runFlow(input: FlowRunInput, onEvent: (event: FlowRunEvent) => void): Promise<FlowRunReport> {
  const controller = new AbortController()
  flowRuns.set(input.runId, controller)
  try {
    const [tt, mod, core] = await Promise.all([getTraced(), getConnectors(), getCore()])
    // Sem workspace o fluxo ainda roda, só sem conectores e ambientes.
    const ws = (await currentWorkspaceDir()) ? await loadCatalog({ fresh: true }).catch((err: Error) => err) : core.emptyWorkspace()
    // Uma base de outro projeto escolhida no canvas e ainda não gravada entra agora.
    if (!(ws instanceof Error) && input.flow) await mod.addFlowProjectRefs(ws, input.flow)
    const report = await core.runFlowWith(input, ws, {
      auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)),
      http: tt.http,
      signal: controller.signal,
      onEvent,
      // O driver oficial de um nó Consulta é baixado na hora, como no editor de consultas.
      plugins: async () => (await import('./database-call')).flowDriverRunner(await getPlugins(), input.flow, { stagingDir: join(app.getPath('temp'), 'vvpost-drivers'), ...(await places()) }),
      // O nó webhook liga o servidor sozinho: rodar o fluxo é a ação do usuário.
      webhooks: () => ensureWebhookServer()
    })
    const recorded = tt.recorder.take(input.runId)
    if (ws instanceof Error) return report
    const title = input.flow?.name
      ? report.case
        ? t('Fluxo {name} · caso {case}', { name: input.flow.name, case: report.case.name })
        : t('Fluxo {name}', { name: input.flow.name })
      : undefined
    const origin = typeof input.profileId === 'string' && input.profileId ? { profileId: input.profileId } : undefined
    await saveRun((await getRecord()).flowRun(report, recorded, input.environmentId ?? '', title, origin), tt.sanitizer)
    recordActivity({ at: new Date().toISOString(), kind: 'flowRun', flowId: report.flowId, outcome: report.outcome, durationMs: report.durationMs })
    return report
  } finally {
    flowRuns.delete(input.runId)
  }
}

export async function cancelFlow(runId: string): Promise<void> {
  flowRuns.get(runId)?.abort()
}

/**
 * Plugin SDK: o gerenciador de plugins é outro chunk, carregado no primeiro
 * uso do Extensions Hub ou de um fluxo com nó de plugin. Os oficiais vêm com o app
 * (pasta plugins/), os do usuário ficam em userData/plugins; o código de cada um só
 * sobe, num processo com sandbox, quando um nó dele roda. Nada é carregado do workspace.
 */
let pluginManager: Promise<PluginManager> | null = null

const getPlugins = () =>
  (pluginManager ??= import('@vvpost/core/plugins').then(
    // No instalador os oficiais ficam fora do app.asar, em resources/plugins.
    (m) => new m.PluginManager(pluginLocations(app.isPackaged ? process.resourcesPath : app.getAppPath(), app.getPath('userData'), app.getVersion()))
  ))

// As pastas de documentação dos plugins ligados (contributes.docFiles): `plugin:<id>/...` no extends, no include, no
// widget, nos modelos e no ruleset. O gerenciador só sobe quando uma página cita um plugin.
setPluginDocFolders(async () => (await getPlugins()).docFolders(), async dir => (await getPlugins()).securitySnapshot(dir))
// Os tipos de documento deles (contributes.docTypes): só uma página com `type:` que não é do VVPost sobe o gerenciador.
setPluginDocTypes(async () => (await getPlugins()).docTypes())

export const listPlugins = (): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).catalog())

// ---- Páginas de plugin (contributes.pages) ----

/** O envio de cada página aberta, com o guard dela (pages.ts): os limites valem para a página, não por chamada. */
const pageSenders = new Map<string, { connector: string | undefined; send: ReturnType<typeof import('@vvpost/core/plugins/pages').createPageSender> }>()
/** O que cada página aberta tem em andamento: fechar a página cancela (cancelPluginPage). */
const pageCalls = new Map<string, Set<AbortController>>()

export const listPluginPages = (): Promise<WorkspaceResult<PluginPageEntry[]>> => attempt(async () => (await getPlugins()).pages())

export const pluginPageDocument = (pluginId: string, pageId: string): Promise<WorkspaceResult<{ page: PluginPageEntry; html: string }>> =>
  attempt(async () => (await getPlugins()).pageDocument(pluginId, pageId))

async function pageSend(session: string, pluginId: string, pageId: string) {
  const [plugins, pages, tt, mod] = await Promise.all([getPlugins(), import('@vvpost/core/plugins/pages'), getTraced(), getConnectors()])
  const page = (await plugins.pages()).find((p) => p.pluginId === pluginId && p.id === pageId)
  if (!page) throw new Error(t('A página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins).', { pageId, pluginId }))
  const key = `${session}\0${pluginId}\0${pageId}`
  let entry = pageSenders.get(key)
  if (!entry || entry.connector !== page.connector) {
    entry = { connector: page.connector, send: pages.createPageSender(page, `page:${session}`) }
    pageSenders.set(key, entry)
  }
  const workspace = await loadCatalog()
  const ctx = { workspace, auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)), http: tt.http }
  return { page, plugins, pages, ctx, send: entry.send }
}

function pageController(session: string): { controller: AbortController; done: () => void } {
  const controller = new AbortController()
  const set = pageCalls.get(session) ?? new Set<AbortController>()
  set.add(controller)
  pageCalls.set(session, set)
  return { controller, done: () => set.delete(controller) }
}

/**
 * vvpost.request de uma página: pelo conector que o manifesto dela declara, no ambiente que a tela escolheu. Não vai
 * para o histórico (como as requisições de um plugin pelo host).
 */
export async function pluginPageRequest(input: PluginPageRequestInput): Promise<PluginPageResponse> {
  const { controller, done } = pageController(String(input.session))
  try {
    const { pages, ctx, send } = await pageSend(String(input.session), String(input.pluginId), String(input.pageId))
    const request = pages.normalizePageRequest(input.request)
    if (typeof request === 'string') return { ok: false, error: { code: 'INVALID_REQUEST', message: request } }
    return await send(request, input.environmentId ? String(input.environmentId) : undefined, ctx, controller.signal)
  } catch (err) {
    return { ok: false, error: { code: 'CONFIG_ERROR', message: (err as Error).message } }
  } finally {
    done()
  }
}

/** vvpost.call de uma página: pages[id].call(ctx) no processo do plugin, com ctx.http preso ao conector da página. */
export async function pluginPageCall(input: PluginPageCallInput): Promise<WorkspaceResult<unknown>> {
  const { controller, done } = pageController(String(input.session))
  try {
    return await attempt(async () => {
      const { plugins, ctx, send } = await pageSend(String(input.session), String(input.pluginId), String(input.pageId))
      const environmentId = input.environmentId ? String(input.environmentId) : undefined
      if(input.pluginId==='vvpost-security'&&input.pageId==='security'){
        if(input.method==='local.projects'){
          const dir=await currentRootDir()
          if(!dir)throw Error('NO_WORKSPACE')
          return plugins.securityPortfolio(contentDir??dir)
        }
        if(input.method==='local.revision'){
          const dir=await toolWorkspaceDir()
          if(!dir)return null
          const repo=await import('./workspace/page-repo')
          const info=await repo.repoInfo(dir).catch(()=>null)
          return info?.changes===0?info.head:null
        }
      }
      return plugins.invokePage(
        String(input.pluginId),
        String(input.pageId),
        { method: String(input.method), ...(input.params !== undefined && { params: input.params }) },
        (request, signal) => send(request, environmentId, ctx, signal),
        controller.signal,
        await toolWorkspaceDir()
      )
    })
  } finally {
    done()
  }
}

/**
 * As seções das páginas de plugin no Explorador (contributes.pages[].explorer): pages[id].call com method "explorer" no
 * processo do plugin, com ctx.http preso ao conector da página no ambiente escolhido. A página cujo conector o workspace
 * não tem sai com o erro, sem chamar o plugin; o resultado passa por normalizeExplorerItems.
 */
export async function pluginExplorer(environmentId?: string): Promise<WorkspaceResult<PluginExplorerSection[]>> {
  return attempt(async () => {
    const plugins = await getPlugins()
    const pages = (await plugins.pages()).filter((p) => p.explorer)
    if (!pages.length) return []
    const [{ normalizeExplorerItems }, workspace] = await Promise.all([import('@vvpost/core/plugins/pages'), loadCatalog()])
    const env = environmentId ? String(environmentId) : undefined
    return Promise.all(
      pages.map(async (page): Promise<PluginExplorerSection> => {
        const base = { pluginId: page.pluginId, pageId: page.id, title: page.explorer?.title ?? page.title, ...(page.connector && { connector: page.connector }), refreshSeconds: page.explorer?.refreshSeconds ?? 30 }
        if (page.connector && !workspace?.connectors.has(page.connector)) {
          return { ...base, items: [], error: t('O workspace não tem o conector {connector}.', { connector: page.connector }) }
        }
        const session = `explorer:${page.pluginId}:${page.id}`
        const { controller, done } = pageController(session)
        const timer = setTimeout(() => controller.abort(), page.repo ? 120_000 : 15_000)
        try {
          const { value, synced, syncError } = await invokeNative(page.pluginId, page.id, 'explorer', undefined, env, controller.signal)
          return { ...base, items: normalizeExplorerItems(value), ...(synced && synced.parts > 0 && { synced: { head: synced.head } }), ...(syncError && { syncError }) }
        } catch (err) {
          return { ...base, items: [], error: (err as Error).message.slice(0, 300) }
        } finally {
          clearTimeout(timer)
          done()
        }
      })
    )
  })
}

/**
 * Chama pages[id].call no processo do plugin pelo app (Explorador, chat do balão, Documentos), sem a página aberta: o
 * ctx.http vai pelo conector da página no ambiente escolhido. Com repo no manifesto, ctx.params.repo leva o Git do
 * workspace (o mesmo de vvpost.repo.info) e a resposta pode pedir sync (mandar os commits novos) ou receive (trazer uma
 * branch com o prefixo do manifesto): quem faz é o app, pelo mesmo conector (page-repo.ts).
 */
async function invokeNative(pluginId: string, pageId: string, method: string, params: unknown, environmentId: string | undefined, signal: AbortSignal) {
  const [plugins, pages] = await Promise.all([getPlugins(), import('@vvpost/core/plugins/pages')])
  if (!pages.PLUGIN_METHOD.test(method)) throw new Error(t('Método de plugin inválido: {method}', { method }))
  const session = `native:${pluginId}:${pageId}`
  const { page, ctx, send } = await pageSend(session, pluginId, pageId)
  if (page.connector && !ctx.workspace?.connectors.has(page.connector)) {
    throw Object.assign(new Error(t('O workspace não tem o conector {connector}.', { connector: page.connector })), { code: 'CONNECTOR_MISSING', connector: page.connector })
  }
  const dir = page.repo ? await currentRootDir() : null
  // O repositório de um job (receive e review com path) não depende do workspace aberto: o módulo vem com o repo.
  const repo = page.repo ? await import('./workspace/page-repo') : null
  const info = repo && dir ? await repo.repoInfo(dir).catch(() => null) : null
  // ctx.params.projects: o Git do Compartilhado e de cada projeto do workspace, para a seção montar a árvore por projeto.
  const projectGit = dir ? await import('./workspace/project-git') : null
  const wsRoot = dir ? (await import('@vvpost/core/projects')).projectLayout(contentDir ?? dir).root : null
  const projects = projectGit && dir ? await projectGit.workspaceGit(contentDir ?? dir).catch(() => null) : null
  const base = params && typeof params === 'object' && !Array.isArray(params) ? (params as Record<string, unknown>) : params === undefined ? {} : { value: params }
  const value = await plugins.invokePage(pluginId, pageId, { method, params: { ...base, ...(info && { repo: info }), ...(projects && { projects }) } }, (request, s) => send(request, environmentId, ctx, s), signal, await toolWorkspaceDir())
  const directive = pages.repoDirective(value)
  let synced: Awaited<ReturnType<NonNullable<typeof repo>['repoSend']>> | undefined
  let syncError: string | undefined
  let received: (Awaited<ReturnType<NonNullable<typeof repo>['repoReceive']>> & { project?: string; path?: string }) | undefined
  let review: PluginReview | undefined
  // O Git de um projeto (directive.*.project) ou o da raiz: um projeto que não existe não manda nem traz nada. Com path
  // (o repositório do job, contrato do relay), o Git dessa pasta e nunca o do workspace aberto; sem a pasta, ou com outro
  // remoto, a chamada falha com a mensagem e nada é trazido.
  const gitOf = async (target: { project?: string; path?: string; remote?: string }): Promise<string | null> => {
    if (target.path) return (await import('./workspace/origin-repo')).originGitDir(target.path, target.remote)
    if (!target.project || !projectGit || !wsRoot) return dir
    try {
      return projectGit.projectGitDir(wsRoot, target.project)
    } catch {
      return null
    }
  }
  if (repo && page.repo && (info?.head || directive.sync?.project || directive.receive?.project || directive.review?.project || directive.receive?.path || directive.review?.path)) {
    const via: import('./workspace/page-repo').PageSend = (request) => send(request, environmentId, ctx, signal)
    // O sync é o app que decide fazer: se falha, o que o plugin devolveu continua valendo (a seção não some por isso).
    const syncDir = directive.sync && (await gitOf(directive.sync))
    if (directive.sync && syncDir) synced = await repo.repoSend(syncDir, directive.sync.url, { ref: directive.sync.ref, since: directive.sync.since, onlyNew: directive.sync.onlyNew }, via).catch((err: Error) => ((syncError = err.message.slice(0, 300)), undefined))
    const receiveDir = directive.receive && (await gitOf(directive.receive))
    if (directive.receive && receiveDir) {
      const got = await repo.repoReceive(receiveDir, directive.receive.url, { branch: directive.receive.branch, ...(directive.receive.merge && { merge: true }) }, page.repo.branches, via)
      // O projeto (ou a pasta do job, quando não é a do workspace) vai junto: a tela só oferece trocar de branch no Git
      // da raiz (o do painel Git).
      const { sameDir } = await import('./workspace/origin-repo')
      const elsewhere = directive.receive.path && !(dir && sameDir(directive.receive.path, dir)) ? directive.receive.path : undefined
      received = elsewhere ? { ...got, path: elsewhere } : directive.receive.project && !directive.receive.path ? { ...got, project: directive.receive.project } : got
    }
    const reviewDir = directive.review && (await gitOf(directive.review))
    if (directive.review && reviewDir) {
      const reviews = await import('./workspace/page-review')
      review = await reviews.openReview(reviewDir, directive.review, { pluginId, pageId, ...(environmentId && { environmentId }) }, via)
    }
  }
  return { page, value, said: pages.normalizeOutcome(value), synced, syncError, received, review }
}

/**
 * A leitura do Git do plugin em volta de um comando que abre trabalho (plugin-commands.ts, withRepoPump): a mesma
 * chamada "explorer" do Explorador, em cada página do plugin com repo, no processo principal. O cadastro do repositório
 * e o envio dos commits deixam de depender da janela visível ou da caixa da central (o modo relay só pareia). Só no
 * workspace aberto na janela, que é o Git que a leitura manda: o MCP do app acompanha a janela, mas nada sai de outra.
 */
async function pluginRepoPump(entry: PluginCommandEntry, environmentId: string | undefined, workspaceDir: string): Promise<void> {
  const root = await currentRootDir()
  if (!root) return
  const { sameDir } = await import('./workspace/origin-repo')
  if (!sameDir(workspaceDir, contentDir ?? root) && !sameDir(workspaceDir, root)) return
  const pages = (await (await getPlugins()).pages()).filter((p) => p.pluginId === entry.pluginId && p.repo && p.explorer)
  for (const page of pages) {
    await withNative(page.pluginId, page.id, 'explorer', (signal) => invokeNative(page.pluginId, page.id, 'explorer', undefined, environmentId, signal), 120_000).catch(() => undefined)
  }
}

/** A mensagem, a branch trazida e a revisão aberta de uma chamada nativa, para a tela. */
function outcome(out: Awaited<ReturnType<typeof invokeNative>>): PluginNativeOutcome {
  return { ...out.said, ...(out.received && { received: out.received }), ...(out.review && { review: out.review }) }
}

async function withNative<T>(pluginId: string, pageId: string, method: string, run: (signal: AbortSignal) => Promise<T>, timeoutMs = 20_000): Promise<T> {
  const { controller, done } = pageController(`native:${pluginId}:${pageId}:${method}`)
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await run(controller.signal)
  } finally {
    clearTimeout(timer)
    done()
  }
}

/** As páginas de plugin com chat (o balão do canto mostra uma aba para cada). */
export async function pluginChats(): Promise<WorkspaceResult<PluginChatInfo[]>> {
  return attempt(async () => {
    const pages = (await (await getPlugins()).pages()).filter((p) => p.chat)
    const { CENTRAL_PLUGIN, CENTRAL_PAGE } = await import('./central/chat')
    // A central é um chat embutido que fala o mesmo contrato; vem depois dos plugins, que seguem como a aba de abertura
    // (a barra de status abre a central pelo item dela).
    const central: PluginChatInfo = { pluginId: CENTRAL_PLUGIN, pageId: CENTRAL_PAGE, title: t('Central'), refreshSeconds: 3 }
    return [...pages.map((p) => ({ pluginId: p.pluginId, pageId: p.id, title: p.chat?.title ?? p.title, refreshSeconds: p.chat?.refreshSeconds ?? 10 })), central]
  })
}

/**
 * O chat de uma página de plugin: threads (a lista), thread (uma conversa), send (mandar mensagem), action (aprovar,
 * responder...) e create (um pedido novo, da caixa do balão ou do "Pedir ao..." do Explorador). O que volta é conferido em plugins/pages.ts antes de ir à tela.
 */
export async function pluginChat(input: PluginChatInput): Promise<WorkspaceResult<unknown>> {
  return attempt(async () => {
    const pluginId = String(input.pluginId)
    const pageId = String(input.pageId)
    const env = input.environmentId ? String(input.environmentId) : undefined
    const pages = await import('@vvpost/core/plugins/pages')
    const op = input.op
    const method = op === 'threads' ? 'chat.threads' : op === 'thread' ? 'chat.thread' : op === 'send' ? 'chat.send' : op === 'action' ? 'chat.action' : op === 'create' ? 'chat.create' : null
    if (!method) throw new Error(t('chat de plugin: operação desconhecida'))
    const raw = input.params && typeof input.params === 'object' ? input.params : {}
    // O pedido de acesso do chat (relay) é do VVPost, não do plugin: a conversa dele responde daqui.
    const relayChat = await import('./relay-chat')
    if ((op === 'thread' || op === 'action' || op === 'send') && (raw as { id?: unknown }).id === relayChat.RELAY_PAIRING_THREAD) {
      const relay = await relayService()
      if (op === 'thread') return relayChat.relayPairingView(await relay.pairing().catch(() => null))
      if (op === 'send') throw new Error(t('Esta conversa só aprova ou recusa o pedido do chat.'))
      const m = /^(aprovar|recusar)-([A-Z0-9]{2}-[0-9]{2})$/.exec(String((raw as { action?: unknown }).action ?? ''))
      if (!m) throw new Error(t('Ação desconhecida.'))
      await relay.decide(m[2]!, m[1] === 'aprovar')
      return { ok: true, message: m[1] === 'aprovar' ? t('Aprovado: o chat pode usar o VVPost até ficar 30 minutos sem uso.') : t('Recusado: o chat não tem acesso.') }
    }
    // A central (vvpost/central) responde daqui; o pedido de acesso do agente do relay aparece também na lista dela.
    const central = await import('./central/chat')
    const builderThreads = pluginId === VVBUILDER_PLUGIN && pageId === 'console'
    if (central.isCentral(pluginId, pageId) || (builderThreads && op === 'create')) return centralOp(central, op, input.params)
    const pairing = op === 'threads' && !builderThreads ? relayPairingFor(pluginId) : null
    const base = op === 'create' ? createParams(raw, pages) : op === 'send' ? sendParams(raw, pages) : raw
    // A lista e o pedido novo sabem se o MCP do VVPost está no ar: sem ele, quem só tem o relay como agente diz o que falta.
    const params = op === 'threads' || op === 'create' ? { ...base, relay: await relayParaPlugin() } : base
    const jobId = String((raw as { id?: unknown }).id ?? '')
    const job = pluginId === VVBUILDER_PLUGIN && pageId === 'console' && /^job:[1-9][0-9]*$/.test(jobId)
    const destino = raw as { to?: string; text?: string; replyTo?: string }
    const opcaoRelay = job && op === 'action' ? String((raw as { action?: string }).action ?? '') : ''
    const enviarRelay = (job && op === 'send' && destino.to === 'relay' && !destino.replyTo) || opcaoRelay.startsWith('relay-opcao:')
    if (enviarRelay && !relayInstance?.ready()) throw new Error(t('Ligue o túnel para enviar a mensagem.'))
    const consulta = enviarRelay ? 'chat.thread' : method
    const workspace = job && (op === 'thread' || enviarRelay) ? await currentRootDir() : null
    const call = withNative(pluginId, pageId, consulta, (signal) => invokeNative(pluginId, pageId, consulta, enviarRelay ? { id: jobId } : params, env, signal), op === 'threads' || op === 'thread' ? 20_000 : 120_000)
    // Sem o conector nenhuma requisição sai: a lista de conversas vira o primeiro passo do preparo, com o que fazer.
    const out = op === 'threads' ? await call.catch((err: Error & { code?: string; connector?: string }) => (err.code === 'CONNECTOR_MISSING' && err.connector ? err.connector : Promise.reject(err))) : await call
    const asked = pairing ? await pairing : null
    if (typeof out === 'string') return relayChat.withRelayPairing({ threads: [], setup: [pages.connectorSetupStep(out, false)] }, asked)
    if (!out.page.chat) throw new Error(t('A página {pageId} não declara chat no manifesto.', { pageId }))
    if (op === 'threads') {
      const setup = pages.normalizeChatSetup(out.value)
      const create = builderThreads ? undefined : pages.normalizeChatCreate(out.value)
      return relayChat.withRelayPairing({ threads: pages.normalizeChatThreads(out.value), ...(setup.length && { setup: out.page.connector ? [pages.connectorSetupStep(out.page.connector, true), ...setup] : setup }), ...(create && { create }) }, asked)
    }
    if (job && (op === 'thread' || enviarRelay)) {
      const { execucaoRelay } = await import('./relay/conversas')
      const thread = execucaoRelay(out.value, jobId, env ?? '')
      if (thread && workspace && workspace === await currentRootDir()) {
        const view = pages.normalizeChatView(out.value)
        await relayPedidos()
        if (!enviarRelay) return conversasExecucao!.view(workspace, thread, view, !!relayInstance?.ready())
        if (!relayInstance?.ready()) throw new Error(t('O túnel foi desligado.'))
        if (opcaoRelay) conversasExecucao!.escolher(workspace, thread, opcaoRelay)
        else conversasExecucao!.enviar(workspace, thread, view, String(destino.text ?? ''))
        return { ok: true }
      }
      if (enviarRelay) throw new Error(t('A execução mudou. Abra a conversa novamente.'))
    }
    if (op === 'thread') return pages.normalizeChatView(out.value)
    return { ok: true, ...outcome(out) }
  })
}

/**
 * O MCP do VVPost no ar para um agente de fora (o servidor do app, o túnel do relay ou um vvpost-mcp em uso agora): é
 * por ele que o chat pega o trabalho do relay. Vai ao plugin em params.relay.pronto.
 */
async function relayParaPlugin(): Promise<{ pronto: boolean }> {
  const s = await getMcpServerState().catch(() => null)
  return { pronto: !!s && (s.status === 'running' || s.status === 'starting' || !!s.relay || !!s.external) }
}

/** Uma operação do chat da central, conferida pelos mesmos normalizadores do chat de plugin. */
async function centralOp(central: typeof import('./central/chat'), op: PluginChatInput['op'], raw: unknown): Promise<unknown> {
  const pages = await import('@vvpost/core/plugins/pages')
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const params = op === 'create' ? createParams(input, pages) : op === 'send' ? sendParams(input, pages) : input
  const host = {
    userData: app.getPath('userData'),
    // Um anexo da conversa (da pessoa ou do agente): só mostra na pasta, nunca abre nem roda o arquivo.
    showItem: (path: string) => shell.showItemInFolder(path),
    workspace: () => currentWorkspaceDir(),
    mcp: async () => {
      const state = await switchMcpServer(true)
      if (state.status !== 'running' || !state.url) throw new Error(state.message ?? t('o servidor MCP não está no ar'))
      const token = process.env['VVPOST_MCP_TOKEN']
      return { url: state.url, ...(token && { token }) }
    },
    // A caixa da central em cada plugin com chat (central.inbox): o plugin sem o método falha e fica de fora.
    inbox: async (cursor: (source: string) => number) => {
      const chats = (await (await getPlugins()).pages()).filter((p) => p.chat)
      const boxes = await Promise.all(
        chats.map(async (p) => {
          const source = `${p.pluginId}/${p.id}`
          const out = await withNative(p.pluginId, p.id, 'central.inbox', (signal) => invokeNative(p.pluginId, p.id, 'central.inbox', { after: cursor(source) }, undefined, signal), 20_000).catch(() => null)
          if (!out) return null
          const box = central.normalizeCentralInbox(out.value, cursor(source))
          if (p.pluginId === 'vvpost-vvbuilder') {
            await editorHub.flush()
            const dir = await currentWorkspaceDir()
            if (dir) for (const item of box.items) {
              const id = item.thread
              const handled = await editorHub.worker(dir, item, async text => {
                if (dir !== await currentWorkspaceDir()) throw new Error('PROJECT_CHANGED')
                await withNative(p.pluginId,p.id,'chat.send',signal =>
                  invokeNative(p.pluginId,p.id,'chat.send',{id,text,replyTo:item.id},undefined,signal),20000)
              }).catch(()=>false)
              if (handled) {
                item.text = 'Editor request queued for local approval.' // i18n-ignore: data for the orchestrator
                item.question = false
                delete item.reply
              }
            }
          }
          return {source,...box}
        })
      )
      return boxes.filter((b): b is NonNullable<typeof b> => !!b)
    },
    // O agente do relay: a fila é a mesma do MCP; o túnel e o pedido de acesso são os da tela do MCP.
    relay: {
      queue: await relayPedidos(),
      state: async () => {
        const s = await getMcpRelayState()
        return { on: s.status === 'ready', unlockedForS: s.unlockedForS, pairing: s.pairing?.code ?? null, agents: s.agents?.length ?? 0, roster: s.agents }
      },
      start: async () => {
        await setMcpRelay(true)
      },
      decide: async (code: string, approve: boolean) => {
        if (!relayInstance) throw new Error(t('O túnel do MCP não está ativo.'))
        await relayInstance.decide(code, approve)
      },
      // O agente consulta a fila por cron.
    }
  }
  const out = await central.centralChat(host, op, params)
  if (op === 'action' && input.action === 'project-settings') return out
  if (op === 'threads') {
    const setup = pages.normalizeChatSetup(out)
    const create = pages.normalizeChatCreate(out)
    const relayChat = await import('./relay-chat')
    return relayChat.withRelayPairing({ threads: pages.normalizeChatThreads(out), ...(setup.some((s) => !s.done) && { setup }), ...(create && { create }) }, await relayPairingFor('vvpost'))
  }
  if (op === 'thread') {
    const approval = (out as {approval?: {key:string;preview:string}}).approval
    return { ...pages.normalizeChatView(out), ...(approval && {approval}) }
  }
  // Configurar campainha: a central pede a tela do MCP (só ela, nunca um plugin, escolhe uma tela do app).
  return { ok: true, ...pages.normalizeOutcome(out), ...((out as { open?: unknown } | null)?.open === 'mcp' && { open: 'mcp' as const }) }
}

/** O alvo do menu de contexto que chega ao plugin: só os campos conhecidos, curtos. */
function menuTarget(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const target: Record<string, string> = {}
  for (const k of ['kind', 'name', 'connectorId', 'endpointId', 'scenarioId', 'flowId', 'file']) if (typeof o[k] === 'string') target[k] = (o[k] as string).slice(0, 500)
  return target['kind'] ? target : undefined
}

/** A escolha dos seletores do chat (params.options): só texto, até 4. */
function optionValues(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out = Object.fromEntries(
    Object.entries(raw as Record<string, unknown>)
      .filter(([k, v]) => typeof v === 'string' && /^[\w.-]{1,40}$/.test(k))
      .slice(0, 8)
      .map(([k, v]) => [k, (v as string).slice(0, 80)])
  )
  return Object.keys(out).length ? out : undefined
}

/** chat.create: o texto do pedido, o botão escolhido, o alvo do menu de contexto, se o pedido veio de lá, e os anexos. */
function createParams(raw: Record<string, unknown>, pages: PagesModule): Record<string, unknown> {
  const text = typeof raw['text'] === 'string' ? raw['text'].trim().slice(0, 20_000) : ''
  if (!text) throw new Error(t('O pedido está vazio.'))
  const action = typeof raw['action'] === 'string' ? raw['action'].slice(0, 64) : undefined
  const target = menuTarget(raw['target'])
  const options = optionValues(raw['options'])
  const attachments = pages.chatAttachments(raw['attachments'])
  return { text, ...(action && { action }), ...(target && { target }), ...(options && { options }), ...(attachments.length && { attachments }) }
}

type PagesModule = typeof import('@vvpost/core/plugins/pages')

/** chat.send: o que a tela mandou, com os anexos conferidos. */
function sendParams(raw: Record<string, unknown>, pages: PagesModule): Record<string, unknown> {
  const { attachments: _, ...rest } = raw
  const attachments = pages.chatAttachments(raw['attachments'])
  return { ...rest, ...(attachments.length && { attachments }) }
}


/** Um botão de item do Explorador (action.method): roda no processo do plugin e volta com a mensagem dele. */
export async function pluginExplorerAction(input: { pluginId: string; pageId: string; method: string; params?: unknown; environmentId?: string }): Promise<WorkspaceResult<PluginNativeOutcome>> {
  return attempt(async () => {
    const pluginId = String(input.pluginId)
    const pageId = String(input.pageId)
    const method = String(input.method)
    const env = input.environmentId ? String(input.environmentId) : undefined
    const out = await withNative(pluginId, pageId, method, (signal) => invokeNative(pluginId, pageId, method, input.params, env, signal), 120_000)
    if (!out.page.explorer) throw new Error(t('A página {pageId} não declara explorer no manifesto.', { pageId }))
    return outcome(out)
  })
}

/** Os itens das páginas de plugin na barra de status (method "status"); página que falhou fica de fora. */
export async function pluginStatus(environmentId?: string): Promise<WorkspaceResult<PluginStatusItem[]>> {
  return attempt(async () => {
    const pagesMod = await import('@vvpost/core/plugins/pages')
    const pages = (await (await getPlugins()).pages()).filter((p) => p.status)
    const env = environmentId ? String(environmentId) : undefined
    const items = await Promise.all(
      pages.map(async (page): Promise<PluginStatusItem | null> => {
        try {
          const out = await withNative(page.pluginId, page.id, 'status', (signal) => invokeNative(page.pluginId, page.id, 'status', undefined, env, signal), 15_000)
          const st = pagesMod.normalizeStatus(out.value)
          return st && { pluginId: page.pluginId, pageId: page.id, ...st, refreshSeconds: page.status?.refreshSeconds ?? 30, ...(page.chat && { chat: true }) }
        } catch (err) {
          return { pluginId: page.pluginId, pageId: page.id, text: page.chat?.title ?? page.title, tone: 'danger', title: (err as Error).message.slice(0, 300), refreshSeconds: page.status?.refreshSeconds ?? 30, ...(page.chat && { chat: true }) }
        }
      })
    )
    return items.filter((i): i is PluginStatusItem => !!i)
  })
}

// ---- Origens de plugin no Histórico (contributes.pages[].history) ----

/** Quando cada origem foi lida por último (o intervalo vale para a origem, não por tela) e a leitura em andamento. */
const originSyncedAt = new Map<string, number>()
let originSync: Promise<HistoryOriginSync> | null = null

/** As páginas de plugin com history: o filtro do Histórico e as origens da história de um endpoint. */
export async function listHistoryOrigins(): Promise<HistoryOriginInfo[]> {
  try {
    const pages = (await (await getPlugins()).pages()).filter((p) => p.history)
    return pages.map((p) => ({ pluginId: p.pluginId, pageId: p.id, label: p.history!.label, chat: !!p.chat, refreshSeconds: p.history!.refreshSeconds ?? 60 }))
  } catch {
    return []
  }
}

/**
 * Busca as execuções novas de cada origem ("history.runs", com os ids que o Histórico já tem em params.known) e grava
 * cada uma marcada com a origem, pelo mesmo Secret Sanitizer e máscara de PII do resto. Uma origem lida há menos que
 * o refreshSeconds dela é pulada (force lê de novo); uma leitura em andamento é reaproveitada.
 */
export function syncHistoryOrigins(environmentId?: string, force = false): Promise<HistoryOriginSync> {
  return (originSync ??= (async (): Promise<HistoryOriginSync> => {
    const out: HistoryOriginSync = { imported: 0, errors: [] }
    const origins = await listHistoryOrigins()
    if (!origins.length) return out
    const env = typeof environmentId === 'string' && environmentId ? environmentId : undefined
    const [pages, record, store, tt] = await Promise.all([import('@vvpost/core/plugins/pages'), getRecord(), getHistory(), getTraced()])
    for (const o of origins) {
      const source = `${o.pluginId}/${o.pageId}`
      const last = originSyncedAt.get(source) ?? 0
      if (!force && Date.now() - last < o.refreshSeconds * 1000) continue
      originSyncedAt.set(source, Date.now())
      try {
        const known = await store.originIds(source)
        const res = await withNative(o.pluginId, o.pageId, 'history.runs', (signal) => invokeNative(o.pluginId, o.pageId, 'history.runs', { known }, env, signal), 60_000)
        for (const run of pages.normalizeHistoryRuns(res.value)) {
          if (await store.hasOrigin(`${source}/${run.id}`)) continue
          const origin = { pluginId: o.pluginId, pageId: o.pageId, label: o.label, id: run.id, ref: run.ref }
          if ((await saveRun(record.pluginRun(run, origin), tt.sanitizer)) !== null) out.imported++
        }
      } catch (err) {
        out.errors.push({ pluginId: o.pluginId, pageId: o.pageId, label: o.label, message: (err as Error).message.slice(0, 300) })
      }
    }
    return out
  })().finally(() => (originSync = null)))
}

/**
 * A história de um endpoint no Catálogo: as execuções do Histórico que passaram por ele (de qualquer origem, as dos
 * plugins também, depois de buscar as novas) e o que cada origem de plugin conta dele ("history.endpoint", com o alvo e
 * os ids das execuções dela que já estão aqui em params.refs).
 */
export async function getEndpointHistory(input: unknown): Promise<WorkspaceResult<EndpointHistory>> {
  return attempt(async () => {
    const i = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
    const connectorId = typeof i['connectorId'] === 'string' ? i['connectorId'] : ''
    const endpointId = typeof i['endpointId'] === 'string' ? i['endpointId'] : ''
    if (!connectorId || !endpointId) throw new Error(t('Endpoint inválido.'))
    const env = typeof i['environmentId'] === 'string' && i['environmentId'] ? i['environmentId'] : undefined
    await syncHistoryOrigins(env).catch(() => undefined)
    const [store, origins, pages, workspace] = await Promise.all([getHistory(), listHistoryOrigins(), import('@vvpost/core/plugins/pages'), loadCatalog().catch(() => null)])
    const runs = await store.endpointRuns(connectorId, endpointId)
    const endpoint = workspace?.connectors.get(connectorId)?.endpoints?.find((e) => e.id === endpointId)
    const target = { connectorId, endpointId, name: endpoint?.name ?? endpointId, ...(endpoint?.method && { method: endpoint.method }), ...(endpoint?.path && { path: endpoint.path }) }
    const plugins = await Promise.all(
      origins.map(async (o): Promise<EndpointHistory['plugins'][number]> => {
        const base = { pluginId: o.pluginId, pageId: o.pageId, label: o.label, chat: o.chat }
        const refs = [...new Set(runs.filter((r) => r.run.origin?.pluginId === o.pluginId && r.run.origin.pageId === o.pageId).map((r) => r.run.origin!.id))]
        try {
          const res = await withNative(o.pluginId, o.pageId, 'history.endpoint', (signal) => invokeNative(o.pluginId, o.pageId, 'history.endpoint', { target, refs }, env, signal), 30_000)
          return { ...base, items: pages.normalizeEndpointHistory(res.value) }
        } catch (err) {
          return { ...base, items: [], error: (err as Error).message.slice(0, 300) }
        }
      })
    )
    return { runs, plugins }
  })
}

/** Os itens de plugin no menu de contexto do Explorador (contributes.pages[].menu). */
export async function pluginMenus(): Promise<WorkspaceResult<PluginMenuInfo[]>> {
  return attempt(async () => {
    const all: PluginMenuInfo['targets'] = ['connector', 'endpoint', 'scenario', 'flow', 'markdown']
    return (await (await getPlugins()).pages())
      .filter((p) => p.menu)
      .map((p) => ({ pluginId: p.pluginId, pageId: p.id, label: p.menu!.label, targets: p.menu!.targets ?? all }))
  })
}

/**
 * Um item de plugin no menu de contexto: method "menu" com params.target e params.draft (o app aceita um pedido
 * sugerido em vez de abrir na hora: a resposta com `draft` vai à caixa do balão). Volta a mensagem do plugin.
 */
export async function pluginMenuRun(input: PluginMenuInput): Promise<WorkspaceResult<PluginNativeOutcome>> {
  return attempt(async () => {
    const pluginId = String(input.pluginId)
    const pageId = String(input.pageId)
    const env = input.environmentId ? String(input.environmentId) : undefined
    const target = menuTarget(input.target) ?? {}
    const out = await withNative(pluginId, pageId, 'menu', (signal) => invokeNative(pluginId, pageId, 'menu', { target, draft: true }, env, signal), 120_000)
    if (!out.page.menu) throw new Error(t('A página {pageId} não declara menu no manifesto.', { pageId }))
    return outcome(out)
  })
}

/** As revisões abertas por plugins no workspace aberto (o painel Git mostra e avisa). */
export async function pluginReviews(): Promise<WorkspaceResult<PluginReview[]>> {
  return attempt(async () => (await import('./workspace/page-review')).listReviews(await currentRootDir()))
}

export async function pluginReviewDiff(id: string, path: string): Promise<WorkspaceResult<FileDiff>> {
  return attempt(async () => (await import('./workspace/page-review')).reviewDiff(id, path))
}

/**
 * Uma ação da revisão: pages[id].call com method "review.action" e params { action, text?, notes?, key?, head, base }, pelo
 * conector da página no ambiente em que a revisão abriu. A resposta vale como as outras (message, receive e até outra
 * review); a revisão respondida fecha.
 */
export async function pluginReviewAction(input: PluginReviewActionInput): Promise<WorkspaceResult<PluginNativeOutcome>> {
  return attempt(async () => {
    const reviews = await import('./workspace/page-review')
    const s = reviews.reviewOwner(String(input.id))
    if (!s) throw new Error(t('Esta revisão já foi fechada.'))
    const action = s.actions.find((a) => a.id === String(input.action))
    if (!action) throw new Error(t('Ação desconhecida nesta revisão: {action}', { action: String(input.action) }))
    const text = typeof input.text === 'string' ? input.text.trim().slice(0, 20_000) : ''
    // As notas na linha do diff só vão ao plugin que as aceita, e só de arquivos desta revisão.
    const notes = s.notes ? (await import('@vvpost/core/plugins/pages')).normalizeReviewNotes(input.notes, s.files.map((f) => f.path)) : []
    // Com notas, o comentário obrigatório pode ficar vazio: as notas dizem o que mudar.
    if (action.text === 'required' && !text && !notes.length) throw new Error(t('{label} precisa do comentário.', { label: action.label }))
    const params = { action: action.id, ...(text && { text }), ...(notes.length && { notes }), ...(s.key && { key: s.key }), head: s.head, base: s.base }
    const out = await withNative(s.pluginId, s.pageId, 'review.action', (signal) => invokeNative(s.pluginId, s.pageId, 'review.action', params, s.environmentId, signal), 120_000)
    // A ação respondida fecha a revisão; uma revisão nova na resposta (do mesmo key) já trocou esta.
    await reviews.closeReview(s.id)
    return outcome(out)
  })
}

export async function pluginReviewClose(id: string): Promise<WorkspaceResult<null>> {
  return attempt(async () => {
    await (await import('./workspace/page-review')).closeReview(id)
    return null
  })
}

/** As páginas só leitura dos plugins em Documentos (method "docs"). */
export async function pluginDocs(environmentId?: string): Promise<WorkspaceResult<PluginDocsSection[]>> {
  return attempt(async () => {
    const pagesMod = await import('@vvpost/core/plugins/pages')
    const pages = (await (await getPlugins()).pages()).filter((p) => p.docs)
    const env = environmentId ? String(environmentId) : undefined
    return Promise.all(
      pages.map(async (page): Promise<PluginDocsSection> => {
        const base = { pluginId: page.pluginId, pageId: page.id, title: page.docs?.title ?? page.title, ...(page.connector && { connector: page.connector }) }
        try {
          const out = await withNative(page.pluginId, page.id, 'docs', (signal) => invokeNative(page.pluginId, page.id, 'docs', undefined, env, signal))
          return { ...base, pages: pagesMod.normalizeDocPages(out.value) }
        } catch (err) {
          return { ...base, pages: [], error: (err as Error).message.slice(0, 300) }
        }
      })
    )
  })
}

/**
 * vvpost.repo de uma página que declara repo no manifesto: o Git do workspace aberto (page-repo.ts). O bundle vai e
 * volta só pelo conector da página, com os limites dela; a página recebe o resumo, nunca o conteúdo.
 */
export async function pluginPageRepo(input: PluginPageRepoInput): Promise<WorkspaceResult<unknown>> {
  const { controller, done } = pageController(String(input.session))
  try {
    return await attempt(async () => {
      const { page, ctx, send } = await pageSend(String(input.session), String(input.pluginId), String(input.pageId))
      if (!page.repo) throw new Error(t('A página {pageId} não declara repo no manifesto: vvpost.repo fica fechado.', { pageId: page.id }))
      const dir = await currentRootDir()
      if (!dir) throw new Error(t('Nenhum workspace aberto.'))
      const repo = await import('./workspace/page-repo')
      const environmentId = input.environmentId ? String(input.environmentId) : undefined
      const viaConnector: import('./workspace/page-repo').PageSend = async (request) => {
        const result = await send(request, environmentId, ctx, controller.signal)
        if (controller.signal.aborted) throw new Error(t('A página fechou.'))
        return result
      }
      const options = input.options && typeof input.options === 'object' ? input.options : {}
      // Por projeto (docs/git-workspace.md, Git de cada projeto): options.project escolhe o Git do projeto; sem ele, o da raiz.
      const [{ projectLayout }, projectGit] = await Promise.all([import('@vvpost/core/projects'), import('./workspace/project-git')])
      const wsRoot = projectLayout(contentDir ?? dir).root
      const projectId = typeof options['project'] === 'string' ? options['project'] : undefined
      if (input.op === 'skills') {
        if (input.pluginId !== 'vvpost-vvbuilder' || input.pageId !== 'console') throw Error('SKILL_DENIED')
        const ws = await loadCatalog({ fresh: true })
        if (ws.dir !== await currentWorkspaceDir()) throw Error('SKILL_CHANGED')
        const { stageSkills } = await import('./project-skills')
        return stageSkills(ws, options)
      }
      if (input.op === 'projects') return projectGit.workspaceGit(contentDir ?? dir)
      if (input.op === 'init') return projectGit.initProjectGit(wsRoot, projectId, { pasta: options['pasta'] })
      if (input.op === 'newProject') {
        // Um projeto novo no workspace, para a página mandar trabalho a ele: com o Git da raiz ou um Git próprio (git:
        // "novo"). Clonar do conector fica no Explorador: a página não traz para a máquina um repositório da conta da pessoa.
        const name = typeof options['name'] === 'string' ? options['name'].trim() : ''
        if (!name) throw new Error(t('Dê um nome ao projeto.'))
        const mode = options['git'] === 'novo' ? 'novo' : options['git'] === undefined || options['git'] === 'raiz' ? 'raiz' : null
        if (!mode) throw new Error(t('vvpost.repo.newProject: git é "raiz" ou "novo"; para um repositório do conector, use o Explorador.'))
        const { newProject } = await import('./workspace/project-git-op')
        const created = await newProject(wsRoot, { name, git: mode, ...(typeof options['pasta'] === 'string' && { pasta: options['pasta'] }) })
        invalidateCatalog()
        return created
      }
      // path (e remote): o receive vai para o Git da pasta de onde o job saiu, como na resposta nativa (receive.path).
      // Antes, a página ignorava path e trazia para o Git da raiz, longe de onde o pedido saiu.
      const jobPath = input.op === 'receive' && typeof options['path'] === 'string' ? options['path'] : undefined
      const gitDir = jobPath
        ? await (await import('./workspace/origin-repo')).originGitDir(jobPath, typeof options['remote'] === 'string' ? options['remote'] : undefined)
        : projectId
          ? projectGit.projectGitDir(wsRoot, projectId)
          : dir
      if (input.op === 'info') return repo.repoInfo(gitDir)
      if (typeof input.url !== 'string') throw new Error(t('vvpost.repo: url é obrigatória'))
      if (input.op === 'send') return repo.repoSend(gitDir, input.url, options, viaConnector)
      if (input.op === 'receive') {
        const got = await repo.repoReceive(gitDir, input.url, options, page.repo.branches, viaConnector)
        const { sameDir } = await import('./workspace/origin-repo')
        return jobPath && !sameDir(jobPath, dir) ? { ...got, path: jobPath } : got
      }
      throw new Error(t('vvpost.repo: operação desconhecida'))
    })
  } finally {
    done()
  }
}

let containerSetup: import('./containers/setup').ContainerSetup | undefined

async function containerTools() {
  const [runtime, setup] = await Promise.all([import('./containers/runtime'), import('./containers/setup')])
  const { access, readFile: read } = await import('node:fs/promises')
  const { execFile } = setup
  const detect = () =>
    runtime.detectRuntime({
      platform: process.platform,
      env: process.env,
      home: app.getPath('home'),
      exists: (path) => access(path).then(() => true, () => false),
      readText: (path) => read(path, 'utf8').catch(() => null),
      get: (host, path) => runtime.dockerGet(host, path),
      run: async (file, args, env) => {
        const out = await execFile(file, args, env)
        return out.code === 0 ? out.stdout : null
      }
    })
  // Uma pasta de dados própria (--user-data-dir: testes, uma segunda instalação) ganha pilhas próprias: o projeto
  // Compose leva um sufixo da pasta, e o Subir de lá nunca mexe na pilha da instalação padrão.
  const own = app.commandLine.hasSwitch('user-data-dir')
  containerSetup ??= new setup.ContainerSetup({
    stateDir: join(app.getPath('userData'), 'containers'),
    ...(own && { suffix: createHash('sha256').update(app.getPath('userData')).digest('hex').slice(0, 6) }),
    detect,
    home: app.getPath('home'),
    exists: (path) => access(path).then(() => true, () => false)
  })
  return { detect, setup: containerSetup }
}

/** Cria o conector da página (contributes.pages[].connector) para o endereço dado; o que já existe fica como está. */
async function connectPageConnector(page: PluginPageEntry, url: string | null) {
  if (!page.connector) throw new Error(t('A página {pageId} não declara connector: não há conector para criar.', { pageId: page.id }))
  if (url && !/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/.test(url)) throw new Error(t('A URL precisa começar com http:// ou https://.'))
  if (!url) throw new Error(t('Suba os contêineres antes de ligar o conector.'))
  const catalog = await loadCatalog()
  const existing = catalog.connectors.get(page.connector)
  if (existing) return { connector: page.connector, created: false, baseUrl: existing.config?.baseUrl ?? null }
  const saved = await saveConnector({ id: page.connector, name: page.title, version: '1.0.0', description: t('Criado pelo setup da página {title} (vvpost.containers).', { title: page.title }), config: { baseUrl: url }, endpoints: [] })
  if (!saved.ok) throw new Error(saved.message)
  return { connector: page.connector, created: true, baseUrl: url, file: saved.value.file }
}

let relayInstance: import('./containers/relay').Relay | undefined
/** O servidor MCP do modo relay ligado agora (o ouvinte em 127.0.0.1:8190), para a troca de projeto alcançar. */
let relayMcp: import('./mcp/app').RunningAppMcp | null = null
const relayListeners = new Set<(state: import('./containers/relay').RelayState) => void>()
let conversasExecucao: import('./relay/conversas').ConversasExecucao | undefined
let relayQueue: Promise<import('./relay/pedidos').RelayPedidos> | undefined

/** A fila de pedidos da central para o agente do relay (userData/relay/pedidos.json): uma só, do MCP e da central. */
function relayPedidos(): Promise<import('./relay/pedidos').RelayPedidos> {
  relayQueue ??= Promise.all([import('./relay/pedidos'), import('./relay/conversas')]).then(([{ RelayPedidos }, { ConversasExecucao }]) => {
    const dir = join(app.getPath('userData'), 'relay')
    const queue = new RelayPedidos(join(dir, 'pedidos.json'))
    conversasExecucao = new ConversasExecucao(queue, join(dir, 'execucoes'))
    return queue
  })
  return relayQueue
}
let relayKeys: import('./relay/agentes').RelayAgentes | undefined
/** As chaves de agente do relay (userData/relay/agentes.json, só o hash): o unlock entrega e confere. */
async function relayAgentes(): Promise<import('./relay/agentes').RelayAgentes> {
  if (!relayKeys) {
    const { RelayAgentes } = await import('./relay/agentes')
    relayKeys ??= new RelayAgentes(join(app.getPath('userData'), 'relay', 'agentes.json'))
  }
  return relayKeys
}

async function withRelayExtras(state: import('./containers/relay').RelayState): Promise<import('./containers/relay').RelayState> {
  const [agents, { readRelayOptions }] = await Promise.all([relayAgentes(), import('./containers/relay')])
  const options = await readRelayOptions(app.getPath('userData'))
  return {
    ...state,
    agents: agents.listar().map((a) => ({
      id: a.id, name: a.nome, createdAt: a.criadoEm, lastUsedAt: new Date(agents.ultima(a.id) ?? a.ultimoUso).toISOString(),
      controller: agents.controlador() === a.id, projects: a.projetos ?? [], active: state.status === 'ready' && agents.ativo(a.id)
    })),
    keyBlockedS: agents.bloqueadoS(),
    autoStart: options.autoStart,
    tunnelChoice: options.tunnel
  }
}

/** O plugin do VVBuilder: o chat dele mostra o pedido de acesso do chat com Aprovar e Recusar. */
const VVBUILDER_PLUGIN = 'vvpost-vvbuilder'

/**
 * O resultado do VVBuilder para o agente (mcp/resultado-tools.ts): o mesmo caminho do "Trazer para o projeto" do balão.
 * A página do plugin diz de onde vem o bundle e para qual pasta ele volta (o método trazer, que só devolve a diretiva);
 * ver e trazer arquivos leem o bundle numa ref escondida, e juntar roda o próprio trazer pelo invokeNative (receive com
 * merge), como o clique da pessoa.
 */
function vvbuilderResultados(): import('./mcp/resultado-tools').McpResultados {
  const pagina = async () => {
    const page = (await (await getPlugins()).pages()).find((p) => p.pluginId === VVBUILDER_PLUGIN && p.repo)
    if (!page) throw new Error(t('O plugin vvpost-vvbuilder não está instalado (Extensões e Plugins).'))
    return page
  }
  // A branch que a execução entregou ao VVPost, pelo conector da página.
  const entrega = async (job: number, signal?: AbortSignal) => {
    const page = await pagina()
    const { ctx, send } = await pageSend(`native:${page.pluginId}:${page.id}`, page.pluginId, page.id)
    if (page.connector && !ctx.workspace?.connectors.has(page.connector)) throw new Error(t('O workspace não tem o conector {connector}.', { connector: page.connector }))
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), 120_000)
    const abort = () => ctl.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const via: import('./workspace/page-repo').PageSend = (request) => send(request, undefined, ctx, ctl.signal)
    const done = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    try {
      const got = await via({ method: 'GET', url: `/api/jobs/${job}`, headers: [], timeoutMs: 30_000 })
      if (!got.ok) throw new Error(got.error.message)
      if (got.response.status === 404) throw new Error(t('A execução #{job} não existe no VVBuilder.', { job }))
      if (got.response.status < 200 || got.response.status >= 300) throw new Error(t('O VVBuilder respondeu HTTP {status} para a execução #{job}.', { status: got.response.status, job }))
      const body = JSON.parse(got.response.body) as { job?: { status?: unknown; result?: { delivery?: { vvpost?: { branch?: unknown } } } } }
      const branch = body.job?.result?.delivery?.vvpost?.branch
      if (typeof branch !== 'string' || !branch) {
        throw new Error(t('A execução #{job} ainda não entregou uma branch para o VVPost (status {status}).', { job, status: String(body.job?.status ?? '?') }))
      }
      const [plugins, pages] = await Promise.all([getPlugins(), import('@vvpost/core/plugins/pages')])
      const value = await plugins.invokePage(page.pluginId, page.id, { method: 'trazer', params: { job, branch } }, (request, s) => send(request, undefined, ctx, s), ctl.signal, await toolWorkspaceDir())
      const receive = pages.repoDirective(value).receive
      if (!receive) throw new Error(t('O plugin vvpost-vvbuilder não devolveu de onde trazer a execução #{job}.', { job }))
      const root = await currentRootDir()
      const dir = receive.path ? await (await import('./workspace/origin-repo')).originGitDir(receive.path, receive.remote) : root
      if (!dir) throw new Error(t('Nenhum workspace aberto.'))
      // O workspace da escolha "Juntar sozinho": a pasta do job e, quando ela é a do workspace aberto, o projeto aberto
      // nele (a central guarda a escolha pela pasta do conteúdo).
      const { sameDir } = await import('./workspace/origin-repo')
      const aberto = root ? (contentDir ?? root) : null
      const workspaces = [...new Set([receive.path, ...(aberto && (!receive.path || (root && sameDir(receive.path, root)) || sameDir(receive.path, aberto)) ? [aberto] : [])].filter((w): w is string => !!w))]
      return { page, branch, receive, dir, workspaces, via, done }
    } catch (err) {
      done()
      throw err
    }
  }
  return {
    async ver(job, opts, signal) {
      const e = await entrega(job, signal)
      try {
        const r = await (await import('./workspace/page-repo')).repoResultado(e.dir, e.receive.url, String(job), e.via, opts)
        return { job, branch: e.branch, ...(e.receive.path && { pasta: e.receive.path }), ...r }
      } finally {
        e.done()
      }
    },
    async trazer(job, arquivos, opts, signal) {
      const e = await entrega(job, signal)
      try {
        const r = await (await import('./workspace/page-repo')).repoTrazerArquivos(e.dir, e.receive.url, String(job), arquivos, e.via, opts)
        return { job, branch: e.branch, ...(e.receive.path && { pasta: e.receive.path }), ...r }
      } finally {
        e.done()
      }
    },
    async juntar(job, signal) {
      const e = await entrega(job, signal)
      e.done()
      // O mesmo clique do "Trazer para o projeto": o trazer do plugin, com o receive e o merge feitos pelo app.
      const out = await withNative(e.page.pluginId, e.page.id, 'trazer', (s) => invokeNative(e.page.pluginId, e.page.id, 'trazer', { job, branch: e.branch }, undefined, s), 300_000)
      const got = out.received
      if (!got) throw new Error(t('O VVPost não trouxe a branch {branch}.', { branch: e.branch }))
      return {
        job,
        branch: got.branch,
        head: got.head,
        ...(got.path && { pasta: got.path }),
        ...(got.into && { em: got.into }),
        juntado: got.merged === true,
        ...(got.mergeError && { problema: got.mergeError })
      }
    },
    async juntarSozinho(job, signal) {
      const e = await entrega(job, signal)
      e.done()
      const { centralJuntarSozinho } = await import('./central/chat')
      return e.workspaces.some((w) => centralJuntarSozinho(app.getPath('userData'), w))
    }
  }
}

/**
 * O modo relay do MCP (src/main/containers/relay.ts): um só para o botão "Ativar túnel" da tela do MCP e o --relay da
 * abertura. O ouvinte é o servidor MCP completo do app (as mesmas opções do da barra de status), com o pareamento.
 */
export async function relayService(onChange?: (state: import('./containers/relay').RelayState) => void) {
  if (onChange) relayListeners.add(onChange)
  if (relayInstance) return relayInstance
  const [mod, { McpPairing }] = await Promise.all([import('./containers/relay'), import('./mcp/pairing')])
  const { detect } = await containerTools()
  const pairing = new McpPairing()
  relayInstance = new mod.Relay({
    userDataDir: app.getPath('userData'),
    pairing,
    detect,
    listen: async ({ port, token, trustHost, sessionTrace }) => {
      const dir = await currentWorkspaceDir()
      if (!dir) throw new Error(t('Abra um workspace no painel Git para ativar o túnel do MCP.'))
      const off = featureDenial('mcp')
      if (off) throw new Error(off)
      const [m, options, queue, agents] = await Promise.all([import('./mcp/app'), appMcpOptions(), relayPedidos(), relayAgentes()])
      const running = await m.startAppMcp(dir, { ...options, port, relay: { pairing, token, trustHost, queue, agents, sessionTrace } })
      if (contentDir && contentDir !== dir) running.setWorkspaceDir(contentDir)
      relayMcp = running
      return {
        close: async () => {
          if (relayMcp === running) relayMcp = null
          await running.close()
        }
      }
    },
    onChange: (state) => {
      for (const listener of relayListeners) listener(state)
    }
  })
  watchRelayPairing(relayInstance)
  return relayInstance
}

/** O estado do modo relay para a tela do MCP; sem nada ligado nesta sessão, desligado (sem carregar nada). */
export async function getMcpRelayState(): Promise<import('./containers/relay').RelayState> {
  if (relayInstance) return withRelayExtras(await relayInstance.status())
  const { join: joinPath } = await import('node:path')
  return withRelayExtras({ status: 'off', step: '', lines: [], url: null, tunnel: null, persistent: false, port: null, pairing: null, unlockedForS: 0, secretsFile: joinPath(app.getPath('userData'), 'relay', 'secrets.json') })
}

/** "Ativar túnel" / "Desligar túnel" da tela do MCP, e o --relay da abertura (que depois espera o fim com relayDone). */
export async function setMcpRelay(enabled: boolean, tunnel?: import('./containers/relay').RelayTunnelKind): Promise<import('./containers/relay').RelayState> {
  const relay = await relayService()
  if (!enabled) return withRelayExtras(await relay.down())
  // Servidores separados: uma porta local ocupada não deve derrubar o túnel.
  await switchMcpServer(true)
  // Sem túnel pedido (o botão, a central, a abertura), vale o escolhido na tela do MCP.
  const { readRelayOptions } = await import('./containers/relay')
  return withRelayExtras(relay.start({ tunnel: tunnel ?? (await readRelayOptions(app.getPath('userData'))).tunnel }))
}

/**
 * O túnel escolhido na tela do MCP (Automático, Dev Tunnels ou Cloudflare): fica guardado e vale no próximo Ativar túnel.
 * Com o túnel no ar por outro provedor, religa já pelo escolhido: o endereço do conector muda e a tela avisa.
 */
export async function setMcpRelayTunnel(kind: unknown): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => {
    const { isRelayTunnel, writeRelayOptions } = await import('./containers/relay')
    if (!isRelayTunnel(kind)) throw new Error(t('Túnel desconhecido.'))
    await writeRelayOptions(app.getPath('userData'), { tunnel: kind })
    const now = relayInstance ? await relayInstance.status() : null
    const on = !!now && (now.status === 'running' || now.status === 'ready')
    if (on && kind !== 'auto' && now!.tunnel !== kind) {
      const relay = await relayService()
      await relay.down()
      return setMcpRelay(true, kind)
    }
    return getMcpRelayState()
  })
}

/** Ligar o túnel ao abrir o VVPost: na abertura, sem o --relay, liga quieto (a tela do MCP mostra o estado). */
export async function autoStartMcpRelay(): Promise<void> {
  try {
    const { readRelayOptions } = await import('./containers/relay')
    if (!(await readRelayOptions(app.getPath('userData'))).autoStart || !(await currentWorkspaceDir())) return
    await setMcpRelay(true)
  } catch {
    // Sem túnel ao abrir, a tela do MCP segue com o botão Ativar túnel.
  }
}

export async function setMcpRelayAutoStart(on: boolean): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => {
    const { writeRelayOptions } = await import('./containers/relay')
    await writeRelayOptions(app.getPath('userData'), { autoStart: on })
    return getMcpRelayState()
  })
}

/** Revogar na tela do MCP: a chave sai e o acesso aberto agora trava (o agente revogado não segue até os 30 minutos). */
export async function configureMcpRelayAgent(id: unknown, name: unknown, projects: unknown, controller: unknown): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => {
    if (typeof id !== 'string' || typeof name !== 'string' || typeof controller !== 'boolean' ||
        !Array.isArray(projects) || !projects.every(x => typeof x === 'string')) throw new Error(t('Configuração inválida.'))
    const agents = await relayAgentes()
    agents.configurar(id, name, projects, controller)
    return getMcpRelayState()
  })
}

export async function revokeMcpRelayAgent(id: string): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => {
    const agents = await relayAgentes()
    if (id === 'all') agents.revogarTodas()
    else if (!agents.revogar(id)) throw new Error(t('Essa chave de agente não existe mais.'))
    // A sessão confere a chave em toda chamada. Revogar uma chave preserva as outras.
    if (id === 'all' && relayInstance) await relayInstance.lockNow()
    return getMcpRelayState()
  })
}

// Clientes antigos recebem uma orientação sem disparar avisos nem alterar as configurações salvas.
export async function testMcpRelayBell(): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => { throw new Error(t('Use um cron no agente para consultar a fila do relay.')) })
}
export const setMcpRelayBell = (_webhook: string | null) => testMcpRelayBell()
export const setMcpRelayBellGitHub = (_repo: string) => testMcpRelayBell()

/** Trocar endereço: token novo no caminho, chaves revogadas e o acesso travado. */
export async function rotateMcpRelay(): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => {
    const relay = await relayService()
    ;(await relayAgentes()).revogarTodas()
    await relay.rotate()
    return getMcpRelayState()
  })
}

/** O fim da ativação em andamento (o --relay mostra o diálogo com o endereço). */
export async function relayDone(): Promise<import('./containers/relay').RelayState> {
  return (await relayService()).done()
}

export async function decideMcpRelay(code: string, approve: boolean): Promise<WorkspaceResult<import('./containers/relay').RelayState>> {
  return attempt(async () => {
    if (!relayInstance) throw new Error(t('O túnel do MCP não está ativo.'))
    return withRelayExtras(await relayInstance.decide(code, approve))
  })
}

/**
 * O pedido de acesso do chat (o unlock do relay) chega como aviso do sistema, além da tela do MCP e do cartão no chat
 * do VVBuilder: quem pediu no chat pode estar com o VVPost minimizado.
 */
let relayWatch: ReturnType<typeof setInterval> | undefined
function watchRelayPairing(relay: import('./containers/relay').Relay): void {
  if (relayWatch) return
  let told: string | null = null
  relayWatch = setInterval(() => {
    void relay
      .poll()
      .then(async (pairing) => {
        if (!pairing || pairing.code === told) return
        told = pairing.code
        const { Notification, BrowserWindow: Windows } = await import('electron')
        if (!Notification.isSupported()) return
        const note = new Notification({ title: t('Um chat quer acessar o VVPost'), body: t('Código {code}. Confira na conversa do chat e aprove na tela do MCP do VVPost.', { code: pairing.code }) })
        note.on('click', () => {
          const win = Windows.getAllWindows()[0]
          if (win) {
            if (win.isMinimized()) win.restore()
            win.focus()
          }
        })
        note.show()
      })
      .catch(() => undefined)
  }, 4000)
  relayWatch.unref?.()
}

/** O pedido de acesso do chat do relay no chat do VVBuilder (relay-chat.ts): só com o modo relay já criado. */
async function relayPairingFor(pluginId: string): Promise<import('./containers/relay').RelayPairing | null> {
  if ((pluginId !== VVBUILDER_PLUGIN && pluginId !== 'vvpost') || !relayInstance) return null
  return relayInstance.pairing().catch(() => null)
}

/**
 * vvpost.containers de uma página que declara containers no manifesto: acha o runtime (Docker ou Rancher Desktop),
 * sobe, para e remove o Compose do plugin (src/main/containers) e cria o conector da página apontando para a porta
 * escolhida. A página recebe o estado e o progresso, nunca o .env.
 */
export async function pluginPageContainers(input: PluginPageContainersInput): Promise<WorkspaceResult<unknown>> {
  return attempt(async () => {
    const plugins = await getPlugins()
    const page = (await plugins.pages()).find((p) => p.pluginId === String(input.pluginId) && p.id === String(input.pageId))
    if (!page) throw new Error(t('A página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins).', { pageId: String(input.pageId), pluginId: String(input.pluginId) }))
    const spec = page.containers
    if (!spec) throw new Error(t('A página {pageId} não declara containers no manifesto: vvpost.containers fica fechado.', { pageId: page.id }))
    const { detect, setup } = await containerTools()
    // Os kits que plugins instalados trazem para esta imagem (contributes.kits), como as CLIs do VVBuilder.
    const pluginKits = spec.kits ? await plugins.kitsFor(page.pluginId) : []
    switch (input.op) {
      case 'detect':
        return detect()
      case 'status': {
        const report = await detect()
        const connectors = (await loadCatalog().catch(() => null))?.connectors
        return {
          runtime: report,
          status: await setup.status(spec, report),
          spec: { project: spec.project, images: [...spec.images], ...(spec.port && { port: spec.port.default }) },
          connector: page.connector ? { id: page.connector, exists: !!connectors?.has(page.connector) } : null
        }
      }
      case 'builderCheck':
      case 'builderApply': {
        if (page.pluginId !== VVBUILDER_PLUGIN || page.id !== 'console' || spec.project !== 'vvbuilder-local' || !spec.kits) {
          throw new Error(t('Esta ação exige o VVBuilder local.'))
        }
        const status = await setup.status(spec)
        if (status.op?.running) return { state: 'changing', step: status.op.step }
        const port = status.port
        if (!port || !status.services.some(service => service.state === 'running')) return { state: 'offline' }
        const { builderBusy } = await import('./containers/builder-activity')
        if (await builderBusy(port)) return { state: 'busy' }
        if (input.op === 'builderCheck') return { state: 'ready' }
        const { compose } = await plugins.pageCompose(page.pluginId, page.id)
        // Building a worker can take minutes. Check again immediately before Compose replaces it.
        const started = await setup.up(spec, compose, pluginKits, undefined, async () => {
          if (await builderBusy(port)) throw new Error(t('Há trabalho em andamento. Tente aplicar a atualização mais tarde.'))
        })
        return { state: 'applying', startedAt: started.op?.startedAt }
      }
      case 'up':
        // Subiu com o endereço da porta e o workspace ainda sem o conector da página: liga nesta máquina sem pedir o
        // segundo clique. Um conector que já existe (inclusive para outro endereço) fica como está.
        return setup.up(spec, (await plugins.pageCompose(page.pluginId, page.id)).compose, pluginKits, page.connector ? async (status) => {
          if (!status.url || !(await currentWorkspaceDir())) return null
          const out = await connectPageConnector(page, status.url)
          return out.created ? t('Conector {id} ligado nesta máquina ({url}).', { id: out.connector, url: status.url }) : null
        } : undefined)
      case 'stop':
        return setup.stop(spec)
      case 'down':
        return setup.down(spec)
      case 'reset':
        return setup.reset(spec)
      case 'login':
        return setup.login(spec, Array.isArray(input.agents) ? input.agents.map(String) : [])
      case 'kits':
        return setup.kits(spec, pluginKits)
      case 'kitsSource': {
        // A pasta vem de um diálogo do VVPost, nunca da página: ela só escolhe ids depois.
        if (input.clear === true) return setup.kitsSource(spec, null, pluginKits)
        const win = (await import('electron')).BrowserWindow.getFocusedWindow()
        const options: OpenDialogOptions = { title: t('Pasta dos kits de {title}', { title: page.title }), properties: ['openDirectory'] }
        const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
        if (picked.canceled || !picked.filePaths[0]) return setup.kits(spec, pluginKits)
        return setup.kitsSource(spec, picked.filePaths[0], pluginKits)
      }
      case 'kitsChoose': {
        const ids = Array.isArray(input.kits) ? input.kits.map(String) : []
        // Só os kits novos da pasta pedem a confirmação: os de plugin já foram aceitos na instalação do plugin.
        const current = ids.length ? await setup.kits(spec, pluginKits) : null
        const novos = current ? ids.filter((id) => !current.chosen.includes(id) && !current.available.find((k) => k.id === id)?.plugin) : []
        if (current && novos.length) {
          const names = current.available.filter((k) => novos.includes(k.id)).map((k) => `${k.name}${k.version ? ` ${k.version}` : ''}`)
          const options = {
            type: 'question' as const,
            buttons: [t('Montar na próxima subida'), t('Cancelar')],
            defaultId: 0,
            cancelId: 1,
            title: page.title,
            message: t('Montar {kits} por cima de {image}?', { kits: names.join(', ') || novos.join(', '), image: spec.kits?.base ?? '' }),
            detail: t('Na próxima subida, o VVPost roda o docker build dos Dockerfiles de {folder} nesta máquina (com rede, como qualquer build) e sobe os contêineres com a imagem montada. Só confirme se você confia nessa pasta.', { folder: current.source ?? '' })
          }
          const win = (await import('electron')).BrowserWindow.getFocusedWindow()
          const answer = win ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options)
          if (answer.response !== 0) return current
        }
        return setup.kitsChoose(spec, ids, pluginKits)
      }
      case 'connect': {
        const given = typeof input.url === 'string' && input.url.trim() ? input.url.trim().replace(/\/+$/, '') : null
        return connectPageConnector(page, given ?? (await setup.status(spec)).url)
      }
      default:
        throw new Error(t('vvpost.containers: operação desconhecida'))
    }
  })
}

/** O nome com que o valor vai dentro do envelope: a variável, com escopo depois do "@" (ANTHROPIC_API_KEY@cliente:acme). */
const SEAL_AS = /^[A-Za-z_][A-Za-z0-9_]{0,63}(@[A-Za-z0-9][A-Za-z0-9._:-]{0,63})?$/
const SEAL_RECIPIENT_ID = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,199}$/

/**
 * vvpost.secrets de uma página que declara secrets no manifesto. list: os segredos do ambiente escolhido (o nome e se o
 * cofre local tem valor), nunca o valor. seal: o valor de um deles cifrado para a chave pública de cada destinatário
 * (@vvpost/core/sealed-envelope, o envelope do VVBuilder), como { [as]: valor }; a página recebe só os envelopes. A
 * confirmação da pessoa vem antes, no PluginPageFrame, com o segredo, o ambiente e a impressão de cada chave.
 */
export async function pluginPageSecrets(input: PluginPageSecretsInput): Promise<WorkspaceResult<unknown>> {
  return attempt(async () => {
    const page = (await (await getPlugins()).pages()).find((p) => p.pluginId === String(input.pluginId) && p.id === String(input.pageId))
    if (!page) throw new Error(t('A página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins).', { pageId: String(input.pageId), pluginId: String(input.pluginId) }))
    if (!page.secrets?.seal) throw new Error(t('A página {pageId} não declara secrets no manifesto: vvpost.secrets fica fechado.', { pageId: page.id }))
    if (!(await currentWorkspaceDir())) throw new Error(t('Nenhum workspace aberto.'))
    const environmentId = input.environmentId ? String(input.environmentId) : ''
    if (!environmentId) throw new Error(t('Escolha um ambiente no VVPost: os segredos vêm do cofre local do ambiente.'))
    const ws = await loadCatalog()
    const env = ws.environments.get(environmentId)
    if (!env) throw new Error(t('O ambiente {environmentId} não existe neste workspace.', { environmentId }))
    const [{ REQUIRED_SECRET }, { readSecretsStore }] = await Promise.all([import('@vvpost/schemas'), import('./workspace/vault')])
    const stored = (await readSecretsStore(ws.dir))[environmentId] ?? {}
    const names = Object.entries(env.variables ?? {})
      .filter(([, v]) => v.isSecret || v.value === REQUIRED_SECRET)
      .map(([name]) => name)
      .sort()
    const value = (name: string): string | null => {
      const v = Object.hasOwn(stored, name) ? stored[name] : undefined
      return typeof v === 'string' && v !== '' && v !== REQUIRED_SECRET ? v : null
    }
    if (input.op === 'list') return { environmentId, environment: env.name, secrets: names.map((name) => ({ name, configured: value(name) !== null })) }
    if (input.op !== 'seal') throw new Error(t('vvpost.secrets: operação desconhecida'))
    const name = String(input.name ?? '')
    if (!names.includes(name)) throw new Error(t('O ambiente {environment} não tem o segredo {name}.', { environment: env.name, name }))
    const plain = value(name)
    if (plain === null) throw new Error(t('O segredo {name} não tem valor no cofre local do ambiente {environment}.', { name, environment: env.name }))
    const as = input.as === undefined ? name : String(input.as)
    if (!SEAL_AS.test(as)) throw new Error(t('Nome inválido para o valor no envelope: {as}.', { as }))
    const recipients = Array.isArray(input.recipients) ? input.recipients : []
    if (!recipients.length || recipients.length > 50) throw new Error(t('Diga de 1 a 50 destinatários, cada um com a chave pública.'))
    const { checkRecipient, seal } = await import('@vvpost/core/sealed-envelope')
    const ids = new Set<string>()
    const clean = recipients.map((r) => {
      const id = String(r?.id ?? '')
      if (!SEAL_RECIPIENT_ID.test(id) || ids.has(id)) throw new Error(t('Destinatário inválido ou repetido: {id}.', { id }))
      ids.add(id)
      const out = { id, publicKey: String(r.publicKey ?? ''), ...(r.publicKeyPq !== undefined && r.publicKeyPq !== null && { publicKeyPq: String(r.publicKeyPq) }) }
      checkRecipient(out)
      return out
    })
    const sealed: Record<string, unknown> = {}
    for (const r of clean) sealed[r.id] = seal(r, { [as]: plain })
    return { environmentId, environment: env.name, name, as, sealed }
  })
}

/**
 * vvpost.findings de uma página que declara findings no manifesto: os achados do workspace aberto (page-findings.ts),
 * só dos tipos que o manifesto declara. A evidência de um achado do Histórico é o relatório da execução em markdown,
 * sem os segredos (o Histórico já grava assim, e o texto passa pelo sanitizador de novo).
 */
export async function pluginPageFindings(input: PluginPageFindingsInput): Promise<WorkspaceResult<unknown>> {
  return attempt(async () => {
    const page = (await (await getPlugins()).pages()).find((p) => p.pluginId === String(input.pluginId) && p.id === String(input.pageId))
    if (!page) throw new Error(t('A página {pageId} do plugin {pluginId} não está disponível (Extensões e Plugins).', { pageId: String(input.pageId), pluginId: String(input.pluginId) }))
    const allowed = new Set(page.findings ?? [])
    if (!allowed.size) throw new Error(t('A página {pageId} não declara findings no manifesto: vvpost.findings fica fechado.', { pageId: page.id }))
    const findings = await import('./workspace/page-findings')
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const [ws, flows, { createSecretSanitizer }] = await Promise.all([loadCatalog(), (await getFlows()).loadFlows(dir), import('@vvpost/core/sanitizer')])
    const connectors = new Set(ws.connectors.keys())
    const flowIds = new Set(flows.flows.map((f) => f.flow.id))
    const sanitizer = createSecretSanitizer()
    sanitizer.addWorkspace(ws)
    if (input.op === 'evidence') {
      if (!allowed.has('history')) throw new Error(t('A página {pageId} não lê o Histórico (findings sem history).', { pageId: page.id }))
      const key = String(input.id ?? '')
      if (!findings.belongs(key, connectors, flowIds)) throw new Error(t('O teste {key} não é deste workspace.', { key }))
      const store = await getHistory()
      const report = await import('./run-report')
      const text = await findings.historyEvidence(store, Number(input.runId), key, async (detail) => {
        const { input: run, meta } = report.historyRunReport(detail)
        return report.renderRunReport(run, meta, 'markdown')
      })
      return { id: key, runId: Number(input.runId), markdown: sanitizer.text(text) }
    }
    const kinds = (Array.isArray(input.kinds) && input.kinds.length ? input.kinds : [...allowed]).filter((k): k is 'history' | 'contract' | 'docs' => allowed.has(k as never))
    const out: Record<string, unknown> = {}
    if (kinds.includes('history')) out['history'] = await findings.historyFindings(await getHistory(), connectors, flowIds)
    if (kinds.includes('contract') || kinds.includes('docs')) {
      const lint = await lintWorkspace()
      const { contract, docs } = findings.lintFindings(lint.ok ? lint.value : null)
      if (kinds.includes('contract')) out['contract'] = contract
      if (kinds.includes('docs')) out['docs'] = docs
      if (!lint.ok) out['lintError'] = lint.message
    }
    return JSON.parse(sanitizer.text(JSON.stringify(out)))
  })
}

/** A página fechou: cancela o que ela tinha em andamento e esquece os limites dela. */
export function cancelPluginPage(session: string): void {
  for (const controller of pageCalls.get(session) ?? []) controller.abort()
  pageCalls.delete(session)
  for (const key of pageSenders.keys()) if (key.startsWith(`${session}\0`)) pageSenders.delete(key)
}

/**
 * Os extratores de fatos dos plugins ligados (contributes.extractors) como fontes de fatos da documentação: na
 * abertura do app e a cada mudança de plugin (ligar, instalar, remover).
 */
export async function refreshPluginExtractors(): Promise<void> {
  try {
    const { registerPluginExtractors } = await import('@vvpost/core/docs/facts/plugin-extractors')
    registerPluginExtractors(await (await getPlugins()).extractors())
  } catch {
    // Sem os extratores dos plugins, valem as fontes embutidas.
  }
}

const refreshing = <T>(p: Promise<T>): Promise<T> => p.finally(() => void refreshPluginExtractors())

export const setPluginEnabled = (id: string, enabled: boolean): Promise<WorkspaceResult<PluginCatalog>> =>
  refreshing(attempt(async () => (await getPlugins()).setEnabled(id, enabled)))

export const pluginSettings = (id: string): Promise<WorkspaceResult<PluginSettingsView>> => attempt(async () => (await getPlugins()).settingsOf(id))

/** Só valores texto, sim/não ou null (tirar) passam do renderer para o núcleo, que confere cada um contra o manifesto. */
export function setPluginSettings(id: string, change: unknown): Promise<WorkspaceResult<PluginSettingsView>> {
  return attempt(async () => {
    if (!change || typeof change !== 'object' || Array.isArray(change)) throw new Error(t('Configuração inválida'))
    const clean: Record<string, string | boolean | null> = {}
    for (const [k, v] of Object.entries(change as Record<string, unknown>)) {
      if (v === null || typeof v === 'string' || typeof v === 'boolean') clean[k] = v
      else throw new Error(t('Configuração inválida'))
    }
    return (await getPlugins()).setSettings(id, clean)
  })
}

export async function pickPluginSettingPath(win: BrowserWindow | null, kind: 'file' | 'folder'): Promise<string | null> {
  const picked = await showOpen(win, { title: t('Escolher para o plugin'), properties: [kind === 'folder' ? 'openDirectory' : 'openFile'] })
  return picked.canceled ? null : (picked.filePaths[0] ?? null)
}

export function previewPluginInstall(win: BrowserWindow | null): Promise<WorkspaceResult<PluginInstallPreview | null>> {
  return attempt(async () => {
    const picked = await showOpen(win, {
      title: t('Instalar plugin de uma pasta'),
      buttonLabel: 'Ver plugin',
      properties: ['openDirectory']
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    return (await getPlugins()).previewInstall(picked.filePaths[0])
  })
}

export function previewPluginArchive(win: BrowserWindow | null): Promise<WorkspaceResult<PluginInstallPreview | null>> {
  return attempt(async () => {
    const picked = await showOpen(win, {
      title: t('Instalar plugin de um arquivo'),
      buttonLabel: 'Ver plugin',
      properties: ['openFile'],
      filters: [{ name: t('Pacote de plugin'), extensions: ['zip', 'tgz', 'gz', 'tar'] }]
    })
    if (picked.canceled || !picked.filePaths[0]) return null
    return (await getPlugins()).previewArchive(picked.filePaths[0])
  })
}

export const previewPluginFromRegistry = (registryUrl: string, pluginId: string, version?: string): Promise<WorkspaceResult<PluginInstallPreview>> =>
  attempt(async () => (await getPlugins()).previewRegistry(registryUrl, pluginId, version))

export const browsePluginRegistries = (): Promise<WorkspaceResult<PluginRegistryListing[]>> => attempt(async () => (await getPlugins()).browseRegistries())

export const browsePluginCatalog = (options: { cached?: boolean } = {}): Promise<WorkspaceResult<PluginCatalogListing[]>> => attempt(async () => (await getPlugins()).browseCatalog(options))

export const pluginCatalogReadme = (sourceUrl: string, pluginId: string, version?: string): Promise<WorkspaceResult<PluginCatalogReadme>> =>
  attempt(async () => (await getPlugins()).catalogReadme(sourceUrl, pluginId, version))

export const previewPluginFromCatalog = (sourceUrl: string, pluginId: string, version: string | undefined, onStep: (step: PluginCatalogStep) => void): Promise<WorkspaceResult<PluginInstallPreview>> =>
  attempt(async () => (await getPlugins()).previewFromCatalog(sourceUrl, pluginId, version, onStep))

export const addPluginSource = (url: string, name?: string): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).addSource(url, name))

export const removePluginSource = (url: string): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).removeSource(url))

export const setPluginSourceEnabled = (url: string, enabled: boolean): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).setSourceEnabled(url, enabled))

export const addPluginRegistry = (url: string): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).addRegistry(url))

export const removePluginRegistry = (url: string): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).removeRegistry(url))

export const trustPluginKey = (publicKey: string, name: string): Promise<WorkspaceResult<PluginCatalog>> =>
  attempt(async () => (await getPlugins()).trustKey(publicKey, name))

export const untrustPluginKey = (publicKey: string): Promise<WorkspaceResult<PluginCatalog>> => attempt(async () => (await getPlugins()).untrustKey(publicKey))

export const installPlugin = (previewId: string, options: { trustKey?: boolean } = {}): Promise<WorkspaceResult<PluginCatalog>> =>
  refreshing(attempt(async () => (await getPlugins()).install(previewId, options)))

/**
 * install_plugins do MCP no app: a prévia da lista, o diálogo do VVPost com cada plugin, a assinatura e a rede que pede,
 * e só com a confirmação da pessoa a instalação (e, com login, o login desta máquina das CLIs de agente dos kits).
 */
async function installPluginListConfirmed(
  specs: string[],
  options: { source?: string; login?: boolean }
): Promise<{ confirmed: boolean; allowedBy?: 'once' | 'conversation' | 'always'; items: import('./plugin-install-list').PluginListItem[]; login?: import('./containers/agents').AgentLoginResult[] }> {
  const list = await import('./plugin-install-list')
  const conversation = (await import('./mcp/conversation')).currentConversation()
  const grants = await agentGrants()
  const manager = await getPlugins()
  const opts = { ...(options.source && { source: options.source }) }
  const items = await list.previewPluginList(manager, specs, opts)
  if (items.some((i) => i.status === 'failed')) return { confirmed: false, items }
  const ready = items.filter((i) => i.status === 'ready')
  let allowedBy: 'once' | 'conversation' | 'always' | undefined
  if (ready.length || options.login) {
    allowedBy = (await grants.allowed(conversation)) ?? undefined
    if (!allowedBy) {
      const lines = ready.map((i) => {
        const s = list.listItemSummary(i)
        const net = Array.isArray(s['network']) ? (s['network'] as string[]).join(', ') : t('sem rede')
        return `• ${i.preview?.plugin?.name ?? i.id} (${i.id}@${i.version ?? '?'}): ${t('assinatura')} ${String(s['signature'])}; ${t('rede')}: ${net}${s['connectorCredentials'] ? `; ${t('recebe as credenciais do conector')}` : ''}`
      })
      // Como no Claude Code: só desta vez, liberar nesta conversa (quando a chamada tem uma) ou sempre; a tela MCP & IA volta a perguntar.
      const choices: ('once' | 'conversation' | 'always' | 'cancel')[] = ['once', ...(conversation ? (['conversation'] as const) : []), 'always', 'cancel']
      const label = { once: ready.length ? t('Instalar só desta vez') : t('Ligar só desta vez'), conversation: t('Liberar nesta conversa'), always: t('Liberar sempre'), cancel: t('Cancelar') }
      const box = {
        type: 'question' as const,
        buttons: choices.map((c) => label[c]),
        defaultId: choices.length - 1,
        cancelId: choices.length - 1,
        title: t('Plugins pedidos pelo agente'),
        message: ready.length ? t('O agente pediu para instalar {n} plugin(s). Instalar?', { n: ready.length }) : t('O agente pediu para o worker usar o login desta máquina das CLIs de agente. Ligar?'),
        detail: `${
          ready.length
            ? `${lines.join('\n')}${options.login ? `\n\n${t('Depois, o worker passa a usar o login desta máquina das CLIs de agente que eles trazem.')}` : ''}\n\n${t('Só confirme se você confia nestes plugins.')}`
            : t('A pasta de login de cada CLI na sua home é montada no worker na próxima subida.')
        }\n\n${t('Liberar vale para os próximos pedidos de instalar plugins do agente (nesta conversa, até fechar o VVPost, ou sempre); a tela MCP & IA volta a perguntar.')}`
      }
      const win = (await import('electron')).BrowserWindow.getFocusedWindow() ?? (await import('electron')).BrowserWindow.getAllWindows()[0]
      const answer = win ? await dialog.showMessageBox(win, box) : await dialog.showMessageBox(box)
      const picked = choices[answer.response] ?? 'cancel'
      if (picked === 'cancel') return { confirmed: false, items }
      await grants.grant(picked, conversation)
      allowedBy = picked
    }
  }
  const done = ready.length ? await refreshing(list.installPluginList(manager, items, opts)) : items
  const base = { confirmed: true, ...(allowedBy && { allowedBy }), items: done }
  if (!options.login || done.some((i) => i.status === 'failed')) return base
  const { agentLogins } = await import('./containers/agents')
  const { setup } = await containerTools()
  const login = await agentLogins({ pages: () => manager.pages(), kitsFor: (id) => manager.kitsFor(id), setup }, { apply: true, only: done.map((i) => i.id) })
  return { ...base, login }
}

let grantsStore: import('./mcp/agent-grants').AgentGrants | null = null
async function agentGrants() {
  grantsStore ??= new (await import('./mcp/agent-grants')).AgentGrants(join(app.getPath('userData'), 'agent-grants.json'))
  return grantsStore
}

/** As liberações do agente na tela MCP & IA: o estado e o "voltar a perguntar" (só a pessoa, pela tela). */
export const getAgentGrants = async (): Promise<{ installPlugins: 'ask' | 'always'; conversations: number }> => (await agentGrants()).state()
export const resetAgentGrants = async (): Promise<{ installPlugins: 'ask' | 'always'; conversations: number }> => {
  const grants = await agentGrants()
  await grants.reset()
  return grants.state()
}

export const removePlugin = (id: string): Promise<WorkspaceResult<PluginCatalog>> => refreshing(attempt(async () => (await getPlugins()).remove(id)))

/** As pastas onde procurar o driver quando o download falha (VVPOST_DRIVERS_DIR e as escolhidas) e a ponte JDBC. */
const places = async () => (await import('./database-call')).driverPlaces(app.getPath('userData'))

type DriverInstalled = { plugin: string; version: string; installed: boolean; from?: string; jdbc?: { jar: string; java: string } }

/**
 * Sem o driver oficial (o download falhou), o banco roda pela ponte JDBC com o .jar do DBeaver ou de
 * uma pasta escolhida: lembra o banco para as próximas consultas. undefined: não há .jar ou Java.
 */
async function useJdbcBridge(engine: string, extraDirs: string[] = []): Promise<DriverInstalled | string> {
  const [{ jdbcFor }, { rememberJdbcEngine }, p] = await Promise.all([import('./database-call'), import('@vvpost/core/database/drivers'), places()])
  const setup = await jdbcFor(engine, { ...p.jdbc, dirs: [...extraDirs, ...p.jdbc.dirs] })
  if (typeof setup === 'string') return setup
  await rememberJdbcEngine(app.getPath('userData'), engine)
  const { JDBC_BRIDGE_ID } = await import('@vvpost/core/database/jdbc')
  return { plugin: JDBC_BRIDGE_ID, version: setup.version, installed: true, from: setup.jar, jdbc: { jar: setup.jar, java: setup.java } }
}

/**
 * Driver oficial de banco sob demanda (o mesmo do `vvpost db`): baixa, confere o SHA-256 e instala; sem
 * rede, procura o pacote nas pastas locais e, sem ele, usa a ponte JDBC com o driver do DBeaver.
 */
export const installDatabaseDriver = (engine: string): Promise<WorkspaceResult<DriverInstalled>> =>
  attempt(async () => {
    const { installDriver, officialDriver } = await import('@vvpost/core/database/drivers')
    const driver = officialDriver(engine)
    if (!driver) throw new Error(t('não há driver oficial para "{engine}"', { engine }))
    try {
      const done = await installDriver(await getPlugins(), driver, { stagingDir: join(app.getPath('temp'), 'vvpost-drivers'), localDirs: (await places()).localDirs })
      return { plugin: driver.plugin, ...done }
    } catch (err) {
      const bridged = await useJdbcBridge(driver.engine)
      if (typeof bridged === 'string') throw new Error(`${(err as Error).message} ${t('Ponte JDBC: {reason}.', { reason: bridged })}`)
      return bridged
    }
  })

/**
 * "Escolher pasta" quando o download do driver falha: a pessoa aponta a pasta com o pacote oficial
 * (conferido pelo SHA-256) ou com o .jar de um driver JDBC (a ponte). A pasta fica lembrada. null: cancelou.
 */
export async function installDatabaseDriverFrom(win: BrowserWindow | null, engine: string): Promise<WorkspaceResult<DriverInstalled | null>> {
  return attempt(async () => {
    const { installDriverFrom, officialDriver, rememberDriverFolder } = await import('@vvpost/core/database/drivers')
    const driver = officialDriver(engine)
    if (!driver) throw new Error(t('não há driver oficial para "{engine}"', { engine }))
    const options: OpenDialogOptions = {
      title: t('Pasta com o driver {plugin}', { plugin: driver.plugin }),
      message: t('Escolha a pasta com {file} (ou o .zip, a pasta {plugin} extraída, ou o .jar do driver JDBC).', { file: driver.file, plugin: driver.plugin }),
      buttonLabel: t('Usar esta pasta'),
      properties: ['openDirectory']
    }
    const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    const path = picked.canceled ? undefined : picked.filePaths[0]
    if (!path) return null
    try {
      const done = await installDriverFrom(await getPlugins(), driver, path, { stagingDir: join(app.getPath('temp'), 'vvpost-drivers') })
      await rememberDriverFolder(app.getPath('userData'), path)
      return { plugin: driver.plugin, ...done }
    } catch (err) {
      const bridged = await useJdbcBridge(driver.engine, [path])
      if (typeof bridged === 'string') throw err
      await rememberDriverFolder(app.getPath('userData'), path)
      return bridged
    }
  })
}

/** O editor de consultas sem o driver oficial: o banco que já usa a ponte JDBC roda por ela. */
async function queryRunner(adapter: string, plugins: PluginManager): Promise<FlowPluginRunner> {
  const runner = await plugins.runner()
  const { officialDriver } = await import('@vvpost/core/database/drivers')
  const driver = officialDriver(adapter)
  if (!driver || typeof runner.find('adapter', adapter) !== 'string') return runner
  const p = await places()
  if (!p.jdbc.preferred?.includes(driver.engine)) return runner
  const [{ jdbcFor }, { withJdbcBridge }] = await Promise.all([import('./database-call'), import('@vvpost/core/database/jdbc')])
  const setup = await jdbcFor(driver.engine, p.jdbc)
  return typeof setup === 'string' ? runner : withJdbcBridge(runner, adapter, driver.engine, setup, p.jdbc.cacheDir)
}

/**
 * Secret Manager Engine, modo Local Mock. Fastify e os emuladores são
 * um chunk carregado só quando o usuário liga o mock na barra de status.
 */
let engine: Promise<RunningEngine> | null = null
let engineState: SecretEngineState = { status: 'off', port: null, environment: null }
/** Modo escolhido no toggle Mock/Proxy, por workspace. Só em memória: o arquivo versionado não muda. */
const engineModeChoice = new Map<string, SecretsEngineMode>()

/** Estado do engine, com o modo que vale ao ligar e se o Cloud Proxy está configurado no workspace. */
export async function getSecretEngineState(): Promise<SecretEngineState> {
  const dir = await currentWorkspaceDir()
  if (!dir) return engineState
  const { readEngineModes } = await import('./secret-engine/modes')
  const modes = await readEngineModes(dir)
  const chosen = engineModeChoice.get(dir)
  const mode = engineState.status === 'running' && engineState.mode ? engineState.mode : (chosen ?? modes.configured)
  return { ...engineState, mode, proxyAvailable: modes.proxy }
}

export async function setSecretEngineMode(mode: unknown): Promise<SecretEngineState> {
  if (mode !== 'localMock' && mode !== 'enterpriseProxy') throw new Error(t('Modo do Secret Engine inválido.'))
  const dir = await currentWorkspaceDir()
  if (!dir) return getSecretEngineState()
  engineModeChoice.set(dir, mode)
  const current = await getSecretEngineState()
  // Ligado em outro modo (ou com erro ao ligar): troca na hora, reiniciando.
  if (engine && engineState.mode !== mode) {
    await setSecretEngine(false)
    await setSecretEngine(true)
  } else if (!engine && current.status === 'error') {
    await setSecretEngine(true)
  }
  return getSecretEngineState()
}

export async function setSecretEngine(enabled: boolean): Promise<SecretEngineState> {
  if (!enabled) {
    const running = engine
    engine = null
    engineState = { status: 'off', port: null, environment: null }
    await running?.then((e) => e.close()).catch(() => undefined)
    if (running) recordActivity({ at: new Date().toISOString(), kind: 'secretEngine', action: 'stop', mode: null })
    return engineState
  }
  if (engine) {
    await engine.catch(() => undefined)
    return engineState
  }
  const dir = await currentWorkspaceDir()
  if (!dir) {
    engineState = { status: 'error', port: null, environment: null, message: t('Abra um workspace no painel Git para ligar o mock.') }
    return engineState
  }
  engineState = { status: 'starting', port: null, environment: null }
  const chosen = engineModeChoice.get(dir)
  const starting = import('./secret-engine/server').then((m) =>
    m.startSecretEngine(dir, { openExternal: (url) => shell.openExternal(url), ...(chosen && { mode: chosen }) })
  )
  engine = starting
  try {
    const running = await starting
    if (engine === starting) engineState = { status: 'running', port: running.port, environment: running.environment, mode: running.mode }
    recordActivity({ at: new Date().toISOString(), kind: 'secretEngine', action: 'start', mode: running.mode })
  } catch (err) {
    if (engine === starting) {
      engine = null
      const e = err as NodeJS.ErrnoException & { port?: number }
      const message = e.code === 'EADDRINUSE' ? t('A porta {x1} já está em uso.', { x1: e.port ?? 4460 }) : e.message
      engineState = { status: 'error', port: null, environment: null, message }
      recordActivity({ at: new Date().toISOString(), kind: 'secretEngine', action: 'startFailed', mode: null })
    }
  }
  return engineState
}

/**
 * Execuções remotas nos Execution Runners: o módulo Enterprise fala com o
 * Control Plane; aqui só se monta o workspace sem segredos e se repassa. Nada carrega
 * antes de o módulo Tests perguntar se há Control Plane.
 */
export async function getRemoteRunTarget(): Promise<RemoteRunTarget | null> {
  try {
    return await (await import('./enterprise/remote-runs')).remoteRunTarget()
  } catch {
    return null
  }
}

const isIdList = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 50 && v.every((x) => typeof x === 'string' && x.length <= 200)

async function remoteSelection(selection: unknown): Promise<{ dir: string; selection: RemoteRunSelection }> {
  const s = selection as Partial<RemoteRunSelection> | null
  if (!s || !isIdList(s.environments) || !isIdList(s.connectors) || !isIdList(s.scenarios) || !isIdList(s.flows)) {
    throw new Error(t('Seleção inválida para a execução remota.'))
  }
  const dir = await currentWorkspaceDir()
  if (!dir) throw new Error(t('Nenhum workspace aberto.'))
  return { dir, selection: { environments: s.environments, connectors: s.connectors, scenarios: s.scenarios, flows: s.flows } }
}

export function previewRemoteRun(selection: unknown): Promise<WorkspaceResult<RemoteRunPreview>> {
  return attempt(async () => {
    const { dir, selection: s } = await remoteSelection(selection)
    return (await import('./enterprise/remote-runs')).previewRemoteRun(dir, s)
  })
}

export function startRemoteRun(selection: unknown): Promise<WorkspaceResult<RemoteRun>> {
  return attempt(async () => {
    const { dir, selection: s } = await remoteSelection(selection)
    return (await import('./enterprise/remote-runs')).startRemoteRun(dir, s)
  })
}

const runId = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v <= 0) throw new Error(t('Execução inválida.'))
  return v
}

/** Execuções remotas já gravadas no histórico nesta sessão (o renderer consulta até o fim e um pouco depois). */
const recordedRemote = new Set<number>()

export function pollRemoteRun(id: unknown, after: unknown): Promise<WorkspaceResult<RemoteRunPoll>> {
  return attempt(async () => {
    const remote = await import('./enterprise/remote-runs')
    const poll = await remote.pollRemoteRun(runId(id), typeof after === 'number' && Number.isSafeInteger(after) && after > 0 ? after : 0)
    if (remote.isFinal(poll.run.status) && !recordedRemote.has(poll.run.id)) {
      recordedRemote.add(poll.run.id)
      void recordRemoteRun(poll)
    }
    return poll
  })
}

/** O fim de uma execução remota vai para o Histórico, marcado como remoto. */
async function recordRemoteRun(poll: RemoteRunPoll): Promise<void> {
  try {
    const [tt, target, ws] = await Promise.all([
      getTraced(),
      getRemoteRunTarget(),
      loadCatalog().catch(() => null)
    ])
    const names = new Map([...(ws?.connectors.values() ?? [])].map((c) => [c.id, c.name]))
    const reports = (poll.report?.scenarios ?? []).filter((r) => r && Array.isArray(r.results))
    const run = (await getRecord()).remoteRun(poll.run, target?.source ?? poll.run.project, reports, names)
    await saveRun(run, tt.sanitizer)
  } catch (err) {
    console.error('Falha ao gravar a execução remota no histórico:', err)
  }
}

export function cancelRemoteRun(id: unknown): Promise<WorkspaceResult<RemoteRun>> {
  return attempt(async () => (await import('./enterprise/remote-runs')).cancelRemoteRun(runId(id)))
}

/**
 * Servidor MCP ligado pela barra de status: HTTP/SSE em loopback na
 * porta 4470 ($VVPOST_MCP_PORT), servindo o workspace aberto. É o mesmo chunk do
 * `mcp.js` de linha de comando, carregado só quando o usuário liga.
 */
let mcp: Promise<RunningAppMcp> | null = null
let mcpState: McpServerState = { status: 'off', url: null, workspace: null, token: false }

/** Última chamada vinda de um vvpost-mcp por stdio (cobre um servidor de versão sem o arquivo de presença). */
let lastStdioCall = 0
const STDIO_RECENT_MS = 2 * 60_000

/**
 * O servidor do app e, à parte, quantos vvpost-mcp o cliente de IA iniciou por stdio neste workspace:
 * o agente pode estar usando o MCP com o servidor do app desligado.
 */
export async function getMcpServerState(): Promise<McpServerState> {
  const relay = relayInstance?.active() ? { relay: true } : {}
  const root = await currentRootDir()
  if (!root) return { ...mcpState, ...relay }
  const { countPresence } = await import('./mcp/activity')
  const external = Math.max(countPresence(root), Date.now() - lastStdioCall < STDIO_RECENT_MS ? 1 : 0)
  return external ? { ...mcpState, external, ...relay } : { ...mcpState, ...relay }
}

/** O índice da busca do workspace aberto, montado em segundo plano (src/main/search/warm.ts). */
export async function getSearchIndexState(): Promise<SearchIndexState> {
  const { searchIndexState } = await import('./search/warm')
  return searchIndexState(await currentWorkspaceDir())
}

export async function rebuildSearchIndex(): Promise<SearchIndexState> {
  const { rebuildSearchIndex } = await import('./search/warm')
  return rebuildSearchIndex(await currentWorkspaceDir())
}

/**
 * As configurações do app que o agente muda por app_settings (a central opera o VVPost por você): o mesmo caminho da
 * tela. O cliente HTTP (proxy com senha, TLS) e as credenciais ficam de fora, só com a pessoa.
 */
/** A memória de gestão da central do workspace aberto (central/memory.ts, C8), a mesma que o chat da central lê. */
async function centralMemory(): Promise<import('./central/memory').CentralMemory | null> {
  const ws = mcpState.workspace
  return ws ? (await import('./central/memory')).centralMemoryFor(join(app.getPath('userData'), 'central'), ws) : null
}

function agentSettings(): import('./mcp/settings-tool').McpAppSettings {
  const onOff = (v: unknown) => {
    const on = typeof v === 'object' && v ? (v as { enabled?: unknown }).enabled : v
    if (typeof on !== 'boolean') throw new Error(t('Use true ou false.'))
    return on
  }
  return {
    list: async () => [
      { key: 'history', description: t('Histórico de execuções: nível por origem (off, metadata, headers, full), quantas guardar, idade, corpo e tamanho máximos.'), value: await getHistorySettings() },
      { key: 'mock_server', description: t('Servidor de mock com os exemplos de resposta (true liga, false desliga).'), value: getMockServerState() },
      { key: 'webhook_server', description: t('Servidor que recebe webhooks (true liga, false desliga).'), value: getWebhookServerState() },
      ...(await centralMemory().then((m) =>
        m
          ? [
              {
                key: 'central_memory',
                description: t('Memória de gestão da central neste workspace: uma linha por preferência da pessoa (até 200). value: { add }, { remove: linha ou número } ou a lista inteira. Nunca estado de frente nem aprovação.'),
                value: m.lines()
              }
            ]
          : []
      ))
    ],
    set: async (key, value) => {
      if (key === 'central_memory') {
        const m = await centralMemory()
        if (!m) throw new Error(t('Abra um workspace para usar a central.'))
        return m.edit(value)
      }
      if (key === 'history') return setHistorySettings(value)
      if (key === 'mock_server') return setMockServer(onOff(value))
      if (key === 'webhook_server') return setWebhookServer(onOff(value))
      throw new Error(t('Configuração desconhecida: {key}', { key }))
    }
  }
}

export async function setMcpServer(enabled: boolean): Promise<McpServerState> {
  await switchMcpServer(enabled)
  return getMcpServerState()
}

/**
 * As opções do servidor MCP do app (src/main/mcp/app.ts), as mesmas para o da barra de status e para o do modo relay:
 * a política do agente, o histórico, os plugins, os bancos e as configurações da janela.
 */
async function appMcpOptions(): Promise<import('./mcp/app').AppMcpOptions> {
  const [central, centralGuards, delegation, chat] = await Promise.all([
    appAgentPolicy(), import('./central/guard'), import('./central/delegation'), import('./central/chat')
  ])
  return {
    ...(central && { central }),
    webhooks: () => (runningWebhooks ? { url: runningWebhooks.server.url, inbox: runningWebhooks.server.inbox } : null),
    piiPolicy: () => enterprisePolicy()?.agentPiiDetection === true,
    // O banco que o app já tem aberto: a execução do agente aparece no Histórico como as do app.
    history: {
      save: async (run, opts) => (await getHistory()).addRun(run, opts),
      baseline: async (selection) => (await import('./history/baseline')).historyBaseline(await getHistory(), selection)
    },
    // Os drivers de banco do app: o agente consulta pelo mesmo gerenciador de plugins da janela.
    plugins: {
      browse: async () => (await getPlugins()).browseCatalog(),
      designSources: designSourcesFor,
      previewList: async (specs, source) => (await import('./plugin-install-list')).previewPluginList(await getPlugins(), specs, { ...(source && { source }) }),
      installList: (specs, options) => installPluginListConfirmed(specs, options)
    },
    pluginCommands: {
      list: async () => (await getPlugins()).commands(),
      invoker: { invokeCommand: async (...args) => (await getPlugins()).invokeCommand(...args) },
      pages: async () => (await getPlugins()).pages(),
      repoPump: pluginRepoPump,
      // O mesmo setup da aba Instalação: o agente vê o que a pessoa vê, sem subir nem parar nada.
      containerStatus: async (page) => {
        const { detect, setup } = await containerTools()
        const runtime = await detect()
        return { runtime, status: await setup.status(page.containers!, runtime) }
      }
    },
    databases: { runner: async (adapter, signal) => (await import('./database-call')).agentDatabases(getPlugins, join(app.getPath('temp'), 'vvpost-drivers'), undefined, places).runner(adapter, signal) },
    settings: agentSettings(),
    // Os arquivos que o chat manda em partes (upload_file) ficam numa pasta de trabalho do app, fora do workspace.
    uploadsDir: join(app.getPath('userData'), 'mcp-uploads'),
    // O resultado do VVBuilder (ver, juntar, trazer arquivos), pelo mesmo caminho do "Trazer para o projeto".
    resultados: vvbuilderResultados(),
    editorTools: identity => editorHub.tools(identity),
    centralTools: identity => delegation.delegationTools({
      current: chat.activeCentralWorkspace, workspace: currentWorkspaceDir, queue: relayPedidos,
      paired: async () => relayInstance?.ready() ? relayAgentes() : null
    }, identity),
    centralGuard: () => {
      const ws = mcpState.workspace
      return ws ? centralGuards.centralGuardFor(join(app.getPath('userData'), 'central'), ws) : null
    },
    log: (line) => console.error(`[vvpost-mcp] ${line}`)
  }
}

async function switchMcpServer(enabled: boolean): Promise<McpServerState> {
  const token = process.env['VVPOST_MCP_TOKEN'] || undefined
  if (!enabled) {
    const running = mcp
    mcp = null
    mcpState = { status: 'off', url: null, workspace: null, token: false }
    await running?.then((m) => m.close()).catch(() => undefined)
    if (running) recordActivity({ at: new Date().toISOString(), kind: 'mcpServer', action: 'stop' })
    return mcpState
  }
  if (mcp) {
    await mcp.catch(() => undefined)
    return mcpState
  }
  const dir = await currentWorkspaceDir()
  if (!dir) {
    mcpState = { status: 'error', url: null, workspace: null, token: false, message: t('Abra um workspace no painel Git para ligar o servidor MCP.') }
    return mcpState
  }
  const off = featureDenial('mcp')
  if (off) {
    mcpState = { status: 'error', url: null, workspace: dir, token: false, message: off }
    return mcpState
  }
  if (mcp) return mcpState
  const envPort = process.env['VVPOST_MCP_PORT']
  const port = envPort ? Number(envPort) : undefined
  mcpState = { status: 'starting', url: null, workspace: dir, token: !!token }
  const starting = Promise.all([import('./mcp/app'), appMcpOptions()]).then(([m, options]) =>
    m.startAppMcp(dir, {
      ...options,
      ...(port !== undefined && Number.isInteger(port) && { port }),
      ...(token && { token })
    })
  )
  mcp = starting
  try {
    const running = await starting
    if (mcp === starting) mcpState = { status: 'running', url: running.url, workspace: dir, token: !!token }
    recordActivity({ at: new Date().toISOString(), kind: 'mcpServer', action: 'start' })
  } catch (err) {
    if (mcp === starting) {
      mcp = null
      const e = err as NodeJS.ErrnoException & { port?: number }
      const message = e.code === 'EADDRINUSE' ? t('A porta {x1} já está em uso.', { x1: e.port ?? port ?? 4470 }) : e.message
      mcpState = { status: 'error', url: null, workspace: dir, token: !!token, message }
    }
  }
  return mcpState
}

/**
 * Liga um repositório de código ao VVPost pelo app (o vvpost connect com o servidor HTTP do app):
 * a pessoa escolhe a pasta, e os clientes recebem o servidor e o repositório, a regra do VVPost.
 */
export async function connectCodeRepo(win: BrowserWindow | null, clients: unknown): Promise<ConnectRepoResult | null> {
  const dir = await currentWorkspaceDir()
  if (!dir) return { ok: false, message: t('Abra um workspace antes de ligar um repositório de código.') }
  const [{ AGENT_CLIENTS, connectRepo }, { codeRepoRoot }, { projectLayout }, { DEFAULT_MCP_PORT }] = await Promise.all([
    import('./mcp/connect'),
    import('@vvpost/core/docs'),
    import('@vvpost/core/projects'),
    import('./mcp/transports')
  ])
  const wanted = (Array.isArray(clients) ? clients : []).filter((c): c is (typeof AGENT_CLIENTS)[number]['id'] => AGENT_CLIENTS.some((x) => x.id === c))
  if (!wanted.length) return { ok: false, message: t('Escolha ao menos um cliente de IA.') }
  const options: OpenDialogOptions = { title: t('Escolher o repositório de código'), properties: ['openDirectory'] }
  const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  const folder = picked.canceled ? null : picked.filePaths[0]
  if (!folder) return null
  const repo = await codeRepoRoot(folder)
  const layout = projectLayout(dir)
  if (repo === layout.root) return { ok: false, message: t('Essa pasta é o próprio workspace; escolha o repositório do código que ele documenta.') }
  const envPort = Number(process.env['VVPOST_MCP_PORT'])
  const url = mcpState.url ?? `http://127.0.0.1:${Number.isInteger(envPort) && envPort > 0 ? envPort : DEFAULT_MCP_PORT}`
  try {
    const steps = await connectRepo({
      repo,
      workspace: layout.root,
      ...(layout.current && { project: layout.current.id }),
      clients: wanted,
      endpoint: { transport: 'http', url, ...(process.env['VVPOST_MCP_TOKEN'] && { token: true }) }
    })
    return { ok: true, repo, steps }
  } catch (err) {
    return { ok: false, message: (err as Error).message }
  }
}

/**
 * Servidor local de webhooks: Fastify em 127.0.0.1:4480, outro chunk carregado só
 * quando o usuário liga (barra de status, módulo Webhooks) ou um fluxo com nó webhook roda.
 * Os eventos ficam só em memória; os disparos dos hooks passam pelo dispatcher do app, com os
 * limites de quem dispara sem humano, e entram no histórico.
 */
let webhooks: Promise<{ server: RunningWebhookServer; close: () => Promise<void> }> | null = null
let runningWebhooks: { server: RunningWebhookServer } | null = null
let webhookState: WebhookServerState = { status: 'off', url: null, environment: null, configured: false, hooks: [], events: 0 }
const webhookListeners = new Set<(change: WebhookChangeEvent) => void>()

export function onWebhookChange(listener: (change: WebhookChangeEvent) => void): () => void {
  webhookListeners.add(listener)
  return () => void webhookListeners.delete(listener)
}

const webhookSummary = ({ headers, body: _, bodyBase64: __, ...rest }: WebhookEvent): WebhookEventSummary => {
  const contentType = headers.find((h) => h.name.toLowerCase() === 'content-type')?.value
  return { ...rest, ...(contentType && { contentType }) }
}

// --- Mock server (fase 15): os exemplos de resposta dos endpoints em 127.0.0.1:4490 ---

let mock: Promise<import('@vvpost/core/mock').MockServer> | null = null
let mockState: MockServerState = { status: 'off', url: null, endpoints: 0, withExamples: 0, hits: 0 }

export function getMockServerState(): MockServerState {
  return { ...mockState }
}

export async function setMockServer(enabled: boolean): Promise<MockServerState> {
  if (!enabled) {
    const running = mock
    mock = null
    mockState = { status: 'off', url: null, endpoints: 0, withExamples: 0, hits: 0 }
    await running?.then((m) => m.close()).catch(() => undefined)
    return getMockServerState()
  }
  if (mock) {
    await mock.catch(() => undefined)
    return getMockServerState()
  }
  if (!(await currentWorkspaceDir())) {
    mockState = { ...mockState, status: 'error', message: t('Abra um workspace para ligar o mock server.') }
    return getMockServerState()
  }
  mockState = { ...mockState, status: 'starting', message: undefined }
  const envPort = Number(process.env['VVPOST_MOCK_PORT'])
  const starting = (async () => {
    const m = await import('@vvpost/core/mock')
    const { routes } = m.mockRoutes(await loadCatalog({ fresh: true }))
    const server = await m.startMockServer({
      ...(Number.isInteger(envPort) && envPort > 0 && { port: envPort }),
      // Relido a cada requisição: um exemplo salvo agora já responde.
      routes: async () => m.mockRoutes(await loadCatalog({ fresh: true })).routes,
      onHit: () => {
        if (mockState.status === 'running') mockState = { ...mockState, hits: mockState.hits + 1 }
      }
    })
    mockState = { status: 'running', url: server.url, endpoints: routes.length, withExamples: routes.filter((r) => r.examples.length).length, hits: 0 }
    return server
  })()
  mock = starting
  try {
    await starting
  } catch (err) {
    if (mock === starting) mock = null
    const code = (err as NodeJS.ErrnoException).code
    mockState = {
      status: 'error',
      url: null,
      endpoints: 0,
      withExamples: 0,
      hits: 0,
      message: code === 'EADDRINUSE' ? t('A porta 4490 já está em uso (troque com VVPOST_MOCK_PORT).') : (err as Error).message
    }
  }
  return getMockServerState()
}

export function getWebhookServerState(): WebhookServerState {
  return { ...webhookState, events: runningWebhooks?.server.inbox.size ?? 0 }
}

export async function setWebhookServer(enabled: boolean): Promise<WebhookServerState> {
  if (!enabled) {
    // O túnel repassa para o servidor: sem ele, fecha junto.
    await appTunnel?.close()
    const running = webhooks
    webhooks = null
    runningWebhooks = null
    webhookState = { status: 'off', url: null, environment: null, configured: false, hooks: [], events: 0 }
    await running?.then((w) => w.close()).catch(() => undefined)
    for (const listener of webhookListeners) listener({ change: 'cleared' })
    return getWebhookServerState()
  }
  if (webhooks) {
    await webhooks.catch(() => undefined)
    return getWebhookServerState()
  }
  const dir = await currentWorkspaceDir()
  if (!dir) {
    webhookState = { ...webhookState, status: 'error', message: t('Abra um workspace no painel Git para ligar o servidor de webhooks.') }
    return getWebhookServerState()
  }
  webhookState = { ...webhookState, status: 'starting', message: undefined }
  const envPort = Number(process.env['VVPOST_WEBHOOK_PORT'])
  const starting = startAppWebhooks(dir, Number.isInteger(envPort) && envPort > 0 ? envPort : undefined)
  webhooks = starting
  try {
    const { server } = await starting
    if (webhooks === starting) {
      runningWebhooks = { server }
      const { hookInfo } = await import('./webhooks/config')
      webhookState = {
        status: 'running',
        url: server.url,
        environment: server.environment,
        configured: server.config.file,
        hooks: server.config.hooks.map(hookInfo),
        events: 0
      }
    }
  } catch (err) {
    if (webhooks === starting) {
      webhooks = null
      const e = err as NodeJS.ErrnoException & { port?: number }
      const message = e.code === 'EADDRINUSE' ? t('A porta {x1} já está em uso.', { x1: e.port ?? 4480 }) : e.message
      webhookState = { ...webhookState, status: 'error', url: null, message }
    }
  }
  return getWebhookServerState()
}

// --- Dev Tunnel do servidor de webhooks (CLI devtunnel da Microsoft), carregado só quando pedido ---

let appTunnel: import('./webhooks/app-tunnel').AppTunnel | null = null
let appTunnelLoading: Promise<import('./webhooks/app-tunnel').AppTunnel> | null = null
const tunnelListeners = new Set<(state: WebhookTunnelState) => void>()
const TUNNEL_OFF: WebhookTunnelState = { status: 'off', url: null, inspectUrl: null, persistent: false, tunnelId: null, account: null, canInstall: false }

export function onWebhookTunnelChange(listener: (state: WebhookTunnelState) => void): () => void {
  tunnelListeners.add(listener)
  return () => void tunnelListeners.delete(listener)
}

function loadAppTunnel() {
  return (appTunnelLoading ??= import('./webhooks/app-tunnel').then((m) => {
    appTunnel = m.createAppTunnel({
      userDataDir: () => app.getPath('userData'),
      workspaceDir: currentWorkspaceDir,
      server: async () => {
        const featureOff = featureDenial('webhooks')
        if (featureOff) throw new Error(featureOff)
        const state = await setWebhookServer(true)
        if (!runningWebhooks) throw new Error(state.message ?? t('o servidor de webhooks não ligou'))
        return runningWebhooks.server
      },
      // net.fetch usa o proxy do sistema, como o navegador da máquina.
      fetch: (input, init) => net.fetch(input as string, init),
      onChange: (state) => {
        for (const listener of tunnelListeners) listener(state)
      }
    })
    return appTunnel
  }))
}

export function getWebhookTunnelState(): WebhookTunnelState {
  return appTunnel?.get() ?? { ...TUNNEL_OFF }
}

export async function setWebhookTunnel(input: unknown): Promise<WebhookTunnelState> {
  const i = (input ?? {}) as { enabled?: unknown; persistent?: unknown }
  const tunnel = await loadAppTunnel()
  return tunnel.setEnabled({ enabled: i.enabled === true, ...(typeof i.persistent === 'boolean' && { persistent: i.persistent }) })
}

export async function loginWebhookTunnel(provider: unknown): Promise<WebhookTunnelState> {
  return (await loadAppTunnel()).login(provider === 'github' ? 'github' : 'microsoft')
}

export async function installDevtunnel(): Promise<WebhookTunnelState> {
  return (await loadAppTunnel()).install()
}

/** Liga o servidor se preciso (fluxo com nó webhook) e devolve a caixa de entrada. */
async function ensureWebhookServer() {
  const state = await setWebhookServer(true)
  if (!runningWebhooks) throw new Error(state.message ?? t('o servidor de webhooks não ligou'))
  return runningWebhooks.server.inbox
}

async function startAppWebhooks(dir: string, port?: number) {
  const [{ startWebhookServer }, { createTriggerQueue, runTrigger }, { createWebhookInbox }, { loadWebhooksConfig }, policy] = await Promise.all([
    import('./webhooks/server'),
    import('./webhooks/triggers'),
    import('./webhooks/inbox'),
    import('./webhooks/config'),
    import('@vvpost/core/policy/request-policy')
  ])
  const inbox = createWebhookInbox({ maxEvents: (await loadWebhooksConfig(dir)).maxEvents })
  const unsubscribe = inbox.subscribe((change, event) => {
    const payload: WebhookChangeEvent = change === 'cleared' ? { change } : { change, event: webhookSummary(event!) }
    for (const listener of webhookListeners) listener(payload)
  })
  // Um guard para o servidor: o limite de taxa vale entre eventos, não por disparo.
  const guard = policy.createRequestGuard({ actor: t('um webhook'), ...policy.WEBHOOK_POLICY_DEFAULTS })
  let triggers: ReturnType<typeof createTriggerQueue> | null = null
  const server = await startWebhookServer(dir, {
    ...(port !== undefined && { port }),
    inbox,
    workspace: () => loadCatalog({ fresh: true }),
    onTrigger: (event, hook) => triggers?.enqueue(event, hook)
  })
  triggers = createTriggerQueue({
    inbox,
    environment: server.environment,
    run: async (job, signal) => {
      const [tt, mod, core, flows] = await Promise.all([getTraced(), getConnectors(), getCore(), getFlows()])
      const ctx = { auth: (auth ??= mod.createAuthEngine(Date.now, AUTH_HOOKS)), http: tt.http, guard }
      const run = await runTrigger(
        job,
        {
          workspaceDir: dir,
          loadWorkspace: () => loadCatalog({ fresh: true }),
          loadFlows: () => flows.loadFlows(dir),
          runFlow: (input, ws, opts) =>
            core.runFlowWith(input, ws, {
              ...ctx,
              signal: opts.signal,
              webhookSince: opts.webhookSince,
              webhooks: async () => inbox,
              plugins: async () => (await getPlugins()).runner()
            }),
          runScenarios: (input, ws, s) => core.runScenarioBatch(input, ws, { ...ctx, signal: s, plugins: async () => (await getPlugins()).runner() })
        },
        signal
      )
      if (!run.report) return run
      const runId = run.report.report.runId
      const recorded = tt.recorder.take(runId)
      const record = await getRecord()
      const label = `(webhook #${job.event.id})`
      const historyRunId =
        run.report.kind === 'flow'
          ? await saveRun(record.flowRun(run.report.report, recorded, job.environmentId, t('Fluxo {name} {label}', { name: run.report.name, label })), tt.sanitizer)
          : await saveRun(record.scenarioRun(run.report.report, recorded, t('Cenários de {name} {label}', { name: run.report.name, label })), tt.sanitizer)
      if (run.report.kind === 'flow') {
        const r = run.report.report
        recordActivity({ at: new Date().toISOString(), kind: 'flowRun', flowId: r.flowId, outcome: r.outcome, durationMs: r.durationMs })
      } else {
        const r = run.report.report
        recordActivity({ at: new Date().toISOString(), kind: 'scenarioRun', connectorId: r.connectorId, environments: [job.environmentId], ...r.totals, canceled: r.canceled })
      }
      const { report: _, ...outcome } = run
      return { ...outcome, ...(historyRunId !== null && { historyRunId }) }
    }
  })
  return {
    server,
    close: async () => {
      triggers?.close()
      unsubscribe()
      await server.close()
    }
  }
}

export function listWebhookEvents(): WebhookEventSummary[] {
  return runningWebhooks?.server.inbox.list().map(webhookSummary) ?? []
}

export function getWebhookEvent(id: unknown): WebhookEvent | null {
  return typeof id === 'number' ? (runningWebhooks?.server.inbox.get(id) ?? null) : null
}

export function clearWebhookEvents(): void {
  runningWebhooks?.server.inbox.clear()
}

export function replayWebhookEvent(id: unknown): Promise<WorkspaceResult<{ id: number | null; status: number }>> {
  return attempt(async () => {
    const running = runningWebhooks?.server
    if (!running) throw new Error(t('O servidor de webhooks está desligado.'))
    const event = typeof id === 'number' ? running.inbox.get(id) : undefined
    if (!event) throw new Error(t('Este evento não está mais na memória do servidor.'))
    return (await import('./webhooks/replay')).replayEvent(running.url, event)
  })
}

export function hasOpenResources(): boolean {
  return !!(http || history || engine || mcp || pluginManager || webhooks || mock || realtime.size || demoApi)
}

/** Fecha o pool de sockets, o banco (checkpoint do WAL), o Secret Engine e o servidor MCP. */
/** Fecha as CLIs da central: um processo filho não pode sobreviver ao app. */
export function closeCentral(): void {
  void import('./central/chat').then((c) => c.disposeCentral())
}

export async function shutdown(): Promise<void> {
  // Encerra os scripts Python em andamento: um subprocesso não pode sobreviver ao app.
  for (const run of flowRuns.values()) run.abort()
  closeAllRealtime()
  await Promise.allSettled([
    http?.then((d) => d.close()),
    history?.then((s) => s.close()),
    engine?.then((e) => e.close()),
    pluginManager?.then((p) => p.shutdown()),
    mcp?.then((m) => m.close()),
    // O devtunnel é um processo filho: não pode sobreviver ao app.
    appTunnel?.close(),
    (clearInterval(relayWatch), relayInstance?.close()),
    webhooks?.then((w) => w.close()),
    mock?.then((m) => m.close()),
    demoApi?.then((m) => m.stopDemoApi())
  ])
}

/** "Converter para fluxos" (vvpost migrate): com dryRun, só a prévia; sem, grava tudo ou nada. */
export function migrateProject(dryRun: boolean): Promise<WorkspaceResult<ProjectMigration | null>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const { migrateWorkspace } = await import('./project/migrate')
    const { plan, result } = await migrateWorkspace(dir, { dryRun, actor: 'app' })
    if (!dryRun && result?.ok) {
      invalidateCatalog()
      auth?.clear()
    }
    return {
      converted: plan.converted,
      schemas: plan.schemas,
      skipped: plan.skipped.map(({ id, reason }) => ({ id, reason })),
      changes: (result?.changes ?? []).map(({ path, action }) => ({ path, action })),
      errors: (result?.errors ?? []).map((e) => e.message)
    }
  })
}

/** "Converter para .obk" (vvpost migrate --obk): com dryRun, só a prévia; sem, troca cada JSON conferido. */
export function migrateProjectObk(dryRun: boolean): Promise<WorkspaceResult<ObkMigrationResult>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    const { migrateToObk } = await import('./project/migrate-obk')
    const out = await migrateToObk(dir, { dryRun })
    if (!dryRun && out.converted.length) invalidateCatalog()
    return out
  })
}

/**
 * Edição do projeto pelos menus de contexto (duplicar, renomear, excluir): só as
 * operações de PROJECT_EDIT_OPS, pela mesma camada em lote do importador e do MCP.
 */
export function editProject(ops: unknown): Promise<WorkspaceResult<{ changed: string[] }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    if (!Array.isArray(ops) || ops.length === 0) throw new Error(t('Nada para alterar.'))
    const allowed = new Set<string>(PROJECT_EDIT_OPS)
    for (const op of ops) {
      if (!op || typeof op !== 'object' || !allowed.has(String((op as { op?: unknown }).op))) {
        throw new Error(t('Operação não permitida pela interface.'))
      }
    }
    // O index de ./project reexporta módulos que o Rolldown não divide bem num import dinâmico.
    const { applyProjectOps } = await import('./project/apply')
    const result = await reportNewProblems(dir, () => applyProjectOps(dir, ops as ProjectOp[], { actor: 'app' }))
    if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('\n') || t('O projeto não foi alterado.'))
    invalidateCatalog()
    for (const op of ops as ProjectEdit[]) {
      if ('connectorId' in op) auth?.clear(op.connectorId)
      else if (op.op === 'moveConnector' || op.op === 'deleteConnector') auth?.clear(op.id)
      // Uma variável mudada pode ser credencial de qualquer conector: os tokens em cache saem.
      else if (op.op === 'setVariable' || op.op === 'deleteVariable' || op.op === 'deleteEnvironment') auth?.clear()
    }
    return { changed: result.changes.map((c) => c.path) }
  })
}

/** Caminho dentro de `root`, ou null se `rel` sair dele. */
function inside(root: string, rel: string): string | null {
  const full = resolve(root, rel)
  const base = resolve(root)
  return full === base || full.startsWith(base + sep) ? full : null
}

export function revealInFolder(target: unknown): Promise<WorkspaceResult<null>> {
  return attempt(async () => {
    const tt = (target && typeof target === 'object' ? target : {}) as Record<string, unknown>
    let path: string | null = null
    if (typeof tt['workspacePath'] === 'string' || typeof tt['repoPath'] === 'string') {
      // Os caminhos do Git são da pasta do repositório; os outros, da pasta do conteúdo (o projeto).
      const repo = typeof tt['repoPath'] === 'string'
      const dir = repo ? await currentRootDir() : await currentWorkspaceDir()
      if (!dir) throw new Error(t('Nenhum workspace aberto.'))
      path = inside(dir, String(repo ? tt['repoPath'] : tt['workspacePath']))
    } else if (typeof tt['pluginId'] === 'string') {
      path = (await (await getPlugins()).catalog()).plugins.find((p) => p.id === tt['pluginId'])?.dir ?? null
    }
    if (!path) throw new Error(t('Caminho fora do workspace.'))
    // Uma pasta abre o explorador nela; um arquivo abre a pasta com ele selecionado.
    if ((await stat(path)).isDirectory()) {
      const error = await shell.openPath(path)
      if (error) throw new Error(error)
    } else shell.showItemInFolder(path)
    return null
  })
}

export function discardChanges(paths: unknown): Promise<WorkspaceResult<WorkspaceState>> {
  const list = Array.isArray(paths) ? paths.map(String) : []
  return inGitPanel((ws, dir) => ws.discardPaths(dir, list))
}

/** Limpa a área de transferência se ela ainda tiver o segredo copiado. */
let clipboardTimer: NodeJS.Timeout | null = null

export function revealSecret(environmentId: unknown, variable: unknown, copy: boolean): Promise<WorkspaceResult<{ value?: string }>> {
  return attempt(async () => {
    const dir = await currentWorkspaceDir()
    if (!dir) throw new Error(t('Nenhum workspace aberto.'))
    // Num projeto, o segredo herdado do Compartilhado tem o valor no cofre da raiz.
    const { readSecretValue } = await import('./workspace/vault')
    const value = await readSecretValue(dir, String(environmentId), String(variable))
    if (value === undefined) throw new Error(t('Este segredo não tem valor no vault local.'))
    if (!copy) return { value }
    await clipboard.writeText(value)
    if (clipboardTimer) clearTimeout(clipboardTimer)
    clipboardTimer = setTimeout(() => {
      void Promise.resolve(clipboard.readText()).then((current) => current === value && clipboard.clear())
    }, 30_000)
    return {}
  })
}

/**
 * Exportar relatório (tela de Testes e Histórico): o mesmo relatório do vvpost run, em HTML,
 * Markdown, JUnit, JSON ou PDF. O que vem do renderer é conferido aqui e passa pelo Secret
 * Sanitizer (os segredos do workspace e os tokens vistos nesta sessão) e pela máscara de PII.
 */
export async function exportRunReport(win: BrowserWindow | null, source: unknown, format: unknown): Promise<DocsSaveResult> {
  try {
    const rr = await import('./run-report')
    if (typeof format !== 'string' || !(rr.RUN_REPORT_FORMATS as readonly string[]).includes(format)) throw new Error(t('formato de relatório inválido'))
    const fmt = format as RunReportExportFormat
    const src = (source ?? {}) as Partial<{ run: Extract<RunReportSource, { run: unknown }>['run']; historyId: unknown }>
    let input: import('@vvpost/core/report').RunReportInput
    let meta: import('@vvpost/core/report').RunReportMeta
    if (typeof src.historyId === 'number') {
      const detail = await (await getHistory()).get(src.historyId)
      if (!detail) throw new Error(t('execução não encontrada no histórico'))
      ;({ input, meta } = rr.historyRunReport(detail))
      // A execução do Histórico sai comparada com a referência (a anterior do mesmo perfil), quando há.
      const compared = await (await getHistory()).compare(detail.id, undefined, await compareOptions(detail.profileId)).catch(() => null)
      meta = { ...meta, ...(detail.profileId && { profile: { id: detail.profileId } }), ...(compared && { comparison: compared.comparison }) }
    } else if (src.run && Array.isArray(src.run.scenarios) && Array.isArray(src.run.flows) && Array.isArray(src.run.environments)) {
      const r = src.run
      input = { startedAt: Number(r.startedAt) || Date.now(), durationMs: Number(r.durationMs) || 0, environments: r.environments.map(String), scenarios: r.scenarios, flows: r.flows, canceled: r.canceled === true }
      meta = {
        ...(typeof r.title === 'string' && { title: r.title.slice(0, 200) }),
        ...(r.profile && typeof r.profile.id === 'string' && { profile: { id: r.profile.id, ...(typeof r.profile.name === 'string' && { name: r.profile.name }) } })
      }
    } else throw new Error(t('relatório inválido'))
    const dir = await currentWorkspaceDir()
    const [{ createSecretSanitizer }, ws, tt, pii, view] = await Promise.all([
      import('@vvpost/core/sanitizer'),
      loadCatalog({ fresh: true }),
      getTraced(),
      peopleView(),
      import('@vvpost/core/pii-people')
    ])
    const sanitizer = createSecretSanitizer()
    sanitizer.addWorkspace(ws)
    let safe = sanitizer.sanitize(tt.sanitizer.sanitize(input))
    if (pii) safe = { ...safe, scenarios: safe.scenarios.map((x) => view.peopleScenarioReport(x, pii)), flows: safe.flows.map((f) => ({ ...f, report: view.peopleFlowReport(f.report, pii) })) }
    meta = { ...meta, version: app.getVersion(), ...(dir && { title: meta.title ?? basename(dir) }) }
    const clean = (text: string) => sanitizer.text(tt.sanitizer.text(text))
    const options: SaveDialogOptions = {
      title: t('Exportar relatório'),
      buttonLabel: t('Exportar'),
      defaultPath: join(app.getPath('documents'), rr.runReportFileName(meta.title ?? t('Relatório de execução'), input.startedAt, fmt)),
      filters: [{ name: { html: 'HTML', markdown: 'Markdown', junit: 'JUnit XML', json: 'JSON', pdf: 'PDF' }[fmt], extensions: [rr.RUN_REPORT_EXTENSION[fmt]] }]
    }
    if (fmt === 'pdf') {
      const html = clean(await rr.renderRunReport(safe, meta, 'pdf'))
      const pdf = await import('./docs/pdf')
      const path = await askPath(options)
      if (!path) return { ok: false, reason: 'canceled' }
      const margins = { top: 0.4, bottom: 0.5, left: 0.4, right: 0.4 }
      const footer = '<div style="font-size:8px;width:100%;text-align:center;color:#888"><span class="pageNumber"></span>/<span class="totalPages"></span></div>'
      await writeFile(path, await pdf.htmlToPdf(html, { css: '', cover: '', mermaidInit: '', headerTemplate: '<span></span>', footerTemplate: footer, pdf: { pageSize: 'A4', landscape: false, margins } }))
      return { ok: true, path }
    }
    const text = clean(await rr.renderRunReport(safe, meta, fmt))
    const path = await askPath(options)
    if (!path) return { ok: false, reason: 'canceled' }
    await writeFile(path, text)
    return { ok: true, path }
  } catch (err) {
    return { ok: false, reason: 'error', message: (err as Error).message }
  }

  async function askPath(options: SaveDialogOptions): Promise<string | null> {
    const picked = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
    return picked.canceled || !picked.filePath ? null : picked.filePath
  }
}
