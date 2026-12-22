import { randomBytes } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
vi.mock('../src/main/http-settings', () => ({ httpClientConfig: async () => ({}) }))
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { createMcpServer, type JsonRpcResponse } from '../src/main/mcp/server'
import { serveHttp, stripPathToken } from '../src/main/mcp/transports'
import { McpPairing, pairingCode, pairingGate, PAIRING_CODE, RELAY_INSTRUCTIONS, REFUSAL_PAUSE_MS, REQUEST_MS, UNLOCK_MS, unlockTool } from '../src/main/mcp/pairing'
import { TOOL_IMAGES, type McpTool } from '../src/main/mcp/tools'
import { withImages } from '../src/main/mcp/plugin-command-tools'
import { RelayPedidos } from '../src/main/relay/pedidos'
import { RelayAgentes } from '../src/main/relay/agentes'
import { summarizeArgs } from '../src/main/mcp/activity'
import { BELL_TRIGGER } from '../src/main/mcp/relay-gate'

/** O modo relay do MCP: o pareamento (unlock), a trava do servidor e o transporte com o token no caminho. */

const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-mcp-relay-'))
  dirs.push(d)
  return d
}
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 })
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

describe('chave do agente no unlock', () => {
  const textOf = (r: unknown) => {
    const rec = r as Record<symbol, string>
    return rec[Object.getOwnPropertySymbols(rec)[0]!]!
  }

  it('a aprovação entrega a chave uma vez; unlock { key } libera sem pedir à pessoa; chave errada ou revogada, não', async () => {
    const p = new McpPairing({ code: () => 'K7-42', waitMs: 200 })
    const agents = new RelayAgentes(null)
    const tool = unlockTool(p, { agents, clientName: () => 'dots' })
    expect(Object.keys((tool.inputSchema as { properties: object }).properties)).toEqual(['chave'])
    await tool.call({}, {} as never)
    const waiting = tool.call({}, {} as never)
    setTimeout(() => p.decide('K7-42', true), 5)
    const approved = textOf(await waiting)
    const key = /Chave do agente: (vvk_\S+) /.exec(approved)?.[1]
    expect(key).toBeDefined()
    expect(agents.listar().map((a) => a.nome)).toEqual(['dots'])
    expect(textOf(await tool.call({}, {} as never))).not.toContain('vvk_')

    p.lock()
    expect(p.unlocked()).toBe(false)
    expect(textOf(await tool.call({ chave: key }, {} as never))).toMatch(/^Liberado pela chave do agente/)
    expect(p.unlocked()).toBe(true)
    expect(p.snapshot().pairing).toBeNull()

    p.lock()
    expect(textOf(await tool.call({ chave: 'vvk_errada' }, {} as never))).toMatch(/Chave inválida, revogada ou expirada/)
    expect(p.unlocked()).toBe(false)
    agents.revogarTodas()
    expect(textOf(await tool.call({ chave: key }, {} as never))).toMatch(/Chave inválida/)
    expect(p.unlocked()).toBe(false)
  })

  it('sem as chaves (o relay antigo), unlock não tem argumentos nem entrega chave', async () => {
    const p = new McpPairing({ code: () => 'K7-42', waitMs: 200 })
    const tool = unlockTool(p)
    expect((tool.inputSchema as { properties: object }).properties).toEqual({})
    await tool.call({}, {} as never)
    const waiting = tool.call({}, {} as never)
    setTimeout(() => p.decide('K7-42', true), 5)
    expect(textOf(await waiting)).not.toContain('vvk_')
  })

  it('pelo servidor: o nome do cliente do initialize vai na chave, e a atividade não mostra a chave', async () => {
    const pairing = new McpPairing({ code: () => 'K7-42', waitMs: 200 })
    const agents = new RelayAgentes(null)
    let client: string | undefined
    const activity: string[] = []
    const server = createMcpServer({
      workspaceDir: tmp(),
      http,
      auth: createAuthEngine(),
      tools: [],
      extraTools: [unlockTool(pairing, { agents, clientName: () => client })],
      access: pairingGate(pairing),
      onClient: (name) => {
        client = name
      },
      activity: (e) => activity.push(JSON.stringify(e))
    })
    await server.handle({ jsonrpc: '2.0', id: id++, method: 'initialize', params: { protocolVersion: '2025-06-18', clientInfo: { name: 'dots-mcp', version: '1' } } })
    const call = async (args: Record<string, unknown>) =>
      ((await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'unlock', arguments: args } })) as JsonRpcResponse).result as { content: { text: string }[] }
    await call({})
    const waiting = call({})
    setTimeout(() => pairing.decide('K7-42', true), 5)
    const text = (await waiting).content[0]!.text
    const key = /Chave do agente: (vvk_\S+) /.exec(text)?.[1]
    expect(key).toMatch(/^vvk_/)
    expect(agents.listar()[0]!.nome).toBe('dots-mcp')
    pairing.lock()
    expect((await call({ key })).content[0]!.text).toMatch(/^Liberado pela chave/)
    await new Promise((r) => setTimeout(r, 20))
    expect(activity.join('\n')).not.toContain(key!)
    expect(summarizeArgs({ chave: key })).toBe('{ chave }')
  })
})

describe('trava do servidor do relay', () => {
  it('travado, só unlock e vvbuilder_pipeline_status respondem; aprovado, tudo responde e renova o prazo', async () => {
    const c = clock()
    const pairing = new McpPairing({ now: c.now, code: () => 'K7-42', waitMs: 10 })
    const calls: string[] = []
    const server = createMcpServer({
      workspaceDir: tmp(),
      http,
      auth: createAuthEngine(),
      tools: [fakeTool('vvbuilder_pipeline_status', calls), fakeTool('vvbuilder_list_tasks', calls), fakeTool('get_api_catalog', calls)],
      extraTools: [unlockTool(pairing)],
      access: pairingGate(pairing),
      instructionsPrefix: RELAY_INSTRUCTIONS
    })
    const call = async (name: string) => ((await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: {} } })) as JsonRpcResponse).result as { isError: boolean; content: { text: string }[] }

    const init = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'initialize', params: { protocolVersion: '2025-06-18' } })) as JsonRpcResponse
    expect((init.result as { instructions: string }).instructions.startsWith(RELAY_INSTRUCTIONS)).toBe(true)
    const list = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' })) as JsonRpcResponse
    expect((list.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toContain('unlock')

    let r = await call('vvbuilder_list_tasks')
    expect(r.isError).toBe(true)
    expect(JSON.parse(r.content[0]!.text)).toMatchObject({ code: 'RELAY_LOCKED' })
    expect(JSON.parse(r.content[0]!.text).hint).toMatch(/unlock/)
    r = await call('get_api_catalog')
    expect(r.isError).toBe(true)
    expect(calls).toEqual([])

    r = await call('vvbuilder_pipeline_status')
    expect(r.isError).toBe(false)
    expect(calls).toEqual(['vvbuilder_pipeline_status'])

    r = await call('unlock')
    expect(r.isError).toBe(false)
    expect(r.content[0]!.text).toMatch(/K7-42/)
    expect(pairing.decide('K7-42', true)).toBe(true)

    c.advance(UNLOCK_MS - 1000)
    r = await call('vvbuilder_list_tasks')
    expect(r.isError).toBe(false)
    // A chamada liberada renovou: mais 30 minutos a partir dela.
    c.advance(UNLOCK_MS - 1000)
    expect((await call('vvbuilder_list_tasks')).isError).toBe(false)
    c.advance(UNLOCK_MS + 1)
    expect(JSON.parse((await call('vvbuilder_list_tasks')).content[0]!.text).code).toBe('RELAY_LOCKED')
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
    const server = createMcpServer({ workspaceDir: tmp(), http, auth: createAuthEngine(), tools: [fakeTool('vvbuilder_list_tasks', calls)] })
    const r = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'vvbuilder_list_tasks', arguments: {} } })) as JsonRpcResponse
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

describe('gate do relay (instrucoes, listar_acoes, esquema, executar)', () => {
  // Como o secrets.token_urlsafe(24) do VVBuilder.
  const TOKEN = 'Xk9_etapa-0123456789abcdefABCDEF'
  type Arg = { name: string; type: 'string' | 'number' | 'boolean'; required?: boolean }
  const token: Arg = { name: 'token', type: 'string', required: true }
  const cmd = (name: string, access: 'read' | 'write', args: Arg[] = []) => ({
    pluginId: 'vvpost-vvbuilder',
    pluginName: 'VVBuilder',
    version: '0.39.0',
    namespace: 'vvbuilder',
    command: { name, description: `${name}: comando de teste. Mais texto.`, access, args }
  })
  it('diagnostica a perda do cabeçalho e isola conectores privados sem registrar credenciais', async () => {
    const { startAppMcp } = await import('../src/main/mcp/app')
    const pairing = new McpPairing()
    const agents = new RelayAgentes(null)
    const trace: string[] = []
    const app = await startAppMcp(tmp(), {port:0, relay:{
      token:'test-secret', pairing, agents, queue:new RelayPedidos(null), trustHost:()=>false,
      sessionTrace: line => trace.push(line)
    }})
    const root = app.url + '/test-secret'
    const standard = root + '/mcp'
    const a = root + '/agent/77dbb640-2433-4e26-a306-cde027b528ea/mcp'
    const b = root + '/agent/b7a61a09-572e-4761-b0ee-0e6482e85fff/mcp'
    const post = (url:string, method:string, params:object, sid?:string) =>
      fetch(url, {method:'POST', headers:{'Content-Type':'application/json', ...(sid && {'Mcp-Session-Id':sid})},
        body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})
    const init = (url:string, name:string) => post(url,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name,version:'1'}})
    const call = async (url:string,name:string) => {
      const r = await post(url,'tools/call',{name,arguments:{}})
      expect(r.status).toBe(200)
      return (await r.json() as any).result
    }
    try {
      const first = await init(standard,'Header client')
      const sid = first.headers.get('mcp-session-id')!
      expect(sid).toBeTruthy()
      expect((await post(standard,'tools/list',{},sid)).status).toBe(200)
      expect((await post(standard,'notifications/initialized',{})).status).toBe(202)
      expect((await post(standard,'tools/list',{})).status).toBe(200)
      expect((await call(standard,'unlock')).isError).toBe(true)
      expect(pairing.snapshot().pairing).toBeNull()
      expect((await init(a.replace('test-secret','wrong'),'Astra')).status).toBe(404)
      for (const [url,name] of [[a,'Astra'],[b,'Muse']] as const) {
        const r = await init(url,name)
        expect(r.status).toBe(200)
        expect(r.headers.has('mcp-session-id')).toBe(false)
      }
      expect((await post(a,'tools/list',{},sid)).status).toBe(400)
      await call(a,'unlock')
      const code = pairing.snapshot().pairing!.code
      expect(pairing.decide(code,true)).toBe(true)
      await call(a,'unlock')
      expect((await call(a,'relay_list_agents')).structuredContent.self).toBe(agents.listar()[0]!.id)
      expect((await call(b,'relay_list_agents')).isError).toBe(true)
      expect((await call(standard,'relay_list_agents')).isError).toBe(true)
      const log = trace.join(' ')
      expect(log).toContain('initialize · HTTP 200 · Mcp-Session-Id in=false out=true')
      expect(log).toContain('POST · HTTP 200 · Mcp-Session-Id in=true')
      expect(log).toContain('POST · HTTP 200 · Mcp-Session-Id in=false out=false · mode=agent')
      for (const secret of [code,sid,'test-secret','77dbb640','Astra','vvk_']) expect(log).not.toContain(secret)
      await fetch(a,{method:'DELETE'})
      expect((await post(a,'tools/list',{})).status).toBe(404)
      await init(a,'Astra')
      expect((await call(a,'relay_list_agents')).isError).toBe(true)
    } finally { await app.close() }
  })

  it('Dots e Muse no mesmo túnel: códigos, mensagens, projetos e revogação independentes', async () => {
    const { startAppMcp } = await import('../src/main/mcp/app')
    const agents = new RelayAgentes(null)
    const pairing = new McpPairing()
    const queue = new RelayPedidos(null)
    const claims: string[] = []
    const tasks = [{ id: 'a', repo: 'api', estado: 'esperando' }, { id: 'b', repo: 'loja', estado: 'esperando' }]
    const app = await startAppMcp(tmp(), { port: 0, relay: { token: 'teste', trustHost: () => false, agents, pairing, queue },
      pluginCommands: {
        list: async () => [cmd('listar-tarefas','read'),cmd('instrucoes-da-etapa','read',[token]),cmd('pegar-tarefa','write',[{name:'tarefa-id',type:'string'}])] as never,
        invoker: { invokeCommand: async (_plugin: string, name: string, args: Record<string, unknown>) => {
          if (name === 'listar-tarefas') return { tarefas: tasks, text: 'api e loja' }
          if (name === 'instrucoes-da-etapa') return { ok: true }
          claims.push(String(args['tarefa-id']))
          return { token: TOKEN + String(args['tarefa-id']), repo: tasks.find(t => t.id === args['tarefa-id'])?.repo }
        }}
      }
    })
    try {
      const client = async (name: string) => {
        let sid = ''
        const send = async (method: string, params: object) => {
          const r = await fetch(app.url + '/teste/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json',
            ...(sid && {'Mcp-Session-Id': sid}) }, body: JSON.stringify({jsonrpc:'2.0',id:1,method,params}) })
          sid = r.headers.get('mcp-session-id') || sid
          const json = await r.json() as any
          expect(r.status).toBe(200)
          expect(json.error).toBeUndefined()
          return json.result
        }
        await send('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name,version:'1'}})
        expect(sid).toBeTruthy()
        return (name: string, args = {}) => send('tools/call', { name, arguments: args })
      }
      const dots = await client('Dots')
      const muse = await client('Muse')
      await dots('unlock')
      expect(pairing.decide(pairing.snapshot().pairing!.code, true)).toBe(true)
      await dots('unlock')
      expect((await muse('relay_receive')).isError).toBe(true)
      await muse('unlock')
      expect(pairing.decide(pairing.snapshot().pairing!.code, true)).toBe(true)
      await muse('unlock')
      const d = agents.listar().find(a => a.nome === 'Dots')!
      const m = agents.listar().find(a => a.nome === 'Muse')!
      agents.configurar(d.id,'Dots',['api'],true)
      agents.configurar(m.id,'Muse',['loja'],false)
      const novo = (destino: string) => queue.criar({ conversa: destino, workspace: 'ws', destino, texto: 'pedido', subagente:false })
      const { ConversasExecucao } = await import('../src/main/relay/conversas')
      const threads = new ConversasExecucao(queue, tmp())
      const job = { execucao:9, repo:'loja', titulo:'C4', criada:'2026-12-18', passo:'plan', ambiente:'dev' }
      const view = {title:'Execução 9', messages:[{id:'1',from:'Planner',text:'Plano'}], actions:[]}
      threads.enviar('api',job,view,'Detalhe o plano')
      expect((await dots('relay_list_pending')).structuredContent.messages).toHaveLength(0)
      const lista = (await muse('relay_list_pending')).structuredContent.messages
      expect(lista).toMatchObject([{source:'job',thread:{job_id:9,repo:job.repo,title:job.titulo,created_at:job.criada,step:job.passo,environment:job.ambiente}}])
      expect(claims).toHaveLength(0)
      const request_id = lista[0].request_id
      expect((await muse('relay_reply',{request_id,text:'sem retirada',final:true})).isError).toBe(true)
      expect((await muse('relay_receive',{request_id})).structuredContent).toMatchObject({thread:{job_id:9,repo:job.repo,title:job.titulo,created_at:job.criada,step:job.passo,environment:job.ambiente},history:[{from:'Planner',text:'Plano'}]})
      await muse('relay_reply',{request_id,text:'Diagrama na documentação',final:true})
      expect(threads.view('api',job,view,true).messages.at(-1)).toMatchObject({from:'Muse',text:'Diagrama na documentação'})
      expect(claims).toHaveLength(0)
      const pa = novo(d.id), pb = novo(m.id)
      const automatico = novo('')
      expect((await muse('relay_list_agents')).structuredContent.self).toBe(m.id)
      expect((await dots('relay_list_agents')).structuredContent.agents).toHaveLength(2)
      expect((await muse('relay_delegate',{request_id:automatico.id,agent:m.id})).isError).toBe(true)
      expect((await dots('relay_delegate',{request_id:pa.id,agent:m.id})).isError).toBe(true)
      expect((await dots('relay_delegate',{request_id:automatico.id,agent:m.id})).isError).toBeFalsy()
      expect((await muse('relay_receive',{request_id:pa.id})).isError).toBe(true)
      const antes = await dots('relay_list_pending')
      expect(antes.structuredContent.messages.map((p: {request_id:number}) => p.request_id)).toEqual([pa.id])
      expect(queue.get(pa.id)?.estado).toBe('na_fila')
      const [x,y] = await Promise.all([dots('relay_receive'),muse('relay_receive')])
      expect(x.structuredContent.request_id).toBe(pa.id)
      expect(y.structuredContent.request_id).toBe(pb.id)
      expect((await dots('relay_reply',{request_id:pb.id,text:'x',final:true})).isError).toBe(true)
      expect((await muse('vvbuilder_claim_task',{task_id:'a'})).isError).toBe(true)
      await Promise.all([muse('vvbuilder_claim_task'),dots('vvbuilder_claim_task')])
      expect(claims.sort()).toEqual(['a','b'])
      expect((await muse('vvbuilder_stage_instructions', {token:TOKEN+'a'})).isError).toBe(true)
      expect((await dots('vvbuilder_stage_instructions', {token:TOKEN+'a'})).isError).toBeFalsy()
      agents.revogar(d.id)
      expect((await dots('relay_receive')).isError).toBe(true)
      await dots('unlock')
      expect(agents.listar()).toHaveLength(1)
      expect(pairing.snapshot().pairing).not.toBeNull()
      expect((await muse('relay_reply',{request_id:pb.id,text:'feito',final:true})).isError).toBeFalsy()
    } finally { await app.close() }
  }, 20000)

  const entries = [
    cmd('estado-da-esteira', 'read', [{ name: 'vigia', type: 'boolean' }, { name: 'espera', type: 'number' }]),
    cmd('pegar-tarefa', 'write'),
    cmd('pedir', 'write', [{ name: 'texto', type: 'string', required: true }]),
    cmd('iniciar-projeto', 'write', [{ name: 'projeto', type: 'string', required: true }, { name: 'texto', type: 'string', required: true }]),
    cmd('instrucoes-da-etapa', 'read', [token]),
    cmd('ler-arquivo', 'read', [token, { name: 'caminho', type: 'string', required: true }]),
    cmd('escrever-arquivo', 'write', [token, { name: 'caminho', type: 'string', required: true }, { name: 'conteudo', type: 'string', required: true }]),
    cmd('ferramentas-do-passo', 'read', [token]),
    cmd('chamar-ferramenta-do-passo', 'write', [token, { name: 'ferramenta', type: 'string', required: true }]),
    cmd('entregar', 'write', [token, { name: 'resumo', type: 'string', required: true }, { name: 'resultado', type: 'string' }])
  ]
  const PNG = Buffer.from('\x89PNG render').toString('base64')
  const STAGE = {
    tarefa_id: 't-1',
    passo: 'plan',
    papel: 'Planner',
    instrucoes_papel: 'Planeje; não escreva arquivos.',
    acoes: { relay: ['listar', 'ler', 'buscar', 'mcp_listar', 'mcp_esquema', 'mcp_chamar'], ferramentas_do_passo: { permitir: ['leitura'], bloquear: [] } },
    formato_entrega: {},
    modelo_resposta: 'Mostre o resumo_md e, em até 3 linhas, o que fez.'
  }

  function setup(stage: Record<string, unknown> = STAGE, queue?: RelayPedidos, bell?: () => boolean, relayDirect = false) {
    const c = clock()
    const pairing = new McpPairing({ now: c.now, code: () => 'K7-42', waitMs: 10 })
    const calls: string[] = []
    const invoked: [string, Record<string, unknown>][] = []
    const pluginCommands = {
      list: async () => entries as never,
      invoker: {
        invokeCommand: async (_plugin: string, name: string, args: Record<string, unknown>) => {
          invoked.push([name, args])
          if (name === 'instrucoes-da-etapa') {
            if (args['token'] !== TOKEN) throw Object.assign(new Error('token da etapa inválido (403)'), { code: 'RELAY_TOKEN' })
            return { text: 'Etapa plan.', ...stage }
          }
          if (name === 'estado-da-esteira' && args['vigia']) return { esperando: true, tarefa_id: 't-9' }
          if (name === 'estado-da-esteira') return { text: '1 passo esperando.', esperando: 1 }
          if (name === 'pegar-tarefa') return { text: 'Pegou.', token: TOKEN }
          if (name === 'ler-arquivo' && args['caminho'] === 'render.png') return { text: 'imagem: render.png (a imagem vai junto)', ok: true, imagens: [{ mimeType: 'image/png', data: PNG }] }
          return { ok: true, args }
        }
      }
    }
    const server = createMcpServer({
      workspaceDir: tmp(),
      http,
      auth: createAuthEngine(),
      tools: [fakeTool('get_api_catalog', calls), fakeTool('get_source', calls), fakeTool('upload_file', calls), fakeTool('start_project', calls)],
      pluginCommands,
      extraTools: [unlockTool(pairing)],
      access: pairingGate(pairing),
      instructionsPrefix: RELAY_INSTRUCTIONS,
      relayGate: true, relayDirect,
      trackExternalEdits: false,
      ...(queue && { relayQueue: queue }),
      ...(bell && { relayBell: bell })
    })
    type R = { isError: boolean; content: { text: string }[]; structuredContent?: Record<string, any> }
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const r = ((await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: args } })) as JsonRpcResponse).result as R
      const text = r.content[0]!.text
      return { ...r, data: (r.structuredContent ?? (text.startsWith('{') ? JSON.parse(text) : { text })) as Record<string, any> }
    }
    const unlock = async () => {
      await call('unlock')
      expect(pairing.decide('K7-42', true)).toBe(true)
    }
    return { server, call, unlock, calls, invoked, pairing }
  }

  it('relay direto lista o MCP, plugins e fila, sem liberar pedidos antes da aprovação', async () => {
    const { server, call, unlock } = setup(STAGE, new RelayPedidos(null), undefined, true)
    const list = await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' }) as JsonRpcResponse
    const names = (list.result as { tools: { name: string }[] }).tools.map(t => t.name)
    expect(names).toEqual(expect.arrayContaining(['unlock', 'get_api_catalog', 'vvbuilder_claim_task', 'relay_list_pending', 'relay_receive', 'relay_reply']))
    expect((await call('relay_receive')).isError).toBe(true)
    await unlock()
    // Nomes que nunca existiram continuam desconhecidos; os antigos do plugin não são anunciados.
    for (const name of ['relay_receber', 'vvbuilder_pegar_tarefa']) {
      expect(names).not.toContain(name)
      if (name === 'relay_receber') {
        const rejected = await server.handle({jsonrpc:'2.0',id:id++,method:'tools/call',params:{name,arguments:{}}}) as JsonRpcResponse
        expect(rejected.error?.code).toBe(-32602)
      }
    }
    expect((await call('vvbuilder_create_job', {text:'hello'})).isError).toBeFalsy()
    expect((await call('get_api_catalog')).isError).toBeFalsy()
    expect((await call('vvbuilder_claim_task')).data['token']).toBe(TOKEN)
  })

  it('relay direto aceita os nomes de antes do inglês por um ciclo, com o aviso do nome novo', async () => {
    const queue = new RelayPedidos(null)
    const { server, call, unlock, invoked } = setup(STAGE, queue, undefined, true)
    const list = await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' }) as JsonRpcResponse
    const listed = (list.result as { tools: { name: string; description: string; inputSchema: { properties: object } }[] }).tools
    // O prompt salvo começa pelas do gate antigo e pelas da fila: anunciadas como obsoletas, com o esquema antigo.
    for (const name of ['instrucoes', 'listar_acoes', 'esquema', 'executar', 'proximo_pedido', 'responder_pedido', 'baixar_anexo']) {
      const t = listed.find((x) => x.name === name)
      expect(t, name).toBeDefined()
      expect(t!.description).toMatch(/^Deprecated/)
    }
    expect(listed.find((x) => x.name === 'proximo_pedido')!.inputSchema.properties).toHaveProperty('pedido')
    expect(listed.find((x) => x.name === 'responder_pedido')!.description).toMatch(/use relay_reply/)
    await unlock()
    const notice = (r: { content: { text: string }[] }) => r.content.at(-1)!.text

    // O nome antigo do comando do plugin vira o novo; o argumento em português também.
    const took = await call('vvbuilder_pegar_tarefa')
    expect(took.isError).toBe(false)
    expect(took.data['token']).toBe(TOKEN)
    expect(notice(took)).toMatch(/vvbuilder_pegar_tarefa → vvbuilder_claim_task.*until 0\.6\.0/)
    const job = await call('vvbuilder_create_job', { texto: 'old' })
    expect(job.isError).toBeFalsy()
    expect(notice(job)).toMatch(/texto → text/)
    expect(invoked.at(-1)).toEqual(['pedir', { texto: 'old' }])

    // A fila pelos nomes antigos e com os argumentos antigos.
    const id1 = queue.criar({ conversa: 'c1', workspace: 'ws', texto: 'Oi', subagente: false }).id
    const got = await call('proximo_pedido', { pedido: id1 })
    expect(got.isError, JSON.stringify(got.content)).toBe(false)
    expect(notice(got)).toMatch(/proximo_pedido → relay_receive; pedido → request_id/)
    const answered = await call('responder_pedido', { pedido: id1, texto: 'feito', final: true })
    expect(answered.isError, JSON.stringify(answered.content)).toBe(false)
    expect(queue.get(id1)!.estado).toBe('concluido')

    // O gate antigo vira atalho: executar com o nome antigo e o token da etapa, esquema e instrucoes.
    const ran = await call('executar', { acao: 'vvbuilder_ler_arquivo', argumentos: { caminho: 'a.md' }, token_etapa: TOKEN })
    expect(ran.isError, JSON.stringify(ran.content)).toBe(false)
    expect(invoked.at(-1)).toEqual(['ler-arquivo', { token: TOKEN, caminho: 'a.md' }])
    expect(ran.content.map((c) => c.text).join('\n')).toMatch(/executar \{ acao: "vvbuilder_ler_arquivo" \} → vvbuilder_read_file/)
    const schema = await call('esquema', { acao: 'vvbuilder_pedir' })
    expect(schema.data['action']).toBe('vvbuilder_create_job')
    expect(schema.data['inputSchema'].properties).toHaveProperty('text')
    const guide = await call('instrucoes')
    expect(guide.data['text']).toMatch(/relay_receive/)
    expect(guide.data['text']).toMatch(/enviar_arquivo → upload_file/)
    const found = await call('listar_acoes', { busca: 'claim' })
    expect(found.data['actions'].map((a: { name: string }) => a.name)).toContain('vvbuilder_claim_task')
    expect((await call('executar', { acao: 'nao_existe' })).data['code']).toBe('NOT_FOUND')
  })

  it('tools/list é exatamente unlock e as quatro do gate; as instruções começam pela instrucoes', async () => {
    const { server } = setup()
    const list = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' })) as JsonRpcResponse
    const tools = (list.result as { tools: { name: string; inputSchema: { properties: object } }[] }).tools
    expect(tools.map((t) => t.name)).toEqual(['unlock', 'instrucoes', 'listar_acoes', 'esquema', 'executar'])
    // Sem o project que as do VVPost ganham: o gate não é de um projeto.
    for (const t of tools) expect(t.inputSchema.properties).not.toHaveProperty('project')
    const init = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'initialize', params: { protocolVersion: '2025-06-18' } })) as JsonRpcResponse
    const text = (init.result as { instructions: string }).instructions
    expect(text.startsWith(RELAY_INSTRUCTIONS)).toBe(true)
    expect(RELAY_INSTRUCTIONS).toMatch(/Call unlock/)
    expect(text).toMatch(/executar \{ acao/)
  })

  it('a vigia da esteira do app responde travada e não conta como uso do agente; a chamada do agente conta', async () => {
    const queue = new RelayPedidos(null)
    const { server, call, unlock, invoked } = setup(STAGE, queue)
    expect(await server.watch('vvbuilder_pipeline_status', { vigia: true, espera: 5 })).toMatchObject({ esperando: true, tarefa_id: 't-9' })
    expect(invoked).toEqual([['estado-da-esteira', { vigia: true, espera: 5 }]])
    expect(queue.agenteAtivo()).toBe(false)
    // Só as da lista da vigia: outra ação não passa por ela.
    expect(await server.watch('vvbuilder_claim_task', {})).toBeNull()
    await unlock()
    expect((await call('executar', { acao: 'vvbuilder_pipeline_status', argumentos: {} })).isError).toBe(false)
    expect(queue.agenteAtivo()).toBe(true)
  })

  it('com a fila da central: proximo_pedido e responder_pedido no gate, travados como o resto; instrucoes travada conta os pedidos', async () => {
    const queue = new RelayPedidos(null)
    const { server, call, unlock } = setup(STAGE, queue)
    const list = (await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/list' })) as JsonRpcResponse
    expect((list.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toEqual(['unlock', 'instrucoes', 'listar_acoes', 'esquema', 'executar', 'proximo_pedido', 'responder_pedido', 'relay_download_attachment'])
    const p = queue.criar({ conversa: 'c1', workspace: '/ws', texto: 'Resuma o dia', historico: [], modelo: 'opus', subagente: true })
    const locked = await call('instrucoes')
    expect(locked.data).toMatchObject({ pedidos_na_fila: 1 })
    expect(locked.content[0]!.text).not.toMatch(/Resuma o dia/)
    expect((await call('proximo_pedido')).isError).toBe(true)
    // A instrucoes travada já conta como chamada: o agente está aí e o texto dela manda liberar e pegar o pedido.
    expect(queue.agenteAtivo()).toBe(true)
    await unlock()
    // O agente liberado vê o pedido no rodapé de qualquer resposta do gate.
    const any = await call('listar_acoes', { token_etapa: TOKEN })
    expect(any.content.map((c) => c.text).join('\n')).toMatch(/proximo_pedido/)
    expect(queue.agenteAtivo()).toBe(true)
    const got = await call('proximo_pedido')
    expect(got.isError).toBe(false)
    expect(got.data).toMatchObject({ pedido: p.id, tipo: 'novo', modelo: 'opus', subagente: true })
    expect(got.content[0]!.text).toMatch(/subagente/)
    // Pedido sem o modo da esteira (o de antes): o texto não fala de esteira.
    expect(got.content[0]!.text).not.toMatch(/Esteira:/)
    const done = await call('responder_pedido', { pedido: p.id, texto: 'Resumo pronto.', final: true, modelo_usado: 'opus' })
    expect(done.isError).toBe(false)
    expect(queue.get(p.id)!.estado).toBe('concluido')
    const bad = await call('responder_pedido', { pedido: p.id, texto: 'de novo', final: true })
    expect(bad.isError).toBe(true)
    expect(bad.data).toMatchObject({ code: 'ENCERRADO' })
    const empty = await call('proximo_pedido')
    expect(empty.data).toMatchObject({ vazio: true })
    // Fila vazia: "pode dormir", e o agente conta como parado (a campainha do PR 2 só toca assim).
    expect(queue.agenteAtivo()).toBe(false)
  })

  it('com a campainha: instrucoes ensina o gatilho, a fila vazia manda dormir e o pedido de teste pede o código', async () => {
    const queue = new RelayPedidos(null)
    let on = false
    const { call, unlock } = setup(STAGE, queue, () => on)
    await unlock()
    expect((await call('instrucoes')).content[0]!.text).not.toMatch(/Campainha/)
    expect((await call('proximo_pedido')).content[0]!.text).toMatch(/Pode encerrar/)
    on = true
    const ins = await call('instrucoes')
    expect(ins.content[0]!.text).toContain(BELL_TRIGGER)
    const empty = await call('proximo_pedido')
    expect(empty.content[0]!.text).toMatch(/Pode dormir: a campainha/)
    expect(empty.data).toMatchObject({ vazio: true, dormir: true })
    const p = queue.criar({ conversa: 'relay-teste', workspace: '', texto: 'Teste da campainha', subagente: false, teste: 'T-4821' })
    const got = await call('proximo_pedido')
    expect(got.data).toMatchObject({ pedido: p.id, teste: 'T-4821' })
    expect(got.content[0]!.text).toContain(`responder_pedido { pedido: ${p.id}, texto: "T-4821", final: true }`)
  })

  it('travado: só unlock e instrucoes (que diz como parear e traz as contagens da esteira); o resto, RELAY_LOCKED', async () => {
    const { call, calls, invoked, unlock } = setup()
    const locked = await call('instrucoes')
    expect(locked.isError).toBe(false)
    expect(locked.data).toMatchObject({ modo: 'travado', esteira: { esperando: 1 } })
    expect(locked.content[0]!.text).toMatch(/unlock/)
    for (const name of ['listar_acoes', 'esquema', 'executar']) {
      const r = await call(name, { acao: 'get_api_catalog' })
      expect(r.isError, name).toBe(true)
      expect(r.data['code'], name).toBe('RELAY_LOCKED')
    }
    expect((await call('get_api_catalog')).data['code']).toBe('RELAY_LOCKED')
    expect((await call('vvbuilder_pipeline_status')).data['code']).toBe('RELAY_GATE')
    expect(calls).toEqual([])
    expect(invoked.map(([n]) => n)).toEqual(['estado-da-esteira'])
    await unlock()
    // Liberado, a chamada direta a uma ferramenta por baixo vai pelo gate.
    const direct = await call('get_api_catalog')
    expect(direct.data).toMatchObject({ code: 'RELAY_GATE' })
    expect(direct.data['hint']).toMatch(/executar/)
    expect(calls).toEqual([])
  })

  it('o pedido leva o modo da esteira: perguntar traz a pergunta com as duas opções; sem e com dizem o que fazer', async () => {
    const queue = new RelayPedidos(null)
    const { call, unlock } = setup(STAGE, queue)
    await unlock()
    const p = queue.criar({ conversa: 'c1', workspace: '/ws', texto: 'Crie a API de salas', esteira: 'perguntar' })
    const got = await call('proximo_pedido')
    expect(got.data).toMatchObject({ pedido: p.id, esteira: 'perguntar' })
    const text = got.content[0]!.text
    expect(text).toMatch(/pergunte em uma linha se a pessoa quer criar a esteira/)
    expect(text).toContain(`opcoes: [{ id: "esteira:com", rotulo: "Criar esteira" }, { id: "esteira:sem", rotulo: "Seguir sem" }]`)
    expect(queue.setEsteira('/ws', 'sem')).toBe(1)
    queue.mensagem(p.id, 'Seguir sem', 'esteira:sem')
    const next = await call('proximo_pedido', { pedido: p.id })
    expect(next.content[0]!.text).toMatch(/segue sem esteira\. Trabalhe como um Claude Code comum/)
    expect(next.content[0]!.text).toMatch(/skip_pipeline: true/)
    queue.criar({ conversa: 'c2', workspace: '/ws', texto: 'Outro', esteira: 'com' })
    expect((await call('proximo_pedido')).content[0]!.text).toMatch(/vvbuilder_configure_pipeline/)
  })

  it('instrucoes sem token: o modo controller, com os passos e as ações (sem as de etapa nem as do gate)', async () => {
    const { call, unlock } = setup()
    await unlock()
    const r = await call('instrucoes')
    expect(r.isError).toBe(false)
    expect(r.data['modo']).toBe('controller')
    const names = (r.data['acoes'] as { nome: string }[]).map((a) => a.nome)
    expect(names).toEqual(expect.arrayContaining(['get_api_catalog', 'upload_file', 'start_project', 'vvbuilder_claim_task', 'vvbuilder_create_job', 'vvbuilder_start_project']))
    for (const n of ['vvbuilder_read_file', 'vvbuilder_submit_task', 'vvbuilder_stage_instructions', 'unlock', 'executar']) expect(names).not.toContain(n)
    expect(r.content[0]!.text).toMatch(/executar \{ acao: "vvbuilder_claim_task" \}/)
    expect(r.content[0]!.text).toMatch(/start_project/)
    expect(r.content[0]!.text).toMatch(/A esteira é opcional/)
    expect((r.data['acoes'] as { resumo: string }[]).find((a: any) => a.nome === 'vvbuilder_create_job')!.resumo).toBe('pedir: comando de teste')
  })

  it('executar despacha pelo caminho do tools/call; ação de etapa sem token e ação desconhecida são recusadas', async () => {
    const { call, unlock, calls, invoked } = setup()
    await unlock()
    const r = await call('executar', { acao: 'get_api_catalog' })
    expect(r.isError).toBe(false)
    expect(r.data).toEqual({ ok: true })
    expect(calls).toEqual(['get_api_catalog'])
    const took = await call('executar', { acao: 'vvbuilder_claim_task' })
    // O sanitizer mascara o campo token; o gate devolve o da etapa por fora dele, também como token_etapa.
    expect(took.data, JSON.stringify(took.data)).toMatchObject({ token: TOKEN, token_etapa: TOKEN, text: 'Pegou.' })
    expect(JSON.parse(took.content[0]!.text)).toMatchObject({ token: TOKEN })
    const noToken = await call('executar', { acao: 'vvbuilder_read_file', argumentos: { caminho: 'a.md' } })
    expect(noToken.isError).toBe(true)
    expect(noToken.data['code']).toBe('RELAY_TOKEN')
    expect(noToken.content[0]!.text).toMatch(/pegue a tarefa e use o token/)
    const unknown = await call('executar', { acao: 'get_api_catalogo' })
    expect(unknown.data).toMatchObject({ code: 'NOT_FOUND' })
    expect(unknown.data['parecidas'][0]).toBe('get_api_catalog')
    expect(unknown.data['parecidas']).toHaveLength(5)
    expect((await call('executar', { acao: 'unlock' })).data['code']).toBe('NOT_FOUND')
    // Argumento errado volta com a dica do esquema, não do tools/list.
    const bad = await call('executar', { acao: 'vvbuilder_create_job', argumentos: { nada: 1 } })
    expect(bad.data['hint']).toMatch(/esquema \{ acao: "vvbuilder_create_job" \}/)
    expect(invoked.map(([n]) => n)).toEqual(['pegar-tarefa'])
  })

  it('com token: instrucoes do papel, só as ações da etapa, e o gate injeta o token na ação do plugin', async () => {
    const { call, unlock, invoked, calls } = setup()
    await unlock()
    const r = await call('instrucoes', { token_etapa: TOKEN })
    expect(r.isError).toBe(false)
    expect(r.data).toMatchObject({ modo: 'etapa', token_etapa: TOKEN, papel: 'Planner', instrucoes_papel: 'Planeje; não escreva arquivos.', formato_entrega: {}, modelo_resposta: STAGE.modelo_resposta, tarefa_id: 't-1', passo: 'plan' })
    expect(r.content[0]!.text).toContain('Mostre à pessoa o resumo_md da última resposta como está.')
    expect(r.content[0]!.text).toContain(STAGE.modelo_resposta)
    const names = (r.data['acoes'] as { nome: string }[]).map((a) => a.nome).sort()
    expect(names).toEqual(['vvbuilder_call_step_tool', 'vvbuilder_list_step_tools', 'vvbuilder_read_file', 'vvbuilder_submit_task'])
    expect(r.content[0]!.text).toContain(`token_etapa: ${TOKEN}`)
    expect(invoked).toEqual([['instrucoes-da-etapa', { token: TOKEN }]])

    const read = await call('executar', { acao: 'vvbuilder_read_file', argumentos: { caminho: 'a.md', token: 'outro' }, token_etapa: TOKEN })
    expect(read.isError).toBe(false)
    expect(invoked.at(-1)).toEqual(['ler-arquivo', { caminho: 'a.md', token: TOKEN }])
    // O papel (plan) não escreve: recusa local, sem ir ao VVBuilder.
    const write = await call('executar', { acao: 'vvbuilder_write_file', argumentos: { caminho: 'a.md', conteudo: 'x' }, token_etapa: TOKEN })
    expect(write.isError).toBe(true)
    expect(write.data).toMatchObject({ code: 'RELAY_PAPEL', papel: 'Planner' })
    expect(write.data['permitidas']).toContain('vvbuilder_read_file')
    // Com token, só as da etapa.
    const other = await call('executar', { acao: 'get_api_catalog', token_etapa: TOKEN })
    expect(other.data['code']).toBe('RELAY_PAPEL')
    expect(calls).toEqual([])
    const done = await call('executar', { acao: 'vvbuilder_submit_task', argumentos: { resumo: 'feito' }, token_etapa: TOKEN })
    expect(done.isError).toBe(false)
    expect(invoked.at(-1)).toEqual(['entregar', { resumo: 'feito', token: TOKEN }])
    // O resultado JSON vem como objeto (as instruções pedem assim) e vai ao comando como texto, que é o tipo do argumento.
    const json = await call('executar', { acao: 'vvbuilder_submit_task', argumentos: { resumo: 'feito', resultado: { nota: 9 } }, token_etapa: TOKEN })
    expect(json.isError).toBe(false)
    expect(invoked.at(-1)).toEqual(['entregar', { resumo: 'feito', resultado: '{"nota":9}', token: TOKEN }])
    // A etapa ficou na memória: executar não perguntou o papel de novo.
    expect(invoked.filter(([n]) => n === 'instrucoes-da-etapa')).toHaveLength(1)
  })

  it('com token: as ferramentas de plugin no worker liberadas na etapa aparecem com o jeito de chamar; a imagem do ler volta como imagem', async () => {
    const kits = [{ ferramenta: 'vv-blender', plugin: 'vvpost-ferramenta-blender', uso: 'render: o PNG de uma cena' }, { ferramenta: 'rm -rf', uso: 'nome inválido' }]
    // permitir: [] sem kits esconde as do MCP do passo; com uma ferramenta de plugin liberada, elas ficam.
    const { call, unlock } = setup({ ...STAGE, acoes: { ...STAGE.acoes, ferramentas_do_passo: { permitir: [], bloquear: [], kits } } })
    await unlock()
    const r = await call('instrucoes', { token_etapa: TOKEN })
    expect(r.isError).toBe(false)
    const text = r.content[0]!.text
    expect(text).toContain('Ferramentas de plugin no worker (1), pelo servidor kit do passo: executar { acao: "vvbuilder_call_step_tool", argumentos: {"servidor":"kit","ferramenta":"executar","argumentos_json":{"ferramenta":"vv-blender","argumentos":["..."]}}, token_etapa: "<token>" }')
    expect(text).toContain('- vv-blender (vvpost-ferramenta-blender): render: o PNG de uma cena')
    expect(text).not.toContain('rm -rf')
    expect(r.data['kits']).toEqual([kits[0]])
    expect((r.data['acoes'] as { nome: string }[]).map((a) => a.nome)).toContain('vvbuilder_call_step_tool')

    const img = (await call('executar', { acao: 'vvbuilder_read_file', argumentos: { caminho: 'render.png' }, token_etapa: TOKEN })) as unknown as { isError: boolean; content: Record<string, unknown>[]; structuredContent: Record<string, unknown> }
    expect(img.isError).toBe(false)
    expect(img.content.slice(1)).toEqual([{ type: 'image', data: PNG, mimeType: 'image/png' }])
    expect(img.structuredContent).toMatchObject({ imagens_anexadas: 1 })
    expect(JSON.stringify(img.structuredContent)).not.toContain(PNG)

    // Sem kits, a etapa de permitir: [] fica sem as do MCP do passo, como antes.
    const sem = setup({ ...STAGE, acoes: { ...STAGE.acoes, ferramentas_do_passo: { permitir: [], bloquear: [] } } })
    await sem.unlock()
    const s = await sem.call('instrucoes', { token_etapa: TOKEN })
    expect(s.content[0]!.text).not.toContain('Ferramentas de plugin')
    expect((s.data['acoes'] as { nome: string }[]).map((a) => a.nome)).not.toContain('vvbuilder_call_step_tool')
  })

  it('listar_acoes busca as ferramentas de plugin da etapa e diz como chamar; sem token ou sem liberar, explica onde estão', async () => {
    const kits = [{ ferramenta: 'vv-blender', plugin: 'vvpost-ferramenta-blender', uso: 'render: o PNG de uma cena' }]
    const { call, unlock } = setup({ ...STAGE, acoes: { ...STAGE.acoes, ferramentas_do_passo: { permitir: [], bloquear: [], kits } } })
    await unlock()
    const achou = await call('listar_acoes', { busca: 'blender', token_etapa: TOKEN })
    expect(achou.data['acoes']).toEqual([expect.objectContaining({ nome: 'vvbuilder_call_step_tool', ferramenta: 'vv-blender', plugin: 'vvpost-ferramenta-blender' })])
    expect(achou.content[0]!.text).toContain('- ferramenta de plugin vv-blender (vvpost-ferramenta-blender): render: o PNG de uma cena. Chame: executar { acao: "vvbuilder_call_step_tool", argumentos: {"servidor":"kit","ferramenta":"executar","argumentos_json":{"ferramenta":"vv-blender","argumentos":["..."]}}, token_etapa: "<token>" }')
    const semToken = await call('listar_acoes', { busca: 'blender' })
    expect(semToken.content[0]!.text).toContain('são da etapa: pegue a tarefa')
    const sem = setup({ ...STAGE, acoes: { ...STAGE.acoes, ferramentas_do_passo: { permitir: [], bloquear: [] } } })
    await sem.unlock()
    const fora = await sem.call('listar_acoes', { busca: 'blender', token_etapa: TOKEN })
    expect(fora.data['acoes']).toEqual([])
    expect(fora.content[0]!.text).toContain('só aparece quando a esteira a libera')
  })

  it('fora do gate, o token da resposta segue mascarado pelo sanitizer', async () => {
    const plain = createMcpServer({
      workspaceDir: tmp(),
      http,
      auth: createAuthEngine(),
      tools: [],
      pluginCommands: { list: async () => entries as never, invoker: { invokeCommand: async () => ({ token: TOKEN }) } },
      trackExternalEdits: false
    })
    const r = (await plain.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name: 'vvbuilder_claim_task', arguments: {} } })) as JsonRpcResponse
    expect(JSON.stringify(r.result)).not.toContain(TOKEN)
  })

  it('token inválido: o erro do VVBuilder volta como veio', async () => {
    const { call, unlock } = setup()
    await unlock()
    const r = await call('instrucoes', { token_etapa: 'ruim' })
    expect(r.isError).toBe(true)
    expect(r.data['code']).toBe('RELAY_TOKEN')
    const run = await call('executar', { acao: 'vvbuilder_read_file', argumentos: { caminho: 'a' }, token_etapa: 'ruim' })
    expect(run.data['code']).toBe('RELAY_TOKEN')
  })

  it('esquema: o inputSchema da ação, sem o token nas de etapa; listar_acoes busca e pagina', async () => {
    const { call, unlock } = setup()
    await unlock()
    const step = await call('esquema', { acao: 'vvbuilder_read_file' })
    expect(step.data).toMatchObject({ acao: 'vvbuilder_read_file', etapa: true })
    expect(step.data['inputSchema'].properties).not.toHaveProperty('token')
    expect(step.data['inputSchema'].required).toEqual(['caminho'])
    const plain = await call('esquema', { acao: 'vvbuilder_create_job' })
    expect(plain.data).toMatchObject({ etapa: false, inputSchema: { required: ['texto'] } })
    expect((await call('esquema', { acao: 'nada' })).data['code']).toBe('NOT_FOUND')

    const found = await call('listar_acoes', { busca: 'ARQUIVO', token_etapa: TOKEN })
    expect(found.data['acoes'].map((a: { nome: string }) => a.nome)).toEqual(['vvbuilder_read_file'])
    const controller = await call('listar_acoes', { busca: 'vvbuilder' })
    expect(controller.data['acoes'].map((a: { nome: string }) => a.nome).sort()).toEqual(['vvbuilder_claim_task', 'vvbuilder_create_job', 'vvbuilder_pipeline_status', 'vvbuilder_start_project'])
    const page = await call('listar_acoes', { cursor: '2' })
    expect(page.data['acoes'][0].nome).toBe('upload_file')
    expect(page.data['proximo']).toBeUndefined()
  })
})

describe('imagens no resultado de um comando de plugin', () => {
  const png = Buffer.from('\x89PNG').toString('base64')
  it('o campo imagens vira TOOL_IMAGES e sai do JSON; fora da regra, fica como veio', () => {
    const r = withImages({ text: 'ok', imagens: [{ mimeType: 'image/png', data: png }] })
    expect(JSON.parse(JSON.stringify(r))).toEqual({ text: 'ok', imagens_anexadas: 1 })
    expect((r as Record<symbol, unknown>)[TOOL_IMAGES]).toEqual([{ mimeType: 'image/png', data: png }])
    for (const imagens of [
      [{ mimeType: 'image/svg+xml', data: png }],
      [{ mimeType: 'image/png', data: 'não é base64' }],
      [{ mimeType: 'image/png', data: 'A'.repeat(2_000_004) }],
      Array.from({ length: 5 }, () => ({ mimeType: 'image/png', data: png })),
      [],
      'texto'
    ]) {
      const v = { text: 'ok', imagens }
      expect(withImages(v)).toBe(v)
    }
    const sem = { text: 'ok' }
    expect(withImages(sem)).toBe(sem)
  })
})

it('devolve ao controlador após abandono sem redirecionar um pedido pessoal', () => {
  const c = clock()
  const agents = new RelayAgentes(null, {now:c.now})
  const dots = agents.criar('Dots').agente.id
  const muse = agents.criar('Muse').agente.id
  agents.configurar(dots,'Dots',['api'],true)
  agents.configurar(muse,'Muse',['loja'],false)
  expect(() => agents.configurar(muse,'Muse',['api'],false)).toThrow()
  const fila = new RelayPedidos(null,{now:c.now})
  const origem = {agents,identity:()=>dots}
  const executor = {agents,identity:()=>muse}
  const normal = fila.criar({conversa:'loja',workspace:'loja',texto:'A',subagente:false})
  const pessoal = fila.criar({conversa:'x',workspace:'loja',texto:'B',subagente:false,destino:muse})
  expect(fila.proximo(undefined,origem)).toBeNull()
  expect(fila.proximo(undefined,executor)).toMatchObject({pedido:normal.id})
  expect(fila.proximo(undefined,executor)).toMatchObject({pedido:pessoal.id})
  c.advance(16*60_000)
  expect(fila.proximo(undefined,origem)).toMatchObject({pedido:normal.id})
  expect(fila.proximo(undefined,origem)).toBeNull()
  expect(fila.proximo(undefined,executor)).toMatchObject({pedido:pessoal.id})
})
