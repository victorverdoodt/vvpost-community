import { createServer as createHttpsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { HttpRequestInput } from '@shared/ipc'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { describeTls, isPostQuantumGroup } from '@vvpost/core/http/tls-info'
import { REQUIRE_PQ_TLS_ENV, isLoopbackHost, postQuantumRequirement, setTlsPolicy } from '@vvpost/core/policy/tls'
import { createTestPki } from './helpers/test-pki'

/**
 * O grupo da troca de chaves de cada requisição https (X25519MLKEM768 é pós-quântico, X25519 não) e a
 * exigência de TLS pós-quântico pela configuração, pela variável e pela política da organização.
 */

type Srv = ReturnType<typeof createHttpsServer>
const servers: Srv[] = []
const origins: Record<'hybrid' | 'classic', string> = { hybrid: '', classic: '' }

async function start(ecdhCurve: string): Promise<string> {
  const pki = await createTestPki()
  const server = createHttpsServer({ cert: pki.server.cert, key: pki.server.key, ecdhCurve }, (_req, res) => res.end('ok'))
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  servers.push(server)
  return `https://127.0.0.1:${(server.address() as AddressInfo).port}`
}

beforeAll(async () => {
  origins.hybrid = await start('X25519MLKEM768')
  origins.classic = await start('X25519')
})
afterAll(async () => {
  for (const s of servers) {
    s.closeAllConnections()
    await new Promise((r) => s.close(r))
  }
})
afterEach(() => {
  setTlsPolicy(null)
  delete process.env[REQUIRE_PQ_TLS_ENV]
})

const req = (url: string, id = 'r'): HttpRequestInput => ({ id, method: 'GET', url, headers: [] })

describe('TLS de cada resposta', () => {
  it('diz o grupo híbrido como pós-quântico e o X25519 como clássico, também na conexão reaproveitada', async () => {
    const http = createHttpDispatcher({}, { verifyTls: false })
    try {
      const pq = await http.send(req(`${origins.hybrid}/a`))
      expect(pq.ok && pq.response.tls).toMatchObject({ protocol: 'TLSv1.3', group: 'X25519MLKEM768', postQuantum: true })
      expect(pq.ok && pq.response.tls?.cipher).toMatch(/^TLS_/)
      const again = await http.send(req(`${origins.hybrid}/b`, 'r2'))
      expect(again.ok && again.response.tls?.postQuantum).toBe(true)
      const classic = await http.send(req(`${origins.classic}/a`))
      expect(classic.ok && classic.response.tls).toMatchObject({ protocol: 'TLSv1.3', group: 'X25519', postQuantum: false })
    } finally {
      await http.close()
    }
  })

  it('http sem TLS não traz tls', async () => {
    const { createServer } = await import('node:http')
    const plain = createServer((_q, s) => s.end('ok'))
    await new Promise<void>((r) => plain.listen(0, '127.0.0.1', r))
    const http = createHttpDispatcher()
    try {
      const r = await http.send(req(`http://127.0.0.1:${(plain.address() as AddressInfo).port}/`))
      expect(r.ok && r.response.tls).toBeUndefined()
    } finally {
      await http.close()
      plain.close()
    }
  })

  it('lê o grupo pela API que existir', () => {
    const sock = (over: object) => ({ getProtocol: () => 'TLSv1.3', getCipher: () => ({ name: 'x', standardName: 'TLS_AES_128_GCM_SHA256' }), getEphemeralKeyInfo: () => ({}), ...over }) as never
    expect(describeTls(sock({ getNegotiatedGroup: () => 'SecP256r1MLKEM768' }))).toMatchObject({ group: 'SecP256r1MLKEM768', postQuantum: true })
    expect(describeTls(sock({ getEphemeralKeyInfo: () => ({ type: 'TLSGroup', name: 'X25519MLKEM768' }) }))).toMatchObject({ postQuantum: true })
    expect(describeTls(sock({ getEphemeralKeyInfo: () => ({ type: 'ECDH', name: 'prime256v1', size: 256 }) }))).toMatchObject({ group: 'prime256v1', postQuantum: false })
    // TLS 1.2 com troca RSA: sem grupo.
    expect(describeTls(sock({ getProtocol: () => 'TLSv1.2' }))).toEqual({ protocol: 'TLSv1.2', cipher: 'TLS_AES_128_GCM_SHA256', postQuantum: false })
    expect(isPostQuantumGroup('X25519Kyber768Draft00')).toBe(true)
    expect(isPostQuantumGroup('x25519')).toBe(false)
  })
})

describe('exigir TLS pós-quântico', () => {
  it('pela configuração: o servidor só clássico recusa o handshake, o híbrido passa', async () => {
    const http = createHttpDispatcher({}, { verifyTls: false, requirePostQuantumTls: true })
    try {
      const ok = await http.send(req(`${origins.hybrid}/`))
      expect(ok.ok && ok.response.tls?.group).toBe('X25519MLKEM768')
      const refused = await http.send(req(`${origins.classic}/`))
      expect(refused.ok).toBe(false)
      if (!refused.ok) {
        expect(refused.error.code).toBe('TLS_FAILURE')
        expect(refused.error.message).toContain('X25519MLKEM768')
        expect(refused.error.message).toContain('configuração de rede')
        expect(refused.error.fix).toEqual({ kind: 'network' })
      }
    } finally {
      await http.close()
    }
  })

  it('pela política da organização, sem reabrir o dispatcher, e http fora do computador é recusado', async () => {
    const http = createHttpDispatcher({}, { verifyTls: false })
    try {
      expect((await http.send(req(`${origins.classic}/`))).ok).toBe(true)
      setTlsPolicy(() => ({ requirePostQuantum: true, source: 'política da organização (cp.contoso.com/org)' }))
      const refused = await http.send(req(`${origins.classic}/`))
      expect(!refused.ok && refused.error.message).toContain('cp.contoso.com/org')
      const plain = await http.send(req('http://api.exemplo.com/x'))
      expect(!plain.ok && plain.error.code).toBe('POLICY_DENIED')
      setTlsPolicy(null)
      expect((await http.send(req(`${origins.classic}/`))).ok).toBe(true)
    } finally {
      await http.close()
    }
  })

  it('a variável liga; quem exigiu aparece na ordem organização, variável, configuração', () => {
    expect(postQuantumRequirement()).toBeNull()
    expect(postQuantumRequirement(true)).toBe('configuração de rede')
    process.env[REQUIRE_PQ_TLS_ENV] = '1'
    expect(postQuantumRequirement(true)).toContain(REQUIRE_PQ_TLS_ENV)
    process.env[REQUIRE_PQ_TLS_ENV] = 'false'
    expect(postQuantumRequirement()).toBeNull()
    setTlsPolicy(() => ({ requirePostQuantum: true, source: 'org' }))
    expect(postQuantumRequirement(true)).toBe('org')
  })

  it('o próprio computador segue em http', () => {
    for (const h of ['localhost', '127.0.0.1', '[::1]', 'api.localhost']) expect(isLoopbackHost(h)).toBe(true)
    for (const h of ['exemplo.com', '10.0.0.1', '128.0.0.1']) expect(isLoopbackHost(h)).toBe(false)
  })
})

describe('política da organização', () => {
  it('a rede da política lida exige; sem política, ou sem o campo, não', async () => {
    const { tlsPolicyOf } = await import('../src/main/enterprise/features')
    const active = { status: 'active' as const, disabled: [] as string[], source: 'cp.contoso.com/org', fetchedAt: '2026-12-14T00:00:00Z' }
    expect(tlsPolicyOf({ ...active, network: { requirePostQuantumTls: true } })).toMatchObject({ requirePostQuantum: true, source: expect.stringContaining('cp.contoso.com/org') })
    expect(tlsPolicyOf(active)).toBeNull()
    expect(tlsPolicyOf({ status: 'none' })).toBeNull()
    expect(tlsPolicyOf({ status: 'unavailable', reason: 'x' })).toBeNull()
  })
})
