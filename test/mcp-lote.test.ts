import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AgentRunEvent, HttpRequestInput, HttpResult, McpActivityEvent } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { openHistoryStore } from '../src/main/history/store'

/**
 * execute_dry_run em lote: a massa roda inteira no VVPost, com o paralelismo pedido, e o agente
 * recebe um resumo (ou só as execuções que batem com o where), em vez de uma resposta por chamada.
 */

// Gerado a cada execução: nenhum valor com cara de credencial fica commitado.
const SECRET = `sk-${randomBytes(6).toString('hex')}`
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(extra: Record<string, unknown> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-lote-'))
  dirs.push(dir)
  const files: Record<string, unknown> = {
    'connectors/crm.connector.vvpost.json': {
      id: 'crm',
      name: 'CRM',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}', headers: { 'x-api-key': '{{API_KEY}}' } },
      endpoints: [
        { id: 'cliente', name: 'Cliente', method: 'GET', path: '/clientes' },
        { id: 'login', name: 'Login', method: 'POST', path: '/login' },
        { id: 'pedidos', name: 'Pedidos', method: 'GET', path: '/pedidos' }
      ]
    },
    'environments/dev.env.json': {
      id: 'dev',
      name: 'Dev',
      variables: {
        BASE_URL: { type: 'string', value: 'https://api.exemplo.com' },
        API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
      }
    },
    '.vvpost/secrets.local.json': { dev: { API_KEY: SECRET } },
    ...extra
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

/**
 * API falsa: GET /clientes?id=N devolve o cliente (múltiplos de 3 bloqueados, id acima de 8 é 422),
 * o login devolve um token e /pedidos só responde com ele. Conta quantas estão em voo ao mesmo tempo.
 */
function fakeApi(delayMs = 0) {
  const sent: HttpRequestInput[] = []
  let inFlight = 0
  let maxInFlight = 0
  const ok = (status: number, body: unknown): HttpResult => {
    const text = JSON.stringify(body)
    return {
      ok: true,
      response: { status, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 5 } }
    }
  }
  return {
    sent,
    get maxInFlight() {
      return maxInFlight
    },
    cancel() {},
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      try {
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
        const url = new URL(input.url)
        if (url.pathname === '/login') return ok(200, { token: 'tk-123' })
        if (url.pathname === '/pedidos') {
          const auth = input.headers.find((h) => h.name.toLowerCase() === 'authorization')?.value
          return auth === 'Bearer tk-123' ? ok(200, { total: 2 }) : ok(401, { erro: 'sem token' })
        }
        const id = Number(url.searchParams.get('id'))
        if (id > 8) return ok(422, { erro: 'cliente inválido', chave: SECRET })
        return ok(200, { id, nome: `Cliente ${id}`, status: id % 3 === 0 ? 'bloqueado' : 'ativo', historico: 'x'.repeat(2000), chave: SECRET })
      } finally {
        inFlight--
      }
    }
  }
}

async function call(server: McpServer, args: Record<string, unknown>) {
  const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_dry_run', arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = res.result.content[0]!.text
  return { isError: res.result.isError, text, data: JSON.parse(text) }
}

const massa = (n: number) => Array.from({ length: n }, (_, i) => ({ cid: String(i + 1) }))
const porId = { endpointId: 'cliente', overrides: { query: { id: '{{cid}}' } } }

describe('execute_dry_run em lote', () => {
  it('a massa roda inteira e só volta o que bate com o where, com os campos do select', async () => {
    const http = fakeApi()
    const server = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine() })
    const { isError, text, data } = await call(server, {
      connectorId: 'crm',
      environmentIds: ['dev'],
      request: { ...porId, select: ['id', 'status'] },
      data: massa(8),
      where: [{ target: 'body.status', operator: 'equals', expected: 'bloqueado' }]
    })
    expect(isError, text).toBe(false)
    expect(http.sent).toHaveLength(8)
    expect(data).toMatchObject({ mode: 'batch', executions: 8, iterations: 8, totals: { passed: 8, failed: 0, error: 0 }, status: { '200': 8 }, matched: 2 })
    expect(data.rows.map((r: { iteration: number; values: unknown }) => [r.iteration, r.values])).toEqual([
      [3, { id: 3, status: 'bloqueado' }],
      [6, { id: 6, status: 'bloqueado' }]
    ])
    expect(data.latencyMs).toEqual({ n: 8, p50: 5, p95: 5, max: 5 })
    // Nem o corpo inteiro nem o segredo que a API devolveu.
    expect(text).not.toContain('xxxxxxxxxx')
    expect(text).not.toContain(SECRET)
  })

  it('várias requisições numa chamada, com falhas agrupadas pela mensagem e o começo do corpo mascarado', async () => {
    const http = fakeApi()
    const server = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine() })
    const { data, text } = await call(server, {
      connectorId: 'crm',
      environmentIds: ['dev'],
      requests: [5, 9, 10, 2].map((id) => ({ id: `c${id}`, endpointId: 'cliente', overrides: { query: { id: String(id) } }, assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }))
    })
    expect(data.totals).toEqual({ passed: 2, failed: 2, error: 0 })
    // Relatórios de execução: as asserções contadas (o resumo por ambiente só com mais de um).
    expect(data.assertions).toEqual({ passed: 2, failed: 2 })
    expect(data.byEnvironment).toBeUndefined()
    expect(data.status).toEqual({ '200': 2, '422': 2 })
    // Um grupo por item (c9 e c10), cada um com o motivo e o corpo de exemplo sem o segredo.
    expect(data.failures.map((f: { item: string }) => f.item)).toEqual(['c9', 'c10'])
    expect(data.failures[0]).toMatchObject({ outcome: 'failed', status: 422, count: 1 })
    expect(data.failures[0].body).toContain('cliente inválido')
    expect(data.rows).toBeUndefined()
    expect(text).not.toContain(SECRET)

    const failed = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: { ...porId, assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }, data: massa(10), where: [{ target: 'status', operator: 'equals', expected: 422 }] })
    // A mesma falha em duas linhas da massa vira um grupo, com as iterações.
    expect(failed.data.failures).toHaveLength(1)
    expect(failed.data.failures[0]).toMatchObject({ count: 2, iterations: [9, 10] })
    expect(failed.data.rows.map((r: { iteration: number; outcome: string }) => `${r.iteration}:${r.outcome}`)).toEqual(['9:failed', '10:failed'])
  })

  it('com mais de um ambiente, os totais de cada um (byEnvironment) e as asserções', async () => {
    const hml = { id: 'hml', name: 'Hml', variables: { BASE_URL: { type: 'string', value: 'https://hml.exemplo.com' }, API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } }
    const server = createMcpServer({ workspaceDir: workspace({ 'environments/hml.env.json': hml, '.vvpost/secrets.local.json': { dev: { API_KEY: SECRET }, hml: { API_KEY: SECRET } } }), http: fakeApi(), auth: createAuthEngine() })
    const { data } = await call(server, {
      connectorId: 'crm',
      environmentIds: ['dev', 'hml'],
      requests: [2, 9].map((id) => ({ id: `c${id}`, endpointId: 'cliente', overrides: { query: { id: String(id) } }, assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }))
    })
    expect(data.byEnvironment).toEqual({ dev: { passed: 1, failed: 1, error: 0 }, hml: { passed: 1, failed: 1, error: 0 } })
    expect(data.assertions).toEqual({ passed: 2, failed: 2 })
  })

  it('concurrency limita as requisições em voo; stopOnFailure para no primeiro que não passa', async () => {
    const slow = fakeApi(15)
    const server = createMcpServer({ workspaceDir: workspace(), http: slow, auth: createAuthEngine() })
    await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: massa(8), concurrency: 2 })
    expect(slow.maxInFlight).toBe(2)
    const wide = fakeApi(15)
    const server2 = createMcpServer({ workspaceDir: workspace(), http: wide, auth: createAuthEngine() })
    await call(server2, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: massa(8), concurrency: 8 })
    expect(wide.maxInFlight).toBeGreaterThan(2)

    const http = fakeApi()
    const server3 = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine() })
    const { data } = await call(server3, {
      connectorId: 'crm',
      environmentIds: ['dev'],
      request: { ...porId, assertions: [{ target: 'body.status', operator: 'equals', expected: 'ativo' }] },
      data: massa(8),
      concurrency: 1,
      stopOnFailure: true
    })
    expect(http.sent).toHaveLength(3)
    expect(data).toMatchObject({ executions: 3, skipped: 5, stoppedOnFailure: true, totals: { passed: 2, failed: 1 } })
  })

  it('capture e dependsOn entre os itens do lote: o login antes, o token no seguinte', async () => {
    const http = fakeApi()
    const server = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine() })
    const { data, text } = await call(server, {
      connectorId: 'crm',
      environmentIds: ['dev'],
      where: [{ target: 'status', operator: 'equals', expected: 200 }],
      requests: [
        { id: 'pedidos', endpointId: 'pedidos', dependsOn: ['login'], overrides: { headers: { authorization: 'Bearer {{$capture.token}}' } }, assertions: [{ target: 'status', operator: 'equals', expected: 200 }], select: ['total'] },
        { id: 'login', endpointId: 'login', capture: { token: 'body.token' } }
      ]
    })
    expect(data.totals, text).toEqual({ passed: 2, failed: 0, error: 0 })
    expect(http.sent.map((s) => new URL(s.url).pathname)).toEqual(['/login', '/pedidos'])
    expect(data.rows.find((r: { item: string }) => r.item === 'pedidos').values).toEqual({ total: 2 })
  })

  it('sem where, os itens com select voltam com os campos escolhidos: sondar vários endpoints numa chamada', async () => {
    const http = fakeApi()
    const server = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine() })
    const { data, text } = await call(server, {
      connectorId: 'crm',
      environmentIds: ['dev'],
      requests: [
        { id: 'um', ...porId, overrides: { query: { id: '1' } }, select: ['nome', 'status'] },
        { id: 'invalido', ...porId, overrides: { query: { id: '9' } }, select: ['erro'] },
        { id: 'sem-select', endpointId: 'login' }
      ]
    })
    expect(data.rows.map((r: { item: string; status: number; values: unknown }) => [r.item, r.status, r.values]), text).toEqual([
      ['um', 200, { nome: 'Cliente 1', status: 'ativo' }],
      ['invalido', 422, { erro: 'cliente inválido' }]
    ])
    expect(data.matched).toBeUndefined()
    expect(text).not.toContain(SECRET)
  })

  it('cenários: o que passou volta numa linha, o detalhe só das falhas (ou de tudo com detail)', async () => {
    const http = fakeApi()
    const status = (expected: number) => [{ target: 'status', operator: 'equals', expected }]
    const dir = workspace({
      'connectors/crm.connector.vvpost.json': {
        id: 'crm',
        name: 'CRM',
        version: '1.0.0',
        config: { baseUrl: '{{BASE_URL}}', headers: { 'x-api-key': '{{API_KEY}}' } },
        endpoints: [
          {
            id: 'cliente',
            name: 'Cliente',
            method: 'GET',
            path: '/clientes',
            scenarios: [
              { id: 'ok', name: 'ok', overrides: { query: { id: '1' } }, assertions: status(200) },
              { id: 'errado', name: 'errado', overrides: { query: { id: '9' } }, assertions: status(200) }
            ]
          }
        ]
      }
    })
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const { data, text } = await call(server, { connectorId: 'crm', environmentIds: ['dev'] })
    expect(data.totals, text).toEqual({ passed: 1, failed: 1, error: 0 })
    expect(data.results.find((r: { scenarioId: string }) => r.scenarioId === 'ok')).toEqual({ endpointId: 'cliente', scenarioId: 'ok', outcome: 'passed', status: 200 })
    expect(data.results.find((r: { scenarioId: string }) => r.scenarioId === 'errado')).toMatchObject({ outcome: 'failed', status: 422, assertions: [{ passed: false }] })
    const full = await call(server, { connectorId: 'crm', environmentIds: ['dev'], detail: true })
    expect(full.data.results.find((r: { scenarioId: string }) => r.scenarioId === 'ok')).toMatchObject({ assertions: [{ passed: true }] })
    expect(full.text).not.toContain(SECRET)
  })

  it('cenários: a falha traz só as asserções que falharam; detail por chave; de novo, o que seguiu passando não volta', async () => {
    const http = fakeApi()
    const dir = workspace({
      'connectors/crm.connector.vvpost.json': {
        id: 'crm',
        name: 'CRM',
        version: '1.0.0',
        config: { baseUrl: '{{BASE_URL}}', headers: { 'x-api-key': '{{API_KEY}}' } },
        endpoints: [
          {
            id: 'cliente',
            name: 'Cliente',
            method: 'GET',
            path: '/clientes',
            scenarios: [
              { id: 'ok', name: 'ok', overrides: { query: { id: '1' } }, assertions: [{ target: 'status', operator: 'equals', expected: 200 }] },
              {
                id: 'errado',
                name: 'errado',
                overrides: { query: { id: '9' } },
                assertions: [
                  { target: 'status', operator: 'exists' },
                  { target: 'status', operator: 'equals', expected: 200 }
                ]
              }
            ]
          }
        ]
      }
    })
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const first = await call(server, { connectorId: 'crm', environmentIds: ['dev'] })
    const errado = first.data.results.find((r: { scenarioId: string }) => r.scenarioId === 'errado')
    expect(errado.assertions, first.text).toEqual([expect.objectContaining({ operator: 'equals', passed: false })])
    expect(errado).not.toHaveProperty('responseHeaders')
    expect(errado).not.toHaveProperty('auth')
    // Pedido por chave: a falha vem inteira, com a asserção que passou.
    const one = await call(server, { connectorId: 'crm', environmentIds: ['dev'], detail: ['cliente/errado'] })
    expect(one.data.results.find((r: { scenarioId: string }) => r.scenarioId === 'errado').assertions).toHaveLength(2)
    // Rodando de novo: o "ok" seguiu passando e não é listado, só contado.
    const again = await call(server, { connectorId: 'crm', environmentIds: ['dev'] })
    expect(again.data.unchangedPassed).toBe(1)
    expect(again.data.results.map((r: { scenarioId: string }) => r.scenarioId)).toEqual(['errado'])
    expect(again.text).not.toContain(SECRET)
  })

  it('cenário com massa: uma linha por cenário com a contagem e só as linhas que divergem', async () => {
    const http = fakeApi()
    const dir = workspace()
    const file = join(dir, 'connectors/crm.connector.vvpost.json')
    const crm = JSON.parse(readFileSync(file, 'utf8'))
    crm.endpoints[0].scenarios = [
      {
        id: 'por-id',
        name: 'Status por id',
        data: Array.from({ length: 10 }, (_, i) => ({ cid: i + 1, esperado: i + 1 > 8 ? 422 : 200 })).map((r) => (r.cid === 4 ? { ...r, esperado: 201 } : r)),
        overrides: { query: { id: '{{cid}}' } },
        assertions: [{ target: 'status', operator: 'equals', expected: '{{esperado}}' }]
      }
    ]
    writeFileSync(file, JSON.stringify(crm))
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const { data, text } = await call(server, { connectorId: 'crm', environmentIds: ['dev'] })
    expect(data.results, text).toEqual([])
    expect(data.tables).toEqual([{ endpointId: 'cliente', scenarioId: 'por-id', rows: 10, passed: 9, diverging: [{ row: 4, status: 200, failed: ['esperado 201, recebido 200'] }] }])
    expect(text).not.toContain(SECRET)
  })

  it('a massa num arquivo do projeto: cada linha que bate volta com os valores dela', async () => {
    const http = fakeApi()
    const dir = workspace({ 'massa/clientes.csv': 'cid;apelido\n3;tres\n4;quatro\n6;seis\n' })
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const { data, text } = await call(server, {
      connectorId: 'crm',
      environmentIds: ['dev'],
      request: porId,
      data: 'massa/clientes.csv',
      where: [{ target: 'body.status', operator: 'equals', expected: 'bloqueado' }]
    })
    expect(data.rows.map((r: { data: Record<string, string> }) => r.data.apelido), text).toEqual(['tres', 'seis'])
    const outside = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: '../fora.csv' })
    expect(outside.isError).toBe(true)
    expect(outside.data.error ?? outside.text).toContain('fora do projeto')
  })

  it('a massa não troca variável do ambiente nem cita segredo; o teto de requisições vale para o lote inteiro', async () => {
    const http = fakeApi()
    const server = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine() })
    const shadow = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: [{ cid: '1', BASE_URL: 'https://outro.exemplo' }] })
    expect(shadow.isError).toBe(true)
    expect(shadow.text).toContain('BASE_URL')
    const secret = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: [{ cid: '{{API_KEY}}' }] })
    expect(secret.isError).toBe(true)
    expect(secret.text).toContain('segredo')
    const big = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: massa(201) })
    expect(big.isError).toBe(true)
    expect(big.text).toContain('201 execuções')
    expect(http.sent).toEqual([])

    const wrong = await call(server, { connectorId: 'crm', environmentIds: ['dev'], requests: [{ endpointId: 'cliente', body: {} }] })
    expect(wrong.isError).toBe(true)
    expect(wrong.text).toContain('INVALID_ARGS')
    const onlyBatch = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: { ...porId, capture: { x: 'body.id' } }, data: massa(1) })
    expect(onlyBatch.text).toContain('são dos itens de requests')
    const badWhere = await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, where: [{ status: 200 }] })
    expect(badWhere.isError).toBe(true)

    const plan = await call(server, { connectorId: 'crm', environmentIds: ['dev'], requests: [porId, { endpointId: 'login' }], data: massa(5), plan: true })
    expect(plan.data).toMatchObject({ mode: 'plan', executions: 10, iterations: 5 })
    expect(http.sent).toEqual([])
  })

  it('o lote entra no Histórico como execução do agente e não vai para a matriz de Testes', async () => {
    const base = mkdtempSync(join(tmpdir(), 'vvpost-lote-hist-'))
    dirs.push(base)
    const store = await openHistoryStore(join(base, 'vvpost.db'))
    try {
      const events: McpActivityEvent[] = []
      const server = createMcpServer({
        workspaceDir: workspace(),
        http: fakeApi(),
        auth: createAuthEngine(),
        activity: (e) => events.push(e),
        history: { save: (run, options) => store.addRun(run, options) }
      })
      await call(server, { connectorId: 'crm', environmentIds: ['dev'], request: porId, data: massa(4) })
      const runs = events.filter((e) => e.phase === 'run').map((e) => e.run!)
      const start = runs.find((r) => r.type === 'scenariosStart') as Extract<AgentRunEvent, { type: 'scenariosStart' }>
      const end = runs.find((r) => r.type === 'scenarios') as Extract<AgentRunEvent, { type: 'scenarios' }>
      expect(start.batch).toBe(true)
      expect(end.batch).toBe(true)
      const [entry] = await store.list({ agent: true })
      expect(entry).toMatchObject({ source: 'scenarios', connectorId: 'crm', title: 'Lote do agente em crm (4 execuções)', agent: { tool: 'execute_dry_run' } })
      expect(end.historyId).toBe(entry!.id)
      expect(JSON.stringify(await store.get(entry!.id))).not.toContain(SECRET)
    } finally {
      await store.close()
    }
  })
})
