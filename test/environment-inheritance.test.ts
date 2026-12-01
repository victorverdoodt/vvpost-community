import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { activeEnvironmentId } from '@vvpost/core/connectors/active-environment'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { sendHeadless } from '@vvpost/core/connectors/headless'
import { summarizeWorkspace } from '@vvpost/core/connectors/summary'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { checkReadiness } from '@vvpost/core/readiness'
import { missingVariable } from '../src/renderer/src/design-system/feedback/errors'
import { newDraft } from '../src/renderer/src/modules/quick-request/draft'
import { pendingVariables } from '../src/renderer/src/modules/quick-request/pending-secrets'

// O GET de um conector do Compartilhado, aberto num projeto, herda o ambiente do projeto: a
// {{BASE_URL}} vem do ambiente do projeto (que complementa o da raiz), e a mesma regra vale no
// envio, na prontidão do CLI e do MCP e no aviso do Quick Request.

let root = ''
let ws: LoadedWorkspace
const put = (path: string, data: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), JSON.stringify(data, null, 2))
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vvpost-env-inherit-'))
  put('connectors/api.connector.vvpost.json', {
    id: 'api',
    name: 'API',
    version: '1.0.0',
    config: { baseUrl: '{{BASE_URL}}', headers: { 'X-Tenant': '{{TENANT}}' } },
    endpoints: [{ id: 'status', name: 'Status', method: 'GET', path: '/status', scenarios: [] }]
  })
  // Na raiz o ambiente só tem o tenant; a URL quem define é o projeto.
  put('environments/local.env.json', { id: 'local', name: 'Local', variables: { TENANT: { type: 'string', value: 't1' } } })
  put('app/vvpost.project.json', { id: 'app', name: 'App' })
  put('app/environments/local.env.json', { id: 'local', name: 'Local', variables: { BASE_URL: { type: 'string', value: 'http://projeto.test' } } })
  put('app/environments/vazio.env.json', { id: 'vazio', name: 'Vazio', variables: {} })
  ws = await loadWorkspace(join(root, 'app'))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const sent: HttpRequestInput[] = []
const http = {
  send: async (req: HttpRequestInput): Promise<HttpResult> => {
    sent.push(req)
    return { ok: true, response: { status: 200, statusText: 'OK', headers: [], body: '{}', sizeBytes: 2, timings: { totalMs: 1 } } } as unknown as HttpResult
  }
}
const get = (environmentId?: string) =>
  sendHeadless(
    { id: 'r', method: 'GET', url: '/status', headers: [], connectorId: 'api', ...(environmentId !== undefined && { environmentId }) },
    { workspace: ws, auth: createAuthEngine(), http }
  )

describe('herança de ambiente do projeto no conector', () => {
  it('o conector do Compartilhado usa a BASE_URL do ambiente do projeto e o TENANT da raiz', async () => {
    sent.length = 0
    const result = await get('local')
    expect(result.ok).toBe(true)
    expect(sent[0]!.url).toBe('http://projeto.test/status')
    expect(sent[0]!.headers).toEqual(expect.arrayContaining([{ name: 'X-Tenant', value: 't1' }]))
  })

  it('sem ambiente, o erro diz qual ambiente do projeto define a variável', async () => {
    const result = await get()
    expect(result.ok).toBe(false)
    const message = !result.ok ? result.error.message : ''
    expect(message).toContain('{{BASE_URL}} sem ambiente ativo')
    expect(message).toContain('"local"')
    // O erro leva ao Secrets na variável, como o de ambiente que não a define.
    expect(missingVariable('CONFIG_ERROR', message)).toEqual({ name: 'BASE_URL', secret: false })
  })

  it('num ambiente que não a define, o erro diz onde ela está', async () => {
    const result = await get('vazio')
    expect(!result.ok && result.error.message).toContain('não definida no ambiente "vazio" (definida em "local")')
  })

  it('a prontidão (CLI e MCP) bloqueia com a mesma mensagem do envio', async () => {
    const report = await checkReadiness(ws, { probe: false, environmentIds: ['local', 'vazio'] })
    const local = report.environments.find((e) => e.id === 'local')!
    expect(local.findings.filter((f) => f.code === 'undefined-variable')).toEqual([])
    const vazio = report.environments.find((e) => e.id === 'vazio')!
    const sent = await get('vazio')
    const finding = vazio.findings.find((f) => f.code === 'undefined-variable' && f.variable === 'BASE_URL')!
    expect(finding.message).toBe(`api: ${!sent.ok && sent.error.message}`)
  })

  it('o aviso do Quick Request usa a mesma regra: sem ambiente lista o que falta e onde existe', () => {
    const catalog = summarizeWorkspace(ws)
    const connector = catalog.connectors.find((c) => c.id === 'api')!
    const draft = { ...newDraft(), url: '/status', endpointId: 'status' }
    const local = catalog.environments.find((e) => e.id === 'local')!
    const vazio = catalog.environments.find((e) => e.id === 'vazio')!
    expect(local.variables).toEqual(['BASE_URL', 'TENANT'])
    expect(pendingVariables(local, catalog.environments, draft, connector)).toEqual([])
    expect(pendingVariables(null, catalog.environments, draft, connector)).toEqual([
      { name: 'BASE_URL', definedIn: ['Local'] },
      { name: 'TENANT', definedIn: ['Local'] }
    ])
    expect(pendingVariables(vazio, catalog.environments, draft, connector).map((v) => v.name)).toEqual(['BASE_URL', 'TENANT'])
  })

  it('variável da aba que nenhum ambiente declara não vira aviso (pode vir da preparação)', () => {
    const catalog = summarizeWorkspace(ws)
    const local = catalog.environments.find((e) => e.id === 'local')!
    const draft = { ...newDraft(), url: 'http://x.test/{{PEDIDO_ID}}' }
    expect(pendingVariables(local, catalog.environments, draft, null)).toEqual([])
  })
})

describe('activeEnvironmentId', () => {
  const ids = ['local', 'hml']
  it('vale o pedido quando o projeto tem o ambiente', () => expect(activeEnvironmentId(ids, 'hml')).toBe('hml'))
  it('"" é sem ambiente de propósito', () => expect(activeEnvironmentId(ids, '')).toBe(''))
  it('sem pedido, o primeiro do projeto', () => {
    expect(activeEnvironmentId(ids, null)).toBe('local')
    expect(activeEnvironmentId(ids, undefined)).toBe('local')
  })
  it('o lembrado de outro projeto cai no primeiro deste', () => expect(activeEnvironmentId(ids, 'prod-de-outro')).toBe('local'))
  it('projeto sem ambientes: sem ambiente', () => expect(activeEnvironmentId([], 'local')).toBe(''))
})
