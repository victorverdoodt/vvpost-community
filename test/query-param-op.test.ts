import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Connector } from '@vvpost/schemas'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { applyProjectOps } from '../src/main/project'

// No piloto do v2, o agente não conseguia pôr o parâmetro `search` num GET /articles que já existia: punha a definição
// em `query` ("/request/query/search: deve ser texto ou null") e desistia. Agora há uma op para isso, e o chute em
// `query` vai para `queryParams`.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const connector: Connector = {
  id: 'conduit',
  name: 'Conduit',
  version: '1.0.0',
  config: { baseUrl: 'https://api.exemplo.com' },
  endpoints: [{ id: 'listarArtigos', name: 'Listar artigos', method: 'GET', path: '/articles', queryParams: [{ name: 'tag' }] }]
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-query-'))
  dirs.push(dir)
  const file = join(dir, 'connectors/conduit.connector.vvpost.json')
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(connector, null, 2))
  return dir
}

const params = async (dir: string) => (await loadWorkspace(dir)).connectors.get('conduit')!.endpoints!.find((e) => e.id === 'listarArtigos')!.queryParams

const at = { connectorId: 'conduit', endpointId: 'listarArtigos' }

describe('setQueryParam e o parâmetro de query posto em query', () => {
  it('acrescenta, troca e remove um parâmetro sem mandar o endpoint inteiro', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [{ op: 'setQueryParam', ...at, name: 'search', param: { description: 'Texto no título', type: 'string' } }])
    expect(r.errors).toEqual([])
    expect(await params(dir)).toEqual([{ name: 'tag' }, { name: 'search', description: 'Texto no título', schema: { type: 'string' } }])

    await applyProjectOps(dir, [{ op: 'setQueryParam', ...at, name: 'tag', param: null }])
    expect(await params(dir)).toEqual([{ name: 'search', description: 'Texto no título', schema: { type: 'string' } }])

    const missing = await applyProjectOps(dir, [{ op: 'setQueryParam', ...at, name: 'tag', param: null }])
    expect(missing.ok).toBe(false)
  })

  it('vale num conector que virou fluxos (fluxo-base)', async () => {
    const dir = workspace()
    expect((await applyProjectOps(dir, [{ op: 'migrateConnector', id: 'conduit' }])).errors).toEqual([])
    const r = await applyProjectOps(dir, [{ op: 'setQueryParam', ...at, name: 'search', param: { description: 'Busca' } }])
    expect(r.errors).toEqual([])
    expect(await params(dir)).toEqual([{ name: 'tag' }, { name: 'search', description: 'Busca' }])
  })

  it('a definição posta em query no upsertEndpoint vai para queryParams', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [
      { op: 'upsertEndpoint', connectorId: 'conduit', endpoint: { id: 'listarArtigos', name: 'Listar artigos', method: 'GET', path: '/articles', queryParams: [{ name: 'tag' }], query: { search: { type: 'string', description: 'Busca' } } } as never }
    ])
    expect(r.errors).toEqual([])
    expect(await params(dir)).toEqual([{ name: 'tag' }, { name: 'search', description: 'Busca', schema: { type: 'string' } }])
  })

  it('o mesmo num nó de requisição de fluxo', async () => {
    const dir = workspace()
    await applyProjectOps(dir, [{ op: 'migrateConnector', id: 'conduit' }])
    const flowId = 'conduit.listarArtigos'
    const r = await applyProjectOps(dir, [
      { op: 'upsertFlowNode', flowId, node: { id: 'request', name: 'Request', type: 'request', request: { method: 'GET', url: '/articles', queryParams: ['tag'], query: { search: { description: 'Busca' } } } } as never }
    ])
    expect(r.errors).toEqual([])
    expect(await params(dir)).toEqual([{ name: 'tag' }, { name: 'search', description: 'Busca' }])
  })

  it('param null tira o parâmetro que o pedido manda em query (nos dois formatos)', async () => {
    for (const fluxos of [false, true]) {
      const dir = workspace()
      const withQuery = { ...connector, endpoints: [{ ...connector.endpoints![0]!, query: { situacao: 'cancelado', limite: '10' } }] }
      writeFileSync(join(dir, 'connectors/conduit.connector.vvpost.json'), JSON.stringify(withQuery, null, 2))
      if (fluxos) expect((await applyProjectOps(dir, [{ op: 'migrateConnector', id: 'conduit' }])).errors).toEqual([])
      const r = await applyProjectOps(dir, [{ op: 'setQueryParam', ...at, name: 'situacao', param: null }])
      expect(r.errors).toEqual([])
      const e = (await loadWorkspace(dir)).connectors.get('conduit')!.endpoints!.find((x) => x.id === 'listarArtigos')!
      expect(e.query).toEqual({ limite: '10' })
      expect(e.queryParams).toEqual([{ name: 'tag' }])
    }
  })
})
