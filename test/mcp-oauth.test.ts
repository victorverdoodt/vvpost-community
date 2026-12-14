import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher, type HttpDispatcher } from '@vvpost/core/http/dispatcher'
import type { AgentOAuthResource, AgentPolicy, AgentPolicyState, AgentSession, AgentToolCallEvent } from '../src/main/enterprise/control-plane'
import { CALLER_TTL_MS, createOAuthGate, openOAuthResource, type OAuthGate } from '../src/main/mcp/oauth'
import { createMcpServer } from '../src/main/mcp/server'
import { serveHttp } from '../src/main/mcp/transports'
import { EnterpriseModuleMissingError, type EnterpriseSecretsModule } from '../src/main/secret-engine/backend'

let dir: string
let api: Server
let origin: string
let http: HttpDispatcher
let hits = 0

function write(path: string, data: unknown): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), JSON.stringify(data, null, 2))
}

const active = (policy: AgentPolicy): AgentPolicyState => ({ status: 'active', policy, fetchedAt: new Date().toISOString(), source: 'cp.test/payments' })

/** O módulo Enterprise de mentira: cada token é uma pessoa com a política dela, ou uma recusa do Control Plane. */
function fakeResource() {
  const people: Record<string, { user: string; policy: AgentPolicy }> = {
    'tok-ana': { user: 'ana@contoso.com', policy: { allowMethods: ['GET'] } },
    'tok-bia': { user: 'bia@contoso.com', policy: {} }
  }
  const asked: string[] = []
  const events: Record<string, (AgentToolCallEvent & { at: string })[]> = {}
  const closed: string[] = []
  const resource: AgentOAuthResource = {
    authorizationServers: ['https://login.contoso.com/realms/vv'],
    scopes: ['api://vvpost-control-plane/access_as_user'],
    source: 'cp.test/payments',
    async caller(token) {
      asked.push(token)
      if (token === 'tok-sem-papel') throw Object.assign(new Error('O Control Plane não deu acesso a este usuário.'), { status: 403 })
      if (token === 'tok-vencido') throw Object.assign(new Error('token vencido'), { status: 401 })
      if (token === 'tok-cp-fora') throw new Error('connect ECONNREFUSED')
      const who = people[token]
      if (!who) throw Object.assign(new Error('token de outro emissor'), { status: 401 })
      const state = active(who.policy)
      const session: AgentSession = {
        state: () => state,
        ready: async () => state,
        record: (e) => (events[who.user] ??= []).push(e),
        requestReview: async () => {
          throw new Error('sem revisão aqui')
        },
        reviews: async () => [],
        close: async () => void closed.push(who.user)
      }
      return { user: who.user, session }
    }
  }
  return { resource, asked, events, closed }
}

function raw(port: number, path: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) {
  return new Promise<{ status: number; body: string; headers: Record<string, string | string[] | undefined> }>((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method: init.method ?? 'GET', headers: init.headers }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }))
    })
    req.on('error', reject)
    req.end(init.body)
  })
}

let nextId = 1
async function callTool(port: number, token: string | undefined, name: string, args: Record<string, unknown>) {
  const res = await raw(port, '/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name, arguments: args } })
  })
  if (res.status !== 200) return { status: res.status, res }
  const result = (JSON.parse(res.body) as { result: { content: { text: string }[]; isError: boolean } }).result
  return { status: 200, res, isError: result.isError, data: JSON.parse(result.content[0]!.text) as Record<string, any> }
}

beforeAll(async () => {
  api = createServer((req, res) => {
    hits++
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end('{"ok":true}')
    })
  })
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
  dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-oauth-'))
  write('connectors/billing.connector.vvpost.json', {
    id: 'billing',
    name: 'Billing',
    version: '1.0.0',
    config: { baseUrl: '{{BASE_URL}}' },
    endpoints: [
      { id: 'get', name: 'Ler', method: 'GET', path: '/x' },
      { id: 'post', name: 'Criar', method: 'POST', path: '/x', body: { a: 1 } }
    ]
  })
  write('environments/dev.env.json', { id: 'dev', name: 'DEV', variables: { BASE_URL: { type: 'string', value: origin } } })
  http = createHttpDispatcher()
})

afterAll(async () => {
  await http.close()
  await new Promise((r) => api.close(r))
  rmSync(dir, { recursive: true, force: true })
})

async function serve(gate: OAuthGate) {
  const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), central: gate.central, surface: 'http' })
  return serveHttp(server, { port: 0, oauth: gate })
}

describe('MCP por HTTP com OAuth', () => {
  it('publica os metadados do recurso protegido e pede o token pelo WWW-Authenticate', async () => {
    const fake = fakeResource()
    const running = await serve(createOAuthGate(fake.resource))
    try {
      const meta = await raw(running.port, '/.well-known/oauth-protected-resource')
      expect(meta.status).toBe(200)
      expect(JSON.parse(meta.body)).toEqual({
        resource: `${running.url}/mcp`,
        authorization_servers: ['https://login.contoso.com/realms/vv'],
        scopes_supported: ['api://vvpost-control-plane/access_as_user'],
        bearer_methods_supported: ['header'],
        resource_name: 'VVPost MCP (cp.test/payments)'
      })
      expect(JSON.parse((await raw(running.port, '/.well-known/oauth-protected-resource/mcp')).body).resource).toBe(`${running.url}/mcp`)
      const none = await callTool(running.port, undefined, 'get_api_catalog', {})
      expect(none.status).toBe(401)
      expect(none.res.headers['www-authenticate']).toBe(`Bearer resource_metadata="${running.url}/.well-known/oauth-protected-resource"`)
      // Sem token nada chega ao Control Plane.
      expect(fake.asked).toEqual([])
    } finally {
      await running.close()
    }
  })

  it('token recusado: 401 com invalid_token, sem papel 403, Control Plane fora 503', async () => {
    const fake = fakeResource()
    const running = await serve(createOAuthGate(fake.resource))
    try {
      const expired = await callTool(running.port, 'tok-vencido', 'get_api_catalog', {})
      expect(expired.status).toBe(401)
      expect(expired.res.headers['www-authenticate']).toMatch(/^Bearer resource_metadata=".+", error="invalid_token", error_description="token vencido"$/)
      const forbidden = await callTool(running.port, 'tok-sem-papel', 'get_api_catalog', {})
      expect(forbidden.status).toBe(403)
      expect(forbidden.res.headers['www-authenticate']).toMatch(/error="insufficient_scope"/)
      const down = await callTool(running.port, 'tok-cp-fora', 'get_api_catalog', {})
      expect(down.status).toBe(503)
      expect(down.res.headers['retry-after']).toBe('30')
      expect(JSON.parse(down.res.body).error_description).toMatch(/cp\.test\/payments.*ECONNREFUSED/)
    } finally {
      await running.close()
    }
  })

  it('cada chamada vale com a política de quem chamou, e a trilha vai para a sessão dele', async () => {
    const fake = fakeResource()
    const gate = createOAuthGate(fake.resource)
    const running = await serve(gate)
    try {
      const before = hits
      const ana = await callTool(running.port, 'tok-ana', 'execute_dry_run', { connectorId: 'billing', environmentIds: ['dev'], request: { endpointId: 'post' } })
      expect(ana.isError).toBe(true)
      expect(JSON.stringify(ana.data)).toMatch(/POST/)
      const bia = await callTool(running.port, 'tok-bia', 'execute_dry_run', { connectorId: 'billing', environmentIds: ['dev'], request: { endpointId: 'post' } })
      expect(bia.isError).toBe(false)
      expect(hits).toBe(before + 1)
      // A Ana, de novo depois da Bia, segue com a política dela.
      expect((await callTool(running.port, 'tok-ana', 'execute_dry_run', { connectorId: 'billing', environmentIds: ['dev'], request: { endpointId: 'post' } })).isError).toBe(true)
      expect(fake.events['ana@contoso.com']!.map((e) => [e.action, e.surface, e.outcome, e.errorCode])).toEqual([
        ['execute_dry_run', 'http', 'error', 'INVALID_REQUEST'],
        ['execute_dry_run', 'http', 'error', 'INVALID_REQUEST']
      ])
      expect(fake.events['bia@contoso.com']!.map((e) => [e.surface, e.outcome])).toEqual([['http', 'ok']])
      // Um token conferido vale por CALLER_TTL_MS sem perguntar de novo.
      expect(fake.asked).toEqual(['tok-ana', 'tok-bia'])
      // Fora de uma chamada autenticada, o modo mais restrito.
      expect(gate.central.state().status).toBe('unavailable')
    } finally {
      await running.close()
      await gate.close()
    }
    expect(fake.closed.sort()).toEqual(['ana@contoso.com', 'bia@contoso.com'])
  })

  it('confere o token de novo depois do TTL e fecha a sessão antiga', async () => {
    const fake = fakeResource()
    let now = 1_000_000
    const gate = createOAuthGate(fake.resource, { now: () => now })
    expect((await gate.authenticate('Bearer tok-ana')).ok).toBe(true)
    expect((await gate.authenticate('bearer tok-ana')).ok).toBe(true)
    expect(fake.asked).toEqual(['tok-ana'])
    now += CALLER_TTL_MS + 1
    expect((await gate.authenticate('Bearer tok-ana')).ok).toBe(true)
    expect(fake.asked).toEqual(['tok-ana', 'tok-ana'])
    await new Promise((r) => setImmediate(r))
    expect(fake.closed).toEqual(['ana@contoso.com'])
    // Chamadas ao mesmo tempo com o mesmo token perguntam uma vez só.
    now += CALLER_TTL_MS + 1
    await Promise.all([gate.authenticate('Bearer tok-bia'), gate.authenticate('Bearer tok-bia'), gate.authenticate('Bearer tok-bia')])
    expect(fake.asked.filter((t) => t === 'tok-bia')).toHaveLength(1)
    await gate.close()
  })

  it('o POST de uma sessão SSE só vale com o token de quem abriu o stream', async () => {
    const fake = fakeResource()
    const gate = createOAuthGate(fake.resource)
    const running = await serve(gate)
    try {
      const endpoint = await new Promise<string>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: running.port, path: '/sse', headers: { authorization: 'Bearer tok-ana' } }, (res) => {
          res.setEncoding('utf8')
          res.on('data', (chunk: string) => {
            const m = /data: (\/messages\?sessionId=[^\n]+)/.exec(chunk)
            if (m) resolve(m[1]!)
          })
        })
        req.on('error', reject)
        req.end()
      })
      const body = '{"jsonrpc":"2.0","id":1,"method":"ping"}'
      const other = await raw(running.port, endpoint, { method: 'POST', headers: { authorization: 'Bearer tok-bia' }, body })
      expect(other.status).toBe(403)
      const own = await raw(running.port, endpoint, { method: 'POST', headers: { authorization: 'Bearer tok-ana' }, body })
      expect(own.status).toBe(202)
      expect((await raw(running.port, endpoint, { method: 'POST', body })).status).toBe(401)
    } finally {
      await running.close()
      await gate.close()
    }
  })

  it('token compartilhado e OAuth não combinam', async () => {
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    await expect(serveHttp(server, { port: 0, token: 'x', oauth: createOAuthGate(fakeResource().resource) })).rejects.toThrow(/não combinam/)
  })
})

describe('MCP com OAuth: módulo Enterprise', () => {
  it('diz o que falta: módulo, versão com OAuth ou organização com Control Plane', async () => {
    await expect(
      openOAuthResource(null, async () => {
        throw new EnterpriseModuleMissingError()
      })
    ).rejects.toThrow(/módulo VVPost Enterprise instalado/)
    await expect(openOAuthResource(null, async () => ({ controlPlane: { activity: () => {}, agent: { open: async () => null } } }) as unknown as EnterpriseSecretsModule)).rejects.toThrow(/anterior ao MCP por HTTP com OAuth/)
    await expect(openOAuthResource(null, async () => ({ controlPlane: { activity: () => {}, agent: { open: async () => null, oauth: async () => null } } }) as unknown as EnterpriseSecretsModule)).rejects.toThrow(/Control Plane e login OIDC/)
    const used: unknown[] = []
    const resource = fakeResource().resource
    const ref = { controlPlane: 'https://cp.contoso.com', project: 'payments' }
    const got = await openOAuthResource(ref, async () => ({ organization: { use: (r: unknown) => used.push(r) }, controlPlane: { activity: () => {}, agent: { open: async () => null, oauth: async () => resource } } }) as unknown as EnterpriseSecretsModule)
    expect(got).toBe(resource)
    expect(used).toEqual([ref])
  })
})
