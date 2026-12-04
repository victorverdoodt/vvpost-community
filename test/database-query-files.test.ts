import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { summarizeWorkspace } from '@vvpost/core/connectors/summary'
import { parseQueryFile, queryFileMisfit, queryFileText, querySlug } from '@vvpost/core/database/query-file'
import { applyProjectOps } from '../src/main/project'
import { resolveDatabaseCall } from '../src/main/database-call'
import { isWatchedPath } from '../src/main/workspace/watch'

// Consultas de banco em .sql (docs/databases.md, Consultas em arquivos .sql): databases/<banco>/<pasta>/<id>.sql.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function write(dir: string, path: string, data: unknown): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
}
const read = (dir: string, path: string) => readFileSync(join(dir, path), 'utf8')

const loja = {
  id: 'db.loja',
  name: 'Banco da loja',
  version: '1.0.0',
  config: { baseUrl: 'postgresql://{{DB_HOST}}:5432/loja', auth: { type: 'basic', username: '{{DB_USER}}', password: '{{DB_PASSWORD}}' } }
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-sql-'))
  dirs.push(dir)
  write(dir, 'databases/db.loja/db.loja.connector.vvpost.json', {
    ...loja,
    endpoints: [{ id: 'legado', name: 'Legado', method: 'GET', path: '/legado', plugin: { adapter: 'postgres', config: { sql: 'select 1' } } }]
  })
  write(dir, 'databases/db.loja/pedidos-abertos.sql', '-- name: Pedidos abertos\n-- description: Os abertos de um cliente\n-- param cliente: 42\n-- param cep: "01001000"\nselect id from pedidos -- os abertos\nwhere cliente_id = :cliente and cep = :cep\n')
  write(dir, 'databases/db.loja/relatorios/mensal/vendas.sql', 'select sum(total) from vendas\n')
  write(dir, 'connectors/api.connector.vvpost.json', { id: 'api', name: 'API', version: '1.0.0', config: { baseUrl: 'https://api.loja.com' } })
  return dir
}

describe('arquivo .sql', () => {
  it('cabeçalho com nome, descrição e parâmetros; o resto é o SQL, com os comentários dele', () => {
    const file = parseQueryFile('﻿-- name: Vendas\r\n-- param mes: "2026-01"\r\n-- param limite: 10\r\n-- param nada: null\r\n-- só um comentário\r\nselect 1\r\n')
    expect(file).toEqual({ name: 'Vendas', params: { mes: '2026-01', limite: 10, nada: null }, sql: '-- só um comentário\nselect 1' })
    expect(parseQueryFile('select 1')).toEqual({ sql: 'select 1' })
    expect(parseQueryFile('-- param cep: 01001000\nselect :cep').params).toEqual({ cep: '01001000' })
    expect(parseQueryFile('-- param nome: Maria\nselect :nome').params).toEqual({ nome: 'Maria' })
  })

  it('ida e volta: o texto gravado lê o mesmo endpoint, e o CEP continua texto', () => {
    const endpoint = { id: 'q', name: 'Q', description: 'D', method: 'GET' as const, path: '/q', plugin: { adapter: 'postgres', config: { sql: 'select :cep', params: { cep: '01001000' } } } }
    const text = queryFileText(endpoint)
    expect(text).toBe('-- name: Q\n-- description: D\n-- param cep: "01001000"\nselect :cep\n')
    expect(parseQueryFile(text)).toEqual({ name: 'Q', description: 'D', sql: 'select :cep', params: { cep: '01001000' } })
  })

  it('o que o .sql não guarda (cenários, timeout, outra config) fica no conector', () => {
    const base = { id: 'q', name: 'Q', method: 'GET' as const, path: '/q', plugin: { adapter: 'postgres', config: { sql: 'select 1' } } }
    expect(queryFileMisfit(base)).toBeUndefined()
    expect(queryFileMisfit({ ...base, scenarios: [] })).toMatch(/scenarios/)
    expect(queryFileMisfit({ ...base, plugin: { ...base.plugin, timeoutMs: 5 } })).toMatch(/timeoutMs/)
    expect(queryFileMisfit({ ...base, plugin: { adapter: 'postgres', config: { sql: 'x', rowLimit: 5 } } })).toMatch(/config\.rowLimit/)
    expect(queryFileMisfit({ ...base, plugin: { adapter: 'postgres', config: { sql: ' ' } } })).toMatch(/SQL/)
    expect(queryFileMisfit({ ...base, name: 'a\nb' })).toMatch(/uma linha/)
  })

  it('id no padrão: minúsculas com hífen, sem acento, sem repetir', () => {
    expect(querySlug('Vendas do Mês')).toBe('vendas-do-mes')
    expect(querySlug('Vendas do Mês', ['vendas-do-mes', 'vendas-do-mes-2'])).toBe('vendas-do-mes-3')
    expect(querySlug('***')).toBe('consulta')
  })

  it('o app observa os .sql', () => {
    expect(isWatchedPath('databases/db.loja/relatorios/vendas.sql')).toBe(true)
  })
})

describe('consultas .sql no catálogo', () => {
  it('entram no banco como endpoints de plugin, com o arquivo e o adapter da baseUrl', async () => {
    const dir = workspace()
    const ws = await loadWorkspace(dir)
    expect(ws.issues).toEqual([])
    const c = ws.connectors.get('db.loja')!
    expect(c.endpoints?.map((e) => e.id)).toEqual(['legado', 'pedidos-abertos', 'vendas'])
    expect(c.endpoints?.find((e) => e.id === 'pedidos-abertos')).toEqual({
      id: 'pedidos-abertos',
      name: 'Pedidos abertos',
      description: 'Os abertos de um cliente',
      method: 'GET',
      path: '/pedidos-abertos',
      plugin: { adapter: 'postgres', config: { sql: 'select id from pedidos -- os abertos\nwhere cliente_id = :cliente and cep = :cep', params: { cliente: 42, cep: '01001000' } } }
    })
    expect(ws.querySources?.get('db.loja/vendas')).toBe('databases/db.loja/relatorios/mensal/vendas.sql')
    const summary = summarizeWorkspace(ws).connectors.find((x) => x.id === 'db.loja')!
    expect(summary.endpoints.find((e) => e.id === 'vendas')).toMatchObject({ name: 'vendas', sqlFile: 'databases/db.loja/relatorios/mensal/vendas.sql' })
    expect(summary.endpoints.find((e) => e.id === 'legado')?.sqlFile).toBeUndefined()
    // O CLI acha a consulta pelo nome do arquivo, como uma do conector.
    const call = resolveDatabaseCall(ws, { target: 'db.loja.pedidos-abertos', params: { cliente: 7 } })
    expect(call).toMatchObject({ adapter: 'postgres', connectorId: 'db.loja', queryId: 'pedidos-abertos', config: { params: { cliente: 7, cep: '01001000' } } })
  })

  it('id repetido, nome fora do padrão e pasta sem banco viram aviso e ficam de fora', async () => {
    const dir = workspace()
    write(dir, 'databases/db.loja/outra/legado.sql', 'select 2')
    write(dir, 'databases/db.loja/x/vendas.sql', 'select 3')
    write(dir, 'databases/db.loja/com.ponto.sql', 'select 4')
    write(dir, 'databases/db.sumiu/a.sql', 'select 5')
    write(dir, 'databases/api/a.sql', 'select 6')
    const ws = await loadWorkspace(dir)
    const issues = Object.fromEntries(ws.issues.map((i) => [i.file, i.message]))
    expect(issues['databases/db.loja/outra/legado.sql']).toMatch(/já usado em databases\/db.loja\/db.loja.connector.vvpost.json/)
    expect(issues['databases/db.loja/x/vendas.sql']).toMatch(/já usado em databases\/db.loja\/relatorios\/mensal\/vendas.sql/)
    expect(issues['databases/db.loja/com.ponto.sql']).toMatch(/não serve de id/)
    expect(issues['databases/db.sumiu/a.sql']).toMatch(/não há banco "db.sumiu"/)
    expect(issues['databases/api/a.sql']).toMatch(/não diz o banco/)
    expect(ws.connectors.get('db.loja')!.endpoints?.map((e) => e.id)).toEqual(['legado', 'pedidos-abertos', 'vendas'])
  })
})

describe('edit_project nas consultas .sql', () => {
  const query = (id: string, sql: string, extra: Record<string, unknown> = {}) => ({ id, name: `Consulta ${id}`, method: 'GET' as const, path: `/${id}`, plugin: { adapter: 'postgres', config: { sql } }, ...extra })

  it('consulta nova vira .sql (na pasta pedida); a que já existe regrava o arquivo dela', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [
      { op: 'upsertEndpoint', connectorId: 'db.loja', endpoint: query('estoque', 'select * from estoque where loja = :loja', { plugin: { adapter: 'postgres', config: { sql: 'select * from estoque where loja = :loja', params: { loja: 1 } } } }) },
      { op: 'upsertEndpoint', connectorId: 'db.loja', endpoint: query('giro', 'select 1'), folder: 'relatorios/anual' },
      { op: 'upsertEndpoint', connectorId: 'db.loja', endpoint: query('vendas', 'select sum(total) from vendas where mes = :mes') }
    ])
    expect(r.errors).toEqual([])
    expect(r.changes.map((c) => [c.path, c.action])).toEqual([
      ['databases/db.loja/estoque.sql', 'create'],
      ['databases/db.loja/relatorios/anual/giro.sql', 'create'],
      ['databases/db.loja/relatorios/mensal/vendas.sql', 'update']
    ])
    expect(read(dir, 'databases/db.loja/estoque.sql')).toBe('-- name: Consulta estoque\n-- param loja: 1\nselect * from estoque where loja = :loja\n')
    expect(read(dir, 'databases/db.loja/relatorios/mensal/vendas.sql')).toBe('-- name: Consulta vendas\nselect sum(total) from vendas where mes = :mes\n')
    // O conector não mudou: a consulta do .sql não vai para o JSON.
    expect(JSON.parse(read(dir, 'databases/db.loja/db.loja.connector.vvpost.json')).endpoints.map((e: { id: string }) => e.id)).toEqual(['legado'])
    const ws = await loadWorkspace(dir)
    expect(ws.issues).toEqual([])
    expect(ws.querySources?.get('db.loja/giro')).toBe('databases/db.loja/relatorios/anual/giro.sql')
  })

  it('fica no conector: a consulta que já está lá, a com cenários e o endpoint HTTP', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [
      { op: 'upsertEndpoint', connectorId: 'db.loja', endpoint: query('legado', 'select 2') },
      { op: 'upsertEndpoint', connectorId: 'db.loja', endpoint: query('testada', 'select 1', { scenarios: [{ id: 's', name: 'S', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }] }) },
      { op: 'upsertEndpoint', connectorId: 'api', endpoint: { id: 'lista', name: 'Lista', method: 'GET', path: '/lista' } }
    ])
    expect(r.errors).toEqual([])
    expect(r.changes.map((c) => c.path)).toEqual(['connectors/api.connector.vvpost.json', 'databases/db.loja/db.loja.connector.vvpost.json'])
    const folder = await applyProjectOps(dir, [{ op: 'upsertEndpoint', connectorId: 'api', endpoint: { id: 'x', name: 'X', method: 'GET', path: '/x' }, folder: 'a' }])
    expect(folder.errors[0]?.message).toMatch(/folder vale só para uma consulta em .sql/)
  })

  it('a consulta .sql que ganha cenários vai para o conector, com aviso; cenário direto nela explica como', async () => {
    const dir = workspace()
    const refused = await applyProjectOps(dir, [{ op: 'upsertScenario', connectorId: 'db.loja', endpointId: 'vendas', scenario: { id: 's', name: 'S', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] } }])
    expect(refused.errors[0]?.message).toMatch(/está em databases\/db.loja\/relatorios\/mensal\/vendas.sql.*upsertEndpoint/)
    const r = await applyProjectOps(dir, [
      { op: 'upsertEndpoint', connectorId: 'db.loja', endpoint: query('vendas', 'select 1', { scenarios: [{ id: 's', name: 'S', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }] }) }
    ])
    expect(r.errors).toEqual([])
    expect(r.warnings[0]?.message).toMatch(/saiu de databases\/db.loja\/relatorios\/mensal\/vendas.sql para o conector: .*scenarios/)
    expect(existsSync(join(dir, 'databases/db.loja/relatorios'))).toBe(false)
    const ws = await loadWorkspace(dir)
    expect(ws.issues).toEqual([])
    expect(ws.connectors.get('db.loja')!.endpoints?.find((e) => e.id === 'vendas')?.scenarios).toHaveLength(1)
  })

  it('renomear, mudar de banco, apagar e renomear o banco levam os arquivos (e os fluxos acompanham)', async () => {
    const dir = workspace()
    write(dir, 'databases/db.outro/db.outro.connector.vvpost.json', { ...loja, id: 'db.outro', name: 'Outro' })
    write(dir, 'flows/f.flow.vvpost.json', {
      id: 'f',
      name: 'F',
      nodes: [{ id: 'a', name: 'A', type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.loja', query: 'vendas' } }],
      edges: []
    })
    const moved = await applyProjectOps(dir, [
      { op: 'moveEndpoint', connectorId: 'db.loja', endpointId: 'vendas', newId: 'vendas-do-mes' },
      { op: 'moveEndpoint', connectorId: 'db.loja', endpointId: 'pedidos-abertos', toConnectorId: 'db.outro' }
    ])
    expect(moved.errors).toEqual([])
    expect(moved.changes.map((c) => [c.path, c.action])).toEqual([
      ['databases/db.loja/pedidos-abertos.sql', 'delete'],
      ['databases/db.loja/relatorios/mensal/vendas-do-mes.sql', 'create'],
      ['databases/db.loja/relatorios/mensal/vendas.sql', 'delete'],
      ['databases/db.outro/pedidos-abertos.sql', 'create'],
      ['flows/f.flow.vvpost.json', 'update']
    ])
    expect(JSON.parse(read(dir, 'flows/f.flow.vvpost.json')).nodes[0].plugin.query).toBe('vendas-do-mes')
    expect(read(dir, 'databases/db.outro/pedidos-abertos.sql')).toContain('-- param cep: "01001000"')

    const clash = await applyProjectOps(dir, [{ op: 'moveEndpoint', connectorId: 'db.loja', endpointId: 'legado', newId: 'vendas-do-mes' }])
    expect(clash.errors[0]?.message).toMatch(/já existe o endpoint "vendas-do-mes"/)

    const deleted = await applyProjectOps(dir, [{ op: 'deleteEndpoint', connectorId: 'db.loja', endpointId: 'vendas-do-mes' }])
    expect(deleted.errors).toEqual([])
    expect(deleted.warnings[0]?.message).toMatch(/os fluxos f usam/)
    expect(existsSync(join(dir, 'databases/db.loja/relatorios'))).toBe(false)

    const renamed = await applyProjectOps(dir, [{ op: 'moveConnector', id: 'db.outro', newId: 'db.estoque' }])
    expect(renamed.errors).toEqual([])
    expect(renamed.changes.map((c) => [c.path, c.action])).toEqual([
      ['databases/db.estoque/pedidos-abertos.sql', 'create'],
      ['databases/db.outro/db.outro.connector.vvpost.json', 'update'],
      ['databases/db.outro/pedidos-abertos.sql', 'delete']
    ])
    const gone = await applyProjectOps(dir, [{ op: 'deleteConnector', id: 'db.estoque' }])
    expect(gone.errors).toEqual([])
    expect(gone.changes.map((c) => [c.path, c.action])).toEqual([
      ['databases/db.estoque/pedidos-abertos.sql', 'delete'],
      ['databases/db.outro/db.outro.connector.vvpost.json', 'delete']
    ])
    expect(existsSync(join(dir, 'databases/db.estoque'))).toBe(false)
  })

  it('um conector que traz o id de um .sql é recusado (o catálogo ignoraria o arquivo)', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [
      { op: 'upsertConnector', connector: { ...loja, endpoints: [{ id: 'vendas', name: 'V', method: 'GET', path: '/v', plugin: { adapter: 'postgres', config: { sql: 'select 1' } } }] } as never }
    ])
    expect(r.errors[0]?.message).toMatch(/id "vendas" já usado em databases\/db.loja\/relatorios\/mensal\/vendas.sql/)
  })

  it('banco novo na pasta dele: databases/<id>/<id>.connector.vvpost.json', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [
      { op: 'upsertConnector', connector: { ...loja, id: 'db.financeiro', name: 'Financeiro' } as never, file: 'databases/db.financeiro/db.financeiro.connector.vvpost.json' },
      { op: 'upsertEndpoint', connectorId: 'db.financeiro', endpoint: query('contas', 'select 1') }
    ])
    expect(r.errors).toEqual([])
    expect(r.changes.map((c) => c.path)).toEqual(['databases/db.financeiro/contas.sql', 'databases/db.financeiro/db.financeiro.connector.vvpost.json'])
  })
})

describe('execução remota', () => {
  it('as consultas .sql vão dentro do conector do banco no pacote (o runner lê só JSON)', async () => {
    const { workspaceBundle } = await import('../src/main/enterprise/remote-runs')
    const dir = workspace()
    const files = await workspaceBundle(dir)
    expect(Object.keys(files).some((f) => f.endsWith('.sql'))).toBe(false)
    const db = files['databases/db.loja/db.loja.connector.vvpost.json'] as { endpoints: { id: string; plugin?: { config?: { sql?: string } } }[] }
    expect(db.endpoints.map((e) => e.id)).toEqual(['legado', 'pedidos-abertos', 'vendas'])
    expect(db.endpoints[2]?.plugin?.config?.sql).toBe('select sum(total) from vendas')
    expect(JSON.parse(read(dir, 'databases/db.loja/db.loja.connector.vvpost.json')).endpoints).toHaveLength(1)
  })
})
