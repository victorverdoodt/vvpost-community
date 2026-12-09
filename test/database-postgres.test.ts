import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Flow, FlowNode } from '@vvpost/schemas'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { runFlow } from '@vvpost/core/flows/run'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { setDatabaseCredentials, setDatabaseObserver, setDatabasePolicy, type DatabaseCredentialRequest, type DatabaseQueryEvent } from '@vvpost/core/database/governance'
import { main, type Io } from '../src/main/cli/index'

/**
 * O driver Postgres contra um Postgres de verdade. VVPOST_TEST_PG é a URL de um banco descartável
 * (postgres://usuario:senha@127.0.0.1:5432/banco); sem ela, o teste fica de fora. O CI sobe um.
 */
const PG = process.env['VVPOST_TEST_PG']
const DRIVERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'drivers')
const http = createHttpDispatcher()

let ws: string
let userData: string
let manager: PluginManager
const table = `vv_teste_${process.pid}`

function write(path: string, data: unknown): void {
  mkdirSync(dirname(join(ws, path)), { recursive: true })
  writeFileSync(join(ws, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

async function query(sql: string, params?: unknown, environmentId = 'env.dev', extra: Record<string, unknown> = {}) {
  return runAdapterRequest(
    { id: 'q', adapter: 'postgres', connectorId: 'db.app', environmentId, config: { sql, ...(params !== undefined && { params }), ...extra } },
    { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() }
  )
}
const data = (r: Awaited<ReturnType<typeof query>>) => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
  return JSON.parse(r.response.body) as { rows: Record<string, unknown>[]; fields: { name: string; type: string }[]; rowCount: number; truncated: boolean; command: string; masked: string[] }
}

describe.skipIf(!PG)('driver Postgres', () => {
  beforeAll(async () => {
    const url = new URL(PG!)
    ws = mkdtempSync(join(tmpdir(), 'vvpost-pg-ws-'))
    userData = mkdtempSync(join(tmpdir(), 'vvpost-pg-ud-'))
    manager = new PluginManager({ officialDir: DRIVERS, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    write('connectors/db.connector.vvpost.json', {
      id: 'db.app',
      name: 'Banco',
      version: '1.0.0',
      config: {
        baseUrl: `postgres://{{DB_HOST}}:${url.port || 5432}${url.pathname}${url.search}`,
        auth: { type: 'basic', username: decodeURIComponent(url.username), password: '{{DB_PASSWORD}}' }
      }
    })
    const variables = {
      DB_HOST: { type: 'string', value: url.hostname },
      DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
    }
    write('environments/dev.env.json', { id: 'env.dev', name: 'Dev', variables, database: { allowWrite: true, rowLimit: 100 } })
    write('environments/hml.env.json', { id: 'env.hml', name: 'Homologação', variables })
    write('environments/prod.env.json', { id: 'env.prod', name: 'Produção', variables, database: { allowWrite: true } })
    const secret = decodeURIComponent(url.password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret }, 'env.prod': { DB_PASSWORD: secret } })
    expect(data(await query(`create table ${table} (id serial primary key, nome text, cpf text, status text, criado date default current_date, dados jsonb, total numeric(10,2), ativo bool)`)).command).toBe('CREATE')
    const seeded = data(
      await query(
        `insert into ${table} (nome, cpf, status, dados, total, ativo) select 'P' || g, '000.000.000-0' || (g % 10), case when g % 2 = 0 then 'pago' else 'aberto' end, jsonb_build_object('n', g), g * 1.5, g % 3 = 0 from generate_series(1, :n) g`,
        { n: 250 }
      )
    )
    expect(seeded).toMatchObject({ command: 'INSERT', rowCount: 250 })
  })

  afterAll(async () => {
    if (!manager) return
    await query(`drop table if exists ${table}`)
    await manager.shutdown()
    rmSync(ws, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  })

  it('lê com parâmetros, tipos do Postgres, limite do ambiente e cpf mascarado', async () => {
    const r = data(await query(`select id, nome, cpf, status, dados, total, ativo from ${table} where status = :status order by id`, { status: 'pago' }))
    expect(r.rows).toHaveLength(100)
    expect(r).toMatchObject({ truncated: true, command: 'SELECT', masked: ['cpf'] })
    expect(r.rows[0]).toEqual({ id: 2, nome: 'P2', cpf: '[REDACTED_PII:cpf]', status: 'pago', dados: { n: 2 }, total: '3.00', ativo: false })
    expect(r.fields.map((f) => f.type)).toEqual(['int4', 'text', 'text', 'text', 'jsonb', 'numeric', 'bool'])

    const few = data(await query(`select count(*)::int as total from ${table} where ativo = :ativo`, { ativo: true }, 'env.hml', { rowLimit: 5 }))
    expect(few).toMatchObject({ rows: [{ total: 83 }], truncated: false, rowCount: 1 })
  })

  it('Enterprise: credencial dinâmica do ambiente, política central e trilha sem valores', async () => {
    const url = new URL(PG!)
    // env.dyn: a senha do conector não vale; o usuário vem da credencial dinâmica (database.credentials).
    write('environments/dyn.env.json', {
      id: 'env.dyn',
      name: 'Dinâmico',
      variables: { DB_HOST: { type: 'string', value: url.hostname }, DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } },
      database: { credentials: { 'db.app': 'vault:database/creds/leitura' } }
    })
    const secret = decodeURIComponent(url.password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.dyn': { DB_PASSWORD: randomUUID() } })
    const events: DatabaseQueryEvent[] = []
    const asked: DatabaseCredentialRequest[] = []
    setDatabaseObserver((e) => void events.push(e))
    try {
      const missing = await query(`select 1 as n`, undefined, 'env.dyn')
      expect(!missing.ok && missing.error).toMatchObject({ code: 'AUTH_FAILED', message: expect.stringMatching(/módulo VVPost Enterprise/) })

      setDatabaseCredentials(async (r) => {
        asked.push(r)
        return { username: decodeURIComponent(url.username), password: secret, expiresAt: new Date(Date.now() + 3_600_000).toISOString() }
      })
      expect(data(await query(`select count(*)::int as n from ${table} where nome = 'P7' and id > 0`, undefined, 'env.dyn')).rows).toEqual([{ n: 1 }])
      expect(data(await query(`select nome from ${table} where id = :id`, { id: 3 }, 'env.dyn')).rows).toEqual([{ nome: 'P3' }])
      expect(asked).toEqual([{ connectorId: 'db.app', environmentId: 'env.dyn', engine: 'postgres', ref: 'vault:database/creds/leitura' }])

      setDatabasePolicy(() => ({ allowWrite: false, maxRows: 3, source: 'política da organização (cp.test/org)' }))
      expect(data(await query(`select id from ${table} order by id`))).toMatchObject({ rows: [{ id: 1 }, { id: 2 }, { id: 3 }], truncated: true })
      const denied = await query(`update ${table} set status = 'x' where id = 1`)
      expect(!denied.ok && denied.error).toMatchObject({ code: 'POLICY_DENIED', message: expect.stringMatching(/não deixa escrever em banco/) })
    } finally {
      rmSync(join(ws, 'environments/dyn.env.json'))
      write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret }, 'env.prod': { DB_PASSWORD: secret } })
      setDatabasePolicy(null)
      setDatabaseCredentials(null)
      setDatabaseObserver(null)
    }
    expect(events.map((e) => [e.environmentId, e.outcome, e.errorCode, e.access, e.rows, e.statement])).toEqual([
      ['env.dyn', 'error', 'AUTH_FAILED', 'read', null, 'select ? as n'],
      ['env.dyn', 'ok', null, 'read', 1, `select count(*)::int as n from ${table} where nome = ? and id > ?`],
      ['env.dyn', 'ok', null, 'read', 1, `select nome from ${table} where id = :id`],
      ['env.dev', 'ok', null, 'read', 3, `select id from ${table} order by id`],
      ['env.dev', 'denied', 'POLICY_DENIED', 'write', null, `update ${table} set status = ? where id = ?`]
    ])
    expect(events[3]).toMatchObject({ connectorId: 'db.app', engine: 'postgres', verb: 'select', truncated: true, export: false, testTransaction: false, savedQuery: null })
    expect(JSON.stringify(events)).not.toMatch(/P7|P3/)
  })

  it('escrita: recusada sem allowWrite e em produção, antes de chegar ao banco', async () => {
    const hml = await query(`delete from ${table}`, undefined, 'env.hml')
    expect(hml.ok).toBe(false)
    expect(!hml.ok && hml.error).toMatchObject({ code: 'POLICY_DENIED' })
    const prod = await query(`update ${table} set status = 'x'`, undefined, 'env.prod')
    expect(!prod.ok && prod.error.message).toMatch(/protegido/)
    expect(data(await query(`select count(*)::int as n from ${table} where status = 'x'`)).rows).toEqual([{ n: 0 }])
  })

  it('a transação só leitura do banco segura o que a classificação deixa passar (função que escreve)', async () => {
    await query(`create or replace function ${table}_limpa() returns int language sql as 'delete from ${table} where id < 0 returning 1'`)
    const r = await query(`select ${table}_limpa()`, undefined, 'env.hml')
    expect(!r.ok && r.error.message).toMatch(/read-only transaction|somente leitura|SQLSTATE 25006/)
    await query(`drop function ${table}_limpa()`)
  })

  it('erro do banco volta com a mensagem e o SQLSTATE; senha errada é AUTH_FAILED', async () => {
    const r = await query('select * from tabela_que_nao_existe')
    expect(!r.ok && r.error.message).toMatch(/tabela_que_nao_existe.*SQLSTATE 42P01/)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: `${decodeURIComponent(new URL(PG!).password)}-trocada` } })
    const wrong = await query('select 1')
    expect(!wrong.ok && wrong.error.message).toMatch(/AUTH_FAILED|password authentication failed|autenticação/)
    const url = new URL(PG!)
    const secret = decodeURIComponent(url.password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret }, 'env.prod': { DB_PASSWORD: secret } })
  })

  it('no fluxo: o resultado em $nodes alimenta o parâmetro do próximo nó', async () => {
    const node = (id: string, name: string, sql: string, params?: Record<string, unknown>): FlowNode =>
      ({ id, name, type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', config: { sql, ...(params && { params }) } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.db',
      name: 'Banco',
      nodes: [
        node('a', 'Maior', `select max(id) as id from ${table}`),
        node('b', 'Linha', `select nome from ${table} where id = :id`, { id: '{{ $nodes.Maior.data.rows[0].id }}' })
      ],
      edges: [{ from: 'a', to: 'b' }]
    }
    const report = await runFlow({ runId: 'r', flow, environmentId: 'env.hml' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
    const linha = report.results.find((r) => r.name === 'Linha')
    expect(linha?.status, JSON.stringify(linha?.error)).toBe('success')
    expect(linha?.output).toMatchObject({ data: { rows: [{ nome: 'P250' }] } })
  })

  it('{{ $nodes }} e {{VAR}} direto no SQL viram parâmetros compilados', async () => {
    const node = (id: string, name: string, sql: string): FlowNode => ({ id, name, type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', config: { sql } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.db2',
      name: 'Banco compilado',
      nodes: [
        node('a', 'Maior', `select max(id) as id from ${table}`),
        node('b', 'Linha', `select nome, {{DB_HOST}}::text as host from ${table} where id = {{ $nodes.Maior.data.rows[0].id }}`)
      ],
      edges: [{ from: 'a', to: 'b' }]
    }
    const report = await runFlow({ runId: 'r2', flow, environmentId: 'env.hml' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
    const linha = report.results.find((r) => r.name === 'Linha')
    expect(linha?.status, JSON.stringify(linha?.error)).toBe('success')
    expect(linha?.output).toMatchObject({ data: { rows: [{ nome: 'P250', host: new URL(PG!).hostname }] } })
  })

  it('transação de teste: o fluxo grava, confere dentro dela e desfaz tudo no fim, mesmo com nó que falha', async () => {
    const node = (id: string, name: string, sql: string, extra: Record<string, unknown> = {}): FlowNode =>
      ({ id, name, type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', config: { sql }, ...extra } }) as FlowNode
    write('connectors/db.connector.vvpost.json', {
      ...JSON.parse(readFileSync(join(ws, 'connectors/db.connector.vvpost.json'), 'utf8')),
      endpoints: [{ id: 'porNome', name: 'Por nome', method: 'GET', path: '/por-nome', plugin: { adapter: 'postgres', config: { sql: `select count(*)::int as n from ${table} where nome = :nome`, params: { nome: 'ninguém' } } } }]
    })
    const flow: Flow = {
      id: 'flow.db.rollback',
      name: 'Massa de teste',
      database: { rollback: true },
      nodes: [
        node('a', 'Cria', `insert into ${table} (nome, status) values ('massa-${process.pid}', 'teste') returning id`),
        // Sem aresta: roda junto com o primeiro, na mesma fila da transação.
        node('c', 'Falha', 'select 1 / 0'),
        node('b', 'Confere', `select nome from ${table} where id = {{ $nodes.Cria.data.rows[0].id }}`),
        { id: 'd', name: 'Conta', type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', query: 'porNome', config: { params: { nome: `massa-${process.pid}` } } } } as FlowNode,
        node('e', 'EscreveNaLeitura', `select ${table}_grava()`)
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'd' },
        { from: 'b', to: 'e' }
      ]
    }
    await query(`create or replace function ${table}_grava() returns int language sql as 'update ${table} set status = ''x'' where id < 0 returning 1'`)
    try {
      const report = await runFlow({ runId: 'rb', flow, environmentId: 'env.dev' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
      expect(report.error).toBeUndefined()
      const by = (name: string) => report.results.find((r) => r.name === name)
      expect(by('Cria')?.status, JSON.stringify(by('Cria')?.error)).toBe('success')
      expect(by('Confere')?.output).toMatchObject({ data: { rows: [{ nome: `massa-${process.pid}` }] } })
      expect(by('Falha')?.error?.message).toMatch(/division by zero|divisão por zero|22012/)
      // O erro de um nó não derruba a transação: a consulta salva ainda enxerga a linha criada.
      expect(by('Conta')?.output).toMatchObject({ data: { rows: [{ n: 1 }] } })
      // O que só lê roda em modo só leitura também dentro da transação.
      expect(by('EscreveNaLeitura')?.error?.message).toMatch(/read-only transaction|somente leitura|25006/)
      expect(report.database).toEqual({ rolledBack: ['db.app'] })
      // Fora do fluxo, nada ficou.
      expect(data(await query(`select count(*)::int as n from ${table} where nome = :nome`, { nome: `massa-${process.pid}` })).rows).toEqual([{ n: 0 }])
    } finally {
      await query(`drop function if exists ${table}_grava()`)
    }
  })

  it('transação de teste: escrever continua pedindo allowWrite, e o driver antigo é recusado', async () => {
    const flow: Flow = {
      id: 'flow.db.rollback2',
      name: 'Sem escrita',
      database: { rollback: true },
      nodes: [{ id: 'a', name: 'Apaga', type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', config: { sql: `delete from ${table}` } } } as FlowNode]
    }
    const report = await runFlow({ runId: 'rb2', flow, environmentId: 'env.hml' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
    expect(report.results[0]?.error?.code).toBe('POLICY_DENIED')
    expect(report.database).toEqual({ rolledBack: [] })
    const runner = await manager.runner()
    const old = {
      find: (kind: 'node' | 'adapter', name: string) => {
        const found = runner.find(kind, name)
        if (typeof found === 'string' || 'denied' in found) return found
        const { sessions: _, ...database } = found.contribution.database!
        return { ...found, contribution: { ...found.contribution, database } }
      },
      invoke: runner.invoke.bind(runner)
    }
    const read: Flow = { ...flow, nodes: [{ id: 'a', name: 'Le', type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', config: { sql: 'select 1' } } } as FlowNode] }
    const denied = await runFlow({ runId: 'rb3', flow: read, environmentId: 'env.hml' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: old })
    expect(denied.results[0]?.error).toMatchObject({ code: 'PLUGIN_UNAVAILABLE', message: expect.stringMatching(/transação de teste/) })
  })

  it('cenário de consulta: as asserções valem sobre as linhas, com os parâmetros trocados no cenário', async () => {
    write('connectors/db.connector.vvpost.json', {
      ...JSON.parse(readFileSync(join(ws, 'connectors/db.connector.vvpost.json'), 'utf8')),
      endpoints: [
        {
          id: 'porNome',
          name: 'Por nome',
          method: 'GET',
          path: '/por-nome',
          plugin: { adapter: 'postgres', config: { sql: `select count(*)::int as n from ${table} where nome = :nome`, params: { nome: 'ninguém' } } },
          scenarios: [
            { id: 'vazio', name: 'Ninguém', assertions: [{ target: 'body.rows[0].n', operator: 'equals', expected: 0 }, { target: 'body.rowCount', operator: 'equals', expected: 1 }] },
            { id: 'um', name: 'P1', overrides: { config: { params: { nome: 'P1' } } }, assertions: [{ target: 'body.rows[0].n', operator: 'equals', expected: 1 }, { target: 'body.truncated', operator: 'equals', expected: false }] },
            { id: 'errado', name: 'Esperado errado', assertions: [{ target: 'body.rows[0].n', operator: 'equals', expected: 5 }] }
          ]
        }
      ]
    })
    const { runScenarios } = await import('@vvpost/core/scenarios/run')
    const report = await runScenarios(
      { runId: 'sc', connectorId: 'db.app', environmentIds: ['env.hml'] },
      { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: () => manager.runner() }
    )
    const by = (id: string) => report.results.find((r) => r.scenarioId === id)
    expect(by('vazio')?.outcome, JSON.stringify(by('vazio'))).toBe('passed')
    expect(by('um')?.outcome, JSON.stringify(by('um'))).toBe('passed')
    expect(by('errado')?.outcome).toBe('failed')
  })

  describe('vvpost db', () => {
    let server: Server
    let mirror: string
    let cliData: string
    const downloads: string[] = []
    beforeAll(async () => {
      server = createServer((req, res) => {
        downloads.push(req.url ?? '')
        try {
          res.end(readFileSync(join(DRIVERS, 'pacotes', (req.url ?? '').slice(1))))
        } catch {
          res.statusCode = 404
          res.end()
        }
      })
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
      mirror = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
      cliData = mkdtempSync(join(tmpdir(), 'vvpost-pg-cli-'))
    })
    afterAll(() => {
      server?.close()
      rmSync(cliData, { recursive: true, force: true })
    })

    async function cli(...args: string[]) {
      let out = ''
      let err = ''
      const io: Io = {
        stdout: (s) => (out += s),
        stderr: (s) => (err += s),
        env: { VVPOST_USER_DATA: cliData, VVPOST_DRIVERS_URL: mirror, LANG: 'pt_BR.UTF-8' },
        cwd: ws,
        isTTY: false,
        appDir: join(cliData, 'app')
      }
      const code = await main(['db', ...args], io)
      return { code, out, err }
    }

    it('baixa o driver na primeira consulta, mostra a tabela e não baixa de novo', async () => {
      expect((await cli('drivers')).out).toMatch(/postgres\s+vvpost-driver-postgres@1\.2\.1\s+Apache-2\.0\s+não instalado/)
      const first = await cli('query', 'db.app', `select id, nome, cpf from ${table} where id <= :max order by id`, '--env', 'env.hml', '-p', 'max=2')
      expect(first.err).toContain('baixando o driver vvpost-driver-postgres@1.2.1')
      expect(first.code, first.err).toBe(0)
      expect(first.out).toBe(
        ['id | nome | cpf', '---+------+-------------------', '1  | P1   | [REDACTED_PII:cpf]', '2  | P2   | [REDACTED_PII:cpf]', '(2 linhas; mascaradas: cpf)', ''].join('\n')
      )
      const json = await cli('query', 'db.app', `select count(*)::int as n from ${table}`, '--env', 'env.hml', '--json')
      expect(JSON.parse(json.out)).toMatchObject({ rows: [{ n: 250 }], truncated: false })
      expect(downloads).toEqual(['/vvpost-driver-postgres-1.2.1.zip'])
      expect((await cli('drivers')).out).toMatch(/vvpost-driver-postgres@1\.2\.1\s+Apache-2\.0\s+instalado/)
    })

    it('db export grava o resultado inteiro, além do limite do ambiente, e recusa o que escreve', async () => {
      const file = join(cliData, 'pedidos.csv')
      const done = await cli('export', 'db.app', `select id, nome, cpf from ${table} order by id`, '--env', 'env.hml', '--format', 'csv', '--out', file)
      expect(done.code, done.err).toBe(0)
      expect(done.err).toContain('250 linhas em')
      expect(done.err).toContain('mascaradas: cpf')
      const lines = readFileSync(file, 'utf8').trimEnd().split('\r\n')
      expect(lines).toHaveLength(251)
      expect(lines[1]).toBe('1,P1,[REDACTED_PII:cpf]')
      const piped = await cli('export', 'db.app', `select id from ${table} where id <= 2 order by id`, '--env', 'env.hml', '--format', 'jsonl')
      expect(piped.out).toBe('{"id":1}\n{"id":2}\n')
      expect((await cli('export', 'db.app', 'select 1', '--env', 'env.hml', '--format', 'pdf')).code).toBe(2)
      expect((await cli('export', 'db.app', 'select 1', '--env', 'env.hml', '--format', 'xlsx')).code).toBe(2)
      expect((await cli('export', 'db.app', `delete from ${table}`, '--env', 'env.dev', '--format', 'csv', '--out', file)).code).toBe(1)
    })

    it('db schema guarda as tabelas, as chaves e as visões, e a documentação desenha o diagrama', async () => {
      // No esquema public, com nomes únicos: o papel do teste pode não criar esquema.
      const sch = 'public'
      const cliT = `vv_cli_${process.pid}`
      const ped = `vv_ped_${process.pid}`
      for (const ddl of [
        `create table ${cliT} (id serial primary key, nome text not null, email text unique, criado timestamp with time zone default now())`,
        `comment on table ${cliT} is 'Quem compra'`,
        `create table ${ped} (id bigserial primary key, cliente_id int not null references ${cliT}(id), vendedor_id int references ${cliT}(id), total numeric(10,2), tags text[])`,
        `create view vv_pg_${process.pid} as select * from ${ped} where total > 100`
      ]) {
        const r = await query(ddl)
        if (!r.ok) throw new Error(r.error.message)
      }
      // A tabela de controle do EF Core dá a última migration aplicada (só se o banco de teste ainda não tem uma).
      const efHistory = (await query(`create table "__EFMigrationsHistory" ("MigrationId" varchar(150) primary key, "ProductVersion" varchar(32) not null)`)).ok
      if (efHistory) await query(`insert into "__EFMigrationsHistory" values ('20261101000000_Inicial', '10.0.0'), ('20261201000000_Pedidos', '10.0.0')`)
      try {
        const done = await cli('schema', 'db.app', '--env', 'env.hml')
        expect(done.code, done.err).toBe(0)
        expect(done.out).toMatch(/tabelas em databases\/db\.app\.schema\.json/)
        const file = join(ws, 'databases/db.app.schema.json')
        const saved = JSON.parse(readFileSync(file, 'utf8'))
        expect(saved).toMatchObject({ connectorId: 'db.app', engine: 'postgres', environmentId: 'env.hml' })
        const pedidos = saved.tables.find((t: { schema: string; name: string }) => t.schema === sch && t.name === ped)
        expect(pedidos).toMatchObject({
          kind: 'table',
          primaryKey: ['id'],
          foreignKeys: [
            { columns: ['cliente_id'], references: { schema: sch, table: cliT, columns: ['id'] } },
            { columns: ['vendedor_id'], references: { schema: sch, table: cliT, columns: ['id'] } }
          ]
        })
        expect(pedidos.columns.map((c: { name: string; type: string; nullable: boolean }) => [c.name, c.type, c.nullable])).toEqual([
          ['id', 'bigint', false],
          ['cliente_id', 'integer', false],
          ['vendedor_id', 'integer', true],
          ['total', 'numeric(10,2)', true],
          ['tags', 'text[]', true]
        ])
        const clientes = saved.tables.find((t: { schema: string; name: string }) => t.schema === sch && t.name === cliT)
        expect(clientes).toMatchObject({ comment: 'Quem compra', unique: [['email']] })
        expect(clientes.columns.find((c: { name: string }) => c.name === 'email')?.pii).toBe('email')
        expect(saved.tables.find((t: { name: string }) => t.name === `vv_pg_${process.pid}`)?.kind).toBe('view')
        if (efHistory) expect(saved.lastMigration).toBe('20261201000000_Pedidos')
        // A coluna email é estrutura, não dado: o nome não é mascarado no schema.
        expect(readFileSync(file, 'utf8')).not.toContain('REDACTED')
        // Sem mudança, o arquivo fica como está.
        const again = await cli('schema', 'db.app', '--env', 'env.hml')
        expect(again.out).toContain('já estava em dia')
        expect(readFileSync(file, 'utf8')).toBe(JSON.stringify(saved, null, 2) + '\n')

        const { composeDocumentation } = await import('@vvpost/core/docs')
        const workspace = await loadWorkspace(ws)
        const doc = await composeDocumentation(workspace, { flows: [], issues: [] } as never, {
          projectName: 'Banco',
          source: `# Banco\n\n{{> schema db.app/${sch}}}\n\n{{> schema db.app/${ped}}}\n`
        })
        expect(doc.diagnostics).toEqual([])
        expect(doc.markdown).toContain('erDiagram')
        expect(doc.markdown).toContain(`public_${cliT} ||--o{ public_${ped} : "cliente_id"`)
        expect(doc.markdown).toContain(`public_${cliT} |o--o{ public_${ped} : "vendedor_id"`)
        expect(doc.markdown).toMatch(new RegExp(`## Tabela (public\\.)?${ped}\\n`))
        expect(doc.markdown).toMatch(new RegExp(`\\| \`cliente_id\` \\| \`integer\` \\| não \\| FK → \`(public\\.)?${cliT}\\.id\` \\|`))
        expect(doc.markdown).toContain('text[] tags')
      } finally {
        await query(`drop view if exists vv_pg_${process.pid}`)
        await query(`drop table if exists ${ped}`)
        await query(`drop table if exists ${cliT}`)
        if (efHistory) await query(`drop table if exists "__EFMigrationsHistory"`)
      }
    })

    it('consulta com nome do conector, escrita recusada com código 3 e ambiente obrigatório quando há dois abertos', async () => {
      const connector = JSON.parse(readFileSync(join(ws, 'connectors/db.connector.vvpost.json'), 'utf8'))
      connector.endpoints = [
        { id: 'porStatus', name: 'Por status', method: 'GET', path: '/por-status', plugin: { adapter: 'postgres', config: { sql: `select count(*)::int as n from ${table} where status = :status`, params: { status: 'pago' } } } }
      ]
      write('connectors/db.connector.vvpost.json', connector)
      expect(JSON.parse((await cli('query', 'db.app.porStatus', '--env', 'env.hml', '--json')).out).rows).toEqual([{ n: 125 }])
      expect(JSON.parse((await cli('query', 'db.app.porStatus', '--env', 'env.hml', '--json', '-p', 'status=aberto')).out).rows).toEqual([{ n: 125 }])
      // Só consultas salvas (política central): a salva roda pelo id, o SQL livre não, e o schema lê o catálogo.
      setDatabasePolicy(() => ({ adHoc: false, source: 'política da organização (cp.test/org)' }))
      try {
        expect(JSON.parse((await cli('query', 'db.app.porStatus', '--env', 'env.hml', '--json')).out).rows).toEqual([{ n: 125 }])
        const adHoc = await cli('query', 'db.app', 'select 1', '--env', 'env.hml')
        expect(adHoc.code).toBe(3)
        expect(adHoc.err).toMatch(/só deixa rodar consultas salvas/)
        expect((await cli('schema', 'db.app', '--env', 'env.hml', '--json')).code).toBe(0)
      } finally {
        setDatabasePolicy(null)
      }
      const denied = await cli('query', 'db.app', `delete from ${table}`, '--env', 'env.hml')
      expect(denied.code).toBe(3)
      expect(denied.err).toMatch(/POLICY_DENIED.*não libera escrita/)
      expect((await cli('query', 'db.app', 'select 1')).err).toMatch(/escolha o ambiente com --env: env.dev, env.hml, env.prod \(protegido\)/)
    })

    it('consulta em .sql (databases/<banco>/<pasta>/<id>.sql): o CLI pelo nome, a política de salvas e o fluxo por plugin.query', async () => {
      write('databases/db.app/relatorios/pagos-por-status.sql', `-- name: Pagos por status\n-- param status: "pago"\nselect count(*)::int as n from ${table} where status = :status\n`)
      expect(JSON.parse((await cli('query', 'db.app.pagos-por-status', '--env', 'env.hml', '--json')).out).rows).toEqual([{ n: 125 }])
      setDatabasePolicy(() => ({ adHoc: false, source: 'política da organização (cp.test/org)' }))
      try {
        const r = await cli('query', 'db.app.pagos-por-status', '--env', 'env.hml', '--json', '-p', 'status=aberto')
        expect(r.code, r.err).toBe(0)
        expect(JSON.parse(r.out).rows).toEqual([{ n: 125 }])
        const flow: Flow = {
          id: 'flow.sql',
          name: 'Consulta .sql',
          nodes: [{ id: 'a', name: 'Conta', type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.app', query: 'pagos-por-status', config: { params: { status: 'aberto' } } } } as FlowNode],
          edges: []
        }
        const report = await runFlow({ runId: 'r', flow, environmentId: 'env.hml' }, { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
        expect(report.results[0]?.status, JSON.stringify(report.results[0]?.error)).toBe('success')
        expect(report.results[0]?.output).toMatchObject({ data: { rows: [{ n: 125 }] } })
      } finally {
        setDatabasePolicy(null)
        rmSync(join(ws, 'databases/db.app'), { recursive: true, force: true })
      }
    })

    it('a senha do cofre devolvida pelo banco sai mascarada na tabela e no JSON', async () => {
      const secret = decodeURIComponent(new URL(PG!).password)
      for (const format of [[], ['--json']]) {
        const r = await cli('query', 'db.app', 'select :s::text as eco', '--env', 'env.hml', '-p', 's={{DB_PASSWORD}}', ...format)
        expect(r.code, r.err).toBe(0)
        expect(r.out).toContain('[REDACTED_SECRET]')
        expect(r.out).not.toContain(secret)
      }
    })
  })
})

