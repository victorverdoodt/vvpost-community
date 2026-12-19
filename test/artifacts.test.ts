import { describe, it, expect, vi, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { listDocsFiles } from '@vvpost/core/docs'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { RELAY_INSTRUCTIONS } from '../src/main/mcp/pairing'
import { createMcpServer, profileInstructions, serverInstructions } from '../src/main/mcp/server'
import { callSource, openArtifact, sources } from '../src/main/artifacts'
const send = vi.fn(async () => {
  const body = JSON.stringify({ count: 17, token: 'do-not-share', note: 'secret-in-response' })
  return {
    ok: true as const,
    response: {
      status: 200,
      statusText: '',
      body,
      headers: [{ name: 'set-cookie', value: 'untrusted' }],
      sizeBytes: body.length,
      truncated: false,
      timings: { ttfbMs: 1, downloadMs: 0, totalMs: 1 },
    },
  }
})
const http = { send, cancel() {}, async close() {} }
vi.mock('../src/main/mcp/app', () => ({
  appServerOptions: async (workspaceDir: string) => ({ workspaceDir, http, auth: createAuthEngine() }),
}))
const dirs: string[] = []
afterEach(() => {
  send.mockClear()
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'vv-artifact-'))
  dirs.push(dir)
  for (const f of ['connectors', 'environments', 'docs', '.vvpost']) mkdirSync(join(dir, f))
  writeFileSync(
    join(dir, 'connectors/api.connector.vvpost.json'),
    JSON.stringify({
      id: 'api',
      name: 'API',
      version: '1.0.0',
      config: { baseUrl: 'https://example.com' },
      endpoints: [{ id: 'metrics', name: 'Metrics', method: 'GET', path: '/metrics' }],
    }),
  )
  writeFileSync(
    join(dir, 'environments/dev.env.json'),
    JSON.stringify({ id: 'dev', name: 'Dev', variables: { API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } }),
  )
  writeFileSync(join(dir, '.vvpost/secrets.local.json'), JSON.stringify({ dev: { API_KEY: 'secret-in-response' } }))
  writeFileSync(join(dir, 'docs/help.md'), '# Hello')
  return loadWorkspace(dir)
}
const file = 'docs/artifacts/stats.html'
const source = (v: unknown) => '<script type="application/json" id="vvpost-sources">' + JSON.stringify(v) + '</script><main>Example</main>'
const api = { kind: 'api', connector: 'api', endpoint: 'metrics' }
const valid = async () => true,
  options = async () => ({})
describe('project artifacts', () => {
  it('advertises artifacts to direct clients, orchestration and relay, respecting restricted profiles', () => {
    for (const text of [serverInstructions(), serverInstructions(undefined, true), RELAY_INSTRUCTIONS, profileInstructions('orchestrator')]) {
      expect(text.slice(0, 512)).toContain('docs/artifacts/')
      expect(text).toContain('write_docs_page')
    }
    expect(profileInstructions('worker', { names: new Set(['get_source']), plugins: [] })).not.toContain('write_docs_page')
  })

  it('uses document tools to save and discover separate HTML files', async () => {
    const ws = await fixture()
    const server = createMcpServer({ workspaceDir: ws.dir, http, auth: createAuthEngine() })
    const init = await server.handle({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } })
    expect(init).toMatchObject({ result: { instructions: expect.stringContaining('docs/artifacts/') } })
    const reply = await server.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'write_docs_page', arguments: { file, markdown: '<h1>hello</h1>' } },
    })
    expect(reply).toMatchObject({ result: { structuredContent: { ok: true } } })
    const call = (name: string, args: Record<string, unknown>) =>
      server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } })
    expect(await call('get_docs_project', {})).toMatchObject({
      result: { structuredContent: { artifacts: [file], artifactGuide: expect.stringContaining('vvpost-sources') } },
    })
    expect(JSON.stringify(await call('get_source', { kind: 'page', id: file }))).toContain('hello')
    expect((await listDocsFiles(ws.dir)).artifacts).toEqual([file])
    const opened = await openArtifact(ws, { file }, valid, options)
    expect(opened.html).toContain('hello')
    await expect(openArtifact(ws, { file, save: { text: 'other' } }, valid, options)).rejects.toThrow('CONFLICT')
    await expect(openArtifact(ws, { file: 'docs/artifacts/../outside.html' }, valid, options)).rejects.toThrow()
  })
  it('uses the MCP dispatcher only with explicit approval for the exact version and environment', async () => {
    const ws = await fixture()
    const input = { file, environmentId: 'dev' }
    const view = await openArtifact(
      ws,
      { ...input, save: { text: source({ stats: api, manual: { kind: 'docs', file: 'docs/help.md' } }) } },
      valid,
      options,
    )
    expect(send).not.toHaveBeenCalled()
    await expect(openArtifact(ws, { file, run: view.revision }, valid, options)).rejects.toThrow('CONFLICT')
    const result = await openArtifact(ws, { ...input, run: view.revision }, valid, options)
    expect(result.data).toMatchObject({
      stats: { status: 200, body: { count: 17 } },
      manual: { markdown: expect.stringContaining('Hello') },
    })
    expect(JSON.stringify(result.data)).not.toMatch(/do-not-share|untrusted|secret-in-response|headers|request/i)
    expect(send).toHaveBeenCalledTimes(1)
    const changed = { ...ws, connectors: new Map() }
    await expect(openArtifact(changed, { ...input, run: view.revision }, valid, options)).rejects.toThrow('CONFLICT')
    await openArtifact(ws, { ...input, save: { previous: view.html, text: source({ changed: api }) } }, valid, options)
    await expect(openArtifact(ws, { ...input, run: view.revision }, valid, options)).rejects.toThrow('CONFLICT')
  })
  it('redacts database cells and projects flow output without the request', async () => {
    const mock = (structuredContent: unknown) =>
      ({ handle: async () => ({ result: { structuredContent } }) }) as unknown as ReturnType<typeof createMcpServer>
    const signal = new AbortController().signal
    const db = await callSource(
      mock({ outcome: 'ok', columns: ['name', 'api_key:text', 'password'], rows: [['ok', 'hidden', 'hidden']] }),
      'query_database',
      {},
      signal,
    )
    expect(db).toMatchObject({ rows: [['ok', '[redacted]', '[redacted]']] })
    const flow = await callSource(
      mock({ nodes: [{ id: 'a', request: { headers: 'hidden' }, logs: ['hidden'], data: 42 }] }),
      'execute_flow',
      {},
      signal,
    )
    expect(JSON.stringify(flow)).not.toContain('hidden')
    expect(flow).toMatchObject({ nodes: [{ id: 'a', data: 42 }] })
  })
  it('denies changes of method, free URLs, raw SQL, privileged tools and secret values', async () => {
    const ws = await fixture()
    expect(() => sources(source({ s: { kind: 'query', sql: 'select 1', connector: 'db' } }))).toThrow()
    expect(() => sources(source({ s: { ...api, params: { url: 'https://example.org' } } }))).toThrow()
    await expect(openArtifact(ws, { file, save: { text: 'secret-in-response' } }, valid, options)).rejects.toThrow()
    const view = await openArtifact(
      ws,
      { file, environmentId: 'dev', save: { text: source({ s: { ...api, method: 'POST' } }) } },
      valid,
      options,
    )
    await expect(openArtifact(ws, { file, environmentId: 'dev', run: view.revision }, valid, options)).rejects.toThrow('METHOD_CHANGED')
    const tool = await openArtifact(
      ws,
      { file, save: { previous: view.html, text: source({ s: { kind: 'tool', name: 'edit_project' } }) } },
      valid,
      options,
    )
    await expect(openArtifact(ws, { file, run: tool.revision }, valid, options)).rejects.toThrow('DENIED')
    expect(send).not.toHaveBeenCalled()
  })
})
