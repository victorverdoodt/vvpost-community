import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { driverRunner } from '../src/main/database-call'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

/**
 * query_database: o agente consulta o banco com a senha do cofre, pelo mesmo gate do app. Sem
 * VVPOST_TEST_PG (um Postgres descartável), só os testes que não chegam ao banco rodam.
 */
const PG = process.env['VVPOST_TEST_PG']
const DRIVERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'drivers')
const http = createHttpDispatcher()
const url = new URL(PG ?? 'postgres://vv:x@127.0.0.1:5432/vv')
const secret = decodeURIComponent(url.password)
// A senha do banco de teste pode ser uma palavra que aparece em qualquer saída (no CI, "postgres", o mesmo
// nome do banco): aí a máscara de segredo pega a palavra, e conferir o vazamento por ela não diz nada.
const checkLeak = secret.length >= 4 && !/postgres|localhost|127\.0\.0\.1/i.test(secret)
/** Fora do Postgres, a senha é uma que não colide com nada do teste. */
const FAKE_SECRET = 'senha-de-teste-sem-banco'
const table = `vv_mcp_${process.pid}`

let ws: string
let userData: string
let manager: PluginManager
let server: McpServer
const saved: unknown[] = []

function write(path: string, data: unknown): void {
  mkdirSync(dirname(join(ws, path)), { recursive: true })
  writeFileSync(join(ws, path), JSON.stringify(data, null, 2))
}

async function call(args: Record<string, unknown>, target = server) {
  const reply = (await target.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'query_database', arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = reply.result.content[0]!.text
  // A senha do banco nunca volta ao agente, nem dentro de uma mensagem de erro.
  if (checkLeak) expect(text).not.toContain(secret)
  return { isError: reply.result.isError, data: JSON.parse(text) as Record<string, any> }
}

beforeAll(() => {
  ws = mkdtempSync(join(tmpdir(), 'vvpost-mcp-db-'))
  userData = mkdtempSync(join(tmpdir(), 'vvpost-mcp-db-ud-'))
  manager = new PluginManager({ officialDir: DRIVERS, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
  write('connectors/db.connector.vvpost.json', {
    id: 'db.app',
    name: 'Banco',
    version: '1.0.0',
    config: {
      baseUrl: `postgres://{{DB_HOST}}:${url.port || 5432}${url.pathname}${url.search}`,
      auth: { type: 'basic', username: decodeURIComponent(url.username), password: '{{DB_PASSWORD}}' }
    },
    endpoints: [
      {
        id: 'porStatus',
        name: 'Por status',
        method: 'GET',
        path: '/porStatus',
        plugin: { adapter: 'postgres', config: { sql: `select id, nome, cpf from ${table} where status = :status order by id`, params: { status: 'aberto' } } }
      }
    ]
  })
  const variables = {
    DB_HOST: { type: 'string', value: url.hostname },
    DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
  }
  write('environments/dev.env.json', { id: 'env.dev', name: 'Dev', variables, database: { allowWrite: true } })
  write('environments/hml.env.json', { id: 'env.hml', name: 'Homologação', variables })
  write('environments/prod.env.json', { id: 'env.prod', name: 'Produção', variables, database: { allowWrite: true } })
  write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret }, 'env.prod': { DB_PASSWORD: secret } })
  server = createMcpServer({
    workspaceDir: ws,
    http,
    auth: createAuthEngine(),
    trackExternalEdits: false,
    // query_database avisa o app (mcp.test.ts): a consulta entra no Histórico como do agente.
    history: { save: async (run) => (saved.push(run), saved.length) },
    databases: { runner: (adapter, signal) => driverRunner(manager, adapter, { stagingDir: join(userData, 'staging'), officialOnly: true, install: false, ...(signal && { signal }) }) }
  })
})

afterAll(async () => {
  await manager.shutdown()
  rmSync(ws, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
})

describe('query_database sem banco', () => {
  const secrets = (value: string) => write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: value }, 'env.hml': { DB_PASSWORD: value }, 'env.prod': { DB_PASSWORD: value } })
  beforeAll(() => secrets(FAKE_SECRET))
  afterAll(() => secrets(secret))

  it('plan mostra o SQL compilado e os parâmetros; a escrita traz o confirmWrite', async () => {
    const read = await call({ connectorId: 'db.app', sql: 'select * from t where id = {{ID}} and s = :s', params: { s: 'x' }, environmentId: 'env.dev', plan: true })
    expect(read.data).toMatchObject({ plan: true, kind: 'read', command: 'SELECT', sql: 'select * from t where id = :ID and s = :s', params: { s: 'x', ID: '{{ID}}' } })
    expect(read.data['confirmWrite']).toBeUndefined()
    const write = await call({ connectorId: 'db.app', sql: 'delete from t where id = :id', params: { id: 1 }, environmentId: 'env.dev', plan: true })
    expect(write.data).toMatchObject({ kind: 'write', writes: 'DELETE' })
    expect(write.data['confirmWrite']).toMatch(/^w_[0-9a-f]{16}$/)
    // Sem database.allowWrite e em produção, o plano já diz que não vai escrever.
    expect((await call({ connectorId: 'db.app', sql: 'delete from t', environmentId: 'env.hml', plan: true })).data['writeDenied']).toContain('não libera escrita')
    expect((await call({ connectorId: 'db.app', sql: 'delete from t', environmentId: 'env.prod', plan: true })).data['writeDenied']).toContain('protegido')
  })

  it('segredo no SQL ou nos params é recusado; consulta que não existe dá a lista', async () => {
    expect((await call({ connectorId: 'db.app', sql: 'select {{DB_PASSWORD}}', environmentId: 'env.dev' })).data['error']).toContain('segredo')
    expect((await call({ connectorId: 'db.app', sql: 'select :p', params: { p: '{{DB_PASSWORD}}' }, environmentId: 'env.dev' })).data['error']).toContain('segredo')
    const missing = await call({ connectorId: 'db.app.nada', environmentId: 'env.dev' })
    expect(missing.isError).toBe(true)
    expect(missing.data['error']).toContain('nada')
    // Mais de um ambiente aberto: o agente escolhe.
    expect((await call({ connectorId: 'db.app', sql: 'select 1' })).data['hint']).toContain('env.prod (protegido)')
  })

  it('escrita sem o plano e produção são recusadas antes do banco', async () => {
    const blind = await call({ connectorId: 'db.app', sql: 'delete from t', environmentId: 'env.dev' })
    expect(blind.data['code']).toBe('CONFIRM_WRITE')
    const prod = await call({ connectorId: 'db.app', sql: 'select 1', environmentId: 'env.prod' })
    expect(prod.data['error']).toContain('protegido')
  })

  it('o catálogo marca o banco e as consultas; execute_dry_run aponta query_database', async () => {
    const reply = (await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_api_catalog', arguments: { connectorId: 'db.app' } } })) as {
      result: { content: { text: string }[] }
    }
    const catalog = JSON.parse(reply.result.content[0]!.text) as Record<string, any>
    expect(catalog).toMatchObject({ database: 'postgres', queries: [`porStatus: select id, nome, cpf from ${table} where status = :status order by id (:status)`] })
    const dry = (await server.handle({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: { name: 'execute_dry_run', arguments: { connectorId: 'db.app', environmentIds: ['env.dev'], request: { endpointId: 'porStatus' } } }
    })) as { result: { content: { text: string }[] } }
    expect(dry.result.content[0]!.text).toContain('query_database')
  })
})

describe.skipIf(!PG)('query_database no Postgres', () => {
  beforeAll(async () => {
    const plan = await call({
      connectorId: 'db.app',
      sql: `create table ${table} (id int primary key, nome text, cpf text, status text)`,
      environmentId: 'env.dev',
      plan: true
    })
    const created = await call({
      connectorId: 'db.app',
      sql: `create table ${table} (id int primary key, nome text, cpf text, status text)`,
      environmentId: 'env.dev',
      confirmWrite: plan.data['confirmWrite']
    })
    expect(created.data).toMatchObject({ outcome: 'ok', command: 'CREATE' })
    const insert = `insert into ${table} select g, 'P' || g, '000.000.000-0' || g, case when g % 2 = 0 then 'pago' else 'aberto' end from generate_series(1, :n::int) g`
    const token = (await call({ connectorId: 'db.app', sql: insert, params: { n: 9 }, environmentId: 'env.dev', plan: true })).data['confirmWrite']
    // Outro parâmetro é outra escrita: o confirmWrite do plano não vale.
    expect((await call({ connectorId: 'db.app', sql: insert, params: { n: 90 }, environmentId: 'env.dev', confirmWrite: token })).data['code']).toBe('CONFIRM_WRITE')
    expect((await call({ connectorId: 'db.app', sql: insert, params: { n: 9 }, environmentId: 'env.dev', confirmWrite: token })).data).toMatchObject({ outcome: 'ok', rowCount: 9 })
  })

  afterAll(async () => {
    const drop = `drop table if exists ${table}`
    const token = (await call({ connectorId: 'db.app', sql: drop, environmentId: 'env.dev', plan: true })).data['confirmWrite']
    await call({ connectorId: 'db.app', sql: drop, environmentId: 'env.dev', confirmWrite: token })
  })

  it('consulta salva com params, em colunas e linhas, cpf mascarado', async () => {
    const r = await call({ connectorId: 'db.app.porStatus', params: { status: 'pago' }, environmentId: 'env.hml' })
    expect(r.data).toMatchObject({ outcome: 'ok', command: 'SELECT', rowCount: 4, columns: ['id:int4', 'nome:text', 'cpf:text'], masked: ['cpf'] })
    expect(r.data['rows'][0]).toEqual([2, 'P2', '[REDACTED_PII:cpf]'])
    expect(JSON.stringify(saved.at(-1))).toContain('porStatus')
    if (checkLeak) expect(JSON.stringify(saved)).not.toContain(secret)
  })

  it('SQL avulso com {{VAR}}, limite e a leitura que tenta escrever falha no banco', async () => {
    const r = await call({ connectorId: 'db.app', sql: `select {{DB_HOST}}::text as host, count(*) as n from ${table}`, environmentId: 'env.hml' })
    expect(r.data['rows']).toEqual([[url.hostname, 9]])
    const cut = await call({ connectorId: 'db.app', sql: `select id from ${table} order by id`, limit: 3, environmentId: 'env.hml' })
    expect(cut.data).toMatchObject({ truncated: true, rows: [[1], [2], [3]] })
    // Escrita sem allowWrite: nem com um token inventado.
    expect((await call({ connectorId: 'db.app', sql: `delete from ${table}`, environmentId: 'env.hml', confirmWrite: 'w_0000000000000000' })).data['code']).toBe('POLICY_DENIED')
  })

  it('erro do banco volta sem a senha', async () => {
    const r = await call({ connectorId: 'db.app', sql: 'select * from tabela_que_nao_existe', environmentId: 'env.hml' })
    expect(r.data).toMatchObject({ outcome: 'error' })
    expect(r.data['error'].message).toContain('tabela_que_nao_existe')
  })
})
