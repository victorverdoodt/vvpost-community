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
 * O driver SQL Server contra um SQL Server de verdade. VVPOST_TEST_SQLSERVER é a URL de um banco descartável
 * (sqlserver://usuario:senha@127.0.0.1:1433/banco?trustServerCertificate=true); sem ela, o teste fica de fora.
 */
const SERVER = process.env['VVPOST_TEST_SQLSERVER']
const DRIVERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'drivers')
const http = createHttpDispatcher()

describe.skipIf(!SERVER)('driver SQL Server', () => {
  let ws: string
  let userData: string
  let manager: PluginManager
  const table = `vv_teste_${process.pid}`

  const write = (path: string, data: unknown) => {
    mkdirSync(dirname(join(ws, path)), { recursive: true })
    writeFileSync(join(ws, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const context = async () => ({ workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() })
  const query = async (sql: string, params?: unknown, environmentId = 'env.dev', extra: Record<string, unknown> = {}) =>
    runAdapterRequest({ id: 'q', adapter: 'sqlserver', connectorId: 'db.app', environmentId, config: { sql, ...(params !== undefined && { params }), ...extra } }, await context())
  const data = (r: Awaited<ReturnType<typeof query>>) => {
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
    return JSON.parse(r.response.body) as { rows: Record<string, unknown>[]; fields: { name: string; type: string }[]; rowCount: number; truncated: boolean; command: string; masked: string[] }
  }

  beforeAll(async () => {
    const url = new URL(SERVER!)
    ws = mkdtempSync(join(tmpdir(), 'vvpost-ms-ws-'))
    userData = mkdtempSync(join(tmpdir(), 'vvpost-ms-ud-'))
    manager = new PluginManager({ officialDir: DRIVERS, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    write('connectors/db.connector.vvpost.json', {
      id: 'db.app',
      name: 'Banco',
      version: '1.0.0',
      config: {
        baseUrl: `mssql://{{DB_HOST}}:${url.port || 1433}${url.pathname}${url.search}`,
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
    await query(`drop table if exists ${table}`)
    expect(
      data(await query(`create table ${table} (id int identity primary key, nome nvarchar(40) not null, cpf varchar(20), status varchar(10), total decimal(10,2), ativo bit, criado datetime2(3))`)).command
    ).toBe('CREATE')
    const seeded = data(
      await query(
        `insert into ${table} (nome, cpf, status, total, ativo, criado)
         select concat('P', n), concat('000.000.000-0', n % 10), case when n % 2 = 0 then 'pago' else 'aberto' end, n * 1.5, case when n % 3 = 0 then 1 else 0 end, '2026-12-01T10:20:30.456'
         from (select top (:n) row_number() over (order by (select null)) as n from sys.all_objects a cross join sys.all_objects b) g`,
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

  it('lê com parâmetros @p, tipos do SQL Server, limite do ambiente e cpf mascarado', async () => {
    const r = data(await query(`select id, nome, cpf, status, total, ativo, criado from ${table} where status = :status order by id`, { status: 'pago' }))
    expect(r.rows).toHaveLength(100)
    expect(r).toMatchObject({ truncated: true, command: 'SELECT', masked: ['cpf'] })
    expect(r.rows[0]).toEqual({ id: 2, nome: 'P2', cpf: '[REDACTED_PII:cpf]', status: 'pago', total: '3.00', ativo: false, criado: '2026-12-01 10:20:30.456' })
    expect(r.fields.map((f) => f.type)).toEqual(['int', 'nvarchar', 'varchar', 'varchar', 'decimal', 'bit', 'datetime2'])
    const twice = data(await query(`select count(*) as n from ${table} where status = :s or nome = :s`, { s: 'pago' }, 'env.hml', { rowLimit: 5 }))
    expect(twice).toMatchObject({ rows: [{ n: 125 }], truncated: false, rowCount: 1 })
  })

  it('escrita sem allowWrite é recusada antes do banco, com as regras do T-SQL', async () => {
    const hml = await query(`delete from ${table}`, undefined, 'env.hml')
    expect(!hml.ok && hml.error).toMatchObject({ code: 'POLICY_DENIED' })
    // Sem ponto e vírgula, outro comando no T-SQL: a trava enxerga.
    const second = await query(`select 1 as a shutdown`, undefined, 'env.hml')
    expect(!second.ok && second.error).toMatchObject({ code: 'POLICY_DENIED' })
    const brackets = data(await query(`select count(*) as [delete; drop table x] from ${table}`, undefined, 'env.hml'))
    expect(brackets.rows).toEqual([{ 'delete; drop table x': 250 }])
  })

  it('erro do banco volta com o número; senha errada é AUTH_FAILED', async () => {
    const r = await query('select * from tabela_que_nao_existe')
    expect(!r.ok && r.error.message).toMatch(/tabela_que_nao_existe.*erro 208/)
    const secret = decodeURIComponent(new URL(SERVER!).password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: `${secret}-trocada` }, 'env.hml': { DB_PASSWORD: secret } })
    const wrong = await query('select 1')
    expect(!wrong.ok && wrong.error.message).toMatch(/Login failed|AUTH_FAILED/)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret } })
  })

  it('exporta aos poucos o resultado inteiro, além do limite', async () => {
    let total = 0
    const r = await runAdapterRequest(
      {
        id: 'x',
        adapter: 'sqlserver',
        connectorId: 'db.app',
        environmentId: 'env.hml',
        config: { sql: `select id, cpf from ${table} order by id` },
        stream: async (chunk) => {
          if (chunk.rows) {
            total += chunk.rows.length
            expect(chunk.rows[0]?.[1]).toBe('[REDACTED_PII:cpf]')
          }
        }
      },
      await context()
    )
    expect(r.ok, !r.ok ? r.error.message : '').toBe(true)
    expect(total).toBe(250)
  })

  it('transação de teste: grava, cria tabela, confere dentro dela e desfaz tudo no fim', async () => {
    const node = (id: string, name: string, sql: string): FlowNode => ({ id, name, type: 'plugin', plugin: { adapter: 'sqlserver', connector: 'db.app', config: { sql } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.db.rollback',
      name: 'Massa de teste',
      database: { rollback: true },
      nodes: [
        node('a', 'Cria', `insert into ${table} (nome, status) values ('massa-${process.pid}', 'teste')`),
        node('b', 'Confere', `select count(*) as n from ${table} where nome = 'massa-${process.pid}'`),
        node('c', 'Ddl', `create table ${table}_x (id int)`),
        node('d', 'Falha', 'select * from tabela_que_nao_existe'),
        node('e', 'Commit', 'commit')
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
    expect(by('Ddl')?.status, JSON.stringify(by('Ddl')?.error)).toBe('success')
    expect(by('Falha')?.error?.message).toMatch(/erro 208/)
    expect(by('Commit')?.error?.message).toMatch(/não cabe na transação de teste/)
    expect(report.database).toEqual({ rolledBack: ['db.app'] })
    expect(data(await query(`select count(*) as n, object_id(:t) as o from ${table} where nome = :nome`, { nome: `massa-${process.pid}`, t: `${table}_x` })).rows).toEqual([{ n: 0, o: null }])
  })

  it('lê o schema: colunas, chaves, visões e a última migration', async () => {
    const cli = `vv_cli_${process.pid}`
    const ped = `vv_ped_${process.pid}`
    for (const ddl of [
      `create table ${cli} (id int identity primary key, nome nvarchar(80) not null, email varchar(120) constraint uq_${cli} unique)`,
      `exec sp_addextendedproperty 'MS_Description', 'Quem compra', 'SCHEMA', 'dbo', 'TABLE', '${cli}'`,
      `create table ${ped} (id bigint identity primary key, cliente_id int not null, total decimal(10,2), criado datetime2(3), constraint fk_${ped} foreign key (cliente_id) references ${cli}(id))`,
      `create view vv_v_${process.pid} as select * from ${ped} where total > 100`,
      `if object_id('__EFMigrationsHistory') is null create table __EFMigrationsHistory (MigrationId nvarchar(150) primary key, ProductVersion nvarchar(32) not null)`,
      `insert into __EFMigrationsHistory values ('20261101000000_Inicial', '10.0.0'), ('20261201000000_Pedidos', '10.0.0')`
    ]) {
      const r = await query(ddl)
      if (!r.ok) throw new Error(r.error.message)
    }
    try {
      const r = await introspectDatabase({ adapter: 'sqlserver', connectorId: 'db.app', environmentId: 'env.hml' }, await context())
      if (!r.ok) throw new Error(r.error.message)
      const pedidos = r.schema.tables.find((t) => t.name === ped)
      expect(pedidos).toMatchObject({ schema: 'dbo', kind: 'table', primaryKey: ['id'], foreignKeys: [{ name: `fk_${ped}`, columns: ['cliente_id'], references: { schema: 'dbo', table: cli, columns: ['id'] } }] })
      expect(pedidos?.columns.map((c) => [c.name, c.type, c.nullable])).toEqual([
        ['id', 'bigint', false],
        ['cliente_id', 'int', false],
        ['total', 'decimal(10,2)', true],
        ['criado', 'datetime2(3)', true]
      ])
      const clientes = r.schema.tables.find((t) => t.name === cli)
      expect(clientes).toMatchObject({ comment: 'Quem compra', unique: [['email']] })
      expect(clientes?.columns.map((c) => c.type)).toEqual(['int', 'nvarchar(80)', 'varchar(120)'])
      expect(clientes?.columns.find((c) => c.name === 'email')?.pii).toBe('email')
      expect(r.schema.tables.find((t) => t.name === `vv_v_${process.pid}`)?.kind).toBe('view')
      expect(r.schema.lastMigration).toBe('20261201000000_Pedidos')
      expect(r.schema.engine).toBe('sqlserver')
    } finally {
      await query(`drop view if exists vv_v_${process.pid}`)
      await query(`drop table if exists ${ped}`)
      await query(`drop table if exists ${cli}`)
      await query('drop table if exists __EFMigrationsHistory')
    }
  })

  it('o manifesto declara o protocolo sqlserver e o marcador @p', () => {
    const manifest = JSON.parse(readFileSync(join(DRIVERS, 'vvpost-driver-sqlserver', 'vvpost-plugin.json'), 'utf8'))
    expect(manifest.contributes.adapters[0].database).toEqual({ engine: 'sqlserver', placeholder: 'at', stream: true, sessions: true })
  })
})
