import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as createHttpsServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Connector, Flow } from '@vvpost/schemas'
import type { HttpRequestInput } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { sendHeadless } from '@vvpost/core/connectors/headless'
import { summarizeWorkspace } from '@vvpost/core/connectors/summary'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { connectorToFlows, requestFlowToEndpoint } from '@vvpost/core/flows/inherit'
import { runFlow } from '@vvpost/core/flows/run'
import { requestToFlow, splitFlow } from '@vvpost/core/flows/simple-flow'
import { codeFingerprint } from '../src/main/project/review'
import { connectorFingerprints } from '../src/main/project/guard'
import { createTestPki } from './helpers/test-pki'

/**
 * Ignorar erros de certificado do servidor por configuração (homologação com certificado próprio):
 * tls.insecure no conector, insecureTls no endpoint, no nó de fluxo e na requisição, o mais
 * específico vencendo, e o resultado marcado com insecureTls.
 */

let server: ReturnType<typeof createHttpsServer>
let origin: string
const http = createHttpDispatcher()

beforeAll(async () => {
  // Certificado de uma CA que o sistema não conhece: sem insecure, o handshake falha.
  const pki = await createTestPki()
  server = createHttpsServer({ cert: pki.server.cert, key: pki.server.key }, (req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ path: req.url }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `https://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  await http.close()
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
})

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vvpost-insecure-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function write(path: string, data: unknown): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), JSON.stringify(data, null, 2))
}

function api(config: Connector['config'] = {}, endpoints: Connector['endpoints'] = []): void {
  write('connectors/hml.connector.vvpost.json', { id: 'hml', name: 'HML', version: '1.0.0', config: { baseUrl: origin, ...config } })
  write('connectors/child.connector.vvpost.json', { id: 'hml.child', name: 'Filho', version: '1.0.0', extends: 'hml', endpoints })
}

let seq = 0
const input = (over: Partial<HttpRequestInput> = {}): HttpRequestInput => ({ id: `t${++seq}`, method: 'GET', url: '/x', headers: [], connectorId: 'hml.child', ...over })
const send = async (over?: Partial<HttpRequestInput>) => sendHeadless(input(over), { workspace: await loadWorkspace(dir), auth: createAuthEngine(), http })

describe('ignorar erros de certificado do servidor', () => {
  it('sem configuração, o certificado desconhecido é recusado', async () => {
    api()
    const r = await send()
    expect(!r.ok && r.error.code).toBe('TLS_FAILURE')
    expect(r.insecureTls).toBeUndefined()
  })

  it('tls.insecure do conector pai vale para o filho, e o resultado avisa', async () => {
    api({ tls: { insecure: true } })
    const r = await send()
    expect(r.ok && JSON.parse(r.response.body)).toEqual({ path: '/x' })
    expect(r.insecureTls).toBe(true)
    // O catálogo do renderer mostra a origem.
    const catalog = summarizeWorkspace(await loadWorkspace(dir))
    expect(catalog.connectors.find((c) => c.id === 'hml.child')).toMatchObject({ tlsFrom: 'hml', insecureTls: true })
  })

  it('o endpoint vence o conector: false verifica, true ignora', async () => {
    api({ tls: { insecure: true } }, [
      { id: 'seguro', name: 'Seguro', method: 'GET', path: '/s', insecureTls: false },
      { id: 'herda', name: 'Herda', method: 'GET', path: '/h' }
    ])
    const strict = await send({ url: '/s', endpointId: 'seguro' })
    expect(!strict.ok && strict.error.code).toBe('TLS_FAILURE')
    expect((await send({ url: '/h', endpointId: 'herda' })).ok).toBe(true)

    api({}, [{ id: 'hml', name: 'HML', method: 'GET', path: '/e', insecureTls: true }])
    const r = await send({ url: '/e', endpointId: 'hml' })
    expect(r.ok && r.insecureTls).toBe(true)
  })

  it('a requisição (aba do Quick Request) vence o endpoint, também sem conector', async () => {
    api({}, [{ id: 'e', name: 'E', method: 'GET', path: '/e', insecureTls: true }])
    const r = await send({ url: '/e', endpointId: 'e', insecureTls: false })
    expect(!r.ok && r.error.code).toBe('TLS_FAILURE')
    const loose = await send({ connectorId: undefined, url: `${origin}/solta`, insecureTls: true })
    expect(loose.ok && loose.insecureTls).toBe(true)
  })

  it('a verificação global desligada também marca o resultado', async () => {
    const global = createHttpDispatcher({}, { verifyTls: false })
    const r = await global.send({ id: 'g', method: 'GET', url: `${origin}/g`, headers: [] })
    await global.close()
    expect(r.ok && r.insecureTls).toBe(true)
  })

  it('o nó de requisição de um fluxo liga a opção e o resultado do nó avisa', async () => {
    api()
    const flow = (insecureTls?: boolean): Flow => ({
      id: 'flow.hml',
      name: 'HML',
      nodes: [{ id: 'n1', name: 'Saude', type: 'request', request: { connector: 'hml.child', method: 'GET', url: '/saude', ...(insecureTls !== undefined && { insecureTls }) } }]
    })
    const ctx = { workspace: await loadWorkspace(dir), auth: createAuthEngine(), http }
    const strict = await runFlow({ runId: 'a', flow: flow() }, ctx)
    expect(strict.results[0]).toMatchObject({ status: 'error', error: { code: 'TLS_FAILURE' } })
    const ok = await runFlow({ runId: 'b', flow: flow(true) }, ctx)
    expect(ok.outcome).toBe('success')
    expect(ok.results[0]).toMatchObject({ status: 'success', insecureTls: true })
  })
})

describe('insecureTls no formato', () => {
  it('endpoint ↔ fluxo de requisição e a visão Simples guardam a opção', () => {
    const connector: Connector = {
      id: 'hml',
      name: 'HML',
      version: '1.0.0',
      config: { baseUrl: 'https://hml.exemplo.com', tls: { insecure: true } },
      endpoints: [{ id: 'saude', name: 'Saúde', method: 'GET', path: '/saude', insecureTls: false }]
    }
    const { base, requests } = connectorToFlows(connector)
    expect(base.defaults?.tls).toEqual({ insecure: true })
    const flow = requests[0]!
    expect(flow.nodes[0]).toMatchObject({ request: { insecureTls: false } })
    expect(requestFlowToEndpoint(flow)).toMatchObject({ id: 'saude', insecureTls: false })

    const split = splitFlow({ id: 'f', name: 'F', nodes: [{ id: 'r', name: 'R', type: 'request', request: { method: 'GET', url: 'https://x/y', insecureTls: true } }] })!
    expect(split.request.insecureTls).toBe(true)
    const back = requestToFlow(split.request, { id: 'f', name: 'F' }, { node: split.node })
    expect(back.nodes[0]).toMatchObject({ request: { insecureTls: true } })
  })
})

describe('revisão quando a IA liga a opção', () => {
  it('o endpoint com insecureTls muda a impressão do conector, mesmo sem credencial', () => {
    const doc = (insecureTls?: boolean): Connector => ({
      id: 'hml',
      name: 'HML',
      version: '1.0.0',
      config: { baseUrl: 'https://hml.exemplo.com' },
      endpoints: [{ id: 'e', name: 'E', method: 'GET', path: '/e', ...(insecureTls !== undefined && { insecureTls }) }]
    })
    expect(connectorFingerprints(new Map([['hml', doc()]]), []).get('hml')).toBeNull()
    expect(connectorFingerprints(new Map([['hml', doc(true)]]), []).get('hml')).not.toBeNull()
  })

  it('o nó com insecureTls entra no que se revisa no fluxo; sem ele, a impressão é a de antes', () => {
    const flow = (insecureTls?: boolean): Flow => ({
      id: 'f',
      name: 'F',
      nodes: [
        { id: 'py', name: 'Py', type: 'python', python: { code: 'print(1)' } },
        { id: 'r', name: 'R', type: 'request', request: { method: 'GET', url: 'https://x', ...(insecureTls !== undefined && { insecureTls }) } }
      ]
    })
    expect(codeFingerprint(flow())).toBe(JSON.stringify([['py', { code: 'print(1)' }]]))
    expect(codeFingerprint(flow(false))).toBe(codeFingerprint(flow()))
    expect(codeFingerprint(flow(true))).not.toBe(codeFingerprint(flow()))
    expect(codeFingerprint({ id: 'g', name: 'G', nodes: [{ id: 'r', name: 'R', type: 'request', request: { method: 'GET', url: 'https://x', insecureTls: true } }] })).not.toBe('')
  })
})
