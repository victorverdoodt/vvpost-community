import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, delimiter, join, posix, win32 } from 'node:path'
import { createInterface } from 'node:readline'
import { t } from '../i18n'
import type { FlowPluginRunner } from '../plugins/manager'
import type { PluginContribution } from '../types'
import { JDBC_BRIDGE_CLASSES, JDBC_BRIDGE_SOURCE_SHA256 } from './jdbc-bridge.gen'

/**
 * Ponte JDBC (docs/databases.md): quando o driver oficial do VVPost não está instalado e o download
 * falhou, a consulta roda pelo driver JDBC que já existe na máquina (o .jar que o DBeaver baixou, ou
 * uma pasta escolhida) com o Java do DBeaver ou o do sistema. O SQL chega já conferido pelo VVPost
 * (database/gate.ts): mesma transação só leitura, limite de linhas, tempo e máscara de dados pessoais.
 *
 * A ponte roda fora do processo isolado dos plugins (o Java não cabe nele): só sobe com um .jar
 * achado nas pastas do DBeaver ou nas escolhidas pela pessoa, e liga só ao host do conector.
 */

export interface JdbcEngine {
  /** O banco do VVPost (o engine do driver oficial). */
  engine: string
  /** O nome do .jar do driver JDBC (com a versão), nas pastas do DBeaver ou numa escolhida. */
  jar: RegExp
  /** Onde o DBeaver guarda: drivers/maven/maven-central/<grupo>/. */
  group: string
}

export const JDBC_ENGINES: readonly JdbcEngine[] = [
  { engine: 'postgres', jar: /^postgresql-(\d+(?:\.\d+)*)(?:\.jre\d+)?\.jar$/i, group: 'org.postgresql' },
  { engine: 'mysql', jar: /^(?:mysql-connector-j|mysql-connector-java|mariadb-java-client)-(\d+(?:\.\d+)*)\.jar$/i, group: 'com.mysql' },
  { engine: 'sqlserver', jar: /^mssql-jdbc-(\d+(?:\.\d+)*)\.jre\d+\.jar$/i, group: 'com.microsoft.sqlserver' },
  { engine: 'oracle', jar: /^ojdbc\d+-(\d+(?:\.\d+)*)\.jar$/i, group: 'com.oracle.database.jdbc' }
]

export const jdbcEngine = (engine: string): JdbcEngine | undefined => JDBC_ENGINES.find((e) => e.engine === engine)

/** As pastas onde o DBeaver guarda os drivers que baixa (Windows, macOS, Linux e o Flatpak). */
export function dbeaverDriverDirs(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string[] {
  // Os caminhos do sistema pedido, não do que roda (os testes simulam os três).
  const join = platform === 'win32' ? win32.join : posix.join
  if (platform === 'win32') return [join(env['APPDATA'] ?? join(home, 'AppData', 'Roaming'), 'DBeaverData', 'drivers')]
  if (platform === 'darwin') return [join(home, 'Library', 'DBeaverData', 'drivers')]
  return [
    join(env['XDG_DATA_HOME'] ?? join(home, '.local', 'share'), 'DBeaverData', 'drivers'),
    join(home, '.var', 'app', 'io.dbeaver.DBeaverCommunity', 'data', 'DBeaverData', 'drivers'),
    join(home, 'snap', 'dbeaver-ce', 'current', '.local', 'share', 'DBeaverData', 'drivers')
  ]
}

/** O Java: VVPOST_JAVA, o que vem com o DBeaver, o JAVA_HOME e o do PATH, nessa ordem. */
export function javaCandidates(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string[] {
  const exe = platform === 'win32' ? 'java.exe' : 'java'
  const join = platform === 'win32' ? win32.join : posix.join
  const list: string[] = []
  if (env['VVPOST_JAVA']) list.push(env['VVPOST_JAVA'])
  if (platform === 'win32') {
    const local = env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
    list.push(join(local, 'DBeaver', 'jre', 'bin', exe))
    for (const pf of [env['ProgramFiles'], env['ProgramW6432'], 'C:\\Program Files']) if (pf) list.push(join(pf, 'DBeaver', 'jre', 'bin', exe))
  } else if (platform === 'darwin') {
    for (const app of ['/Applications/DBeaver.app', join(home, 'Applications', 'DBeaver.app')]) list.push(join(app, 'Contents', 'Eclipse', 'jre', 'Contents', 'Home', 'bin', exe))
  } else {
    list.push('/usr/share/dbeaver-ce/jre/bin/java', '/opt/dbeaver/jre/bin/java', '/opt/dbeaver-ce/jre/bin/java', '/snap/dbeaver-ce/current/usr/share/dbeaver-ce/jre/bin/java')
  }
  if (env['JAVA_HOME']) list.push(join(env['JAVA_HOME'], 'bin', exe))
  for (const dir of (env['PATH'] ?? env['Path'] ?? '').split(platform === 'win32' ? ';' : platform === process.platform ? delimiter : ':')) if (dir) list.push(join(dir, exe))
  return [...new Set(list)]
}

export function findJava(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  return javaCandidates(env, platform).find((p) => existsSync(p))
}

const versionOf = (v: string): number[] => v.split('.').map((n) => Number(n) || 0)
const newer = (a: string, b: string): boolean => {
  const x = versionOf(a)
  const y = versionOf(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** O .jar mais novo do driver JDBC do banco nas pastas (até 6 níveis, até 4000 entradas). */
export async function findJdbcJar(engine: JdbcEngine, dirs: readonly string[]): Promise<{ jar: string; version: string } | undefined> {
  let best: { jar: string; version: string } | undefined
  let budget = 4000
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 6 || budget <= 0) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (--budget <= 0) return
      const full = join(dir, e.name)
      if (e.isDirectory()) await walk(full, depth + 1)
      else if (e.isFile()) {
        const m = engine.jar.exec(e.name)
        if (m && (!best || newer(m[1]!, best.version))) best = { jar: full, version: m[1]! }
      }
    }
  }
  for (const dir of dirs) {
    // No DBeaver, o grupo do Maven: olha lá primeiro, sem varrer as outras pastas.
    const grouped = join(dir, 'maven', 'maven-central', engine.group)
    await walk(existsSync(grouped) ? grouped : dir, 0)
  }
  return best
}

export interface JdbcSetup {
  java: string
  jar: string
  version: string
}

/** O Java e o .jar para o banco, ou o motivo de faltar (para a mensagem). */
export async function findJdbc(engineName: string, dirs: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<JdbcSetup | string> {
  const engine = jdbcEngine(engineName)
  if (!engine) return t('não há ponte JDBC para {engine}', { engine: engineName })
  const found = await findJdbcJar(engine, dirs)
  if (!found) return t('nenhum driver JDBC de {engine} no DBeaver nem nas pastas escolhidas', { engine: engineName })
  const java = findJava(env)
  if (!java) return t('achei {jar}, mas não o Java para rodá-lo (instale o DBeaver ou um Java 11+, ou defina VVPOST_JAVA)', { jar: found.jar })
  return { java, ...found }
}

/** A URL JDBC a partir da baseUrl do conector (postgres://, mysql://, mariadb://, sqlserver://, oracle://). */
export function jdbcUrl(engine: string, url: string): string {
  if (/^jdbc:/i.test(url)) return url
  const u = new URL(url)
  const host = u.hostname.includes(':') && !u.hostname.startsWith('[') ? `[${u.hostname}]` : u.hostname
  const port = u.port ? `:${u.port}` : ''
  const db = decodeURIComponent(u.pathname.replace(/^\/+/, '').split('/')[0] ?? '')
  const query = [...u.searchParams.entries()]
  switch (engine) {
    case 'postgres': {
      const q = query.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')
      return `jdbc:postgresql://${host}${port}/${encodeURIComponent(db)}${q ? `?${q}` : ''}` // i18n-ignore
    }
    case 'mysql': {
      const q = query.map(([k, v]) => (k === 'ssl-mode' ? ['sslMode', v.toUpperCase()] : [k, v])).map(([k, v]) => `${encodeURIComponent(k!)}=${encodeURIComponent(v!)}`).join('&')
      return `jdbc:${u.protocol === 'mariadb:' ? 'mariadb' : 'mysql'}://${host}${port}/${encodeURIComponent(db)}${q ? `?${q}` : ''}` // i18n-ignore
    }
    case 'sqlserver': {
      const props = [db && `databaseName=${db}`, ...query.map(([k, v]) => `${k}=${v}`)].filter(Boolean)
      return `jdbc:sqlserver://${host}${port}${props.length ? `;${props.join(';')}` : ''}` // i18n-ignore
    }
    case 'oracle':
      return `jdbc:oracle:thin:@//${host}${port}/${db}` // i18n-ignore
    default:
      throw new Error(t('não há ponte JDBC para {engine}', { engine }))
  }
}

/** A pasta com as classes da ponte, gravada uma vez por versão. */
async function bridgeDir(cacheDir: string): Promise<string> {
  const dir = join(cacheDir, `ponte-jdbc-${JDBC_BRIDGE_SOURCE_SHA256.slice(0, 12)}`)
  const marker = join(dir, '.pronta')
  if (existsSync(marker)) return dir
  await mkdir(dir, { recursive: true })
  for (const [name, b64] of Object.entries(JDBC_BRIDGE_CLASSES)) await writeFile(join(dir, name), Buffer.from(b64, 'base64'))
  await writeFile(marker, '')
  return dir
}

export interface JdbcRequest {
  url: string
  user?: string
  password?: string
  sql: string
  values: unknown[]
  readOnly: boolean
  rowLimit: number
  timeoutMs: number
  batchRows?: number
  session?: string
  end?: boolean
}

export interface JdbcResult {
  rows: Record<string, unknown>[]
  fields: { name: string; type?: string }[]
  rowCount: number
  truncated: boolean
  command?: string
}

export class JdbcError extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message)
  }
}

interface Pending {
  resolve(value: JdbcResult): void
  reject(err: Error): void
  onChunk?: (data: { fields?: unknown; rows?: unknown }) => Promise<void>
}

/**
 * Um processo Java por driver (.jar), vivo enquanto houver uso: os pedidos vão em fila, um de cada
 * vez, e a transação de teste fica na mesma conexão. Cancelar ou estourar o tempo encerra o processo.
 */
export class JdbcBridge {
  private child: ChildProcess | null = null
  private ready: Promise<void> | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private seq = 0
  private pending = new Map<number, Pending>()
  private idle: NodeJS.Timeout | null = null
  private stderr = ''

  constructor(
    readonly setup: JdbcSetup,
    private readonly cacheDir: string,
    private readonly idleMs = 60_000
  ) {}

  run(req: JdbcRequest, options: { signal?: AbortSignal; onChunk?: Pending['onChunk'] } = {}): Promise<JdbcResult> {
    const work = this.queue.then(() => this.send(req, options))
    this.queue = work.catch(() => undefined)
    return work
  }

  private async start(): Promise<void> {
    const dir = await bridgeDir(this.cacheDir)
    // Nada do ambiente do app (tokens, NODE_OPTIONS, JAVA_TOOL_OPTIONS) chega ao Java.
    const env: NodeJS.ProcessEnv = {}
    for (const name of ['SYSTEMROOT', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR']) if (process.env[name]) env[name] = process.env[name]
    const child = spawn(this.setup.java, ['-Xmx256m', '-Dfile.encoding=UTF-8', '-cp', [dir, this.setup.jar].join(delimiter), 'VVPostJdbc'], { stdio: ['pipe', 'pipe', 'pipe'], env, windowsHide: true })
    this.child = child
    this.stderr = ''
    child.stderr!.on('data', (c: Buffer) => {
      this.stderr = (this.stderr + c.toString('utf8')).slice(-2000)
    })
    const lines = createInterface({ input: child.stdout! })
    await new Promise<void>((resolve, reject) => {
      const fail = (err: Error) => reject(new JdbcError(t('a ponte JDBC não subiu ({java}): {message}', { java: this.setup.java, message: err.message })))
      child.once('error', fail)
      child.once('exit', (code) => {
        if (this.child === child) this.down(new JdbcError(t('a ponte JDBC saiu (código {code}): {stderr}', { code: code ?? '?', stderr: this.stderr.trim().split('\n').slice(-3).join(' ') })))
        fail(new Error(this.stderr.trim() || `exit ${code}`)) // i18n-ignore
      })
      lines.on('line', (line) => {
        let msg: { ready?: boolean; id?: number; result?: JdbcResult; error?: { message: string; code?: string }; fields?: unknown; rows?: unknown }
        try {
          msg = JSON.parse(line)
        } catch {
          return
        }
        if (msg.ready) return resolve()
        const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined
        if (!p) return
        if (msg.result) {
          this.pending.delete(msg.id!)
          p.resolve(msg.result)
        } else if (msg.error) {
          this.pending.delete(msg.id!)
          p.reject(new JdbcError(msg.error.message, msg.error.code))
        } else if (msg.fields !== undefined || msg.rows !== undefined) {
          const ack = (error?: string) => child.stdin!.write(`${JSON.stringify({ ack: msg.id, ...(error && { error }) })}\n`)
          const chunk = msg.fields !== undefined ? { fields: msg.fields } : { rows: msg.rows }
          ;(p.onChunk ? p.onChunk(chunk) : Promise.resolve()).then(
            () => ack(),
            (err: Error) => ack(err.message)
          )
        }
      })
    })
  }

  private down(err: Error): void {
    this.child = null
    this.ready = null
    for (const p of this.pending.values()) p.reject(err)
    this.pending.clear()
  }

  private async send(req: JdbcRequest, options: { signal?: AbortSignal; onChunk?: Pending['onChunk'] }): Promise<JdbcResult> {
    if (this.idle) clearTimeout(this.idle)
    if (options.signal?.aborted) throw new JdbcError(t('chamada cancelada'))
    this.ready ??= this.start()
    await this.ready
    const child = this.child!
    const id = ++this.seq
    const timeoutMs = req.timeoutMs + 5_000
    try {
      return await new Promise<JdbcResult>((resolve, reject) => {
        const stop = (message: string) => {
          if (!this.pending.has(id)) return
          this.pending.delete(id)
          reject(new JdbcError(message))
          // O driver JDBC não para no meio sem o processo: encerra (a próxima chamada sobe outro).
          void this.close()
        }
        let timer = setTimeout(() => stop(t('a ponte JDBC não respondeu em {timeoutMs} ms', { timeoutMs })), timeoutMs)
        const onAbort = () => stop(t('chamada cancelada'))
        options.signal?.addEventListener('abort', onAbort, { once: true })
        const done = () => {
          clearTimeout(timer)
          options.signal?.removeEventListener('abort', onAbort)
        }
        this.pending.set(id, {
          resolve: (v) => (done(), resolve(v)),
          reject: (e) => (done(), reject(e)),
          ...(options.onChunk && {
            onChunk: async (data) => {
              clearTimeout(timer)
              await options.onChunk!(data)
              timer = setTimeout(() => stop(t('a ponte JDBC não respondeu em {timeoutMs} ms', { timeoutMs })), timeoutMs)
            }
          })
        })
        child.stdin!.write(`${JSON.stringify({ id, ...req })}\n`)
      })
    } finally {
      this.idle = setTimeout(() => void this.close(), this.idleMs)
      this.idle.unref()
    }
  }

  /** Encerra o processo (as transações de teste abertas são desfeitas pelo banco ao cair a conexão). */
  async close(): Promise<void> {
    const child = this.child
    if (!child) return
    this.down(new JdbcError(t('a ponte JDBC foi encerrada')))
    child.stdin?.end()
    if (child.exitCode === null && child.signalCode === null) {
      await new Promise<void>((resolve) => {
        const kill = setTimeout(() => child.kill('SIGKILL'), 2_000)
        child.once('exit', () => (clearTimeout(kill), resolve()))
      })
    }
  }
}

/** Uma ponte por .jar, reaproveitada entre as consultas. */
const bridges = new Map<string, JdbcBridge>()

export function jdbcBridge(setup: JdbcSetup, cacheDir: string): JdbcBridge {
  const key = createHash('sha256').update(`${setup.java}\0${setup.jar}`).digest('hex')
  let bridge = bridges.get(key)
  if (!bridge) {
    bridge = new JdbcBridge(setup, cacheDir)
    bridges.set(key, bridge)
  }
  return bridge
}

export async function closeJdbcBridges(): Promise<void> {
  const all = [...bridges.values()]
  bridges.clear()
  await Promise.all(all.map((b) => b.close()))
}


/** O id da ponte no lugar do plugin: aparece no log e no histórico como o driver que atendeu. */
export const JDBC_BRIDGE_ID = 'vvpost-ponte-jdbc'

/** Os campos da consulta, iguais aos dos drivers oficiais (sql, params, rowLimit). */
const QUERY_FIELDS: PluginContribution['fields'] = [
  { key: 'sql', label: 'SQL', type: 'code', required: true, templates: false, description: t('Um comando. Valores entram por parâmetro (:nome), nunca no texto do SQL.') },
  { key: 'params', label: t('Parâmetros'), type: 'json' },
  { key: 'rowLimit', label: t('Linhas no máximo'), type: 'number' }
]

/**
 * O runner com a ponte JDBC atendendo o adapter do banco (o que não tem driver oficial instalado).
 * O resto (outros adapters, nós) segue no runner de plugins.
 */
export function withJdbcBridge(inner: FlowPluginRunner, adapter: string, engine: string, setup: JdbcSetup, cacheDir: string): FlowPluginRunner {
  const contribution: PluginContribution = {
    kind: 'adapter',
    name: adapter,
    title: t('{engine} pela ponte JDBC', { engine }),
    description: t('{jar} com o Java de {java}', { jar: setup.jar, java: setup.java }),
    fields: QUERY_FIELDS,
    database: { engine, placeholder: 'question', stream: true, sessions: true }
  }
  return {
    find(kind, name) {
      if (kind === 'adapter' && name === adapter) {
        return { pluginId: JDBC_BRIDGE_ID, pluginName: t('Ponte JDBC ({file})', { file: basename(setup.jar) }), contribution, network: ['connector'], connectorCredentials: true }
      }
      return inner.find(kind, name)
    },
    async invoke(pluginId, invocation) {
      if (pluginId !== JDBC_BRIDGE_ID) return inner.invoke(pluginId, invocation)
      const started = Date.now()
      const db = invocation.context.database
      const fail = (message: string, code?: string) =>
        ({ ok: false, code: 'PLUGIN_ERROR', message: code ? `[${code}] ${message}` : message, logs: '', durationMs: Date.now() - started }) as const
      if (!db) return fail(t('a ponte JDBC só roda pelo VVPost (falta ctx.database)'))
      const conn = invocation.context.connection
      const bridge = jdbcBridge(setup, cacheDir)
      try {
        let url = ''
        if (!db.session?.end) {
          if (!conn) return fail(t('escolha um conector com a baseUrl do banco'))
          url = jdbcUrl(engine, conn.url)
        }
        const data = await bridge.run(
          {
            url,
            ...(conn?.auth?.username !== undefined && { user: conn.auth.username }),
            ...(conn?.auth?.password !== undefined && { password: conn.auth.password }),
            sql: db.sql,
            values: db.values,
            readOnly: db.readOnly,
            rowLimit: db.rowLimit,
            timeoutMs: db.timeoutMs || invocation.context.timeoutMs,
            ...(db.stream && { batchRows: db.stream.batchRows }),
            ...(db.session && { session: db.session.id }),
            ...(db.session?.end && { end: true })
          },
          {
            ...(invocation.signal && { signal: invocation.signal }),
            ...(invocation.onChunk && { onChunk: (chunk) => invocation.onChunk!(chunk) })
          }
        )
        const logs = t('{command}: {n} linha(s) pela ponte JDBC ({file})', { command: data.command || 'OK', n: data.rowCount, file: basename(setup.jar) })
        return { ok: true, value: { data, status: 200, headers: {} }, logs, durationMs: Date.now() - started }
      } catch (err) {
        return fail((err as Error).message, err instanceof JdbcError ? err.code : undefined)
      }
    }
  }
}
