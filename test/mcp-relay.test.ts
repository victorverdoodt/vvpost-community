import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { createMcpServer, type JsonRpcResponse } from '../src/main/mcp/server'
import { serveHttp, stripPathToken } from '../src/main/mcp/transports'
import { McpPairing, pairingCode, pairingGate, PAIRING_CODE, RELAY_INSTRUCTIONS, REFUSAL_PAUSE_MS, REQUEST_MS, UNLOCK_MS, unlockTool } from '../src/main/mcp/pairing'
import type { McpTool } from '../src/main/mcp/tools'

/** O modo relay do MCP: o pareamento (unlock), a trava do servidor e o transporte com o token no caminho. */

const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-mcp-relay-'))
  dirs.push(d)
  return d
}
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
})

const http = createHttpDispatcher({})
let id = 1

function clock() {
  let now = 1_000_000
  return { now: () => now, advance: (ms: number) => (now += ms) }
}

const fakeTool = (name: string, calls: string[]): McpTool => ({
  name,
  title: name,
  description: name,
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true },
  async call() {
    calls.push(name)
    return { ok: true }
  }
})

describe('pareamento do relay', () => {
  it('o código é curto, sem caracteres ambíguos', () => {
    for (let i = 0; i < 200; i++) {
      const code = pairingCode()
      expect(code).toMatch(PAIRING_CODE)
      expect(code).toMatch(/^[ACDEFGHJKMNPRTUVWXY][2345679]-[2345679]{2}$/)
    }
  })

  it('um pedido por vez, que expira em 5 minutos; recusa pausa 15 s; aprovado vale 30 min sem uso e cada chamada renova', () => {
    const c = clock()
    const p = new McpPairing({ now: c.now, code: () => 'K7-42' })
    const changes: unknown[] = []
    p.onChange((s) => changes.push(s))
    const first = p.request()
    expect(first).toEqual({ code: 'K7-42', created: true })
    expect(p.request()).toEqual({ code: 'K7-42', created: false })
    expect(p.snapshot()).toEqual({ pairing: { code: 'K7-42', expiresInS: 300 }, unlockedForS: 0 })
    c.advance(REQUEST_MS + 1)
    expect(p.snapshot().pairing).toBeNull()
    expect(p.decide('K7-42', true)).toBe(false)

    p.request()
    expect(p.decide('k7-42', false)).toBe(true)
    expect(p.request()).toEqual({ refused: true })
    c.advance(REFUSAL_PAUSE_MS)
    expect(p.request()).toEqual({ code: 'K7-42', created: true })
    expect(p.decide('ZZ-00', true)).toBe(false)
    expect(p.decide('K7-42', true)).toBe(true)
    expect(p.unlocked()).toBe(true)
    expect(p.snapshot().unlockedForS).toBe(UNLOCK_MS / 1000)

    c.advance(UNLOCK_MS - 60_000)
    p.touch()
    c.advance(UNLOCK_MS - 60_000)
    expect(p.unlocked()).toBe(true)
    c.advance(60_001)
    expect(p.unlocked()).toBe(false)
    expect(changes.length).toBeGreaterThan(3)

    p.request()
    p.lock()
    expect(p.snapshot()).toEqual({ pairing: null, unlockedForS: 0 })
  })

  it('unlock: a primeira chamada devolve o código; a segunda espera a decisão (no máximo o tempo de espera)', async () => {
    const p = new McpPairing({ code: () => 'P7-56', waitMs: 30 })
    const tool = unlockTool(p)
    const call = async () => {
      const r = (await tool.call({}, {} as never)) as Record<symbol, string>
      return r[Object.getOwnPropertySymbols(r)[0]!]!
    }
    expect(await call()).toMatch(/código P7-56.*Aprove no VVPost o pedido do chat com o código P7-56.*chame unlock de novo/s)
    expect(await call()).toMatch(/Ainda esperando a aprovação no VVPost \(código P7-56\)/)
    const waiting = call()
    setTimeout(() => p.decide('P7-56', true), 5)
    expect(await waiting).toMatch(/^Liberado até 30 minutos sem uso/)
    expect(await call()).toMatch(/^Já liberado \(mais 30 min/)
  })

  it('unlock: recusado, pede para não insistir', async () => {
    const p = new McpPairing({ code: () => 'C3-77', waitMs: 200 })
    const tool = unlockTool(p)
    const call = async () => {
      const r = (await tool.call({}, {} as never)) as Record<symbol, string>
      return r[Object.getOwnPropertySymbols(r)[0]!]!
    }
    await call()
    const waiting = call()
    setTimeout(() => p.decide('C3-77', false), 5)
    expect(await waiting).toMatch(/recusou/)
    expect(await call()).toMatch(/recusou o acesso no VVPost\. Não chame unlock de novo/)
  })
})

describe('trava do servidor do relay', () => {
  it('travado, só unlock e vvbuilder_estado_da_esteira respondem; aprovado, tudo responde e renova o prazo', async () => {
    const c = clock()
    const pairing = new McpPairing({ now: c.now, code: () => 'K7-42', waitMs: 10 })
    const calls: string[] = []
    const server = createMcpServer({
      workspaceDir: tmp(),
      http,
      auth: createAuthEngine(),
      tools: [fakeTool('vvbuilder_estado_da_esteira', calls), fakeTool('vvbuilder_listar_tarefas', calls), fakeTool('get_api_catalog', calls)],
      extraTools: [unlockTool(pairing)],
      access: pairingGate(pairing),
      instructionsPrefix: RELAY_INSTRUCTIONS
    })
    const call = async (name: string) => ((await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: {} } })) as JsonRpcResponse).result as { isError: boolean; content: { text: string }[] }

    const init = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'initialize', params: { protocolVersion: '2025-06-18' } })) as JsonRpcResponse
    expect((init.result as { instructions: string }).instructions.startsWith(RELAY_INSTRUCTIONS)).toBe(true)
    const list = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' })) as JsonRpcResponse
    expect((list.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toContain('unlock')

    let r = await call('vvbuilder_listar_tarefas')
    expect(r.isError).toBe(true)
    expect(JSON.parse(r.content[0]!.text)).toMatchObject({ code: 'RELAY_LOCKED' })
    expect(JSON.parse(r.content[0]!.text).hint).toMatch(/unlock/)
    r = await call('get_api_catalog')
    expect(r.isError).toBe(true)
    expect(calls).toEqual([])

    r = await call('vvbuilder_estado_da_esteira')
    expect(r.isError).toBe(false)
    expect(calls).toEqual(['vvbuilder_estado_da_esteira'])

    r = await call('unlock')
    expect(r.isError).toBe(false)
    expect(r.content[0]!.text).toMatch(/K7-42/)
    expect(pairing.decide('K7-42', true)).toBe(true)

    c.advance(UNLOCK_MS - 1000)
    r = await call('vvbuilder_listar_tarefas')
    expect(r.isError).toBe(false)
    // A chamada liberada renovou: mais 30 minutos a partir dela.
    c.advance(UNLOCK_MS - 1000)
    expect((await call('vvbuilder_listar_tarefas')).isError).toBe(false)
    c.advance(UNLOCK_MS + 1)
    expect(JSON.parse((await call('vvbuilder_listar_tarefas')).content[0]!.text).code).toBe('RELAY_LOCKED')
  })

  it('travado, recursos, skills e prompts também esperam o pareamento; as listas seguem abertas', async () => {
    const c = clock()
    const pairing = new McpPairing({ now: c.now, code: () => 'K7-42', waitMs: 10 })
    const server = createMcpServer({ workspaceDir: tmp(), http, auth: createAuthEngine(), tools: [], extraTools: [unlockTool(pairing)], access: pairingGate(pairing) })
    const rpc = async (method: string, params: Record<string, unknown> = {}) => (await server.handle({ jsonrpc: '2.0', id: id++, method, params })) as JsonRpcResponse
    for (const method of ['resources/read', 'resources/directory/read', 'skills/get', 'prompts/get']) {
      const r = await rpc(method, { uri: 'vvpost://x', name: 'x' })
      expect(r.error?.message).toMatch(/RELAY_LOCKED/)
    }
    expect((await rpc('resources/list')).error).toBeUndefined()
    expect((await rpc('prompts/list')).error).toBeUndefined()
    await rpc('tools/call', { name: 'unlock', arguments: {} })
    expect(pairing.decide('K7-42', true)).toBe(true)
    // Liberado, a leitura chega ao servidor (que só não acha o recurso inventado).
    expect((await rpc('resources/read', { uri: 'vvpost://x' })).error?.message).not.toMatch(/RELAY_LOCKED/)
  })

  it('sem a trava (o servidor de sempre), nada muda', async () => {
    const calls: string[] = []
    const server = createMcpServer({ workspaceDir: tmp(), http, auth: createAuthEngine(), tools: [fakeTool('vvbuilder_listar_tarefas', calls)] })
    const r = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'vvbuilder_listar_tarefas', arguments: {} } })) as JsonRpcResponse
    expect((r.result as { isError: boolean }).isError).toBe(false)
    const list = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' })) as JsonRpcResponse
    expect((list.result as { tools: { name: string }[] }).tools.map((t) => t.name)).not.toContain('unlock')
  })
})

describe('transporte HTTP com o token no caminho', () => {
  const raw = (port: number, path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path, method: init.method ?? 'GET', headers: init.headers }, (res) => {
        let body = ''
        res.setEncoding('utf8')
        res.on('data', (c: string) => {
          body += c
          // O SSE não termina: a primeira mensagem basta.
          if (path.endsWith('/sse') && body.includes('\n\n')) {
            req.destroy()
            resolve({ status: res.statusCode ?? 0, body })
          }
        })
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
      })
      req.on('error', (err) => (path.endsWith('/sse') ? undefined : reject(err)))
      req.end(init.body)
    })

  it('stripPathToken: só o segredo inteiro no primeiro trecho', () => {
    expect(stripPathToken('/abc/mcp', 'abc')).toBe('/mcp')
    expect(stripPathToken('/abc', 'abc')).toBe('/')
    expect(stripPathToken('/abc/', 'abc')).toBe('/')
    expect(stripPathToken('/abcd/mcp', 'abc')).toBeNull()
    expect(stripPathToken('/ab/mcp', 'abc')).toBeNull()
    expect(stripPathToken('/mcp', 'abc')).toBeNull()
    expect(stripPathToken('/', 'abc')).toBeNull()
  })

  it('só /<token>/mcp responde; o SSE anuncia /<token>/messages; o host do túnel aceito passa, outro não', async () => {
    const token = randomBytes(24).toString('hex')
    const trusted = new Set<string>()
    const server = createMcpServer({ workspaceDir: tmp(), http, auth: createAuthEngine(), tools: [] })
    const running = await serveHttp(server, { port: 0, pathToken: token, trustHost: (h) => trusted.has(h) })
    try {
      const ping = '{"jsonrpc":"2.0","id":7,"method":"ping"}'
      const json = { 'content-type': 'application/json' }
      expect(await raw(running.port, `/${token}/mcp`, { method: 'POST', headers: json, body: ping })).toEqual({ status: 200, body: '{"jsonrpc":"2.0","id":7,"result":{}}' })
      expect((await raw(running.port, '/mcp', { method: 'POST', headers: json, body: ping })).status).toBe(404)
      expect((await raw(running.port, `/${token}x/mcp`, { method: 'POST', headers: json, body: ping })).status).toBe(404)
      expect((await raw(running.port, '/')).status).toBe(404)
      const root = await raw(running.port, `/${token}/`)
      expect(JSON.parse(root.body).transports.streamableHttp).toBe(`/${token}/mcp`)

      const sse = await raw(running.port, `/${token}/sse`)
      expect(sse.body).toMatch(new RegExp(`data: /${token}/messages\\?sessionId=[0-9a-f-]{36}`))

      const tunnel = 'blue-cat-1.trycloudflare.com'
      expect((await raw(running.port, `/${token}/mcp`, { method: 'POST', headers: { ...json, host: tunnel }, body: ping })).status).toBe(403)
      trusted.add(tunnel)
      expect((await raw(running.port, `/${token}/mcp`, { method: 'POST', headers: { ...json, host: tunnel }, body: ping })).status).toBe(200)
      expect((await raw(running.port, `/${token}/mcp`, { method: 'POST', headers: { ...json, host: `${tunnel}:443`, origin: `https://${tunnel}` }, body: ping })).status).toBe(200)
      expect((await raw(running.port, `/${token}/mcp`, { method: 'POST', headers: { ...json, host: tunnel, origin: 'https://evil.example' }, body: ping })).status).toBe(403)
      expect((await raw(running.port, `/${token}/mcp`, { method: 'POST', headers: { ...json, host: 'evil.example' }, body: ping })).status).toBe(403)
      // Sem o token certo, nem o host do túnel ajuda.
      expect((await raw(running.port, '/mcp', { method: 'POST', headers: { ...json, host: tunnel }, body: ping })).status).toBe(404)
    } finally {
      await running.close()
    }
  })
})
