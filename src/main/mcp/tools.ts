import { endpointLine, endpointsByConnector, schemaLines } from '../cli/catalog-text'
import { REQUIRED_SECRET, type Assertion, type Endpoint, type ExecutionProfile, type Flow, type Scenario } from '@vvpost/schemas'
import type { HintMatch, HttpHeader, HttpResponseData, HttpResult, ScenarioResult } from '@shared/ipc'
import type { AuthEngine } from '@vvpost/core/connectors/auth'
import type { FlowPluginRunner } from '@vvpost/core/plugins/manager'
import { databaseSummary } from '../database-call'
import { ConfigError } from '@vvpost/core/connectors/errors'
import { resolveUrl } from '@vvpost/core/connectors/auth'
import { authHeaderName, mergeHeaders, sendHeadless } from '@vvpost/core/connectors/headless'
import { buildRegistry, validateEndpointBody } from '@vvpost/core/connectors/registry'
import { joinPath, resolveConnector } from '@vvpost/core/connectors/resolve'
import { rootSchemaName } from '@vvpost/core/connectors/shared-schemas'
import { describeAuth } from '@vvpost/core/connectors/summary'
import { interpolate, type VariableScope } from '@vvpost/core/connectors/template'
import { environmentValues, loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { fromCatalog, pickConnector } from '@vvpost/core/open-backend/catalog'
import { emitOpenBackend } from '@vvpost/open-backend/notation'
import { contractFiles } from '@vvpost/core/docs/facts/docs'
import { applyCiValues, secretsFromProcessEnv } from '../cli/secrets'
import { MAX_RESPONSE_CHARS } from './budget'
import { protectWorkspace } from '@vvpost/core/protect'
import { isCredentialHeader } from '@vvpost/core/secrets'
import type { HttpDispatcher } from '@vvpost/core/http/dispatcher'
import { MCP_MAX_REQUESTS, withBudget, type RequestGuard } from '@vvpost/core/policy/request-policy'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { evaluateAssertion, toSubject } from '@vvpost/core/scenarios/assert'
import { loadHintDocs, matchHints, type HintSubject } from '@vvpost/core/hints'
import { buildScenarioRequest } from '@vvpost/core/scenarios/request'
import { sendWithScripts } from '@vvpost/core/flows/scripted-send'
import { accessCheckScenario } from '@vvpost/core/scenarios/access'
import { runScenarios } from '@vvpost/core/scenarios/run'
import { applyFilter, compileFilter, filterFlowRows, scenarioItem, TestFilterError, type CompiledFilter, type TestFilter, type TestItem } from '@vvpost/core/scenarios/filter'
import { clearReviewMarks, codeFingerprint, flowReviewKey, markUnreviewedFlows, readReviewMarks } from '../project/review'
import { destinationGate } from '../project/destinations'
import { findProfile, mergeTestFilters, ProfileError, profileTestFilter } from '@vvpost/core/scenarios/profiles'
import type { FlowCatalog } from '@vvpost/core/types'
import { loadProfiles, profileSummary, withProfileVars } from '../profiles'
import { flowSelection, runSelection, scenarioSelection } from '../history/selection'
import type { HistoryBaseline } from '../history/baseline'
import type { RunReportInput } from '@vvpost/core/report'
import { inheritConnector, isBaseFlow, runFlow } from '@vvpost/core/flows/run'
import { projectLayout } from '@vvpost/core/projects'
import { loadFlows, plainFlows } from '@vvpost/core/flows/workspace'
import { docsPages } from '@vvpost/core/docs/facts/workspace-coverage'
import { applyVariableAliases, variableAliasNote, VariableAliasError, type VariableAliasUse } from './variable-aliases'
import { planFlowRows, rowsOfFlow, runFlowPlan } from '@vvpost/core/flows/dependencies'
import { REDACTED, isSensitiveName, type SecretSanitizer } from '@vvpost/core/sanitizer'
import { loadPrivacyDetect, type PiiMasker } from '@vvpost/core/pii'
import type { WebhookInbox } from '../webhooks/inbox'
import type { AgentRunSink } from './agent-runs'
import { hideSensitiveCaptures, BATCH_DEADLINE_MS, BATCH_MAX_CONCURRENCY, BATCH_RETRY, batchData, checkAssertions, batchObserver, batchScenarios, maskedForAssertions, summarizeBatch, type BatchItem } from './batch'
import { Aggregator, normalizeAggregate, rowCount, type AggregateSpec } from './aggregate'
import { MAX_PAGES, nextPageQuery } from './paging'

/** Corpo de resposta devolvido à IA: sanitizado inteiro e só depois cortado. */
const BODY_PREVIEW_CHARS = 4000
/** Corpo devolvido com select: só os campos pedidos, então cabe uma lista inteira. */
const SELECTED_BODY_CHARS = 20_000
/** Nos cenários: o corpo de cada resultado mostrado e o actual de uma asserção, cortados. */
const SCENARIO_BODY_CHARS = 2000
const ACTUAL_CHARS = 200
/** Espera máxima de um nó webhook num fluxo rodado pela IA. */
const MCP_WEBHOOK_WAIT_MS = 120_000

export interface ToolContext {
  workspaceDir: string
  /** A chamada veio da central do VVPost (o servidor com as travas dela): o comando de plugin leva a origem adiante. */
  origin?: 'central'

  /** A pasta em que o servidor abriu (a que vale sem project nem projeto aberto); ausente: workspaceDir. */
  home?: string
  /** O repositório de código do cliente (--repo): um import lê specs e coleções de dentro dele também. */
  codeRepo?: string
  /** O projeto que o agente abriu na sessão (list_projects { open }); "/" é o Compartilhado. */
  opened?: string
  /** Abre um projeto na sessão: as chamadas seguintes sem project vão para ele. Projeto que não existe lança. */
  openProject?(id: string): Promise<{ dir: string; reference?: ToolContext['reference'] }>
  sanitizer: SecretSanitizer
  /** Dados pessoais (x-sensitive e detecção por padrão): mascarados antes do sanitizer em todo dado de execução. */
  pii: PiiMasker
  auth: AuthEngine
  /** Com lastResponse (o dispatcher do sanitizer), o corpo devolvido é o inteiro sanitizado. */
  http: Pick<HttpDispatcher, 'send' | 'cancel'> & { lastResponse?(id: string): HttpResult | undefined }
  /** Só monta as requisições (plan): nada é enviado para as APIs. */
  readOnly?: boolean
  /** Ambientes em que a IA pode disparar; ausente: todos. */
  allowEnvironments?: ReadonlySet<string>
  /** Edição do projeto desligada (--no-write); readOnly também desliga. */
  noWrite?: boolean
  /** O projeto da chamada é uma referência (vvpost.project.json com reference): só leitura, com noWrite. */
  reference?: { project: string; source: 'workspace' | 'openapi'; location: string }
  /** Ambientes protegidos pela política central (por id), além dos do arquivo. */
  protectedEnvironments?: ReadonlySet<string>
  /** A revisão de auth, destino e código é aprovada no console do Control Plane, não no app. */
  centralReview?: boolean
  /** Permissões e limites de toda requisição que a IA dispara. */
  guard?: RequestGuard
  /** Requisições por chamada (MCP_MAX_REQUESTS sem a opção). */
  maxRequests?: number
  /** Servidor local de webhooks ligado (no app, ou com --webhooks): eventos e nós webhook. */
  webhooks?: () => McpWebhooks | null
  signal?: AbortSignal
  /** As execuções vão para o app como as dele: Histórico, Flow Studio e Testes (agent-runs.ts). */
  runs?: AgentRunSink
  /** true só na primeira vez que a sessão pergunta por esta chave: uma dica que já foi não volta em toda resposta. */
  once?(key: string): boolean
  /** Memória da sessão (some com ela): o resultado anterior, para a resposta seguinte trazer só o que mudou. */
  memo?: Map<string, unknown>
  /** Os drivers de banco (query_database); ausente: as consultas só são montadas (plan). */
  databases?: McpDatabases
  /** O catálogo de plugins (search_plugins), pelas fontes ligadas da pessoa; ausente: a ferramenta responde UNAVAILABLE. */
  plugins?: McpPlugins
  /** As configurações do app (app_settings), só no servidor do app. */
  settings?: import('./settings-tool').McpAppSettings
  /** Onde o enviar_arquivo guarda as partes e os arquivos (uma pasta de trabalho do app); ausente: <userData>/mcp-uploads. */
  uploadsDir?: string
  /** O resultado do VVBuilder (ver_resultado, juntar_resultado, trazer_arquivos), só no servidor do app. */
  resultados?: import('./resultado-tools').McpResultados
  /** A chamada veio pelo relay (o gate): a fila dele, onde o juntar_resultado pede a aprovação da pessoa. */
  relayQueue?: import('../relay/pedidos').RelayPedidos
}

export interface McpPlugins {
  browse(): Promise<import('@vvpost/core/types').PluginCatalogListing[]>
  /**
   * De onde o design do documento lê além do workspace: as pastas de documentação dos plugins ligados
   * (`plugin:<id>/...`) e os renderers de figura (`figuras:` no cabeçalho).
   */
  designSources?(workspaceDir: string): Promise<import('@vvpost/core/docs').DesignSources>
  /** A prévia de uma lista (install_plugins fora do app): monta e confere cada plugin, sem instalar. */
  previewList?(specs: string[], source?: string): Promise<import('../plugin-install-list').PluginListItem[]>
  /**
   * Só no app: mostra a lista à pessoa num diálogo do VVPost e instala o que ela confirmar (com login, liga o login
   * desta máquina das CLIs de agente que os plugins trazem). Quem instala é a pessoa, nunca o agente sozinho.
   */
  installList?(
    specs: string[],
    options: { source?: string; login?: boolean }
  ): Promise<{ confirmed: boolean; allowedBy?: 'once' | 'conversation' | 'always'; items: import('../plugin-install-list').PluginListItem[]; login?: import('../containers/agents').AgentLoginResult[] }>
}

export interface McpDatabases {
  /** O runner só com o driver oficial do adapter, baixado e conferido pelo SHA-256 se faltar. */
  runner(adapter: string, signal?: AbortSignal): Promise<FlowPluginRunner>
}

export interface McpWebhooks {
  url: string
  inbox: WebhookInbox
}

export interface McpTool {
  name: string
  title: string
  description: string
  inputSchema: Record<string, unknown>
  annotations?: Record<string, unknown>
  /**
   * A definição vai sempre no pedido, sem passar pela busca de ferramentas do cliente (Claude Code: _meta
   * anthropic/alwaysLoad): para as poucas que quase toda tarefa usa, a busca custava um turno inteiro.
   */
  alwaysLoad?: boolean
  /** Ferramenta de plugin: o que ela devolve vem de fora (uma frente, um serviço), e a central lê como dado (central/guard.ts). */
  fromPlugin?: boolean
  /** De que plugin e comando ela vem (contributes.commands): o --tools casa plugin:<id>/<comando> por aqui, não pelo nome. */
  plugin?: { id: string; command: string }
  /** O efeito declarado pelo comando do plugin (start, approve, reserved), para as travas da central. */
  effect?: 'start' | 'approve' | 'reserved'
  /**
   * Só a pessoa responde (Claude Code: _meta anthropic/requiresUserInteraction): o cliente pergunta em toda chamada,
   * mesmo no modo auto ou sem permissões, e nega num `-p` sem quem responda. Vai nos comandos de plugin `reserved`.
   */
  requiresPerson?: boolean
  call(args: Record<string, unknown>, ctx: ToolContext): Promise<unknown>
}

/**
 * O que acompanha um erro para a IA agir sem adivinhar: `code` estável (CONFLICT, NOT_FOUND,
 * INVALID_ARGS, BLOCKED...), `hint` com a próxima chamada e o que mais ajudar (a versão atual...).
 */
export interface ToolErrorDetails {
  code?: string
  hint?: string
  [key: string]: unknown
}

/**
 * Imagens que vão no resultado ao lado do JSON, como conteúdo image do MCP (export_docs { pages }):
 * a ferramenta põe a lista nesta chave do objeto que devolve. Símbolo: não entra no JSON nem no corte de tamanho.
 */
export const TOOL_IMAGES = Symbol('vvpost.toolImages')
/** Resposta em texto puro (sem JSON em volta): a visão `ob` do catálogo, que já é texto feito para ler. */
export const TOOL_TEXT = Symbol('vvpost.toolText')
export interface ToolImage {
  data: string
  mimeType: string
}

/** Erro de uso da ferramenta: vai para a IA como resultado com isError, não como erro do protocolo. */
export class ToolError extends Error {
  constructor(
    message: string,
    readonly details: ToolErrorDetails = {}
  ) {
    super(message)
  }
}

/** variableAliases (execute_dry_run e execute_flow) aplicado ao workspace da chamada; o erro vira ToolError. */
function aliased(ws: LoadedWorkspace, raw: unknown, environmentIds: readonly string[], sources: readonly unknown[], out: VariableAliasUse[]): LoadedWorkspace {
  try {
    const r = applyVariableAliases(ws, raw, environmentIds, sources)
    out.push(...r.used)
    return r.ws
  } catch (err) {
    if (err instanceof VariableAliasError) throw new ToolError(err.message, { code: 'INVALID_ARGUMENT', ...(err.hint && { hint: err.hint }) })
    throw err
  }
}

function withAliasNote(out: unknown, used: readonly VariableAliasUse[]): unknown {
  if (!out || typeof out !== 'object' || Array.isArray(out)) return out
  const note = variableAliasNote(used)
  if (note) return { ...out, ...note }
  // A auth cita um nome que o ambiente tem parecido: a dica do argumento que roda sem esperar a correção.
  const similar = similarNameHint(JSON.stringify(out))
  return similar ? { ...out, variableAliasesHint: similar } : out
}

/** {{A}} falta e o ambiente tem {{B}} parecido (a mensagem do motor, pt-BR ou en): a chamada com variableAliases. */
export function similarNameHint(text: string): string | undefined {
  const m = /\{\{([^{}]+)\}\}[^{}]*?(?:o ambiente tem|the environment has) \{\{([^{}]+)\}\}/.exec(text)
  return m
    ? `repita com variableAliases levando ${m[1]} para ${m[2]} (nome do conector como chave, o do ambiente como valor): vale só nesta chamada e o valor não passa pela IA`
    : undefined
}

/** As páginas de docs/ que citam o conector pelo id (até 10), para a visão dele apontar a prosa. */
async function docsAbout(dir: string, connectorId: string): Promise<string[]> {
  const word = new RegExp(`(^|[^\\w-])${connectorId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`, 'i')
  const pages = await docsPages(dir).catch(() => [])
  return pages.filter((p) => word.test(p.file) || word.test(p.text)).slice(0, 10).map((p) => p.file)
}

const ASSERTION_OPERATORS = [
  'equals',
  'notEquals',
  'lessThan',
  'lessThanOrEqual',
  'greaterThan',
  'greaterThanOrEqual',
  'contains',
  'matches',
  'exists',
  'notExists',
  'matchesSchema',
  'matchesExample'
]

const assertionSchema = {
  type: 'object',
  required: ['target', 'operator'],
  additionalProperties: false,
  properties: {
    target: {
      type: 'string',
      pattern: '^(status|responseTimeMs|body|body(\\.|\\[).+|headers\\..+)$',
      description: 'status, responseTimeMs, body, body.<caminho> (com .chave e [índice]) ou headers.<nome>.'
    },
    operator: { type: 'string', enum: ASSERTION_OPERATORS },
    expected: {
      description:
        'Ausente em exists/notExists/matchesExample; número nas comparações; JSON Schema em matchesSchema. matchesExample (target body) confere o corpo com o exemplo de resposta do mesmo status.'
    }
  }
}

export async function load(ctx: ToolContext): Promise<LoadedWorkspace> {
  let ws: LoadedWorkspace
  try {
    ws = await loadWorkspace(ctx.workspaceDir)
  } catch (err) {
    throw new ToolError(`não foi possível ler o workspace ${ctx.workspaceDir}: ${(err as Error).message}`)
  }
  // Os segredos do CI (VVPOST_SECRET_<NOME> no ambiente do processo), como no vvpost run: quem sobe o MCP sem cofre (o
  // VVBuilder, num job) entrega o valor sem que ele passe pelo agente. Só em memória, e entram no sanitizer logo abaixo.
  const ci = secretsFromProcessEnv(process.env)
  if (Object.keys(ci).length) applyCiValues(ws, { env: ci, vars: {} })
  // Todo segredo do workspace entra no sanitizer antes de qualquer saída.
  protectWorkspace(ctx.sanitizer, ws)
  // E todo campo marcado como dado pessoal, com a detecção pedida pelo workspace.
  ctx.pii.addWorkspace(ws)
  try {
    ctx.pii.addDetect(await loadPrivacyDetect([ctx.workspaceDir, ws.root ?? ws.dir]))
  } catch (err) {
    throw new ToolError((err as Error).message, { code: 'INVALID_CONFIG', hint: 'corrija .vvpost/privacy.json (docs/security-model.md, Dados pessoais)' })
  }
  return ws
}

/** Variáveis que a IA não pode referenciar em overrides: elas só entram pela auth do conector. */
export function secretVariables(ws: LoadedWorkspace): Set<string> {
  const names = new Set<string>()
  for (const vars of Object.values(ws.secrets)) for (const name of Object.keys(vars)) names.add(name)
  for (const env of ws.environments.values()) {
    for (const [name, variable] of Object.entries(env.variables)) {
      if (variable.isSecret || variable.value === REQUIRED_SECRET || isSensitiveName(name)) names.add(name)
    }
  }
  return names
}

const TEMPLATE_REF = /\{\{\s*([^{}]+?)\s*\}\}/g

export function assertNoSecretRefs(value: unknown, secrets: ReadonlySet<string>, where: string): void {
  const visit = (v: unknown, path: string): void => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(TEMPLATE_REF)) {
        const name = m[1]!.replace(/^\$totp:/, '').trim()
        if (secrets.has(name)) {
          throw new ToolError(
            `${path} referencia o segredo {{${name}}}: segredos só entram pela auth do conector, nunca por valores enviados pela IA`
          )
        }
      }
    } else if (Array.isArray(v)) {
      v.forEach((item, i) => visit(item, `${path}[${i}]`))
    } else if (v && typeof v === 'object') {
      for (const [k, item] of Object.entries(v)) {
        visit(k, path)
        visit(item, `${path}.${k}`)
      }
    }
  }
  visit(value, where)
}

/** Os schemas compartilhados do catálogo e quantos endpoints citam cada um. */
function sharedSchemas(ws: LoadedWorkspace) {
  return [...(ws.schemas?.values() ?? [])].map((s) => ({
    name: s.name,
    file: s.file,
    uses: ws.schemaUses?.get(s.name)?.length ?? 0,
    ...(s.shared && { readOnly: s.shared })
  }))
}

/** Até quantos endpoints o resumo traz as rotas (acima disso, só a contagem por conector). */
const SUMMARY_ROUTES_MAX = 40

/**
 * O que o catálogo traz e o Open Backend não descreve, em comentários no fim: ambientes protegidos, fluxos, perfis e
 * avisos. Assim a visão padrão substitui o resumo em JSON sem perder o que o agente usava dele.
 */
async function obFooter(ws: LoadedWorkspace, ctx: ToolContext, registryIssues: unknown[]): Promise<string> {
  const flows = await loadFlows(ctx.workspaceDir)
  const lines: string[] = []
  const protegidos = [...ws.environments.values()].filter((e) => isProtectedEnvironment(e)).map((e) => e.id)
  if (protegidos.length) lines.push(`# ambientes protegidos (só com confirmação): ${protegidos.join(' ')}`)
  const ids = plainFlows(flows, ws.flowSources).map(({ flow }) => flow.id)
  if (ids.length) lines.push(`# fluxos: ${ids.join(' ')}`)
  const { profiles } = await catalogProfiles(ws, flows)
  if (profiles?.length) lines.push(`# perfis de execução: ${JSON.stringify(profiles)}`)
  const avisos = registryIssues.length + flows.issues.length
  if (avisos) lines.push(`# avisos: ${avisos} (get_api_catalog { view: "issues" })`)
  return lines.length ? `\n${lines.join('\n')}\n` : ''
}

/**
 * O contrato do backend (contrato.obk e backend/*.obk) já está na notação: vai inteiro na leitura do catálogo. Sem isso,
 * num projeto que só tem o contrato a view "ob" voltava vazia e o agente lia o arquivo com o Read (no piloto do v2,
 * metade das rodadas pelo MCP, com 210 mil tokens contra 128 mil das que não leram).
 */
async function obContract(dir: string): Promise<string> {
  const files = await contractFiles(dir)
  // Contrato grande (o do Saleor tem 250 mil caracteres): inteiro, ele entrava cortado e o agente ainda lia o arquivo,
  // pagando duas vezes (rodada cheia do v2, E-grandes). Vem o resumo por tipo e o caminho para achar um objeto.
  const total = files.reduce((n, f) => n + f.text.length, 0)
  if (total > OB_CONTRACT_FULL_CHARS) {
    return files
      .map(({ rel, text }) => {
        const kinds = new Map<string, number>()
        for (const m of text.matchAll(/^([a-z][\w-]*) /gm)) if (m[1] !== 'openbackend') kinds.set(m[1]!, (kinds.get(m[1]!) ?? 0) + 1)
        const list = [...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')
        return `\n# contrato do backend: ${rel}, ${text.length} caracteres (${list}). Grande demais para vir inteiro: ache um objeto com find_references { terms } (arquivo, linha e o renameBackend pronto) e leia só o trecho; edite com edit_project upsertBackend, renameBackend ou deleteBackend\n`
      })
      .join('')
  }
  return files.map(({ rel, text }) => `\n# contrato do backend: ${rel} (edite com edit_project upsertBackend)\n${text.trimEnd()}\n`).join('')
}

/** Até onde o contrato vai inteiro na view ob (os de exemplo, Petclinic e Microblog, têm 14 mil). */
const OB_CONTRACT_FULL_CHARS = 20_000

/**
 * O catálogo na notação do Open Backend (texto, sem JSON em volta): conectores, endpoints, schemas e ambientes, uma
 * linha por objeto. Grande demais, corta por linha inteira e diz como pedir só um conector.
 */
async function obView(ws: LoadedWorkspace, connectorId: string | undefined, ctx: ToolContext, registryIssues: unknown[]) {
  const all = fromCatalog(ws, ws.project?.id ?? 'catalogo')
  const ob = connectorId ? pickConnector(all, connectorId) : all
  if (!ob) throw new ToolError(`conector "${connectorId}" não existe`, { code: 'NOT_FOUND', hint: 'get_api_catalog sem connectorId lista todos' })
  let text = emitOpenBackend(ob)
  if (!connectorId) text += (await obContract(ctx.workspaceDir)) + (await obFooter(ws, ctx, registryIssues))
  if (text.length > MAX_RESPONSE_CHARS) {
    const cut = text.lastIndexOf('\n', MAX_RESPONSE_CHARS - 200)
    text = `${text.slice(0, cut + 1)}# cortado em ${cut + 1} de ${text.length} caracteres: peça um conector com connectorId\n`
  }
  return { [TOOL_TEXT]: text }
}

const getApiCatalog: McpTool = {
  name: 'get_api_catalog',
  alwaysLoad: true,
  title: 'Catálogo de APIs do VVPost',
  description:
    'Para ler o contrato, use view: "ob": conectores, endpoints (rota, query, corpo, respostas por status), schemas e ambientes em texto, na notação do Open Backend, e em comentários os fluxos e os avisos. Sem view, o mesmo catálogo em JSON; "summary" só as rotas, "issues" só os avisos; com connectorId, o detalhe do conector (headers com origem, auth, cenários, doc). Credenciais vêm como [REDACTED_SECRET] e variáveis como {{NOME}}.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connectorId: { type: 'string', description: 'Id do conector para o detalhe completo.' },
      view: {
        enum: ['full', 'summary', 'issues', 'ob'],
        description:
          'ob: o contrato em texto (Open Backend), a leitura indicada; full (padrão): tudo em JSON; summary: uma linha por conector com as rotas; issues: só os avisos e as contagens.'
      }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    const ws = await load(ctx)
    const registry = await buildRegistry(ws)
    const connectorId = typeof args['connectorId'] === 'string' ? args['connectorId'] : undefined
    // view "ob" é a leitura que as instruções indicam ao agente: no bench de formatos, um quarto dos caracteres do JSON
    // e menos requisições, com o mesmo acerto. Sem view, o JSON de sempre (o app, a CLI e os testes leem por ele).
    if (args['view'] === 'ob') return obView(ws, connectorId, ctx, registry.issues)
    const view = !connectorId && (args['view'] === 'summary' || args['view'] === 'issues') ? args['view'] : 'full'
    if (view !== 'full') {
      const flows = await loadFlows(ctx.workspaceDir)
      const issues = [...registry.issues, ...flows.issues]
      const counts = {
        connectors: registry.connectors.length,
        endpoints: registry.connectors.reduce((n, c) => n + c.endpoints.length, 0),
        environments: ws.environments.size,
        flows: plainFlows(flows, ws.flowSources).length,
        issues: issues.length
      }
      if (view === 'issues') return { counts, ...(issues.length && { issues }) }
      // Catálogo pequeno: as rotas de cada conector já no resumo (id, método, caminho e query), para o agente
      // chamar o endpoint sem pedir o detalhe do conector antes.
      const withRoutes = counts.endpoints <= SUMMARY_ROUTES_MAX
      // Com as rotas, a query padrão, o corpo e a forma da resposta (Pedido, {pedidos:Pedido[]}) e os schemas citados
      // numa linha cada (schemaShapes): o agente acerta a chamada sem pedir o detalhe do conector nem o schema.
      const endpoints = withRoutes ? endpointsByConnector(ws) : new Map<string, Endpoint[]>()
      const cited = new Map<string, Record<string, unknown>>()
      const route = (connectorId: string, e: (typeof registry.connectors)[number]['endpoints'][number]) => {
        const full = endpoints.get(connectorId)?.find((x) => x.id === e.id)
        if (full) return endpointLine(full, cited).replace(/^(\S+) {2}/, '$1: ')
        const query = (e as { query?: { name: string }[] }).query?.map((q) => q.name) ?? []
        return `${e.id}: ${e.method} ${e.path}${query.length ? `?${query.join('&')}` : ''}`
      }
      const connectors = registry.connectors.map((c) => ({
        id: c.id,
        ...(c.extends !== undefined && { extends: c.extends }),
        ...(ws.shared?.get(c.id) && { readOnly: true }),
        ...(c.resolved?.baseUrl && { baseUrl: c.resolved.baseUrl.value }),
        ...(c.resolved?.auth && { auth: c.resolved.auth.summary }),
        endpoints: c.endpoints.length,
        ...(withRoutes && c.endpoints.length && !databaseSummary(ws, c.id) && { routes: c.endpoints.map((e) => route(c.id, e)) }),
        ...(withRoutes && databaseSummary(ws, c.id)),
        ...(c.error !== undefined && { error: c.error })
      }))
      const schemaShapes = withRoutes ? schemaLines(ws, cited) : []
      return {
        counts,
        ...(ws.projects?.length && { project: ws.project?.id ?? null }),
        connectors,
        environments: [...ws.environments.keys()],
        ...(withRoutes && [...ws.environments.values()].some((e) => isProtectedEnvironment(e)) && {
          protectedEnvironments: [...ws.environments.values()].filter((e) => isProtectedEnvironment(e)).map((e) => e.id)
        }),
        flows: plainFlows(flows, ws.flowSources).map(({ flow }) => flow.id),
        ...(await catalogProfiles(ws, flows)),
        ...(ws.schemas?.size && { schemas: sharedSchemas(ws) }),
        ...(schemaShapes.length && { schemaShapes }),
        ...(issues.length && { issues })
      }
    }

    if (connectorId) {
      const c = registry.connectors.find((x) => x.id === connectorId)
      if (!c) {
        // "transnorte.cotarFrete" é o id de um fluxo de endpoint: o conector é a parte antes do ponto.
        const owner = registry.connectors.find((x) => connectorId.startsWith(`${x.id}.`) && x.endpoints.some((e) => e.id === connectorId.slice(x.id.length + 1)))
        throw new ToolError(
          owner
            ? `conector "${connectorId}" não existe: é o endpoint "${connectorId.slice(owner.id.length + 1)}" do conector "${owner.id}"; use connectorId "${owner.id}"`
            : `conector "${connectorId}" não existe; use get_api_catalog sem connectorId para ver a lista`
        )
      }
      const raw = ws.connectors.get(connectorId)
      const cited = ws.unresolved?.get(connectorId)
      const pages = await docsAbout(ctx.workspaceDir, connectorId)
      const { diagrams: _diagrams, own, children, ...rest } = c
      const database = databaseSummary(ws, connectorId)
      if (database) return { id: c.id, name: c.name, ...(c.resolved?.baseUrl && { baseUrl: c.resolved.baseUrl.value }), ...(c.resolved?.auth && { auth: c.resolved.auth.summary }), ...database }
      return {
        ...rest,
        // Sem herança, own repete o resolved; listas vazias e a url (baseUrl + path) só gastam contexto.
        ...(c.chain.length > 1 && { own }),
        ...(children.length && { children }),
        // Regras que só a prosa tem (códigos de erro, limites): o agente que lia só o catálogo respondia "o contrato não diz".
        ...(pages.length && { docs: { pages, read: 'search_docs ou get_source { kind: "page" }: regras e códigos que o contrato não traz' } }),
        endpoints: c.endpoints.map((e) => {
          const { fields, checks, url: _url, exampleChecks, ...all } = e
          const endpoint = Object.fromEntries(Object.entries(all).filter(([, v]) => !(Array.isArray(v) && !v.length)))
          const scenarios = raw?.endpoints?.find((x) => x.id === e.id)?.scenarios ?? []
          // O corpo que é um schema compartilhado: o bodySchema vem resolvido, e o nome diz o que editar.
          const shared = rootSchemaName(cited?.endpoints?.find((x) => x.id === e.id)?.bodySchema)
          // O corpo como está no projeto (objeto, quando é JSON): o registro o guarda como texto para o app, e o agente
          // que copiava esse texto para o upsertEndpoint gravava o corpo como string.
          const rawBody = raw?.endpoints?.find((x) => x.id === e.id)?.body
          return {
            ...endpoint,
            ...(rawBody !== undefined && { body: rawBody }),
            ...(shared && { sharedSchema: { name: shared, file: ws.schemas?.get(shared)?.file, edit: `setSchemaField { name: "${shared}" } muda todos os usos` } }),
            // O bodySchema já diz os campos; fields fica só para o corpo sem schema.
            ...(fields.length && !endpoint['bodySchema'] && { fields }),
            ...(checks.some((x) => x.issues.length) && { bodyIssues: checks.filter((x) => x.issues.length) }),
            ...(exampleChecks?.length && {
              examples: exampleChecks.map((x) => (x.issues.length ? x : `${x.id} (${x.status})`))
            }),
            ...(scenarios.length && { scenarios: scenarios.map((sc) => ({
              id: sc.id,
              name: sc.name,
              ...(sc.description !== undefined && { description: sc.description }),
              ...(sc.tags?.length && { tags: sc.tags }),
              ...(sc.overrides && { overrides: sc.overrides }),
              assertions: sc.assertions
            })) })
          }
        })
      }
    }

    await markUnreviewedFlows(ctx.workspaceDir)
    const marks = await readReviewMarks(ctx.workspaceDir)
    const flows = await loadFlows(ctx.workspaceDir)
    // As tags em uso (cenários e fluxos, com os casos), com quantos testes cada uma marca: o filter de execute_dry_run e execute_flow escolhe por elas.
    const tagCounts: Record<string, number> = {}
    const count = (tags: readonly string[] | undefined) => {
      for (const tag of tags ?? []) tagCounts[tag] = (tagCounts[tag] ?? 0) + 1
    }
    for (const c of ws.connectors.values()) for (const e of c.endpoints ?? []) for (const sc of e.scenarios ?? []) count(sc.tags)
    for (const { flow } of flows.flows) {
      count(flow.tags)
      for (const c of flow.cases ?? []) count(c.tags)
      for (const sc of flow.scenarios ?? []) count(sc.tags)
    }
    return {
      workspace: registry.dir,
      ...(ws.projects?.length && { project: ws.project?.id ?? null, projects: ws.projects.map((p) => p.id) }),
      tree: connectorTree(registry.connectors),
      ...(ws.schemas?.size && { schemas: sharedSchemas(ws) }),
      connectors: registry.connectors.map((c) => ({
        id: c.id,
        name: c.name,
        version: c.version,
        ...(ws.connectorFiles.get(c.id) && { file: ws.connectorFiles.get(c.id) }),
        ...(marks[c.id] && { review: 'alterado pela IA; aguardando revisão do usuário (só plan)' }),
        ...(ws.shared?.get(c.id) && { readOnly: ws.shared.get(c.id) }),
        ...(c.description !== undefined && { description: c.description }),
        ...(c.extends !== undefined && { extends: c.extends }),
        chain: c.chain,
        ...(c.resolved?.baseUrl && { baseUrl: c.resolved.baseUrl.value }),
        ...(c.resolved?.auth && { auth: c.resolved.auth.summary }),
        ...(c.error !== undefined && { error: c.error }),
        ...databaseSummary(ws, c.id),
        endpoints: c.endpoints.map((e) => ({
          id: e.id,
          name: e.name,
          method: e.method,
          path: e.path,
          ...(e.scenarios.length && { scenarios: e.scenarios.map((s) => s.id) })
        }))
      })),
      environments: [...ws.environments.values()].map((env) => {
        const { missingSecrets } = environmentValues(ws, env.id)
        return {
          id: env.id,
          name: env.name,
          variables: Object.entries(env.variables).map(([name, v]) => {
            const secret = !!v.isSecret || v.value === REQUIRED_SECRET || isSensitiveName(name)
            return {
              name,
              ...(secret ? { secret: true, value: missingSecrets.has(name) ? 'sem valor local' : REDACTED } : { value: v.value })
            }
          }),
          ...(isProtectedEnvironment(env) || ctx.protectedEnvironments?.has(env.id)
            ? { protected: true, execution: 'ambiente protegido (produção): só plan' }
            : ctx.allowEnvironments && !ctx.allowEnvironments.has(env.id) && { execution: 'bloqueada para a IA' })
        }
      }),
      ...(Object.keys(tagCounts).length && { testTags: tagCounts }),
      ...(await catalogProfiles(ws, flows)),
      flows: plainFlows(flows, ws.flowSources).map(({ file, flow }) => ({
        id: flow.id,
        name: flow.name,
        file,
        ...(flow.tags?.length && { tags: flow.tags }),
        ...(marks[flowReviewKey(flow.id)] && { review: 'nós de código escritos pela IA; aguardando revisão do usuário (só plan)' })
      })),
      ...((registry.issues.length || flows.issues.length) && { issues: [...registry.issues, ...flows.issues] })
    }
  }
}

interface TreeNode {
  id: string
  name: string
  children?: TreeNode[]
}

/** A hierarquia de herança (extends): cada conector sob o pai, raízes primeiro, na ordem do catálogo. */
function connectorTree(connectors: readonly { id: string; name: string; extends?: string }[]): TreeNode[] {
  const ids = new Set(connectors.map((c) => c.id))
  const children = new Map<string, TreeNode[]>()
  const nodes = new Map(connectors.map((c) => [c.id, { id: c.id, name: c.name } as TreeNode]))
  const roots: TreeNode[] = []
  for (const c of connectors) {
    const node = nodes.get(c.id)!
    // Pai ausente (herança quebrada) vira raiz; o erro aparece no próprio conector.
    if (c.extends && ids.has(c.extends) && c.extends !== c.id) children.set(c.extends, [...(children.get(c.extends) ?? []), node])
    else roots.push(node)
  }
  const seen = new Set<string>()
  const attach = (node: TreeNode): TreeNode => {
    seen.add(node.id)
    const kids = (children.get(node.id) ?? []).filter((k) => !seen.has(k.id)).map(attach)
    return kids.length ? { ...node, children: kids } : node
  }
  return roots.map(attach)
}

/** O argumento filter de execute_dry_run e execute_flow: o mesmo do vvpost run (--tag, --exclude-tag, --skip, --filter). */
const testFilterSchema = {
  type: 'object',
  description: '{tags, excludeTags, skip, expression}, como no vvpost run.'
} as const

/** O filter da chamada (somado ao do perfil), compilado; erro na expressão vira erro da ferramenta. */
function toolFilter(value: unknown, base?: TestFilter): CompiledFilter | undefined {
  let f: TestFilter | undefined
  if (value && typeof value === 'object') {
    const v = value as Record<string, unknown>
    const list = (x: unknown) => (Array.isArray(x) ? x.map(String) : typeof x === 'string' ? [x] : undefined)
    f = {
      ...(list(v['tags']) && { tags: list(v['tags'])! }),
      ...(list(v['excludeTags']) && { excludeTags: list(v['excludeTags'])! }),
      ...(list(v['skip']) && { skip: list(v['skip'])! }),
      ...(typeof v['expression'] === 'string' && { expression: v['expression'] })
    }
    const unknown = Object.keys(v).filter((k) => !['tags', 'excludeTags', 'skip', 'expression'].includes(k))
    if (unknown.length) throw new ToolError(`filter não tem ${unknown.join(', ')} (use tags, excludeTags, skip e expression)`, { code: 'INVALID_ARGUMENT' })
  }
  f = mergeTestFilters(base, f)
  if (!f) return undefined
  try {
    const compiled = compileFilter(f)
    return compiled.chooses || compiled.removes ? compiled : undefined
  } catch (err) {
    if (err instanceof TestFilterError) throw new ToolError(err.message, { code: 'INVALID_ARGUMENT' })
    throw err
  }
}

/** O perfil de .vvpost/profiles.json pedido em `profile`, ou undefined; um id que não existe diz os que existem. */
async function toolProfile(args: Record<string, unknown>, ws: LoadedWorkspace): Promise<ExecutionProfile | undefined> {
  if (typeof args['profile'] !== 'string') return undefined
  try {
    return findProfile(await loadProfiles(ws.dir), args['profile'])
  } catch (err) {
    if (err instanceof ProfileError) throw new ToolError(err.message, { code: 'NOT_FOUND' })
    throw err
  }
}

/** Os ambientes do perfil, com "all" expandido. */
const profileEnvironments = (ws: LoadedWorkspace, p: ExecutionProfile): string[] =>
  (p.environments ?? []).includes('all') ? [...ws.environments.keys()] : [...(p.environments ?? [])]

/** Os perfis de execução no get_api_catalog: id, nome, ambientes e quantos testes cada um escolhe. */
async function catalogProfiles(ws: LoadedWorkspace, flows: FlowCatalog): Promise<{ profiles?: unknown[] }> {
  try {
    const config = await loadProfiles(ws.dir)
    return config?.profiles.length ? { profiles: config.profiles.map((p) => profileSummary(p, ws, flows)) } : {}
  } catch (err) {
    return { profiles: [{ error: (err as Error).message }] }
  }
}

/** O argumento profile de execute_dry_run e execute_flow: um perfil de .vvpost/profiles.json (get_api_catalog lista). */
const profileSchema = { type: 'string', description: 'Perfil (get_api_catalog).' } as const

/** baseline: "last" compara com a última execução igual (mesmo perfil ou seleção) no Histórico do app. */
const baselineSchema = { enum: ['last'] } as const

/**
 * A comparação na resposta da ferramenta, em poucas linhas: o que regrediu (com o motivo) e o que foi
 * corrigido, para o agente saber se a mudança dele quebrou algo. Sem referência, só o aviso.
 */
async function toolComparison(ctx: ToolContext, base: HistoryBaseline | null | undefined, input: RunReportInput) {
  if (base === undefined) return undefined
  if (!base) return { comparison: { note: 'sem execução anterior igual no Histórico: nada a comparar (esta entra como referência da próxima)' } }
  const { compareWithBaseline, summarizeReport, testResults, comparisonCounts } = await import('@vvpost/core/report')
  const c = compareWithBaseline(base, testResults(summarizeReport(input)))
  const text = (x: string) => ctx.sanitizer.text(ctx.pii.text(x))
  const n = comparisonCounts(c)
  return {
    comparison: {
      baseline: `${base.info.label ?? ''}${base.info.startedAt ? ` (${new Date(base.info.startedAt).toISOString().slice(0, 16)}Z)` : ''}`.trim(),
      regressions: c.regressions.slice(0, 20).map((e) => `${e.key}${e.reason ? `: ${e.reason}` : ''}${e.message ? ` (${text(e.message).slice(0, 160)})` : ''}`),
      fixed: c.fixed.slice(0, 20).map((e) => e.key),
      ...(c.flaky.length && { flaky: c.flaky.slice(0, 20).map((e) => e.key) }),
      ...((n.regressions > 20 || n.fixed > 20 || n.slower || n.added || n.removed || n.stillFailing) && { counts: n })
    }
  }
}

const overridesSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    body: { description: 'null tira o corpo.' },
    headers: {
      oneOf: [{ type: 'null' }, { type: 'object', additionalProperties: { type: ['string', 'null'] } }],
      description: 'Mescla; null tira os herdados e a auth (testar 401).'
    },
    query: { type: 'object', additionalProperties: { type: ['string', 'null'] } },
    pathParams: { type: 'object', additionalProperties: { type: 'string' } },
    rawPathParams: { type: 'array', items: { type: 'string' } }
  }
} as const

const selectSchema = {
  type: 'array',
  minItems: 1,
  maxItems: 20,
  items: { type: 'string' },
  description: `Só estes campos do corpo JSON ("pedidos[].id"; [] percorre a lista): até ${SELECTED_BODY_CHARS / 1000} mil caracteres.`
} as const

const aggregateSchema = {
  type: 'object',
  description: 'Conta do VVPost, todas as páginas: {from:"pedidos[]", filter?, groupBy?, sum?, min?, max?, avg?, distinct?}. Lote: soma tudo.'
} as const

/**
 * baseUrl do execute_dry_run: os cenários contra a API que o agente subiu na máquina, para conferir o
 * código antes de ele chegar a um ambiente. Só endereço local: a credencial do ambiente vai junto, e
 * nunca sai para um host que o agente escolheu.
 */
export function withLocalBaseUrl(ws: LoadedWorkspace, connectorId: string, value: unknown): LoadedWorkspace {
  let url: URL
  try {
    url = new URL(String(value))
  } catch {
    throw new ToolError(`baseUrl inválida: "${String(value)}"`, { code: 'INVALID_ARGUMENT', hint: 'ex.: http://localhost:3000' })
  }
  if (!/^https?:$/.test(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new ToolError('baseUrl só aceita a API local (localhost, 127.0.0.1 ou [::1]): a credencial do ambiente não vai para outro host', { code: 'INVALID_ARGUMENT' })
  }
  const c = ws.connectors.get(connectorId)
  if (!c) return ws
  const connectors = new Map(ws.connectors)
  connectors.set(connectorId, { ...c, config: { ...c.config, baseUrl: url.href.replace(/\/$/, '') } })
  return { ...ws, connectors }
}

/** execute_dry_run { startApi: true }: a API do repositório sobe numa porta livre só durante a chamada. */
async function withLocalApi(args: Record<string, unknown>, ctx: ToolContext, run: (args: Record<string, unknown>) => Promise<unknown>): Promise<unknown> {
  const { startLocalApi, LocalApiError } = await import('./local-api')
  if (args['baseUrl'] !== undefined) throw new ToolError('use startApi ou baseUrl, não os dois', { code: 'INVALID_ARGUMENT' })
  if (args['plan'] === true || ctx.readOnly) throw new ToolError('startApi roda a API: não vale com plan nem com o servidor só de leitura', { code: 'INVALID_ARGUMENT' })
  if (!ctx.codeRepo) throw new ToolError('startApi precisa do repositório do código (o workspace dentro de um repositório Git)', { code: 'INVALID_ARGUMENT', hint: 'suba a API e passe a URL em baseUrl' })
  const deps = await mockDependencies(ctx, ctx.codeRepo)
  let api
  try {
    api = await startLocalApi(ctx.codeRepo, deps.env)
  } catch (err) {
    await deps.close()
    if (err instanceof LocalApiError) throw new ToolError(err.message, { code: 'START_FAILED', hint: 'corrija e chame de novo, ou suba a API e passe baseUrl' })
    throw err
  }
  try {
    const { startApi: _drop, ...rest } = args
    const out = await run({ ...rest, baseUrl: api.baseUrl })
    const localApi = { command: api.command, baseUrl: api.baseUrl, ...(deps.mocked.length && { dependenciesOnMock: deps.mocked }) }
    return out && typeof out === 'object' && !Array.isArray(out) ? { localApi, ...out } : out
  } finally {
    await api.stop()
    await deps.close()
  }
}

/**
 * As dependências da API (os conectores do catálogo que não são o próprio código) respondem pelo mock
 * do VVPost, com os exemplos delas: a API sobe sem rede e sem chave de terceiro, e responde o que a
 * documentação da dependência diz. O código precisa ler o endereço de uma variável de ambiente.
 */
export async function mockDependencies(ctx: ToolContext, repo: string): Promise<{ env: Record<string, string>; mocked: string[]; close: () => Promise<void> }> {
  const none = { env: {}, mocked: [], close: async () => {} }
  const [{ catalogEndpoints, dependencyEnv, ownConnectors, readCodeHttp }, { mockRoutes, startMockServer }] = await Promise.all([import('@vvpost/core/docs/code-http'), import('@vvpost/core/mock')])
  const ws = await load(ctx)
  const resolveOne = (id: string) => resolveConnector(id, ws.connectors)
  const http = await readCodeHttp(repo, [ctx.workspaceDir])
  const own = ownConnectors(http, catalogEndpoints(ws.connectors, resolveOne, () => ''))
  const candidates = [...ws.connectors.keys()].filter((id) => !own.has(id) && mockRoutes(ws, [id]).routes.some((r) => r.examples.length))
  if (!candidates.length) return none
  const found = await dependencyEnv(
    repo,
    [ctx.workspaceDir],
    candidates.map((id) => {
      const c = resolveOne(id)
      return { connectorId: id, ...(c.baseUrl && { baseUrl: c.baseUrl }) }
    })
  )
  if (!found.length) return none
  const ids = found.map((f) => f.connectorId)
  let mock
  try {
    mock = await startMockServer({ port: 0, routes: async () => mockRoutes(await load(ctx), ids).routes })
  } catch {
    return none
  }
  const env: Record<string, string> = {}
  for (const f of found) {
    env[f.url] = `${mock.url}${resolveOne(f.connectorId).basePath}`
    for (const name of f.credentials) if (process.env[name] === undefined) env[name] = 'vvpost-mock'
  }
  return { env, mocked: found.map((f) => `${f.connectorId} (${f.url})`), close: () => mock.close() }
}

/**
 * execute_dry_run sem connectorId: o conector sai do request.endpointId escrito como "<conector>.<endpoint>" (a forma do
 * vvpost call e do get_api_catalog { view: "summary" }) ou do endpoint cujo id é único no catálogo. Com connectorId, o
 * prefixo repetido no endpointId é tirado.
 */
function withConnectorFromEndpoint(args: Record<string, unknown>, ws: LoadedWorkspace): Record<string, unknown> {
  const request = args['request'] as { endpointId?: unknown } | undefined
  const ref = typeof request?.endpointId === 'string' ? request.endpointId : undefined
  const given = typeof args['connectorId'] === 'string' ? args['connectorId'] : undefined
  // Conector filho tem ponto no id (microblog-api.users): o prefixo mais longo que é um conector com o endpoint; o nome
  // curto do filho (users.listar) vale quando só um conector termina nele.
  const hasEndpoint = (id: string, endpoint: string) => {
    try {
      return resolveConnector(id, ws.connectors).endpoints.some((e) => e.id === endpoint)
    } catch {
      return false
    }
  }
  const split = (r: string | undefined): [string, string] | undefined => {
    for (let dot = r ? r.lastIndexOf('.') : -1; r && dot > 0; dot = r.lastIndexOf('.', dot - 1)) {
      const head = r.slice(0, dot)
      const tail = r.slice(dot + 1)
      const ids = ws.connectors.has(head) ? [head] : [...ws.connectors.keys()].filter((id) => id.endsWith(`.${head}`))
      const found = ids.filter((id) => hasEndpoint(id, tail))
      if (found.length === 1 || (ids.length === 1 && ids[0] === head)) return [found[0] ?? head, tail]
    }
    return undefined
  }
  // Lote: os itens com "<conector>.<endpoint>" do mesmo conector dão o connectorId e ficam com o nome curto.
  const items = Array.isArray(args['requests']) ? (args['requests'] as { endpointId?: unknown }[]) : undefined
  if (!request && items?.length) {
    const parts = items.map((i) => (typeof i?.endpointId === 'string' && !(given && hasEndpoint(given, i.endpointId)) ? split(i.endpointId) : undefined))
    const owners = new Set(parts.filter((x) => x).map((x) => x![0]))
    const owner = owners.size === 1 ? [...owners][0]! : undefined
    if (owner && (!given || given === owner)) return { ...args, connectorId: owner, requests: items.map((i, n) => (parts[n] ? { ...i, endpointId: parts[n]![1] } : i)) }
    if (given) return args
  }
  const [prefix, rest] = split(ref) ?? []
  if (given) return prefix === given ? { ...args, request: { ...request, endpointId: rest } } : args
  if (prefix) return { ...args, connectorId: prefix, request: { ...request, endpointId: rest } }
  const owners = ref
    ? [...ws.connectors.keys()].filter((id) => {
        try {
          return resolveConnector(id, ws.connectors).endpoints.some((e) => e.id === ref)
        } catch {
          return false
        }
      })
    : []
  if (owners.length === 1) return { ...args, connectorId: owners[0] }
  throw new ToolError(owners.length > 1 ? `o endpoint "${ref}" existe em ${owners.join(', ')}: use connectorId ou "<conector>.${ref}"` : 'falta connectorId (ou request.endpointId como "<conector>.<endpoint>")', {
    code: 'INVALID_ARGUMENT',
    hint: `conectores: ${[...ws.connectors.keys()].join(', ')}`
  })
}

/** O nome que a auth do conector cita e o ambiente não tem → a variável do ambiente que vale só nesta chamada. */
const aliasSchema = { type: 'object', description: '{"VAR_DO_CONECTOR":"VAR_DO_AMBIENTE"} só nesta chamada.' }

const executeDryRun: McpTool = {
  name: 'execute_dry_run',
  title: 'Executar testes pelo motor do VVPost',
  description:
    'Roda requisições (herança e auth). Sem request: os cenários do conector. Com request: um endpoint com overrides e assertions. Lote (requests, data, where): resumo e o select de cada item. Cenários: só falhas e mudanças. plan: true só monta. Overrides não citam segredos. PII vem como [REDACTED_PII:<tipo>].',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connectorId: { type: 'string' },
      environmentIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'Vazio: sem ambiente.'
      },
      endpointId: { type: 'string', description: 'Só os cenários deste endpoint.' },
      filter: testFilterSchema,
      profile: profileSchema,
      baseline: baselineSchema,
      scenarioIds: { type: 'array', items: { type: 'string' }, description: 'Só estes cenários do endpoint ($sem-credencial: o gate de acesso, 401/403 sem credencial).' },
      request: { $ref: '#/$defs/req', description: 'Requisição avulsa.' },
      requests: { type: 'array', items: { $ref: '#/$defs/req' }, description: 'Lote de request; id, capture e dependsOn só aqui.' },
      data: { type: ['array', 'string'], description: 'Massa (objetos ou CSV/JSON): roda por linha, com {{coluna}}.' },
      where: { type: 'array', items: { $ref: '#/$defs/assert' }, description: 'Só volta o que bate (resposta mascarada).' },
      concurrency: { type: 'integer', description: `Padrão 4, até ${BATCH_MAX_CONCURRENCY}.` },
      stopOnFailure: { type: 'boolean' },
      detail: { type: ['boolean', 'array'], items: { type: 'string' }, description: 'true ou ["<endpoint>/<cenário>"].' },
      plan: { type: 'boolean' },
      baseUrl: { type: 'string', description: 'API local (http://localhost:3000).' },
      startApi: { type: 'boolean', description: 'Sobe a API (npm start), roda e para.' },
      variableAliases: aliasSchema
    },
    // Uma definição por formato, citada por request, requests e where: o schema inteiro sem repetir no tools/list.
    $defs: {
      req: {
        type: 'object',
        required: ['endpointId'],
        additionalProperties: false,
        properties: {
          endpointId: { type: 'string' },
          overrides: overridesSchema,
          assertions: { type: 'array', items: { $ref: '#/$defs/assert' } },
          select: selectSchema,
          aggregate: aggregateSchema,
          id: { type: 'string' },
          capture: { type: 'object' },
          dependsOn: { type: 'array' }
        }
      },
      assert: assertionSchema
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  async call(args, ctx) {
    const aliases: VariableAliasUse[] = []
    const out = await (async () => {
    if (args['startApi'] === true) return withLocalApi(args, ctx, (a) => executeDryRun.call(a, ctx))
    let ws = await load(ctx)
    args = withConnectorFromEndpoint(args, ws)
    const connectorId = String(args['connectorId'])
    // Um perfil entra como os argumentos que ele resume; os da chamada valem por cima (o filter soma).
    const profile = await toolProfile(args, ws)
    if (profile) {
      const s = profile.select ?? {}
      if (args['request'] || args['requests']) throw new ToolError('profile vale para os cenários do conector, sem request e requests', { code: 'INVALID_ARGUMENT' })
      if (s.connectors?.length ? !s.connectors.includes(connectorId) : !!s.flows?.length) {
        throw new ToolError(`o perfil "${profile.id}" não escolhe cenários de "${connectorId}"`, {
          code: 'INVALID_ARGUMENT',
          hint: s.connectors?.length ? `conectores do perfil: ${s.connectors.join(', ')}` : `o perfil escolhe só fluxos (${s.flows!.join(', ')}): use execute_flow`
        })
      }
      try {
        ws = withProfileVars(ws, profile)
      } catch (err) {
        throw new ToolError((err as Error).message, { code: 'INVALID_ARGUMENT' })
      }
      args = {
        ...args,
        ...(!(args['environmentIds'] as unknown[] | undefined)?.length && { environmentIds: profileEnvironments(ws, profile) }),
        ...(args['concurrency'] === undefined && profile.concurrency !== undefined && { concurrency: profile.concurrency }),
        ...(args['data'] === undefined && profile.data !== undefined && { data: profile.data })
      }
    }
    // A trava de destinos confere o destino do catálogo: o baseUrl daqui só aceita a API local (startApi sobe numa
    // porta livre a cada chamada), e a porta dela não é um destino a aprovar (decisão do Victor, 06/12).
    const gateWs = ws
    if (args['baseUrl'] !== undefined) ws = withLocalBaseUrl(ws, connectorId, args['baseUrl'])
    let connector
    try {
      connector = resolveConnector(connectorId, ws.connectors)
    } catch (err) {
      // Os ids certos vão no hint: o agente acerta na próxima chamada sem ler o catálogo.
      throw new ToolError((err as Error).message, { code: 'NOT_FOUND', hint: `conectores: ${[...ws.connectors.keys()].join(', ')}` })
    }
    const givenEnvs = Array.isArray(args['environmentIds']) ? (args['environmentIds'] as string[]) : []
    const soleEnv = givenEnvs.length ? undefined : soleAllowedEnvironment(ws, ctx)
    const environmentIds = soleEnv ? [soleEnv] : givenEnvs
    for (const id of environmentIds) {
      if (!ws.environments.has(id)) throw new ToolError(`ambiente "${id}" não existe no workspace`, { code: 'NOT_FOUND', hint: `ambientes: ${[...ws.environments.keys()].join(', ')}` })
    }
    ws = aliased(ws, args['variableAliases'], environmentIds, [{ ...connector, endpoints: undefined }], aliases)
    const endpointIds = `endpoints de ${connectorId}: ${connector.endpoints.map((e) => `${e.id} (${e.method} ${e.path})`).join(', ')}`
    const plan = args['plan'] === true || !!ctx.readOnly
    if (!plan && ctx.allowEnvironments) {
      const blocked = (environmentIds.length ? environmentIds : ['']).filter((id) => !ctx.allowEnvironments!.has(id))
      if (blocked.length) {
        throw blockedByAllowEnv(ws, ctx.allowEnvironments, `execução bloqueada no(s) ambiente(s) ${blocked.map((id) => (id ? `"${id}"` : '(sem ambiente)')).join(', ')} pela configuração do servidor MCP`)
      }
    }
    if (!plan) refuseProtected(ws, environmentIds, ctx)

    const request = args['request'] as
      | { endpointId: string; overrides?: Scenario['overrides']; assertions?: Assertion[]; select?: string[]; aggregate?: AggregateSpec }
      | undefined
    const requests = args['requests'] as BatchItem[] | undefined
    if (request && requests) throw new ToolError('use request ou requests, não os dois', { code: 'INVALID_ARGUMENT' })
    const onlyInBatch = request && ['id', 'capture', 'dependsOn'].filter((k) => k in request)
    if (onlyInBatch?.length) throw new ToolError(`request não tem ${onlyInBatch.join(', ')}: são dos itens de requests`, { code: 'INVALID_ARGUMENT' })
    if (request?.aggregate !== undefined) {
      const spec = normalizeAggregate(request.aggregate)
      if (typeof spec === 'string') throw new ToolError(`request.${spec}`, { code: 'INVALID_ARGUMENT' })
      request.aggregate = spec
    }
    if (requests !== undefined && (!Array.isArray(requests) || !requests.length)) throw new ToolError('requests precisa ser uma lista com ao menos um item', { code: 'INVALID_ARGUMENT' })
    const where = args['where'] as Assertion[] | undefined
    const secrets = secretVariables(ws)
    const data = await batchData(args, ws, secrets)
    if (data) assertNoSecretRefs(data.rows, secrets, 'data')
    if (where !== undefined) checkAssertions(where, 'where')
    if (where) assertNoSecretRefs(where, secrets, 'where')
    // Lote: o resumo no lugar das respostas inteiras.
    const batch = !!requests || !!data || !!where
    const items = requests ?? (batch && request ? [{ ...request, id: request.endpointId }] : undefined)
    const adhoc = items && batchScenarios(items)
    const jobs: { endpoint: Endpoint; scenario: Scenario; adhoc: boolean }[] = []
    let excluded: { id: string; reason: string }[] | undefined
    if (adhoc) {
      items!.forEach((item, i) => {
        if (!connector.endpoints.some((e) => e.id === item.endpointId)) {
          throw new ToolError(`requests[${i}]: endpoint "${item.endpointId}" não existe em "${connectorId}"`, { code: 'NOT_FOUND', hint: endpointIds })
        }
        assertNoSecretRefs(item.overrides ?? {}, secrets, `requests[${i}].overrides`)
        assertNoSecretRefs(item.assertions ?? [], secrets, `requests[${i}].assertions`)
      })
      for (const { endpointId, scenario } of adhoc) jobs.push({ endpoint: connector.endpoints.find((e) => e.id === endpointId)!, scenario, adhoc: true })
    } else if (request) {
      const endpoint = connector.endpoints.find((e) => e.id === request.endpointId)
      if (!endpoint) throw new ToolError(`endpoint "${request.endpointId}" não existe em "${connectorId}"`, { code: 'NOT_FOUND', hint: endpointIds })
      assertNoSecretRefs(request.overrides ?? {}, secretVariables(ws), 'request.overrides')
      assertNoSecretRefs(request.assertions ?? [], secretVariables(ws), 'request.assertions')
      jobs.push({
        endpoint,
        scenario: {
          id: 'mcp',
          name: 'Requisição da IA',
          ...(request.overrides && { overrides: request.overrides }),
          // Sem asserções da IA, só a resposta volta; o schema do arquivo exige ao menos uma.
          assertions: (request.assertions ?? []) as Scenario['assertions']
        },
        adhoc: true
      })
    } else {
      const endpointId = typeof args['endpointId'] === 'string' ? args['endpointId'] : undefined
      const scenarioIds = Array.isArray(args['scenarioIds']) ? new Set(args['scenarioIds'] as string[]) : undefined
      if (endpointId && !connector.endpoints.some((e) => e.id === endpointId)) {
        throw new ToolError(`endpoint "${endpointId}" não existe em "${connectorId}"`, { code: 'NOT_FOUND', hint: endpointIds })
      }
      const filter = toolFilter(args['filter'], profileTestFilter(profile))
      const all = connector.endpoints.flatMap((endpoint) => {
        const access = accessCheckScenario(endpoint)
        return [...(endpoint.scenarios ?? []), ...(access ? [access] : [])].map((scenario) => ({ endpoint, scenario, key: `${endpoint.id}/${scenario.id}` }))
      })
      // O --scenario do perfil: "<endpoint>" ou "<endpoint>/<cenário>".
      const only = profile?.select?.scenarios?.length ? new Set(profile.select.scenarios) : undefined
      const inScope = (e: Endpoint, s: Scenario) =>
        (!endpointId || e.id === endpointId) && (!scenarioIds || scenarioIds.has(s.id)) && (!only || only.has(e.id) || only.has(`${e.id}/${s.id}`))
      let picked: Set<string> | undefined
      if (filter) {
        const items = new Map<string, TestItem>(all.map((j) => [j.key, scenarioItem(connectorId, j.endpoint.id, j.scenario)]))
        const deps = new Map(all.map((j) => [j.key, j.scenario.dependsOn ?? []]))
        const scope = new Set(all.filter((j) => inScope(j.endpoint, j.scenario)).map((j) => j.key))
        const result = applyFilter(items, (id) => deps.get(id) ?? [], filter, (id) => scope.has(id))
        picked = new Set(result.chosen)
        excluded = result.excluded
      }
      for (const j of all) {
        if (picked ? picked.has(j.key) : inScope(j.endpoint, j.scenario)) jobs.push({ endpoint: j.endpoint, scenario: j.scenario, adhoc: false })
      }
      if (!jobs.length) {
        throw new ToolError(
          excluded?.length
            ? `o filtro tirou todos os cenários escolhidos: ${excluded.map((e) => `${e.id} (${e.reason})`).join(', ')}`
            : 'nenhum cenário encontrado com esses filtros; use "request" para uma requisição avulsa'
        )
      }
    }
    const methods = ctx.guard?.policy.allowMethods
    const blockedMethod = !plan && methods && jobs.find((j) => !methods.has(j.endpoint.method))
    if (blockedMethod) {
      throw new ToolError(
        `${blockedMethod.endpoint.method} ${blockedMethod.endpoint.id} bloqueado pela configuração do servidor MCP (métodos permitidos: ${[...methods].join(', ')}); use plan: true`
      )
    }
    const marks = plan ? {} : await readReviewMarks(ctx.workspaceDir)
    if (marks[connectorId]) {
      throw new ToolError(
        `"${connectorId}" teve auth, destino ou credenciais alterados pela IA e ainda não foi revisado` +
          (ctx.centralReview ? `: ${CENTRAL_REVIEW}` : ' pelo usuário: até ele salvar o conector no editor do Catálogo do app, só plan: true é aceito')
      )
    }
    // A chave só vai para os destinos que a pessoa aprovou (o cofre guarda a lista): trocar o baseUrl
    // no disco, sem passar pela revisão, não leva o segredo para outro host.
    const offTarget = plan ? null : await destinationGate(gateWs, connectorId, environmentIds)
    if (offTarget) throw new ToolError(offTarget, { code: 'POLICY_DENIED' })
    // Um endpoint que é um fluxo de requisição segue a marca do fluxo (ex.: insecureTls ligado pela IA).
    const flowFiles = new Set(jobs.map((j) => ws.flowSources?.get(`${connectorId}/${j.endpoint.id}`)).filter((f): f is string => !!f))
    if (flowFiles.size && Object.keys(marks).some((k) => k.startsWith('flow:'))) {
      const pending = (await loadFlows(ws.dir)).flows.find((f) => flowFiles.has(f.file) && marks[flowReviewKey(f.flow.id)])
      if (pending) {
        throw new ToolError(
          `o fluxo "${pending.flow.id}" (${pending.file}), de onde vem o endpoint, foi alterado pela IA e ainda não foi revisado` +
            (ctx.centralReview ? `: ${CENTRAL_REVIEW}` : ' pelo usuário: até ele revisar no app, só plan: true é aceito')
        )
      }
    }
    const runs = jobs.length * Math.max(environmentIds.length, 1) * (data?.rows.length ?? 1)
    const budget = ctx.maxRequests ?? MCP_MAX_REQUESTS
    if (runs > budget) throw new ToolError(`${runs} execuções pedidas; o limite por chamada é ${budget} (--max-requests no servidor MCP)`)

    if (plan) {
      return {
        mode: 'plan',
        ...(ctx.readOnly && { note: 'servidor MCP em modo somente leitura: nada é enviado' }),
        ...(batch && { executions: runs, ...(data && { iterations: data.rows.length }) }),
        ...(excluded?.length && { excluded }),
        requests: (environmentIds.length ? environmentIds : ['']).flatMap((environmentId) =>
          jobs.map(({ endpoint, scenario, adhoc }) => ({
            environmentId,
            endpointId: endpoint.id,
            ...((!adhoc || items) && { scenarioId: scenario.id }),
            ...planRequest(ws, connectorId, endpoint, scenario, environmentId, ctx.pii)
          }))
        )
      }
    }

    if (request && !batch) {
      const results = []
      const seen = new Set<string>()
      for (const environmentId of environmentIds.length ? environmentIds : ['']) {
        results.push(await runAdhoc(ws, connectorId, jobs[0]!.endpoint, jobs[0]!.scenario, environmentId, ctx, request.select, seen, request.aggregate))
      }
      return { mode: 'request', results }
    }

    const runId = `mcp:${crypto.randomUUID()}`
    const seenHints = new Set<string>()
    const scenarioKeys = jobs.map((j) => `${j.endpoint.id}/${j.scenario.id}`)
    const concurrency = typeof args['concurrency'] === 'number' ? Math.min(Math.max(Math.floor(args['concurrency']), 1), BATCH_MAX_CONCURRENCY) : undefined
    // O select de cada execução vem do item (o id do cenário).
    const selectByScenario = new Map((adhoc ?? []).filter((a) => a.select).map((a) => [a.scenario.id, a.select!]))
    const aggregateByScenario = new Map((adhoc ?? []).filter((a) => a.aggregate).map((a) => [a.scenario.id, a.aggregate!]))
    const observer = batch ? batchObserver(ctx, (id) => selectByScenario.get(id), where, (id) => aggregateByScenario.get(id)) : undefined
    if (args['baseline'] !== undefined && batch) throw new ToolError('baseline vale para os cenários do conector, sem requests, data e where', { code: 'INVALID_ARGUMENT' })
    // A referência sai antes de rodar: depois, a execução de agora já estaria no Histórico.
    const base =
      args['baseline'] === 'last'
        ? ((await ctx.runs?.baseline(runSelection({ source: 'scenarios', ...(profile && { profileId: profile.id }), selection: scenarioSelection(connectorId, environmentIds) }))) ?? null)
        : undefined
    ctx.runs?.scenariosStarted({ runId, connectorId, environmentIds: environmentIds.length ? environmentIds : [''], scenarioKeys, ...(batch && { batch: true }) })
    const report = await runScenarios(
      {
        runId,
        connectorId,
        environmentIds,
        scenarioKeys,
        ...(data && { data }),
        ...(adhoc && { accessCheck: false })
      },
      {
        workspace: ws,
        auth: ctx.auth,
        http: ctx.http,
        signal: ctx.signal,
        ...(ctx.guard && { guard: withBudget(ctx.guard, budget) }),
        ...(concurrency && { concurrency }),
        ...(args['stopOnFailure'] === true && { stopOnFailure: true }),
        ...(adhoc && { adhoc, assertOn: maskedForAssertions(ctx) }),
        // Lote: uma fila por ambiente, prazo do lote inteiro e 429 repetido com Retry-After.
        ...(batch && { concurrencyPerEnvironment: true, deadlineMs: BATCH_DEADLINE_MS, retry: BATCH_RETRY }),
        ...(observer && { observe: observer.observe }),
        onCapture: hideSensitiveCaptures(ctx.sanitizer)
      }
    )
    await ctx.runs?.scenariosFinished(
      report,
      batch ? { batch: true, title: `Lote do agente em ${connectorId} (${report.results.length} execuções)` } : profile ? { profileId: profile.id } : undefined
    )
    if (observer) {
      return summarizeBatch({
        connectorId,
        report,
        seen: observer.seen,
        aggregates: observer.aggregates,
        planned: jobs.length * Math.max(environmentIds.length, 1),
        ...(where?.length && { where: true }),
        ...(data && { data }),
        ...(excluded?.length && { excluded }),
        text: (v) => ctx.sanitizer.text(ctx.pii.text(v))
      })
    }
    const compared = await toolComparison(ctx, base, { startedAt: report.startedAt, durationMs: report.durationMs, environments: environmentIds, scenarios: [report], flows: [], canceled: report.canceled })
    // detail: true (tudo) ou as chaves "<endpoint>/<cenário>" (ou só "<endpoint>") que vêm inteiras.
    const detailKeys = Array.isArray(args['detail']) ? new Set((args['detail'] as unknown[]).map(String)) : null
    const detailed = (r: ScenarioResult) => args['detail'] === true || !!detailKeys?.has(`${r.endpointId}/${r.scenarioId}`) || !!detailKeys?.has(r.endpointId)
    // A rodada anterior dos mesmos cenários na sessão: o que continuou passando não volta linha por linha.
    const keyOf = (r: ScenarioResult) => `${r.endpointId}/${r.scenarioId}${r.environmentId ? `@${r.environmentId}` : ''}`
    const memoKey = `scenarios:${connectorId}`
    const before = ctx.memo?.get(memoKey) as Map<string, ScenarioResult['outcome']> | undefined
    const now = new Map(report.results.map((r) => [keyOf(r), r.outcome]))
    ctx.memo?.set(memoKey, new Map([...(before ?? []), ...now]))
    let unchanged = 0
    const fixed: string[] = []
    // Cenário com massa (data): uma linha por cenário com a contagem, e só as linhas que divergem.
    const tables = new Map<string, { endpointId: string; scenarioId: string; environmentId?: string; rows: number; passed: number; diverging: Record<string, unknown>[] }>()
    for (const r of report.results) {
      if (r.row === undefined) continue
      const key = keyOf(r)
      const table = tables.get(key) ?? { endpointId: r.endpointId, scenarioId: r.scenarioId, ...(environmentIds.length > 1 && { environmentId: r.environmentId }), rows: 0, passed: 0, diverging: [] }
      tables.set(key, table)
      table.rows++
      if (r.outcome === 'passed') table.passed++
      else if (table.diverging.length < MAX_DIVERGING_ROWS) {
        table.diverging.push({
          row: r.row,
          ...(r.status !== undefined && { status: r.status }),
          ...(r.error && { error: ctx.sanitizer.text(ctx.pii.text(`${r.error.code}: ${r.error.message}`)) }),
          failed: r.assertions.filter((a) => !a.passed).map((a) => ctx.sanitizer.text(ctx.pii.text(a.message)))
        })
      }
    }
    const tableLines = [...tables.values()].map(({ diverging, ...t }) => ({
      ...t,
      ...(t.rows - t.passed > diverging.length && { moreDiverging: t.rows - t.passed - diverging.length }),
      ...(diverging.length && { diverging })
    }))
    const results = report.results.flatMap((r): Record<string, unknown>[] => {
      if (r.row !== undefined) return []
      const was = before?.get(keyOf(r))
      if (r.outcome === 'passed' && !detailed(r)) {
        if (was === 'passed') {
          unchanged++
          return []
        }
        if (was) fixed.push(keyOf(r))
        return [
          {
            endpointId: r.endpointId,
            scenarioId: r.scenarioId,
            ...(environmentIds.length > 1 && { environmentId: r.environmentId }),
            outcome: r.outcome,
            ...(r.status !== undefined && { status: r.status }),
            ...(r.captures && { captured: Object.keys(r.captures) })
          }
        ]
      }
      const last = r.requestId ? ctx.http.lastResponse?.(r.requestId) : undefined
      const scenario = connector.endpoints.find((e) => e.id === r.endpointId)?.scenarios?.find((x) => x.id === r.scenarioId)
      const full: ReturnType<typeof withPreview> & { body?: string } = withPreview(maskResult(r, ctx.pii, scenario?.capture), last?.ok ? last.response : undefined, ctx.sanitizer, ctx.pii)
      const cutActual = (a: (typeof full.assertions)[number]) => (typeof a.actual === 'string' && a.actual.length > ACTUAL_CHARS ? { ...a, actual: `${a.actual.slice(0, ACTUAL_CHARS)}…` } : a)
      // Falha sem detail: as asserções que falharam, o status e o corpo cortado; headers e auth só a pedido.
      const { requestId: _id, responseHeaders: _h, auth: _a, ...lean } = full
      const shown = detailed(r)
        ? { ...omitRequestId(full), ...(full.body !== undefined && { body: cut(full.body, SCENARIO_BODY_CHARS) }), assertions: full.assertions.map(cutActual) }
        : {
            ...lean,
            ...(full.body !== undefined && { body: cut(full.body, SCENARIO_BODY_CHARS) }),
            assertions: full.assertions.filter((a) => !a.passed).map(cutActual)
          }
      return [r.hints ? { ...shown, hints: aiHints(r.hints, seenHints, ctx) } : shown]
    })
    return {
      mode: 'scenarios',
      connectorId,
      durationMs: report.durationMs,
      totals: report.totals,
      ...compared,
      ...(excluded?.length && { excluded }),
      ...(report.error !== undefined && { error: ctx.pii.text(report.error) }),
      ...(report.canceled && { canceled: true }),
      ...(unchanged && { unchangedPassed: unchanged, note: `${unchanged} cenário(s) seguem passando como na rodada anterior e não foram listados` }),
      ...(fixed.length && { fixed }),
      // Passou: uma linha. O detalhe (headers, corpo, todas as asserções) só com detail; a falha traz o que falhou.
      results,
      ...(tableLines.length && { tables: tableLines })
    }
    })()
    return withAliasNote(out, aliases)
  }
}

/** Linhas divergentes de um cenário com massa que vêm na resposta; o resto só contado. */
const MAX_DIVERGING_ROWS = 20

const omitRequestId = <T extends { requestId?: unknown }>({ requestId: _id, ...rest }: T) => rest

/**
 * Dicas vivas devolvidas à IA: a prévia (sanitizada e curta) só na primeira vez que a mesma
 * dica aparece na chamada; nas outras, só o título e a seção, para não gastar tokens.
 */
function aiHints(hints: readonly HintMatch[], seen: Set<string>, ctx: Pick<ToolContext, 'sanitizer' | 'pii'>): HintMatch[] {
  const clean = (text: string) => ctx.sanitizer.text(ctx.pii.text(text))
  return hints.map(({ preview, ...raw }) => {
    const key = `${raw.doc}|${raw.row ?? ''}`
    const first = !seen.has(key)
    seen.add(key)
    const h = { ...raw, title: clean(raw.title), ...(raw.row && { row: clean(raw.row) }) }
    return first && preview ? { ...h, preview: cut(clean(preview), HINT_PREVIEW_CHARS) } : h
  })
}

const HINT_PREVIEW_CHARS = 600

/** Corta o texto já sanitizado sem deixar um [REDACTED_SECRET] pela metade. */
export function cut(text: string, max = BODY_PREVIEW_CHARS): string {
  if (text.length <= max) return text
  let head = text.slice(0, max)
  const open = head.lastIndexOf('[')
  if (open > max - REDACTED.length && REDACTED.startsWith(head.slice(open))) head = head.slice(0, open)
  return `${head}…`
}

/**
 * Só os campos pedidos do corpo já sanitizado, como um grep na resposta: o agente lê a lista
 * inteira de pedidos sem o corte do preview e sem escrever um script para filtrar.
 */
export function selectedBody(body: string, paths: string[]): { body?: unknown; selectError?: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return { body: cut(body), selectError: 'a resposta não é JSON: veio o começo do corpo' }
  }
  const pick = (value: unknown, segs: string[]): unknown => {
    if (!segs.length) return value
    const [head, ...rest] = segs as [string, ...string[]]
    if (head === '[]') return Array.isArray(value) ? value.map((v) => pick(v, rest)) : undefined
    if (!value || typeof value !== 'object' || Array.isArray(value) || !(head in value)) return undefined
    const inner = pick((value as Record<string, unknown>)[head], rest)
    return inner === undefined ? undefined : { [head]: inner }
  }
  const merge = (a: unknown, b: unknown): unknown => {
    if (a === undefined) return b
    if (b === undefined) return a
    if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => merge(x, b[i]))
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const out: Record<string, unknown> = { ...(a as Record<string, unknown>) }
      for (const [k, v] of Object.entries(b)) out[k] = merge(out[k], v)
      return out
    }
    return a
  }
  let picked: unknown
  const missing: string[] = []
  for (const path of paths) {
    const segs = path.replace(/\[\]/g, '.[]').split('.').filter(Boolean)
    const one = pick(parsed, segs)
    if (one === undefined) missing.push(path)
    picked = merge(picked, one)
  }
  const text = JSON.stringify(picked ?? null)
  return {
    body: text.length > SELECTED_BODY_CHARS ? cut(text, SELECTED_BODY_CHARS) : (picked ?? null),
    ...(missing.length && { selectError: `sem esses campos na resposta: ${missing.join(', ')}; a resposta é ${shapeOf(parsed)}` })
  }
}

/** A forma do corpo em poucas palavras ({ pedidos: [{ id, status, ... }] }), para o select seguinte acertar o caminho. */
function shapeOf(value: unknown, depth = 0): string {
  if (Array.isArray(value)) return value.length ? `[${shapeOf(value[0], depth)}]` : '[]'
  if (!value || typeof value !== 'object') return value === null ? 'null' : typeof value
  const keys = Object.keys(value)
  if (depth >= 2) return `{ ${keys.slice(0, 8).join(', ')}${keys.length > 8 ? ', ...' : ''} }`
  const parts = keys.slice(0, 12).map((k) => {
    const v = (value as Record<string, unknown>)[k]
    return v && typeof v === 'object' ? `${k}: ${shapeOf(v, depth + 1)}` : k
  })
  return `{ ${parts.join(', ')}${keys.length > 12 ? ', ...' : ''} }`
}

/**
 * Os dados pessoais de um resultado de cenário fora do corpo: o valor de cada asserção e de cada
 * capture pelo caminho de onde veio, a URL, os headers e a mensagem de erro.
 */
function maskResult(result: ScenarioResult, pii: PiiMasker, capture?: Record<string, string>): ScenarioResult {
  return {
    ...result,
    request: { ...result.request, url: pii.text(result.request.url) },
    ...(result.error && { error: { ...result.error, message: pii.text(result.error.message) } }),
    assertions: result.assertions.map((a) => maskAssertion(a, pii)),
    ...(result.captures && {
      captures: Object.fromEntries(Object.entries(result.captures).map(([name, value]) => [name, String(pii.at(capture?.[name] ?? name, value))]))
    }),
    ...(result.responseHeaders && { responseHeaders: pii.sanitize(result.responseHeaders) })
  }
}

/** Asserção com o valor encontrado e o esperado mascarados pelo campo do alvo, também dentro da mensagem. */
function maskAssertion<A extends { target: string; actual?: unknown; expected?: unknown; message: string }>(a: A, pii: PiiMasker): A {
  let message = a.message
  const out = { ...a }
  for (const key of ['actual', 'expected'] as const) {
    const value = a[key]
    if (value === undefined) continue
    const masked = pii.at(a.target, value)
    out[key] = masked as A[typeof key]
    // A mensagem cita o valor ("esperado "x", recebido "y""): sai junto quando o campo é marcado.
    if (masked !== value && (typeof value === 'string' || typeof value === 'number') && String(value)) {
      message = message.split(String(value)).join(String(masked))
    }
  }
  out.message = pii.text(message)
  return out
}

/**
 * Substitui o começo do corpo pelo corpo inteiro sanitizado e só então cortado: um segredo no limite do corte não sai pela metade.
 * Os dados pessoais saem antes, com o corpo ainda inteiro (JSON parseável).
 */
function withPreview(result: ScenarioResult, response: HttpResponseData | undefined, sanitizer: SecretSanitizer, pii: PiiMasker) {
  const { bodyPreview, ...rest } = result
  if (!response) return bodyPreview === undefined ? rest : { ...rest, body: cut(sanitizer.text(pii.text(bodyPreview))) }
  return {
    ...rest,
    body: cut(sanitizer.text(pii.text(response.body))),
    ...(response.truncated && { bodyTruncatedBytes: response.sizeBytes })
  }
}

/** Interpola as variáveis do ambiente para mostrar à IA: segredos viram [REDACTED_SECRET]. */
function shownValues(ws: LoadedWorkspace, environmentId: string): (text: string) => string {
  const { values, missingSecrets } = environmentValues(ws, environmentId || undefined)
  const secrets = secretVariables(ws)
  const shown = new Map([...values].map(([k, v]) => [k, secrets.has(k) ? REDACTED : v]))
  for (const name of missingSecrets) shown.set(name, REDACTED)
  const scope: VariableScope = { values: shown }
  return (text: string) => {
    try {
      return interpolate(text, scope)
    } catch (err) {
      return `${text} (${(err as Error).message})`
    }
  }
}

/**
 * Para onde vai o pedido de token ou de login da auth, já resolvido. Um caminho relativo
 * junta com a baseUrl inteira (com o caminho dela, sem o basePath): a nota diz isso quando
 * a baseUrl tem caminho, que é onde a URL costuma surpreender.
 */
function authTarget(connector: ReturnType<typeof resolveConnector>, v: (text: string) => string) {
  const auth = connector.auth?.config
  const raw = auth?.type === 'oauth2' ? auth.tokenUrl : auth?.type === 'login' ? auth.request.url : undefined
  if (raw === undefined) return {}
  const field = auth!.type === 'oauth2' ? 'tokenUrl' : 'loginUrl'
  const base = connector.baseUrl === undefined ? undefined : v(connector.baseUrl)
  let url: string
  try {
    url = resolveUrl(v(raw), base, field)
  } catch (err) {
    return { [field]: `${raw} (${(err as Error).message})` }
  }
  let basePath = ''
  try {
    basePath = base ? new URL(base).pathname.replace(/\/+$/, '') : ''
  } catch {
    // baseUrl com variável sem valor: sem nota
  }
  const relative = !/^https?:\/\//i.test(v(raw))
  return {
    [field]: url,
    ...(relative && basePath && {
      [`${field}Note`]: `${raw} é relativo e entra depois da baseUrl inteira (${base}); para a raiz do host, use a URL absoluta no conector`
    })
  }
}

/** Com a revisão central, quem aprova é o console do Control Plane: o pedido já foi aberto. */
const CENTRAL_REVIEW = 'a política da organização manda aprovar no console do Control Plane (o pedido de revisão já foi aberto); até lá, só plan: true é aceito'

/** Requisição como seria enviada, com os segredos no lugar de {{VAR}} trocados por [REDACTED_SECRET]. */
/**
 * Ambiente protegido (produção, docs/security-model.md): a IA só lê e valida, nem com --allow-env.
 * Quem libera é o arquivo do ambiente, com "protected": false.
 */
/**
 * O ambiente de uma chamada sem ambiente quando o servidor só deixa disparar em um (--allow-env com um id): sem isso,
 * a chamada sem environmentIds era bloqueada e o agente não sabia em qual rodar (VVBuilder, 09/12).
 */
export function soleAllowedEnvironment(ws: LoadedWorkspace, ctx: Pick<ToolContext, 'allowEnvironments'>): string | undefined {
  const allowed = [...(ctx.allowEnvironments ?? [])].filter(Boolean)
  return allowed.length === 1 && ws.environments.has(allowed[0]!) ? allowed[0] : undefined
}

/**
 * O erro do --allow-env diz em que ambiente o servidor deixa disparar e, quando ele não existe no workspace, como criar.
 * No teste do zero até a entrega (14/12) o VVBuilder subiu o MCP com --allow-env env.dev, o passo spec criou só o
 * local, e o agente recebia "use plan: true" em toda chamada, sem saber que faltava o ambiente.
 */
export function blockedByAllowEnv(ws: LoadedWorkspace, allowed: ReadonlySet<string>, message: string): ToolError {
  const ids = [...allowed].filter(Boolean)
  const missing = ids.filter((id) => !ws.environments.has(id))
  const list = (xs: string[]) => xs.map((id) => `"${id}"`).join(', ')
  const existing = [...ws.environments.keys()]
  if (!ids.length) return new ToolError(`${message}; use plan: true`, { code: 'BLOCKED' })
  if (missing.length === ids.length) {
    return new ToolError(
      `${message}: o servidor só dispara em ${list(ids)}, que não existe no workspace; crie com edit_project e use esse ambiente, ou plan: true`,
      {
        code: 'BLOCKED',
        hint: `edit_project { ops: [{ op: "upsertEnvironment", environment: { id: "${missing[0]}", name: "${missing[0]}", variables } }] }, com as variáveis que os conectores usam${existing.length ? ` (copie de ${list(existing)})` : ''}; segredo só pelo nome`
      }
    )
  }
  return new ToolError(`${message}: o servidor só dispara em ${list(ids)}; use um deles em environmentIds, ou plan: true`, { code: 'BLOCKED' })
}

export function refuseProtected(ws: LoadedWorkspace, environmentIds: readonly string[], ctx: Pick<ToolContext, 'protectedEnvironments'>) {
  // A política central protege por id e não é desfeita pelo "protected": false do arquivo.
  const hit = environmentIds.map((id) => ws.environments.get(id)).filter((e) => isProtectedEnvironment(e) || (!!e && !!ctx.protectedEnvironments?.has(e.id)))
  if (hit.length) {
    throw new ToolError(
      `${hit.map((e) => `"${e!.id}"`).join(', ')} ${hit.length === 1 ? 'é ambiente protegido' : 'são ambientes protegidos'} (produção): a IA só monta e valida; use plan: true. O disparo é do usuário, no app`
    )
  }
}

function planRequest(ws: LoadedWorkspace, connectorId: string, endpoint: Endpoint, scenario: Scenario, environmentId: string, pii: PiiMasker) {
  let built
  try {
    built = buildScenarioRequest(endpoint, scenario)
  } catch (err) {
    return { error: (err as Error).message }
  }
  const connector = resolveConnector(connectorId, ws.connectors)
  const v = shownValues(ws, environmentId)
  const inheritHeaders = built.options.inheritHeaders !== false
  const dropped = new Set((built.options.dropHeaders ?? []).map((n) => n.toLowerCase()))
  const anonymous = !!built.options.anonymous
  const inherited: HttpHeader[] = inheritHeaders
    ? Object.entries(connector.headers)
        .filter(([name]) => !dropped.has(name.toLowerCase()) && !(anonymous && isCredentialHeader(name)))
        .map(([name, value]) => ({ name, value }))
    : []
  const headers = mergeHeaders(inherited, built.headers)
  const url = connector.baseUrl === undefined ? built.url : joinPath(connector.baseUrl, connector.basePath, built.url)
  const authConfig = connector.auth?.config
  const authHeader = authConfig && authHeaderName(authConfig)
  const authOff = anonymous || !inheritHeaders || (authHeader !== undefined && dropped.has(authHeader.toLowerCase()))
  return {
    method: built.method,
    url: pii.text(v(url)),
    headers: pii.sanitize(headers.map((h) => ({ name: h.name, value: v(h.value) }))),
    ...(built.body !== undefined && { body: pii.text(v(built.body)) }),
    ...(built.payload && { payload: pii.sanitize(built.payload) }),
    auth: authConfig && !authOff ? `${describeAuth(authConfig)} (aplicada pelo VVPost no envio)` : anonymous ? 'nenhuma: o endpoint é público (requiresAuth: false) e vai sem credencial' : 'nenhuma',
    ...(authConfig && !authOff && authTarget(connector, v)),
    ...((endpoint.insecureTls ?? connector.tls?.config.insecure) && { tls: 'sem verificar o certificado do servidor (insecureTls do endpoint ou tls.insecure do conector)' }),
    ...(scenario.dependsOn?.length && { dependsOn: scenario.dependsOn }),
    ...(scenario.capture && { capture: scenario.capture }),
    ...(scenario.assertions.length && { assertions: scenario.assertions })
  }
}

/**
 * Requisição avulsa da IA. As asserções dela rodam sobre a resposta já sanitizada:
 * um `matches` ou `contains` escrito pela IA não consegue adivinhar um segredo
 * refletido pela API letra por letra pelo passou/falhou.
 */
async function runAdhoc(
  ws: LoadedWorkspace,
  connectorId: string,
  endpoint: Endpoint,
  scenario: Scenario,
  environmentId: string,
  ctx: ToolContext,
  select?: string[],
  seenHints = new Set<string>(),
  aggregate?: AggregateSpec
) {
  const hintDocs = endpoint.hints?.length ? await loadHintDocs(ws.dir, endpoint.hints) : undefined
  const hintsOf = (subject: HintSubject) => {
    const found = matchHints(endpoint.hints, subject, hintDocs)
    return found.length ? { hints: aiHints(found, seenHints, ctx) } : {}
  }
  // Como nos fluxos da IA, plugins não sobem pelo MCP: o guard dela não alcança o processo do plugin.
  if (endpoint.plugin) {
    return { environmentId, outcome: 'error', error: databaseSummary(ws, connectorId)
        ? { code: 'PLUGIN_UNAVAILABLE', message: `${endpoint.id} é uma consulta ao banco: use query_database { connectorId: "${connectorId}", queryId: "${endpoint.id}", params }` }
        : { code: 'PLUGIN_UNAVAILABLE', message: `o endpoint usa o adapter ${endpoint.plugin.adapter}; endpoints de plugin rodam pelo app ou pelo CLI` } }
  }
  const sent = await sendAdhoc(ws, connectorId, endpoint, scenario, environmentId, ctx)
  if ('configError' in sent) return { environmentId, outcome: 'error', error: { code: 'CONFIG_ERROR', message: sent.configError } }
  const { built, input, result } = sent
  const request = { method: built.method, url: ctx.pii.text(built.url) }
  const shown = { connectorId, endpointId: endpoint.id, environmentId }
  if (!result.ok) {
    await ctx.runs?.requestFinished(input, result, { ...shown, outcome: 'error' })
    return {
      environmentId,
      outcome: 'error',
      request,
      error: { ...result.error, message: ctx.pii.text(result.error.message) },
      ...(result.auth && { auth: result.auth }),
      ...(result.insecureTls && { insecureTls: INSECURE_TLS_NOTE }),
      ...hintsOf({ code: result.error.code })
    }
  }
  // Dados pessoais e depois credenciais: as asserções da IA rodam sobre a resposta já mascarada.
  const response = ctx.sanitizer.sanitize({
    ...result.response,
    headers: ctx.pii.sanitize(result.response.headers),
    body: ctx.pii.text(result.response.body)
  })
  const subject = toSubject(response)
  const assertions = scenario.assertions.map((a) => maskAssertion(evaluateAssertion(a, subject, endpoint.examples), ctx.pii))
  const outcome = assertions.every((a) => a.passed) ? 'passed' : 'failed'
  await ctx.runs?.requestFinished(input, result, { ...shown, outcome })
  return {
    environmentId,
    outcome,
    request,
    status: response.status,
    durationMs: response.timings.totalMs,
    ...(result.auth && { auth: result.auth }),
    ...(result.insecureTls && { insecureTls: INSECURE_TLS_NOTE }),
    ...(assertions.length && { assertions }),
    ...(aggregate && {
      aggregate:
        response.status < 200 || response.status >= 300
          ? { aggregateError: `status ${response.status}: a conta é sobre resposta de sucesso` }
          : response.truncated
            ? { aggregateError: `a resposta veio cortada (${response.sizeBytes} bytes): a conta ficaria incompleta` }
            : await aggregatePages(ws, connectorId, endpoint, scenario, environmentId, ctx, response.body, aggregate)
    }),
    // Sem conta, o corpo volta: o agente lê o erro.
    ...(aggregate && !select && (response.status < 200 || response.status >= 300) && { body: cut(response.body) }),
    ...(select
      ? response.status >= 200 && response.status < 300 && !response.truncated && !aggregate
        ? await selectPages(ws, connectorId, endpoint, scenario, environmentId, ctx, response.body, select)
        : selectedBody(response.body, select)
      : aggregate
        ? {} : { responseHeaders: response.headers.filter((h) => !TRANSPORT_HEADERS.has(h.name.toLowerCase())), body: cut(response.body) }),
    ...(response.truncated && { bodyTruncatedBytes: response.sizeBytes }),
    ...hintsOf({ status: response.status, response: subject })
  }
}

/** Monta e envia a requisição avulsa da IA, com os scripts do endpoint quando há. */
async function sendAdhoc(ws: LoadedWorkspace, connectorId: string, endpoint: Endpoint, scenario: Scenario, environmentId: string, ctx: ToolContext) {
  let built
  try {
    built = buildScenarioRequest(endpoint, scenario)
  } catch (err) {
    if (err instanceof ConfigError) return { configError: err.message }
    throw err
  }
  const input = {
    id: `mcp:${crypto.randomUUID()}`,
    method: built.method,
    url: built.url,
    headers: built.headers,
    ...(built.body !== undefined && { body: built.body }),
    ...(built.payload && { payload: built.payload }),
    connectorId,
    endpointId: endpoint.id,
    ...(environmentId && { environmentId })
  }
  const headless = { workspace: ws, auth: ctx.auth, http: ctx.http, signal: ctx.signal, ...(ctx.guard && { guard: ctx.guard }) }
  // Com scripts do endpoint ou do conector, a requisição passa por eles, como no app e nos cenários:
  // mandar sem o pre (que pode montar a auth ou assinar) daria uma resposta que o app não daria.
  const result = (await sendWithScripts(input, headless, built.options)) ?? (await sendHeadless(input, headless, built.options))
  return { built, input, result }
}

/**
 * As páginas seguintes de uma resposta paginada (offset ou page, com total ou limite na resposta), cada uma mascarada
 * como a primeira: o VVPost segue até o fim, e o agente não pede página por página. `list` é a lista ("data[]").
 */
async function laterPages(
  ws: LoadedWorkspace,
  connectorId: string,
  endpoint: Endpoint,
  scenario: Scenario,
  environmentId: string,
  ctx: ToolContext,
  firstBody: string,
  list: string | undefined
): Promise<{ bodies: string[]; error?: string; more?: boolean }> {
  const bodies: string[] = []
  let body = firstBody
  let rows = rowCount(body, list)
  let read = rows
  let query: Record<string, string | null> = { ...(scenario.overrides?.query ?? {}) }
  const accepts = (name: string) => name in query || name in (endpoint.query ?? {}) || !!endpoint.queryParams?.some((q) => q.name === name)
  for (;;) {
    let parsed: unknown
    try {
      parsed = JSON.parse(body)
    } catch {
      return { bodies }
    }
    const next = nextPageQuery(parsed, rows, read, query, accepts)
    if (!next) return { bodies }
    if (bodies.length >= MAX_PAGES) return { bodies, more: true }
    const n = bodies.length + 2
    query = { ...query, ...next }
    const sent = await sendAdhoc(ws, connectorId, endpoint, { ...scenario, overrides: { ...scenario.overrides, query } }, environmentId, ctx)
    if ('configError' in sent) return { bodies, error: `página ${n}: ${sent.configError}` }
    const shown = { connectorId, endpointId: endpoint.id, environmentId }
    if (!sent.result.ok) {
      await ctx.runs?.requestFinished(sent.input, sent.result, { ...shown, outcome: 'error' })
      return { bodies, error: `página ${n}: ${ctx.pii.text(sent.result.error.message)}` }
    }
    await ctx.runs?.requestFinished(sent.input, sent.result, { ...shown, outcome: 'passed' })
    const page = ctx.sanitizer.sanitize({ ...sent.result.response, headers: ctx.pii.sanitize(sent.result.response.headers), body: ctx.pii.text(sent.result.response.body) })
    if (page.status < 200 || page.status >= 300) return { bodies, error: `página ${n}: status ${page.status}` }
    if (page.truncated) return { bodies, error: `página ${n}: a resposta veio cortada (${page.sizeBytes} bytes)` }
    body = page.body
    bodies.push(body)
    rows = rowCount(body, list)
    read += rows
  }
}

/** A conta do aggregate sobre todas as páginas. */
async function aggregatePages(ws: LoadedWorkspace, connectorId: string, endpoint: Endpoint, scenario: Scenario, environmentId: string, ctx: ToolContext, firstBody: string, spec: AggregateSpec) {
  const acc = new Aggregator(spec)
  let error = acc.add(firstBody)
  if (error) return { aggregateError: error }
  const later = await laterPages(ws, connectorId, endpoint, scenario, environmentId, ctx, firstBody, spec.from)
  for (const b of later.bodies) if ((error = acc.add(b))) return { aggregateError: error }
  if (later.error) return { aggregateError: later.error }
  return { ...acc.result(), ...(later.more && { morePages: `parou em ${MAX_PAGES + 1} páginas: a conta não tem as seguintes` }) }
}

/** A lista que o select percorre ("data[].text" → "data"), quando ela fica num objeto. */
const selectedList = (select: readonly string[]) => {
  const p = select.find((x) => /^[^[\]]+\[\]/.test(x))
  return p?.slice(0, p.indexOf('[]'))
}

/**
 * O select sobre todas as páginas: as listas das páginas seguintes entram na da primeira. Só quando o agente não
 * escolheu a página (offset, page): pedida uma página, volta aquela.
 */
async function selectPages(ws: LoadedWorkspace, connectorId: string, endpoint: Endpoint, scenario: Scenario, environmentId: string, ctx: ToolContext, firstBody: string, select: string[]) {
  const list = selectedList(select)
  const query = scenario.overrides?.query ?? {}
  if (!list || ['offset', 'skip', 'start', 'page', 'pagina'].some((k) => query[k] != null)) return selectedBody(firstBody, select)
  const later = await laterPages(ws, connectorId, endpoint, scenario, environmentId, ctx, firstBody, `${list}[]`)
  if (!later.bodies.length && !later.error) return selectedBody(firstBody, select)
  const merged = JSON.parse(firstBody) as Record<string, unknown>
  const path = list.split('.')
  const parentOf = (o: Record<string, unknown>) => path.slice(0, -1).reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o) as Record<string, unknown> | undefined
  const target = parentOf(merged)
  const key = path[path.length - 1]!
  for (const b of later.bodies) {
    const items = parentOf(JSON.parse(b) as Record<string, unknown>)?.[key]
    if (target && Array.isArray(target[key]) && Array.isArray(items)) (target[key] as unknown[]).push(...items)
  }
  return {
    ...selectedBody(JSON.stringify(merged), select),
    pages: later.bodies.length + 1,
    ...(later.error && { pagesError: later.error }),
    ...(later.more && { morePages: `parou em ${MAX_PAGES + 1} páginas` })
  }
}

/** Aviso à IA de uma requisição que foi a um https sem verificar o certificado do servidor. */
const INSECURE_TLS_NOTE = 'certificado do servidor não verificado (tls.insecure do conector, insecureTls do endpoint ou --insecure): só para homologação'

/** Headers de transporte, que não dizem nada sobre a API e ficam fora da resposta à IA. */
const TRANSPORT_HEADERS = new Set(['date', 'connection', 'keep-alive', 'transfer-encoding', 'content-length', 'vary', 'server', 'x-powered-by'])

const validateBody: McpTool = {
  name: 'validate_body',
  title: 'Validar corpo com o bodySchema',
  description: 'Confere um corpo de requisição com o bodySchema do endpoint, sem enviar nada. Devolve os problemas com o JSON Pointer de cada campo.',
  inputSchema: {
    type: 'object',
    required: ['connectorId', 'endpointId', 'body'],
    additionalProperties: false,
    properties: {
      connectorId: { type: 'string' },
      endpointId: { type: 'string' },
      body: { description: 'O corpo, como valor JSON ou como texto JSON.' }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    const ws = await load(ctx)
    const body = typeof args['body'] === 'string' ? args['body'] : JSON.stringify(args['body'])
    return validateEndpointBody(ws, String(args['connectorId']), String(args['endpointId']), body)
  }
}

/** Saída de um nó devolvida à IA: sem dados pessoais, sanitizada inteira e só depois cortada, como o corpo dos cenários. */
function nodePreview(value: unknown, ctx: Pick<ToolContext, 'sanitizer' | 'pii'>): string {
  return cut(ctx.sanitizer.text(ctx.pii.text(typeof value === 'string' ? value : JSON.stringify(value))))
}

const executeFlow: McpTool = {
  name: 'execute_flow',
  title: 'Executar um fluxo pelo motor do VVPost',
  description:
    'Roda um fluxo sem gravar nada e devolve cada nó (status, erro, HTTP, saída, logs). Usa a herança e a auth dos conectores. Com cases, roda cada caso (ou caseId, filter, profile, baseline); o dependsOn roda antes. plan: true só lista. Nós de plugin não rodam aqui; código e auth alterados pela IA só rodam depois da revisão no app. PII vem como [REDACTED_PII:<tipo>].',
  inputSchema: {
    type: 'object',
    required: ['flowId'],
    additionalProperties: false,
    properties: {
      flowId: { type: 'string', description: 'Id do fluxo (get_api_catalog).' },
      environmentId: { type: 'string', description: 'Ausente: sem ambiente.' },
      plan: { type: 'boolean' },
      caseId: { type: 'string' },
      startApi: { type: 'boolean' },
      filter: { type: 'object', description: 'O filter do execute_dry_run.' },
      profile: { type: 'string' },
      baseline: baselineSchema,
      variableAliases: { type: 'object' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  async call(args, ctx) {
    const aliases: VariableAliasUse[] = []
    const out = await (async () => {
    if (args['startApi'] === true) return withLocalApi(args, ctx, (a) => executeFlow.call(a, ctx))
    let ws = await load(ctx)
    const flowId = String(args['flowId'])
    const profile = await toolProfile(args, ws)
    if (profile) {
      const s = profile.select ?? {}
      if (s.flows?.length ? !s.flows.includes(flowId) : !!s.connectors?.length) {
        throw new ToolError(`o perfil "${profile.id}" não escolhe o fluxo "${flowId}"`, {
          code: 'INVALID_ARGUMENT',
          hint: s.flows?.length ? `fluxos do perfil: ${s.flows.join(', ')}` : `o perfil escolhe só cenários (${s.connectors!.join(', ')}): use execute_dry_run`
        })
      }
      const envs = profileEnvironments(ws, profile)
      if (args['environmentId'] === undefined && envs.length > 1) {
        throw new ToolError(`o perfil "${profile.id}" roda em ${envs.join(', ')}; o execute_flow roda em um: passe environmentId`, { code: 'INVALID_ARGUMENT' })
      }
      try {
        ws = withProfileVars(ws, profile)
      } catch (err) {
        throw new ToolError((err as Error).message, { code: 'INVALID_ARGUMENT' })
      }
      if (args['environmentId'] === undefined && envs.length) args = { ...args, environmentId: envs[0] }
    }
    const caseArg = typeof args['caseId'] === 'string' ? args['caseId'] : undefined
    const catalog = await loadFlows(ctx.workspaceDir)
    const { flows } = catalog
    const found = flows.find((f) => f.flow.id === flowId)
    if (!found) throw new ToolError(`fluxo "${flowId}" não existe (${flows.map((f) => f.flow.id).join(', ') || 'nenhum fluxo no workspace'})`)
    // Um fluxo com extends usa o conector-pai nos nós sem conector, também para a revisão abaixo.
    const flow = inheritConnector(found.flow)
    const environmentId = typeof args['environmentId'] === 'string' ? args['environmentId'] : (soleAllowedEnvironment(ws, ctx) ?? '')
    if (environmentId && !ws.environments.has(environmentId)) throw new ToolError(`ambiente "${environmentId}" não existe no workspace`)
    const cases = flow.cases ?? []
    if (caseArg !== undefined && !cases.some((c) => c.id === caseArg)) {
      throw new ToolError(`o caso "${caseArg}" não existe no fluxo (${cases.map((c) => c.id).join(', ') || 'o fluxo não tem casos'})`)
    }
    // Os fluxos do dependsOn rodam antes, no mesmo ambiente, pelo mesmo plano do vvpost run e da tela de Testes.
    let chosen = caseArg !== undefined ? [{ flow, case: cases.find((c) => c.id === caseArg)! }] : rowsOfFlow(flow)
    const flowCatalog = plainFlows(catalog, ws.flowSources).map((f) => inheritConnector(f.flow))
    const filter = toolFilter(args['filter'], profileTestFilter(profile))
    let excluded: { id: string; reason: string }[] | undefined
    if (filter) {
      const picked = filterFlowRows(chosen, flowCatalog, filter)
      chosen = picked.chosen
      if (picked.excluded.length) excluded = picked.excluded
      if (!chosen.length) {
        throw new ToolError(
          excluded ? `o filtro tirou o fluxo: ${excluded.map((e) => `${e.id} (${e.reason})`).join(', ')}` : `nenhum caso de "${flowId}" passa no filtro`,
          { code: 'NOT_FOUND' }
        )
      }
    }
    const plan = planFlowRows(chosen, flowCatalog)
    if (plan.errors.length) throw new ToolError(plan.errors[0]!.error)
    const involved = [...new Map(plan.rows.map((r) => [r.flow.id, r.flow])).values()]
    const rowsOf = (id: string) => plan.rows.filter((r) => r.flow.id === id).length
    const requestsOf = new Map(involved.map((f) => [f.id, flowRequests(f, ws)]))
    const requests = requestsOf.get(flowId) ?? []
    const usedConnectors = new Set(involved.flatMap((f) => requestsOf.get(f.id)!.map((r) => r.connector).filter((id): id is string => !!id)))
    // baseUrl (ou startApi): os conectores do fluxo vão à API local, como o --var BASE_URL do vvpost run nos gates.
    if (args['baseUrl'] !== undefined) for (const id of usedConnectors) ws = withLocalBaseUrl(ws, id, args['baseUrl'])
    ws = aliased(
      ws,
      args['variableAliases'],
      environmentId ? [environmentId] : [],
      [...[...usedConnectors].map((id) => ({ ...ws.connectors.get(id), endpoints: undefined })), ...involved.filter(isBaseFlow)],
      aliases
    )
    const before = [...plan.added]
    const planOnly = args['plan'] === true || !!ctx.readOnly
    if (planOnly) {
      return {
        mode: 'plan',
        flowId,
        file: found.file,
        ...(ctx.readOnly && { note: 'servidor MCP em modo somente leitura: nada é enviado' }),
        ...(flow.dependsOn?.length && { dependsOn: flow.dependsOn }),
        ...(before.length && { runsFirst: before }),
        ...(excluded && { excluded }),
        nodes: flow.nodes.map((n) => ({
          id: n.id,
          name: n.name,
          type: n.type,
          ...(n.type === 'wait' && { waitMs: n.wait.ms }),
          ...(n.type === 'webhook' && { webhook: n.webhook }),
          ...(n.type === 'condition' && n.failWhenFalse && { failWhenFalse: true })
        })),
        edges: flow.edges ?? [],
        requests: requests.map(({ attempts: _, ...r }) => r),
        ...(cases.length && {
          cases: cases.filter((c) => !filter || chosen.some((r) => r.case?.id === c.id)).map((c) => ({
            id: c.id,
            name: c.name,
            ...(c.vars && { vars: Object.keys(c.vars) }),
            ...(c.dependsOn && { dependsOn: c.dependsOn }),
            ...(c.tags && { tags: c.tags }),
            ...(c.expectError && { expectError: c.expectError }),
            ...(c.assertions && { assertions: c.assertions })
          }))
        })
      }
    }

    if (ctx.allowEnvironments && !ctx.allowEnvironments.has(environmentId)) {
      throw blockedByAllowEnv(ws, ctx.allowEnvironments, `execução bloqueada no ambiente ${environmentId ? `"${environmentId}"` : '(sem ambiente)'} pela configuração do servidor MCP`)
    }
    refuseProtected(ws, [environmentId], ctx)
    const methods = ctx.guard?.policy.allowMethods
    for (const f of involved) {
      const blocked = methods && requestsOf.get(f.id)!.find((r) => r.method && !methods.has(r.method))
      if (blocked) {
        throw new ToolError(
          `o nó ${blocked.node}${f.id === flowId ? '' : ` do fluxo ${f.id} (dependsOn)`} faz ${blocked.method}, bloqueado pela configuração do servidor MCP (métodos permitidos: ${[...methods!].join(', ')}); use plan: true`
        )
      }
    }
    // O polling conta como uma requisição aqui: quantas tentativas ele faz depende da API. As
    // tentativas de verdade contam no orçamento durante a execução (withBudget), e a taxa por
    // minuto as espaça; passar do orçamento falha o nó com POLICY_DENIED.
    const budget = ctx.maxRequests ?? MCP_MAX_REQUESTS
    const total = involved.reduce((n, f) => n + requestsOf.get(f.id)!.length * rowsOf(f.id), 0)
    if (total > budget) {
      const runs = rowsOf(flowId)
      const what = before.length
        ? `${total} requisições somando os fluxos do dependsOn (${before.join(', ')})`
        : runs > 1 ? `${requests.length} nós de requisição × ${runs} casos` : `${requests.length} nós de requisição`
      throw new ToolError(`o fluxo tem ${what}; o limite por chamada é ${budget} requisições (--max-requests no servidor MCP)${runs > 1 ? '; rode um caso por vez com caseId' : ''}`)
    }
    // Fluxos com código de antes da revisão (ou vindos do Git) também passam pela revisão do usuário.
    await markUnreviewedFlows(ctx.workspaceDir)
    const marks = await readReviewMarks(ctx.workspaceDir)
    // A marca de um fluxo que não tem mais código (o nó Python saiu) não tem o que revisar.
    const stale = involved.filter((f) => marks[flowReviewKey(f.id)] && codeFingerprint(f) === '').map((f) => flowReviewKey(f.id))
    if (stale.length) for (const k of await clearReviewMarks(ctx.workspaceDir, stale)) delete marks[k]
    for (const f of involved) {
      if (marks[flowReviewKey(f.id)]) {
        throw new ToolError(
          `"${f.id}"${f.id === flowId ? '' : ' (do dependsOn)'} tem nós de código escritos ou mudados pela IA e ainda não foi revisado` +
            (ctx.centralReview ? `: ${CENTRAL_REVIEW}` : ' pelo usuário: até ele salvar o fluxo no Flow Studio do app, só plan: true é aceito')
        )
      }
    }
    // Rodar uma base é rodar o login dela: a revisão da auth vale para a própria base.
    const connectors = involved.flatMap((f) => [...requestsOf.get(f.id)!.map((r) => r.connector), ...(isBaseFlow(f) ? [f.id] : [])])
    const pending = [...new Set(connectors.filter((id): id is string => !!id && !!marks[id]))]
    if (pending.length) {
      throw new ToolError(
        `${pending.map((id) => `"${id}"`).join(', ')} teve auth, destino ou credenciais alterados pela IA e ainda não foi revisado` +
          (ctx.centralReview ? `: ${CENTRAL_REVIEW}` : ' pelo usuário: até ele salvar o conector no editor do Catálogo do app, só plan: true é aceito')
      )
    }

    const webhooks = involved.some((f) => f.nodes.some((n) => n.type === 'webhook')) ? ctx.webhooks?.() : undefined
    // Um orçamento para a chamada inteira: os casos e as dependências somam.
    const guard = ctx.guard && withBudget(ctx.guard, budget)
    const runOne = async (target: Flow, caseId: string | undefined) => {
      const runId = `mcp:${crypto.randomUUID()}`
      const runs = ctx.runs
      runs?.flowStarted({ runId, flowId: target.id, environmentId, ...(caseId !== undefined && { caseId }) })
      const report = await runFlow(
        { runId, flow: target, ...(environmentId && { environmentId }), ...(caseId !== undefined && { caseId }) },
        {
          ...(runs && { onEvent: (event) => runs.flowEvent(target.id, event) }),
          workspace: ws,
          auth: ctx.auth,
          http: ctx.http,
          ...(ctx.signal && { signal: ctx.signal }),
          ...(guard && { guard }),
          ...(webhooks
            ? {
                // A chamada da IA não fica presa a um nó que espera uma hora: no máximo MCP_WEBHOOK_WAIT_MS.
                webhooks: {
                  cursor: () => webhooks.inbox.cursor(),
                  wait: (accept, o) => webhooks.inbox.wait(accept, { ...o, timeoutMs: Math.min(o.timeoutMs, MCP_WEBHOOK_WAIT_MS) })
                }
              }
            : { webhooksError: 'o servidor de webhooks está desligado: ligue-o na barra de status do app (Webhooks) ou rode o MCP com --webhooks' })
        }
      )
      await runs?.flowFinished(report, environmentId, caseId, profile?.id)
      return report
    }
    // Na ordem do fluxo, não na ordem em que os nós terminaram.
    const order = new Map(flow.nodes.map((n, i) => [n.id, i]))
    const v = shownValues(ws, environmentId)
    const seenHints = new Set<string>()
    const shape = (report: Awaited<ReturnType<typeof runOne>>) => ({
      outcome: report.outcome,
      durationMs: report.durationMs,
      ...(report.error !== undefined && { error: ctx.pii.text(report.error) }),
      ...(report.skipped && { skipped: { ...report.skipped, message: ctx.pii.text(report.skipped.message) } }),
      ...(report.case && {
        case: { id: report.case.id, name: report.case.name, ...(report.case.expectedError && { expectedError: report.case.expectedError }), failures: report.case.failures.map((f) => ctx.pii.text(f)) }
      }),
      nodes: [...report.results]
        .sort((a, b) => (order.get(a.nodeId) ?? 0) - (order.get(b.nodeId) ?? 0))
        .map((r) => ({
          id: r.nodeId,
          name: r.name,
          status: r.status,
          durationMs: r.durationMs,
          ...(r.reason && { reason: r.reason }),
          ...(r.error && { error: { ...r.error, message: ctx.pii.text(r.error.message) } }),
          ...(r.request && { request: { method: r.request.method, url: ctx.pii.text(v(r.request.url)) } }),
          ...(r.attempts !== undefined && { attempts: r.attempts }),
          ...(r.auth && { auth: r.auth }),
          ...(r.insecureTls && { insecureTls: INSECURE_TLS_NOTE }),
          ...(r.output?.status !== undefined && { httpStatus: r.output.status }),
          ...(r.output && { data: nodePreview(r.output.data, ctx) }),
          ...(r.logs && { logs: nodePreview(r.logs, ctx) }),
          ...(r.hints && { hints: aiHints(r.hints, seenHints, ctx) })
        }))
    })
    // baseline: a referência de cada caso pedido (cada caso em cada ambiente é uma execução no Histórico), antes de rodar.
    const bases =
      args['baseline'] === 'last'
        ? await Promise.all(
            chosen.map(async (row) => ({
              row,
              base:
                (await ctx.runs?.baseline(
                  runSelection({ source: 'flow', ...(profile && { profileId: profile.id }), selection: flowSelection(row.flow.id, row.case?.id, environmentId) })
                )) ?? null
            }))
          )
        : undefined
    // Um de cada vez, na ordem do plano: as dependências primeiro.
    const runs = await runFlowPlan({
      plan,
      environmentIds: [environmentId],
      concurrency: 1,
      stopped: () => !!ctx.signal?.aborted,
      run: async ({ row }) => (ctx.signal?.aborted ? undefined : runOne(row.flow, row.case?.id))
    })
    const reports = runs.filter((r) => !plan.added.has(r.job.rowId)).map((r) => r.report)
    // As dependências vêm resumidas: o resultado e, se falhou, onde. Para ver os nós, rode o fluxo delas.
    const dependencies = runs
      .filter((r) => plan.added.has(r.job.rowId))
      .map(({ job, report }) => {
        const node = report.results.find((n) => n.status === 'error' && n.name !== report.case?.expectedError)
        return {
          flowId: job.row.flow.id,
          ...(job.row.case && { caseId: job.row.case.id }),
          outcome: report.outcome,
          ...(report.error !== undefined && { error: ctx.pii.text(report.error) }),
          ...(report.skipped && { skipped: ctx.pii.text(report.skipped.message) }),
          ...(node?.error && { failedNode: { name: node.name, code: node.error.code, message: ctx.pii.text(node.error.message) } }),
          ...(report.case?.failures.length && { failures: report.case.failures.map((f) => ctx.pii.text(f)) })
        }
      })
    // Com baseline, uma comparação só para a chamada: as referências dos casos somadas contra os relatórios de agora.
    const compared = bases && (await toolComparison(ctx, mergeBaselines(bases.map((b) => b.base)), {
      startedAt: Date.now(),
      durationMs: 0,
      environments: environmentId ? [environmentId] : [],
      scenarios: [],
      flows: reports.map((report) => ({ file: report.flowId, environmentId, report })),
      canceled: false
    }))
    const deps = { ...(dependencies.length && { dependencies }), ...(excluded && { excluded }), ...compared }
    if (!reports.length) return { mode: 'flow', flowId, environmentId, outcome: 'canceled', ...deps, nodes: [] }
    if (caseArg !== undefined || !cases.length) return { mode: 'flow', flowId, environmentId, ...deps, ...shape(reports[0]!) }
    return {
      mode: 'flow',
      flowId,
      environmentId,
      ...deps,
      outcome: reports.every((r) => r.outcome === 'success') ? 'success' : 'failed',
      totals: { passed: reports.filter((r) => r.outcome === 'success').length, failed: reports.filter((r) => r.outcome !== 'success').length },
      cases: reports.map(shape)
    }
    })()
    return withAliasNote(out, aliases)
  }
}

/** As referências de vários casos de um fluxo como uma só (cada caso tem a sua execução no Histórico); null se nenhum tem. */
function mergeBaselines(list: (HistoryBaseline | null)[]): HistoryBaseline | null {
  const found = list.filter((b): b is HistoryBaseline => !!b)
  if (!found.length) return null
  if (found.length === 1) return found[0]!
  const latest = found.reduce((a, b) => ((a.info.startedAt ?? 0) >= (b.info.startedAt ?? 0) ? a : b))
  return {
    rows: found.flatMap((b) => b.rows),
    info: { label: `${found.length} execuções anteriores no Histórico`, ...(latest.info.startedAt !== undefined && { startedAt: latest.info.startedAt }) },
    timeline: new Map(found.flatMap((b) => [...b.timeline]))
  }
}

/** Os nós de requisição do fluxo, com o método e o caminho do endpoint, para o plano e as checagens. */
function flowRequests(flow: Flow, ws: LoadedWorkspace) {
  return flow.nodes.flatMap((n) => {
    if (n.type !== 'request') return []
    let method = n.request.method
    let path = n.request.url
    if (n.request.endpoint && n.request.connector) {
      try {
        const endpoint = resolveConnector(n.request.connector, ws.connectors).endpoints.find((e) => e.id === n.request.endpoint)
        method ??= endpoint?.method
        path ??= endpoint?.path
      } catch {
        // Conector inválido: o motor devolve o erro no nó.
      }
    }
    const poll = n.request.poll
    // Com polling, o nó pode mandar várias requisições: o máximo que cabe no tempo, para o plano.
    const attempts = poll ? (poll.maxAttempts ?? Math.floor((poll.timeoutMs ?? 30_000) / (poll.intervalMs ?? 1000)) + 1) : 1
    return [
      {
        node: n.name,
        ...(n.request.connector && { connector: n.request.connector }),
        ...(n.request.endpoint && { endpoint: n.request.endpoint }),
        method,
        path,
        ...(poll && { poll: { until: poll.until, maxAttempts: attempts } }),
        attempts
      }
    ]
  })
}

const listProjects: McpTool = {
  name: 'list_projects',
  title: 'Projetos do workspace',
  description:
    'Os projetos do workspace e o aberto (current). open: <id> abre um na sessão (as ferramentas sem project vão para ele, e o app troca junto); ' +
    '/ é o Compartilhado, a raiz que todos herdam. project: <id> vale para uma chamada. Projeto com reference: catálogo de outro repositório, só leitura.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { open: { type: 'string', minLength: 1, description: 'Projeto a abrir na sessão; /: o Compartilhado.' } }
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    const home = ctx.home ?? ctx.workspaceDir
    let opened = ctx.opened
    let reference = ctx.reference
    if (typeof args['open'] === 'string') {
      if (!ctx.openProject) throw new ToolError('este servidor não troca de projeto', { code: 'BLOCKED' })
      const id = args['open']
      try {
        ;({ reference } = await ctx.openProject(id))
      } catch (err) {
        throw new ToolError((err as Error).message, { code: 'UNKNOWN_PROJECT', hint: 'os ids estão em projects; "/" é o Compartilhado' })
      }
      opened = id
    }
    const layout = projectLayout(home)
    const shared = 'Compartilhado (a raiz do workspace): o que todos os projetos herdam, só leitura dentro deles'
    // A pasta da chamada diz o projeto (project, o aberto ou a do servidor); a referência lê outro repositório.
    const here = reference?.project ?? projectLayout(ctx.workspaceDir).current?.id ?? null
    const current = typeof args['open'] === 'string' ? (args['open'] === '/' ? null : args['open']) : here
    if (!layout.projects.length) {
      return {
        workspace: layout.root,
        current: 'o workspace inteiro é um projeto só (sem subpastas de projeto): use as ferramentas sem project; get_api_catalog mostra o que ele documenta'
      }
    }
    return {
      workspace: layout.root,
      current,
      ...(current === null && { note: `a sessão está no ${shared}` }),
      ...(opened !== undefined && { opened: true }),
      shared: { project: '/', note: shared },
      projects: layout.projects,
      ...(reference && { reference }),
      ...(layout.issues.length && { issues: layout.issues })
    }
  }
}

const createProjectTool: McpTool = {
  name: 'create_project',
  title: 'Criar um projeto no workspace',
  description:
    'Cria um projeto no workspace (subpasta com vvpost.project.json, o id vem do nome), como o "Novo projeto…" do app. ' +
    'Idempotente: se o projeto já existe, devolve existed: true sem mudar nada. Depois, use project: "<id>" nas outras ferramentas.',
  inputSchema: {
    type: 'object',
    required: ['name'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', minLength: 1, description: 'Nome do projeto (ex.: "Estoque").' },
      description: { type: 'string' },
      git: { type: 'string', description: 'raiz (padrão), novo ou dono/nome' },
      pasta: { type: 'string' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    if (ctx.readOnly || ctx.noWrite) throw new ToolError('a edição do projeto está desligada neste servidor MCP', { code: 'BLOCKED' })
    const [{ createProject }, { slug }] = await Promise.all([import('../workspace/projects'), import('../importers/postman')])
    const name = String(args['name']).trim()
    const root = projectLayout(ctx.workspaceDir).root
    const existing = projectLayout(root).projects.find((p) => p.id === slug(name))
    if (existing) return { ok: true, existed: true, project: existing.id, folder: existing.folder }
    try {
      const description = typeof args['description'] === 'string' ? args['description'] : undefined
      if (typeof args['git'] === 'string' && args['git'] !== 'raiz') {
        const { newProject } = await import('../workspace/project-git-op')
        await newProject(root, { name, ...(description && { description }), git: args['git'], ...(typeof args['pasta'] === 'string' && { pasta: args['pasta'] }) })
      } else await createProject(root, name, description)
    } catch (err) {
      throw new ToolError((err as Error).message, { code: 'VALIDATION', hint: 'list_projects mostra os projetos e as pastas que já existem' })
    }
    const created = projectLayout(root).projects.find((p) => p.id === slug(name))!
    return { ok: true, project: created.id, folder: created.folder }
  }
}

const installAgentRules: McpTool = {
  name: 'install_agent_rules',
  title: 'Instalar a regra do VVPost no repositório de código',
  description:
    'Grava no AGENTS.md (ou CLAUDE.md) de um repositório de código o trecho do VVPost (a documentação fica no VVPost e anda junto com o código) e as receitas por tarefa em .claude/skills. ' +
    'Idempotente. Proponha à pessoa antes de instalar.',
  inputSchema: {
    type: 'object',
    required: ['repo'],
    additionalProperties: false,
    properties: {
      repo: { type: 'string', description: 'Caminho absoluto da pasta do repositório de código.' },
      file: { enum: ['CLAUDE.md', 'AGENTS.md'], description: 'Padrão: AGENTS.md, com o CLAUDE.md importando-o (@AGENTS.md); só CLAUDE.md quando o repositório só tem ele.' },
      dryRun: { type: 'boolean', description: 'Só diz o que faria.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    if (ctx.readOnly || ctx.noWrite) throw new ToolError('a edição está desligada neste servidor MCP', { code: 'BLOCKED' })
    const repo = String(args['repo'])
    const [{ existsSync, statSync }, { isAbsolute, join }, docs] = await Promise.all([import('node:fs'), import('node:path'), import('@vvpost/core/docs')])
    if (!isAbsolute(repo) || !existsSync(repo) || !statSync(repo).isDirectory()) {
      throw new ToolError(`"${repo}" não é uma pasta que existe`, { code: 'INVALID_ARGS', hint: 'mande o caminho absoluto da raiz do repositório de código' })
    }
    const dryRun = args['dryRun'] === true
    const target = typeof args['file'] === 'string' ? { file: args['file'] } : await docs.agentRuleTarget(repo)
    const layout = projectLayout(ctx.workspaceDir)
    const result = await docs.installAgentSnippet(
      join(repo, target.file),
      { workspace: layout.root, ...(layout.current && { project: layout.current.id }) },
      { dryRun }
    )
    // O CLAUDE.md importa o AGENTS.md: uma regra só, lida pelo Claude Code e pelo Codex.
    const claudeImport = 'claudeImport' in target && target.claudeImport ? await docs.ensureClaudeImportsAgents(repo, { dryRun }) : undefined
    // As receitas por família de tarefa: o agente segue o caminho curto em vez de explorar.
    const recipes = await (await import('./skills')).installRecipes(repo, { dryRun })
    return {
      ok: true,
      ...result,
      ...(recipes.written.length && { recipes: { dir: recipes.dir, files: recipes.written } }),
      ...(claudeImport && claudeImport !== 'unchanged' && { claudeImport: { file: join(repo, 'CLAUDE.md'), action: claudeImport } }),
      ...('note' in target && target.note && { hint: target.note }),
      ...(dryRun && (result.action !== 'unchanged' || recipes.written.length || (claudeImport && claudeImport !== 'unchanged')) && { dryRun: true, note: 'nada foi gravado' })
    }
  }
}

export const TOOLS: readonly McpTool[] = [listProjects, createProjectTool, getApiCatalog, executeDryRun, executeFlow, validateBody, installAgentRules]
