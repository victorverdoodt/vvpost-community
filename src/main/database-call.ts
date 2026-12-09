import { basename, join } from 'node:path'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { interpolate } from '@vvpost/core/connectors/template'
import { environmentScope, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { driversBaseUrl, driverUpToDate, installDriver, jdbcEngines, localDriverDirs, officialDriver, rememberJdbcEngine, type OfficialDriver } from '@vvpost/core/database/drivers'
import { dbeaverDriverDirs, findJdbc, JDBC_BRIDGE_ID, JDBC_ENGINES, withJdbcBridge, type JdbcSetup } from '@vvpost/core/database/jdbc'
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
  /** Sem o driver oficial (download falhou), a ponte JDBC com o .jar do DBeaver ou de uma pasta escolhida. */
  jdbc?: JdbcOptions
}

export interface JdbcOptions {
  /** Onde ficam as classes da ponte (userData). */
  cacheDir: string
  /** Pastas onde procurar o .jar, além das do DBeaver (as escolhidas pela pessoa). */
  dirs: readonly string[]
  /** Bancos que já rodaram pela ponte: vão direto a ela, sem tentar o download antes. */
  preferred?: readonly string[]
  env?: NodeJS.ProcessEnv
  /** A ponte vai atender: para avisar a pessoa (o .jar e o Java). */
  onUse?: (setup: JdbcSetup) => void
}

/** A ponte JDBC para o banco, ou o motivo de não haver. VVPOST_JDBC=off desliga. */
export async function jdbcFor(engine: string, jdbc: JdbcOptions): Promise<JdbcSetup | string> {
  const env = jdbc.env ?? process.env
  if (env['VVPOST_JDBC'] === 'off') return t('a ponte JDBC está desligada (VVPOST_JDBC=off)')
  return findJdbc(engine, [...dbeaverDriverDirs(env), ...jdbc.dirs], env)
}

/** O runner de plugins com o driver do adapter instalado: o oficial que faltar é baixado e conferido pelo SHA-256 fixado. */
export async function driverRunner(manager: PluginManager, adapter: string, options: DriverRunnerOptions): Promise<FlowPluginRunner> {
  const driver = officialDriver(adapter)
  let runner = await manager.runner()
  const install = () => installDriver(manager, driver!, { stagingDir: options.stagingDir, baseUrl: options.baseUrl ?? driversBaseUrl(), ...(options.localDirs && { localDirs: options.localDirs }), ...(options.signal && { signal: options.signal }) })
  const found = runner.find('adapter', adapter)
  const bridge = async (failure: Error): Promise<FlowPluginRunner> => {
    if (!options.jdbc || !driver) throw failure
    const setup = await jdbcFor(driver.engine, options.jdbc)
    if (typeof setup === 'string') throw new DatabaseCallError(`${failure.message} ${t('Ponte JDBC: {reason}.', { reason: setup })}`)
    options.jdbc.onUse?.(setup)
    return withJdbcBridge(runner, adapter, driver.engine, setup, options.jdbc.cacheDir)
  }
  if (typeof found === 'string') {
    if (!driver) throw new DatabaseCallError(t('nenhum driver instalado fala {adapter}', { adapter }))
    if (options.jdbc?.preferred?.includes(driver.engine)) {
      const setup = await jdbcFor(driver.engine, options.jdbc)
      if (typeof setup !== 'string') {
        options.jdbc.onUse?.(setup)
        runner = withJdbcBridge(runner, adapter, driver.engine, setup, options.jdbc.cacheDir)
        return options.officialOnly ? officialOnlyRunner(runner) : runner
      }
    }
    if (options.install === false) {
      runner = await bridge(new DatabaseCallError(t('o driver {plugin} não está instalado', { plugin: driver.plugin })))
      return options.officialOnly ? officialOnlyRunner(runner) : runner
    }
    try {
      options.onInstall?.(driver)
      await install()
      runner = await manager.runner()
    } catch (err) {
      if (options.signal?.aborted) throw err
      runner = await bridge(err as Error)
    }
  } else if (driver && !('denied' in found) && found.pluginId === driver.plugin && options.install !== false) {
    // O oficial numa versão antiga (sem exportação aos poucos, por exemplo): sobe para a fixada no VVPost.
    // A versão mais nova da fonte Oficial (assinada pela curadoria) segue: só a mais velha sobe para a fixada.
    const installed = (await manager.catalog()).plugins.find((p) => p.id === driver.plugin)
    if (installed !== undefined && !driverUpToDate(driver, installed)) {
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
  return options.officialOnly ? officialOnlyRunner(runner) : runner
}

/** Só o driver oficial (ou a ponte JDBC no lugar dele) atende o adapter: o MCP não manda a consulta do agente a plugin de terceiros. */
function officialOnlyRunner(inner: FlowPluginRunner): FlowPluginRunner {
  return {
    find(kind, name) {
      const found = inner.find(kind, name)
      if (typeof found === 'string' || 'denied' in found) return found
      if (kind !== 'adapter' || !found.contribution.database || (officialDriver(name)?.plugin !== found.pluginId && found.pluginId !== JDBC_BRIDGE_ID)) {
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
export async function flowDriverRunner(
  manager: PluginManager,
  flow: Flow | undefined,
  options: { stagingDir: string; baseUrl?: string; localDirs?: readonly string[]; jdbc?: JdbcOptions }
): Promise<FlowPluginRunner> {
  const adapters = new Set((flow?.nodes ?? []).flatMap((n) => (n.type === 'plugin' && n.plugin.adapter && officialDriver(n.plugin.adapter) ? [n.plugin.adapter] : [])))
  // Cada banco com o seu runner: um pode estar no driver oficial e outro na ponte JDBC.
  const byAdapter = new Map<string, FlowPluginRunner>()
  for (const adapter of adapters) {
    try {
      byAdapter.set(adapter, await driverRunner(manager, adapter, { ...options, ...(flow?.database?.rollback && { requireLatest: true }) }))
    } catch {
      // O nó falha com PLUGIN_UNAVAILABLE e o motivo.
    }
  }
  const base = await manager.runner()
  if (!byAdapter.size) return base
  return {
    find: (kind, name) => ((kind === 'adapter' && byAdapter.get(name)) || base).find(kind, name),
    invoke: (pluginId, invocation) => ((invocation.kind === 'adapter' && byAdapter.get(invocation.name)) || base).invoke(pluginId, invocation)
  }
}

/** O que muda por máquina na busca dos drivers: as pastas escolhidas e a ponte JDBC. */
export type DriverPlaces = () => Promise<{ localDirs?: readonly string[]; jdbc?: JdbcOptions }>

/**
 * As pastas escolhidas (e as de VVPOST_DRIVERS_DIR) e a ponte JDBC, lidas do userData: o mesmo no app,
 * no CLI e no MCP. Usar a ponte uma vez lembra o banco, para a próxima não esperar o download falhar.
 */
export async function driverPlaces(userData: string, env: NodeJS.ProcessEnv = process.env, onUse?: (setup: JdbcSetup, engine: string) => void): Promise<{ localDirs: string[]; jdbc: JdbcOptions }> {
  const [localDirs, preferred] = await Promise.all([localDriverDirs(userData, env), jdbcEngines(userData)])
  return {
    localDirs,
    jdbc: {
      cacheDir: join(userData, 'jdbc'),
      dirs: localDirs,
      preferred,
      env,
      onUse: (setup) => {
        const engine = JDBC_ENGINES.find((e) => e.jar.test(basename(setup.jar)))?.engine
        if (engine) {
          onUse?.(setup, engine)
          void rememberJdbcEngine(userData, engine).catch(() => undefined)
        }
      }
    }
  }
}

/**
 * Os drivers para o agente (query_database): só os oficiais (ou a ponte JDBC no lugar deles), baixados
 * e conferidos se faltarem. O gerenciador de plugins sobe na primeira consulta (`manager`), para o
 * servidor MCP não pagar por ele.
 */
export function agentDatabases(
  manager: () => Promise<PluginManager>,
  stagingDir: string,
  baseUrl?: string,
  places?: DriverPlaces
): { runner(adapter: string, signal?: AbortSignal): Promise<FlowPluginRunner> } {
  return {
    runner: async (adapter, signal) => {
      // A organização pode desligar os plugins a qualquer momento (política do Control Plane).
      const off = featureDenial('plugins')
      if (off) throw new DatabaseCallError(off)
      const extra = places ? await places() : {}
      return driverRunner(await manager(), adapter, { stagingDir, officialOnly: true, ...(baseUrl && { baseUrl }), ...extra, ...(signal && { signal }) })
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
