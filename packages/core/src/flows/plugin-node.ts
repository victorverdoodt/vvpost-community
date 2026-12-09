import { randomUUID } from 'node:crypto'
import type { FlowPluginNode, PluginField } from '@vvpost/schemas'
import type { AuthUsage, ConfigFix, FlowErrorCode, FlowNodeResult, HttpHeader, HttpMethod } from '../types'
import { AuthError, ConfigError } from '../connectors/errors'
import { resolveConnection, sendHeadless, type ConnectorConnection } from '../connectors/headless'
import { resolveConnector } from '../connectors/resolve'
import { interpolate } from '../connectors/template'
import { environmentScope, environmentValues } from '../connectors/workspace'
import { compileDatabaseConfig, databaseChunkMasker, DatabaseDenied, finishDatabaseResult, prepareDatabaseCall, type DatabaseCall, type DatabaseChunk } from '../database/gate'
import { databaseCredential, DatabaseCredentialError, recordDatabaseQuery, type DatabaseQueryEvent } from '../database/governance'
import { checkSql, redactStatement, sqlDialect } from '../database/sql'
import { createPiiMasker } from '../pii'
import { callNetworkRules } from '../sandbox/network-rules'
import type { FlowPluginRunner } from '../plugins/manager'
import { PLUGIN_POLICY_DEFAULTS, createRequestGuard } from '../policy/request-policy'
import { isHttpMethod, type PluginHttpRequest, type PluginHttpResult } from '../plugins/protocol'
import { exactReference, readRequired, stringify, type NodeOutput, type NodesTree } from './expressions'
import type { FlowRunContext } from './run'
import { t } from '../i18n'

/** Tempo padrão de uma chamada de plugin. */
export const PLUGIN_TIMEOUT_MS = 30_000

const TEMPLATE = /\{\{\s*([^{}]+?)\s*\}\}/g

/** Headers da resposta por nome em minúsculas; repetidos são juntados com ", ". */
export function headerRecord(headers: HttpHeader[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const { name, value } of headers) {
    const key = name.toLowerCase()
    out[key] = key in out ? `${out[key]}, ${value}` : value
  }
  return out
}

/** Todo texto dentro de um valor que contém "{{": dado de resposta que não pode virar {{VAR}} do ambiente. */
function collectTemplated(value: unknown, into: Set<string>): void {
  if (typeof value === 'string') {
    if (value.includes('{{')) into.add(value)
  } else if (Array.isArray(value)) {
    for (const v of value) collectTemplated(v, into)
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectTemplated(v, into)
  }
}

/**
 * {{ $nodes... }} na configuração: um texto que é só a referência vira o valor (com o
 * tipo dele); no meio de um texto, entra como texto. {{VAR}} do ambiente fica como
 * está: só o host resolve, ao enviar uma requisição do plugin. Textos vindos de
 * $nodes que contêm "{{" vão para `tainted`, para não serem interpolados no envio.
 */
export function resolveTemplates(
  value: unknown,
  nodes: NodesTree,
  elsewhere: ReadonlySet<string>,
  tainted: Set<string>
): unknown {
  if (typeof value === 'string') {
    const exact = exactReference(value)
    if (exact !== undefined) {
      const resolved = readRequired(exact, nodes, elsewhere)
      collectTemplated(resolved, tainted)
      return resolved
    }
    return value.replace(TEMPLATE, (whole, inner: string) => {
      if (!inner.trim().startsWith('$nodes')) return whole
      const text = stringify(readRequired(inner, nodes, elsewhere))
      collectTemplated(text, tainted)
      return text
    })
  }
  if (Array.isArray(value)) return value.map((v) => resolveTemplates(v, nodes, elsewhere, tainted))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolveTemplates(v, nodes, elsewhere, tainted)]))
  }
  return value
}

/** Config do nó com os defaults do manifesto, as referências resolvidas e o tipo de cada campo conferido. */
export function buildPluginConfig(
  fields: readonly PluginField[],
  raw: Record<string, unknown> | undefined,
  nodes: NodesTree,
  elsewhere: ReadonlySet<string>,
  tainted: Set<string>
): Record<string, unknown> {
  const config: Record<string, unknown> = {}
  for (const field of fields) {
    let value = raw && Object.hasOwn(raw, field.key) ? raw[field.key] : field.default
    if (value === undefined || value === null || value === '') {
      if (field.required) throw new ConfigError(t('o campo "{label}" é obrigatório', { label: field.label }))
      continue
    }
    if (field.templates !== false) value = resolveTemplates(value, nodes, elsewhere, tainted)
    const problem = typeProblem(field, value)
    if (problem) throw new ConfigError(t('o campo "{label}" {problem}', { label: field.label, problem }))
    config[field.key] = value
  }
  return config
}

function typeProblem(field: PluginField, value: unknown): string | null {
  switch (field.type) {
    case 'text':
    case 'textarea':
    case 'code':
      return typeof value === 'string' ? null : t('precisa ser texto')
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? null : t('precisa ser um número')
    case 'boolean':
      return typeof value === 'boolean' ? null : t('precisa ser true ou false')
    case 'select':
      return field.options?.some((o) => o.value === value) ? null : t('precisa ser um de {x1}', { x1: field.options?.map((o) => o.value).join(', ') })
    case 'json':
      return null
  }
}

/**
 * Troca cada texto vindo de $nodes que contém "{{" por um marcador já resolvido,
 * para o envio não interpolar de novo: um "{{API_TOKEN}}" devolvido por uma API não
 * vira o segredo do ambiente (a mesma regra do nó de requisição).
 */
function shield(text: string, tainted: ReadonlySet<string>, extra: Record<string, string>): string {
  let out = text
  for (const value of tainted) {
    for (const form of new Set([value, JSON.stringify(value).slice(1, -1), encodeURIComponent(value)])) {
      if (!out.includes(form)) continue
      const key = `$plugin:${Object.keys(extra).length}`
      extra[key] = form
      out = out.split(form).join(`{{${key}}}`)
    }
  }
  return out
}

/**
 * A config de um nó que usa uma consulta salva do conector (plugin.query): o SQL e os parâmetros dela,
 * com os config.params do nó por cima. O SQL não se troca no nó: para outro SQL, o nó leva o sql.
 */
function savedQueryConfig(
  query: string,
  own: Record<string, unknown> | undefined,
  connector: ReturnType<typeof resolveConnector> | undefined,
  adapter: string
): Record<string, unknown> {
  if (!connector) throw new ConfigError(t('a consulta salva {query} precisa do conector do banco no nó', { query }))
  const endpoint = connector.endpoints.find((e) => e.id === query)
  if (!endpoint?.plugin) throw new ConfigError(t('o conector {connector} não tem a consulta {id}', { connector: connector.id, id: query }))
  if (endpoint.plugin.adapter !== adapter) throw new ConfigError(t('a consulta {id} é do adapter {adapter}', { id: query, adapter: endpoint.plugin.adapter ?? '' }))
  if (own && Object.hasOwn(own, 'sql')) throw new ConfigError(t('o nó usa a consulta salva {id}: tire o sql do nó, ou tire a consulta', { id: query }))
  const saved = endpoint.plugin.config ?? {}
  const asObject = (v: unknown): Record<string, unknown> => {
    if (typeof v === 'string' && v.trim()) {
      try {
        return asObject(JSON.parse(v))
      } catch {
        throw new ConfigError(t('params precisa ser um objeto JSON ({ "nome": valor }) ou uma lista'))
      }
    }
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
  }
  const params = { ...asObject(saved['params']), ...asObject(own?.['params']) }
  return { ...saved, ...own, ...(Object.keys(params).length && { params }) }
}

/** O erro do nó com o lugar onde se corrige (o app leva até a tela). */
export function withFix(result: FlowNodeResult, fix: ConfigFix | undefined): FlowNodeResult {
  return fix && result.error ? { ...result, error: { ...result.error, fix } } : result
}

/** Roda um nó de plugin: resolve a contribuição, monta a config e chama o processo do plugin. */
export async function runPluginNode(
  node: FlowPluginNode,
  nodes: NodesTree,
  elsewhere: ReadonlySet<string>,
  requestId: string,
  environmentId: string | undefined,
  ctx: FlowRunContext,
  fail: (code: FlowErrorCode, message: string, extra?: Partial<FlowNodeResult>) => FlowNodeResult,
  /** Textos vindos de respostas que já estão na config (capture de um cenário): também não viram {{VAR}} no envio. */
  options: {
    tainted?: Iterable<string>
    /** Exportação de um driver de banco: cada lote, já com as colunas de dado pessoal mascaradas (database/gate.ts). */
    stream?: (chunk: DatabaseChunk & { masked?: string[] }) => Promise<void>
    /** SQL do próprio VVPost (catálogo do schema): conta como consulta salva para a política central. */
    catalog?: boolean
  } = {}
): Promise<FlowNodeResult> {
  const p = node.plugin
  const kind = p.node ? 'node' : 'adapter'
  const name = (p.node ?? p.adapter)!
  const found = ctx.plugins ? ctx.plugins.find(kind, name) : t('nenhum plugin carregado')
  if (typeof found === 'string') return fail('PLUGIN_UNAVAILABLE', found)
  if ('denied' in found) return withFix(fail('POLICY_DENIED', found.denied), { kind: 'policy' })
  const connector = p.connector ? resolveConnector(p.connector, ctx.workspace.connectors) : undefined

  // Textos com "{{" na saída dos nós anteriores: chegam ao plugin pela config ou por ctx.nodes, e não podem virar {{VAR}} no envio.
  const tainted = new Set<string>()
  collectTemplated(nodes, tainted)
  for (const text of options.tainted ?? []) collectTemplated(text, tainted)
  // Driver de banco: o host confere o SQL e decide transação, limite e tempo (database/gate.ts).
  const driver = kind === 'adapter' ? found.contribution.database : undefined
  const raw = p.query ? savedQueryConfig(p.query, p.config, connector, name) : p.config
  const config = buildPluginConfig(found.contribution.fields, driver ? compileDatabaseConfig(raw, sqlDialect(driver.engine)) : raw, nodes, elsewhere, tainted)
  let database: DatabaseCall | undefined
  const savedQuery = p.query ?? (options.catalog ? '$catalog' : undefined)
  // Trilha da consulta (database/governance.ts): o comando sem valores, quem, onde e quantas linhas.
  const startedAt = Date.now()
  let streamedRows = 0
  const trail = (outcome: DatabaseQueryEvent['outcome'], extra: { errorCode?: string; rows?: number; truncated?: boolean } = {}): void => {
    if (!driver) return
    const dialect = sqlDialect(driver.engine)
    const text = typeof config['sql'] === 'string' ? config['sql'] : ''
    let verb = ''
    let access: 'read' | 'write' = 'read'
    if (database) access = database.readOnly ? 'read' : 'write'
    try {
      const c = checkSql(text, dialect)
      verb = c.verb
      if (!database) access = c.kind
    } catch {
      // sem verbo: o comando não pôde ser lido
    }
    recordDatabaseQuery({
      connectorId: connector?.id ?? null,
      environmentId: environmentId ?? null,
      engine: driver.engine,
      savedQuery: savedQuery ?? null,
      verb,
      access,
      statement: redactStatement(text, dialect),
      rows: extra.rows ?? (options.stream && outcome === 'ok' ? streamedRows : null),
      truncated: extra.truncated ?? false,
      export: !!options.stream,
      testTransaction: !!database?.session,
      outcome,
      errorCode: extra.errorCode ?? null,
      durationMs: Date.now() - startedAt
    })
  }
  if (options.stream && !driver?.stream) {
    return fail('PLUGIN_UNAVAILABLE', driver ? t('o driver {plugin} não exporta aos poucos: atualize o driver', { plugin: found.pluginId }) : t('{name} não é um driver de banco', { name }))
  }
  if (driver) {
    try {
      database = prepareDatabaseCall({
        driver,
        config,
        environment: environmentId ? ctx.workspace.environments.get(environmentId) : undefined,
        scope: environmentScope(ctx.workspace, environmentId),
        tainted,
        ...(options.stream && { stream: true }),
        ...(connector && { connectorId: connector.id }),
        ...(savedQuery && { savedQuery })
      }).call
    } catch (err) {
      if (err instanceof DatabaseDenied) {
        trail('denied', { errorCode: 'POLICY_DENIED' })
        return withFix(fail('POLICY_DENIED', err.message), err.fix)
      }
      throw err
    }
    // Transação de teste do fluxo: o driver segura uma conexão por conector até o fim do fluxo.
    if (ctx.databaseSessions && !options.stream) {
      if (!driver.sessions) {
        return fail('PLUGIN_UNAVAILABLE', t('o driver {plugin} não segura a transação de teste (database.rollback): atualize o driver', { plugin: found.pluginId }))
      }
      database = { ...database, session: { id: ctx.databaseSessions.idFor(found.pluginId, name, connector?.id ?? '', environmentId) } }
    }
  }
  const timeoutMs = Math.max(p.timeoutMs ?? PLUGIN_TIMEOUT_MS, database ? database.timeoutMs + 2_000 : 0)
  // Regras de rede da chamada: "connector" vira o host da baseUrl resolvida, "config:<campo>" os hosts do campo.
  let network: string[] | undefined
  if (found.network.some((r) => r === 'connector' || r.startsWith('config:'))) {
    let baseUrl: string | undefined
    if (connector?.baseUrl !== undefined) {
      const { values, missingSecrets } = environmentValues(ctx.workspace, environmentId)
      try {
        baseUrl = interpolate(connector.baseUrl, { values, missingSecrets })
      } catch {
        baseUrl = undefined
      }
    }
    network = callNetworkRules(found.network, config, baseUrl)
  }

  // Limites por execução do nó: um plugin em laço não dispara sem fim pelo host.
  const guard = createRequestGuard({ actor: `o plugin ${found.pluginId}`, ...PLUGIN_POLICY_DEFAULTS })
  let sent = 0
  let lastRequest: { method: HttpMethod; url: string } | undefined
  let lastAuth: AuthUsage | undefined
  const onHttp = async (request: PluginHttpRequest, signal: AbortSignal): Promise<PluginHttpResult> => {
    if (!isHttpMethod(request.method)) return { ok: false, error: { code: 'INVALID_REQUEST', message: t('método HTTP inválido: {method}', { method: request.method }) } }
    const id = `${requestId}:${sent++}`
    const extra: Record<string, string> = {}
    const onAbort = () => ctx.http.cancel(id)
    signal.addEventListener('abort', onAbort, { once: true })
    lastRequest = { method: request.method, url: request.url }
    try {
      const result = await sendHeadless(
        {
          id,
          method: request.method,
          url: shield(request.url, tainted, extra),
          headers: request.headers.map((h) => ({ name: h.name, value: shield(h.value, tainted, extra) })),
          ...(request.body !== undefined && { body: shield(request.body, tainted, extra) }),
          ...(request.timeoutMs && { timeoutMs: request.timeoutMs }),
          ...(connector && { connectorId: connector.id }),
          ...(environmentId && { environmentId })
        },
        { workspace: ctx.workspace, auth: ctx.auth, http: ctx.http, signal, guard },
        { extra }
      )
      if (result.auth) lastAuth = result.auth
      if (!result.ok) return { ok: false, error: result.error }
      const r = result.response
      return {
        ok: true,
        response: {
          status: r.status,
          statusText: r.statusText,
          headers: headerRecord(r.headers),
          body: r.body,
          truncated: r.truncated,
          durationMs: r.timings.totalMs
        }
      }
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  }

  // Protocolo próprio (gRPC, Kafka): o adapter recebe a conexão resolvida do conector, e só conecta aos hosts do nó.
  let connection: ConnectorConnection | undefined
  if (kind === 'adapter' && found.connectorCredentials && connector) {
    try {
      connection = await resolveConnection(connector.id, environmentId, { workspace: ctx.workspace, auth: ctx.auth, http: ctx.http, ...(ctx.signal && { signal: ctx.signal }) })
    } catch (err) {
      if (err instanceof AuthError) return fail('AUTH_FAILED', err.message)
      throw err
    }
    // Credencial dinâmica do ambiente (database.credentials): um usuário temporário no lugar do conector.
    const ref = driver && environmentId ? ctx.workspace.environments.get(environmentId)?.database?.credentials?.[connector.id] : undefined
    if (driver && ref) {
      try {
        const credential = await databaseCredential({ connectorId: connector.id, ...(environmentId && { environmentId }), engine: driver.engine, ref })
        connection = { ...connection, auth: { type: 'basic', username: credential.username, password: credential.password } }
      } catch (err) {
        if (err instanceof DatabaseCredentialError) {
          trail('error', { errorCode: 'AUTH_FAILED' })
          return withFix(fail('AUTH_FAILED', err.message), environmentId ? { kind: 'environment', environmentId, field: 'database.credentials' } : undefined)
        }
        throw err
      }
    }
  }

  const outcome = await ctx.plugins!.invoke(found.pluginId, {
    kind,
    name,
    context: {
      config,
      nodes: nodes as Record<string, NodeOutput>,
      node: { id: node.id, name: node.name },
      timeoutMs,
      ...(connector && { connector: connector.id }),
      ...(network && { network }),
      ...(connection && { connection }),
      ...(database && { database }),
      ...(options.stream && { stream: true })
    },
    ...(ctx.signal && { signal: ctx.signal }),
    onHttp,
    ...(options.stream && {
      onChunk: streamChunks(ctx, async (chunk) => {
        streamedRows += chunk.rows?.length ?? 0
        await options.stream!(chunk)
      })
    })
  })
  const extra: Partial<FlowNodeResult> = {
    ...(outcome.logs && { logs: outcome.logs }),
    ...(lastRequest && { request: lastRequest }),
    ...(lastAuth && { auth: lastAuth })
  }
  if (!outcome.ok) {
    trail('error', { errorCode: outcome.code })
    return { ...fail(outcome.code, outcome.message, extra), durationMs: outcome.durationMs }
  }

  const base = { nodeId: node.id, name: node.name, status: 'success' as const, durationMs: outcome.durationMs, ...extra }
  if (kind === 'node') return { ...base, output: { data: outcome.value } }

  // Adapter: { data, status?, headers? }, como a saída de uma requisição.
  const value = outcome.value as { data?: unknown; status?: unknown; headers?: unknown } | null
  if (!value || typeof value !== 'object' || Array.isArray(value) || !('data' in value)) {
    trail('error', { errorCode: 'PLUGIN_ERROR' })
    return { ...fail('PLUGIN_ERROR', t('o adapter {name} devolveu algo sem "data"', { name }), extra), durationMs: outcome.durationMs }
  }
  if (database) {
    // As linhas só saem do host cortadas no limite e com as colunas de dado pessoal mascaradas.
    const masker = createPiiMasker()
    masker.addWorkspace(ctx.workspace)
    const finished = finishDatabaseResult(value.data, database, masker.fields)
    value.data = finished
    trail('ok', options.stream ? {} : { rows: finished.truncated ? finished.rows.length : finished.rowCount, truncated: finished.truncated })
  }
  const status = typeof value.status === 'number' ? value.status : undefined
  const headers =
    value.headers && typeof value.headers === 'object' && !Array.isArray(value.headers)
      ? Object.fromEntries(Object.entries(value.headers).map(([k, v]) => [k.toLowerCase(), String(v)]))
      : undefined
  const output: NodeOutput = {
    data: value.data ?? null,
    ...(status !== undefined && { status }),
    ...(headers && { headers }),
    durationMs: outcome.durationMs
  }
  if (status !== undefined && status >= 400 && !p.ignoreHttpErrors) {
    return { ...fail('HTTP_STATUS', `HTTP ${status}`, { ...extra, output }), durationMs: outcome.durationMs }
  }
  return { ...base, output }
}

/** Os lotes da exportação passam pela máscara de dado pessoal (nome da coluna e x-sensitive do projeto) antes de quem grava. */
function streamChunks(ctx: FlowRunContext, write: (chunk: DatabaseChunk & { masked?: string[] }) => Promise<void>): (data: unknown) => Promise<void> {
  const masker = createPiiMasker()
  masker.addWorkspace(ctx.workspace)
  const mask = databaseChunkMasker(masker.fields)
  return (data) => write(mask(data))
}

/**
 * A transação de teste de um fluxo (database.rollback): uma sessão por driver, conector e ambiente,
 * aberta no primeiro nó de consulta e desfeita no fim do fluxo por endDatabaseSessions.
 */
export class DatabaseSessions {
  private readonly open = new Map<string, { id: string; pluginId: string; adapter: string; connector: string; environmentId?: string }>()

  idFor(pluginId: string, adapter: string, connector: string, environmentId: string | undefined): string {
    const key = JSON.stringify([pluginId, adapter, connector, environmentId ?? ''])
    let session = this.open.get(key)
    if (!session) {
      session = { id: randomUUID(), pluginId, adapter, connector, ...(environmentId && { environmentId }) }
      this.open.set(key, session)
    }
    return session.id
  }

  list() {
    return [...this.open.values()]
  }
}

/** Tempo para o driver desfazer a transação e fechar a conexão. */
const END_SESSION_MS = 10_000

/**
 * Desfaz as transações de teste (ROLLBACK) e fecha as conexões, mesmo depois de falha ou cancelamento
 * (sem o sinal da execução). Devolve os conectores desfeitos e os que falharam; uma conexão que caiu
 * já foi desfeita pelo próprio banco.
 */
export async function endDatabaseSessions(
  sessions: DatabaseSessions,
  plugins: FlowPluginRunner | undefined
): Promise<{ rolledBack: string[]; failed: { connector: string; message: string }[] }> {
  const rolledBack: string[] = []
  const failed: { connector: string; message: string }[] = []
  await Promise.all(
    sessions.list().map(async (s) => {
      if (!plugins) return
      const outcome = await plugins.invoke(s.pluginId, {
        kind: 'adapter',
        name: s.adapter,
        context: {
          config: {},
          nodes: {},
          node: { id: 'database.rollback', name: 'database.rollback' },
          timeoutMs: END_SESSION_MS,
          ...(s.connector && { connector: s.connector }),
          database: { engine: '', sql: '', values: [], readOnly: true, rowLimit: 0, timeoutMs: END_SESSION_MS, session: { id: s.id, end: true } }
        },
        onHttp: async () => ({ ok: false, error: { code: 'INVALID_REQUEST', message: t('o fim da transação de teste não faz requisição') } })
      })
      if (outcome.ok) rolledBack.push(s.connector)
      else failed.push({ connector: s.connector, message: outcome.message })
    })
  )
  return { rolledBack, failed }
}
