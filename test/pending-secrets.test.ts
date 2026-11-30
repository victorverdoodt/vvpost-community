import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { summarizeWorkspace } from '@vvpost/core/connectors/summary'
import type { ConnectorCatalog } from '@vvpost/core'
import { newDraft, type RequestDraft } from '../src/renderer/src/modules/quick-request/draft'
import { pendingSecrets } from '../src/renderer/src/modules/quick-request/pending-secrets'

// O aviso "Segredos sem valor" do Quick Request lista só o que a requisição usa: a cadeia do
// conector (baseUrl, headers, auth herdada com o login) e a aba, não o ambiente inteiro.

let root = ''
let catalog: ConnectorCatalog
const put = (path: string, data: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), JSON.stringify(data, null, 2))
}
const secret = { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'vvpost-pending-'))
  put('connectors/corp.connector.vvpost.json', { id: 'corp', name: 'Corp', version: '1.0.0', config: { baseUrl: '{{CORP_URL}}' }, endpoints: [] })
  // Ramo vizinho: gateway com chave própria, fora da cadeia do pedido.
  put('connectors/corp.gateway.connector.vvpost.json', {
    id: 'corp.gateway',
    name: 'Gateway',
    version: '1.0.0',
    extends: 'corp',
    config: { headers: { 'X-Gateway-Key': '{{GATEWAY_KEY}}' }, auth: { type: 'oauth2', grantType: 'client_credentials', tokenUrl: '/token', clientId: 'app', clientSecret: '{{GATEWAY_SECRET}}' } },
    endpoints: []
  })
  put('connectors/corp.pedidos.connector.vvpost.json', {
    id: 'corp.pedidos',
    name: 'Pedidos',
    version: '1.0.0',
    extends: 'corp',
    config: {
      basePath: '/pedidos',
      auth: { type: 'login', request: { method: 'POST', url: '/login', json: { user: '{{PEDIDOS_USER}}', password: '{{PEDIDOS_PASSWORD}}' } }, token: 'body.token' },
      scripts: { pre: "vv.request.headers['X-Canal'] = vv.variables.get('CANAL_KEY')" }
    },
    endpoints: []
  })
  put('connectors/corp.pedidos.chat.connector.vvpost.json', {
    id: 'corp.pedidos.chat',
    name: 'Pedidos chat',
    version: '1.0.0',
    extends: 'corp.pedidos',
    config: {},
    endpoints: [
      { id: 'desconto', name: 'Pedir desconto', method: 'POST', path: '/desconto', body: { corretor: '{{CORRETOR}}' }, scenarios: [] },
      { id: 'status', name: 'Status', method: 'GET', path: '/status', requiresAuth: false, scenarios: [] }
    ]
  })
  put('environments/hml.env.json', {
    id: 'hml',
    name: 'HML',
    variables: {
      CORP_URL: { type: 'string', value: 'https://hml.example.test' },
      GATEWAY_KEY: secret,
      GATEWAY_SECRET: secret,
      PEDIDOS_USER: { type: 'string', value: 'robo' },
      PEDIDOS_PASSWORD: secret,
      CANAL_KEY: secret,
      CORRETOR: secret,
      AVULSO: secret
    }
  })
  catalog = summarizeWorkspace(await loadWorkspace(root))
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const connector = (id: string) => catalog.connectors.find((c) => c.id === id)!
const missing = () => catalog.environments.find((e) => e.id === 'hml')!.missingSecrets
const pick = (connectorId: string, endpointId: string, extra: Partial<RequestDraft> = {}): RequestDraft => {
  const e = connector(connectorId).endpoints.find((x) => x.id === endpointId)!
  return { ...newDraft(), method: e.method, url: e.path, body: e.body ?? '', endpointId: e.id, ...extra }
}

describe('segredos pendentes da requisição', () => {
  it('o catálogo traz as variáveis da cadeia e as da auth herdada', () => {
    const chat = connector('corp.pedidos.chat')
    expect(chat.variables).toEqual(['CANAL_KEY', 'CORP_URL'])
    expect(chat.authVariables).toEqual(['PEDIDOS_PASSWORD', 'PEDIDOS_USER'])
    expect(missing()).toEqual(expect.arrayContaining(['GATEWAY_KEY', 'GATEWAY_SECRET', 'AVULSO']))
  })

  it('o endpoint mostra só o login herdado, o script da cadeia e o corpo, não os segredos dos vizinhos', () => {
    expect(pendingSecrets(missing(), pick('corp.pedidos.chat', 'desconto'), connector('corp.pedidos.chat'))).toEqual(['PEDIDOS_PASSWORD', 'CANAL_KEY', 'CORRETOR'])
  })

  it('endpoint público vai sem a auth, a não ser que a aba peça', () => {
    const chat = connector('corp.pedidos.chat')
    expect(pendingSecrets(missing(), pick('corp.pedidos.chat', 'status'), chat)).toEqual(['CANAL_KEY'])
    expect(pendingSecrets(missing(), pick('corp.pedidos.chat', 'status', { withAuth: true }), chat)).toEqual(['PEDIDOS_PASSWORD', 'CANAL_KEY'])
  })

  it('o que a aba escreve à mão conta; header desligado não', () => {
    const draft = {
      ...newDraft(),
      url: 'https://outra.example.test/{{AVULSO}}',
      headers: [
        { key: 1, enabled: false, name: 'X-Off', value: '{{GATEWAY_KEY}}' },
        { key: 2, enabled: true, name: 'X-On', value: '{{CORRETOR}}' }
      ]
    }
    expect(pendingSecrets(missing(), draft, null)).toEqual(['CORRETOR', 'AVULSO'])
    expect(pendingSecrets(missing(), newDraft(), null)).toEqual([])
  })

  it('o conector vizinho continua pedindo a própria chave', () => {
    expect(pendingSecrets(missing(), newDraft(), connector('corp.gateway'))).toEqual(['GATEWAY_KEY', 'GATEWAY_SECRET'])
  })
})
