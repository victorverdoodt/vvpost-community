import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'
import { aggregateBody, normalizeAggregate, Aggregator, AGGREGATE_MAX_GROUPS } from '../src/main/mcp/aggregate'

// aggregate do execute_dry_run: a conta (contagem, soma, grupos) feita pelo VVPost, e não pelo modelo,
// que erra soma de lista longa (benchmark, consultar-pii: uma rodada somou R$735,38 em vez de R$893,98).
const pedidos = [
  { id: 'p1', status: 'cancelado', motivo: 'endereço errado', totalCentavos: 1000, cliente: { uf: 'SP' } },
  { id: 'p2', status: 'cancelado', motivo: 'endereço errado', totalCentavos: '250.5', cliente: { uf: 'RJ' } },
  { id: 'p3', status: 'cancelado', motivo: 'desistência', totalCentavos: 700, cliente: { uf: 'SP' } },
  { id: 'p4', status: 'entregue', motivo: null, totalCentavos: 'n/d', cliente: { uf: 'SP' } }
]
const body = JSON.stringify({ pedidos, total: 4 })

describe('aggregate', () => {
  it('conta, soma, mínimo, máximo, média e distintos, com filter e groupBy', () => {
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { status: 'cancelado' }, groupBy: 'motivo', sum: ['totalCentavos'], distinct: ['cliente.uf'] })).toEqual({
      rows: 4,
      matched: 3,
      count: 3,
      sum: { totalCentavos: 1950.5 },
      distinct: { 'cliente.uf': 2 },
      groups: {
        'endereço errado': { count: 2, sum: { totalCentavos: 1250.5 }, distinct: { 'cliente.uf': 2 } },
        desistência: { count: 1, sum: { totalCentavos: 700 }, distinct: { 'cliente.uf': 1 } }
      }
    })
    expect(aggregateBody(body, { from: 'pedidos[]', min: ['totalCentavos'], max: ['totalCentavos'], avg: ['totalCentavos'] })).toEqual({
      rows: 4,
      count: 4,
      min: { totalCentavos: 250.5 },
      max: { totalCentavos: 1000 },
      avg: { totalCentavos: 650.166666667 },
      notNumeric: { totalCentavos: 1 }
    })
  })

  it('filter com lista é "qualquer um"; null pega o que falta; sem valor vira um grupo', () => {
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { motivo: ['desistência', null] } })).toMatchObject({ matched: 2 })
    expect(aggregateBody(body, { from: 'pedidos[]', groupBy: 'motivo' })).toMatchObject({ groups: { '(sem valor)': { count: 1 } } })
  })

  it('filter com operadores (como os agentes tentam: {id: {in: [...]}})', () => {
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { id: { in: ['p1', 'p3'] } } })).toMatchObject({ matched: 2 })
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { id: { notIn: ['p1'] }, status: { ne: 'entregue' } } })).toMatchObject({ matched: 2 })
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { totalCentavos: { gte: 700, lt: 1000 } } })).toMatchObject({ matched: 1 })
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { motivo: { contains: 'endereço' } } })).toMatchObject({ matched: 2 })
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { motivo: { exists: false } } })).toMatchObject({ matched: 1 })
    // Número e texto de número batem nos dois sentidos.
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { totalCentavos: 250.5 } })).toMatchObject({ matched: 1 })
    expect(aggregateBody(body, { from: 'pedidos[]', filter: { totalCentavos: '1000' } })).toMatchObject({ matched: 1 })
  })

  it('sem from: a lista da resposta, ou o objeto como uma linha', () => {
    expect(aggregateBody(JSON.stringify(pedidos), {})).toEqual({ rows: 4, count: 4 })
    expect(aggregateBody(JSON.stringify(pedidos[0]), { sum: ['totalCentavos'] })).toEqual({ rows: 1, count: 1, sum: { totalCentavos: 1000 } })
    expect(aggregateBody(body, { from: 'pedidos[].cliente', distinct: ['uf'] })).toEqual({ rows: 4, count: 4, distinct: { uf: 2 } })
  })

  it('from: a resposta que é a lista e as listas internas juntas', () => {
    expect(aggregateBody(JSON.stringify(pedidos), { from: '[]' })).toEqual({ rows: 4, count: 4 })
    const lojas = JSON.stringify({ lojas: [{ pedidos: pedidos.slice(0, 2) }, { pedidos: pedidos.slice(2) }, {}] })
    expect(aggregateBody(lojas, { from: 'lojas[].pedidos[]' })).toEqual({ rows: 4, count: 4 })
  })

  it('erros: sem JSON, sem a lista, e o argumento mal formado', () => {
    expect(aggregateBody('oi', { from: '[]' })).toEqual({ aggregateError: 'a resposta não é JSON' })
    expect(aggregateBody(body, { from: 'itens[]' }).aggregateError).toContain('não é uma lista')
    expect(normalizeAggregate({ from: 1 })).toContain('aggregate.from')
    expect(normalizeAggregate({ filter: ['status'] })).toContain('{campo: {equals|ne|in')
    expect(normalizeAggregate({ filter: { status: { igual: 'x' } } })).toContain('operador igual não existe')
    expect(normalizeAggregate({ from: 'pedidos[]', soma: ['x'] })).toContain('não tem soma')
    expect(normalizeAggregate({ from: 'pedidos[]', sum: [1] })).toContain('aggregate.sum')
  })

  it('aceita as formas que os agentes tentaram no benchmark: filter como asserções e um campo só', () => {
    expect(normalizeAggregate({ filter: [{ target: 'motivo', operator: 'equals', expected: 'x' }, { field: 'total', operator: 'greaterThan', value: 5 }], sum: 'total' })).toEqual({
      filter: { motivo: { equals: 'x' }, total: { gt: 5 } },
      sum: ['total']
    })
    expect(normalizeAggregate({ filter: [{ field: 'motivo', equals: 'x' }, { field: 'motivo', operator: 'notExists' }] })).toEqual({ filter: { motivo: { equals: 'x', exists: false } } })
    expect(normalizeAggregate({ filter: { total: { lessThanOrEqual: 3 } } })).toEqual({ filter: { total: { lte: 3 } } })
  })

  it('recusa agrupar por campo mascarado; os grupos têm teto', () => {
    const masked = JSON.stringify([{ cpf: '[REDACTED_PII:cpf]' }, { cpf: '[REDACTED_PII:cpf]' }])
    expect(aggregateBody(masked, { from: '[]', distinct: ['cpf'] }).aggregateError).toContain('"cpf" vem mascarado')
    const many = JSON.stringify(Array.from({ length: AGGREGATE_MAX_GROUPS + 5 }, (_, i) => ({ k: i })))
    expect(aggregateBody(many, { from: '[]', groupBy: 'k' })).toMatchObject({ moreGroups: 5 })
  })

  it('soma várias respostas (páginas)', () => {
    const a = new Aggregator({ from: 'pedidos[]', sum: ['totalCentavos'] })
    a.add(JSON.stringify({ pedidos: pedidos.slice(0, 2) }))
    a.add(JSON.stringify({ pedidos: pedidos.slice(2) }))
    expect(a.result()).toEqual({ responses: 2, rows: 4, count: 4, sum: { totalCentavos: 1950.5 }, notNumeric: { totalCentavos: 1 } })
  })
})

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-agg-'))
  dirs.push(dir)
  const files: Record<string, unknown> = {
    'connectors/loja.connector.vvpost.json': {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}' },
      endpoints: [
        { id: 'pedidos', name: 'Pedidos', method: 'GET', path: '/pedidos' },
        { id: 'pedido', name: 'Pedido', method: 'GET', path: '/pedidos/{id}' },
        { id: 'posts', name: 'Posts', method: 'GET', path: '/posts', queryParams: [{ name: 'offset' }, { name: 'limit' }] }
      ]
    },
    'environments/homolog.env.json': { id: 'homolog', name: 'Homolog', variables: { BASE_URL: { type: 'string', value: 'https://homolog.exemplo.com' } } },
    'environments/staging.env.json': { id: 'staging', name: 'Staging', variables: { BASE_URL: { type: 'string', value: 'https://staging.exemplo.com' } } }
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const posts = [
  { text: 'Flask no deploy', timestamp: '2024-04-02T10:00:00Z' },
  { text: 'café', timestamp: '2024-04-20T10:00:00Z' },
  { text: 'testes em flask', timestamp: '2024-04-30T23:59:59Z' },
  { text: 'flask', timestamp: '2024-05-01T00:00:00Z' },
  { text: 'chuva', timestamp: '2024-03-31T23:00:00Z' }
]

/** /pedidos?pagina=N: dois pedidos por página (a produção só tem o primeiro); /pedidos/{id}: o pedido ou 404. */
function api() {
  return {
    cancel() {},
    async send(input: HttpRequestInput): Promise<HttpResult> {
      const url = new URL(input.url)
      if (url.pathname === '/posts') {
        // Paginada por offset, 2 por página (o limit pedido acima disso é ignorado, como no microblog).
        const offset = Number(url.searchParams.get('offset') ?? '0')
        const text = JSON.stringify({ data: posts.slice(offset, offset + 2), pagination: { offset, limit: 2, count: posts.slice(offset, offset + 2).length, total: posts.length } })
        return { ok: true, response: { status: 200, statusText: '', headers: [], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 1 } } }
      }
      const page = Number(url.searchParams.get('pagina') ?? '1')
      const one = /^\/pedidos\/(.+)$/.exec(url.pathname)
      const found = one && pedidos.find((p) => p.id === one[1])
      const status = one && !found ? 404 : 200
      const text = JSON.stringify(one ? (found ?? { erro: 'não encontrado' }) : { pedidos: url.hostname.startsWith('staging') ? pedidos.slice(0, 1) : pedidos.slice((page - 1) * 2, page * 2) })
      return {
        ok: true,
        response: { status, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 1 } }
      }
    }
  }
}

describe('aggregate no execute_dry_run', () => {
  const call = async (args: Record<string, unknown>) => {
    const server = createMcpServer({ workspaceDir: workspace(), http: api(), auth: createAuthEngine() })
    const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_dry_run', arguments: args } })) as {
      result: { content: { text: string }[]; isError: boolean }
    }
    return { isError: res.result.isError, json: JSON.parse(res.result.content[0]!.text) as Record<string, any> }
  }

  it('request: volta a conta no lugar do corpo', async () => {
    const { json } = await call({ connectorId: 'loja', environmentIds: ['homolog'], request: { endpointId: 'pedidos', aggregate: { from: 'pedidos[]', groupBy: 'status' } } })
    const r = json['results'][0]
    expect(r.aggregate).toEqual({ rows: 2, count: 2, groups: { cancelado: { count: 2 } } })
    expect(r.body).toBeUndefined()
  })

  it('request paginada: o VVPost segue as páginas até o total, e a conta é sobre todas', async () => {
    const { json } = await call({
      connectorId: 'loja',
      environmentIds: ['homolog'],
      request: { endpointId: 'posts', overrides: { query: { limit: '100' } }, aggregate: { from: 'data[]', filter: { timestamp: { gte: '2024-04-01', lt: '2024-05-01' }, text: { icontains: 'FLASK' } } } }
    })
    expect(json['results'][0].aggregate).toEqual({ responses: 3, rows: 5, matched: 2, count: 2 })
    // Começando no meio, só dali para a frente.
    const meio = await call({ connectorId: 'loja', environmentIds: ['homolog'], request: { endpointId: 'posts', overrides: { query: { offset: '3' } }, aggregate: { from: 'data[]' } } })
    expect(meio.json['results'][0].aggregate).toEqual({ rows: 2, count: 2 })
  })

  it('select numa lista paginada: as páginas seguintes entram na lista; pedida uma página, volta aquela', async () => {
    const { json } = await call({ environmentIds: ['homolog'], request: { endpointId: 'loja.posts', select: ['pagination.total', 'data[].timestamp'] } })
    const r = json['results'][0]
    expect(r.pages).toBe(3)
    expect(r.body.data).toHaveLength(5)
    expect(r.body.pagination).toEqual({ total: 5 })
    const uma = await call({ environmentIds: ['homolog'], request: { endpointId: 'loja.posts', overrides: { query: { offset: '2' } }, select: ['data[].text'] } })
    expect(uma.json['results'][0].pages).toBeUndefined()
    expect(uma.json['results'][0].body.data).toHaveLength(2)
  })

  it('lote com "<conector>.<endpoint>" nos itens: o conector vem deles', async () => {
    const { isError, json } = await call({ environmentIds: ['homolog'], requests: [{ endpointId: 'loja.pedidos', aggregate: { from: 'pedidos[]' } }, { endpointId: 'loja.pedido', overrides: { pathParams: { id: 'p1' } } }] })
    expect(isError, JSON.stringify(json)).toBe(false)
    expect(json['connectorId']).toBe('loja')
  })

  it('lote: as páginas somam numa conta só, e a página que não é lista fica de fora com o motivo', async () => {
    const { json } = await call({
      connectorId: 'loja',
      environmentIds: ['homolog'],
      data: [{ pagina: '1' }, { pagina: '2' }, { pagina: '3' }],
      requests: [{ endpointId: 'pedidos', overrides: { query: { pagina: '{{pagina}}' } }, aggregate: { from: 'pedidos[]', filter: { status: 'cancelado' }, sum: ['totalCentavos'] } }]
    })
    expect(json['aggregate']).toEqual({ responses: 3, rows: 4, matched: 3, count: 3, sum: { totalCentavos: 1950.5 } })
  })

  it('lote em dois ambientes: uma conta por ambiente', async () => {
    const { json } = await call({ connectorId: 'loja', environmentIds: ['homolog', 'staging'], requests: [{ endpointId: 'pedidos', aggregate: { from: 'pedidos[]' } }] })
    expect(json['aggregate']).toEqual({ homolog: { rows: 2, count: 2 }, staging: { rows: 1, count: 1 } })
  })

  it('resposta de erro fica fora da conta, com o motivo', async () => {
    const { json } = await call({
      connectorId: 'loja',
      environmentIds: ['homolog'],
      data: [{ id: 'p1' }, { id: 'p9' }, { id: 'p3' }],
      requests: [{ endpointId: 'pedido', overrides: { pathParams: { id: '{{id}}' } }, aggregate: { sum: ['totalCentavos'] } }]
    })
    expect(json['aggregate']).toMatchObject({ responses: 2, rows: 2, count: 2, sum: { totalCentavos: 1700 }, leftOut: 1 })
    expect(json['aggregate'].leftOutReason).toContain('status 404')
    const single = await call({ connectorId: 'loja', environmentIds: ['homolog'], request: { endpointId: 'pedido', overrides: { pathParams: { id: 'p9' } }, aggregate: {} } })
    expect(single.json['results'][0].aggregate.aggregateError).toContain('status 404')
    expect(single.json['results'][0].body).toContain('não encontrado')
  })

  it('argumento errado é INVALID_ARGUMENT antes de enviar', async () => {
    const { isError, json } = await call({ connectorId: 'loja', environmentIds: ['homolog'], request: { endpointId: 'pedidos', aggregate: { from: 1 } } })
    expect(isError).toBe(true)
    expect(JSON.stringify(json)).toContain('request.aggregate.from')
  })
})
