import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Connector } from '@vvpost/schemas'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { applyProjectOps } from '../src/main/project'

// Achados da rodada cheia do v2: o agente reescrevia o nó ou o endpoint inteiro sem o bodySchema ou a query, e a
// ligação com o schema e o filtro documentado sumiam sem erro; e copiava o corpo como texto, que ia para o .obk como
// bloco de string.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const connector: Connector = {
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'https://api.exemplo.com' },
  endpoints: [
    {
      id: 'criarPedido',
      name: 'Criar pedido',
      method: 'POST',
      path: '/pedidos',
      body: { cep: '01310-100' },
      bodySchema: { type: 'object', properties: { cep: { type: 'string' } }, required: ['cep'] },
      query: { status: 'aberto' },
      queryParams: [{ name: 'origem' }]
    }
  ]
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-mantem-'))
  dirs.push(dir)
  const file = join(dir, 'connectors/loja.connector.vvpost.json')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(connector, null, 2))
  return dir
}

const endpoint = async (dir: string) => (await loadWorkspace(dir)).connectors.get('loja')!.endpoints!.find((e) => e.id === 'criarPedido')!

describe('reescrever o endpoint ou o nó não apaga o que a op não trouxe', () => {
  it('upsertEndpoint sem bodySchema, query e queryParams mantém os três e avisa; null tira', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [{ op: 'upsertEndpoint', connectorId: 'loja', endpoint: { id: 'criarPedido', name: 'Criar pedido', method: 'POST', path: '/pedidos', body: { cep: '0' } } }])
    expect(r.errors).toEqual([])
    expect(r.warnings.map((w) => w.message)).toEqual([expect.stringContaining('manteve bodySchema, query, queryParams')])
    const e = await endpoint(dir)
    expect(e.bodySchema).toEqual(connector.endpoints![0]!.bodySchema)
    expect(e.query).toEqual({ status: 'aberto' })
    expect(e.body).toEqual({ cep: '0' })

    await applyProjectOps(dir, [{ op: 'upsertEndpoint', connectorId: 'loja', endpoint: { id: 'criarPedido', name: 'Criar pedido', method: 'POST', path: '/pedidos', query: null } as never }])
    expect((await endpoint(dir)).query).toBeUndefined()
  })

  it('upsertFlowNode e upsertFlow mantêm o bodySchema e a query do nó de requisição', async () => {
    const dir = workspace()
    await applyProjectOps(dir, [{ op: 'migrateConnector', id: 'loja' }])
    const flowId = 'loja.criarPedido'
    const node = { id: 'request', name: 'Request', type: 'request', request: { method: 'POST', url: '/pedidos', body: { cep: '1' } } }
    const r = await applyProjectOps(dir, [{ op: 'upsertFlowNode', flowId, node } as never])
    expect(r.errors).toEqual([])
    expect(r.warnings.map((w) => w.message)).toEqual([expect.stringContaining('o nó "request" de "loja.criarPedido" manteve bodySchema, query, queryParams')])
    let e = await endpoint(dir)
    expect(e.bodySchema).toBeDefined()
    expect(e.query).toEqual({ status: 'aberto' })

    const flow = { id: flowId, name: 'Criar pedido', extends: 'loja', nodes: [node] }
    const f = await applyProjectOps(dir, [{ op: 'upsertFlow', flow } as never])
    expect(f.errors).toEqual([])
    e = await endpoint(dir)
    expect(e.bodySchema).toBeDefined()
    expect(e.queryParams).toEqual([{ name: 'origem' }])
  })

  it('o corpo JSON mandado como texto é gravado como objeto, e o .obk não o guarda como bloco de texto', async () => {
    const dir = workspace()
    await applyProjectOps(dir, [{ op: 'migrateConnector', id: 'loja' }])
    const text = JSON.stringify({ itens: [{ produtoId: 'p-100', quantidade: 2 }], cep: '01310-100' }, null, 2)
    const r = await applyProjectOps(dir, [{ op: 'upsertEndpoint', connectorId: 'loja', endpoint: { id: 'criarPedido', name: 'Criar pedido', method: 'POST', path: '/pedidos', body: text } }])
    expect(r.errors).toEqual([])
    expect((await endpoint(dir)).body).toEqual({ itens: [{ produtoId: 'p-100', quantidade: 2 }], cep: '01310-100' })
    const file = r.changes.find((c) => c.path.includes('criarPedido'))!.path
    expect(readFileSync(join(dir, file), 'utf8')).not.toContain('body |')
  })

  it('texto que não é JSON, ou com Content-Type que não é JSON, fica texto', async () => {
    const dir = workspace()
    await applyProjectOps(dir, [{ op: 'upsertEndpoint', connectorId: 'loja', endpoint: { id: 'criarPedido', name: 'Criar pedido', method: 'POST', path: '/pedidos', headers: { 'Content-Type': 'text/plain' }, body: '{"a":1}' } }])
    expect((await endpoint(dir)).body).toBe('{"a":1}')
  })
})
