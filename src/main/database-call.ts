import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { interpolate } from '@vvpost/core/connectors/template'
import { environmentScope, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { driversBaseUrl, installDriver, officialDriver, type OfficialDriver } from '@vvpost/core/database/drivers'
import { databaseScheme } from '@vvpost/core/database/url'
import type { FlowPluginRunner, PluginManager } from '@vvpost/core/plugins/manager'
import { featureDenial } from '@vvpost/core/policy/features'
import type { Flow } from '@vvpost/schemas'
import { t } from './i18n'

/**
 * A consulta ao banco de um conector, igual no `vvpost db` e no MCP: o conector, o adapter (pelo
 * endpoint da consulta salva ou pelo esquema da baseUrl), o ambiente e a config que vai ao driver.
 */

/** Pedido errado (conector, consulta ou SQL que falta): o chamador mostra a mensagem como está. */
export class DatabaseCallError extends Error {}

export interface DatabaseTarget {
  /** `<conector>` ou `<conector>.<consulta>`. */
  target: string
  /** Consulta salva (o id do endpoint), quando não vem no target. */
  queryId?: string
  sql?: string
  params?: Record<string, unknown>
  environmentId?: string
  rowLimit?: number
}

export interface DatabaseCall {
  adapter: string
  connectorId: string
  queryId?: string
  environmentId?: string
  config: Record<string, unknown>
}

/**
 * O pedido ao adapter: a consulta salva vai pelo id (o SQL sai do conector, e a política central
 * reconhece a consulta salva), o SQL livre vai na config.
 */
export function databaseRequest(call: DatabaseCall, id: string): { id: string; adapter: string; connectorId: string; environmentId?: string; query?: string; config: Record<string, unknown> } {
  const { sql, ...rest } = call.config
  return {
    id,
    adapter: call.adapter,
    connectorId: call.connectorId,
    ...(call.environmentId && { environmentId: call.environmentId }),
    ...(call.queryId ? { query: call.queryId, config: rest } : { config: { sql, ...rest } })
  }
}

export function resolveDatabaseCall(ws: LoadedWorkspace, input: DatabaseTarget): DatabaseCall {
  let connectorId = input.target
  let queryId = input.queryId
  if (!ws.connectors.has(connectorId)) {
    const dot = connectorId.lastIndexOf('.')
    if (dot > 0 && ws.connectors.has(connectorId.slice(0, dot)) && !queryId) {
      queryId = connectorId.slice(dot + 1)
      connectorId = connectorId.slice(0, dot)
    } else throw new DatabaseCallError(t('conector "{id}" não existe (há: {list})', { id: input.target, list: [...ws.connectors.keys()].join(', ') }))
  }
  const connector = resolveConnector(connectorId, ws.connectors)
  const params = input.params ?? {}
  let adapter: string | undefined
  let config: Record<string, unknown>
  if (queryId) {
    const endpoint = connector.endpoints.find((e) => e.id === queryId)
    if (!endpoint?.plugin) throw new DatabaseCallError(t('o conector {connector} não tem a consulta {id}', { connector: connectorId, id: queryId }))
    if (input.sql) throw new DatabaseCallError(t('a consulta {id} já tem o SQL: passe só os parâmetros', { id: queryId }))
    adapter = endpoint.plugin.adapter
    const saved = endpoint.plugin.config ?? {}
    const savedParams = saved['params'] && typeof saved['params'] === 'object' && !Array.isArray(saved['params']) ? (saved['params'] as Record<string, unknown>) : {}
    config = { ...saved, params: { ...savedParams, ...params } }
  } else {
    if (!input.sql?.trim()) throw new DatabaseCallError(t('informe o SQL ou uma consulta salva de {connector}', { connector: connectorId }))
    adapter = databaseAdapter(ws, connector.baseUrl, input.environmentId)
    config = { sql: input.sql, ...(Object.keys(params).length && { params }) }
  }
  if (!adapter) throw new DatabaseCallError(t('a baseUrl do conector {connector} não diz o banco (ex.: postgres://host:5432/banco)', { connector: connectorId }))
  if (input.rowLimit !== undefined) config['rowLimit'] = input.rowLimit
  return { adapter, connectorId, ...(queryId && { queryId }), ...(input.environmentId && { environmentId: input.environmentId }), config }
}

/** O adapter do banco pelo esquema da baseUrl (postgres://...); http(s) não é banco. */
export function databaseAdapter(ws: LoadedWorkspace, baseUrl: string | undefined, environmentId: string | undefined): string | undefined {
  if (!baseUrl) return undefined
  let url = baseUrl
  try {
    url = interpolate(baseUrl, environmentScope(ws, environmentId))
  } catch {
    // variável sem valor: o esquema pode estar no texto mesmo assim
  }
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(url)?.[1]?.toLowerCase()
  if (!scheme || scheme === 'http' || scheme === 'https') return undefined
  return officialDriver(scheme)?.protocol ?? scheme
}

export interface DriverRunnerOptions {
  stagingDir: string
  /** false: não baixa o driver que faltar (lança com a mensagem). */
  install?: boolean
  baseUrl?: string
  /** Pastas onde procurar o pacote se o download falhar (localDriverDirs). */
  localDirs?: readonly string[]
  signal?: AbortSignal
  /** Antes de baixar, para avisar a pessoa. */
  onInstall?: (driver: OfficialDriver) => void
  /** Só o plugin do driver oficial atende o adapter (o MCP: um plugin de terceiros não recebe a consulta do agente). */
  officialOnly?: boolean
  /** Falha se o driver oficial instalado é antigo e a atualização não baixou (a exportação precisa da versão nova). */
  requireLatest?: boolean
}

/** O runner de plugins com o driver do adapter instalado: o oficial que faltar é baixado e conferido pelo SHA-256 fixado. */
export async function driverRunner(manager: PluginManager, adapter: string, options: DriverRunnerOptions): Promise<FlowPluginRunner> {
  const driver = officialDriver(adapter)
  let runner = await manager.runner()
  const install = () => installDriver(manager, driver!, { stagingDir: options.stagingDir, baseUrl: options.baseUrl ?? driversBaseUrl(), ...(options.localDirs && { localDirs: options.localDirs }), ...(options.signal && { signal: options.signal }) })
  const found = runner.find('adapter', adapter)
  if (typeof found === 'string') {
    if (!driver) throw new DatabaseCallError(t('nenhum driver instalado fala {adapter}', { adapter }))
    if (options.install === false) throw new DatabaseCallError(t('o driver {plugin} não está instalado', { plugin: driver.plugin }))
    options.onInstall?.(driver)
    await install()
    runner = await manager.runner()
  } else if (driver && !('denied' in found) && found.pluginId === driver.plugin && options.install !== false) {
    // O oficial numa versão antiga (sem exportação aos poucos, por exemplo): sobe para a fixada no VVPost.
    const installed = (await manager.catalog()).plugins.find((p) => p.id === driver.plugin)?.version
    if (installed !== undefined && installed !== driver.version) {
      try {
        options.onInstall?.(driver)
        await install()
        runner = await manager.runner()
      } catch (err) {
        // Sem rede, a versão instalada segue atendendo; a exportação avisa se ela não der conta.
        if (options.requireLatest) throw err
      }
    }
  }
  if (!options.officialOnly) return runner
  const inner = runner
  return {
    find(kind, name) {
      const found = inner.find(kind, name)
      if (typeof found === 'string' || 'denied' in found) return found
      if (kind !== 'adapter' || !found.contribution.database || officialDriver(name)?.plugin !== found.pluginId) {
        return t('{name} não é um driver oficial de banco: o agente só usa os drivers oficiais', { name })
      }
      return found
    },
    invoke: (pluginId, invocation) => inner.invoke(pluginId, invocation)
  }
}

/**
 * O runner de um fluxo com os drivers oficiais dos nós Consulta instalados: rodar o fluxo é a ação da
 * pessoa, como no editor de consultas. Com a transação de teste, o driver antigo sobe para o fixado
 * (o antigo não segura a transação). Sem rede, o nó diz o motivo.
 */
export async function flowDriverRunner(manager: PluginManager, flow: Flow | undefined, options: { stagingDir: string; baseUrl?: string; localDirs?: readonly string[] }): Promise<FlowPluginRunner> {
  const adapters = new Set((flow?.nodes ?? []).flatMap((n) => (n.type === 'plugin' && n.plugin.adapter && officialDriver(n.plugin.adapter) ? [n.plugin.adapter] : [])))
  let runner: FlowPluginRunner | undefined
  for (const adapter of adapters) {
    try {
      runner = await driverRunner(manager, adapter, { ...options, ...(flow?.database?.rollback && { requireLatest: true }) })
    } catch {
      // O nó falha com PLUGIN_UNAVAILABLE e o motivo.
    }
  }
  return runner ?? manager.runner()
}

/**
 * Os drivers para o agente (query_database): só os oficiais, baixados e conferidos se faltarem. O
 * gerenciador de plugins sobe na primeira consulta (`manager`), para o servidor MCP não pagar por ele.
 */
export function agentDatabases(
  manager: () => Promise<PluginManager>,
  stagingDir: string,
  baseUrl?: string,
  localDirs?: () => Promise<readonly string[]>
): { runner(adapter: string, signal?: AbortSignal): Promise<FlowPluginRunner> } {
  return {
    runner: async (adapter, signal) => {
      // A organização pode desligar os plugins a qualquer momento (política do Control Plane).
      const off = featureDenial('plugins')
      if (off) throw new DatabaseCallError(off)
      const dirs = localDirs ? await localDirs() : undefined
      return driverRunner(await manager(), adapter, { stagingDir, officialOnly: true, ...(baseUrl && { baseUrl }), ...(dirs && { localDirs: dirs }), ...(signal && { signal }) })
    }
  }
}

/**
 * O banco de um conector para o catálogo do agente: o motor e as consultas salvas, uma linha cada
 * (`id: SQL (:params)`), com a ferramenta que roda. undefined: o conector não é um banco.
 */
export function databaseSummary(ws: LoadedWorkspace, connectorId: string): { database: string; queries: string[]; run: string } | undefined {
  let connector
  try {
    connector = resolveConnector(connectorId, ws.connectors)
  } catch {
    return undefined
  }
  const queries = connector.endpoints.filter((e) => e.plugin && officialDriver(e.plugin.adapter))
  const engine = databaseScheme(connector.baseUrl) ?? queries[0]?.plugin?.adapter
  if (!engine) return undefined
  return {
    database: officialDriver(engine)?.engine ?? engine,
    queries: queries.map((e) => {
      const config = e.plugin!.config ?? {}
      const sql = String(config['sql'] ?? '').replace(/\s+/g, ' ').trim()
      const params = config['params'] && typeof config['params'] === 'object' && !Array.isArray(config['params']) ? Object.keys(config['params']) : []
      return `${e.id}: ${sql.length > 160 ? `${sql.slice(0, 159)}…` : sql}${params.length ? ` (${params.map((p) => `:${p}`).join(', ')})` : ''}`
    }),
    run: `query_database { connectorId: "${connectorId}", queryId | sql, params }`
  }
}
