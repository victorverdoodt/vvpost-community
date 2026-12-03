import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { interpolate } from '@vvpost/core/connectors/template'
import { environmentScope, loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { driversBaseUrl, installDriver, OFFICIAL_DRIVERS, officialDriver } from '@vvpost/core/database/drivers'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { featureDenial } from '@vvpost/core/policy/features'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { createSecretSanitizer } from '@vvpost/core/sanitizer'
import type { PluginManager } from '@vvpost/core/plugins/manager'
import { t } from '../i18n'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost db é a mesma nos dois idiomas (os exemplos são o que importa).
export const DB_HELP = `vvpost db: consultas no banco de um conector, com a senha do cofre.

Uso:
  vvpost db query <conector> "<sql>" [opções]     Roda um comando SQL no banco do conector
  vvpost db query <conector>.<consulta> [opções]  Roda a consulta com nome (um endpoint do conector)
  vvpost db drivers [--install <banco>]           Os drivers oficiais e quais estão instalados

  --env <id>              Ambiente (padrão: o único que não é protegido)
  -p, --param k=v         Valor de um :nome do SQL (repetível); JSON quando é JSON (42, true, null)
  --limit <n>             Linhas no máximo (até o limite do ambiente, padrão 200)
  --json                  O resultado inteiro em JSON (rows, fields, rowCount, truncated)
  --no-install            Não baixa o driver que faltar
  --workspace, --project  Como nos outros comandos

O SQL só lê, numa transação só leitura, a menos que o ambiente libere escrita (database.allowWrite);
ambiente protegido (produção) nunca escreve fora do app. Valores entram por :nome, nunca no texto do
SQL. Colunas de dado pessoal (cpf, email, telefone...) saem mascaradas. O driver é baixado na primeira
consulta e conferido pelo SHA-256 fixado no VVPost.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  env: { type: 'string' },
  param: { type: 'string', short: 'p', multiple: true },
  limit: { type: 'string' },
  json: { type: 'boolean' },
  install: { type: 'string' },
  'no-install': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }
} as const

class UsageError extends Error {}

interface DbResult {
  rows: Record<string, unknown>[]
  fields: { name: string; type?: string }[]
  rowCount: number
  truncated: boolean
  command?: string
  masked?: string[]
}

/** `vvpost db`: o driver de banco pelo terminal, com as travas do VVPost (database/gate.ts). */
export async function dbCommand(argv: string[], io: Io, managerFor?: () => PluginManager): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost db: ${(err as Error).message}\n${t('Use vvpost db --help para ver as opções.')}\n`)
    return 2
  }
  const { values, positionals } = parsed
  const [sub, target, sqlArg] = positionals
  if (values.help || !sub) {
    io.stdout(DB_HELP)
    return values.help ? 0 : 2
  }
  const off = featureDenial('plugins')
  if (off) {
    io.stderr(`vvpost db: ${off}\n`)
    return 3
  }
  const userData = defaultUserDataDir(io.env)
  const manager = managerFor?.() ?? new (await import('@vvpost/core/plugins/manager')).PluginManager(pluginLocations(io.appDir, userData))
  const stagingDir = join(userData, 'drivers.staging')
  try {
    if (sub === 'drivers') return await driversCommand(manager, values.install, stagingDir, io)
    if (sub !== 'query') throw new UsageError(t('subcomando desconhecido "{sub}"', { sub }))
    if (!target) throw new UsageError(t('informe o conector: vvpost db query <conector> "<sql>"'))
    const ws = await loadWorkspace(workspaceDir(io, values))
    const call = resolveCall(ws, target, sqlArg, values)
    // O driver oficial que faltar é baixado agora, conferido pelo hash fixado no VVPost.
    const runner = await manager.runner()
    if (typeof runner.find('adapter', call.adapter) === 'string') {
      const driver = officialDriver(call.adapter)
      if (!driver) throw new UsageError(t('nenhum driver instalado fala {adapter}', { adapter: call.adapter }))
      if (values['no-install']) throw new UsageError(t('o driver {plugin} não está instalado (rode sem --no-install ou vvpost db drivers --install {engine})', { plugin: driver.plugin, engine: driver.engine }))
      io.stderr(`[vvpost] ${t('baixando o driver {plugin}@{version}…', { plugin: driver.plugin, version: driver.version })}\n`)
      await installDriver(manager, driver, { stagingDir, baseUrl: driversBaseUrl(io.env), ...(io.signal && { signal: io.signal }) })
    }
    const http = io.http ?? createHttpDispatcher({}, { proxy: { mode: 'env' } })
    const sanitizer = createSecretSanitizer()
    sanitizer.addWorkspace(ws)
    const result = await runAdapterRequest(
      { id: 'db', adapter: call.adapter, connectorId: call.connectorId, ...(call.environmentId && { environmentId: call.environmentId }), config: call.config },
      { workspace: ws, auth: createAuthEngine(), http: sanitizer.track(http), plugins: await manager.runner(), ...(io.signal && { signal: io.signal }) }
    )
    if (!result.ok) {
      io.stderr(`vvpost db: ${sanitizer.text(`[${result.error.code}] ${result.error.message}`)}\n`)
      return result.error.code === 'POLICY_DENIED' ? 3 : 1
    }
    const data = sanitizer.sanitize(JSON.parse(result.response.body) as DbResult)
    io.stdout(values.json ? `${JSON.stringify(data, null, 2)}\n` : table(data))
    return 0
  } catch (err) {
    io.stderr(`vvpost db: ${(err as Error).message}\n`)
    return err instanceof UsageError ? 2 : 1
  } finally {
    await manager.shutdown()
  }
}

async function driversCommand(manager: PluginManager, install: string | undefined, stagingDir: string, io: Io): Promise<number> {
  if (install) {
    const driver = officialDriver(install)
    if (!driver) throw new UsageError(t('não há driver oficial para {name} (há: {list})', { name: install, list: OFFICIAL_DRIVERS.map((d) => d.engine).join(', ') }))
    const done = await installDriver(manager, driver, { stagingDir, baseUrl: driversBaseUrl(io.env) })
    io.stdout(done.installed ? `${t('Instalado: {plugin}@{version}', { plugin: driver.plugin, version: done.version })}\n` : `${t('Já instalado: {plugin}@{version}', { plugin: driver.plugin, version: done.version })}\n`)
    return 0
  }
  const plugins = (await manager.catalog()).plugins
  for (const d of OFFICIAL_DRIVERS) {
    const have = plugins.find((p) => p.id === d.plugin)
    const state = have ? (have.version === d.version ? t('instalado') : t('instalado {version} (há {latest})', { version: have.version, latest: d.version })) : t('não instalado')
    io.stdout(`${d.engine.padEnd(12)} ${`${d.plugin}@${d.version}`.padEnd(32)} ${d.license.padEnd(12)} ${state}\n`)
  }
  return 0
}

function workspaceDir(io: Io, values: { workspace?: string | undefined; project?: string | undefined }): string {
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new UsageError(t('workspace não encontrado: {folder}', { folder }))
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  const base = enclosingProjectDir(folder) ?? folder
  return projectId ? projectDir(base, projectId) : base
}

/** O conector, o adapter (pelo endpoint ou pelo esquema da baseUrl), o ambiente e a config da consulta. */
function resolveCall(
  ws: LoadedWorkspace,
  target: string,
  sqlArg: string | undefined,
  values: { env?: string | undefined; param?: string[] | undefined; limit?: string | undefined }
): { adapter: string; connectorId: string; environmentId?: string; config: Record<string, unknown> } {
  let connectorId = target
  let endpointId: string | undefined
  if (!ws.connectors.has(target)) {
    const dot = target.lastIndexOf('.')
    if (dot > 0 && ws.connectors.has(target.slice(0, dot))) {
      connectorId = target.slice(0, dot)
      endpointId = target.slice(dot + 1)
    } else throw new UsageError(t('conector "{id}" não existe (há: {list})', { id: target, list: [...ws.connectors.keys()].join(', ') }))
  }
  const connector = resolveConnector(connectorId, ws.connectors)
  const environmentId = values.env ?? defaultEnvironment(ws)
  const params = Object.fromEntries(
    (values.param ?? []).map((p) => {
      const i = p.indexOf('=')
      if (i <= 0) throw new UsageError(t('--param espera chave=valor (recebeu "{value}")', { value: p }))
      return [p.slice(0, i), jsonOrText(p.slice(i + 1))]
    })
  )
  const limit = values.limit === undefined ? undefined : Number(values.limit)
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new UsageError(t('--limit espera um número inteiro positivo'))
  let adapter: string | undefined
  let config: Record<string, unknown>
  if (endpointId) {
    const endpoint = connector.endpoints.find((e) => e.id === endpointId)
    if (!endpoint?.plugin) throw new UsageError(t('o conector {connector} não tem a consulta {id}', { connector: connectorId, id: endpointId }))
    if (sqlArg) throw new UsageError(t('a consulta {id} já tem o SQL: passe só os parâmetros (--param)', { id: endpointId }))
    adapter = endpoint.plugin.adapter
    const saved = endpoint.plugin.config ?? {}
    const savedParams = saved['params'] && typeof saved['params'] === 'object' && !Array.isArray(saved['params']) ? (saved['params'] as Record<string, unknown>) : {}
    config = { ...saved, params: { ...savedParams, ...params } }
  } else {
    if (!sqlArg) throw new UsageError(t('informe o SQL: vvpost db query {connector} "select ..."', { connector: connectorId }))
    const sql = sqlArg.startsWith('@') ? readFileSync(resolve(sqlArg.slice(1)), 'utf8') : sqlArg
    adapter = schemeOf(ws, connector.baseUrl, environmentId)
    config = { sql, ...(Object.keys(params).length && { params }) }
  }
  if (!adapter) throw new UsageError(t('a baseUrl do conector {connector} não diz o banco (ex.: postgres://host:5432/banco)', { connector: connectorId }))
  if (limit !== undefined) config['rowLimit'] = limit
  return { adapter, connectorId, ...(environmentId && { environmentId }), config }
}

function schemeOf(ws: LoadedWorkspace, baseUrl: string | undefined, environmentId: string | undefined): string | undefined {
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

function defaultEnvironment(ws: LoadedWorkspace): string | undefined {
  const all = [...ws.environments.values()]
  if (!all.length) return undefined
  const open = all.filter((e) => !isProtectedEnvironment(e))
  if (open.length === 1) return open[0]!.id
  throw new UsageError(t('escolha o ambiente com --env: {envs}', { envs: all.map((e) => e.id + (isProtectedEnvironment(e) ? ' (protegido)' : '')).join(', ') }))
}

function jsonOrText(v: string): unknown {
  try {
    const parsed: unknown = JSON.parse(v)
    return typeof parsed === 'object' && parsed !== null ? v : parsed
  } catch {
    return v
  }
}

/** Tabela de texto, com as colunas alinhadas e os valores longos cortados. */
function table(data: DbResult): string {
  const names = data.fields.map((f) => f.name)
  if (!names.length) return `${data.command ?? 'OK'} ${data.rowCount}\n`
  const cell = (v: unknown) => {
    const text = v === null || v === undefined ? 'NULL' : typeof v === 'object' ? JSON.stringify(v) : String(v)
    const line = text.replace(/\s+/g, ' ')
    return line.length > 60 ? `${line.slice(0, 59)}…` : line
  }
  const rows = data.rows.map((r) => names.map((n) => cell(r[n])))
  const widths = names.map((n, i) => Math.max(n.length, ...rows.map((r) => r[i]!.length)))
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join(' | ').trimEnd()
  const out = [line(names), widths.map((w) => '-'.repeat(w)).join('-+-'), ...rows.map(line)]
  const notes = [
    t('{n} linha', { n: data.rows.length, plural: '{n} linhas' }),
    ...(data.truncated ? [t('cortado no limite (use --limit ou database.rowLimit no ambiente)')] : []),
    ...(data.masked?.length ? [t('mascaradas: {columns}', { columns: data.masked.join(', ') })] : [])
  ]
  return `${out.join('\n')}\n(${notes.join('; ')})\n`
}
