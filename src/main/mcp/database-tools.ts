import { createHash, randomUUID } from 'node:crypto'
import { interpolate } from '@vvpost/core/connectors/template'
import { environmentScope, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { compileDatabaseConfig } from '@vvpost/core/database/gate'
import { checkSql, compileSqlTemplates, SqlParamError, sqlDialect } from '@vvpost/core/database/sql'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { DatabaseCallError, resolveDatabaseCall, type DatabaseCall } from '../database-call'
import { assertNoSecretRefs, load, refuseProtected, secretVariables, ToolError, type McpTool, type ToolContext } from './tools'

/**
 * Consultas ao banco pelo agente (docs/databases.md, "Pelo MCP"): a consulta salva ou um SQL avulso no
 * banco de um conector, com a senha do cofre, pelo mesmo gate do app (só leitura por padrão, limite de
 * linhas, colunas de dado pessoal mascaradas). Escrever pede o plano antes: plan: true devolve o
 * confirmWrite, e só a mesma chamada com ele escreve, num ambiente que libera e nunca em produção.
 */

interface DbResult {
  rows: Record<string, unknown>[]
  fields: { name: string; type?: string }[]
  rowCount: number
  truncated: boolean
  command?: string
  masked?: string[]
}

const queryDatabase: McpTool = {
  name: 'query_database',
  title: 'Consultar o banco de um conector',
  description:
    'SQL ou consulta salva no banco do conector, com a senha do cofre. Só lê; escrever pede plan: true e o confirmWrite dele. Valores por :nome ou {{VAR}}. PII mascarada.',
  inputSchema: {
    type: 'object',
    required: ['connectorId'],
    additionalProperties: false,
    properties: {
      connectorId: { type: 'string', description: 'Ou "<conector>.<consulta>".' },
      queryId: { type: 'string' },
      sql: { type: 'string' },
      params: { type: 'object' },
      environmentId: { type: 'string' },
      limit: { type: 'integer', minimum: 1 },
      plan: { type: 'boolean' },
      confirmWrite: { type: 'string' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
  async call(args, ctx) {
    const ws = await load(ctx)
    const secrets = secretVariables(ws)
    if (args['sql'] !== undefined) assertNoSecretRefs(args['sql'], secrets, 'sql')
    if (args['params'] !== undefined) assertNoSecretRefs(args['params'], secrets, 'params')
    const environmentId = (args['environmentId'] as string | undefined) ?? defaultEnvironment(ws)
    if (environmentId && !ws.environments.has(environmentId)) {
      throw new ToolError(`ambiente "${environmentId}" não existe no workspace`, { code: 'NOT_FOUND', hint: `ambientes: ${[...ws.environments.keys()].join(', ')}` })
    }
    let call: DatabaseCall
    try {
      call = resolveDatabaseCall(ws, {
        target: String(args['connectorId']),
        ...(typeof args['queryId'] === 'string' && { queryId: args['queryId'] }),
        ...(typeof args['sql'] === 'string' && { sql: args['sql'] }),
        ...(args['params'] !== undefined && { params: args['params'] as Record<string, unknown> }),
        ...(environmentId && { environmentId }),
        ...(typeof args['limit'] === 'number' && { rowLimit: args['limit'] })
      })
    } catch (err) {
      if (err instanceof DatabaseCallError) throw new ToolError(err.message, { code: 'INVALID_ARGUMENT', hint: databasesHint(ws) })
      throw new ToolError((err as Error).message, { code: 'NOT_FOUND', hint: databasesHint(ws) })
    }
    const sql = String(call.config['sql'] ?? '')
    const dialect = sqlDialect(call.adapter)
    let check
    let compiled
    try {
      compiled = compileSqlTemplates(sql, dialect)
      check = checkSql(compiled.sql, dialect)
    } catch (err) {
      if (err instanceof SqlParamError) throw new ToolError(err.message, { code: 'INVALID_ARGUMENT' })
      throw err
    }
    const env = environmentId ? ws.environments.get(environmentId) : undefined
    const write = check.kind === 'write'
    const token = writeToken(call)
    const plan = args['plan'] === true || !!ctx.readOnly
    const where = { connectorId: call.connectorId, ...(call.queryId && { queryId: call.queryId }), environmentId: environmentId ?? '' }
    if (plan) {
      const denied = write ? writeDenial(env, ctx) : undefined
      const config = compileDatabaseConfig(call.config, dialect) ?? {}
      return {
        ...where,
        plan: true,
        adapter: call.adapter,
        kind: check.kind,
        command: check.verb.toUpperCase(),
        sql: compiled.sql,
        ...(config['params'] !== undefined && { params: ctx.pii.sanitize(config['params']) }),
        ...(write && (denied ? { writeDenied: denied } : { writes: check.reason ?? check.verb.toUpperCase(), confirmWrite: token })),
        ...(write && !denied && { hint: 'repita a chamada sem plan e com confirmWrite para escrever; mudar o SQL, os parâmetros ou o ambiente pede outro plano' })
      }
    }
    if (ctx.allowEnvironments && !ctx.allowEnvironments.has(environmentId ?? '')) {
      throw new ToolError(`execução bloqueada no ambiente ${environmentId ? `"${environmentId}"` : '(sem ambiente)'} pela configuração do servidor MCP; use plan: true`, { code: 'BLOCKED' })
    }
    refuseProtected(ws, environmentId ? [environmentId] : [], ctx)
    if (write) {
      const denied = writeDenial(env, ctx)
      if (denied) throw new ToolError(denied, { code: 'POLICY_DENIED' })
      if (args['confirmWrite'] !== token) {
        throw new ToolError(`${check.reason ?? check.verb.toUpperCase()} escreve no banco: chame antes com plan: true e repita com o confirmWrite dele`, {
          code: 'CONFIRM_WRITE',
          hint: 'o plano mostra o SQL como vai ao banco e os parâmetros; mostre à pessoa antes de escrever'
        })
      }
    }
    if (!ctx.databases) {
      throw new ToolError('este servidor MCP não carrega drivers de banco', { code: 'PLUGIN_UNAVAILABLE', hint: 'use plan: true, ou vvpost db query no terminal' })
    }
    const admitted = await ctx.guard?.admit({ method: write ? 'POST' : 'GET', url: databaseUrl(ws, call), ...(environmentId && { environmentId }) }, ctx.signal)
    if (admitted && !admitted.ok) throw new ToolError(admitted.message, { code: 'BLOCKED' })
    const id = `mcp:${randomUUID()}`
    try {
      let plugins
      try {
        plugins = await ctx.databases.runner(call.adapter, ctx.signal)
      } catch (err) {
        throw new ToolError((err as Error).message, { code: 'PLUGIN_UNAVAILABLE', hint: 'vvpost db drivers mostra os drivers oficiais' })
      }
      const result = await runAdapterRequest(
        { id, adapter: call.adapter, connectorId: call.connectorId, ...(environmentId && { environmentId }), config: call.config },
        { workspace: ws, auth: ctx.auth, http: ctx.http, plugins, ...(ctx.signal && { signal: ctx.signal }) }
      )
      const input = {
        id,
        method: write ? ('POST' as const) : ('GET' as const),
        url: ws.connectors.get(call.connectorId)?.config?.baseUrl ?? call.adapter,
        headers: [],
        body: compiled.sql,
        connectorId: call.connectorId,
        endpointId: call.queryId ?? '$sql',
        ...(environmentId && { environmentId })
      }
      if (!result.ok) {
        await ctx.runs?.requestFinished(input, result, { connectorId: call.connectorId, endpointId: input.endpointId, environmentId: environmentId ?? '', outcome: 'error' })
        return { ...where, outcome: 'error', error: { code: result.error.code, message: ctx.pii.text(result.error.message) } }
      }
      await ctx.runs?.requestFinished(input, result, { connectorId: call.connectorId, endpointId: input.endpointId, environmentId: environmentId ?? '', outcome: 'passed' })
      const data = ctx.pii.sanitize(JSON.parse(result.response.body) as DbResult)
      const names = data.fields.map((f) => f.name)
      return {
        ...where,
        outcome: 'ok',
        ...(data.command && { command: data.command }),
        rowCount: data.rowCount,
        durationMs: result.response.timings.totalMs,
        // Colunas e linhas em listas: o mesmo resultado em bem menos tokens que um objeto por linha.
        ...(names.length && { columns: data.fields.map((f) => (f.type ? `${f.name}:${f.type}` : f.name)), rows: data.rows.map((r) => names.map((n) => r[n] ?? null)) }),
        ...(data.truncated && { truncated: true, hint: 'cortado no limite: use limit, filtre no SQL ou suba database.rowLimit no ambiente' }),
        ...(data.masked?.length && { masked: data.masked })
      }
    } finally {
      if (admitted?.ok) admitted.release()
    }
  }
}

/** Por que a escrita não vai acontecer neste ambiente, ou undefined se pode (com o confirmWrite). */
function writeDenial(env: import('@vvpost/schemas').Environment | undefined, ctx: Pick<ToolContext, 'protectedEnvironments'>): string | undefined {
  if (env && (isProtectedEnvironment(env) || ctx.protectedEnvironments?.has(env.id))) return `o ambiente "${env.id}" é protegido (produção): o agente nunca escreve no banco dele`
  if (env?.database?.allowWrite !== true) return `o ambiente ${env ? `"${env.id}"` : '(sem ambiente)'} não libera escrita no banco (database.allowWrite: true no arquivo do ambiente, decisão da pessoa)`
  return undefined
}

/** O confirmWrite: amarra a escrita ao conector, à consulta, ao SQL, aos parâmetros e ao ambiente do plano. */
function writeToken(call: DatabaseCall): string {
  const { rowLimit: _limit, ...config } = call.config
  const payload = JSON.stringify([call.connectorId, call.queryId ?? null, call.environmentId ?? null, config])
  return `w_${createHash('sha256').update(payload).digest('hex').slice(0, 16)}`
}

function defaultEnvironment(ws: LoadedWorkspace): string | undefined {
  const all = [...ws.environments.values()]
  if (!all.length) return undefined
  const open = all.filter((e) => !isProtectedEnvironment(e))
  if (open.length === 1) return open[0]!.id
  throw new ToolError('escolha o ambiente (environmentId)', {
    code: 'INVALID_ARGUMENT',
    hint: `ambientes: ${all.map((e) => e.id + (isProtectedEnvironment(e) ? ' (protegido)' : '')).join(', ')}`
  })
}

/** A URL do banco para o guard (origens e ambientes da política); sem a variável, o texto como está. */
function databaseUrl(ws: LoadedWorkspace, call: DatabaseCall): string {
  const base = ws.connectors.get(call.connectorId)?.config?.baseUrl ?? `${call.adapter}://`
  try {
    return interpolate(base, environmentScope(ws, call.environmentId))
  } catch {
    return base
  }
}

function databasesHint(ws: LoadedWorkspace): string {
  const dbs = [...ws.connectors.values()].filter((c) => /^[a-z][a-z0-9+.-]*:\/\//i.test(c.config?.baseUrl ?? '') && !/^https?:/i.test(c.config?.baseUrl ?? ''))
  return dbs.length ? `bancos: ${dbs.map((c) => c.id).join(', ')} (get_api_catalog lista as consultas)` : 'nenhum conector de banco no projeto (baseUrl postgres://...)'
}

export const DATABASE_TOOLS: readonly McpTool[] = [queryDatabase]
