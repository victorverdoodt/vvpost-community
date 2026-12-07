import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, win32 } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Flow, FlowNode } from '@vvpost/schemas'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { exportQuery } from '@vvpost/core/database/export-query'
import {
  closeJdbcBridges,
  dbeaverDriverDirs,
  findJava,
  findJdbc,
  findJdbcJar,
  javaCandidates,
  JDBC_BRIDGE_ID,
  jdbcEngine,
  jdbcUrl,
  withJdbcBridge,
  type JdbcSetup
} from '@vvpost/core/database/jdbc'
import { JDBC_BRIDGE_SOURCE_SHA256 } from '@vvpost/core/database/jdbc-bridge.gen'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { runFlow } from '@vvpost/core/flows/run'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { driverRunner } from '../src/main/database-call'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('ponte JDBC: onde achar o driver e o Java', () => {
  it('as classes geradas são as da fonte (rode node scripts/build-jdbc-bridge.mjs)', () => {
    const sha = createHash('sha256').update(readFileSync(join(ROOT, 'drivers', 'ponte-jdbc', 'VVPostJdbc.java'))).digest('hex')
    expect(JDBC_BRIDGE_SOURCE_SHA256).toBe(sha)
  })

  it('pastas de drivers do DBeaver em cada sistema', () => {
    expect(dbeaverDriverDirs({ APPDATA: 'C:\\Users\\v\\AppData\\Roaming' }, 'win32', 'C:\\Users\\v')).toEqual([win32.join('C:\\Users\\v\\AppData\\Roaming', 'DBeaverData', 'drivers')])
    expect(dbeaverDriverDirs({}, 'darwin', '/Users/v')).toEqual([posix.join('/Users/v', 'Library', 'DBeaverData', 'drivers')])
    expect(dbeaverDriverDirs({}, 'linux', '/home/v')[0]).toBe(posix.join('/home/v', '.local', 'share', 'DBeaverData', 'drivers'))
  })

  it('o Java: VVPOST_JAVA, o JRE do DBeaver, o JAVA_HOME e o PATH, nessa ordem', () => {
    const win = javaCandidates({ VVPOST_JAVA: 'X:\\java.exe', LOCALAPPDATA: 'C:\\L', JAVA_HOME: 'C:\\jdk', PATH: '' }, 'win32', 'C:\\Users\\v')
    expect(win[0]).toBe('X:\\java.exe')
    expect(win[1]).toBe(win32.join('C:\\L', 'DBeaver', 'jre', 'bin', 'java.exe'))
    expect(win.indexOf(win32.join('C:\\jdk', 'bin', 'java.exe'))).toBeGreaterThan(1)
    expect(javaCandidates({}, 'darwin', '/Users/v')).toContain('/Applications/DBeaver.app/Contents/Eclipse/jre/Contents/Home/bin/java')
    expect(javaCandidates({}, 'linux', '/home/v')).toContain('/usr/share/dbeaver-ce/jre/bin/java')
  })

  it('acha o .jar mais novo no layout do DBeaver (drivers/maven/maven-central/<grupo>)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-dbeaver-'))
    try {
      const group = join(dir, 'maven', 'maven-central', 'org.postgresql')
      mkdirSync(group, { recursive: true })
      for (const f of ['postgresql-42.6.0.jar', 'postgresql-42.7.2.jar', 'postgresql-42.7.2.pom', 'postgresql-42.10.1.jar']) writeFileSync(join(group, f), 'x')
      const mysql = join(dir, 'maven', 'maven-central', 'com.mysql')
      mkdirSync(mysql, { recursive: true })
      writeFileSync(join(mysql, 'mysql-connector-j-8.2.0.jar'), 'x')
      expect(await findJdbcJar(jdbcEngine('postgres')!, [dir])).toEqual({ jar: join(group, 'postgresql-42.10.1.jar'), version: '42.10.1' })
      expect((await findJdbcJar(jdbcEngine('mysql')!, [dir]))?.version).toBe('8.2.0')
      expect(await findJdbcJar(jdbcEngine('oracle')!, [dir])).toBeUndefined()
      // Uma pasta qualquer escolhida pela pessoa, sem o layout do Maven.
      const solta = join(dir, 'solta')
      mkdirSync(solta)
      writeFileSync(join(solta, 'mssql-jdbc-12.4.2.jre11.jar'), 'x')
      expect((await findJdbcJar(jdbcEngine('sqlserver')!, [solta]))?.version).toBe('12.4.2')
      expect(await findJdbc('oracle', [dir], { PATH: '' })).toMatch(/nenhum driver JDBC de oracle/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('a URL JDBC sai da baseUrl do conector', () => {
    expect(jdbcUrl('postgres', 'postgres://db.local:5433/app?sslmode=require')).toBe('jdbc:postgresql://db.local:5433/app?sslmode=require')
    expect(jdbcUrl('mysql', 'mariadb://h:3306/loja?ssl-mode=required')).toBe('jdbc:mariadb://h:3306/loja?sslMode=REQUIRED')
    expect(jdbcUrl('mysql', 'mysql://h/loja')).toBe('jdbc:mysql://h/loja')
    expect(jdbcUrl('sqlserver', 'sqlserver://h:1433/vendas?encrypt=true')).toBe('jdbc:sqlserver://h:1433;databaseName=vendas;encrypt=true')
    expect(jdbcUrl('oracle', 'oracle://h:1521/FREEPDB1')).toBe('jdbc:oracle:thin:@//h:1521/FREEPDB1')
    expect(jdbcUrl('postgres', 'jdbc:postgresql://x/y')).toBe('jdbc:postgresql://x/y')
  })
})

/**
 * A ponte contra um Postgres de verdade, com o .jar do driver JDBC. VVPOST_TEST_PG é o banco (como no
 * teste do driver Postgres) e VVPOST_TEST_JDBC_DIR a pasta com o postgresql-*.jar (o CI baixa do Maven
 * Central e confere o hash). Sem os dois, ou sem Java, o teste fica de fora.
 */
const PG = process.env['VVPOST_TEST_PG']
const JDBC_DIR = process.env['VVPOST_TEST_JDBC_DIR']
const java = findJava()

describe.skipIf(!PG || !JDBC_DIR || !java)('ponte JDBC contra o Postgres', () => {
  const http = createHttpDispatcher()
  let ws: string
  let userData: string
  let manager: PluginManager
  let setup: JdbcSetup
  const table = `vv_jdbc_${process.pid}`

  const write = (path: string, data: unknown) => {
    mkdirSync(dirname(join(ws, path)), { recursive: true })
    writeFileSync(join(ws, path), JSON.stringify(data, null, 2))
  }
  // Sem o driver oficial: o runner de plugins vazio, com a ponte no lugar do adapter postgres.
  const plugins = async () => withJdbcBridge(await manager.runner(), 'postgres', 'postgres', setup, join(userData, 'jdbc'))
  const query = async (sql: string, params?: unknown, extra: Record<string, unknown> = {}) => {
    const r = await runAdapterRequest(
      { id: 'q', adapter: 'postgres', connectorId: 'db.app', environmentId: 'env.dev', config: { sql, ...(params !== undefined && { params }), ...extra } },
      { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await plugins() }
    )
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
    return JSON.parse(r.response.body) as { rows: Record<string, unknown>[]; fields: { name: string; type?: string }[]; rowCount: number; truncated: boolean; command: string; masked?: string[] }
  }

  beforeAll(async () => {
    const found = await findJdbc('postgres', [JDBC_DIR!])
    if (typeof found === 'string') throw new Error(found)
    setup = found
    const url = new URL(PG!)
    ws = mkdtempSync(join(tmpdir(), 'vvpost-jdbc-ws-'))
    userData = mkdtempSync(join(tmpdir(), 'vvpost-jdbc-ud-'))
    manager = new PluginManager({ officialDir: join(userData, 'nenhum'), userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    write('connectors/db.connector.vvpost.json', {
      id: 'db.app',
      name: 'Banco',
      version: '1.0.0',
      config: {
        baseUrl: `postgres://{{DB_HOST}}:${url.port || 5432}${url.pathname}`,
        auth: { type: 'basic', username: decodeURIComponent(url.username), password: '{{DB_PASSWORD}}' }
      }
    })
    write('environments/dev.env.json', {
      id: 'env.dev',
      name: 'Dev',
      variables: { DB_HOST: { type: 'string', value: url.hostname }, DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } },
      database: { allowWrite: true, rowLimit: 50 }
    })
    write('environments/hml.env.json', {
      id: 'env.hml',
      name: 'Homologação',
      variables: { DB_HOST: { type: 'string', value: url.hostname }, DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } }
    })
    const secret = decodeURIComponent(url.password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret } })
    expect((await query(`create table ${table} (id serial primary key, nome text, cpf text, total numeric(10,2), criado date default current_date)`)).command).toBe('CREATE')
    expect(await query(`insert into ${table} (nome, cpf, total) select 'P' || g, '000.000.000-0' || (g % 10), g * 1.5 from generate_series(1, :n::int) g`, { n: 120 })).toMatchObject({
      command: 'INSERT',
      rowCount: 120
    })
  }, 60_000)

  afterAll(async () => {
    if (!manager) return
    await query(`drop table if exists ${table}`).catch(() => undefined)
    await closeJdbcBridges()
    await manager.shutdown()
    rmSync(ws, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  })

  it('lê com parâmetros, limite do ambiente e cpf mascarado, como o driver oficial', async () => {
    const r = await query(`select id, nome, cpf, total from ${table} where total > :min order by id`, { min: 0 })
    expect(r.rows).toHaveLength(50)
    expect(r).toMatchObject({ truncated: true, command: 'SELECT', masked: ['cpf'] })
    expect(r.rows[0]).toEqual({ id: 1, nome: 'P1', cpf: '[REDACTED_PII:cpf]', total: 1.5 })
    expect(r.fields.map((f) => f.type)).toEqual(['serial', 'text', 'text', 'numeric'])
  })

  it('a leitura roda em transação só leitura: escrever dentro de um select falha', async () => {
    await query(`create or replace function ${table}_grava() returns int language sql as 'update ${table} set nome = nome where id < 0 returning 1'`)
    try {
      await expect(query(`select ${table}_grava()`)).rejects.toThrow(/read-only|somente leitura|25006/)
    } finally {
      await query(`drop function if exists ${table}_grava()`)
    }
  })

  it('erro do banco volta com o SQLSTATE', async () => {
    await expect(query('select 1 / 0')).rejects.toThrow(/22012/)
  })

  it('exporta o resultado inteiro em lotes, sem o limite de linhas', async () => {
    const file = join(userData, 'r.csv')
    const out = createWriteStream(file)
    const r = await exportQuery(
      { id: 'exp', adapter: 'postgres', connectorId: 'db.app', environmentId: 'env.dev', config: { sql: 'select g as id, :p as p from generate_series(1, 5000) g', params: { p: 'x' } } },
      { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await plugins() },
      { format: 'csv', out }
    )
    await new Promise<void>((ok) => out.end(ok))
    expect(r).toMatchObject({ ok: true, rows: 5000 })
    const lines = readFileSync(file, 'utf8').trim().split(/\r?\n/)
    expect(lines).toHaveLength(5001)
    expect(lines[1]).toBe('1,x')
  })

  it('transação de teste do fluxo: grava, confere dentro dela e desfaz no fim', async () => {
    const node = (id: string, name: string, sql: string): FlowNode => ({ id, name, type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', config: { sql } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.jdbc.rollback',
      name: 'Massa',
      database: { rollback: true },
      nodes: [node('a', 'Cria', `insert into ${table} (nome) values ('massa-jdbc') returning id`), node('b', 'Confere', `select nome from ${table} where id = {{ $nodes.Cria.data.rows[0].id }}`)],
      edges: [{ from: 'a', to: 'b' }]
    }
    const report = await runFlow({ runId: 'jdbc-rb', flow, environmentId: 'env.dev' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await plugins() })
    const by = (name: string) => report.results.find((r) => r.name === name)
    expect(by('Cria')?.status, JSON.stringify(by('Cria')?.error)).toBe('success')
    expect(by('Confere')?.output).toMatchObject({ data: { rows: [{ nome: 'massa-jdbc' }] } })
    expect(report.database).toEqual({ rolledBack: ['db.app'] })
    expect((await query(`select count(*)::int as n from ${table} where nome = 'massa-jdbc'`)).rows).toEqual([{ n: 0 }])
  })

  it('sem rede para o driver oficial, o driverRunner cai na ponte com o .jar da pasta escolhida', async () => {
    const runner = await driverRunner(manager, 'postgres', {
      stagingDir: join(userData, 'staging'),
      baseUrl: 'http://127.0.0.1:9/',
      jdbc: { cacheDir: join(userData, 'jdbc'), dirs: [JDBC_DIR!], env: { ...process.env, APPDATA: join(userData, 'nada'), HOME: join(userData, 'nada') } },
      officialOnly: true
    })
    const found = runner.find('adapter', 'postgres')
    expect(typeof found !== 'string' && !('denied' in found) && found.pluginId).toBe(JDBC_BRIDGE_ID)
    await expect(
      driverRunner(manager, 'postgres', { stagingDir: join(userData, 'staging'), baseUrl: 'http://127.0.0.1:9/', jdbc: { cacheDir: join(userData, 'jdbc'), dirs: [], env: { VVPOST_JDBC: 'off' } } })
    ).rejects.toThrow(/Ponte JDBC: a ponte JDBC está desligada/)
  })
})

// O javac da máquina compila a fonte sem erro (o CI tem JDK; o gerado é o que vai no app).
describe.skipIf(!existsSync('/usr/bin/javac') || process.platform === 'win32')('ponte JDBC: a fonte compila', () => {
  it('javac --release 11', () => {
    const out = mkdtempSync(join(tmpdir(), 'vvpost-javac-'))
    try {
      execFileSync('javac', ['--release', '11', '-encoding', 'UTF-8', '-d', out, join(ROOT, 'drivers', 'ponte-jdbc', 'VVPostJdbc.java')], { stdio: 'pipe' })
      expect(existsSync(join(out, 'VVPostJdbc.class'))).toBe(true)
    } finally {
      rmSync(out, { recursive: true, force: true })
    }
  })
})
