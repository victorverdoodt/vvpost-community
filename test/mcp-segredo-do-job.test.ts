import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

/**
 * O MCP que o VVBuilder sobe num job (09/12, projeto do zero): só um ambiente liberado (--allow-env vvbuilder), o
 * segredo dele pelo VVPOST_SECRET_<NOME> do processo (sem cofre), e os fluxos contra a API local do job.
 */

const dirs: string[] = []
const TOKEN = 'tok-do-job-123'
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  delete process.env['VVPOST_SECRET_API_TOKEN']
})

function write(dir: string, files: Record<string, unknown>) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
}

function repo(): { root: string; project: string } {
  const root = mkdtempSync(join(tmpdir(), 'vvpost-job-'))
  dirs.push(root)
  const project = join(root, 'vvpost')
  write(project, {
    'connectors/tarefas.connector.vvpost.json': {
      id: 'tarefas',
      name: 'Tarefas',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}', auth: { type: 'bearer', token: '{{API_TOKEN}}' } },
      endpoints: [{ id: 'listar', name: 'Listar', method: 'GET', path: '/tarefas' }]
    },
    'environments/vvbuilder.env.json': {
      id: 'vvbuilder',
      name: 'VVBuilder',
      variables: {
        BASE_URL: { type: 'string', value: 'http://localhost:3000' },
        API_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
      }
    },
    'flows/ciclo.flow.vvpost.json': {
      id: 'ciclo',
      name: 'Ciclo',
      nodes: [{ id: 'a', name: 'Lista', type: 'request', request: { connector: 'tarefas', endpoint: 'listar' } }]
    }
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
      const body = JSON.stringify({ visto: input.headers?.find((h) => h.name.toLowerCase() === 'authorization')?.value ?? '' })
      return {
        ok: true,
        response: { status: 200, statusText: 'OK', headers: [{ name: 'content-type', value: 'application/json' }], body, sizeBytes: body.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } }
      }
    }
  }
}

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = res.result.content[0]!.text
  return { isError: res.result.isError, text }
}

const auth = (r: HttpRequestInput) => r.headers?.find((h) => h.name.toLowerCase() === 'authorization')?.value

describe('MCP num job do VVBuilder', () => {
  it('sem environmentIds, roda no único ambiente do --allow-env, com o segredo do VVPOST_SECRET_*, sem mostrar o valor', async () => {
    process.env['VVPOST_SECRET_API_TOKEN'] = TOKEN
    const { root, project } = repo()
    const http = fakeApi()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http, auth: createAuthEngine(), allowEnvironments: new Set(['vvbuilder']) })
    const r = await call(s, 'execute_dry_run', { connectorId: 'tarefas', request: { endpointId: 'listar' }, baseUrl: 'http://127.0.0.1:4100' })
    expect(r.isError, r.text).toBe(false)
    expect(http.sent.map((x) => x.url)).toEqual(['http://127.0.0.1:4100/tarefas'])
    expect(auth(http.sent[0]!)).toBe(`Bearer ${TOKEN}`)
    expect(r.text).not.toContain(TOKEN)
  })

  it('ambiente do --allow-env que não existe no workspace: o erro diz qual é e como criar (teste do zero, 14/12)', async () => {
    const { root, project } = repo()
    const http = fakeApi()
    // O repositório ligado ao env.dev, e o passo spec só criou o vvbuilder (aqui, o "local" do teste).
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http, auth: createAuthEngine(), allowEnvironments: new Set(['env.dev']) })
    for (const args of [{}, { environmentIds: ['vvbuilder'] }]) {
      const r = await call(s, 'execute_dry_run', { connectorId: 'tarefas', request: { endpointId: 'listar' }, ...args })
      expect(r.isError).toBe(true)
      expect(r.text).toMatch(/só dispara em \\?"env\.dev\\?", que não existe no workspace/)
      expect(r.text).toContain('upsertEnvironment')
      expect(r.text).toMatch(/copie de \\?"vvbuilder/)
    }
    const flow = await call(s, 'execute_flow', { flowId: 'ciclo', environmentId: 'vvbuilder' })
    expect(flow.isError).toBe(true)
    expect(flow.text).toContain('upsertEnvironment')
    expect(http.sent).toEqual([])
  })

  it('check_readiness não acusa o segredo que chegou pelo VVPOST_SECRET_*', async () => {
    const { root, project } = repo()
    const s0 = createMcpServer({ workspaceDir: project, codeRepo: root, http: fakeApi(), auth: createAuthEngine(), allowEnvironments: new Set(['vvbuilder']) })
    expect((await call(s0, 'check_readiness', {})).text).toContain('API_TOKEN')
    process.env['VVPOST_SECRET_API_TOKEN'] = TOKEN
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: fakeApi(), auth: createAuthEngine(), allowEnvironments: new Set(['vvbuilder']) })
    const r = await call(s, 'check_readiness', {})
    expect(r.text).not.toContain('API_TOKEN')
    expect(r.text).not.toContain(TOKEN)
  })

  it('execute_flow com startApi sobe a API do repositório com o segredo do job e manda os conectores do fluxo para ela', async () => {
    process.env['VVPOST_SECRET_API_TOKEN'] = TOKEN
    const { root, project } = repo()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'tarefas', private: true, scripts: { start: 'node server.js' } }))
    writeFileSync(join(root, 'server.js'), "require('node:http').createServer((q, r) => r.end('[]')).listen(Number(process.env.PORT))\n")
    const http = fakeApi()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http, auth: createAuthEngine(), allowEnvironments: new Set(['vvbuilder']) })
    const r = await call(s, 'execute_flow', { flowId: 'ciclo', startApi: true })
    expect(r.isError, r.text).toBe(false)
    const base = JSON.parse(r.text).localApi.baseUrl as string
    expect(base).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(http.sent.map((x) => x.url)).toEqual([`${base}/tarefas`])
    expect(auth(http.sent[0]!)).toBe(`Bearer ${TOKEN}`)
  })
})
