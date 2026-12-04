import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Flow, FlowNode } from '@vvpost/schemas'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { introspectDatabase } from '@vvpost/core/database/schema'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { runFlow } from '@vvpost/core/flows/run'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { PluginManager } from '@vvpost/core/plugins/manager'

/**
 * O driver MongoDB contra um MongoDB de verdade. VVPOST_TEST_MONGODB é a URL de um banco descartável num
 * replica set (mongodb://usuario:senha@127.0.0.1:27017/banco?authSource=admin), para a transação de teste;
 * sem ela, o teste fica de fora.
 */
const SERVER = process.env['VVPOST_TEST_MONGODB']
const DRIVERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'drivers')
const http = createHttpDispatcher()

describe.skipIf(!SERVER)('driver MongoDB', () => {
  let ws: string
  let userData: string
  let manager: PluginManager
  const table = `vv_teste_${process.pid}`
  const docs = Array.from({ length: 250 }, (_, i) => ({
    nome: `P${i + 1}`,
    cpf: `000.000.000-0${(i + 1) % 10}`,
    status: (i + 1) % 2 === 0 ? 'pago' : 'aberto',
    total: { $numberDecimal: ((i + 1) * 1.5).toFixed(2) },
    n: i + 1,
    contato: { email: `p${i + 1}@exemplo.com`, cidade: 'Recife' },
    criado: { $date: '2026-12-01T10:20:30.456Z' }
  }))

  const write = (path: string, data: unknown) => {
    mkdirSync(dirname(join(ws, path)), { recursive: true })
    writeFileSync(join(ws, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const context = async () => ({ workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
  const query = async (sql: string, params?: unknown, environmentId = 'env.dev', extra: Record<string, unknown> = {}) =>
    runAdapterRequest({ id: 'q', adapter: 'mongodb', connectorId: 'db.app', environmentId, config: { sql, ...(params !== undefined && { params }), ...extra } }, await context())
  const data = (r: Awaited<ReturnType<typeof query>>) => {
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
    return JSON.parse(r.response.body) as { rows: Record<string, unknown>[]; fields: { name: string; type: string }[]; rowCount: number; truncated: boolean; command: string; masked: string[] }
  }

  beforeAll(async () => {
    const url = new URL(SERVER!)
    ws = mkdtempSync(join(tmpdir(), 'vvpost-mongo-ws-'))
    userData = mkdtempSync(join(tmpdir(), 'vvpost-mongo-ud-'))
    manager = new PluginManager({ officialDir: DRIVERS, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    write('connectors/db.connector.vvpost.json', {
      id: 'db.app',
      name: 'Banco',
      version: '1.0.0',
      config: {
        baseUrl: `mongodb://{{DB_HOST}}:${url.port || 27017}${url.pathname}${url.search}`,
        auth: { type: 'basic', username: decodeURIComponent(url.username), password: '{{DB_PASSWORD}}' }
      }
    })
    const variables = {
      DB_HOST: { type: 'string', value: url.hostname },
      DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
    }
    write('environments/dev.env.json', { id: 'env.dev', name: 'Dev', variables, database: { allowWrite: true, rowLimit: 100 } })
    write('environments/hml.env.json', { id: 'env.hml', name: 'Homologação', variables })
    const secret = decodeURIComponent(url.password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret } })
    await query(`db.${table}.drop()`)
    expect(data(await query(`db.${table}.insertMany(:docs)`, { docs }))).toMatchObject({ command: 'insert', rowCount: 250 })
  })

  afterAll(async () => {
    if (!manager) return
    await query(`db.${table}.drop()`)
    await manager.shutdown()
    rmSync(ws, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  })

  it('lê com parâmetros, tipos BSON, limite do ambiente e dado pessoal mascarado, inclusive aninhado', async () => {
    const r = data(await query(`db.${table}.find({ status: :status }, { _id: 0 }).sort({ n: 1 })`, { status: 'pago' }))
    expect(r.rows).toHaveLength(100)
    expect(r).toMatchObject({ truncated: true, command: 'find' })
    expect(r.masked).toEqual(['cpf', 'contato.email'])
    expect(r.rows[0]).toEqual({
      nome: 'P2',
      cpf: '[REDACTED_PII:cpf]',
      status: 'pago',
      total: '3.00',
      n: 2,
      contato: { email: '[REDACTED_PII:email]', cidade: 'Recife' },
      criado: '2026-12-01T10:20:30.456Z'
    })
    expect(r.fields.map((f) => [f.name, f.type])).toEqual([
      ['nome', 'string'],
      ['cpf', 'string'],
      ['status', 'string'],
      ['total', 'decimal'],
      ['n', 'int'],
      ['contato', 'object'],
      ['criado', 'date']
    ])
    const count = data(await query(`db.${table}.countDocuments({ $or: [{ status: :s }, { nome: :s }] })`, { s: 'pago' }, 'env.hml', { rowLimit: 5 }))
    expect(count).toMatchObject({ rows: [{ n: 125 }], truncated: false })
    expect(data(await query(`db.${table}.countDocuments({ status: 'nenhum' })`)).rows).toEqual([{ n: 0 }])
    const one = data(await query(`{ find: '${table}', filter: { nome: 'P1' }, projection: { _id: 1 } }`)).rows[0]
    expect(String(one?.['_id'])).toMatch(/^[0-9a-f]{24}$/)
    const byId = data(await query(`db.${table}.findOne({ _id: ObjectId(:id) }, { nome: 1, _id: 0 })`, { id: one?.['_id'] }))
    expect(byId.rows).toEqual([{ nome: 'P1' }])
    expect(data(await query(`db.${table}.distinct("status")`)).rows).toEqual([{ status: 'aberto' }, { status: 'pago' }])
  })

  it('escrita sem allowWrite é recusada antes do banco, até um $merge que vem num parâmetro', async () => {
    const ins = await query(`db.${table}.insertOne({ nome: 'x' })`, undefined, 'env.hml')
    expect(!ins.ok && ins.error).toMatchObject({ code: 'POLICY_DENIED' })
    const merge = await query(`db.${table}.aggregate([{ $match: {} }, { $merge: { into: 'outra' } }])`, undefined, 'env.hml')
    expect(!merge.ok && merge.error.message).toMatch(/\$merge escreve/)
    const hidden = await query(`db.${table}.aggregate([{ $match: {} }, :etapa])`, { etapa: { $out: 'outra' } }, 'env.hml')
    expect(!hidden.ok && hidden.error).toMatchObject({ code: 'POLICY_DENIED' })
    const text = data(await query(`db.${table}.countDocuments({ nome: 'db.x.drop(); $merge' })`, undefined, 'env.hml'))
    expect(text.rows).toEqual([{ n: 0 }])
  })

  it('comando que não se lê é erro de configuração; erro do banco volta com o nome; senha errada é AUTH_FAILED', async () => {
    const bad = await query(`db.${table}.find({ status: })`)
    expect(!bad.ok && bad.error.message).toMatch(/linha 1/)
    const two = await query(`db.${table}.find(); db.${table}.drop()`)
    expect(!two.ok && two.error.message).toMatch(/um comando por consulta/)
    const r = await query(`db.${table}.find({ $bogus: 1 })`)
    expect(!r.ok && r.error.message).toMatch(/\$bogus.*BadValue/)
    const secret = decodeURIComponent(new URL(SERVER!).password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: `${secret}-trocada` }, 'env.hml': { DB_PASSWORD: secret } })
    const wrong = await query('{ ping: 1 }')
    expect(!wrong.ok && wrong.error.message).toMatch(/Authentication failed|AUTH_FAILED/)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret } })
  })

  it('exporta aos poucos o resultado inteiro, além do limite', async () => {
    let total = 0
    const r = await runAdapterRequest(
      {
        id: 'x',
        adapter: 'mongodb',
        connectorId: 'db.app',
        environmentId: 'env.hml',
        config: { sql: `db.${table}.find({}, { _id: 0, n: 1, cpf: 1, contato: 1 }).sort({ n: 1 })` },
        stream: async (chunk) => {
          if (chunk.rows) {
            total += chunk.rows.length
            // A ordem é a do documento guardado (cpf, n, contato), não a da projeção.
            expect(chunk.rows[0]?.[0]).toBe('[REDACTED_PII:cpf]')
            expect(chunk.rows[0]?.[2]).toEqual({ email: '[REDACTED_PII:email]', cidade: 'Recife' })
          }
        }
      },
      await context()
    )
    expect(r.ok, !r.ok ? r.error.message : '').toBe(true)
    expect(total).toBe(250)
  })

  it('transação de teste: grava, confere dentro dela, recusa commitTransaction e desfaz tudo no fim', async () => {
    const node = (id: string, name: string, sql: string): FlowNode => ({ id, name, type: 'plugin', plugin: { adapter: 'mongodb', connector: 'db.app', config: { sql } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.db.rollback',
      name: 'Massa de teste',
      database: { rollback: true },
      nodes: [
        node('a', 'Cria', `db.${table}.insertOne({ nome: 'massa-${process.pid}', status: 'teste' })`),
        node('b', 'Confere', `db.${table}.countDocuments({ nome: 'massa-${process.pid}' })`),
        node('c', 'Commit', '{ commitTransaction: 1 }')
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'c' }
      ]
    }
    const report = await runFlow({ runId: 'rb', flow, environmentId: 'env.dev' }, await context())
    const by = (name: string) => report.results.find((r) => r.name === name)
    expect(by('Cria')?.status, JSON.stringify(by('Cria')?.error)).toBe('success')
    expect(by('Confere')?.output).toMatchObject({ data: { rows: [{ n: 1 }] } })
    expect(by('Commit')?.error?.message).toMatch(/não cabe na transação de teste/)
    expect(report.database).toEqual({ rolledBack: ['db.app'] })
    expect(data(await query(`db.${table}.countDocuments({ nome: :nome })`, { nome: `massa-${process.pid}` })).rows).toEqual([{ n: 0 }])
  })

  it('um erro dentro da transação de teste a desfaz inteira (o MongoDB não tem savepoint)', async () => {
    const node = (id: string, name: string, sql: string): FlowNode => ({ id, name, type: 'plugin', plugin: { adapter: 'mongodb', connector: 'db.app', config: { sql } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.db.erro',
      name: 'Erro na transação',
      database: { rollback: true },
      nodes: [
        node('a', 'Cria', `db.${table}.insertOne({ nome: 'erro-${process.pid}' })`),
        node('b', 'Falha', `db.${table}.find({ $bogus: 1 })`)
      ],
      edges: [{ from: 'a', to: 'b' }]
    }
    const report = await runFlow({ runId: 'rb2', flow, environmentId: 'env.dev' }, await context())
    const by = (name: string) => report.results.find((r) => r.name === name)
    expect(by('Falha')?.error?.message).toMatch(/aborta a transação de teste/)
    expect(data(await query(`db.${table}.countDocuments({ nome: :nome })`, { nome: `erro-${process.pid}` })).rows).toEqual([{ n: 0 }])
  })

  it('lê o schema: coleções, visões, campos da amostra com o tipo BSON e o _id como chave', async () => {
    const cli = `vv_cli_${process.pid}`
    const view = `vv_v_${process.pid}`
    for (const cmd of [
      `db.${cli}.insertMany([{ nome: 'Ana', email: 'a@x', idade: 30 }, { nome: 'Bia', idade: null, tags: ['x'] }])`,
      `{ create: '${view}', viewOn: '${cli}', pipeline: [{ $match: { idade: { $gt: 18 } } }] }`
    ]) {
      const r = await query(cmd)
      if (!r.ok) throw new Error(r.error.message)
    }
    try {
      const r = await introspectDatabase({ adapter: 'mongodb', connectorId: 'db.app', environmentId: 'env.hml' }, await context())
      if (!r.ok) throw new Error(r.error.message)
      const clientes = r.schema.tables.find((t) => t.name === cli)
      expect(clientes).toMatchObject({ schema: new URL(SERVER!).pathname.slice(1), kind: 'table', primaryKey: ['_id'] })
      expect(clientes?.columns.map((c) => [c.name, c.type, c.nullable])).toEqual([
        ['_id', 'objectId', false],
        ['nome', 'string', false],
        ['email', 'string', true],
        ['idade', 'int', true],
        ['tags', 'array', true]
      ])
      expect(clientes?.columns.find((c) => c.name === 'email')?.pii).toBe('email')
      expect(r.schema.tables.find((t) => t.name === view)?.kind).toBe('view')
      expect(r.schema.tables.find((t) => t.name === table)?.columns.find((c) => c.name === 'total')?.type).toBe('decimal')
      expect(r.schema.engine).toBe('mongodb')
    } finally {
      await query(`db.${view}.drop()`)
      await query(`db.${cli}.drop()`)
    }
  })

  it('o manifesto declara o protocolo mongodb e os hosts do cluster na rede', () => {
    const manifest = JSON.parse(readFileSync(join(DRIVERS, 'vvpost-driver-mongodb', 'vvpost-plugin.json'), 'utf8'))
    expect(manifest.contributes.adapters[0].database).toEqual({ engine: 'mongodb', placeholder: 'named', stream: true, sessions: true })
    expect(manifest.permissions.network).toEqual(['connector', 'config:hosts'])
  })
})
