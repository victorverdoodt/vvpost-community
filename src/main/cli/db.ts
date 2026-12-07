import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { driversBaseUrl, installDriver, installDriverFrom, OFFICIAL_DRIVERS, officialDriver, rememberDriverFolder, rememberJdbcEngine } from '@vvpost/core/database/drivers'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { featureDenial } from '@vvpost/core/policy/features'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { createSecretSanitizer } from '@vvpost/core/sanitizer'
import type { PluginManager } from '@vvpost/core/plugins/manager'
import { t } from '../i18n'
import { DatabaseCallError, databaseRequest, driverPlaces, driverRunner, jdbcFor, resolveDatabaseCall, type DatabaseCall } from '../database-call'
import type { Io } from './index'
import { createWriteStream } from 'node:fs'
import { Writable } from 'node:stream'
import { EXPORT_FORMATS, isExportFormat, type ExportFormat } from '@vvpost/core/database/export'
import { exportQuery } from '@vvpost/core/database/export-query'
import { introspectDatabase, writeSchemaSnapshot } from '@vvpost/core/database/schema'
import type { AdapterRequestContext } from '@vvpost/core/flows/adapter-request'

// i18n-ignore-next-line: a ajuda do vvpost db é a mesma nos dois idiomas (os exemplos são o que importa).
export const DB_HELP = `vvpost db: consultas no banco de um conector, com a senha do cofre.

Uso:
  vvpost db query <conector> "<sql>" [opções]     Roda um comando SQL no banco do conector
  vvpost db query <conector>.<consulta> [opções]  Roda a consulta com nome (um endpoint do conector)
  vvpost db export <conector>[.<consulta>] ["<sql>"] --format <f> [--out <arquivo>]
                                                  O resultado inteiro num arquivo, lido aos poucos
                                                  (sem o limite de linhas; só consulta que lê)
  vvpost db schema <conector> [--env <id>]        Lê as tabelas, colunas e chaves do banco e guarda em
                                                  databases/<conector>.schema.json, para o {{> schema}}
                                                  da documentação (--json mostra em vez de gravar)
  vvpost db drivers [--install <banco>]           Os drivers oficiais e quais estão instalados
  vvpost db drivers --install <banco> --from <pasta|zip>
                                                  Instala sem rede, do pacote oficial numa pasta

  --env <id>              Ambiente (padrão: o único que não é protegido)
  -p, --param k=v         Valor de um :nome do SQL (repetível); JSON quando é JSON (42, true, null)
  --limit <n>             Linhas no máximo (até o limite do ambiente, padrão 200)
  --json                  O resultado inteiro em JSON (rows, fields, rowCount, truncated)
  --no-install            Não baixa o driver que faltar
  --from <pasta|zip>      drivers --install: o pacote vem desta pasta (conferido pelo mesmo SHA-256)
  --format <f>            export: csv, tsv, json, jsonl, xlsx, sql (INSERT) ou markdown
  --out <arquivo>         export: o arquivo (padrão: a saída padrão; xlsx pede arquivo)
  --table <nome>          export sql: a tabela do INSERT (padrão: resultado)
  --delimiter <c>         export csv: o separador (padrão: vírgula)
  --bom                   export csv e tsv: BOM do UTF-8, para o Excel ler os acentos
  --workspace, --project  Como nos outros comandos

O SQL só lê, numa transação só leitura, a menos que o ambiente libere escrita (database.allowWrite);
ambiente protegido (produção) nunca escreve fora do app. Valores entram por :nome, nunca no texto do
SQL. Colunas de dado pessoal (cpf, email, telefone...) saem mascaradas. O driver é baixado na primeira
consulta e conferido pelo SHA-256 fixado no VVPost. Sem rede, ele procura o mesmo pacote nas pastas de
VVPOST_DRIVERS_DIR e nas já usadas com --from (ou escolhidas no app); sem o pacote, a consulta roda pela
ponte JDBC com o .jar que o DBeaver baixou (ou um .jar nessas pastas) e o Java do DBeaver ou do sistema
(VVPOST_JAVA escolhe outro; VVPOST_JDBC=off desliga).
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
  from: { type: 'string' },
  format: { type: 'string' },
  out: { type: 'string' },
  table: { type: 'string' },
  delimiter: { type: 'string' },
  bom: { type: 'boolean' },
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
    if (sub === 'drivers') return await driversCommand(manager, values.install, values.from, stagingDir, userData, io)
    if (values.from) throw new UsageError(t('--from vale só com vvpost db drivers --install <banco>'))
    if (sub !== 'query' && sub !== 'export' && sub !== 'schema') throw new UsageError(t('subcomando desconhecido "{sub}"', { sub }))
    const format = values.format
    if (sub === 'export' && !isExportFormat(format)) throw new UsageError(t('--format espera um de: {list}', { list: EXPORT_FORMATS.join(', ') }))
    if (sub === 'export' && format === 'xlsx' && !values.out) throw new UsageError(t('xlsx é binário: informe o arquivo com --out'))
    if (!target) throw new UsageError(t('informe o conector: vvpost db query <conector> "<sql>"'))
    const ws = await loadWorkspace(workspaceDir(io, values))
    if (sub === 'schema' && (sqlArg || target.includes('.') && !ws.connectors.has(target))) throw new UsageError(t('schema lê o banco inteiro: vvpost db schema <conector>'))
    const call = resolveCall(ws, target, sub === 'schema' ? 'select 1' : sqlArg, values)
    // O driver oficial que faltar é baixado agora, conferido pelo hash fixado no VVPost.
    const runner = await driverRunner(manager, call.adapter, {
      stagingDir,
      install: !values['no-install'],
      baseUrl: driversBaseUrl(io.env),
      ...(await driverPlaces(userData, io.env, (setup) => io.stderr(`[vvpost] ${t('sem o driver oficial: ponte JDBC com {jar}', { jar: setup.jar })}\n`))),
      ...(io.signal && { signal: io.signal }),
      onInstall: (driver) => io.stderr(`[vvpost] ${t('baixando o driver {plugin}@{version}…', { plugin: driver.plugin, version: driver.version })}\n`)
    })
    const http = io.http ?? createHttpDispatcher({}, { proxy: { mode: 'env' } })
    if (sub === 'schema') return await schemaCommand(call, { workspace: ws, auth: createAuthEngine(), http, plugins: runner, ...(io.signal && { signal: io.signal }) }, !!values.json, io)
    if (sub === 'export') return await exportCommand(call, { workspace: ws, auth: createAuthEngine(), http, plugins: runner, ...(io.signal && { signal: io.signal }) }, values, io)
    const sanitizer = createSecretSanitizer()
    sanitizer.addWorkspace(ws)
    const result = await runAdapterRequest(
      databaseRequest(call, 'db'),
      { workspace: ws, auth: createAuthEngine(), http: sanitizer.track(http), plugins: runner, ...(io.signal && { signal: io.signal }) }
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
    return err instanceof UsageError || err instanceof DatabaseCallError ? 2 : 1
  } finally {
    await manager.shutdown()
  }
}

/** `vvpost db export`: o resultado inteiro no arquivo (ou na saída padrão), lote a lote, com o progresso no stderr. */
async function exportCommand(
  call: DatabaseCall,
  ctx: AdapterRequestContext,
  values: { format?: string | undefined; out?: string | undefined; table?: string | undefined; delimiter?: string | undefined; bom?: boolean | undefined },
  io: Io
): Promise<number> {
  const format = values.format as ExportFormat
  const file = values.out ? resolve(io.cwd, values.out) : undefined
  const out: Writable = file ? createWriteStream(file) : new Writable({ write: (chunk: Buffer, _enc, done) => (io.stdout(chunk.toString('utf8')), done()) })
  const closed = new Promise<void>((ok, ko) => {
    out.once('finish', ok)
    out.once('error', ko)
  })
  let shown = 0
  const result = await exportQuery(
    databaseRequest(call, 'db-export'),
    ctx,
    {
      format,
      out,
      ...(values.table && { table: values.table }),
      ...(values.delimiter && { delimiter: values.delimiter }),
      ...(values.bom && { bom: true }),
      onProgress: (rows) => {
        if (file && rows - shown >= 100_000) {
          shown = rows
          io.stderr(`[vvpost] ${t('{n} linha exportada', { n: rows, plural: '{n} linhas exportadas' })}\n`)
        }
      }
    }
  )
  out.end()
  await closed
  if (!result.ok) {
    io.stderr(`vvpost db: [${result.error.code}] ${result.error.message}\n`)
    if (file) io.stderr(`${t('{n} linha ficou no arquivo antes do erro', { n: result.rows, plural: '{n} linhas ficaram no arquivo antes do erro' })}\n`)
    return result.error.code === 'POLICY_DENIED' ? 3 : 1
  }
  if (file) {
    const masked = result.masked.length ? `; ${t('mascaradas: {columns}', { columns: result.masked.join(', ') })}` : ''
    io.stderr(`${t('{n} linha em {file}', { n: result.rows, file, plural: '{n} linhas em {file}' })}${masked}\n`)
  }
  return 0
}

/** `vvpost db schema`: o schema do banco no Git (database/schema.ts), ou na saída com --json. */
async function schemaCommand(call: DatabaseCall, ctx: AdapterRequestContext, json: boolean, io: Io): Promise<number> {
  const result = await introspectDatabase({ adapter: call.adapter, connectorId: call.connectorId, ...(call.environmentId && { environmentId: call.environmentId }) }, ctx)
  if (!result.ok) {
    io.stderr(`vvpost db: [${result.error.code}] ${result.error.message}\n`)
    return result.error.code === 'POLICY_DENIED' ? 3 : 1
  }
  if (json) {
    io.stdout(`${JSON.stringify(result.schema, null, 2)}\n`)
    return 0
  }
  const saved = await writeSchemaSnapshot(ctx.workspace.dir, result.schema)
  const tables = result.schema.tables.length
  io.stdout(
    `${saved.changed ? t('{n} tabela em {file}', { n: tables, file: saved.file, plural: '{n} tabelas em {file}' }) : t('{file} já estava em dia ({n} tabela)', { n: tables, file: saved.file, plural: '{file} já estava em dia ({n} tabelas)' })}\n`
  )
  return 0
}

async function driversCommand(manager: PluginManager, install: string | undefined, from: string | undefined, stagingDir: string, userData: string, io: Io): Promise<number> {
  if (from && !install) throw new UsageError(t('--from pede o banco: vvpost db drivers --install <banco> --from <pasta>'))
  if (install) {
    const driver = officialDriver(install)
    if (!driver) throw new UsageError(t('não há driver oficial para {name} (há: {list})', { name: install, list: OFFICIAL_DRIVERS.map((d) => d.engine).join(', ') }))
    let done: Awaited<ReturnType<typeof installDriver>>
    try {
      done = from
        ? await installDriverFrom(manager, driver, resolve(io.cwd, from), { stagingDir })
        : await installDriver(manager, driver, { stagingDir, baseUrl: driversBaseUrl(io.env), localDirs: (await driverPlaces(userData, io.env)).localDirs })
    } catch (err) {
      // Sem o pacote oficial: a ponte JDBC, com o .jar da pasta do --from ou do DBeaver.
      const places = await driverPlaces(userData, io.env)
      const setup = await jdbcFor(driver.engine, { ...places.jdbc, dirs: [...(from ? [resolve(io.cwd, from)] : []), ...places.jdbc.dirs] })
      if (typeof setup === 'string') throw new Error(`${(err as Error).message} ${t('Ponte JDBC: {reason}.', { reason: setup })}`)
      if (from) await rememberDriverFolder(userData, resolve(io.cwd, from))
      await rememberJdbcEngine(userData, driver.engine)
      io.stdout(`${t('Sem o driver oficial: {engine} roda pela ponte JDBC com {jar} (Java: {java}).', { engine: driver.engine, jar: setup.jar, java: setup.java })}\n`)
      return 0
    }
    if (from) await rememberDriverFolder(userData, resolve(io.cwd, from))
    if (done.from) io.stderr(`[vvpost] ${t('pacote local: {file}', { file: done.from })}\n`)
    io.stdout(done.installed ? `${t('Instalado: {plugin}@{version}', { plugin: driver.plugin, version: done.version })}\n` : `${t('Já instalado: {plugin}@{version}', { plugin: driver.plugin, version: done.version })}\n`)
    return 0
  }
  const plugins = (await manager.catalog()).plugins
  const places = await driverPlaces(userData, io.env)
  for (const d of OFFICIAL_DRIVERS) {
    const have = plugins.find((p) => p.id === d.plugin)
    let state = have ? (have.version === d.version ? t('instalado') : t('instalado {version} (há {latest})', { version: have.version, latest: d.version })) : t('não instalado')
    if (!have) {
      // Sem o oficial: diz se a ponte JDBC atende (o .jar do DBeaver ou de uma pasta escolhida).
      const setup = await jdbcFor(d.engine, places.jdbc)
      if (typeof setup !== 'string') state += `; ${t('ponte JDBC: {jar}', { jar: setup.jar })}`
    }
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

/** O conector, o adapter, o ambiente e a config da consulta (database-call.ts), com as opções do terminal. */
function resolveCall(
  ws: LoadedWorkspace,
  target: string,
  sqlArg: string | undefined,
  values: { env?: string | undefined; param?: string[] | undefined; limit?: string | undefined }
): DatabaseCall {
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
  const sql = sqlArg?.startsWith('@') ? readFileSync(resolve(sqlArg.slice(1)), 'utf8') : sqlArg
  return resolveDatabaseCall(ws, {
    target,
    ...(sql !== undefined && { sql }),
    params,
    ...(environmentId && { environmentId }),
    ...(limit !== undefined && { rowLimit: limit })
  })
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
