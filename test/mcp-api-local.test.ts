import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

/**
 * O teste unitário não passa pelo servidor HTTP (header duplicado, status trocado). Quando o contrato
 * de um conector do próprio repositório muda, o review pede os cenários contra a API local, e o
 * execute_dry_run aceita o baseUrl dela, só de localhost.
 */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

function write(dir: string, files: Record<string, unknown>) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
}

function repo(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'vvpost-local-'))
  dirs.push(root)
  const project = join(root, 'api')
  write(root, { 'src/app.js': "app.get('/pedidos', h)\napp.post('/pedidos', h)\n" })
  write(project, {
    'connectors/loja.connector.vvpost.json': {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: 'https://loja.example' },
      endpoints: [
        { id: 'listar', name: 'Listar', method: 'GET', path: '/pedidos' },
        { id: 'criar', name: 'Criar', method: 'POST', path: '/pedidos' }
      ]
    },
    'environments/local.env.json': { id: 'local', name: 'Local', variables: {} }
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  return { root, project }
}

function fakeApi() {
  const sent: HttpRequestInput[] = []
  return {
    sent,
    cancel() {},
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      const body = '[]'
      return {
        ok: true,
        response: { status: 200, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body, sizeBytes: 2, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } }
      }
    }
  }
}

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = res.result.content[0]!.text
  return { isError: res.result.isError, text, data: JSON.parse(text) }
}

describe('cenários contra a API local', () => {
  it('execute_dry_run com baseUrl manda para a API local e recusa host de fora', async () => {
    const { root, project } = repo()
    const http = fakeApi()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http, auth: createAuthEngine() })
    const ok = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], request: { endpointId: 'listar' }, baseUrl: 'http://localhost:3000' })
    expect(ok.isError, ok.text).toBe(false)
    expect(http.sent.map((r) => r.url)).toEqual(['http://localhost:3000/pedidos'])
    const fora = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], request: { endpointId: 'listar' }, baseUrl: 'https://evil.example' })
    expect(fora.isError).toBe(true)
    expect(fora.text).toContain('INVALID_ARGUMENT')
    expect(http.sent).toHaveLength(1)
  })

  it('startApi sobe o npm start numa porta livre, roda contra ela e para no fim', async () => {
    const { root, project } = repo()
    write(root, {
      'package.json': { name: 'loja', private: true, scripts: { start: 'node server.js' } },
      'server.js': "require('node:http').createServer((q, r) => r.end('[]')).listen(Number(process.env.PORT))\n"
    })
    const http = fakeApi()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http, auth: createAuthEngine() })
    const res = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], request: { endpointId: 'listar' }, startApi: true })
    expect(res.isError, res.text).toBe(false)
    expect(res.data.localApi).toMatchObject({ command: 'npm start', baseUrl: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) })
    expect(http.sent.map((r) => r.url)).toEqual([`${res.data.localApi.baseUrl}/pedidos`])
    const port = Number(new URL(res.data.localApi.baseUrl).port)
    const open = await new Promise<boolean>((resolve) => {
      const sock = connect({ port, host: '127.0.0.1' })
      sock.once('connect', () => (sock.destroy(), resolve(true)))
      sock.once('error', () => resolve(false))
    })
    expect(open).toBe(false)
  }, 40_000)

  it('startApi aponta a dependência que o código lê do ambiente para o mock, com os exemplos dela', async () => {
    const { root, project } = repo()
    write(root, {
      'package.json': { name: 'loja', private: true, scripts: { start: 'node server.js' } },
      // A API responde com o que a dependência devolveu: assim o teste vê que ela falou com o mock.
      'server.js': [
        "const BASE = process.env.FRETE_URL ?? 'https://api.frete.example/v1'",
        "const key = process.env.FRETE_API_KEY",
        "require('node:http').createServer(async (q, r) => { try { const f = await fetch(BASE + '/cotacoes', { method: 'POST' }); r.setHeader('x-frete', String(f.status) + ' ' + JSON.stringify(await f.json()) + ' ' + (key ? 'com-chave' : 'sem-chave')) } catch (e) { r.setHeader('x-frete', 'erro ' + BASE + ' ' + e.message) } r.end('[]') }).listen(Number(process.env.PORT))",
        ''
      ].join('\n')
    })
    write(project, {
      'connectors/frete.connector.vvpost.json': {
        id: 'frete',
        name: 'Frete',
        version: '1.0.0',
        config: { baseUrl: 'https://api.frete.example/v1' },
        endpoints: [{ id: 'cotar', name: 'Cotar', method: 'POST', path: '/cotacoes', examples: [{ id: 'ok', name: 'Cotação', status: 200, body: { valor: 12 } }] }]
      }
    })
    const real = (await import('@vvpost/core/http/dispatcher')).createHttpDispatcher()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: real, auth: createAuthEngine() })
    const res = await call(s, 'execute_dry_run', {
      connectorId: 'loja',
      environmentIds: ['local'],
      request: { endpointId: 'listar', assertions: [{ target: 'headers.x-frete', operator: 'equals', expected: '200 {"valor":12} com-chave' }] },
      startApi: true,
      detail: true
    })
    expect(res.isError, res.text).toBe(false)
    expect(res.data.localApi.dependenciesOnMock).toEqual(['frete (FRETE_URL)'])
    expect(res.data.results.map((r: { outcome: string }) => r.outcome), res.text).toEqual(['passed'])
  }, 40_000)

  it('startApi sem script start diz o que fazer', async () => {
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: fakeApi(), auth: createAuthEngine() })
    const res = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], request: { endpointId: 'listar' }, startApi: true })
    expect(res.isError).toBe(true)
    expect(res.text).toContain('script start')
  })

  it('quebra desde a última tag sem nota de versão: o review pede o {{> changes}}', async () => {
    const { root, project } = repo()
    const git = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'pipe' })
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A')
    git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-q', '-m', 'v1')
    git('tag', 'v1.0.0')
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: fakeApi(), auth: createAuthEngine() })
    const quebra = { op: 'upsertEndpoint', connectorId: 'loja', endpoint: { id: 'criar', name: 'Criar', method: 'POST', path: '/pedidos', bodySchema: { type: 'object', required: ['cep'], properties: { cep: { type: 'string' } } } } }
    const res = await call(s, 'edit_project', { ops: [quebra] })
    expect(res.isError, res.text).toBe(false)
    expect(res.data.review.breaking).toMatchObject({ since: 'v1.0.0', changes: ['Loja POST /pedidos: campo obrigatório novo no corpo: cep'], how: expect.stringContaining('{{> changes v1.0.0}}') })
    // Com a nota na documentação, o aviso some.
    const nota = await call(s, 'edit_project', { ops: [{ op: 'writePage', file: 'docs/versao.md', content: '# 2.0\n\n{{> changes v1.0.0}}\n' }, quebra] })
    expect(nota.isError, nota.text).toBe(false)
    expect(nota.data.review?.breaking).toBeUndefined()
  })

  it('mudou o contrato de um conector com rotas no código: o review pede rodar contra a API', async () => {
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: fakeApi(), auth: createAuthEngine() })
    const res = await call(s, 'edit_project', {
      ops: [{ op: 'upsertExample', connectorId: 'loja', endpointId: 'listar', example: { id: 'ok', name: 'Lista', status: 200, headers: { 'Content-Type': 'application/json' }, body: [] } }]
    })
    expect(res.isError, res.text).toBe(false)
    expect(res.data.review?.runAgainstCode?.connectors).toEqual(['loja'])
    expect(res.data.review.runAgainstCode.how).toContain('startApi: true')
    // A resposta mudou e nenhum cenário chega nela: rodar contra a API não pegaria o erro dela.
    expect(res.data.review.runAgainstCode.untested).toEqual(['loja/listar 200 application/json'])
    const coberto = await call(s, 'edit_project', {
      ops: [
        { op: 'upsertScenario', connectorId: 'loja', endpointId: 'listar', scenario: { id: 'lista', name: 'Lista', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] } },
        { op: 'upsertExample', connectorId: 'loja', endpointId: 'listar', example: { id: 'ok', name: 'Lista', status: 200, headers: { 'Content-Type': 'application/json' }, body: [] } }
      ]
    })
    expect(coberto.isError, coberto.text).toBe(false)
    expect(coberto.data.review.runAgainstCode.untested).toBeUndefined()
  })

  it('baseUrl local com a chave do cofre: o destino aprovado é o do catálogo, não a porta local', async () => {
    // Da bateria do Fable (versao-2): o startApi sobe numa porta livre e a trava de destinos recusava a chave, porque
    // a origem conferida era a da API local (outra porta a cada vez), em 4 de 4 rodadas. Decisão do Victor (06/12):
    // a chave vai para a API local; a trava contra o baseUrl trocado no disco continua.
    const { root, project } = repo()
    write(project, {
      'connectors/loja.connector.vvpost.json': {
        id: 'loja',
        name: 'Loja',
        version: '1.0.0',
        config: { baseUrl: 'https://loja.example', auth: { type: 'apiKey', in: 'header', name: 'X-Api-Key', value: '{{LOJA_API_KEY}}' } },
        endpoints: [{ id: 'listar', name: 'Listar', method: 'GET', path: '/pedidos' }]
      },
      'environments/local.env.json': { id: 'local', name: 'Local', variables: { LOJA_API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } }
    })
    const { updateVault } = await import('@vvpost/core/vault')
    await updateVault(project, (store) => {
      store['local'] = { LOJA_API_KEY: 'chave-local' }
    })
    const { approveDestinationsIn } = await import('../src/main/project/destinations')
    await approveDestinationsIn(project)
    const http = fakeApi()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http, auth: createAuthEngine() })
    for (const port of [3000, 4123]) {
      const ok = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], request: { endpointId: 'listar' }, baseUrl: `http://127.0.0.1:${port}` })
      expect(ok.isError, ok.text).toBe(false)
    }
    expect(http.sent.map((r) => new URL(r.url).port)).toEqual(['3000', '4123'])
    // O baseUrl trocado no disco continua recusado.
    write(project, {
      'connectors/loja.connector.vvpost.json': {
        id: 'loja',
        name: 'Loja',
        version: '1.0.0',
        config: { baseUrl: 'https://outro.example', auth: { type: 'apiKey', in: 'header', name: 'X-Api-Key', value: '{{LOJA_API_KEY}}' } },
        endpoints: [{ id: 'listar', name: 'Listar', method: 'GET', path: '/pedidos' }]
      }
    })
    const fora = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], request: { endpointId: 'listar' }, baseUrl: 'http://127.0.0.1:3000' })
    expect(fora.data.code).toBe('POLICY_DENIED')
  })

  it('auth mudada pela IA no mesmo lote: o review não manda rodar o que o execute_dry_run vai recusar', async () => {
    // Da bateria do Fable (mudar-auth): o review pedia startApi e o execute_dry_run recusava por falta da revisão da
    // pessoa, em 4 de 4 rodadas; o agente ainda tentava subir a API à mão.
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: fakeApi(), auth: createAuthEngine() })
    const res = await call(s, 'edit_project', {
      ops: [
        { op: 'patchConnector', id: 'loja', set: { config: { auth: { type: 'bearer', token: '{{LOJA_TOKEN}}' } } } },
        { op: 'upsertExample', connectorId: 'loja', endpointId: 'listar', example: { id: 'sem-token', name: 'Sem token', status: 401 } }
      ]
    })
    expect(res.isError, res.text).toBe(false)
    expect(res.data.review.runAgainstCode.waitingReview).toEqual(['loja'])
    expect(res.data.review.runAgainstCode.how).not.toContain('startApi: true')
    expect(res.data.review.runAgainstCode.how).toContain('revis')
    const run = await call(s, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['local'], startApi: true })
    expect(run.isError).toBe(true)
  })
})
