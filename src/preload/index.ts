import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { LOCALE_ARG } from '@shared/locale'
import { IpcChannel, type ExternalEditNotice, type FlowRunEvent, type IdentityState, type McpActivityEvent, type PluginCatalogStep, type RealtimeEvent, type VvpostApi, type WebhookChangeEvent, type WebhookTunnelState, type WorkspaceFilesChange } from '@shared/ipc'

// Superfície mínima exposta ao renderer. Nada de ipcRenderer cru:
// cada capacidade nova entra aqui com tipo definido em @shared/ipc.
const api: VvpostApi = {
  locale: process.argv.find((a) => a.startsWith(LOCALE_ARG))?.slice(LOCALE_ARG.length) ?? 'pt-BR',
  getLocalePreference: () => ipcRenderer.invoke(IpcChannel.LocaleGet),
  setLocalePreference: (pref) => ipcRenderer.invoke(IpcChannel.LocaleSet, pref),
  getResourceUsage: () => ipcRenderer.invoke(IpcChannel.GetResourceUsage),
  reportFirstPaint: () => ipcRenderer.send(IpcChannel.BenchFirstPaint),
  trackUx: (type, data) => ipcRenderer.send(IpcChannel.UxStudyTrack, type, data),
  getUxStudyStatus: () => ipcRenderer.invoke(IpcChannel.UxStudyStatus),
  sendRequest: (input) => ipcRenderer.invoke(IpcChannel.HttpSend, input),
  cancelRequest: (id) => ipcRenderer.invoke(IpcChannel.HttpCancel, id),
  requestScriptFlow: (input) => ipcRenderer.invoke(IpcChannel.HttpScriptFlow, input),
  listHistory: (query) => ipcRenderer.invoke(IpcChannel.HistoryList, query),
  getHistoryRun: (id) => ipcRenderer.invoke(IpcChannel.HistoryGet, id),
  deleteHistoryRun: (id) => ipcRenderer.invoke(IpcChannel.HistoryDelete, id),
  clearHistory: () => ipcRenderer.invoke(IpcChannel.HistoryClear),
  replayHistory: (exchangeId) => ipcRenderer.invoke(IpcChannel.HistoryReplay, exchangeId),
  getHistorySettings: () => ipcRenderer.invoke(IpcChannel.HistorySettingsGet),
  setHistorySettings: (settings) => ipcRenderer.invoke(IpcChannel.HistorySettingsSet, settings),
  getHistoryStats: () => ipcRenderer.invoke(IpcChannel.HistoryStats),
  compareHistoryRuns: (runId, baselineId) => ipcRenderer.invoke(IpcChannel.HistoryCompare, runId, baselineId),
  listComparableRuns: (runId) => ipcRenderer.invoke(IpcChannel.HistoryComparable, runId),
  getTestTimeline: (keys, limit) => ipcRenderer.invoke(IpcChannel.HistoryTimeline, keys, limit),
  listHistoryProfiles: () => ipcRenderer.invoke(IpcChannel.HistoryProfiles),
  listHistoryOrigins: () => ipcRenderer.invoke(IpcChannel.HistoryOrigins),
  syncHistoryOrigins: (environmentId, force) => ipcRenderer.invoke(IpcChannel.HistorySyncOrigins, environmentId, force),
  getEndpointHistory: (input) => ipcRenderer.invoke(IpcChannel.HistoryEndpoint, input),
  exportRunReport: (source, format) => ipcRenderer.invoke(IpcChannel.RunReportExport, source, format),
  previewPostmanImport: (options) => ipcRenderer.invoke(IpcChannel.PostmanPreview, options),
  planPostmanImport: (previewId, input) => ipcRenderer.invoke(IpcChannel.PostmanPlan, previewId, input),
  choosePostmanImportTarget: (previewId, input) => ipcRenderer.invoke(IpcChannel.PostmanTarget, previewId, input),
  writePostmanImport: (previewId, input) => ipcRenderer.invoke(IpcChannel.PostmanWrite, previewId, input),
  previewUrlImport: (url) => ipcRenderer.invoke(IpcChannel.ImportUrlPreview, url),
  previewSpecReimport: (connectorId) => ipcRenderer.invoke(IpcChannel.ImportSpecReimport, connectorId),
  getExportOptions: () => ipcRenderer.invoke(IpcChannel.ExportOptions),
  previewExport: (selection) => ipcRenderer.invoke(IpcChannel.ExportPreview, selection),
  saveExport: (selection, meta) => ipcRenderer.invoke(IpcChannel.ExportSave, selection, meta),
  previewArchiveExport: (scope) => ipcRenderer.invoke(IpcChannel.ArchiveExportPreview, scope),
  saveArchiveExport: (scope, meta) => ipcRenderer.invoke(IpcChannel.ArchiveExportSave, scope, meta),
  previewArchiveImport: () => ipcRenderer.invoke(IpcChannel.ArchivePreview),
  writeArchiveImport: (previewId, choice) => ipcRenderer.invoke(IpcChannel.ArchiveWrite, previewId, choice),
  saveResponse: (input) => ipcRenderer.invoke(IpcChannel.ResponseSave, input),
  pickFile: (purpose) => ipcRenderer.invoke(IpcChannel.PickFile, purpose),
  pickDataFile: () => ipcRenderer.invoke(IpcChannel.PickDataFile),
  getHttpSettings: () => ipcRenderer.invoke(IpcChannel.HttpSettingsGet),
  setHttpSettings: (settings) => ipcRenderer.invoke(IpcChannel.HttpSettingsSet, settings),
  listCookies: () => ipcRenderer.invoke(IpcChannel.CookiesList),
  setCookie: (cookie) => ipcRenderer.invoke(IpcChannel.CookiesSet, cookie),
  deleteCookies: (filter) => ipcRenderer.invoke(IpcChannel.CookiesDelete, filter),
  setEnvironmentVariable: (input) => ipcRenderer.invoke(IpcChannel.EnvironmentSetVariable, input),
  getWorkspace: () => ipcRenderer.invoke(IpcChannel.WorkspaceGet),
  getWorkspaceInfo: () => ipcRenderer.invoke(IpcChannel.WorkspaceInfo),
  switchProject: (id) => ipcRenderer.invoke(IpcChannel.ProjectSwitch, id),
  createWorkspaceProject: (input) => ipcRenderer.invoke(IpcChannel.ProjectCreate, input),
  projectGit: (input) => ipcRenderer.invoke(IpcChannel.ProjectGit, input),
  githubAccount: (input) => ipcRenderer.invoke(IpcChannel.GitHubAccount, input),
  codeFiles: ((input: unknown) => ipcRenderer.invoke(IpcChannel.CodeFiles, input)) as VvpostApi['codeFiles'],
  migrateProject: (dryRun) => ipcRenderer.invoke(IpcChannel.ProjectMigrate, dryRun),
  migrateProjectObk: (dryRun) => ipcRenderer.invoke(IpcChannel.ProjectMigrateObk, dryRun),
  getSecretInventory: () => ipcRenderer.invoke(IpcChannel.SecretsInventory),
  getSensitiveInventory: () => ipcRenderer.invoke(IpcChannel.SecretsSensitive),
  setPrivacy: (change) => ipcRenderer.invoke(IpcChannel.SecretsSetPrivacy, change),
  openWorkspace: () => ipcRenderer.invoke(IpcChannel.WorkspaceOpen),
  cloneWorkspace: (url) => ipcRenderer.invoke(IpcChannel.WorkspaceClone, url),
  initWorkspace: () => ipcRenderer.invoke(IpcChannel.WorkspaceInit),
  listProjectTemplates: () => ipcRenderer.invoke(IpcChannel.WorkspaceTemplates),
  createProject: (input) => ipcRenderer.invoke(IpcChannel.WorkspaceCreate, input),
  diffFile: (path) => ipcRenderer.invoke(IpcChannel.WorkspaceDiff, path),
  saveSecrets: (values) => ipcRenderer.invoke(IpcChannel.WorkspaceSaveSecrets, values),
  replaceSecret: (value) => ipcRenderer.invoke(IpcChannel.WorkspaceReplaceSecret, value),
  generateSecret: (input) => ipcRenderer.invoke(IpcChannel.WorkspaceGenerateSecret, input),
  commit: (message, paths) => ipcRenderer.invoke(IpcChannel.GitCommit, message, paths),
  checkoutBranch: (name) => ipcRenderer.invoke(IpcChannel.GitCheckout, name),
  fastForwardBranch: (name) => ipcRenderer.invoke(IpcChannel.GitFastForward, name),
  createBranch: (name) => ipcRenderer.invoke(IpcChannel.GitCreateBranch, name),
  sync: (action) => ipcRenderer.invoke(IpcChannel.GitSync, action),
  readConflict: (path) => ipcRenderer.invoke(IpcChannel.GitConflictRead, path),
  resolveConflict: (path, resolution) => ipcRenderer.invoke(IpcChannel.GitConflictResolve, path, resolution),
  finishMerge: () => ipcRenderer.invoke(IpcChannel.GitMergeFinish),
  abortMerge: () => ipcRenderer.invoke(IpcChannel.GitMergeAbort),
  installCommitHook: () => ipcRenderer.invoke(IpcChannel.GitInstallHook),
  getConnectorCatalog: () => ipcRenderer.invoke(IpcChannel.ConnectorsGet),
  clearAuthCache: (connectorId) => ipcRenderer.invoke(IpcChannel.AuthClear, connectorId),
  runScenarios: (input) => ipcRenderer.invoke(IpcChannel.ScenariosRun, input),
  cancelScenarios: (runId) => ipcRenderer.invoke(IpcChannel.ScenariosCancel, runId),
  listFlows: () => ipcRenderer.invoke(IpcChannel.FlowsList),
  listProfiles: () => ipcRenderer.invoke(IpcChannel.ProfilesList),
  saveProfile: (profile) => ipcRenderer.invoke(IpcChannel.ProfilesSave, profile),
  readProfileData: (path) => ipcRenderer.invoke(IpcChannel.ProfilesData, path),
  saveFlow: (flow, file, expected) => ipcRenderer.invoke(IpcChannel.FlowsSave, flow, file, expected),
  runFlow: (input) => ipcRenderer.invoke(IpcChannel.FlowsRun, input),
  cancelFlow: (runId) => ipcRenderer.invoke(IpcChannel.FlowsCancel, runId),
  onFlowEvent: (listener) => {
    const handler = (_e: IpcRendererEvent, event: FlowRunEvent) => listener(event)
    ipcRenderer.on(IpcChannel.FlowsEvent, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.FlowsEvent, handler)
  },
  getIdentity: () => ipcRenderer.invoke(IpcChannel.IdentityGet),
  setLocalProfile: (input) => ipcRenderer.invoke(IpcChannel.IdentitySetProfile, input),
  signIn: () => ipcRenderer.invoke(IpcChannel.IdentitySignIn),
  signOut: () => ipcRenderer.invoke(IpcChannel.IdentitySignOut),
  switchOrganization: (id) => ipcRenderer.invoke(IpcChannel.IdentitySwitchOrganization, id),
  onIdentityChanged: (listener) => {
    const handler = (_e: IpcRendererEvent, state: IdentityState) => listener(state)
    ipcRenderer.on(IpcChannel.IdentityChanged, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.IdentityChanged, handler)
  },
  onWorkspaceFilesChanged: (listener) => {
    const handler = (_e: IpcRendererEvent, change: WorkspaceFilesChange) => listener(change)
    ipcRenderer.on(IpcChannel.WorkspaceFilesChanged, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.WorkspaceFilesChanged, handler)
  },
  onMcpActivity: (listener) => {
    const handler = (_e: IpcRendererEvent, events: McpActivityEvent[]) => listener(events)
    ipcRenderer.on(IpcChannel.McpActivity, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.McpActivity, handler)
  },
  onExternalEdits: (listener) => {
    const handler = (_e: IpcRendererEvent, edits: ExternalEditNotice[]) => listener(edits)
    ipcRenderer.on(IpcChannel.ExternalEdits, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.ExternalEdits, handler)
  },
  onWriteProblems: (listener) => {
    const handler = (_e: IpcRendererEvent, problems: string[]) => listener(problems)
    ipcRenderer.on(IpcChannel.WriteProblems, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.WriteProblems, handler)
  },
  getConnectorRegistry: () => ipcRenderer.invoke(IpcChannel.RegistryGet),
  lintWorkspace: () => ipcRenderer.invoke(IpcChannel.LintRun),
  fixDiagrams: (apply: boolean) => ipcRenderer.invoke(IpcChannel.LintFixDiagrams, apply === true),
  getProjectBases: () => ipcRenderer.invoke(IpcChannel.ProjectBases),
  listAiReview: () => ipcRenderer.invoke(IpcChannel.AiReviewList),
  approveAiReview: (keys) => ipcRenderer.invoke(IpcChannel.AiReviewApprove, keys),
  diffAiReview: (key) => ipcRenderer.invoke(IpcChannel.AiReviewDiff, key),
  readConnector: (connectorId) => ipcRenderer.invoke(IpcChannel.ConnectorRead, connectorId),
  saveConnector: (connector, file, expected) => ipcRenderer.invoke(IpcChannel.ConnectorSave, connector, file, expected),
  readSharedSchema: (name) => ipcRenderer.invoke(IpcChannel.SchemaRead, name),
  saveSharedSchema: (name, schema, expected) => ipcRenderer.invoke(IpcChannel.SchemaSave, name, schema, expected),
  validateEndpointBody: (connectorId, endpointId, body) =>
    ipcRenderer.invoke(IpcChannel.RegistryValidateBody, connectorId, endpointId, body),
  generateDocs: (scope, lang) => ipcRenderer.invoke(IpcChannel.DocsGenerate, scope, lang),
  saveDocsMarkdown: (scope, generated, lang) => ipcRenderer.invoke(IpcChannel.DocsSaveMarkdown, scope, generated, lang),
  saveDocsPdf: (title, html, cover, lang) => ipcRenderer.invoke(IpcChannel.DocsSavePdf, title, html, cover, lang),
  docsProject: () => ipcRenderer.invoke(IpcChannel.DocsProject),
  backendOverview: () => ipcRenderer.invoke(IpcChannel.BackendOverview),
  backendApply: (action) => ipcRenderer.invoke(IpcChannel.BackendApply, action),
  backendImportAsyncApi: () => ipcRenderer.invoke(IpcChannel.BackendImportAsyncApi),
  saveDocsProject: (draft) => ipcRenderer.invoke(IpcChannel.DocsSaveProject, draft),
  compileDocs: (draft) => ipcRenderer.invoke(IpcChannel.DocsCompile, draft),
  applyDocsTemplate: (id, current) => ipcRenderer.invoke(IpcChannel.DocsApplyTemplate, id, current),
  readDiagram: (file) => ipcRenderer.invoke(IpcChannel.DocsReadDiagram, file),
  saveDiagram: (input) => ipcRenderer.invoke(IpcChannel.DocsSaveDiagram, input),
  diagramCatalog: () => ipcRenderer.invoke(IpcChannel.DiagramCatalog),
  docsFiles: () => ipcRenderer.invoke(IpcChannel.DocsFiles),
  readBrandFile: (file) => ipcRenderer.invoke(IpcChannel.BrandRead, file),
  brandFindings: () => ipcRenderer.invoke(IpcChannel.BrandFindings),
  saveBrandFile: (input) => ipcRenderer.invoke(IpcChannel.BrandSave, input),
  publishTargets: () => ipcRenderer.invoke(IpcChannel.PublishTargets),
  publishInit: (provider, destination) => ipcRenderer.invoke(IpcChannel.PublishInit, provider, destination),
  publishSignIn: (targetId, credential) => ipcRenderer.invoke(IpcChannel.PublishSignIn, targetId, credential),
  publishSignOut: (targetId) => ipcRenderer.invoke(IpcChannel.PublishSignOut, targetId),
  publishPrepare: (targetId) => ipcRenderer.invoke(IpcChannel.PublishPrepare, targetId),
  publishPlan: (id, images) => ipcRenderer.invoke(IpcChannel.PublishPlan, id, images),
  publishApply: (id, approval) => ipcRenderer.invoke(IpcChannel.PublishApply, id, approval),
  readMarkdownFile: (file) => ipcRenderer.invoke(IpcChannel.DocsReadMarkdownFile, file),
  saveMarkdownFile: (input) => ipcRenderer.invoke(IpcChannel.DocsSaveMarkdownFile, input),
  renameDocsFile: (input) => ipcRenderer.invoke(IpcChannel.DocsRenameFile, input),
  deleteDocsFile: (file) => ipcRenderer.invoke(IpcChannel.DocsDeleteFile, file),
  translateDocsFile: (file, lang) => ipcRenderer.invoke(IpcChannel.DocsTranslateFile, file, lang),
  markTranslationCurrent: (file) => ipcRenderer.invoke(IpcChannel.DocsMarkTranslated, file),
  saveDocsTemplate: (input) => ipcRenderer.invoke(IpcChannel.DocsSaveTemplate, input),
  previewDocsPdf: (config, title, html) => ipcRenderer.invoke(IpcChannel.DocsPreviewPdf, config, title, html),
  getSecretEngine: () => ipcRenderer.invoke(IpcChannel.SecretEngineGet),
  setSecretEngine: (enabled) => ipcRenderer.invoke(IpcChannel.SecretEngineSet, enabled),
  setSecretEngineMode: (mode) => ipcRenderer.invoke(IpcChannel.SecretEngineMode, mode),
  listPlugins: () => ipcRenderer.invoke(IpcChannel.PluginsList),
  setPluginEnabled: (id, enabled) => ipcRenderer.invoke(IpcChannel.PluginsSetEnabled, id, enabled),
  previewPluginInstall: () => ipcRenderer.invoke(IpcChannel.PluginsPreviewInstall),
  installPlugin: (previewId, options) => ipcRenderer.invoke(IpcChannel.PluginsInstall, previewId, options),
  previewPluginArchive: () => ipcRenderer.invoke(IpcChannel.PluginsPreviewArchive),
  previewPluginFromRegistry: (registryUrl, pluginId, version) => ipcRenderer.invoke(IpcChannel.PluginsPreviewRegistry, registryUrl, pluginId, version),
  browsePluginRegistries: () => ipcRenderer.invoke(IpcChannel.PluginsBrowseRegistries),
  browsePluginCatalog: (options) => ipcRenderer.invoke(IpcChannel.PluginsBrowseCatalog, options),
  pluginCatalogReadme: (sourceUrl, pluginId, version) => ipcRenderer.invoke(IpcChannel.PluginsCatalogReadme, sourceUrl, pluginId, version),
  previewPluginFromCatalog: (sourceUrl, pluginId, version) => ipcRenderer.invoke(IpcChannel.PluginsPreviewCatalog, sourceUrl, pluginId, version),
  onPluginCatalogStep: (listener) => {
    const handler = (_e: unknown, step: PluginCatalogStep) => listener(step)
    ipcRenderer.on(IpcChannel.PluginsCatalogStep, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.PluginsCatalogStep, handler)
  },
  addPluginSource: (url, name) => ipcRenderer.invoke(IpcChannel.PluginsAddSource, url, name),
  removePluginSource: (url) => ipcRenderer.invoke(IpcChannel.PluginsRemoveSource, url),
  setPluginSourceEnabled: (url, enabled) => ipcRenderer.invoke(IpcChannel.PluginsSetSourceEnabled, url, enabled),
  addPluginRegistry: (url) => ipcRenderer.invoke(IpcChannel.PluginsAddRegistry, url),
  removePluginRegistry: (url) => ipcRenderer.invoke(IpcChannel.PluginsRemoveRegistry, url),
  trustPluginKey: (publicKey, name) => ipcRenderer.invoke(IpcChannel.PluginsTrustKey, publicKey, name),
  untrustPluginKey: (publicKey) => ipcRenderer.invoke(IpcChannel.PluginsUntrustKey, publicKey),
  sendPluginRequest: (input) => ipcRenderer.invoke(IpcChannel.PluginsSendRequest, input),
  listPluginPages: () => ipcRenderer.invoke(IpcChannel.PluginsPages),
  pluginPageDocument: (pluginId, pageId) => ipcRenderer.invoke(IpcChannel.PluginsPageDocument, pluginId, pageId),
  pluginPageRequest: (input) => ipcRenderer.invoke(IpcChannel.PluginsPageRequest, input),
  pluginPageCall: (input) => ipcRenderer.invoke(IpcChannel.PluginsPageCall, input),
  pluginExplorer: (environmentId) => ipcRenderer.invoke(IpcChannel.PluginsExplorer, environmentId),
  pluginExplorerAction: (input) => ipcRenderer.invoke(IpcChannel.PluginsExplorerAction, input),
  pluginChats: () => ipcRenderer.invoke(IpcChannel.PluginsChats),
  pluginChat: (input) => ipcRenderer.invoke(IpcChannel.PluginsChat, input),
  pluginDocs: (environmentId) => ipcRenderer.invoke(IpcChannel.PluginsDocs, environmentId),
  pluginMenus: () => ipcRenderer.invoke(IpcChannel.PluginsMenus),
  pluginStatus: (environmentId) => ipcRenderer.invoke(IpcChannel.PluginsStatus, environmentId),
  pluginReviews: () => ipcRenderer.invoke(IpcChannel.PluginsReviews),
  pluginReviewDiff: (id, path) => ipcRenderer.invoke(IpcChannel.PluginsReviewDiff, id, path),
  pluginReviewAction: (input) => ipcRenderer.invoke(IpcChannel.PluginsReviewAction, input),
  pluginReviewClose: (id) => ipcRenderer.invoke(IpcChannel.PluginsReviewClose, id),
  pluginMenuRun: (input) => ipcRenderer.invoke(IpcChannel.PluginsMenuRun, input),
  pluginPageRepo: (input) => ipcRenderer.invoke(IpcChannel.PluginsPageRepo, input),
  pluginPageFindings: (input) => ipcRenderer.invoke(IpcChannel.PluginsPageFindings, input),
  pluginPageContainers: (input) => ipcRenderer.invoke(IpcChannel.PluginsPageContainers, input),
  pluginPageSecrets: (input) => ipcRenderer.invoke(IpcChannel.PluginsPageSecrets, input),
  closePluginPage: (session) => ipcRenderer.invoke(IpcChannel.PluginsPageClose, session),
  removePlugin: (id) => ipcRenderer.invoke(IpcChannel.PluginsRemove, id),
  installDatabaseDriver: (engine) => ipcRenderer.invoke(IpcChannel.DatabaseInstallDriver, engine),
  installDatabaseDriverFrom: (engine) => ipcRenderer.invoke(IpcChannel.DatabaseInstallDriverFrom, engine),
  exportDatabaseQuery: (input) => ipcRenderer.invoke(IpcChannel.DatabaseExport, input),
  refreshDatabaseSchema: (input) => ipcRenderer.invoke(IpcChannel.DatabaseSchema, input),
  onDatabaseExportProgress: (listener) => {
    const handler = (_e: unknown, progress: { id: string; rows: number }) => listener(progress)
    ipcRenderer.on(IpcChannel.DatabaseExportProgress, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.DatabaseExportProgress, handler)
  },
  openRealtime: (input) => ipcRenderer.invoke(IpcChannel.RealtimeOpen, input),
  sendRealtime: (id, message) => ipcRenderer.invoke(IpcChannel.RealtimeSend, id, message),
  closeRealtime: (id) => ipcRenderer.invoke(IpcChannel.RealtimeClose, id),
  onRealtimeEvents: (listener) => {
    const handler = (_e: IpcRendererEvent, events: RealtimeEvent[]) => listener(events)
    ipcRenderer.on(IpcChannel.RealtimeEvents, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.RealtimeEvents, handler)
  },
  getMcpServer: () => ipcRenderer.invoke(IpcChannel.McpServerGet),
  getSearchIndex: () => ipcRenderer.invoke(IpcChannel.SearchIndexGet),
  rebuildSearchIndex: () => ipcRenderer.invoke(IpcChannel.SearchIndexRebuild),
  setMcpServer: (enabled) => ipcRenderer.invoke(IpcChannel.McpServerSet, enabled),
  connectCodeRepo: (clients) => ipcRenderer.invoke(IpcChannel.McpConnectRepo, clients),
  getMockServer: () => ipcRenderer.invoke(IpcChannel.MockGet),
  setMockServer: (enabled) => ipcRenderer.invoke(IpcChannel.MockSet, enabled),
  getWebhookServer: () => ipcRenderer.invoke(IpcChannel.WebhooksGet),
  setWebhookServer: (enabled) => ipcRenderer.invoke(IpcChannel.WebhooksSet, enabled),
  listWebhookEvents: () => ipcRenderer.invoke(IpcChannel.WebhooksList),
  getWebhookEvent: (id) => ipcRenderer.invoke(IpcChannel.WebhooksEvent, id),
  clearWebhookEvents: () => ipcRenderer.invoke(IpcChannel.WebhooksClear),
  replayWebhookEvent: (id) => ipcRenderer.invoke(IpcChannel.WebhooksReplay, id),
  onWebhookChange: (listener) => {
    const handler = (_e: IpcRendererEvent, change: WebhookChangeEvent) => listener(change)
    ipcRenderer.on(IpcChannel.WebhooksChanged, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.WebhooksChanged, handler)
  },
  getWebhookTunnel: () => ipcRenderer.invoke(IpcChannel.TunnelGet),
  setWebhookTunnel: (input) => ipcRenderer.invoke(IpcChannel.TunnelSet, input),
  loginWebhookTunnel: (provider) => ipcRenderer.invoke(IpcChannel.TunnelLogin, provider),
  installDevtunnel: () => ipcRenderer.invoke(IpcChannel.TunnelInstall),
  onWebhookTunnelChange: (listener) => {
    const handler = (_e: IpcRendererEvent, state: WebhookTunnelState) => listener(state)
    ipcRenderer.on(IpcChannel.TunnelChanged, handler)
    return () => void ipcRenderer.removeListener(IpcChannel.TunnelChanged, handler)
  },
  getRemoteRunTarget: () => ipcRenderer.invoke(IpcChannel.RemoteRunTarget),
  previewRemoteRun: (selection) => ipcRenderer.invoke(IpcChannel.RemoteRunPreview, selection),
  startRemoteRun: (selection) => ipcRenderer.invoke(IpcChannel.RemoteRunStart, selection),
  pollRemoteRun: (id, after) => ipcRenderer.invoke(IpcChannel.RemoteRunPoll, id, after),
  cancelRemoteRun: (id) => ipcRenderer.invoke(IpcChannel.RemoteRunCancel, id),
  editProject: (ops) => ipcRenderer.invoke(IpcChannel.ProjectEdit, ops),
  revealInFolder: (target) => ipcRenderer.invoke(IpcChannel.ShellReveal, target),
  editCommand: (command) => ipcRenderer.send(IpcChannel.EditCommand, command),
  discardChanges: (paths) => ipcRenderer.invoke(IpcChannel.GitDiscard, paths),
  revealSecret: (environmentId, variable, copy) => ipcRenderer.invoke(IpcChannel.SecretReveal, environmentId, variable, copy)
}

contextBridge.exposeInMainWorld('vvpost', api)
