import { describe, expect, it } from 'vitest'
import { looksLikeId, templateConcretePath } from '../src/main/importers/concrete-path'
import { convertPostman, type PostmanImportResult } from '../src/main/importers/postman'
import { validateImport } from '../src/main/importers/workspace'

// Achado do benchmark de custo de setup (vvpost-community#96): a coleção do Postman trazia
// /pedidos/ped-1001 como rota e a chave como header comum, sem requiresAuth.

type Req = { name: string; method?: string; url: string; header?: { key: string; value: string }[]; event?: unknown[] }

const collection = (item: Req[], extra: Record<string, unknown> = {}) => ({
  file: 'loja.postman_collection.json',
  data: {
    info: { name: 'Loja', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    variable: [{ key: 'baseUrl', value: 'https://homolog.loja.test' }],
    item: item.map(({ name, method, url, header, event }) => ({
      name,
      request: { method: method ?? 'GET', url, header: header ?? [] },
      ...(event && { event })
    })),
    ...extra
  }
})

const endpoints = (r: PostmanImportResult) => r.connectors.flatMap((c) => c.endpoints ?? [])
const byName = (r: PostmanImportResult, name: string) => endpoints(r).find((e) => e.name === name)!

describe('caminho concreto vira parâmetro de rota', () => {
  it.each([
    ['42', 'users', true],
    ['2', 'api', false],
    ['3', 'v', false],
    ['1', undefined, false],
    ['7f3c2a10-1b2c-4d5e-8f90-a1b2c3d4e5f6', 'x', true],
    ['5f8d0d55b54764421b7156c3', 'x', true],
    ['ped-1001', 'pedidos', true],
    ['cus_9xY2', 'clientes', true],
    ['PROJ-123', 'issue', true],
    ['8f3kQ2mZp1aB7cD9', 'x', true],
    ['abertos', 'pedidos', false],
    ['cancelamento', 'ped-1001', false],
    ['oauth2', 'x', false],
    ['{{pedidoId}}', 'pedidos', false],
    ['{id}', 'pedidos', false],
    [':id', 'pedidos', false],
    ['sha256Digest', 'x', false]
  ])('%s depois de %s: %s', (segment, previous, expected) => {
    expect(looksLikeId(segment, previous)).toBe(expected)
  })

  it('o último vira {id} e os de antes ganham o nome do recurso no singular', () => {
    expect(templateConcretePath('/pedidos/ped-1001/cancelamento')).toEqual({
      path: '/pedidos/{id}/cancelamento',
      params: { id: 'ped-1001' }
    })
    expect(templateConcretePath('/usuarios/42/pedidos/7')).toEqual({
      path: '/usuarios/{usuarioId}/pedidos/{id}',
      params: { usuarioId: '42', id: '7' }
    })
    expect(templateConcretePath('/notificacoes/10/categories/3')).toEqual({
      path: '/notificacoes/{notificacaoId}/categories/{id}',
      params: { notificacaoId: '10', id: '3' }
    })
    expect(templateConcretePath('/rest/api/2/issue/PROJ-123').path).toBe('/rest/api/2/issue/{id}')
    // Nome já usado no caminho não se repete.
    expect(templateConcretePath('/lojas/{id}/itens/99')).toEqual({ path: '/lojas/{id}/itens/{id2}', params: { id2: '99' } })
    expect(templateConcretePath('/pedidos/abertos')).toEqual({ path: '/pedidos/abertos', params: {} })
  })

  it('no import, leitura ganha o cenário de exemplo; escrita fica sem cenário e com aviso', () => {
    const r = convertPostman([
      collection([
        { name: 'Pedido', url: '{{baseUrl}}/pedidos/ped-1001' },
        { name: 'Cancelar pedido', method: 'POST', url: '{{baseUrl}}/pedidos/ped-1001/cancelamento' },
        { name: 'Pedidos abertos', url: '{{baseUrl}}/pedidos/abertos' }
      ])
    ])
    expect(r.errors).toEqual([])
    expect(validateImport(r)).toEqual([])
    expect(byName(r, 'Pedido')).toMatchObject({
      path: '/pedidos/{id}',
      scenarios: [
        {
          id: 'exemplo',
          name: 'Exemplo do Postman',
          overrides: { pathParams: { id: 'ped-1001' } },
          assertions: [{ target: 'status', operator: 'lessThan', expected: 500 }]
        }
      ]
    })
    const cancel = byName(r, 'Cancelar pedido')
    expect(cancel.path).toBe('/pedidos/{id}/cancelamento')
    expect(cancel.scenarios).toBeUndefined()
    expect(r.warnings).toContainEqual({
      source: 'Loja › Cancelar pedido',
      message: expect.stringContaining('id = ped-1001')
    })
    expect(byName(r, 'Pedidos abertos').path).toBe('/pedidos/abertos')
    expect(r.warnings).toContainEqual({ source: 'Loja', message: expect.stringMatching(/^2 caminho\(s\) com um id concreto/) })
  })

  it('o teste de status da coleção leva o valor do parâmetro', () => {
    const r = convertPostman([
      collection([
        {
          name: 'Pedido inexistente',
          url: '{{baseUrl}}/pedidos/ped-9999',
          event: [{ listen: 'test', script: { exec: ['pm.test("404", () => pm.response.to.have.status(404))'] } }]
        }
      ])
    ])
    expect(byName(r, 'Pedido inexistente').scenarios).toEqual([
      expect.objectContaining({
        id: 'postman_status_404',
        overrides: { pathParams: { id: 'ped-9999' } },
        assertions: [{ target: 'status', operator: 'equals', expected: 404 }]
      })
    ])
  })
})

describe('chave em header comum', () => {
  const key = { key: 'X-Api-Key', value: '{{apiKey}}' }

  it('a mesma chave em todas as requisições vira a auth de API key do conector', () => {
    const r = convertPostman([
      collection([
        { name: 'Produtos', url: '{{baseUrl}}/produtos', header: [key, { key: 'Accept', value: 'application/json' }] },
        { name: 'Pedidos', url: '{{baseUrl}}/pedidos', header: [{ key: 'x-api-key', value: '{{apiKey}}' }] }
      ])
    ])
    expect(validateImport(r)).toEqual([])
    const root = r.connectors[0]!
    expect(root.config?.auth).toEqual({ type: 'apiKey', name: 'X-Api-Key', value: '{{apiKey}}', in: 'header' })
    expect(byName(r, 'Produtos')).toMatchObject({ requiresAuth: true, headers: { Accept: 'application/json' } })
    expect(byName(r, 'Pedidos').headers).toBeUndefined()
    expect(byName(r, 'Pedidos').requiresAuth).toBe(true)
    expect(r.warnings).toContainEqual({ source: 'Loja', message: expect.stringContaining('virou a auth de API key') })
    // A chave continua secreta no ambiente.
    expect(r.environments[0]!.variables['apiKey']).toMatchObject({ isSecret: true })
  })

  it('o mesmo Authorization em todas vai para os headers do conector', () => {
    const bearer = { key: 'Authorization', value: 'Bearer {{token}}' }
    const r = convertPostman([
      collection([
        { name: 'A', url: '{{baseUrl}}/a', header: [bearer] },
        { name: 'B', url: '{{baseUrl}}/b', header: [bearer] }
      ])
    ])
    expect(r.connectors[0]!.config?.headers).toEqual({ Authorization: 'Bearer {{token}}' })
    expect(endpoints(r).every((e) => e.requiresAuth && !e.headers)).toBe(true)
  })

  it('chave só em algumas requisições: fica nelas, que exigem auth; as outras não declaram', () => {
    const r = convertPostman([
      collection([
        { name: 'Produtos', url: '{{baseUrl}}/produtos' },
        { name: 'Pedidos', url: '{{baseUrl}}/pedidos', header: [key] },
        { name: 'Busca', url: '{{baseUrl}}/busca?api_key={{apiKey}}' }
      ])
    ])
    expect(r.connectors[0]!.config?.auth).toBeUndefined()
    expect(byName(r, 'Pedidos')).toMatchObject({ requiresAuth: true, headers: { 'X-Api-Key': '{{apiKey}}' } })
    expect(byName(r, 'Busca').requiresAuth).toBe(true)
    expect(byName(r, 'Produtos').requiresAuth).toBeUndefined()
  })

  it('cookie e header comum não contam como chave', () => {
    const r = convertPostman([
      collection([
        { name: 'A', url: '{{baseUrl}}/a', header: [{ key: 'Cookie', value: 'sid=1' }, { key: 'X-Trace', value: 'abc' }] },
        { name: 'B', url: '{{baseUrl}}/b', header: [{ key: 'Cookie', value: 'sid=1' }, { key: 'X-Trace', value: 'abc' }] }
      ])
    ])
    expect(r.connectors[0]!.config?.auth).toBeUndefined()
    expect(endpoints(r).some((e) => e.requiresAuth)).toBe(false)
  })

  it('com auth na coleção, nada muda', () => {
    const r = convertPostman([
      collection([{ name: 'A', url: '{{baseUrl}}/a' }, { name: 'B', url: '{{baseUrl}}/b' }], {
        auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] }
      })
    ])
    expect(r.connectors[0]!.config?.headers).toEqual({ Authorization: 'Bearer {{token}}' })
    expect(r.connectors[0]!.config?.auth).toBeUndefined()
  })
})
