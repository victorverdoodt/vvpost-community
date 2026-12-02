import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Scenario } from '@vvpost/schemas'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createRequestGuard } from '@vvpost/core/policy/request-policy'
import { retryWaitMs, runScenarios } from '@vvpost/core/scenarios/run'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { openHistoryStore } from '../src/main/history/store'

/**
 * Isolamento do lote (execute_dry_run com massa, vários ambientes e paralelismo): o token de um
 * ambiente ou de uma linha nunca vai para outro, a renovação depois de um 401 é uma só, a
 * concorrência é por ambiente, 429 espera e repete, o prazo e o cancelamento param o que falta, e
 * dois lotes ao mesmo tempo não misturam resultados.
 */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const login = (user: string) => ({
  type: 'login',
  request: { url: '/login', json: { user } },
  token: 'body.token',
  inject: { name: 'Authorization', value: 'Bearer {{$token}}' }
})

function workspace(auth: unknown = login('{{USUARIO}}')): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-lote-iso-'))
  dirs.push(dir)
  const env = (id: string, user: string) => ({
    id,
    name: id.toUpperCase(),
    variables: { BASE_URL: { type: 'string', value: `https://${id}.exemplo.com` }, USUARIO: { type: 'string', value: user } }
  })
  const files: Record<string, unknown> = {
    'connectors/api.connector.vvpost.json': {
      id: 'api',
      name: 'API',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}', auth },
      endpoints: [
        { id: 'dados', name: 'Dados', method: 'GET', path: '/dados' },
        { id: 'criar', name: 'Criar', method: 'POST', path: '/itens' },
        { id: 'ler', name: 'Ler', method: 'GET', path: '/itens' }
      ]
    },
    'environments/a.env.json': env('a', 'ana'),
    'environments/b.env.json': env('b', 'bia'),
    'environments/c.env.json': env('c', 'caio')
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const json = (status: number, body: unknown, headers: { name: string; value: string }[] = []): HttpResult => {
  const text = JSON.stringify(body)
  return {
    ok: true,
    response: { status, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }, ...headers], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } }
  }
}

/**
 * API falsa em três hosts (um por ambiente). O login devolve um token com o usuário e um número;
 * /dados responde quem ele reconheceu pelo token; /itens cria e lê pelo id. Conta logins e quantas
 * requisições estão em voo, no total e por host.
 */
function fakeApi(o: { delayMs?: number | ((input: HttpRequestInput) => number); reject?: (token: string) => boolean; status?: (input: HttpRequestInput, n: number) => HttpResult | undefined } = {}) {
  const sent: HttpRequestInput[] = []
  const logins: string[] = []
  let issued = 0
  let total = 0
  let maxTotal = 0
  const byHost = new Map<string, { now: number; max: number }>()
  const canceled = new Set<string>()
  const waiters = new Map<string, () => void>()
  return {
    sent,
    logins,
    get maxTotal() {
      return maxTotal
    },
    maxOf: (host: string) => byHost.get(host)?.max ?? 0,
    cancel(id: string) {
      canceled.add(id)
      waiters.get(id)?.()
    },
    async send(input: HttpRequestInput): Promise<HttpResult> {
      const url = new URL(input.url)
      if (url.pathname === '/login') {
        const user = (JSON.parse(input.body ?? '{}') as { user: string }).user
        logins.push(`${url.hostname}:${user}`)
        await new Promise((r) => setTimeout(r, 5))
        return json(200, { token: `tk-${user}-${++issued}` })
      }
      sent.push(input)
      const n = sent.filter((s) => s.id === input.id).length
      const host = byHost.get(url.hostname) ?? { now: 0, max: 0 }
      byHost.set(url.hostname, host)
      host.now++
      host.max = Math.max(host.max, host.now)
      maxTotal = Math.max(maxTotal, ++total)
      try {
        const delay = typeof o.delayMs === 'function' ? o.delayMs(input) : o.delayMs
        if (delay) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, delay)
            waiters.set(input.id, () => {
              clearTimeout(timer)
              resolve()
            })
          })
        }
        if (canceled.has(input.id)) return { ok: false, error: { code: 'ABORTED', message: 'cancelada' }, timings: { ttfbMs: 0, downloadMs: 0, totalMs: 0 } } as HttpResult
        const auth = input.headers.find((h) => h.name.toLowerCase() === 'authorization')?.value ?? ''
        const token = auth.replace(/^Bearer /, '')
        if (o.reject?.(token)) return json(401, { erro: 'token recusado' })
        const forced = o.status?.(input, n)
        if (forced) return forced
        if (url.pathname === '/itens' && input.method === 'POST') return json(201, { id: `${url.hostname}-${(JSON.parse(input.body ?? '{}') as { linha: string }).linha}` })
        if (url.pathname === '/itens') return json(200, { id: url.searchParams.get('id') })
        return json(200, { host: url.hostname, token, linha: url.searchParams.get('linha') })
      } finally {
        host.now--
        total--
      }
    }
  }
}

type Api = ReturnType<typeof fakeApi>

async function call(server: McpServer, args: Record<string, unknown>) {
  const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_dry_run', arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = res.result.content[0]!.text
  return { isError: res.result.isError, text, data: JSON.parse(text) }
}

const server = (dir: string, http: Api) => createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
const tokenOf = (s: HttpRequestInput) => s.headers.find((h) => h.name.toLowerCase() === 'authorization')?.value ?? ''
const linhas = (n: number) => Array.from({ length: n }, (_, i) => ({ linha: String(i + 1) }))
const porLinha = { endpointId: 'dados', overrides: { query: { linha: '{{linha}}' } } }

describe('isolamento do lote', () => {
  it('três ambientes em paralelo: cada um com o próprio token, um login por ambiente', async () => {
    const http = fakeApi({ delayMs: 5 })
    const { data, text } = await call(server(workspace(), http), { connectorId: 'api', environmentIds: ['a', 'b', 'c'], request: porLinha, data: linhas(10), concurrency: 4 })
    expect(data.totals, text).toEqual({ passed: 30, failed: 0, error: 0 })
    // Pedidos simultâneos do mesmo ambiente dividem um login; ambientes diferentes, nunca.
    expect(http.logins.sort()).toEqual(['a.exemplo.com:ana', 'b.exemplo.com:bia', 'c.exemplo.com:caio'])
    for (const s of http.sent) {
      const env = s.environmentId!
      expect(new URL(s.url).hostname).toBe(`${env}.exemplo.com`)
      expect(tokenOf(s)).toMatch(new RegExp(`^Bearer tk-${{ a: 'ana', b: 'bia', c: 'caio' }[env]}-`))
    }
  })

  it('login com uma coluna da massa: um token por usuário, nunca o da linha que logou primeiro', async () => {
    const http = fakeApi({ delayMs: 5 })
    const dir = workspace(login('{{usuario}}'))
    const massa = [{ usuario: 'u1', linha: '1' }, { usuario: 'u2', linha: '2' }, { usuario: 'u1', linha: '3' }, { usuario: 'u3', linha: '4' }]
    const { data, text } = await call(server(dir, http), { connectorId: 'api', environmentIds: ['a'], request: porLinha, data: massa, concurrency: 4 })
    expect(data.totals, text).toEqual({ passed: 4, failed: 0, error: 0 })
    expect(http.logins.sort()).toEqual(['a.exemplo.com:u1', 'a.exemplo.com:u2', 'a.exemplo.com:u3'])
    for (const s of http.sent) {
      const row = massa.find((m) => m.linha === new URL(s.url).searchParams.get('linha'))!
      expect(tokenOf(s)).toMatch(new RegExp(`^Bearer tk-${row.usuario}-`))
    }
  })

  it('o token recusado com 401 é renovado uma vez para todas as requisições em voo', async () => {
    let revoked: string | undefined
    // Os 401 chegam em momentos diferentes: os últimos depois de a primeira renovação terminar.
    const http = fakeApi({ delayMs: (input) => 10 + 25 * Number(new URL(input.url).searchParams.get('linha') ?? 0), reject: (token) => token === revoked })
    const mcp = server(workspace(), http)
    await call(mcp, { connectorId: 'api', environmentIds: ['a'], request: porLinha, data: linhas(1) })
    expect(http.logins).toHaveLength(1)
    revoked = tokenOf(http.sent[0]!).replace(/^Bearer /, '')
    const { data, text } = await call(mcp, { connectorId: 'api', environmentIds: ['a'], request: porLinha, data: linhas(8), concurrency: 4 })
    expect(data.totals, text).toEqual({ passed: 8, failed: 0, error: 0 })
    // Quatro em voo levaram 401 com o token velho, em momentos diferentes; só a primeira busca outro, as outras usam o novo.
    expect(http.logins).toHaveLength(2)
  })

  it('a concorrência vale por ambiente: um ambiente não entra na fila do outro', async () => {
    const http = fakeApi({ delayMs: 25 })
    await call(server(workspace(), http), { connectorId: 'api', environmentIds: ['a', 'b', 'c'], request: porLinha, data: linhas(6), concurrency: 2 })
    for (const env of ['a', 'b', 'c']) expect(http.maxOf(`${env}.exemplo.com`), env).toBe(2)
    expect(http.maxTotal).toBeGreaterThan(2)
  })

  it('o guard do MCP limita por ambiente com concurrencyPerEnvironment', async () => {
    const guard = createRequestGuard({ actor: 'teste', maxConcurrent: 1, concurrencyPerEnvironment: true })
    const a1 = await guard.admit({ method: 'GET', url: 'https://a.exemplo.com', environmentId: 'a' })
    const b1 = await guard.admit({ method: 'GET', url: 'https://b.exemplo.com', environmentId: 'b' })
    expect(a1.ok && b1.ok).toBe(true)
    let a2Admitted = false
    const a2 = guard.admit({ method: 'GET', url: 'https://a.exemplo.com', environmentId: 'a' }).then((d) => ((a2Admitted = true), d))
    await new Promise((r) => setTimeout(r, 10))
    expect(a2Admitted).toBe(false)
    if (a1.ok) a1.release()
    expect((await a2).ok).toBe(true)
  })

  it('429 espera o Retry-After e repete; quem nunca sai do 429 volta com as tentativas', async () => {
    const http = fakeApi({
      status: (input, n) => {
        const linha = new URL(input.url).searchParams.get('linha')
        if (linha === '2' && n <= 2) return json(429, { erro: 'devagar' }, [{ name: 'Retry-After', value: '0' }])
        if (linha === '3') return json(429, { erro: 'devagar' }, [{ name: 'Retry-After', value: '0' }])
        return undefined
      }
    })
    const ok = [{ target: 'status', operator: 'equals', expected: 200 }]
    const { data, text } = await call(server(workspace(), http), { connectorId: 'api', environmentIds: ['a'], request: { ...porLinha, assertions: ok }, data: linhas(3) })
    expect(data.totals, text).toEqual({ passed: 2, failed: 1, error: 0 })
    // Linha 2: duas repetições e passou; linha 3: as três repetições e continua 429.
    expect(data.retried).toBe(5)
    expect(data.failures[0]).toMatchObject({ status: 429, iterations: [3] })
    expect(http.sent.filter((s) => new URL(s.url).searchParams.get('linha') === '3')).toHaveLength(4)
  })

  it('Retry-After em segundos ou data, recuo sem ele, sempre com teto; outros status não repetem', () => {
    const r = (status: number, retryAfter?: string) => json(status, {}, retryAfter ? [{ name: 'Retry-After', value: retryAfter }] : [])
    const now = Date.parse('2026-12-02T12:00:00Z')
    expect(retryWaitMs(r(429, '2'), 0, 30_000, now)).toBe(2000)
    expect(retryWaitMs(r(429, 'Wed, 02 Dec 2026 12:00:05 GMT'), 0, 30_000, now)).toBe(5000)
    expect(retryWaitMs(r(429, '120'), 0, 30_000, now)).toBe(30_000)
    expect(retryWaitMs(r(429), 2, 30_000, now)).toBeGreaterThanOrEqual(2000)
    expect(retryWaitMs(r(503, '1'), 0, 30_000, now)).toBe(1000)
    expect(retryWaitMs(r(503), 0, 30_000, now)).toBeUndefined()
    expect(retryWaitMs(r(500, '1'), 0, 30_000, now)).toBeUndefined()
  })

  it('prazo do lote e cancelamento: o que está em voo para, o que falta não roda', async () => {
    const dir = workspace({ type: 'bearer', token: 'fixo' })
    const ws = await loadWorkspace(dir)
    const adhoc = [{ endpointId: 'dados', scenario: { id: 'x', name: 'X', overrides: { query: { linha: '{{linha}}' } }, assertions: [] as unknown as Scenario['assertions'] } }]
    const data = { rows: linhas(20) }
    const slow = fakeApi({ delayMs: 40 })
    const late = await runScenarios(
      { runId: 'prazo', connectorId: 'api', environmentIds: ['a'], scenarioKeys: ['dados/x'], data },
      { workspace: ws, auth: createAuthEngine(), http: slow, adhoc, concurrency: 2, deadlineMs: 100 }
    )
    expect(late.timedOut).toBe(true)
    expect(late.canceled).toBe(true)
    expect(late.results.length).toBeLessThan(20)
    expect(slow.sent.length).toBeLessThan(20)
    expect(late.results.some((r) => r.error?.code === 'ABORTED')).toBe(true)

    const stop = new AbortController()
    const other = fakeApi({ delayMs: 40 })
    const running = runScenarios(
      { runId: 'cancelado', connectorId: 'api', environmentIds: ['a'], scenarioKeys: ['dados/x'], data },
      { workspace: ws, auth: createAuthEngine(), http: other, adhoc, concurrency: 2, signal: stop.signal }
    )
    setTimeout(() => stop.abort(), 60)
    const canceled = await running
    expect(canceled.canceled).toBe(true)
    expect(canceled.timedOut).toBeUndefined()
    expect(other.sent.length).toBeLessThan(20)
  })

  it('o capture fica na mesma linha e no mesmo ambiente, e dois lotes ao mesmo tempo não se misturam', async () => {
    const http = fakeApi({ delayMs: 3 })
    const base = mkdtempSync(join(tmpdir(), 'vvpost-lote-iso-hist-'))
    dirs.push(base)
    const store = await openHistoryStore(join(base, 'vvpost.db'))
    try {
      const mcp = createMcpServer({ workspaceDir: workspace(), http, auth: createAuthEngine(), history: { save: (run, options) => store.addRun(run, options) } })
      const encadeado = (envs: string[], n: number) =>
        call(mcp, {
          connectorId: 'api',
          environmentIds: envs,
          data: linhas(n),
          concurrency: 3,
          where: [{ target: 'status', operator: 'equals', expected: 200 }],
          requests: [
            { id: 'criar', endpointId: 'criar', overrides: { body: { linha: '{{linha}}' } }, capture: { id: 'body.id' } },
            { id: 'ler', endpointId: 'ler', dependsOn: ['criar'], overrides: { query: { id: '{{$capture.id}}' } }, select: ['id'] }
          ]
        })
      const [ab, c] = await Promise.all([encadeado(['a', 'b'], 5), encadeado(['c'], 4)])
      expect(ab.data.executions, ab.text).toBe(20)
      expect(c.data.executions, c.text).toBe(8)
      // Cada leitura recebeu o id criado na mesma linha e no mesmo ambiente.
      for (const row of ab.data.rows) expect(row.values.id).toBe(`${row.environmentId}.exemplo.com-${row.iteration}`)
      expect(c.data.rows.map((r: { values: { id: string } }) => r.values.id).sort()).toEqual(['c.exemplo.com-1', 'c.exemplo.com-2', 'c.exemplo.com-3', 'c.exemplo.com-4'])
      for (const s of http.sent.filter((x) => new URL(x.url).pathname === '/itens' && x.method === 'GET')) {
        expect(new URL(s.url).searchParams.get('id')).toMatch(new RegExp(`^${s.environmentId}\\.exemplo\\.com-`))
      }
      // Uma entrada de histórico por lote, cada uma com as próprias execuções.
      const runs = await store.list({ agent: true })
      expect(runs.map((r) => r.title).sort()).toEqual(['Lote do agente em api (20 execuções)', 'Lote do agente em api (8 execuções)'])
    } finally {
      await store.close()
    }
  })

  it('o token capturado encadeia o lote sem aparecer na resposta, no histórico nem num erro', async () => {
    const SESSION = `sess-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
    const http = fakeApi({
      status: (input) => {
        const path = new URL(input.url).pathname
        if (path === '/itens' && input.method === 'POST') return json(201, { accessToken: SESSION, id: 'novo-1' })
        if (path === '/dados') {
          const auth = input.headers.find((h) => h.name.toLowerCase() === 'x-sessao')?.value
          // Ecoa a sessão no corpo e no erro, como uma API mal-comportada.
          return auth === SESSION ? json(200, { ok: true, sessao: auth }) : json(403, { erro: `sessão inválida: ${auth}` })
        }
        return undefined
      }
    })
    const base = mkdtempSync(join(tmpdir(), 'vvpost-lote-iso-cap-'))
    dirs.push(base)
    const store = await openHistoryStore(join(base, 'vvpost.db'))
    try {
      const mcp = createMcpServer({ workspaceDir: workspace({ type: 'bearer', token: 'fixo' }), http, auth: createAuthEngine(), history: { save: (run, options) => store.addRun(run, options) } })
      const { data, text } = await call(mcp, {
        connectorId: 'api',
        environmentIds: ['a'],
        where: [{ target: 'status', operator: 'exists' }],
        requests: [
          { id: 'abrir', endpointId: 'criar', capture: { token: 'body.accessToken', id: 'body.id' }, select: ['accessToken', 'id'] },
          { id: 'usar', endpointId: 'dados', dependsOn: ['abrir'], overrides: { headers: { 'x-sessao': '{{$capture.token}}' } }, select: ['ok', 'sessao'], assertions: [{ target: 'body.ok', operator: 'equals', expected: true }] },
          { id: 'errado', endpointId: 'dados', dependsOn: ['abrir'], overrides: { headers: { 'x-sessao': '{{$capture.token}}-x' } }, assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }
        ]
      })
      // O encadeamento funcionou: a API recebeu a sessão capturada.
      expect(http.sent.find((s) => s.headers.some((h) => h.name === 'x-sessao' && h.value === SESSION))).toBeTruthy()
      expect(data.totals, text).toEqual({ passed: 2, failed: 1, error: 0 })
      // O id capturado continua visível; a sessão não aparece em lugar nenhum.
      expect(data.rows.find((r: { item: string }) => r.item === 'abrir').values.id).toBe('novo-1')
      expect(text).not.toContain(SESSION)
      for (const run of await store.list({ agent: true })) expect(JSON.stringify(await store.get(run.id))).not.toContain(SESSION)
    } finally {
      await store.close()
    }
  })

  it('stopOnFailure não inicia novas, deixa as em voo terminarem e diferencia de cancelamento', async () => {
    const http = fakeApi({
      delayMs: (input) => (new URL(input.url).searchParams.get('linha') === '1' ? 5 : 40),
      status: (input) => (new URL(input.url).searchParams.get('linha') === '1' ? json(500, {}) : undefined)
    })
    const ok = [{ target: 'status', operator: 'equals', expected: 200 }]
    const { data, text } = await call(server(workspace(), http), { connectorId: 'api', environmentIds: ['a'], request: { ...porLinha, assertions: ok }, data: linhas(12), concurrency: 4, stopOnFailure: true })
    // A linha 1 falhou com as linhas 2 a 4 em voo: elas terminam (passam), nenhuma nova começa.
    expect(data, text).toMatchObject({ executions: 4, stoppedOnFailure: true, skipped: 8, totals: { passed: 3, failed: 1, error: 0 } })
    expect(data.aborted).toBeUndefined()
    expect(data.canceled).toBeUndefined()
    expect(http.sent).toHaveLength(4)
  })

  it('limites: arquivo da massa grande demais é recusado; o where devolve no máximo 100 linhas', async () => {
    const dir = workspace({ type: 'bearer', token: 'fixo' })
    writeFileSync(join(dir, 'grande.csv'), `linha\n${'1\n'.repeat(3 * 1024 * 1024)}`)
    const http = fakeApi()
    // A taxa padrão do MCP (60 por minuto) deixaria 120 execuções com mais de um minuto.
    const mcp = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), limits: { rate: { requests: 1000, perMs: 60_000 }, maxConcurrent: 8, maxTimeoutMs: 60_000, throttle: true } })
    const big = await call(mcp, { connectorId: 'api', environmentIds: ['a'], request: porLinha, data: 'grande.csv' })
    expect(big.isError).toBe(true)
    expect(big.text).toContain('o máximo é 5 MB')
    const many = await call(mcp, { connectorId: 'api', environmentIds: ['a'], request: { ...porLinha, select: ['linha'] }, data: linhas(120), concurrency: 8, where: [{ target: 'status', operator: 'equals', expected: 200 }] })
    expect(many.data).toMatchObject({ executions: 120, matched: 120, moreRows: 20 })
    expect(many.data.rows).toHaveLength(100)
  })
})
