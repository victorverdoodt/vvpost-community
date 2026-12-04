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
 * O driver MySQL contra um MySQL e um MariaDB de verdade. VVPOST_TEST_MYSQL e VVPOST_TEST_MARIADB são
 * URLs de bancos descartáveis (mysql://usuario:senha@127.0.0.1:3306/banco); sem elas, o teste fica de fora.
 */
const SERVERS = [
  ['MySQL', process.env['VVPOST_TEST_MYSQL']],
  ['MariaDB', process.env['VVPOST_TEST_MARIADB']]
] as const
const DRIVERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'drivers')
const http = createHttpDispatcher()

describe.each(SERVERS)('driver MySQL: %s', (label, server) => {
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
    runAdapterRequest({ id: 'q', adapter: 'mysql', connectorId: 'db.app', environmentId, config: { sql, ...(params !== undefined && { params }), ...extra } }, await context())
  const data = (r: Awaited<ReturnType<typeof query>>) => {
    if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`)
    return JSON.parse(r.response.body) as { rows: Record<string, unknown>[]; fields: { name: string; type: string }[]; rowCount: number; truncated: boolean; command: string; masked: string[] }
  }

  beforeAll(async () => {
    if (!server) return
    const url = new URL(server)
    ws = mkdtempSync(join(tmpdir(), 'vvpost-my-ws-'))
    userData = mkdtempSync(join(tmpdir(), 'vvpost-my-ud-'))
    manager = new PluginManager({ officialDir: DRIVERS, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    write('connectors/db.connector.vvpost.json', {
      id: 'db.app',
      name: 'Banco',
      version: '1.0.0',
      config: {
        baseUrl: `${url.protocol}//{{DB_HOST}}:${url.port || 3306}${url.pathname}${url.search}`,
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
      data(await query(`create table ${table} (id int primary key auto_increment, nome varchar(40) not null, cpf varchar(20), status varchar(10), dados json, total decimal(10,2), ativo bool, criado datetime(3))`)).command
    ).toBe('CREATE')
    const values = Array.from({ length: 250 }, (_, i) => i + 1)
    const seeded = data(
      await query(
        `insert into ${table} (nome, cpf, status, dados, total, ativo, criado) values ${values.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        values.flatMap((g) => [`P${g}`, `000.000.000-0${g % 10}`, g % 2 === 0 ? 'pago' : 'aberto', JSON.stringify({ n: g }), (g * 1.5).toFixed(2), g % 3 === 0 ? 1 : 0, '2026-12-01 10:20:30.456'])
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

  it.skipIf(!server)('lê com parâmetros, tipos do banco, limite do ambiente e cpf mascarado', async () => {
    const r = data(await query(`select id, nome, cpf, status, total, ativo, criado from ${table} where status = :status order by id`, { status: 'pago' }))
    expect(r.rows).toHaveLength(100)
    expect(r).toMatchObject({ truncated: true, command: 'SELECT', masked: ['cpf'] })
    expect(r.rows[0]).toEqual({ id: 2, nome: 'P2', cpf: '[REDACTED_PII:cpf]', status: 'pago', total: '3.00', ativo: 0, criado: '2026-12-01 10:20:30.456' })
    expect(r.fields.map((f) => f.type)).toEqual(['int', 'varchar', 'varchar', 'varchar', 'decimal', 'tinyint', 'datetime'])
    // O mesmo :nome duas vezes vira dois ? com o mesmo valor.
    const twice = data(await query(`select count(*) as n from ${table} where status = :s or nome = :s`, { s: 'pago' }, 'env.hml', { rowLimit: 5 }))
    expect(twice).toMatchObject({ rows: [{ n: 125 }], truncated: false, rowCount: 1 })
    const json = data(await query(`select dados from ${table} where id = :id`, { id: 7 }))
    // JSON é tipo próprio no MySQL; no MariaDB, um texto (longtext) com o que foi gravado.
    const dados = json.rows[0]?.['dados']
    expect(typeof dados).toBe(label === 'MySQL' ? 'object' : 'string')
    expect(typeof dados === 'string' ? JSON.parse(dados) : dados).toEqual({ n: 7 })
  })

  it.skipIf(!server)('escrita sem allowWrite é recusada antes do banco; a transação só leitura segura o resto', async () => {
    const hml = await query(`delete from ${table}`, undefined, 'env.hml')
    expect(!hml.ok && hml.error).toMatchObject({ code: 'POLICY_DENIED' })
    // A barra invertida escapa a aspa no MySQL: o resto não é texto, e o comando escondido aparece.
    const hidden = await query(`select '\\'' as a, 1 from ${table} for update -- '`, undefined, 'env.hml')
    expect(!hidden.ok && hidden.error).toMatchObject({ code: 'POLICY_DENIED' })
    // /*! ... */ roda no MySQL: não é comentário para a trava.
    const versioned = await query(`select 1 /*! for update */`, undefined, 'env.hml')
    expect(!versioned.ok && versioned.error).toMatchObject({ code: 'POLICY_DENIED' })
    // # comenta até o fim da linha no MySQL: a aspa depois dele não abre texto.
    const hash = data(await query(`select count(*) as n from ${table} # '\nwhere status = :s`, { s: 'pago' }, 'env.hml'))
    expect(hash.rows).toEqual([{ n: 125 }])
  })

  it.skipIf(!server)('erro do banco volta com a mensagem e o código; senha errada é AUTH_FAILED', async () => {
    const r = await query('select * from tabela_que_nao_existe')
    expect(!r.ok && r.error.message).toMatch(/tabela_que_nao_existe.*erro 1146/)
    const secret = decodeURIComponent(new URL(server!).password)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: `${secret}-trocada` }, 'env.hml': { DB_PASSWORD: secret } })
    const wrong = await query('select 1')
    expect(!wrong.ok && wrong.error.message).toMatch(/Access denied|AUTH_FAILED/)
    write('.vvpost/secrets.local.json', { 'env.dev': { DB_PASSWORD: secret }, 'env.hml': { DB_PASSWORD: secret } })
  })

  it.skipIf(!server)('exporta aos poucos o resultado inteiro, além do limite', async () => {
    const batches: number[] = []
    let total = 0
    const r = await runAdapterRequest(
      {
        id: 'x',
        adapter: 'mysql',
        connectorId: 'db.app',
        environmentId: 'env.hml',
        config: { sql: `select id, cpf from ${table} order by id` },
        stream: async (chunk) => {
          if (chunk.rows) {
            batches.push(chunk.rows.length)
            total += chunk.rows.length
            expect(chunk.rows[0]?.[1]).toBe('[REDACTED_PII:cpf]')
          }
        }
      },
      await context()
    )
    expect(r.ok, !r.ok ? r.error.message : '').toBe(true)
    expect(total).toBe(250)
    expect(batches.length).toBeGreaterThan(0)
  })

  it.skipIf(!server)('transação de teste: grava, confere dentro dela, recusa DDL e desfaz tudo no fim', async () => {
    const node = (id: string, name: string, sql: string): FlowNode => ({ id, name, type: 'plugin', plugin: { adapter: 'mysql', connector: 'db.app', config: { sql } } }) as FlowNode
    const flow: Flow = {
      id: 'flow.db.rollback',
      name: 'Massa de teste',
      database: { rollback: true },
      nodes: [
        node('a', 'Cria', `insert into ${table} (nome, status) values ('massa-${process.pid}', 'teste')`),
        node('b', 'Confere', `select count(*) as n from ${table} where nome = 'massa-${process.pid}'`),
        node('c', 'Ddl', `create table ${table}_x (id int)`),
        node('p', 'Proc', 'call qualquer_procedimento()'),
        // Sem aresta: rodam na mesma fila da transação; o erro deles não derruba a transação.
        node('d', 'Falha', `select * from tabela_que_nao_existe`)
      ],
      edges: [{ from: 'a', to: 'b' }]
    }
    const report = await runFlow({ runId: 'rb', flow, environmentId: 'env.dev' }, await context())
    const by = (name: string) => report.results.find((r) => r.name === name)
    expect(by('Cria')?.status, JSON.stringify(by('Cria')?.error)).toBe('success')
    expect(by('Confere')?.output).toMatchObject({ data: { rows: [{ n: 1 }] } })
    expect(by('Ddl')?.error?.message).toMatch(/confirma a transação sozinho/)
    expect(by('Falha')?.error?.message).toMatch(/erro 1146/)
    expect(by('Proc')?.error?.message).toMatch(/CALL não cabe/)
    expect(report.database).toEqual({ rolledBack: ['db.app'] })
    expect(data(await query(`select count(*) as n from ${table} where nome = :nome`, { nome: `massa-${process.pid}` })).rows).toEqual([{ n: 0 }])
    expect((await query(`select 1 from ${table}_x`)).ok).toBe(false)
  })

  it.skipIf(!server)('lê o schema: colunas, chaves, visões e a última migration', async () => {
    const cli = `vv_cli_${process.pid}`
    const ped = `vv_ped_${process.pid}`
    for (const ddl of [
      `create table ${cli} (id int primary key auto_increment, nome varchar(80) not null, email varchar(120) unique) comment 'Quem compra'`,
      `create table ${ped} (id bigint primary key auto_increment, cliente_id int not null, total decimal(10,2), constraint fk_${ped} foreign key (cliente_id) references ${cli}(id))`,
      `create view vv_v_${process.pid} as select * from ${ped} where total > 100`,
      'create table if not exists __EFMigrationsHistory (MigrationId varchar(150) primary key, ProductVersion varchar(32) not null)'
    ]) {
      const r = await query(ddl)
      if (!r.ok) throw new Error(r.error.message)
    }
    await query(`insert ignore into __EFMigrationsHistory values ('20261101000000_Inicial', '10.0.0'), ('20261201000000_Pedidos', '10.0.0')`)
    try {
      const r = await introspectDatabase({ adapter: 'mysql', connectorId: 'db.app', environmentId: 'env.hml' }, await context())
      if (!r.ok) throw new Error(r.error.message)
      const db = new URL(server!).pathname.slice(1)
      const pedidos = r.schema.tables.find((t) => t.name === ped)
      expect(pedidos).toMatchObject({ schema: db, kind: 'table', primaryKey: ['id'], foreignKeys: [{ name: `fk_${ped}`, columns: ['cliente_id'], references: { schema: db, table: cli, columns: ['id'] } }] })
      expect(pedidos?.columns.map((c) => [c.name, c.type, c.nullable])).toEqual([
        ['id', 'bigint', false],
        ['cliente_id', 'int', false],
        ['total', 'decimal(10,2)', true]
      ])
      const clientes = r.schema.tables.find((t) => t.name === cli)
      expect(clientes).toMatchObject({ comment: 'Quem compra', unique: [['email']] })
      expect(clientes?.columns.find((c) => c.name === 'email')?.pii).toBe('email')
      expect(r.schema.tables.find((t) => t.name === `vv_v_${process.pid}`)?.kind).toBe('view')
      expect(r.schema.lastMigration).toBe('20261201000000_Pedidos')
      expect(r.schema.engine).toBe('mysql')
    } finally {
      await query(`drop view if exists vv_v_${process.pid}`)
      await query(`drop table if exists ${ped}`)
      await query(`drop table if exists ${cli}`)
      await query('drop table if exists __EFMigrationsHistory')
    }
  })

  it.skipIf(!server)('o manifesto declara o protocolo mysql e o marcador ?', () => {
    const manifest = JSON.parse(readFileSync(join(DRIVERS, 'vvpost-driver-mysql', 'vvpost-plugin.json'), 'utf8'))
    expect(manifest.contributes.adapters[0].database).toEqual({ engine: 'mysql', placeholder: 'question', stream: true, sessions: true })
  })
})
