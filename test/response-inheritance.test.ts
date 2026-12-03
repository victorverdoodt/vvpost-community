import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Connector, Endpoint, ResponseExample } from '@vvpost/schemas'
import { chainResponses, hoistSharedResponses, withInheritedResponses } from '@vvpost/core/connectors/responses'
import { readConnectorSource } from '@vvpost/core/connectors/edit'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'

// Respostas comuns (config.responses / defaults.responses): herança nos endpoints e subida na importação.

const r401: ResponseExample = { id: 'sem-credencial', name: 'Sem credencial', status: 401, body: { erro: 'token ausente' } }
const r500: ResponseExample = { id: 'erro', name: 'Erro interno', status: 500, body: { erro: 'falhou' } }
const ok = (id = 'ok'): ResponseExample => ({ id, name: 'OK', status: 200, body: { ok: true } })
const ep = (id: string, examples?: ResponseExample[], requiresAuth?: boolean): Endpoint => ({
  id,
  name: id,
  method: 'GET',
  path: `/${id}`,
  ...(examples && { examples }),
  ...(requiresAuth !== undefined && { requiresAuth })
})
const conn = (id: string, over: Partial<Connector> = {}): Connector => ({ id, name: id, version: '1.0.0', ...over })
const catalog = (...list: Connector[]) => new Map(list.map((c) => [c.id, c]))

describe('chainResponses', () => {
  it('junta a cadeia de extends, e o conector mais próximo vence no mesmo status', () => {
    const corp = conn('corp', { config: { responses: [r401, r500] } })
    const own401 = { ...r401, id: 'expirado', body: { erro: 'sessão expirada' } }
    const billing = conn('billing', { extends: 'corp', config: { responses: [own401] } })
    expect(chainResponses('billing', catalog(corp, billing))).toEqual([own401, r500])
  })

  it('não entra em laço numa herança circular', () => {
    const a = conn('a', { extends: 'b', config: { responses: [r401] } })
    const b = conn('b', { extends: 'a', config: { responses: [r500] } })
    expect(chainResponses('a', catalog(a, b)).map((r) => r.status)).toEqual([401, 500])
  })
})

describe('withInheritedResponses', () => {
  it('acrescenta as que faltam, depois das do endpoint, em cópias', () => {
    const out = withInheritedResponses(ep('x', [ok()]), [r401, r500])
    expect(out.examples!.map((e) => e.status)).toEqual([200, 401, 500])
    expect(out.examples![1]).toEqual(r401)
    expect(out.examples![1]).not.toBe(r401)
  })

  it('o endpoint que já tem o status fica com a dele', () => {
    const mine = { ...r401, id: 'meu-401', body: { erro: 'outro' } }
    expect(withInheritedResponses(ep('x', [mine]), [r401]).examples).toEqual([mine])
  })

  it('endpoint público não recebe 401 nem 403', () => {
    const r403 = { ...r401, id: 'proibido', status: 403 }
    const out = withInheritedResponses(ep('health', undefined, false), [r401, r403, r500])
    expect(out.examples!.map((e) => e.status)).toEqual([500])
  })

  it('sem nada a herdar, devolve o mesmo endpoint', () => {
    const e = ep('x', [r401])
    expect(withInheritedResponses(e, [r401])).toBe(e)
    expect(withInheritedResponses(e, [])).toBe(e)
  })
})

describe('hoistSharedResponses (importação)', () => {
  it('a resposta de erro igual em todos os endpoints sobe para o raiz e sai dos endpoints', () => {
    const root = conn('api', { config: { baseUrl: 'https://h' }, endpoints: [ep('a', [ok(), r401])] })
    const child = conn('api.b', { extends: 'api', endpoints: [ep('b', [ok(), structuredClone(r401), r500]), ep('c', [structuredClone(r401)])] })
    expect(hoistSharedResponses(root, [root, child])).toEqual([401])
    expect(root.config).toEqual({ baseUrl: 'https://h', responses: [r401] })
    expect(root.endpoints![0]!.examples).toEqual([ok()])
    expect(child.endpoints![0]!.examples!.map((e) => e.status)).toEqual([200, 500])
    expect(child.endpoints![1]!.examples).toBeUndefined()
  })

  it('não sobe o 200 igual em todos: é coincidência, não regra do conector', () => {
    const root = conn('api', { endpoints: [ep('a', [ok()]), ep('b', [ok()])] })
    expect(hoistSharedResponses(root, [root])).toEqual([])
    expect(root.config).toBeUndefined()
  })

  it('não sobe quando um endpoint não tem a resposta ou tem uma diferente', () => {
    const faltando = conn('api', { endpoints: [ep('a', [r401]), ep('b', [ok()])] })
    expect(hoistSharedResponses(faltando, [faltando])).toEqual([])
    const diferente = conn('api', { endpoints: [ep('a', [r401]), ep('b', [{ ...r401, body: { erro: 'outro' } }])] })
    expect(hoistSharedResponses(diferente, [diferente])).toEqual([])
  })

  it('o 401 sobe mesmo com endpoints públicos, que não o recebem de volta', () => {
    const root = conn('api', { endpoints: [ep('a', [r401]), ep('b', [structuredClone(r401)]), ep('health', [ok()], false)] })
    expect(hoistSharedResponses(root, [root])).toEqual([401])
    const back = root.endpoints!.map((e) => withInheritedResponses(e, chainResponses('api', catalog(root))))
    expect(back.map((e) => (e.examples ?? []).map((x) => x.status))).toEqual([[401], [401], [200]])
  })

  it('um endpoint só não basta', () => {
    const root = conn('api', { endpoints: [ep('a', [r401])] })
    expect(hoistSharedResponses(root, [root])).toEqual([])
  })
})

describe('workspace', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-responses-'))
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const write = (path: string, data: unknown) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), JSON.stringify(data, null, 2))
  }

  it('conector e fluxo-base: os endpoints veem a lista completa, e o arquivo continua com a resposta uma vez', async () => {
    write('connectors/corp.connector.vvpost.json', { ...conn('corp'), config: { baseUrl: 'https://h', responses: [r500] } })
    write('flows/billing.flow.vvpost.json', {
      id: 'billing',
      name: 'Billing',
      version: '1.0.0',
      extends: 'corp',
      defaults: { basePath: '/billing', responses: [r401] },
      nodes: []
    })
    write('flows/billing.charge.flow.vvpost.json', {
      id: 'billing.charge',
      name: 'Cobrar',
      extends: 'billing',
      nodes: [{ id: 'request', name: 'Request', type: 'request', request: { method: 'POST', url: '/charges' } }],
      examples: [ok('criada')]
    })
    write('flows/billing.health.flow.vvpost.json', {
      id: 'billing.health',
      name: 'Saúde',
      extends: 'billing',
      requiresAuth: false,
      nodes: [{ id: 'request', name: 'Request', type: 'request', request: { method: 'GET', url: '/health' } }]
    })
    const ws = await loadWorkspace(dir)
    expect(ws.issues).toEqual([])
    const billing = ws.connectors.get('billing')!
    const statuses = (id: string) => (billing.endpoints!.find((e) => e.id === id)!.examples ?? []).map((e) => e.status)
    expect(statuses('charge')).toEqual([200, 401, 500])
    expect(statuses('health')).toEqual([500])
    // O editor lê o conector como está nos arquivos: as herdadas não voltam para o disco.
    const source = await readConnectorSource(dir, 'billing')
    expect(source.connector.config?.responses).toEqual([r401])
    expect(source.connector.endpoints!.find((e) => e.id === 'charge')!.examples).toEqual([ok('criada')])
  })
})
