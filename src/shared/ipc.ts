import type { LocalePreference } from './locale'
import type { Connector, Endpoint, ExecutionProfile, Flow, FlowCase, FlowCondition, FlowEdge, FlowNode, FlowPlugin, FlowRequest, FlowWebhook, PluginField, ResponseExample, Scenario } from '@vvpost/schemas'
import type {
  AssertionOperator,
  AssertionResult,
  AuthUsage,
  BodyCheck,
  BodyValidation,
  CatalogConnector,
  CatalogScenario,
  ConfigFix,
  ConnectorCatalog,
  ConnectorRegistry,
  ConnectorSource,
  FlowCatalog,
  FlowErrorCode,
  FlowNodeResult,
  FlowNodeStatus,
  FlowRunEvent,
  HintMatch,
  FlowRunInput,
  FlowRunReport,
  HttpError,
  HttpErrorCode,
  HttpHeader,
  HttpMethod,
  HttpRequestInput,
  PluginRequestInput,
  PluginPageEntry,
  PluginExplorerItem,
  PluginExplorerSection,
  PluginChatInput,
  PluginChatInfo,
  PluginChatThread,
  PluginChatSetupStep,
  PluginChatStep,
  PluginChatLive,
  PluginTone,
  PluginChatView,
  PluginChatMessage,
  PluginChatAction,
  PluginChatCreate,
  PluginChatOption,
  PluginChatAttachSpec,
  PluginDocPage,
  PluginDocsSection,
  PluginExplorerActionInput,
  PluginMenuInfo,
  PluginMenuInput,
  PluginMenuTarget,
  PluginStatusItem,
  PluginEndpointHistoryItem,
  PluginReview,
  PluginReviewFile,
  PluginReviewCommit,
  PluginNativeOutcome,
  PluginReviewActionInput,
  PluginReviewNote,
  PluginPageRequestInput,
  PluginPageCallInput,
  PluginPageRepoInput,
  PluginPageFindingsInput,
  PluginPageContainersInput,
  PluginPageSecretsInput,
  PluginPageResponse,
  DatabaseExportInput,
  DatabaseExportResult,
  HttpResponseData,
  HttpResult,
  HttpTimings,
  PluginCatalog,
  PluginContribution,
  PluginInfo,
  PluginInstallPreview,
  PluginRegistryListing,
  PluginCatalogItem,
  PluginCatalogListing,
  PluginCatalogReadme,
  PluginCatalogSource,
  PluginCatalogStep,
  RegistryConnector,
  RegistryEndpoint,
  ScenarioAssertion,
  ScenarioResult,
  ScenarioRunInput,
  ScenarioRunReport,
  SchemaField,
  SchemaIssue,
  WebhookEvent,
  WebhookTriggerResult,
  DiagramBlock,
  DiagramCatalog,
  DiagramIconPack
} from '@vvpost/core/types'

import type { ApiDocument, DocScope } from '@vvpost/core/docs/model'
import type { DocDiagnostic, DocsMarkdownFile } from '@vvpost/core/docs/compose'
import type { DesignMarkup } from '@vvpost/core/docs/design-markdown'
import type { DocTemplateOrigin } from '@vvpost/core/docs/templates'
import type { WorkspaceCoverage } from '@vvpost/core/docs/facts/workspace-coverage'
import type { DiffSyncResult } from '@vvpost/core/docs/diff-sync'
import type { ReadinessReport } from '@vvpost/core/readiness'
import type { UnitKind } from '@vvpost/core/search'
import type { ContractSyncChange } from '@vvpost/core/docs/facts/contract-sync'
import type { BrandFileView, BrandItem } from '@vvpost/core/brand'
import type { DocsConfig } from '@vvpost/schemas'
import type { RequestPayload, RequestScripts } from '@vvpost/core/types'
import type { RealtimeEvent, RealtimeOpenInput } from '@vvpost/core/realtime'

// Tipos do motor, definidos em @vvpost/core e reexportados para o preload e o renderer.
export type * from '@vvpost/core/docs/model'
export type { DocDiagnostic, DocsMarkdownFile } from '@vvpost/core/docs/compose'
export type { DocTemplateOrigin } from '@vvpost/core/docs/templates'
export type { BrandFileView, BrandItem, BrandTokenView } from '@vvpost/core/brand'
export type { DocsBand, DocsConfig } from '@vvpost/schemas'
export type { RealtimeEvent, RealtimeMessage, RealtimeOpenInput, RealtimeProtocol, RealtimeStatus } from '@vvpost/core/realtime'
export { HTTP_METHODS } from '@vvpost/core/types'
export type {
  AssertionOperator,
  AssertionResult,
  AuthUsage,
  BodyCheck,
  BodyValidation,
  CatalogConnector,
  CatalogScenario,
  ConfigFix,
  ConnectorCatalog,
  ConnectorRegistry,
  ConnectorSource,
  FlowCatalog,
  FlowErrorCode,
  FlowNodeResult,
  FlowNodeStatus,
  FlowRunEvent,
  HintMatch,
  FlowRunInput,
  FlowRunReport,
  HttpError,
  HttpErrorCode,
  HttpHeader,
  HttpMethod,
  HttpRequestInput,
  PluginRequestInput,
  PluginPageEntry,
  PluginExplorerItem,
  PluginExplorerSection,
  PluginChatInput,
  PluginChatInfo,
  PluginChatThread,
  PluginChatSetupStep,
  PluginChatStep,
  PluginChatLive,
  PluginTone,
  PluginChatView,
  PluginChatMessage,
  PluginChatAction,
  PluginChatCreate,
  PluginChatOption,
  PluginChatAttachSpec,
  PluginDocPage,
  PluginDocsSection,
  PluginExplorerActionInput,
  PluginMenuInfo,
  PluginMenuInput,
  PluginMenuTarget,
  PluginStatusItem,
  PluginEndpointHistoryItem,
  PluginReview,
  PluginReviewFile,
  PluginReviewCommit,
  PluginNativeOutcome,
  PluginReviewActionInput,
  PluginReviewNote,
  PluginPageRequestInput,
  PluginPageCallInput,
  PluginPageRepoInput,
  PluginPageFindingsInput,
  PluginPageContainersInput,
  PluginPageSecretsInput,
  PluginPageResponse,
  DatabaseExportInput,
  DatabaseExportResult,
  HttpResponseData,
  HttpResult,
  RequestPayload,
  RequestScripts,
  ScriptTestResult,
  ScriptUsage,
  SentRequest,
  PrepareUsage,
  HttpTimings,
  PluginCatalog,
  PluginContribution,
  PluginInfo,
  PluginInstallPreview,
  PluginRegistryListing,
  PluginCatalogItem,
  PluginCatalogListing,
  PluginCatalogReadme,
  PluginCatalogSource,
  PluginCatalogStep,
  RegistryConnector,
  RegistryEndpoint,
  ScenarioAssertion,
  ScenarioResult,
  ScenarioRunInput,
  ScenarioRunReport,
  SchemaField,
  SchemaIssue,
  WebhookEvent,
  WebhookTriggerResult
} from '@vvpost/core/types'

/**
 * Contrato IPC entre o renderer e o main process.
 * Todo canal novo deve ser declarado aqui para que preload e main
 * compartilhem nomes e tipos.
 */
/** As configurações de um plugin, como a aba dele no Hub mostra. */
export interface PluginSettingsView {
  fields: NonNullable<PluginInfo['settings']>
  values: Record<string, string | boolean>
  missing: string[]
}

export const IpcChannel = {
  GetResourceUsage: 'app:get-resource-usage',
  BenchFirstPaint: 'bench:first-paint',
  UxStudyTrack: 'ux-study:track',
  UxStudyStatus: 'ux-study:status',
  LocaleGet: 'locale:get',
  LocaleSet: 'locale:set',
  HttpSend: 'http:send',
  HttpCancel: 'http:cancel',
  HttpScriptFlow: 'http:script-flow',
  HistoryList: 'history:list',
  HistoryGet: 'history:get',
  HistoryDelete: 'history:delete',
  HistoryClear: 'history:clear',
  HistoryReplay: 'history:replay',
  HistorySettingsGet: 'history:settings-get',
  HistorySettingsSet: 'history:settings-set',
  HistoryStats: 'history:stats',
  HistoryCompare: 'history:compare',
  HistoryComparable: 'history:comparable',
  HistoryTimeline: 'history:timeline',
  HistoryProfiles: 'history:profiles',
  HistoryOrigins: 'history:origins',
  HistorySyncOrigins: 'history:sync-origins',
  HistoryEndpoint: 'history:endpoint',
  RunReportExport: 'run-report:export',
  PostmanPreview: 'import:postman-preview',
  PostmanPlan: 'import:postman-plan',
  PostmanTarget: 'import:postman-target',
  PostmanWrite: 'import:postman-write',
  ImportUrlPreview: 'import:url-preview',
  ImportSpecReimport: 'import:spec-reimport',
  ExportOptions: 'export:options',
  ExportPreview: 'export:preview',
  ExportSave: 'export:save',
  ArchiveExportPreview: 'archive:export-preview',
  ArchiveExportSave: 'archive:export-save',
  ArchivePreview: 'archive:import-preview',
  ArchiveWrite: 'archive:import-write',
  ResponseSave: 'response:save',
  PickFile: 'dialog:pick-file',
  PickDataFile: 'dialog:pick-data-file',
  HttpSettingsGet: 'http:settings-get',
  HttpSettingsSet: 'http:settings-set',
  CookiesList: 'cookies:list',
  CookiesSet: 'cookies:set',
  CookiesDelete: 'cookies:delete',
  EnvironmentSetVariable: 'environment:set-variable',
  WorkspaceGet: 'workspace:get',
  WorkspaceInfo: 'workspace:info',
  ProjectSwitch: 'project:switch',
  ProjectCreate: 'project:create',
  ProjectGit: 'project:git',
  CodeFiles: 'code:files',
  GitHubAccount: 'github:account',
  ProjectMigrate: 'project:migrate',
  ProjectMigrateObk: 'project:migrate-obk',
  SecretsInventory: 'secrets:inventory',
  SecretsSensitive: 'secrets:sensitive',
  SecretsSetPrivacy: 'secrets:set-privacy',
  WorkspaceOpen: 'workspace:open',
  WorkspaceClone: 'workspace:clone',
  WorkspaceInit: 'workspace:init',
  WorkspaceTemplates: 'workspace:templates',
  WorkspaceCreate: 'workspace:create',
  WorkspaceDemo: 'workspace:demo',
  WorkspaceDiff: 'workspace:diff',
  WorkspaceSaveSecrets: 'workspace:save-secrets',
  WorkspaceReplaceSecret: 'workspace:replace-secret',
  WorkspaceGenerateSecret: 'workspace:generate-secret',
  GitCommit: 'git:commit',
  GitCheckout: 'git:checkout',
  GitFastForward: 'git:fast-forward',
  GitPanelRepos: 'git:panel-repos',
  GitPanelSelect: 'git:panel-select',
  GitPanelState: 'git:panel-state',
  GitCreateBranch: 'git:create-branch',
  GitSync: 'git:sync',
  GitConflictRead: 'git:conflict-read',
  GitConflictResolve: 'git:conflict-resolve',
  GitMergeFinish: 'git:merge-finish',
  GitMergeAbort: 'git:merge-abort',
  GitInstallHook: 'git:install-hook',
  ConnectorsGet: 'connectors:get',
  AuthClear: 'auth:clear',
  ScenariosRun: 'scenarios:run',
  ScenariosCancel: 'scenarios:cancel',
  FlowsList: 'flows:list',
  ProfilesList: 'profiles:list',
  ProfilesSave: 'profiles:save',
  ProfilesData: 'profiles:data',
  FlowsSave: 'flows:save',
  FlowsRun: 'flows:run',
  FlowsCancel: 'flows:cancel',
  /** main → renderer: progresso de cada nó durante a execução de um fluxo. */
  FlowsEvent: 'flows:event',
  RegistryGet: 'registry:get',
  LintRun: 'lint:run',
  LintFixDiagrams: 'lint:fix-diagrams',
  ProjectBases: 'catalog:project-bases',
  AiReviewList: 'ai-review:list',
  AiReviewApprove: 'ai-review:approve',
  AiReviewDiff: 'ai-review:diff',
  ConnectorRead: 'connector:read',
  ConnectorSave: 'connector:save',
  SchemaRead: 'schema:read',
  SchemaSave: 'schema:save',
  RegistryValidateBody: 'registry:validate-body',
  DocsGenerate: 'docs:generate',
  DocsSaveMarkdown: 'docs:save-markdown',
  DocsSavePdf: 'docs:save-pdf',
  DocsProject: 'docs:project',
  DocsSaveProject: 'docs:save-project',
  DocsCompile: 'docs:compile',
  DocsPreviewPdf: 'docs:preview-pdf',
  DocsPreviewPage: 'docs:preview-page',
  DocsApplyTemplate: 'docs:apply-template',
  DocsSaveTemplate: 'docs:save-template',
  DocsReadDiagram: 'docs:read-diagram',
  DocsSaveDiagram: 'docs:save-diagram',
  DiagramCatalog: 'docs:diagram-catalog',
  DocsFiles: 'docs:files',
  BackendOverview: 'backend:overview',
  BackendApply: 'backend:apply',
  BackendImportAsyncApi: 'backend:import-asyncapi',
  BrandRead: 'brand:read',
  BrandFindings: 'brand:findings',
  BrandSave: 'brand:save',
  DocsReadMarkdownFile: 'docs:read-markdown-file',
  DocsCertification: 'docs:certification',
  DocsCertify: 'docs:certify',
  DocsSaveMarkdownFile: 'docs:save-markdown-file',
  DocsRenameFile: 'docs:rename-file',
  DocsDeleteFile: 'docs:delete-file',
  DocsTranslateFile: 'docs:translate-file',
  DocsMarkTranslated: 'docs:mark-translated',
  PublishTargets: 'publish:targets',
  PublishInit: 'publish:init',
  PublishSignIn: 'publish:sign-in',
  PublishSignOut: 'publish:sign-out',
  PublishPrepare: 'publish:prepare',
  PublishPlan: 'publish:plan',
  PublishApply: 'publish:apply',
  SecretEngineGet: 'secret-engine:get',
  SecretEngineSet: 'secret-engine:set',
  SecretEngineMode: 'secret-engine:mode',
  PluginsList: 'plugins:list',
  PluginsSetEnabled: 'plugins:set-enabled',
  PluginsSettings: 'plugins:settings',
  PluginsSetSettings: 'plugins:set-settings',
  PluginsPickSettingPath: 'plugins:pick-setting-path',
  PluginsPreviewInstall: 'plugins:preview-install',
  PluginsInstall: 'plugins:install',
  PluginsRemove: 'plugins:remove',
  PluginsPreviewArchive: 'plugins:preview-archive',
  PluginsPreviewRegistry: 'plugins:preview-registry',
  PluginsBrowseRegistries: 'plugins:browse-registries',
  PluginsAddRegistry: 'plugins:add-registry',
  PluginsRemoveRegistry: 'plugins:remove-registry',
  PluginsTrustKey: 'plugins:trust-key',
  PluginsUntrustKey: 'plugins:untrust-key',
  PluginsSendRequest: 'plugins:send-request',
  PluginsPages: 'plugins:pages',
  PluginsPageDocument: 'plugins:page-document',
  PluginsPageRequest: 'plugins:page-request',
  LogControl: 'logs:control',
  Artifact: 'artifact:open',
  PluginsPageCall: 'plugins:page-call',
  PluginsPageRepo: 'plugins:page-repo',
  PluginsPageFindings: 'plugins:page-findings',
  PluginsPageContainers: 'plugins:page-containers',
  PluginsPageSecrets: 'plugins:page-secrets',
  PluginsPageClose: 'plugins:page-close',
  PluginsExplorer: 'plugins:explorer',
  PluginsExplorerAction: 'plugins:explorer-action',
  PluginsChats: 'plugins:chats',
  PluginsChat: 'plugins:chat',
  PluginsDocs: 'plugins:docs',
  PluginsMenus: 'plugins:menus',
  PluginsMenuRun: 'plugins:menu-run',
  PluginsStatus: 'plugins:status',
  PluginsReviews: 'plugins:reviews',
  PluginsReviewDiff: 'plugins:review-diff',
  PluginsReviewAction: 'plugins:review-action',
  PluginsReviewClose: 'plugins:review-close',
  PluginsBrowseCatalog: 'plugins:browse-catalog',
  PluginsPreviewCatalog: 'plugins:preview-catalog',
  PluginsCatalogReadme: 'plugins:catalog-readme',
  PluginsCatalogStep: 'plugins:catalog-step',
  PluginsAddSource: 'plugins:add-source',
  PluginsRemoveSource: 'plugins:remove-source',
  PluginsSetSourceEnabled: 'plugins:set-source-enabled',
  DatabaseInstallDriver: 'database:install-driver',
  DatabaseInstallDriverFrom: 'database:install-driver-from',
  DatabaseExport: 'database:export',
  DatabaseExportProgress: 'database:export-progress',
  DatabaseSchema: 'database:schema',
  McpServerGet: 'mcp-server:get',
  SearchIndexGet: 'search-index:get',
  SearchIndexRebuild: 'search-index:rebuild',
  SearchDocs: 'search:docs',
  ReadinessCheck: 'readiness:check',
  DocsSyncCode: 'docs:sync-code',
  DocsSyncDone: 'docs:sync-done',
  BackendExportAsyncApi: 'backend:export-asyncapi',
  McpServerSet: 'mcp-server:set',
  EditorPanel: 'editor:panel',
  McpRelayGet: 'mcp-relay:get',
  McpRelaySet: 'mcp-relay:set',
  McpRelayDecide: 'mcp-relay:decide',
  McpRelayConfigure: 'mcp-relay:configure',
  McpRelayRevoke: 'mcp-relay:revoke',
  McpRelayRotate: 'mcp-relay:rotate',
  McpRelayAutoStart: 'mcp-relay:auto-start',
  McpRelayTunnel: 'mcp-relay:tunnel',
  McpRelayBell: 'mcp-relay:bell',
  McpRelayBellTest: 'mcp-relay:bell-test',
  McpRelayBellGitHub: 'mcp-relay:bell-github',
  McpConnectRepo: 'mcp-server:connect-repo',
  McpAgentGrants: 'mcp-server:agent-grants',
  McpAgentGrantsReset: 'mcp-server:agent-grants-reset',
  RealtimeOpen: 'realtime:open',
  RealtimeSend: 'realtime:send',
  RealtimeClose: 'realtime:close',
  /** main → renderer: estados e mensagens das conexões realtime, em lotes. */
  RealtimeEvents: 'realtime:events',
  MockGet: 'mock:get',
  MockSet: 'mock:set',
  WebhooksGet: 'webhooks:get',
  WebhooksSet: 'webhooks:set',
  WebhooksList: 'webhooks:list',
  WebhooksEvent: 'webhooks:event',
  WebhooksClear: 'webhooks:clear',
  WebhooksReplay: 'webhooks:replay',
  /** main → renderer: evento novo ou atualizado (resposta, disparo) no servidor de webhooks. */
  WebhooksChanged: 'webhooks:changed',
  TunnelGet: 'tunnel:get',
  TunnelSet: 'tunnel:set',
  TunnelLogin: 'tunnel:login',
  TunnelInstall: 'tunnel:install',
  /** main → renderer: o estado do Dev Tunnel mudou (login por código, URL, queda). */
  TunnelChanged: 'tunnel:changed',
  RemoteRunTarget: 'remote-run:target',
  RemoteRunPreview: 'remote-run:preview',
  RemoteRunStart: 'remote-run:start',
  RemoteRunPoll: 'remote-run:poll',
  RemoteRunCancel: 'remote-run:cancel',
  IdentityGet: 'identity:get',
  IdentitySetProfile: 'identity:set-profile',
  IdentitySignIn: 'identity:sign-in',
  IdentitySignOut: 'identity:sign-out',
  IdentitySwitchOrganization: 'identity:switch-organization',
  ProjectEdit: 'project:edit',
  ShellReveal: 'shell:reveal',
  /** renderer → main (send): desfazer, recortar, colar... no campo focado (o Electron não tem menu nativo). */
  EditCommand: 'edit:command',
  GitDiscard: 'git:discard',
  SecretReveal: 'secrets:reveal',
  /** main → renderer: a identidade mudou (login, logout, sessão expirada, organização). */
  IdentityChanged: 'identity:changed',
  /** main → renderer: arquivos do workspace mudaram no disco (MCP, CLI, editor, Git). */
  WorkspaceFilesChanged: 'workspace:files-changed',
  /** main → renderer: uma gravação do app deixou problemas que o vvpost validate reprova. */
  WriteProblems: 'workspace:write-problems',
  /** main → renderer: fluxos ou conectores gravados no disco sem passar pelo VVPost (editor, script, agente fora do MCP). */
  ExternalEdits: 'workspace:external-edits',
  /** main → renderer: o agente chamou ferramentas do MCP neste workspace (no app ou por stdio). */
  McpActivity: 'mcp:activity'
} as const

/**
 * Uma chamada de ferramenta do agente pelo MCP: "start" quando começa, "end" quando responde
 * (com o resumo da resposta ou o código do erro). Só resumos, depois do Secret Sanitizer.
 */
/** O driver que passou a atender o banco: o oficial ou a ponte JDBC (jdbc: o .jar e o Java). */
export interface DatabaseDriverInstalled {
  plugin: string
  version: string
  installed: boolean
  from?: string
  jdbc?: { jar: string; java: string }
}

export interface McpActivityEvent {
  /** Liga o início ao fim da mesma chamada. */
  call: string
  /** "run": uma execução que a chamada disparou (fluxo, lote de cenários, requisição), em `run`. */
  phase: 'start' | 'end' | 'run'
  at: string
  tool: string
  /** `{ file: "docs/guia.md", edits }`: valores curtos aparecem, o resto só pelo nome. */
  args?: string
  /** No fim: o resumo da resposta, ou o código e a mensagem do erro. */
  result?: string
  error?: string
  ms?: number
  /** Por onde o agente chegou: o servidor do app (HTTP) ou o vvpost-mcp iniciado pelo cliente (stdio). */
  surface?: 'app' | 'stdio'
  /** Só na fase "run": o que a execução fez, para o app mostrar como mostra as que ele mesmo dispara. */
  run?: AgentRunEvent
  /** No início: a ferramenta só lê (readOnlyHint), ou é uma leitura de resource, skill ou prompt. O log agrupa as repetidas. */
  readOnly?: boolean
  /** No fim de um list_projects { open }: o projeto que o agente abriu (null: o Compartilhado). O app troca junto. */
  open?: string | null
}

/**
 * Uma execução do agente pelo MCP, como as telas do app a conhecem: os nós do fluxo acendem no
 * Flow Studio, o relatório entra na matriz de Testes e a entrada do histórico aparece no Histórico.
 * Tudo já passou pelo Secret Sanitizer e pela máscara de dados pessoais do agente; saídas grandes
 * vêm cortadas (a entrada do histórico guarda o resto, no nível configurado).
 */
export type AgentRunEvent =
  | { type: 'flowStart'; runId: string; flowId: string; environmentId: string; caseId?: string }
  | { type: 'flowNode'; flowId: string; event: FlowRunEvent }
  | { type: 'flowEnd'; flowId: string; environmentId: string; caseId?: string; report: FlowRunReport; historyId: number | null }
  | { type: 'scenariosStart'; runId: string; connectorId: string; environmentIds: string[]; scenarioKeys: string[]; batch?: boolean }
  | { type: 'scenarios'; report: ScenarioRunReport; historyId: number | null; batch?: boolean }
  | { type: 'request'; connectorId: string; endpointId: string; environmentId: string; outcome: HistoryOutcome; historyId: number | null }

/** Arquivos do workspace que mudaram no disco, relativos à pasta do projeto aberto ("../" para o Compartilhado). */
/** Um fluxo ou conector gravado no disco sem passar pelo VVPost (relativo à pasta do conteúdo). */
export interface ExternalEditNotice {
  file: string
  /** O que o vvpost validate reprova nele agora; vazio: válido, mas fora da validação e da revisão do VVPost. */
  problems: string[]
}

export interface WorkspaceFilesChange {
  files: string[]
}

export type IpcChannel = (typeof IpcChannel)[keyof typeof IpcChannel]

/** Documentação gerada: o modelo (visualização no app) e o Markdown com Mermaid (o .md exportado). */
export interface GeneratedDocs {
  document: ApiDocument
  markdown: string
  /** O modelo do projeto (vvpost.docs.json), que a visualização e o PDF seguem em qualquer nível. */
  template?: DocsTemplate
  /** No escopo do projeto, o documento do projeto (docs/projeto.md), quando existe. */
  composed?: DocsCompileResult
  /**
   * Idiomas da documentação (docs/documentation.md, "Documentação em mais de um idioma"): o nativo,
   * os que têm alguma página traduzida e o desta geração. Sem tradução, `available` só tem o nativo.
   */
  languages: DocsLanguages
}

export interface DocsLanguages {
  native: string
  /** O nativo primeiro, depois os traduzidos em ordem. */
  available: string[]
  current: string
}

/** Modelo da documentação para a visualização: o vvpost.docs.json e o logo como data: URL. */
export interface DocsTemplate {
  config: DocsConfig
  logo?: string
  /**
   * Cores (#RRGGBB) e fontes (pilha de CSS) dos tokens da marca, quando o projeto tem um arquivo de
   * tokens. Valem na visualização e no PDF só com theme.tokens no modelo; o editor mostra o que viria.
   */
  brand?: DocsTemplateBrand
}

export interface DocsTemplateBrand {
  primary?: string
  heading?: string
  text?: string
  font?: string
  headingFont?: string
  /** O arquivo de tokens, relativo ao projeto. */
  file: string
}

/** Modelo e documento-fonte do projeto, para o editor de documentação. */
export type { DiagramBlock, DiagramCatalog, DiagramIconPack }

/** O que o editor de diagramas grava: o arquivo (e a linha do bloco num Markdown), o código e o que foi aberto. */
export interface DiagramSaveInput {
  file: string
  line?: number
  code: string
  previous?: string
  create?: boolean
}

/** Arquivos de documentação do workspace, relativos a ele, para o explorador. */
/** Uma entrada da árvore do código (Explorador, grupo Código). */
export interface CodeEntry {
  name: string
  /** Relativo à pasta do código, com "/". */
  path: string
  dir: boolean
}

/** Uma pasta da árvore do código. */
export interface CodeListing {
  /** A pasta do código, absoluta. */
  root: string
  entries: CodeEntry[]
  /** A pasta tem mais entradas do que o limite: só as primeiras vieram. */
  truncated: boolean
}

/** A conta do GitHub em uso: a entrada no VVPost ou a da máquina. */
export interface GitHubAccountView {
  account: { login: string; source: 'vvpost' | 'machine' } | null
  /** O login de um clique (device flow) está disponível nesta versão. */
  deviceFlow: boolean
  /** Device flow em andamento: o código para digitar no GitHub. */
  pending?: { userCode: string; verificationUri: string; expiresIn: number }
}

export type GitHubAccountRequest =
  | { op: 'status' }
  /** Começa o device flow e abre o navegador; o código volta em pending. */
  | { op: 'device-start' }
  /** Espera a autorização do código em andamento (resolve com a conta). */
  | { op: 'device-wait' }
  | { op: 'device-cancel' }
  /** Entra com um token pessoal colado. */
  | { op: 'token'; token: string }
  | { op: 'logout' }

/** Mudanças não commitadas, para os contadores dos grupos do Explorador. */
export interface CodeChanges {
  /** Relativos à pasta do projeto aberto. */
  project: string[]
  /** Relativos à pasta do código (a mesma do projeto quando ele não tem Git próprio). */
  code: string[]
}

/** Um arquivo do código aberto numa aba. */
export interface CodeFile {
  file: string
  /** Vazio quando binário ou grande demais. */
  text: string
  /** Versão do texto lido: vai de volta ao gravar. */
  version: string | null
  size: number
  binary?: true
  tooLarge?: true
}

export interface ArtifactInput {
  file: string
  environmentId?: string
  run?: string
  save?: { text:string; previous?:string }
}
export interface ArtifactView {
  live: boolean
  repeatable: boolean
  html:string
  revision:string
  sources:string[]
  data?: Record<string,unknown>
}
export interface DocsFileList {
  artifacts?: string[]
  markdown: string[]
  diagrams: string[]
  /** O documento do projeto (vvpost.docs.json), que também abre no editor com o PDF. */
  sourceFile: string
  /** O idioma nativo da documentação (`language` do vvpost.docs.json). */
  language: string
  /** Traduções que ficaram para trás da página nativa (o lint doc-translation-stale). */
  staleTranslations: string[]
  /** Os arquivos de tokens da marca (brand/*.tokens.json), relativos ao projeto; podem vir da raiz do workspace (../brand/...). */
  brand?: string[]
  /** Páginas que estendem outra (`extends:`): o arquivo e a base, como caminho do workspace (`/docs/x.md` no Compartilhado). */
  extendsOf?: Record<string, string>
}

/** O que a aba de documento grava. */
/**
 * Certificação de uma página (docs/x.md), endpoint (<conector>/<endpoint>) ou cenário (<conector>/<endpoint>/<cenário>):
 * uma pessoa revisou e disse que está certo (vvpost.certified.json). changed: o item mudou depois e espera revisão.
 */
export interface CertificationView {
  state: 'none' | 'certified' | 'changed'
  by?: string
  at?: string
}

export interface MarkdownSaveInput {
  file: string
  text: string
  previous?: string
  create?: boolean
}

export interface DocsProjectState extends DocsTemplate {
  configExists: boolean
  /** Problemas do vvpost.docs.json e do logo; com eles, vale o modelo vazio. */
  configIssues: { file: string; message: string }[]
  /** Documento-fonte, relativo ao workspace. */
  sourceFile: string
  /** null: o documento ainda não existe (o editor começa de um modelo). */
  source: string | null
  /** Documento de partida, para quando ainda não existe. */
  starter: string
  /** Markdown do workspace que dá para incluir com {{> include}}, com as seções. */
  markdownFiles: DocsMarkdownFile[]
  /** Imagens do workspace que servem de logo. */
  imageFiles: string[]
  /** Diagramas .mmd do workspace ({{> diagram}} e o editor de diagramas). */
  diagramFiles: string[]
  /** As diretivas {{> ...}} aceitas, para o autocomplete. */
  directives: { kind: string; usage: string; description: string }[]
  /** Modelos de documentação: os do VVPost (C4, arc42, Diátaxis, ADR...), os do projeto e os do usuário. */
  templates: DocTemplateSummary[]
}

/** Um objeto do contrato do backend (contrato.obk ou backend/*.obk), para a aba Backend. */
export interface BackendContractObjectView {
  name: string
  origin: 'extracted' | 'declared'
  /** O arquivo do contrato em que ele está. */
  file: string
  summary?: string
  ignore?: boolean
  status?: string
  /** Veio de um import de AsyncAPI (tags=asyncapi). */
  asyncapi?: boolean
  /** Onde o código o declara, relativo à raiz do repositório. */
  source?: { file: string; line?: number }
}

export interface BackendContractView {
  /** Os arquivos .obk do contrato. */
  files: string[]
  /** O vvpost.backend.json de antes, que só o migrate lê. */
  legacy: string[]
  /** Arquivo que não abriu ou não passou no esquema. */
  issues: { file: string; message: string }[]
  kinds: { kind: string; total: number; extracted: number; declared: number; ignored: number; objects: BackendContractObjectView[] }[]
}

/** A aba Backend: quanto do backend a documentação cita, o contrato e o que o sync mudaria agora. */
export interface BackendOverview {
  coverage: WorkspaceCoverage
  /** null: o projeto não tem contrato do backend. */
  contract: BackendContractView | null
  /** O `vvpost backend sync --check`: null sem contrato (ou com o contrato inválido). */
  sync: { changes: ContractSyncChange[]; warnings: string[]; error?: string } | null
}

/** O import de AsyncAPI no contrato do backend (vvpost backend import). */
export interface ContractImportResult {
  title: string
  changes: { change: 'added' | 'updated' | 'kept' | 'in-code'; kind: string; name: string; file?: string }[]
  warnings: string[]
  written: boolean
}

export interface BackendApplyResult {
  action: 'init' | 'sync' | 'migrate'
  changes: ContractSyncChange[]
  /** No init: quantos objetos foram gravados. */
  objects?: number
  /** No migrate: "de → para". */
  migrated?: string[]
  warnings: string[]
}

export interface DocTemplateSummary {
  id: string
  name: string
  description: string
  origin: DocTemplateOrigin
  file?: string
}

/** Documento atual salvo como modelo próprio: no projeto (Git) ou só para o usuário (todos os projetos). */
export interface DocsTemplateInput extends DocsDraft {
  name: string
  description?: string
  origin: 'project' | 'user'
}

/** O que o editor manda compilar (salvo ou não). */
export interface DocsDraft {
  config: DocsConfig
  source: string
}

/** O documento do projeto montado do documento-fonte, com os diagnósticos por linha. */
export interface DocsCompileResult {
  title: string
  /** O .md completo (título, sumário e corpo). */
  markdown: string
  /** O que vai para o PDF (sem o bloco de título quando o modelo tem capa). */
  printMarkdown: string
  diagnostics: DocDiagnostic[]
  includes: string[]
  /** A linha do documento-fonte de cada linha do printMarkdown (0: criada pela montagem). */
  sourceLines?: number[]
  /** Idioma em que o documento foi montado (o nativo, sem tradução). */
  lang?: string
  /** Páginas e diagramas incluídos que não têm tradução no idioma: entraram no nativo. */
  untranslated?: string[]
  /** O documento-fonte estende uma página-base: cada seção do nível de cima com a origem. */
  sections?: { title: string; key: string; origin: 'inherited' | 'overridden' | 'own'; file: string; line: number }[]
  /** O modelo tem design: o que a montagem do HTML pelo design precisa (capa, moldura, ícones, campos, imagens). */
  design?: DesignMarkup
  /**
   * A página é de um tipo de plugin que traz o formato da saída (contributes.docTypes[].output): o modelo que vale para
   * a Página paginada e o PDF (o do tipo por baixo do rascunho) e os campos que vieram do tipo.
   */
  output?: { config: DocsConfig; type: string; fields: string[] }
}

export type {
  PublishAction,
  PublishApproval,
  PublishPlan,
  PublishPlanItem,
  PublishResult,
  PublishResultItem,
  PublisherSession
} from '@vvpost/core/docs/publish'

/** Um destino do vvpost.publish.json, com o publicador que o atende e a conta nele. */
export interface PublishTargetSummary {
  id: string
  name: string
  provider: string
  destination: string
  diagrams: 'png' | 'svg' | 'code'
  /** Há publicador para o provider (o Confluence Cloud vem com o VVPost Enterprise). */
  available: boolean
  providerTitle?: string
  /** Exportador para uma pasta do workspace (html, de plugin): sem conta; destination é a pasta. */
  local?: boolean
  session?: import('@vvpost/core/docs/publish').PublisherSession
}

export interface PublishTargetsState {
  configExists: boolean
  issues: { file: string; message: string }[]
  targets: PublishTargetSummary[]
  /** Publicadores disponíveis, para criar o primeiro destino. */
  providers: { id: string; title: string; local?: boolean }[]
}

export interface PublishOutlineNode {
  key: string
  kind: 'folder' | 'page'
  title: string
  source?: string
  children: PublishOutlineNode[]
}

/** O pacote montado: a estrutura e os diagramas que o renderer desenha antes do plano. */
export interface PublishPrepared {
  id: string
  nodes: PublishOutlineNode[]
  pages: number
  diagrams: { id: string; source: string }[]
  diagnostics: DocDiagnostic[]
}

export type PublishApplied = import('@vvpost/core/docs/publish').PublishResult & {
  /** Os ids foram gravados no vvpost.publish.json. */
  recorded: boolean
  warning?: string
}

export type RunReportExportFormat = 'html' | 'markdown' | 'junit' | 'json' | 'pdf'

/** O que vira relatório no app: o que a tela de Testes rodou, ou uma execução do Histórico. */
export type RunReportSource =
  | {
      run: {
        title?: string
        profile?: { id: string; name?: string }
        startedAt: number
        durationMs: number
        environments: string[]
        scenarios: ScenarioRunReport[]
        flows: { file: string; environmentId: string; report: FlowRunReport }[]
        canceled: boolean
      }
    }
  | { historyId: number }

export type DocsSaveResult =
  | { ok: true; path: string }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'error'; message: string }

export interface ResourceUsage {
  /** Memória somada de todos os processos do app, em MB (ver `metric`). */
  totalMemoryMB: number
  /** private no Linux (PSS anônimo + shmem), privateBytes no Windows, workingSet no macOS. */
  metric: 'private' | 'privateBytes' | 'workingSet'
  /** Só no Linux: o PSS somado, com as páginas do binário do Electron, para comparar com medidas antigas. */
  pssMB?: number
  /** Memória por tipo de processo (Browser, Tab, GPU, Utility...), em MB. */
  byProcessType: Record<string, number>
  engine: 'ready' | 'starting'
}

/**
 * Histórico rico: cada execução (uma requisição do Quick Request, um lote de
 * cenários, um fluxo, um `vvpost run`) é uma entrada, com as requisições que ela disparou.
 * Quanto de cada requisição vai para o banco depende do nível da origem.
 */
export const HISTORY_LEVELS = ['off', 'metadata', 'headers', 'full'] as const
/**
 * off: não grava. metadata: método, URL como digitada, status, tempos, auth e asserções.
 * headers: mais headers enviados e recebidos, URL resolvida e logs. full: mais os corpos.
 */
export type HistoryLevel = (typeof HISTORY_LEVELS)[number]
export const HISTORY_SOURCES = ['request', 'scenarios', 'flow', 'cli'] as const
export type HistorySource = (typeof HISTORY_SOURCES)[number]
/** passed: tudo certo (2xx/3xx numa requisição avulsa); failed: asserção, nó ou status 4xx/5xx; error: sem resposta. */
export type HistoryOutcome = 'passed' | 'failed' | 'error' | 'canceled'

/** Configurações do cliente HTTP do app (spec, fase 12), em userData; a senha do proxy nunca volta ao renderer. */
export interface HttpSettings {
  proxy: {
    /** off: direto; env: HTTP(S)_PROXY e NO_PROXY; manual: url e bypass; system: o proxy do sistema (e PAC). */
    mode: 'off' | 'env' | 'manual' | 'system'
    url: string
    /** Hosts que não usam o proxy, separados por vírgula. */
    bypass: string
    username: string
    hasPassword: boolean
  }
  /** false aceita certificado inválido em todas as requisições. */
  verifyTls: boolean
  /** Arquivos PEM de CAs extras, além das do sistema. */
  caFiles: string[]
  /** Guardar e reenviar cookies (cookie jar). */
  cookies: boolean
  /** https só com troca de chaves pós-quântica (X25519MLKEM768) e http só ao próprio computador. */
  requirePostQuantumTls: boolean
  /** Quem já exige TLS pós-quântico fora desta configuração (a política da organização, a variável). */
  postQuantumRequiredBy?: string
  /** O cofre do sistema está disponível para guardar a senha do proxy. */
  vault: boolean
}

export interface HttpSettingsInput {
  /** password: texto troca a senha, null ou "" apaga, ausente mantém. */
  proxy: Omit<HttpSettings['proxy'], 'hasPassword'> & { password?: string | null }
  verifyTls: boolean
  caFiles: string[]
  cookies: boolean
  requirePostQuantumTls?: boolean
}

/** Cookie do cookie jar, como a tela de cookies mostra e edita. */
export interface CookieEntry {
  name: string
  value: string
  domain: string
  hostOnly: boolean
  path: string
  /** Epoch em ms; ausente: cookie de sessão. */
  expires?: number
  secure: boolean
  httpOnly: boolean
  sameSite?: 'Strict' | 'Lax' | 'None'
  created: number
}

export type CookieInput = Omit<CookieEntry, 'created' | 'sameSite'>

export interface HistorySettings {
  /** Nível de cada origem do app; o CLI escolhe o dele com `--history`. */
  levels: Record<Exclude<HistorySource, 'cli'>, HistoryLevel>
  /** Execuções guardadas; as mais antigas saem. */
  maxRuns: number
  /** Idade máxima em dias; 0 guarda sem limite de idade. */
  maxAgeDays: number
  /** Corpo (de requisição ou de resposta) acima disso é cortado, em KB. */
  maxBodyKB: number
  /** Tamanho somado do que o histórico guarda, em MB; as execuções mais antigas saem. */
  maxSizeMB: number
}

export interface HistoryRunSummary {
  id: number
  /** Epoch em ms. */
  createdAt: number
  source: HistorySource
  level: Exclude<HistoryLevel, 'off'>
  title: string
  outcome: HistoryOutcome
  status: number | null
  errorCode: string | null
  durationMs: number
  connectorId: string | null
  environmentId: string | null
  flowId: string | null
  exchangeCount: number
  totals: { passed: number; failed: number; error: number } | null
  /** Primeira requisição da execução (a única, no Quick Request). */
  method: HttpMethod | null
  url: string | null
  /** Execução refeita a partir desta entrada do histórico. */
  replayOf: number | null
  /** Bytes guardados (JSON dos detalhes e relatório). */
  bytes: number
  /** Rodou num Execution Runner da organização: o id da execução e o Control Plane/projeto. */
  remote: { runId: number; source: string } | null
  /** Disparada pelo agente de IA pelo MCP (execute_flow, execute_dry_run): a ferramenta e por onde ele chegou. */
  agent: HistoryAgent | null
  /** Veio de um plugin (contributes.pages[].history), como as execuções do VVBuilder: a origem e a referência dela. */
  origin: HistoryOrigin | null
  /** Perfil de execução (.vvpost/profiles.json) que escolheu os testes. */
  profileId: string | null
  gitCommit: string | null
  gitBranch: string | null
  /** "A mesma execução" de outro dia (perfil ou seleção): a referência padrão da comparação. */
  selection: string | null
}

export interface HistoryAgent {
  tool: string
  surface: 'app' | 'stdio'
}

/** Uma execução que um plugin trouxe ao Histórico: quem (o plugin e a página), o nome da origem e de onde veio. */
export interface HistoryOrigin {
  pluginId: string
  pageId: string
  /** O nome da origem no manifesto (history.label): "VVBuilder". */
  label: string
  /** O id da execução no plugin. */
  id: string
  /** "job #12", com a conversa no chat do balão (chat) ou a rota da página (route). */
  ref: { label: string; detail?: string; chat?: string; route?: string }
}

/** Uma origem de plugin no filtro do Histórico. */
export interface HistoryOriginInfo {
  pluginId: string
  pageId: string
  label: string
  /** A página tem chat: a referência abre a conversa no balão. */
  chat: boolean
  refreshSeconds: number
}

/** O que a busca de execuções nos plugins trouxe: quantas entraram e as origens que falharam. */
export interface HistoryOriginSync {
  imported: number
  errors: { pluginId: string; pageId: string; label: string; message: string }[]
}

/** Uma execução do Histórico que passou por um endpoint, com o resultado só dos testes dele. */
export interface EndpointHistoryRun {
  run: HistoryRunSummary
  outcome: HistoryOutcome
  totals: { passed: number; failed: number; error: number }
  /** Os cenários (ou rótulos das requisições) do endpoint nessa execução. */
  tests: string[]
}

/** A história de um endpoint no Catálogo: as execuções do Histórico e o que cada plugin com history conta dele. */
export interface EndpointHistory {
  runs: EndpointHistoryRun[]
  plugins: { pluginId: string; pageId: string; label: string; chat: boolean; items: PluginEndpointHistoryItem[]; error?: string }[]
}

export interface HistoryExchange {
  id: number
  seq: number
  createdAt: number
  /** Cenário ou nó que disparou ("<endpoint>/<cenário>", nome do nó). */
  label: string | null
  ref: { endpointId?: string; scenarioId?: string; nodeId?: string } | null
  method: HttpMethod
  /** Como digitada ou montada, ainda com {{VAR}} (relativa à baseUrl com conector). */
  url: string
  status: number | null
  errorCode: string | null
  errorMessage: string | null
  outcome: HistoryOutcome | null
  durationMs: number
  sizeBytes: number | null
  connectorId: string | null
  environmentId: string | null
  /** Reproduzir refaz a requisição a partir do modelo, resolvendo {{VAR}} de novo. */
  replayable: boolean
  /** Por que não dá para reproduzir (nível baixo, valor mascarado). */
  replayBlocked?: string
  /** Modelo da requisição (headers a partir de `headers`, corpo só em `full`). */
  template?: {
    headers?: HttpHeader[]
    body?: string | null
    /** Corpo estruturado (form, multipart, binário): campos e caminhos dos arquivos, sem os bytes. */
    payload?: RequestPayload
    inheritHeaders?: boolean
    dropHeaders?: string[]
    /** Sem credencial (endpoint público, gate de acesso). */
    anonymous?: boolean
    extra?: Record<string, string>
    /** Fluxo de preparação do Quick Request: Reproduzir roda o fluxo de novo antes. */
    prepareFlowId?: string
    /** Endpoint do conector (os scripts dele e do conector rodam de novo). */
    endpointId?: string
    /** Scripts pre e post da própria requisição (só no nível completo). */
    scripts?: RequestScripts
  }
  /** O que foi para a rede, com herança, auth e {{VAR}} resolvidos e segredos mascarados. */
  sent?: { url: string; headers: HttpHeader[]; body?: string | null }
  response?: {
    status: number
    statusText: string
    headers: HttpHeader[]
    body?: string
    truncated: boolean
    /** O corpo foi cortado em `maxBodyKB` ao gravar. */
    bodyCut?: boolean
    /** Bytes do corpo binário (imagem, PDF...), quando cabem em `maxBodyKB`; a prévia usa. */
    bodyBase64?: string
    sizeBytes: number
  }
  timings?: HttpTimings | { totalMs: number }
  auth?: AuthUsage
  assertions?: AssertionResult[]
  logs?: string
}

export interface HistoryRunDetail extends HistoryRunSummary {
  exchanges: HistoryExchange[]
  /** Relatório da execução, no nível dela (nós do fluxo, erros do lote, resumo do CLI). */
  report: unknown
}

export type HistoryTestOutcome = 'passed' | 'failed' | 'error' | 'excluded' | 'skipped'

/** Um teste na comparação de duas execuções (a chave com o ambiente, como no relatório). */
export interface HistoryComparisonEntry {
  key: string
  kind: 'scenario' | 'flow'
  label: string
  environmentId: string
  before?: HistoryTestOutcome
  after?: HistoryTestOutcome
  beforeMs?: number
  afterMs?: number
  reason?: string
  message?: string
  flips?: number
}

export interface HistoryRunComparison {
  run: HistoryRunSummary
  baseline: HistoryRunSummary
  comparison: {
    baseline: { label?: string; startedAt?: number; runId?: number }
    regressions: HistoryComparisonEntry[]
    fixed: HistoryComparisonEntry[]
    stillFailing: HistoryComparisonEntry[]
    added: HistoryComparisonEntry[]
    removed: HistoryComparisonEntry[]
    slower: HistoryComparisonEntry[]
    flaky: HistoryComparisonEntry[]
  }
}

export interface HistoryTimelinePoint {
  runId: number
  createdAt: number
  outcome: HistoryTestOutcome
  durationMs: number
}

export interface HistoryQuery {
  source?: HistorySource
  outcome?: HistoryOutcome
  /** Procura no título e na URL. */
  search?: string
  /** true: só execuções remotas (Execution Runner); false: só locais. */
  remote?: boolean
  /** true: só as do agente pelo MCP; false: só as do app e do CLI. */
  agent?: boolean
  /** Só as que um plugin trouxe: "<plugin>/<página>", ou true para qualquer plugin. */
  origin?: string | true
  /** Só as execuções deste perfil. */
  profileId?: string
  limit?: number
  /** Paginação: só entradas com id menor. */
  beforeId?: number
}

export interface HistoryStats {
  runs: number
  exchanges: number
  /** Bytes guardados (o que conta para `maxSizeMB`). */
  bytes: number
  /** Tamanho do arquivo do banco. */
  fileBytes: number
}

export type HistoryReplayResult =
  | { ok: true; result: HttpResult; runId: number | null }
  | { ok: false; message: string }

/** O que fazer quando o projeto de destino já tem um conector ou ambiente com o mesmo id. */
export type ImportConflictMode =
  /** Mantém o que existe e acrescenta só o que é novo (endpoints, cenários, variáveis). */
  | 'merge'
  /** Importa como item novo, com outro id. */
  | 'rename'
  /** Substitui o que existe pelo importado. */
  | 'replace'

/** Conector do import (`existing` ausente) ou do projeto de destino (`existing: true`). */
export interface ImportConnectorRef {
  id: string
  existing?: boolean
}

/**
 * Ajuste feito na revisão do import, antes de gravar. A lista é reaplicada do zero
 * sobre a conversão, então cada id se refere ao estado depois dos ajustes anteriores.
 */
export type ImportAdjustment =
  | { op: 'renameConnector'; id: string; name: string }
  /** Troca o pai (`extends`); `null` deixa o conector na raiz. */
  | { op: 'setParent'; id: string; parent: ImportConnectorRef | null }
  /** Desfaz a pasta: endpoints e filhos sobem para o pai. */
  | { op: 'dissolveConnector'; id: string }
  /** Não importa o conector nem os filhos dele. */
  | { op: 'excludeConnector'; id: string }
  /** Cria um conector filho com estes endpoints. */
  | { op: 'groupEndpoints'; id: string; endpointIds: string[]; name: string }
  | { op: 'renameEndpoint'; connectorId: string; endpointId: string; name: string }
  | { op: 'moveEndpoint'; connectorId: string; endpointId: string; to: ImportConnectorRef }
  | { op: 'excludeEndpoint'; connectorId: string; endpointId: string }
  /** A requisição vira um cenário de teste de outro endpoint (diferenças viram overrides). */
  | {
      op: 'mergeIntoScenario'
      connectorId: string
      endpointId: string
      into: { connector: ImportConnectorRef; endpointId: string }
      name?: string
    }
  | { op: 'excludeEnvironment'; id: string }
  | { op: 'excludeFlow'; id: string }

/** O que o usuário decidiu na revisão: reenviado a cada mudança e na gravação. */
export interface ImportPlanInput {
  adjustments?: ImportAdjustment[]
  /** Por id importado: o que fazer com conector de id já usado no projeto (padrão: merge). */
  conflicts?: Record<string, ImportConflictMode>
  environmentConflicts?: Record<string, ImportConflictMode>
  flowConflicts?: Record<string, ImportConflictMode>
  /**
   * Reimportação de uma spec OpenAPI, por "<conector>/<endpoint>" do projeto: `spec`
   * aplica a versão da spec (ou apaga, num endpoint que saiu dela) e `keep` deixa o
   * endpoint como está. Padrão: `spec` para o que só mudou na spec, `keep` para conflito e removido.
   */
  syncDecisions?: Record<string, ImportSyncDecision>
  /**
   * A spec do código é a fonte do contrato (vvpost sync, sync_openapi): conflito e endpoint ou schema
   * editado só no projeto ficam com a versão da spec por padrão.
   */
  specWins?: boolean
}

export type ImportSyncDecision = 'spec' | 'keep'

/** O que mudou num campo do endpoint entre o projeto e a spec (valores em JSON, encurtados). */
export interface ImportFieldChange {
  field: string
  before?: string
  after?: string
}

export interface ImportPlanEndpoint {
  id: string
  name: string
  method: HttpMethod
  path: string
  /**
   * `existing`: já está no projeto e não muda. Na reimportação de uma spec: `updated`
   * mudou só na spec, `conflict` mudou na spec e foi editado no projeto, `removed` saiu da spec,
   * `linked` é um endpoint feito à mão que passa a seguir a operação da spec com o mesmo método e
   * caminho, e `edited` (só com `specWins`) foi editado no projeto sem mudança na spec.
   */
  status: 'new' | 'existing' | 'updated' | 'conflict' | 'removed' | 'linked' | 'edited'
  scenarios: { id: string; name: string; isNew: boolean }[]
  /** Reimportação: a chave de `syncDecisions`, o que vale agora e as diferenças. */
  sync?: { key: string; decision: ImportSyncDecision; changes: ImportFieldChange[] }
}

export interface ImportPlanConnector {
  /** Id usado nos ajustes (o do import, antes de um eventual "importar como novo"). */
  key: string
  /** Id final no projeto. */
  id: string
  name: string
  /** `existing`: conector do projeto (recebe algo, ou é pai de um importado). */
  origin: 'imported' | 'existing'
  extends?: string
  baseUrl?: string
  /** O projeto já tem este id: o modo escolhido. */
  conflict?: ImportConflictMode
  /** Conector do projeto que só aparece como pai; nada muda nele. */
  untouched?: boolean
  endpoints: ImportPlanEndpoint[]
}

export interface ImportPlanEnvironment {
  key: string
  id: string
  name: string
  origin: 'imported' | 'existing'
  conflict?: ImportConflictMode
  excluded: boolean
  /** `exists`: a variável já está no ambiente do projeto e o valor de lá é mantido. */
  variables: { name: string; isSecret: boolean; exists: boolean }[]
  secretValues: number
}

/** Fluxo de um pacote do VVPost. Com `merge` (padrão quando o id já existe), o do projeto fica. */
export interface ImportPlanFlow {
  key: string
  id: string
  name: string
  origin: 'imported' | 'existing'
  conflict?: ImportConflictMode
  excluded: boolean
  nodes: number
  /** Conectores usados pelos nós que não estão no import nem no projeto. */
  missingConnectors?: string[]
}

/** Requisição que parece variação de outro endpoint e pode virar cenário dele. */
export interface ImportScenarioSuggestion {
  connectorId: string
  endpointId: string
  endpointName: string
  into: { connectorId: string; endpointId: string; endpointName: string }
  scenarioName: string
}

/** Resumo de um import do Postman, mostrado antes de gravar. Nunca traz valores de segredo. */
export interface PostmanImportPreview {
  /** Identifica o import nas chamadas seguintes. */
  id: string
  sources: { file: string; kind: 'collection' | 'environment' | 'bundle' | 'openapi' | 'asyncapi' | 'proto' | 'graphql' | 'insomnia' | 'bruno' | 'har' | 'wsdl'; name: string }[]
  /** Projeto de destino; `null` até o usuário escolher (sem workspace aberto). */
  target: { dir: string; isWorkspace: boolean } | null
  /** Árvore depois dos ajustes, pai antes de filho. */
  connectors: ImportPlanConnector[]
  environments: ImportPlanEnvironment[]
  flows: ImportPlanFlow[]
  /** Conectores que levam documentação Markdown (pacotes do VVPost). */
  docs: number
  /** Conectores do projeto de destino, para mover endpoints ou mesclar cenários neles. */
  projectConnectors: { id: string; name: string; endpoints: { id: string; name: string; method: HttpMethod; path: string }[] }[]
  suggestions: ImportScenarioSuggestion[]
  /** Observações dos ajustes e ajustes que não puderam ser aplicados (pela posição). */
  notes: { source: string; message: string }[]
  adjustmentErrors: { adjustment: number; message: string }[]
  /** Quantos valores reais de segredo vão para o arquivo local de segredos (fora do Git). */
  secretValues: number
  warnings: { source: string; message: string }[]
  /** Arquivos que não puderam ser lidos ou convertidos, e problemas que impedem gravar. */
  errors: { file: string; message: string }[]
  /** Arquivos do projeto que a gravação cria ou altera. */
  changes: { path: string; action: 'create' | 'update' | 'delete' }[]
  /** Há algo para gravar e tudo passou na validação. */
  canWrite: boolean
}

export type PostmanWriteResult =
  | { ok: true; dir: string; written: string[] }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'error'; message: string }

/**
 * O que vai no pacote de exportação do VVPost. Sem nenhum campo, vai o projeto
 * inteiro; com algum, só o pedido e o que ele precisa (pais por `extends` e os
 * conectores dos fluxos).
 */
/**
 * Formato do arquivo exportado: o pacote do VVPost (tudo, para outro projeto), uma coleção
 * v2.1 do Postman (com um ambiente do Postman por ambiente) ou uma spec OpenAPI 3.1.
 */
export type ExportFormat = 'vvpost' | 'postman' | 'openapi'

export const EXPORT_FORMATS: readonly ExportFormat[] = ['vvpost', 'postman', 'openapi']

export interface ExportSelection {
  /** Padrão: vvpost. Postman e OpenAPI levam conectores e endpoints; cenários e fluxos só vão no pacote. */
  format?: ExportFormat
  connectors?: string[]
  /** "<conector>/<endpoint>": só estes endpoints do conector (que entra junto). */
  endpoints?: string[]
  environments?: string[]
  flows?: string[]
  /** false tira os cenários de teste dos endpoints. Padrão: true. */
  scenarios?: boolean
  /** false não leva a documentação Markdown dos conectores. Padrão: true. */
  docs?: boolean
}

export interface ExportSummary {
  connectors: number
  endpoints: number
  scenarios: number
  environments: number
  flows: number
  docs: number
}

/** O projeto aberto, para escolher o que exportar. Sem valores de variáveis. */
export interface ExportOptions {
  dir: string
  name: string
  connectors: {
    id: string
    name: string
    extends?: string
    hasDocs: boolean
    endpoints: { id: string; name: string; method: HttpMethod; path: string; scenarios: number }[]
  }[]
  environments: { id: string; name: string; variables: number; secrets: number }[]
  flows: { id: string; name: string; nodes: number; connectors: string[] }[]
}

export type ExportPreview =
  | { ok: true; summary: ExportSummary; warnings: string[] }
  | { ok: false; message: string }

export type ExportSaveResult =
  /** `files`: os outros arquivos gravados ao lado (ambientes do Postman). */
  | { ok: true; path: string; files: string[]; summary: ExportSummary; warnings: string[] }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'error'; message: string }

/** Zip do VVPost (.vvpost.zip): a pasta do workspace inteiro (o Compartilhado e os projetos) ou de um projeto. */
export type ArchiveKind = 'workspace' | 'project'

export interface ArchiveSummary {
  files: number
  /** Projetos dentro do zip (num zip de workspace com projetos). */
  projects: number
  connectors: number
  flows: number
  environments: number
  /** Arquivos Markdown (documento do projeto, guias, docs dos conectores). */
  docs: number
  /** Variáveis secretas que vão sem valor (__REQUIRED_SECRET__). */
  pendingSecrets: number
}

export type ArchiveExportPreview =
  | { ok: true; kind: ArchiveKind; name: string; folder: string; summary: ArchiveSummary; warnings: string[] }
  | { ok: false; message: string }

export type ArchiveExportSaveResult =
  | { ok: true; path: string; kind: ArchiveKind; summary: ArchiveSummary; warnings: string[] }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'error'; message: string }

/** O zip escolhido para importar, antes de gravar. */
export interface ArchiveImportPreview {
  id: string
  file: string
  kind: ArchiveKind
  name: string
  /** Os projetos do zip, num zip de workspace com projetos. */
  projects: { id: string; name: string }[]
  summary: ArchiveSummary
  warnings: string[]
  /** Há um workspace aberto (para entrar como projeto nele). */
  hasWorkspace: boolean
  /** Como projeto do workspace aberto: o id sugerido e o que impede, se algo impedir. */
  asProject: { id: string; name: string; blocked?: string; taken?: string }
}

export type ArchiveImportChoice = { mode: 'workspace' } | { mode: 'project'; id: string; name: string }

export type ArchiveImportResult =
  | { ok: true; mode: ArchiveImportChoice['mode']; dir: string; written: number; pendingSecrets: number; warnings: string[] }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'error'; message: string }

/** Corpo de resposta a gravar em arquivo: texto em UTF-8 ou bytes em base64. */
export interface ResponseSaveInput {
  fileName: string
  data: string
  encoding: 'utf8' | 'base64'
  /** Imagem de diagrama (Exportar do editor de diagramas): outro título e o filtro da extensão. */
  purpose?: 'diagram'
}

export type ResponseSaveResult =
  | { ok: true; path: string }
  | { ok: false; reason: 'canceled' }
  | { ok: false; reason: 'error'; message: string }

export type GitChangeKind = 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted'

/** Arquivo alterado no working tree ou no index, com caminho relativo à raiz do repositório. */
export interface GitChange {
  path: string
  /** Caminho anterior, em renomeações. */
  origPath?: string
  kind: GitChangeKind
  /** Há mudança no index (staged). */
  staged: boolean
  /** Há mudança no working tree ainda fora do index. */
  unstaged: boolean
}

export interface GitBranch {
  /** Nome curto: `main`, ou `origin/main` para branches remotas. */
  name: string
  current: boolean
  remote: boolean
  upstream?: string
}

/** Segredo que o workspace espera (`__REQUIRED_SECRET__`) e que ainda não tem valor local. */
export interface MissingSecret {
  environmentId: string
  environmentName: string
  /** Arquivo do ambiente, relativo ao workspace. */
  file: string
  variable: string
  description?: string
  placeholder?: string
}

/** Ambiente com segredo em texto puro, que será redigido no próximo commit. */
export interface UnredactedSecrets {
  file: string
  variables: string[]
}

/**
 * configured: o arquivo versionado tem __REQUIRED_SECRET__ e o vault local tem valor; missing: falta
 * o valor local; plaintext: isSecret com o valor em texto puro no arquivo versionado (redigido no
 * próximo commit); unmarked: nome sensível sem isSecret, com valor no arquivo versionado.
 */
export type SecretState = 'configured' | 'missing' | 'plaintext' | 'unmarked'

/**
 * Campos que os schemas do projeto marcam com `x-sensitive` (módulo Secrets, "Campos sensíveis nas
 * respostas"): `secret` é credencial, do Secret Sanitizer; o resto é um tipo de dado pessoal.
 */
export interface SensitiveInventory {
  fields: {
    /** Nome como está no schema (o primeiro achado). */
    name: string
    /** `secret` ou o tipo de dado pessoal (`cpf`, `email`, `pii`...). */
    mark: string
    /** Onde a marca está: schema compartilhado, corpo de um endpoint ou exemplo de resposta. */
    sources: SensitiveSource[]
  }[]
  /** `.vvpost/privacy.json` da pasta aberta e, num projeto, o da raiz (o que vale é a união). */
  privacy: {
    /** Caminho do arquivo que o app grava, relativo à pasta aberta. */
    file: string
    /** Detecção por padrão para o agente: os tipos ligados aqui e na raiz. */
    agentDetect: string[]
    /** Mascarar para pessoas, ligado aqui ou na raiz. */
    peopleMask: boolean
    peopleDetect: string[]
    /** O que já vem ligado do privacy.json da raiz: o projeto não desliga. */
    fromRoot: { agentDetect: boolean; peopleMask: boolean }
    /** Algum privacy.json inválido: o app não grava até corrigir. */
    problem?: string
  }
  /** O que a organização manda (módulo Enterprise): só liga, nada aqui desliga. */
  policy: { agentDetect: boolean; peopleMask: boolean }
}

export type SensitiveSource =
  | { kind: 'shared'; file: string; name: string }
  | { kind: 'body'; connector: string; endpoint: string }
  | { kind: 'example'; connector: string; endpoint: string; example: string; status: number }

/** O que o módulo Secrets muda no `.vvpost/privacy.json` da pasta aberta. */
export interface PrivacyChange {
  /** true liga a detecção de todos os tipos para o agente; false tira `agent.detect`. */
  agentDetect?: boolean
  /** `people.mask`. */
  peopleMask?: boolean
}

/** Segredos do workspace por ambiente, sem valores (módulo Secrets). */
export interface GenerateSecretInput {
  environmentId: string
  variable: string
  /** Receita de @vvpost/core/secret-recipes (hex, base64url, base64, password, uuid, hmac-sha*, aes, rsa, ec, ed25519). */
  format: string
  size?: number
  /** Troca um valor que o VVPost gerou antes. */
  rotate?: boolean
}

export interface GeneratedSecretInfo {
  format: string
  /** Caracteres do valor gravado. */
  length: number
  rotated: boolean
  /** Chave assimétrica: a pública em PEM (não é segredo). */
  publicKey?: string
}

/** O bloco database de um ambiente (ver o schema do ambiente). */
export interface EnvironmentDatabase {
  allowWrite?: boolean
  rowLimit?: number
  timeoutMs?: number
  credentials?: Record<string, string>
}

export interface SecretInventory {
  dir: string
  /** Onde ficam os valores, para a interface: o cofre local, fora da pasta, e onde fica a chave. */
  storeFile: string
  environments: {
    id: string
    name: string
    file: string
    /**
     * Num projeto, o ambiente só existe no Compartilhado (a raiz): vale aqui, mas renomear,
     * excluir e editar variáveis se faz na raiz. Ausente na raiz e nos ambientes do projeto.
     */
    shared?: true
    /** Ambiente protegido (produção): o VVPost não gera valor nele. */
    protected?: true
    /** O que o arquivo diz em `protected` (sem o campo, vale pelo nome: prod, produção, live...). */
    protectedSetting?: boolean
    /** O bloco database do ambiente: escrita, linhas e tempo das consultas aos bancos. */
    database?: { allowWrite?: boolean; rowLimit?: number; timeoutMs?: number; credentials?: Record<string, string> }
    /**
     * `shared`: o segredo vem do ambiente do Compartilhado; o valor fica no cofre da raiz. `generated`: o valor
     * gravado é o que o VVPost gerou (secrets gen, botão Gerar).
     */
    secrets: { variable: string; state: SecretState; description?: string; placeholder?: string; shared?: true; generated?: true }[]
    /** O arquivo não passa no schema (ex.: segredo em texto puro): o app não edita até corrigir. */
    problem?: string
    /**
     * Todas as variáveis do ambiente, para editar no app. `value` só vem das que não são segredo
     * nem têm nome de credencial: o resto nunca sai do main.
     */
    variables: {
      name: string
      type: 'string' | 'number' | 'boolean'
      isSecret: boolean
      value?: string | number | boolean
      description?: string
      /** Declarada só no ambiente do Compartilhado (o projeto herda): edita-se na raiz. */
      shared?: true
    }[]
  }[]
}

/** Resumo barato do workspace aberto para o shell (cabeçalho e barra de status), sem carregar o Git. */
export interface WorkspaceInfo {
  dir: string
  /** Nome da pasta. */
  name: string
  /** Branch lida de .git/HEAD; null fora de um repositório ou com HEAD destacado. */
  branch: string | null
  /**
   * Os projetos do workspace (docs/git-workspace.md, Projetos), quando ele tem algum. `current`
   * é o aberto; null é o Compartilhado, na raiz.
   */
  projects?: { root: string; list: { id: string; name: string; description?: string }[]; current: string | null }
}

/** O Git do Compartilhado e de cada projeto (src/main/workspace/project-git.ts), para o Explorador. */
export type ProjectGitMode = 'raiz' | 'proprio' | 'conector'

export interface GitFolderState {
  /** A pasta onde o Git deste projeto fica (a raiz do workspace ou git.pasta). */
  dir: string
  /** A pasta já está dentro de um repositório Git. */
  repo: boolean
  /** Raiz do repositório (pode ser acima de dir, num monorepo). */
  top: string | null
  branch: string | null
  head: string | null
  /** A principal: a do origin (origin/HEAD) ou, sem ela, a branch atual. */
  defaultBranch: string | null
  /** origin sem credencial. */
  remote: string | null
  /** Nome do repositório: o do origin, ou o da pasta. */
  name: string | null
  /** Arquivos alterados e não commitados. */
  changes: number
}

export interface ProjectGitView {
  /** id do projeto; "/" é o Compartilhado (a raiz). */
  id: string
  name: string
  /** Pasta do projeto relativa à raiz do workspace ("" para o Compartilhado). */
  folder: string
  mode: ProjectGitMode
  /** O campo git do vvpost.project.json, como está. */
  git?: { pasta?: string; conector?: 'github'; repo?: string }
  state: GitFolderState
  /** Próximos passos que fazem sentido agora: o Explorador mostra como botões, o CLI e o MCP como dica. */
  next: ProjectGitStep[]
}

export type ProjectGitStep = 'init' | 'connector' | 'create' | 'link'

export interface WorkspaceGitView {
  root: string
  /** O projeto aberto no app ("/": o Compartilhado). */
  open: string
  shared: ProjectGitView
  projects: ProjectGitView[]
}

/** Um passo de setup do Explorador: as mesmas operações do vvpost git e do project_git do MCP. */
export type ProjectGitRequest =
  | { op: 'status' | 'init' | 'list' | 'create' | 'clone' | 'link' | 'unlink'; project?: string; pasta?: string; repo?: string; name?: string; owner?: string; private?: boolean; query?: string }
  | { op: 'setup'; format: 'unico' | 'central' | 'separados' | 'hibrido'; projects?: string[]; base?: string }
  | { op: 'new'; name: string; git?: string; pasta?: string }

/** O que "Converter para fluxos" faria ou fez (vvpost migrate). */
/** Um schema compartilhado do catálogo, como está no arquivo. */
export interface SharedSchemaSource {
  name: string
  /** Caminho relativo ao workspace ("../schemas/..." para o do Compartilhado). */
  file: string
  schema: Record<string, unknown>
  /** "<conector>/<endpoint>" (ou "...#<exemplo>") de cada uso. */
  uses: string[]
  /** De onde vem, quando é só de leitura aqui. */
  readOnly?: string
  version: string | null
}

export interface ObkMigrationResult {
  /** Os arquivos trocados (ou que a prévia trocaria): o JSON de antes e o .obk. */
  converted: { from: string; to: string }[]
  /** Os que ficam em JSON, com o motivo. */
  skipped: { file: string; reason: string }[]
}

export interface ProjectMigration {
  /** Conectores convertidos (ou que a prévia converteria). */
  converted: string[]
  /** Schemas repetidos que viram compartilhados (schemas/), com quantas cópias cada um substitui. */
  schemas?: { name: string; uses: number }[]
  /** Os que ficam no formato antigo, com o motivo. */
  skipped: { id: string; reason: string }[]
  changes: { path: string; action: 'create' | 'update' | 'delete' }[]
  errors: string[]
}

export type ProjectTemplateId = 'empty' | 'rest-api'

/** Modelo de projeto novo: o que ele cria, para a pessoa saber antes de escolher a pasta. */
export interface ProjectTemplate {
  id: ProjectTemplateId
  name: string
  description: string
  /** Caminhos que o modelo grava, relativos à pasta do projeto. */
  files: string[]
}

/** O projeto de demonstração aberto pela tela inicial. */
export interface DemoProjectOpened {
  dir: string
  /** false: a cópia de antes foi reaberta como estava. */
  created: boolean
  /** started/running: a API de mentira responde na 4010; busy: outra coisa ocupa a porta. */
  api: 'started' | 'running' | 'busy'
  state: WorkspaceState
}

export interface WorkspaceState {
  /** Pasta do workspace: a raiz do repositório quando há um. */
  dir: string
  isRepo: boolean
  /** null com HEAD destacado ou fora de um repositório. */
  branch: string | null
  /** Hash curto do HEAD; null num repositório sem commits. */
  head: string | null
  upstream: string | null
  ahead: number
  behind: number
  changes: GitChange[]
  branches: GitBranch[]
  remotes: string[]
  missingSecrets: MissingSecret[]
  unredacted: UnredactedSecrets[]
  /** O arquivo local de segredos está versionado no Git: os valores já vazaram para o histórico. */
  secretsFileTracked: boolean
  /** Operação parada no meio esperando o usuário (merge com conflitos, rebase feito no terminal...). */
  operation: GitOperation | null
}

export type GitOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert'

/** Um repositório que o painel Git pode mostrar: a raiz do workspace ou um Git dentro dela. */
export interface GitRepoChoice {
  dir: string
  label: string
  branch: string | null
}

/** Arquivo em conflito com as versões de cada lado; null quando aquele lado apagou o arquivo. */
export interface ConflictFile {
  path: string
  /** Ancestral comum. */
  base: string | null
  /** Branch local (HEAD). */
  ours: string | null
  /** O que veio do remoto. */
  theirs: string | null
  /** Arquivo no disco, com os marcadores de conflito; null se não existe no disco. */
  working: string | null
  /** Arquivo grande ou binário demais para resolver no app. */
  tooLarge?: boolean
}

/** Como resolver um arquivo em conflito: um lado inteiro, ou o texto final. */
export type ConflictResolution = { use: 'ours' | 'theirs' } | { content: string }

/** Operações do Git voltam como valor: o IPC perde o tipo de exceções. */
/** Arquivo de dados lido para a execução orientada a dados (ScenarioRunInput.data). */
export interface DataFile {
  name: string
  /** Caminho relativo à pasta do projeto, quando o arquivo está nela: é o que um perfil guarda em data. */
  path?: string
  columns: string[]
  rows: Record<string, string>[]
}

/** Um perfil de .vvpost/profiles.json como a tela de Testes mostra: o perfil e o que está errado nele. */
export interface ProfileView {
  profile: ExecutionProfile
  /** Quantos testes ele escolhe em cada ambiente; ausente quando não monta um plano. */
  tests?: { scenarios: number; flows: number; excluded: number }
  errors: string[]
  warnings: string[]
}

/** Um achado do lint (docs/lint.md), como o painel do Catálogo mostra. */
export interface LintFindingView {
  code: string
  message: string
  severity: 'error' | 'warn' | 'info' | 'hint'
  file: string
  line?: number
  label?: string
  hint?: string
  format: 'vvpost' | 'oas3'
  target?:
    | { kind: 'connector'; connectorId: string }
    | { kind: 'endpoint'; connectorId: string; endpointId: string }
    | { kind: 'scenario'; connectorId: string; endpointId: string; scenarioId: string }
    | { kind: 'environment'; environmentId: string; variable?: string }
    | { kind: 'flow'; flowId: string; file: string }
    | { kind: 'doc'; file: string; line?: number }
}

export interface LintReport {
  findings: LintFindingView[]
  summary: { error: number; warn: number; info: number; hint: number }
  /** Arquivo do ruleset do time; ausente: o vvpost:recommended. */
  ruleset?: string
  issues: string[]
  /** Achados de diagrama que o VVPost corrige sozinho (fixDiagrams). */
  fixable: number
}

/** Correções de diagramas de arquitetura, por arquivo (lint/architecture.ts). */
export interface DiagramFixReport {
  files: { file: string; fixes: { code: string; message: string; line?: number }[]; removed: string[]; added: string[] }[]
  total: number
}

export type WorkspaceResult<T = WorkspaceState> = { ok: true; value: T } | { ok: false; message: string }

export interface GitCommitOutcome {
  state: WorkspaceState
  /** Hash curto do commit criado; null quando, redigidos os segredos, não sobrou mudança. */
  commit: string | null
  /** Ambientes que tiveram segredos movidos para o cofre local antes do commit. */
  redacted: UnredactedSecrets[]
  /** Caminhos commitados (inclui o .gitignore quando a proteção do arquivo de segredos foi acrescentada). */
  committed: string[]
}

export interface FileDiff {
  path: string
  /** Versão no HEAD; null em arquivo novo. */
  before: string | null
  /** Versão que vai para o commit (working tree com segredos redigidos); null em arquivo apagado. */
  after: string | null
  /** O arquivo é grande ou binário demais para comparar. */
  tooLarge?: boolean
}

export type GitSyncAction = 'fetch' | 'pull' | 'push'

/** Fluxo do Flow Studio, como no arquivo *.flow.vvpost.json. */
export type { PayloadFormField } from '@vvpost/schemas'
export type { Connector, Flow, FlowCase, FlowNode, FlowEdge, FlowRequest, FlowCondition, FlowPlugin, FlowWebhook, PluginField }

/** API exposta ao renderer via contextBridge, em `window.vvpost`. */
export interface VvpostApi {
  /** Idioma da interface desta janela (pt-BR ou en), resolvido pelo main antes de abrir. */
  readonly locale: string
  /** A escolha de idioma das Configurações: um idioma ou seguir o sistema. */
  getLocalePreference(): Promise<LocalePreference>
  /** Grava a escolha e recarrega a janela no idioma novo. */
  setLocalePreference(pref: LocalePreference): Promise<void>
  getResourceUsage(): Promise<ResourceUsage>
  /** Sinaliza o primeiro paint ao benchmark. Não faz nada fora do modo bench. */
  reportFirstPaint(): void
  /** Evento do teste com usuários. Não faz nada fora do modo de estudo. */
  trackUx(type: string, data?: Record<string, string | number | boolean | undefined>): void
  /** O modo de estudo está gravando (a status bar avisa o participante). */
  getUxStudyStatus(): Promise<boolean>
  /** Dispara a requisição pelo dispatcher do main process e grava no histórico. */
  sendRequest(input: HttpRequestInput): Promise<HttpResult>
  cancelRequest(id: string): Promise<void>
  /** O fluxo script → requisição → script que roda por trás de uma requisição com scripts ("Ver como fluxo"). */
  requestScriptFlow(input: HttpRequestInput): Promise<WorkspaceResult<Flow>>
  listHistory(query?: HistoryQuery): Promise<HistoryRunSummary[]>
  getHistoryRun(id: number): Promise<HistoryRunDetail | null>
  deleteHistoryRun(id: number): Promise<void>
  clearHistory(): Promise<void>
  /** Refaz uma requisição do histórico pelo modelo dela (re-resolve {{VAR}} e a auth). */
  replayHistory(exchangeId: number): Promise<HistoryReplayResult>
  getHistorySettings(): Promise<HistorySettings>
  setHistorySettings(settings: HistorySettings): Promise<HistorySettings>
  getHistoryStats(): Promise<HistoryStats>
  /**
   * Histórico comparado: a execução contra a referência (`baselineId` ou a anterior da mesma seleção),
   * com regressões, corrigidos, mais lentos, instáveis, novos e removidos. null: sem resultados por teste.
   */
  compareHistoryRuns(runId: number, baselineId?: number): Promise<HistoryRunComparison | null>
  /** As execuções que dá para usar como referência de `runId` (as da mesma seleção primeiro). */
  listComparableRuns(runId: number): Promise<HistoryRunSummary[]>
  /** A linha do tempo de cada teste (chave com ambiente): as últimas execuções, a mais antiga primeiro. */
  getTestTimeline(keys: string[], limit?: number): Promise<Record<string, HistoryTimelinePoint[]>>
  /** Os perfis que aparecem no histórico (o filtro por perfil). */
  listHistoryProfiles(): Promise<string[]>
  /** As origens de plugin do Histórico (contributes.pages[].history), para o filtro. */
  listHistoryOrigins(): Promise<HistoryOriginInfo[]>
  /** Busca as execuções novas nos plugins com history ("history.runs") e grava no Histórico; force ignora o intervalo. */
  syncHistoryOrigins(environmentId?: string, force?: boolean): Promise<HistoryOriginSync>
  /** A história de um endpoint: as execuções do Histórico que passaram por ele e o que os plugins contam ("history.endpoint"). */
  getEndpointHistory(input: { connectorId: string; endpointId: string; environmentId?: string }): Promise<WorkspaceResult<EndpointHistory>>
  /**
   * Exportar relatório: o resultado da tela de Testes (`run`) ou uma execução do Histórico
   * (`historyId`) em HTML, Markdown, JUnit, JSON ou PDF, pelo mesmo motor do vvpost run. O main
   * passa tudo pelo Secret Sanitizer e pela máscara de PII e pergunta onde salvar.
   */
  exportRunReport(source: RunReportSource, format: RunReportExportFormat): Promise<DocsSaveResult>
  /**
   * Escolhe arquivos (Postman, pacotes do VVPost, OpenAPI, Insomnia, Bruno, HAR, WSDL) ou, com
   * `folder`, a pasta de uma coleção do Bruno, e converte, sem gravar. O destino padrão é o
   * workspace aberto; `null` se o usuário cancelar.
   */
  previewPostmanImport(options?: { folder?: boolean }): Promise<PostmanImportPreview | null>
  /** Reaplica os ajustes da revisão e devolve a nova prévia. */
  planPostmanImport(previewId: string, input: ImportPlanInput): Promise<PostmanImportPreview>
  /** Pergunta outra pasta de destino; `null` se o usuário cancelar. */
  choosePostmanImportTarget(previewId: string, input: ImportPlanInput): Promise<PostmanImportPreview | null>
  /** Grava no destino (pergunta a pasta se ainda não houver uma), tudo ou nada. */
  writePostmanImport(previewId: string, input: ImportPlanInput): Promise<PostmanWriteResult>
  /** Baixa uma spec OpenAPI/Swagger (ou outro arquivo de import) pela URL e abre a revisão. */
  previewUrlImport(url: string): Promise<PostmanImportPreview>
  /** Lê de novo a spec de onde o conector (ou o raiz dele) foi importado e abre a revisão da reimportação. */
  previewSpecReimport(connectorId: string): Promise<PostmanImportPreview>
  /** Conectores, endpoints, ambientes e fluxos do projeto aberto; null sem workspace. */
  getExportOptions(): Promise<ExportOptions | null>
  /** Monta o pacote sem gravar: o que vai e os avisos (ou por que seria recusado). */
  previewExport(selection: ExportSelection): Promise<ExportPreview>
  /** Pergunta onde salvar e grava o pacote .vvpost.bundle.json. */
  saveExport(selection: ExportSelection, meta: { name?: string; description?: string }): Promise<ExportSaveResult>
  /** Monta o .zip do projeto aberto ou do workspace inteiro sem gravar: o que vai e os avisos. */
  previewArchiveExport(scope: ArchiveKind): Promise<ArchiveExportPreview>
  /** Pergunta onde salvar e grava o .vvpost.zip. */
  saveArchiveExport(scope: ArchiveKind, meta: { name?: string }): Promise<ArchiveExportSaveResult>
  /** Escolhe um .zip do VVPost e lê, sem gravar; null se o usuário cancelar. */
  previewArchiveImport(): Promise<ArchiveImportPreview | null>
  /** Grava o zip: como workspace novo (pergunta a pasta vazia e abre) ou como projeto do workspace aberto. */
  writeArchiveImport(previewId: string, choice: ArchiveImportChoice): Promise<ArchiveImportResult>
  /** Pergunta onde salvar e grava o corpo da resposta (Salvar resposta em arquivo). */
  saveResponse(input: ResponseSaveInput): Promise<ResponseSaveResult>
  /** Escolhe um arquivo (corpo binário, campo de arquivo do multipart, CA); null se cancelar. */
  pickFile(purpose: 'body' | 'ca'): Promise<string | null>
  /** Escolhe e lê um arquivo de dados (CSV ou JSON) para os cenários rodarem uma vez por linha; null se cancelar. */
  pickDataFile(): Promise<WorkspaceResult<DataFile> | null>
  getHttpSettings(): Promise<HttpSettings>
  setHttpSettings(settings: HttpSettingsInput): Promise<HttpSettings>
  listCookies(): Promise<CookieEntry[]>
  /** Cria ou troca um cookie (mesmo nome, domínio e caminho) e devolve a lista. */
  setCookie(cookie: CookieInput): Promise<CookieEntry[]>
  /** Apaga por domínio, nome e caminho (sem filtro: todos) e devolve a lista. */
  deleteCookies(filter?: { domain?: string; name?: string; path?: string }): Promise<CookieEntry[]>
  /**
   * Grava um valor como variável do ambiente ("Use as variable" do DataPicker). Nomes sensíveis e
   * variáveis já secretas vão para o vault local, fora do Git.
   */
  setEnvironmentVariable(input: {
    environmentId: string
    name: string
    value: string | number | boolean
  }): Promise<WorkspaceResult<{ file: string; secret: boolean }>>
  /** Último workspace aberto, ou null. Recarrega o status do Git. */
  getWorkspace(): Promise<WorkspaceResult<WorkspaceState | null>>
  /** Pasta e branch do workspace aberto, sem carregar o módulo do Git. null sem workspace. */
  getWorkspaceInfo(): Promise<WorkspaceInfo | null>
  /** Abre outro projeto do mesmo workspace (null: o Compartilhado, na raiz). */
  switchProject(id: string | null): Promise<WorkspaceResult<WorkspaceInfo | null>>
  /** Cria um projeto no workspace aberto e já abre nele. */
  createWorkspaceProject(input: { name: string; description?: string }): Promise<WorkspaceResult<WorkspaceInfo | null>>
  /** O Git dos projetos e o conector Git (docs/git-workspace.md): status, init, clone, create, link, setup e projeto novo. */
  projectGit(input: ProjectGitRequest): Promise<WorkspaceResult<unknown>>
  /** O grupo Código do Explorador: uma pasta da árvore do código do projeto aberto (sem o que o .gitignore ignora). */
  codeFiles(input: { op: 'list'; dir?: string }): Promise<WorkspaceResult<CodeListing>>
  /** Um arquivo do código para a aba (texto e versão; binário ou grande demais, só o tamanho). */
  codeFiles(input: { op: 'read'; file: string }): Promise<WorkspaceResult<CodeFile>>
  /** Grava um arquivo do código: com version, só se o disco não mudou; sem, cria (e não sobrescreve). */
  codeFiles(input: { op: 'write'; file: string; text: string; version?: string }): Promise<WorkspaceResult<{ file: string; version: string }>>
  /** A conta do GitHub no VVPost (docs/git-workspace.md): estado, entrar pelo código (device flow) ou por token, sair. */
  githubAccount(input: GitHubAccountRequest): Promise<WorkspaceResult<GitHubAccountView>>
  /** Os arquivos com mudança não commitada: os da pasta do projeto (relativos a ela) e os da pasta do código (relativos a ela). */
  codeFiles(input: { op: 'changes' }): Promise<WorkspaceResult<CodeChanges>>
  /** Converte os conectores do formato antigo em fluxos; com dryRun, só mostra o que mudaria. */
  migrateProject(dryRun: boolean): Promise<WorkspaceResult<ProjectMigration | null>>
  /** "Converter para .obk" (vvpost migrate --obk): com dryRun, só a prévia. */
  migrateProjectObk(dryRun: boolean): Promise<WorkspaceResult<ObkMigrationResult>>
  /** Estado dos segredos por ambiente, sem valores. null sem workspace. */
  getSecretInventory(): Promise<WorkspaceResult<SecretInventory | null>>
  /** Campos marcados com x-sensitive e o .vvpost/privacy.json. null sem workspace. */
  getSensitiveInventory(): Promise<WorkspaceResult<SensitiveInventory | null>>
  /** Grava no .vvpost/privacy.json da pasta aberta e devolve o estado novo. */
  setPrivacy(change: PrivacyChange): Promise<WorkspaceResult<SensitiveInventory | null>>
  /** Abre o seletor de pasta. Resultado null se o usuário cancelar. */
  openWorkspace(): Promise<WorkspaceResult<WorkspaceState | null>>
  /** Pergunta a pasta onde clonar e clona `url` numa subpasta com o nome do repositório. */
  cloneWorkspace(url: string): Promise<WorkspaceResult<WorkspaceState | null>>
  /** `git init` no workspace aberto. */
  initWorkspace(): Promise<WorkspaceResult>
  listProjectTemplates(): Promise<ProjectTemplate[]>
  /**
   * Pergunta a pasta (vazia) do projeto novo, grava o modelo, abre como workspace e, com `git`,
   * inicia o repositório. null se o usuário cancelar.
   */
  createProject(input: {
    template: ProjectTemplateId
    git: boolean
    /** Formato do workspace (assistente): o Git da raiz e o de cada projeto (docs/git-workspace.md). */
    format?: 'unico' | 'central' | 'separados' | 'hibrido'
    /** Projetos a criar já no formato. */
    projects?: string[]
    /** Começar de um repositório do VVPost que já existe (dono/nome) no lugar do modelo. */
    base?: string
    /** estender (padrão): o clone vira o Compartilhado e os projetos herdam; editar: só o clone. */
    baseMode?: 'estender' | 'editar'
  }): Promise<WorkspaceResult<WorkspaceState | null>>
  /**
   * Abre o projeto de demonstração que vem com o app (cópia em Documentos/VVPost, reaberta se já
   * existe), com o segredo de Development preenchido e a API de mentira na porta 4010.
   */
  openDemoProject(): Promise<WorkspaceResult<DemoProjectOpened>>
  /** Diff do arquivo entre o HEAD e o que vai para o commit. */
  diffFile(path: string): Promise<WorkspaceResult<FileDiff>>
  /** Grava valores de segredo no arquivo local (fora do Git). Os valores nunca voltam ao renderer. */
  saveSecrets(values: { environmentId: string; variable: string; value: string }[]): Promise<WorkspaceResult>
  /** Troca o valor de um segredo já configurado no vault local (só variáveis com isSecret). */
  replaceSecret(value: { environmentId: string; variable: string; value: string }): Promise<WorkspaceResult>
  /**
   * Gera o valor de um segredo que o próprio projeto define e grava no cofre local, com as mesmas regras do
   * `vvpost secrets gen`. O valor nunca volta ao renderer; a chave pública de um par, sim.
   */
  generateSecret(input: GenerateSecretInput): Promise<WorkspaceResult<GeneratedSecretInfo>>
  /** Redige segredos dos ambientes escolhidos e commita só esses caminhos. */
  commit(message: string, paths: string[]): Promise<WorkspaceResult<GitCommitOutcome>>
  checkoutBranch(name: string): Promise<WorkspaceResult>
  /** Junta a branch na atual só por fast-forward (a entrega aprovada vai para a principal sem trocar de branch). */
  fastForwardBranch(name: string): Promise<WorkspaceResult>
  createBranch(name: string): Promise<WorkspaceResult>
  /** Pull faz fast-forward ou merge; com conflito, o estado volta com operation 'merge'. */
  sync(action: GitSyncAction): Promise<WorkspaceResult>
  /** As versões do arquivo em conflito, para resolver no app. */
  readConflict(path: string): Promise<WorkspaceResult<ConflictFile>>
  /** Grava a resolução (ambientes saem redigidos) e marca o arquivo como resolvido. */
  resolveConflict(path: string, resolution: ConflictResolution): Promise<WorkspaceResult>
  /** Commit de merge, depois de todos os conflitos resolvidos. */
  finishMerge(): Promise<WorkspaceResult<{ state: WorkspaceState; commit: string }>>
  /** Desfaz o merge em andamento e volta ao estado de antes do pull. */
  abortMerge(): Promise<WorkspaceResult>
  /** O estado do repositório que o painel Git mostra: a raiz do workspace ou um Git dentro dela. */
  gitPanelState(): Promise<WorkspaceResult<WorkspaceState | null>>
  /** A raiz do workspace e os Gits dentro dela (projetos, a pasta de um job), para o painel Git trocar entre eles. */
  gitPanelRepos(): Promise<WorkspaceResult<{ current: string; repos: GitRepoChoice[] }>>
  /** Troca o repositório do painel Git (null volta à raiz do workspace); devolve o estado dele. */
  selectGitPanelRepo(dir: string | null): Promise<WorkspaceResult<WorkspaceState | null>>
  /** Instala o hook de pre-commit com o leak guard (vvpost guard), para commits feitos fora do app. */
  installCommitHook(): Promise<WorkspaceResult<{ file: string; status: 'installed' | 'updated' | 'unchanged' }>>
  /** Conectores e ambientes do workspace aberto, relidos do disco. null sem workspace aberto. */
  getConnectorCatalog(): Promise<WorkspaceResult<ConnectorCatalog | null>>
  /** Descarta os tokens em memória do conector (o que define a auth), ou de todos. */
  clearAuthCache(connectorId?: string): Promise<void>
  /** Roda os cenários de teste em lote pelo dispatcher e pela auth headless. */
  runScenarios(input: ScenarioRunInput): Promise<ScenarioRunReport>
  cancelScenarios(runId: string): Promise<void>
  /** Fluxos (*.flow.vvpost.json) do workspace aberto, relidos do disco. null sem workspace. */
  listFlows(): Promise<WorkspaceResult<FlowCatalog | null>>
  /** Perfis de execução do projeto (.vvpost/profiles.json); lista vazia sem o arquivo. */
  listProfiles(): Promise<WorkspaceResult<ProfileView[]>>
  /** Grava o perfil (troca o de mesmo id ou acrescenta) e devolve a lista nova. */
  saveProfile(profile: ExecutionProfile): Promise<WorkspaceResult<ProfileView[]>>
  /** A massa de um perfil: CSV ou JSON pelo caminho relativo à pasta do projeto. */
  readProfileData(path: string): Promise<WorkspaceResult<DataFile>>
  /**
   * Valida e grava o fluxo. Sem `file`, cria flows/<id>.flow.vvpost.json (recusa se o
   * id já existe em outro arquivo); com `file`, regrava esse arquivo.
   */
  /** expected: a versão de quando o fluxo abriu (listFlows); outra no disco recusa sem gravar. */
  saveFlow(flow: Flow, file?: string, expected?: string | null): Promise<WorkspaceResult<{ file: string; version?: string | null }>>
  /** Roda o fluxo no main process; o progresso chega por `onFlowEvent`. */
  runFlow(input: FlowRunInput): Promise<FlowRunReport>
  cancelFlow(runId: string): Promise<void>
  /** Assina os eventos de execução de fluxos; devolve a função que cancela a assinatura. */
  onFlowEvent(listener: (event: FlowRunEvent) => void): () => void
  getIdentity(): Promise<IdentityState>
  setLocalProfile(input: { displayName: string }): Promise<WorkspaceResult<IdentityState>>
  /** Só com o módulo Enterprise (`enterprise` não nulo); sem ele, responde com erro. */
  signIn(): Promise<WorkspaceResult<IdentityState>>
  signOut(): Promise<WorkspaceResult<IdentityState>>
  switchOrganization(id: string): Promise<WorkspaceResult<IdentityState>>
  onIdentityChanged(listener: (state: IdentityState) => void): () => void
  /** Assina as mudanças de arquivos do workspace no disco; devolve a função que cancela a assinatura. */
  onWorkspaceFilesChanged(listener: (change: WorkspaceFilesChange) => void): () => void
  /** Chamadas do agente pelo MCP neste workspace, ao vivo (servidor do app ou stdio). */
  onMcpActivity(listener: (events: McpActivityEvent[]) => void): () => void
  /** Assina os problemas que uma gravação do app deixou (uma linha por problema). */
  onWriteProblems(listener: (problems: string[]) => void): () => void
  /** Assina os fluxos e conectores editados fora do VVPost, com o que o vvpost validate reprova em cada um. */
  onExternalEdits(listener: (edits: ExternalEditNotice[]) => void): () => void
  /** Catálogo com hierarquia e documentação viva, relido do disco. null sem workspace aberto. */
  getConnectorRegistry(): Promise<WorkspaceResult<ConnectorRegistry | null>>
  /** Lint do projeto com o ruleset do time (ou o vvpost:recommended). null sem workspace aberto. */
  lintWorkspace(): Promise<WorkspaceResult<LintReport | null>>
  /** Corrige os diagramas de arquitetura que divergem do catálogo; sem apply, só o plano. */
  fixDiagrams(apply: boolean): Promise<WorkspaceResult<DiagramFixReport | null>>
  /** Bases dos outros projetos ("<projeto>:<id>") para o conector de um nó; vazio fora de um projeto. */
  getProjectBases(): Promise<WorkspaceResult<CatalogConnector[]>>
  /** O que a IA mudou pelo MCP e espera a revisão do usuário (auth e destino de conectores, código de fluxos). */
  listAiReview(): Promise<WorkspaceResult<AiReviewItem[]>>
  /** Confirma a revisão: sem `keys`, de todos. Devolve as chaves confirmadas. */
  approveAiReview(keys?: string[]): Promise<WorkspaceResult<string[]>>
  /** O que mudou no arquivo de uma alteração da IA desde a última revisão (aviso de revisão do app). */
  diffAiReview(key: string): Promise<WorkspaceResult<AiReviewDiff | null>>
  /** O conector como está no arquivo (sem herança aplicada), para editar no app. */
  readConnector(connectorId: string): Promise<WorkspaceResult<ConnectorSource>>
  /** Um schema compartilhado (schemas/<nome>.schema.obk) e os endpoints que o citam, para o editor de campos. */
  readSharedSchema(name: string): Promise<WorkspaceResult<SharedSchemaSource>>
  /** Grava o schema compartilhado; expected é a versão de readSharedSchema (outra no disco recusa). */
  saveSharedSchema(name: string, schema: Record<string, unknown>, expected?: string | null): Promise<WorkspaceResult<{ file: string; version: string | null }>>
  /**
   * Valida e grava o conector. Sem `file`, cria connectors/<id>.connector.vvpost.json;
   * com `file`, regrava esse arquivo. Recusa id repetido e credencial literal.
   */
  /** expected: a versão de readConnector; outra no disco recusa sem gravar. */
  saveConnector(connector: Connector, file?: string, expected?: string | null): Promise<WorkspaceResult<{ file: string; version?: string | null }>>
  /** Confere um corpo JSON com o bodySchema do endpoint (variáveis {{VAR}} inteiras são aceitas). */
  validateEndpointBody(connectorId: string, endpointId: string, body: string): Promise<BodyValidation>
  /** Documentação rica de um nível da hierarquia (projeto, conector, endpoint ou request), sem valores de segredo. */
  generateDocs(scope: DocScope, lang?: string): Promise<WorkspaceResult<GeneratedDocs>>
  /**
   * Gera de novo no main e grava o .md onde o usuário escolher. No escopo do projeto, `generated`
   * grava a referência gerada mesmo quando há documento do projeto. `lang`: o idioma (as traduções
   * de cada página; o nome sugerido ganha o sufixo).
   */
  saveDocsMarkdown(scope: DocScope, generated?: boolean, lang?: string): Promise<DocsSaveResult>
  /**
   * Imprime o HTML da visualização em PDF (conferido contra os segredos do workspace), no formato
   * do modelo do projeto; `cover`: com a capa do modelo (o documento do projeto). `lang`: o idioma
   * do HTML, que dá o sufixo do nome sugerido (documentacao.en.pdf).
   */
  saveDocsPdf(title: string, html: string, cover?: boolean, lang?: string): Promise<DocsSaveResult>
  /** Modelo e documento-fonte do projeto, para o editor de documentação. */
  docsProject(): Promise<WorkspaceResult<DocsProjectState>>
  /** A aba Backend da Documentação: cobertura, contrato e o sync pendente (sem gravar). */
  backendOverview(): Promise<WorkspaceResult<BackendOverview>>
  /** Grava o contrato do backend como o `vvpost backend init|sync|migrate`. */
  backendApply(action: 'init' | 'sync' | 'migrate'): Promise<WorkspaceResult<BackendApplyResult>>
  /** Escolhe uma AsyncAPI e a põe no contrato como objetos declared; null quando a pessoa cancela. */
  backendImportAsyncApi(): Promise<WorkspaceResult<ContractImportResult | null>>
  /** O `vvpost docs asyncapi`: grava o AsyncAPI da mensageria do código onde a pessoa escolher; null quando cancela. */
  backendExportAsyncApi(): Promise<WorkspaceResult<{ file: string; channels: number } | null>>
  /** O `vvpost sync --code`: o que o código mudou desde o último sync; com apply, troca nas páginas o nome que mudou. */
  syncCode(apply: boolean): Promise<WorkspaceResult<CodeSyncResult>>
  /** O `vvpost sync --done`: a documentação em dia; a próxima comparação parte do commit de agora. */
  markCodeSynced(): Promise<WorkspaceResult<{ commit: string; file: string }>>
  /** Grava o vvpost.docs.json e o documento-fonte (recusa valor de segredo e caminho fora do workspace). */
  saveDocsProject(draft: DocsDraft): Promise<WorkspaceResult<{ files: string[] }>>
  /** Monta o documento do projeto a partir do rascunho do editor, sem gravar nada. */
  compileDocs(draft: DocsDraft): Promise<WorkspaceResult<DocsCompileResult>>
  /** Rascunho que um modelo de documentação dá ao projeto, mantendo título, organização, logo e fonte. */
  applyDocsTemplate(id: string, current: DocsConfig): Promise<WorkspaceResult<DocsDraft>>
  /** Grava o documento como modelo próprio (recusa valor de segredo). */
  saveDocsTemplate(input: DocsTemplateInput): Promise<WorkspaceResult<DocTemplateSummary>>
  /** Um diagrama .mmd do workspace, para o editor de diagramas. */
  readDiagram(file: string): Promise<WorkspaceResult<string>>
  /** Grava o diagrama onde ele vive (bloco ```mermaid de um Markdown ou .mmd), se nada mudou desde a abertura. */
  saveDiagram(input: DiagramSaveInput): Promise<WorkspaceResult<{ file: string; line?: number }>>
  /** Ícones e blocos que os plugins ligados trazem para o editor de diagramas. */
  diagramCatalog(): Promise<WorkspaceResult<DiagramCatalog>>
  /** Documentos .md e diagramas .mmd do workspace (o explorador), e o documento do projeto. */
  logControl(input: import('./live-logs').LogCommand): Promise<WorkspaceResult<import('./live-logs').LogView>>
  artifact(input: ArtifactInput): Promise<WorkspaceResult<ArtifactView>>
  docsFiles(): Promise<WorkspaceResult<DocsFileList>>
  /** Um arquivo de tokens da marca, já formatado para a aba (tokens, modos, contraste, problemas). */
  readBrandFile(file: string): Promise<WorkspaceResult<BrandFileView>>
  /** O código do frontend conferido contra os tokens (os achados brand-*). */
  brandFindings(): Promise<WorkspaceResult<{ items: BrandItem[]; scanned: number }>>
  /** Grava o arquivo de tokens (JSON válido, sem segredo, sem sobrescrever mudança feita fora desde `previous`). */
  saveBrandFile(input: { file: string; text: string; previous?: string }): Promise<WorkspaceResult<{ file: string }>>
  /** Um documento .md do workspace, para a aba de documento. */
  readMarkdownFile(file: string): Promise<WorkspaceResult<string>>
  /** Quem certificou a página, o endpoint ou o cenário (vvpost certify) e se mudou depois. */
  certification(ref: string): Promise<WorkspaceResult<CertificationView>>
  /** Certifica como está agora, em nome do user.name do Git (remove: volta a ser rascunho). */
  certify(input: { ref: string; remove?: boolean }): Promise<WorkspaceResult<CertificationView>>
  /** Grava um .md do workspace (sem segredo, sem sobrescrever mudança feita fora desde `previous`). */
  saveMarkdownFile(input: MarkdownSaveInput): Promise<WorkspaceResult<{ file: string }>>
  /** Renomeia ou move um documento .md ou diagrama .mmd do workspace (explorador). */
  renameDocsFile(input: { from: string; to: string }): Promise<WorkspaceResult<{ file: string }>>
  /** Exclui um documento .md ou diagrama .mmd do workspace (explorador). */
  deleteDocsFile(file: string): Promise<WorkspaceResult<{ file: string }>>
  /** Cria a tradução de uma página ou diagrama (`pagina.en.md`) com o texto nativo, para traduzir no lugar. */
  translateDocsFile(file: string, lang: string): Promise<WorkspaceResult<{ file: string }>>
  /** Marca a tradução como em dia com a página nativa de agora. */
  markTranslationCurrent(file: string): Promise<WorkspaceResult<{ file: string }>>
  /** Destinos do "Enviar para…" (vvpost.publish.json) e os publicadores disponíveis. */
  publishTargets(): Promise<WorkspaceResult<PublishTargetsState>>
  /** Cria o vvpost.publish.json com um destino de partida. */
  publishInit(provider: string, destination: string): Promise<WorkspaceResult<{ file: string }>>
  /** Login no destino pelo navegador do sistema; devolve a conta. */
  /** credential: o que a pessoa colou, num publicador com session.credential (os de plugins). */
  publishSignIn(targetId: string, credential?: string): Promise<WorkspaceResult<import('@vvpost/core/docs/publish').PublisherSession>>
  publishSignOut(targetId: string): Promise<WorkspaceResult<void>>
  /** Monta o pacote do destino (sem segredos) e devolve a estrutura e os diagramas a desenhar. */
  publishPrepare(targetId: string): Promise<WorkspaceResult<PublishPrepared>>
  /** Plano do publicador com os diagramas já desenhados (SVG); nada muda no destino. */
  publishPlan(id: string, images: { id: string; svg: string }[]): Promise<WorkspaceResult<import('@vvpost/core/docs/publish').PublishPlan>>
  /** Publica o que a pessoa confirmou. */
  publishApply(id: string, approval: import('@vvpost/core/docs/publish').PublishApproval): Promise<WorkspaceResult<PublishApplied>>
  /** PDF da prévia do editor: o HTML compilado no formato do rascunho do modelo, sem gravar. */
  previewDocsPdf(config: DocsConfig, title: string, html: string): Promise<WorkspaceResult<Uint8Array>>
  /** A Página paginada do documento com design: o mesmo HTML que vai para o PDF (estilo, fontes e páginas do design). */
  previewDocsPage(config: DocsConfig, title: string, html: string): Promise<WorkspaceResult<string>>
  /** Estado do Secret Engine (mock local na porta 4460). Não carrega o servidor. */
  getSecretEngine(): Promise<SecretEngineState>
  /** Liga ou desliga o mock de Secret Managers do workspace aberto. */
  setSecretEngine(enabled: boolean): Promise<SecretEngineState>
  /** Troca entre Local Mock e Cloud Proxy (só nesta sessão do app; o arquivo do workspace não muda). Ligado, reinicia. */
  setSecretEngineMode(mode: 'localMock' | 'enterpriseProxy'): Promise<SecretEngineState>
  /** Plugins oficiais e instalados, relidos do disco. Não sobe nenhum worker. */
  listPlugins(): Promise<WorkspaceResult<PluginCatalog>>
  setPluginEnabled(id: string, enabled: boolean): Promise<WorkspaceResult<PluginCatalog>>
  /** As configurações de um plugin (contributes.settings): campos, valores desta máquina e obrigatórias sem valor. */
  pluginSettings(id: string): Promise<WorkspaceResult<PluginSettingsView>>
  /** Muda as configurações; null tira o valor (volta ao default). */
  setPluginSettings(id: string, change: Record<string, string | boolean | null>): Promise<WorkspaceResult<PluginSettingsView>>
  /** Pergunta um arquivo ou uma pasta desta máquina para uma configuração. null se cancelar. */
  pickPluginSettingPath(kind: 'file' | 'folder'): Promise<string | null>
  /** Pergunta a pasta do plugin e mostra o que seria instalado. null se o usuário cancelar. */
  previewPluginInstall(): Promise<WorkspaceResult<PluginInstallPreview | null>>
  /** Pergunta o pacote (.zip, .tgz) e mostra o que seria instalado. null se o usuário cancelar. */
  previewPluginArchive(): Promise<WorkspaceResult<PluginInstallPreview | null>>
  /** Baixa a versão (padrão: a mais nova) do plugin de um registro e mostra o que seria instalado. */
  previewPluginFromRegistry(registryUrl: string, pluginId: string, version?: string): Promise<WorkspaceResult<PluginInstallPreview>>
  /** O que cada registro configurado oferece. */
  browsePluginRegistries(): Promise<WorkspaceResult<PluginRegistryListing[]>>
  addPluginRegistry(url: string): Promise<WorkspaceResult<PluginCatalog>>
  removePluginRegistry(url: string): Promise<WorkspaceResult<PluginCatalog>>
  /** O que cada fonte ligada do catálogo de plugins oferece (a Comunidade primeiro). */
  /** `cached`: só a cópia dos índices em disco, sem rede (a aba abre com ela e depois lê da rede). */
  browsePluginCatalog(options?: { cached?: boolean }): Promise<WorkspaceResult<PluginCatalogListing[]>>
  /** O README do plugin no commit fixado da versão (a recomendada, sem `version`), guardado depois da primeira vez. */
  pluginCatalogReadme(sourceUrl: string, pluginId: string, version?: string): Promise<WorkspaceResult<PluginCatalogReadme>>
  /**
   * Busca o commit que a fonte fixa, monta o plugin, confere o hash do índice e a assinatura do autor e
   * mostra a prévia. As etapas chegam por onPluginCatalogStep.
   */
  previewPluginFromCatalog(sourceUrl: string, pluginId: string, version?: string): Promise<WorkspaceResult<PluginInstallPreview>>
  onPluginCatalogStep(listener: (step: PluginCatalogStep) => void): () => void
  addPluginSource(url: string, name?: string): Promise<WorkspaceResult<PluginCatalog>>
  removePluginSource(url: string): Promise<WorkspaceResult<PluginCatalog>>
  setPluginSourceEnabled(url: string, enabled: boolean): Promise<WorkspaceResult<PluginCatalog>>
  /** Confia numa chave de assinatura de plugins (com um nome para mostrar). */
  trustPluginKey(publicKey: string, name: string): Promise<WorkspaceResult<PluginCatalog>>
  untrustPluginKey(publicKey: string): Promise<WorkspaceResult<PluginCatalog>>
  /** Chama o adapter de um plugin (gRPC, Kafka...) pelo Quick Request; cancela com `cancelRequest(id)`. */
  sendPluginRequest(input: PluginRequestInput): Promise<HttpResult>
  /** As páginas dos plugins ligados (contributes.pages). */
  listPluginPages(): Promise<WorkspaceResult<PluginPageEntry[]>>
  /** O HTML de uma página, lido de dentro da pasta do plugin; a tela põe a CSP e a ponte por cima. */
  pluginPageDocument(pluginId: string, pageId: string): Promise<WorkspaceResult<{ page: PluginPageEntry; html: string }>>
  /** vvpost.request: pelo conector da página, com URL relativa; não vai para o histórico. */
  pluginPageRequest(input: PluginPageRequestInput): Promise<PluginPageResponse>
  /** vvpost.call: pages[id].call(ctx) no processo do plugin. */
  pluginPageCall(input: PluginPageCallInput): Promise<WorkspaceResult<unknown>>
  /** vvpost.repo de uma página: o Git do workspace aberto, pelo conector da página (manifesto com repo). */
  pluginPageRepo(input: PluginPageRepoInput): Promise<WorkspaceResult<unknown>>
  /** vvpost.findings de uma página: os achados do workspace aberto (manifesto com findings). */
  pluginPageFindings(input: PluginPageFindingsInput): Promise<WorkspaceResult<unknown>>
  /** vvpost.containers de uma página: o Compose dela no Docker desta máquina (manifesto com containers). */
  pluginPageContainers(input: PluginPageContainersInput): Promise<WorkspaceResult<unknown>>
  /** vvpost.secrets de uma página: os nomes dos segredos do ambiente, ou o valor de um cifrado para chaves públicas (manifesto com secrets). */
  pluginPageSecrets(input: PluginPageSecretsInput): Promise<WorkspaceResult<unknown>>
  /** A página fechou: cancela o que ela tinha em andamento. */
  closePluginPage(session: string): Promise<void>
  /** As seções das páginas de plugin no Explorador, lidas no ambiente escolhido. */
  pluginExplorer(environmentId?: string): Promise<WorkspaceResult<PluginExplorerSection[]>>
  /** O botão de um item do Explorador: roda action.method no processo do plugin. */
  pluginExplorerAction(input: PluginExplorerActionInput): Promise<WorkspaceResult<PluginNativeOutcome>>
  /** As páginas de plugin com chat (abas do balão do canto). */
  pluginChats(): Promise<WorkspaceResult<PluginChatInfo[]>>
  /** O chat de uma página de plugin: threads, thread, send e action. */
  pluginChat(input: PluginChatInput): Promise<WorkspaceResult<unknown>>
  /** As páginas só leitura dos plugins em Documentos. */
  pluginDocs(environmentId?: string): Promise<WorkspaceResult<PluginDocsSection[]>>
  /** Os itens de plugin no menu de contexto do Explorador. */
  pluginMenus(): Promise<WorkspaceResult<PluginMenuInfo[]>>
  /** Os itens dos plugins na barra de status. */
  pluginStatus(environmentId?: string): Promise<WorkspaceResult<PluginStatusItem[]>>
  /** Roda o item de plugin escolhido no menu de contexto. */
  pluginMenuRun(input: PluginMenuInput): Promise<WorkspaceResult<PluginNativeOutcome>>
  /** As revisões que plugins abriram no workspace aberto (review na resposta), para o painel Git. */
  pluginReviews(): Promise<WorkspaceResult<PluginReview[]>>
  /** O diff de um arquivo da revisão: a base e a proposta. */
  pluginReviewDiff(id: string, path: string): Promise<WorkspaceResult<FileDiff>>
  /** Uma ação da revisão (aprovar, pedir mudança...): review.action no processo do plugin; a revisão fecha depois. */
  pluginReviewAction(input: PluginReviewActionInput): Promise<WorkspaceResult<PluginNativeOutcome>>
  /** Fecha a revisão sem decidir: a ref escondida some. */
  pluginReviewClose(id: string): Promise<WorkspaceResult<null>>
  /** Copia o plugin pré-visualizado para a pasta de plugins do usuário; trustKey passa a confiar na chave que o assinou. */
  installPlugin(previewId: string, options?: { trustKey?: boolean }): Promise<WorkspaceResult<PluginCatalog>>
  /** Apaga um plugin instalado pelo usuário. */
  removePlugin(id: string): Promise<WorkspaceResult<PluginCatalog>>
  /**
   * Baixa e instala o driver oficial do banco (postgres...), conferido pelo SHA-256 fixado no app
   * (docs/databases.md). `installed: false` quando a versão já estava instalada.
   */
  installDatabaseDriver(engine: string): Promise<WorkspaceResult<DatabaseDriverInstalled>>
  /** Instala o driver de uma pasta escolhida pela pessoa (sem rede). null: cancelou. */
  installDatabaseDriverFrom(engine: string): Promise<WorkspaceResult<DatabaseDriverInstalled | null>>
  /**
   * Pergunta onde salvar e grava o resultado inteiro da consulta, lido do banco aos poucos (sem o limite
   * de linhas; só consulta que lê). null: a pessoa cancelou a escolha do arquivo. Para com cancelRequest(id).
   */
  exportDatabaseQuery(input: DatabaseExportInput): Promise<WorkspaceResult<DatabaseExportResult | null>>
  /**
   * Lê as tabelas, colunas e chaves do banco do conector e guarda em databases/<conector>.schema.json,
   * para o {{> schema}} da documentação. changed: false quando o schema não mudou (o arquivo fica igual).
   */
  refreshDatabaseSchema(input: { adapter: string; connectorId: string; environmentId?: string }): Promise<WorkspaceResult<{ file: string; tables: number; changed: boolean }>>
  /** As linhas já gravadas de cada exportação em andamento. */
  onDatabaseExportProgress(listener: (progress: { id: string; rows: number }) => void): () => void
  /** Abre um WebSocket, SSE ou Socket.IO com o conector e o ambiente; estados e mensagens chegam por onRealtimeEvents. */
  openRealtime(input: RealtimeOpenInput): Promise<WorkspaceResult<null>>
  /** Envia uma mensagem (WebSocket) ou um evento (Socket.IO) pela conexão aberta. */
  sendRealtime(id: string, message: { data: string; event?: string }): Promise<WorkspaceResult<null>>
  closeRealtime(id: string): Promise<void>
  onRealtimeEvents(listener: (events: RealtimeEvent[]) => void): () => void
  /** Estado do servidor MCP do app (HTTP/SSE em loopback). Não carrega o servidor. */
  /** O índice da busca do workspace aberto: começa a montar em segundo plano na primeira leitura. */
  getSearchIndex(): Promise<SearchIndexState>
  /** Monta de novo (depois de instalar a busca por sentido, por exemplo). */
  rebuildSearchIndex(): Promise<SearchIndexState>
  /** O `vvpost search` / `search_docs`: páginas, catálogo e fatos do código, por relevância. */
  searchDocs(query: string): Promise<WorkspaceResult<AppSearchResult>>
  /** O `vvpost doctor` / `check_readiness`: o que impede cada ambiente de rodar; probe abre a conexão com cada origem. */
  checkReadiness(probe: boolean): Promise<WorkspaceResult<ReadinessReport>>
  getMcpServer(): Promise<McpServerState>
  /** Liga ou desliga o servidor MCP do workspace aberto. */
  setMcpServer(enabled: boolean): Promise<McpServerState>
  /** O modo relay do MCP (o servidor publicado por um túnel, com o pareamento): o estado, com a URL do túnel atual. */
  editorPanel(action:import('./engines').EngineAction):Promise<import('./engines').EnginePanel>
  getMcpRelay(): Promise<McpRelayState>
  /** Ativa (o túnel escolhido; 'auto': o Dev Tunnels com login, senão o Cloudflare) ou desliga o túnel do MCP. */
  setMcpRelay(enabled: boolean, tunnel?: McpRelayTunnel): Promise<McpRelayState>
  /** Aprova ou recusa o pedido de acesso do chat (o unlock) com este código. */
  decideMcpRelay(code: string, approve: boolean): Promise<WorkspaceResult<McpRelayState>>
  /** Revoga a chave de um agente pareado (o id da lista), ou todas com 'all'. */
  configureMcpRelayAgent(id: string, name: string, projects: string[], controller: boolean): Promise<WorkspaceResult<McpRelayState>>
  revokeMcpRelayAgent(id: string): Promise<WorkspaceResult<McpRelayState>>
  /** Trocar endereço: token novo no endereço do conector, e todas as chaves de agente revogadas. */
  rotateMcpRelay(): Promise<WorkspaceResult<McpRelayState>>
  /** Ligar o túnel do MCP ao abrir o VVPost. */
  setMcpRelayAutoStart(on: boolean): Promise<WorkspaceResult<McpRelayState>>
  /** Escolhe o túnel do relay (guardado): com o túnel no ar por outro, religa pelo escolhido e o endereço muda. */
  setMcpRelayTunnel(kind: McpRelayTunnel): Promise<WorkspaceResult<McpRelayState>>
  /** Cola o webhook do Slack da campainha (null tira): guarda cifrado e toca o teste. */
  setMcpRelayBell(webhook: string | null): Promise<WorkspaceResult<McpRelayState>>
  /** Testar a campainha: um pedido de teste e um toque no Slack. */
  testMcpRelayBell(): Promise<WorkspaceResult<McpRelayState>>
  /** A campainha pelo GitHub: o PR rascunho da campainha no repositório privado (dono/nome) e o teste comentado nele. */
  setMcpRelayBellGitHub(repo: string): Promise<WorkspaceResult<McpRelayState>>
  /**
   * Escolhe um repositório de código e o liga ao VVPost: o servidor MCP do app nos clientes de IA e a
   * regra do VVPost no CLAUDE.md / AGENTS.md dele. null: a pessoa cancelou.
   */
  connectCodeRepo(clients: McpClientId[]): Promise<ConnectRepoResult | null>
  /** O que a pessoa liberou ao agente (install_plugins): sempre, ou quantas conversas até fechar o app. */
  getAgentGrants(): Promise<AgentGrantsState>
  /** Volta a perguntar: esquece o sempre e as conversas liberadas. */
  resetAgentGrants(): Promise<AgentGrantsState>
  /** Estado do servidor local de webhooks. Não carrega o servidor. */
  /** Estado do mock server (exemplos de resposta dos endpoints). Não carrega o servidor. */
  getMockServer(): Promise<MockServerState>
  /** Liga ou desliga o mock server do workspace aberto (127.0.0.1:4490). */
  setMockServer(enabled: boolean): Promise<MockServerState>
  getWebhookServer(): Promise<WebhookServerState>
  /** Liga ou desliga o servidor de webhooks do workspace aberto. */
  setWebhookServer(enabled: boolean): Promise<WebhookServerState>
  /** Eventos recebidos, do mais novo para o mais antigo, sem headers nem corpo. */
  listWebhookEvents(): Promise<WebhookEventSummary[]>
  /** O evento inteiro (headers e corpo), ou null se já saiu da memória. */
  getWebhookEvent(id: number): Promise<WebhookEvent | null>
  clearWebhookEvents(): Promise<void>
  /** Manda o evento de novo ao servidor, como chegou (vira um evento novo e dispara de novo). */
  replayWebhookEvent(id: number): Promise<WorkspaceResult<{ id: number | null; status: number }>>
  /** Assina as mudanças da lista de eventos; devolve a função que cancela a assinatura. */
  onWebhookChange(listener: (change: WebhookChangeEvent) => void): () => void
  /** Estado do Dev Tunnel dos webhooks. */
  getWebhookTunnel(): Promise<WebhookTunnelState>
  /** Abre (liga o servidor se preciso) ou fecha o Dev Tunnel; `persistent` escolhe a URL fixa do workspace. */
  setWebhookTunnel(input: { enabled: boolean; persistent?: boolean }): Promise<WebhookTunnelState>
  /** Login por código no devtunnel (Microsoft ou GitHub); o código chega por onWebhookTunnelChange. */
  loginWebhookTunnel(provider: 'microsoft' | 'github'): Promise<WebhookTunnelState>
  /** Baixa o CLI oficial do devtunnel para a pasta do VVPost. */
  installDevtunnel(): Promise<WebhookTunnelState>
  onWebhookTunnelChange(listener: (state: WebhookTunnelState) => void): () => void
  /** Projeto do Control Plane para execuções remotas; null sem VVPost Enterprise com Control Plane. */
  getRemoteRunTarget(): Promise<RemoteRunTarget | null>
  /** Envia o workspace aberto (sem segredos) para a fila dos runners. */
  /** O que vai para o runner, para confirmar antes. Não envia nada. */
  previewRemoteRun(selection: RemoteRunSelection): Promise<WorkspaceResult<RemoteRunPreview>>
  startRemoteRun(selection: RemoteRunSelection): Promise<WorkspaceResult<RemoteRun>>
  /** Eventos depois de `after` e o estado; no fim, o relatório. */
  pollRemoteRun(id: number, after: number): Promise<WorkspaceResult<RemoteRunPoll>>
  cancelRemoteRun(id: number): Promise<WorkspaceResult<RemoteRun>>
  /**
   * Edição do projeto pelos menus (duplicar, renomear, mover, excluir), pela mesma camada
   * em lote do importador e do MCP: tudo ou nada.
   */
  editProject(ops: ProjectEdit[]): Promise<WorkspaceResult<{ changed: string[] }>>
  /** Mostra no explorador de arquivos um caminho do workspace ('' é a pasta) ou a pasta de um plugin. */
  revealInFolder(target: RevealTarget): Promise<WorkspaceResult<null>>
  /** Comando de edição no campo focado. */
  editCommand(command: EditCommand): void
  /** Volta os arquivos ao HEAD (um arquivo novo é apagado). */
  discardChanges(paths: string[]): Promise<WorkspaceResult<WorkspaceState>>
  /**
   * Valor de um segredo do vault local, pedido pelo usuário (menu do Secrets, com confirmação).
   * `copy` grava na área de transferência pelo main e limpa depois de 30 s, sem o valor
   * passar pelo renderer; sem `copy`, devolve o valor para mostrar por alguns segundos.
   */
  revealSecret(environmentId: string, variable: string, copy: boolean): Promise<WorkspaceResult<{ value?: string }>>
}

/** Operações que a interface pode pedir a editProject (as de segredo ficam de fora). */
export type ProjectEdit =
  /** file: onde gravar um conector novo (o banco novo vai para databases/<id>/<id>.connector.vvpost.json). */
  | { op: 'upsertConnector'; connector: Connector; file?: string }
  | { op: 'moveConnector'; id: string; newId?: string; extends?: string | null }
  | { op: 'deleteConnector'; id: string }
  /** folder: a subpasta da consulta de banco nova em databases/<banco>/ (docs/databases.md, Consultas em arquivos .sql). */
  | { op: 'upsertEndpoint'; connectorId: string; endpoint: Endpoint; index?: number; folder?: string }
  | { op: 'moveEndpoint'; connectorId: string; endpointId: string; toConnectorId?: string; newId?: string; index?: number }
  | { op: 'deleteEndpoint'; connectorId: string; endpointId: string }
  | { op: 'upsertScenario'; connectorId: string; endpointId: string; scenario: Scenario }
  | { op: 'deleteScenario'; connectorId: string; endpointId: string; scenarioId: string }
  | { op: 'upsertExample'; connectorId: string; endpointId: string; example: ResponseExample }
  | { op: 'deleteExample'; connectorId: string; endpointId: string; exampleId: string }
  | { op: 'upsertFlow'; flow: Flow }
  | { op: 'deleteFlow'; id: string }
  /**
   * Cria o ambiente ou muda nome, descrição, `protected` e o bloco `database` (as variáveis vão
   * por setVariable). `null` tira o campo do arquivo.
   */
  | {
      op: 'upsertEnvironment'
      environment: { id: string; name: string; description?: string; protected?: boolean | null; database?: EnvironmentDatabase | null }
    }
  | { op: 'deleteEnvironment'; id: string }
  /** Cria ou muda uma variável; com `secret`, o valor vai para o vault local e o arquivo guarda __REQUIRED_SECRET__. */
  | {
      op: 'setVariable'
      environmentId: string
      name: string
      value?: string | number | boolean
      secret?: boolean
      description?: string
      overwrite?: boolean
    }
  | { op: 'deleteVariable'; environmentId: string; name: string }

export const PROJECT_EDIT_OPS: readonly ProjectEdit['op'][] = [
  'upsertConnector',
  'moveConnector',
  'deleteConnector',
  'upsertEndpoint',
  'moveEndpoint',
  'deleteEndpoint',
  'upsertScenario',
  'deleteScenario',
  'upsertExample',
  'deleteExample',
  'upsertFlow',
  'deleteFlow',
  'upsertEnvironment',
  'deleteEnvironment',
  'setVariable',
  'deleteVariable'
]

export type RevealTarget = { workspacePath: string } | { repoPath: string } | { pluginId: string }

export const EDIT_COMMANDS = ['undo', 'redo', 'cut', 'copy', 'paste', 'selectAll'] as const
export type EditCommand = (typeof EDIT_COMMANDS)[number]

/** Execução remota num Execution Runner da organização (módulo Enterprise). */
export type RemoteRunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'canceled' | 'lost'

export interface RemoteRun {
  id: number
  project: string
  status: RemoteRunStatus
  requestedBy: string
  createdAt: string
  finishedAt: string | null
  cancelRequested: boolean
  exitCode: number | null
  error: string | null
}

export interface RemoteRunEvent {
  seq: number
  at: string
  /** status (mudança de estado), log (linhas da saída do CLI) ou progress. */
  kind: string
  data: Record<string, unknown>
}

export interface RemoteRunTarget {
  /** Control Plane e projeto, ex.: cp.contoso.com/payments. */
  source: string
  /** Há sessão SSO para disparar agora. */
  signedIn: boolean
  /** O que fazer quando não há sessão. */
  hint?: string
}

/** Os filtros do CLI no runner (vvpost run --env/--connector/--scenario/--flow). */
export interface RemoteRunSelection {
  environments: string[]
  connectors: string[]
  scenarios: string[]
  flows: string[]
}

/**
 * Antes de enviar a um runner: destino, projeto, ambientes, conectores e o contexto
 * de segredos. Só nomes: os valores nunca saem do vault local, e no runner vêm do broker.
 */
export interface RemoteRunPreview {
  /** Control Plane e projeto, ex.: cp.contoso.com/payments. */
  source: string
  /** A pasta do workspace que vai, pelo nome. */
  workspace: string
  environments: { id: string; name: string; secrets: string[] }[]
  connectors: { id: string; name: string }[]
  scenarios: string[]
  /** Arquivos enviados e quantos deles são conectores do catálogo da organização (shared/). */
  files: number
  shared: number
  /** Arquivos do Compartilhado do workspace (compartilhado/), quando o projeto aberto é um dos projetos. */
  compartilhado: number
  /** Bases de outros projetos do workspace que este usa ("<projeto>:<id>"), em projetos/. */
  otherProjects: number
  bytes: number
}

export interface RemoteRunPoll {
  run: RemoteRun
  events: RemoteRunEvent[]
  /** Só no fim: o relatório JSON do CLI, com `scenarios` no formato do ScenarioRunReport e `flows`, um por fluxo e ambiente. */
  report?: {
    outcome?: string
    scenarios?: ScenarioRunReport[]
    flows?: { file: string; environmentId: string; report: FlowRunReport }[]
  } & Record<string, unknown>
}

/** Secret Manager Engine. */
export interface SecretEngineState {
  status: 'off' | 'starting' | 'running' | 'error'
  port: number | null
  /** Modo em que o engine está rodando, ou o que vai usar ao ligar (localMock ou enterpriseProxy, do módulo Enterprise). */
  mode?: 'localMock' | 'enterpriseProxy'
  /** O workspace configura o enterpriseProxy, então o toggle Mock/Proxy aparece. */
  proxyAvailable?: boolean
  /** Ambiente cujos segredos são servidos. */
  environment: string | null
  /** Motivo do erro (porta ocupada, sem workspace, configuração inválida). */
  message?: string
}

/** Servidor MCP ligado pela barra de status, em HTTP/SSE só em loopback. */
export interface McpServerState {
  status: 'off' | 'starting' | 'running' | 'error'
  /** Raiz do servidor (ex.: http://127.0.0.1:4470); os transportes ficam em /mcp e /sse. */
  url: string | null
  /** Workspace servido. */
  workspace: string | null
  /** O servidor exige Authorization: Bearer ($VVPOST_MCP_TOKEN). */
  token: boolean
  message?: string
  /**
   * vvpost-mcp que o cliente de IA iniciou por stdio (CLI) neste workspace, rodando agora: o MCP
   * está ativo para o agente mesmo com o servidor do app desligado.
   */
  external?: number
  /** O modo relay (o MCP publicado por um túnel) está ligado ou ligando: a barra de status mostra MCP (Relay). */
  relay?: boolean
}

export type McpRelayTunnel = 'auto' | 'devtunnel' | 'cloudflare'

/** O modo relay do MCP (src/main/containers/relay.ts): o ouvinte em 127.0.0.1, o túnel e o pareamento. */
export interface McpRelayState {
  status: 'off' | 'running' | 'ready' | 'error'
  /** O passo em andamento. */
  step: string
  /** O progresso, sem o token. */
  lines: string[]
  /** O endereço para colar no conector do chat (com o token no caminho): null até o túnel abrir. */
  url: string | null
  tunnel: 'devtunnel' | 'cloudflare' | null
  /** Dev Tunnels persistente: a URL não muda entre aberturas. */
  persistent: boolean
  /** A porta do ouvinte do relay nesta máquina (127.0.0.1); null desligado. */
  port: number | null
  /** O pedido de acesso do chat esperando a pessoa (o unlock): o código que o chat mostra e quanto falta para expirar. */
  pairing: { code: string; expiresInS: number } | null
  /** Por quanto tempo segue liberado sem uso (0: travado). */
  unlockedForS: number
  /** Onde o token fica. */
  secretsFile: string
  error?: string
  /** Os agentes pareados com chave (relay/agentes.json, só o hash): a tela mostra com Revogar. */
  agents?: McpRelayAgent[]
  /** Quanto falta do bloqueio do unlock com chave depois de chaves erradas (0 ou ausente: livre). */
  keyBlockedS?: number
  /** Ligar o túnel ao abrir o VVPost. */
  autoStart?: boolean
  /** O túnel escolhido na tela do MCP (o Ativar túnel usa este). */
  tunnelChoice?: McpRelayTunnel
  /** A campainha (src/main/relay/campainha.ts): o Slack que acorda o agente parado. */
  bell?: McpRelayBell
}

/** A campainha do relay como a tela mostra: nunca o webhook, só o fim dele. */
export interface McpRelayBell {
  on: boolean
  /** Por onde toca: o webhook do Slack ou os comentários num PR do GitHub. */
  channel?: 'slack' | 'github'
  masked?: string
  /** A campainha do GitHub: o repositório e o PR dos comentários. */
  github?: { repo: string; pr: number }
  /** false: sem o cofre do sistema, o webhook vale até fechar o VVPost. */
  saved: boolean
  lastRingAt?: string
  /** O que deu errado no último toque, em texto para a pessoa. */
  error?: string
  test?: { code: string; sentAt: string; state: 'esperando' | 'ok' | 'sem_resposta'; roundTripS?: number }
  /** A última vez que o agente respondeu ao teste (Eventos ok). */
  eventsOk?: { at: string; roundTripS: number }
}

/** Um agente pareado com chave (src/main/relay/agentes.ts), sem a chave. */
export interface McpRelayAgent {
  projects?: string[]
  controller?: boolean
  active?: boolean
  id: string
  /** O nome do cliente MCP que pediu o acesso. */
  name: string
  createdAt: string
  lastUsedAt: string
}

/** O índice da busca do workspace aberto, montado em segundo plano ao abrir (barra de status). */
export type { ReadinessReport }

type CodeCitation = NonNullable<DiffSyncResult['pending'][number]['cites']>[number] & {
  /** A página relativa ao projeto aberto (a aba abre por ela); sem ela, a citação está fora do projeto. */
  page?: string
}

/** O diff do código contra as páginas (`vvpost sync --code --json -`), com a página de cada citação no projeto. */
export type CodeSyncResult = Omit<DiffSyncResult, 'pending'> & {
  pending: (Omit<DiffSyncResult['pending'][number], 'cites' | 'beside'> & { cites?: CodeCitation[]; beside?: CodeCitation })[]
}

/** Um resultado da busca da Documentação (o mesmo do `search_docs`). */
export interface AppSearchHit {
  id: string
  kind: UnitKind
  title: string
  /** A página (relativa ao projeto) ou o arquivo do código do fato. */
  file: string
  line?: number
  snippet: string
  supersededBy?: string
  successorOf?: string
}

export interface AppSearchResult {
  hits: AppSearchHit[]
  matched: number
  units: number
  /** A busca por sentido ainda montando: este resultado é só por palavra. */
  semantic?: { phase: string; done: number; total: number }
}

export interface SearchIndexState {
  /** reading: lendo páginas, catálogo e código; model: carregando o modelo; indexing: calculando os vetores. */
  status: 'idle' | 'reading' | 'model' | 'indexing' | 'ready' | 'error'
  /** A busca por sentido está instalada (vvpost search --install-semantic) e ligada. */
  semantic: boolean
  /** Unidades com vetor e o total, durante a indexação. */
  done?: number
  total?: number
  /** Unidades no índice (seções, objetos do catálogo e fatos do código), quando pronto. */
  units?: number
  /** Quanto levou a última montagem, em ms. */
  ms?: number
  message?: string
}

/** Clientes de IA que o app configura (vvpost connect). */
export type McpClientId = 'claude' | 'cursor' | 'vscode' | 'codex' | 'opencode'

/** As liberações do agente para instalar plugins pelo MCP (install_plugins). */
export interface AgentGrantsState {
  installPlugins: 'ask' | 'always'
  conversations: number
}

export type ConnectRepoResult =
  | {
      ok: true
      repo: string
      /** O que foi feito em cada cliente e na regra; manual traz o comando para rodar à mão. */
      steps: { client: McpClientId | 'rule'; target: string; action: 'created' | 'updated' | 'unchanged' | 'manual'; command?: string }[]
    }
  | { ok: false; message: string }

/** Servidor local de webhooks, ligado pela barra de status ou pelo módulo Webhooks. */
export interface MockServerState {
  status: 'off' | 'starting' | 'running' | 'error'
  /** Raiz do servidor (ex.: http://127.0.0.1:4490). */
  url: string | null
  /** Endpoints servidos e quantos têm exemplo de resposta (na hora de ligar). */
  endpoints: number
  withExamples: number
  /** Requisições atendidas desde que ligou. */
  hits: number
  message?: string
}

export interface WebhookServerState {
  status: 'off' | 'starting' | 'running' | 'error'
  /** Raiz do servidor (ex.: http://127.0.0.1:4480). */
  url: string | null
  /** Ambiente das assinaturas e dos disparos. */
  environment: string | null
  /** O workspace tem .vvpost/webhooks.json. */
  configured: boolean
  hooks: WebhookHookInfo[]
  events: number
  message?: string
}

/**
 * Dev Tunnel do servidor de webhooks (CLI devtunnel da Microsoft): a URL pública que recebe
 * webhooks da internet e repassa ao servidor local.
 */
export interface WebhookTunnelState {
  /** login: esperando o código digitado em `login.url`; needsLogin: o CLI não tem conta. */
  status: 'off' | 'checking' | 'missingCli' | 'installing' | 'needsLogin' | 'login' | 'starting' | 'running' | 'error'
  /** Raiz pública (https://<id>-<porta>.<região>.devtunnels.ms), com o túnel aberto. */
  url: string | null
  /** Página de tráfego do Dev Tunnels. */
  inspectUrl: string | null
  /** Persistente: a mesma URL sempre (túnel do workspace); temporário: apagado ao fechar. */
  persistent: boolean
  tunnelId: string | null
  /** Conta do devtunnel, quando há login. */
  account: string | null
  /** Login por código em andamento: abrir a página e digitar o código. */
  login?: { url: string; code: string }
  /** O VVPost pode baixar o CLI oficial nesta plataforma. */
  canInstall: boolean
  message?: string
}

/** Um hook de .vvpost/webhooks.json como a interface mostra: sem a variável da chave da assinatura. */
export interface WebhookHookInfo {
  id: string
  name?: string
  path: string
  methods?: string[]
  /** Header conferido, quando o hook exige assinatura. */
  signatureHeader?: string
  status: number
  trigger?: { kind: 'flow' | 'scenarios'; target: string; environment?: string }
}

/** Linha da lista de eventos: tudo menos headers e corpo. */
export type WebhookEventSummary = Omit<WebhookEvent, 'headers' | 'body' | 'bodyBase64'> & { contentType?: string }

export type WebhookChangeEvent =
  | { change: 'added' | 'updated'; event: WebhookEventSummary }
  | { change: 'cleared' }

/**
 * Identidade: o perfil local é do core e sempre existe; a
 * identidade autenticada, a organização e as permissões vêm do módulo Enterprise, quando
 * instalado. Ter perfil não é estar autenticado, e estar autenticado não concede acesso.
 */
export interface LocalProfile {
  displayName: string
  initials?: string
}

export type IdentitySessionStatus = 'signedOut' | 'signingIn' | 'signedIn' | 'expired'

export interface EnterpriseIdentity {
  /** O login corporativo está configurado nesta instalação. */
  available: boolean
  session: {
    status: IdentitySessionStatus
    user?: { name: string; email?: string }
    provider?: 'azureAd' | 'okta' | 'awsIam'
    expiresAt?: string
    message?: string
  }
  organization?: { id: string; name: string }
  organizations?: { id: string; name: string }[]
  permissions?: { project: string; roles: string[] }[]
  /** Política efetiva do Control Plane para o projeto, só com a sessão aberta. Só exibe: quem aplica é o módulo. */
  policy?: EnterprisePolicy
}

export interface EnterprisePolicy {
  /** Projeto do Control Plane; ausente, a política da organização. */
  project?: string
  secretsProxyEnabled: boolean
  secretsBroker: boolean
  allowWrites: boolean
  allowedSecretProviders: string[]
  allowedUpstreamHosts: string[]
  maxCacheTtlSeconds?: number
  /** O MCP do app mascara também dados pessoais não marcados, reconhecidos pelo formato (docs/security-model.md). */
  agentPiiDetection?: boolean
  /** Política do agente (MCP) da organização: só restringe as flags locais (docs/mcp.md, "Política central"). */
  mcp?: EnterpriseAgentPolicy
  fetchedAt: string
}

export interface EnterpriseAgentPolicy {
  allowMethods?: string[]
  allowEnvironments?: string[]
  readOnly?: boolean
  noWrite?: boolean
  requestsPerMinute?: number
  maxConcurrent?: number
  protectedEnvironments?: string[]
  /** Papéis que aprovam no console a revisão de auth, destino e código. */
  reviewApprovers?: string[]
}

export interface IdentityState {
  profile: LocalProfile
  /** null sem o módulo Enterprise: nada de login na interface. */
  enterprise: EnterpriseIdentity | null
  /** Recursos desligados pela organização ou por VVPOST_DISABLE_FEATURES (@vvpost/core/policy/features). */
  features?: DisabledFeatureInfo[]
}

export interface DisabledFeatureInfo {
  /** Id de FEATURES: secretEmulator, pythonNode, scripts, plugins, protocols, mockServer, webhooks, mcp, piiVisible. */
  id: string
  label: string
  /** Quem desligou: "política da organização (...)" ou VVPOST_DISABLE_FEATURES. */
  source: string
}

/** Uma alteração da IA aguardando revisão (src/main/project/review.ts). */
export interface AiReviewItem {
  /** Chave da marca: o id do conector, ou flow:<id do fluxo>. */
  key: string
  kind: 'connector' | 'flow'
  id: string
  /** Nome do conector ou do fluxo, quando ainda existe. */
  name?: string
  /** Quando a IA alterou (ISO 8601). */
  at: string
  /** O que se confirma: auth e destino efetivos, ou os nós de código. */
  reason?: string
  /** A política do agente da organização manda aprovar no console do Control Plane: o app não aprova. */
  central?: boolean
  /** Pedido de revisão aberto no console para este item. */
  request?: number
  /** Arquivo do conector ou do fluxo, relativo ao projeto (marcas antigas não têm). */
  file?: string
  /** Código que chegou sem a IA (do Git, de antes da marca): o aviso do app não aparece para ele. */
  unreviewed?: boolean
}

/** O arquivo de uma alteração da IA antes dela e agora. */
export interface AiReviewDiff {
  key: string
  path: string
  /** Texto antes da alteração da IA; null quando a IA criou o arquivo ou quando a marca não guardou. */
  before: string | null
  /** Texto de agora; null quando o arquivo não existe mais. */
  after: string | null
  /** A marca guardou o texto de antes (marcas antigas e importações não guardam). */
  hasBefore: boolean
  tooLarge?: boolean
}
