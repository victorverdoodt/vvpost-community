import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { updateVault } from '@vvpost/core/vault'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { adoptEnvironmentVariables } from '../src/main/mcp/edit-tools'

// import_openapi com derive: os cenários que a spec permite afirmar, rodados e gravados só se passam.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const erro = { description: 'Erro', content: { 'application/json': { schema: { type: 'object', required: ['erro'], properties: { erro: { type: 'string' } } } } } }
const pedido = { type: 'object', required: ['id', 'status'], properties: { id: { type: 'string' }, status: { type: 'string' } } }
const spec = {
  openapi: '3.0.3',
  info: { title: 'Loja', version: '1.0.0' },
  servers: [{ url: '{{LOJA_URL}}' }],
  paths: {
    '/pedidos': {
      post: {
        operationId: 'criarPedido',
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { type: 'object', required: ['cep'], properties: { cep: { type: 'string' } } }, example: { cep: '01001-000' } } }
        },
        responses: {
          '201': { description: 'Criado', content: { 'application/json': { schema: pedido, example: { id: 'ped-1', status: 'novo' } } } },
          '400': erro,
          '422': erro
        }
      }
    },
    '/pedidos/{id}': {
      get: {
        operationId: 'obterPedido',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Pedido', content: { 'application/json': { schema: pedido } } }, '404': erro, '409': erro }
      }
    }
  }
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-derive-'))
  dirs.push(dir)
  const files: Record<string, unknown> = {
    'environments/homolog.env.json': { id: 'homolog', name: 'Homolog', variables: { LOJA_URL: { type: 'string', value: 'https://loja.exemplo.com' } } },
    'specs/loja.json': spec
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

/** A Loja de homologação: valida o cep com 400, cria com 201, 404 para o que não existe; o formato do GET é o certo ou não. */
function fakeApi(getShape: 'certo' | 'errado') {
  const sent: HttpRequestInput[] = []
  const ok = (status: number, body: unknown): HttpResult => {
    const text = JSON.stringify(body)
    return { ok: true, response: { status, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } } }
  }
  return {
    sent,
    cancel() {},
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      const url = new URL(input.url)
      if (input.method === 'POST' && url.pathname === '/pedidos') {
        const body = JSON.parse(String(input.body ?? '{}'))
        return body.cep ? ok(201, { id: 'ped-7', status: 'novo' }) : ok(400, { erro: 'CEP_OBRIGATORIO' })
      }
      if (url.pathname === '/pedidos/ped-7') return ok(200, getShape === 'certo' ? { id: 'ped-7', status: 'novo' } : { codigo: 'ped-7', situacao: 'novo' })
      return ok(404, { erro: 'NAO_ENCONTRADO' })
    }
  }
}

async function call(s: McpServer, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'import_openapi', arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, text: res.result.content[0]!.text, data: JSON.parse(res.result.content[0]!.text) }
}

const readAll = (dir: string): unknown[] => {
  const out: unknown[] = []
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name)
      if (f.isDirectory()) walk(p)
      else if (p.endsWith('.vvpost.json')) out.push(JSON.parse(readFileSync(p, 'utf8')))
    }
  }
  walk(dir)
  return out
}

const scenariosOnDisk = (dir: string) => {
  const all: Record<string, string[]> = {}
  const walk = (d: string) => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, f.name)
      if (f.isDirectory()) walk(p)
      else if (p.endsWith('.vvpost.json')) {
        const doc = JSON.parse(readFileSync(p, 'utf8'))
        for (const e of doc.endpoints ?? []) if (e.scenarios?.length) all[e.id] = e.scenarios.map((s: { id: string }) => s.id)
        if (doc.scenarios?.length) all[doc.id] = doc.scenarios.map((s: { id: string }) => s.id)
      }
    }
  }
  walk(dir)
  return all
}

describe('import_openapi com derive', () => {
  it('grava sucesso encadeado, campo obrigatório e 404; e o que a spec documenta sem caso volta em gaps', async () => {
    const dir = workspace()
    const http = fakeApi('certo')
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const { data, text } = await call(s, { location: 'specs/loja.json', apply: true, derive: 'homolog' })
    expect(data.derived, text).toMatchObject({ environmentId: 'homolog' })
    expect(data.derived.written.map((w: string) => w.split('/').slice(1).join('/')).sort()).toEqual(
      ['criarPedido/ok', 'criarPedido/sem-cep-400', 'obterPedido/nao-encontrado', 'obterPedido/ok'].sort()
    )
    expect(data.derived.failed).toBeUndefined()
    // O 422 (outra regra, como produto inexistente) e o 409 a spec documenta e nenhum candidato cobre: o agente escreve.
    expect(data.derived.gaps).toEqual([
      { endpointId: expect.stringMatching(/criarPedido$/), statuses: [422] },
      { endpointId: expect.stringMatching(/obterPedido$/), statuses: [409] }
    ])
    expect(JSON.stringify(scenariosOnDisk(dir))).toContain('sem-cep-400')
  })

  it('a auth importada usa a credencial que o ambiente já tem, e o derive roda com ela', async () => {
    const dir = workspace()
    const env = JSON.parse(readFileSync(join(dir, 'environments/homolog.env.json'), 'utf8'))
    env.variables.LOJA_API_KEY = { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
    writeFileSync(join(dir, 'environments/homolog.env.json'), JSON.stringify(env))
    const comAuth = { ...spec, info: { title: 'Loja API', version: '1.0.0' }, security: [{ chave: [] }], components: { securitySchemes: { chave: { type: 'apiKey', in: 'header', name: 'X-Api-Key' } } } }
    writeFileSync(join(dir, 'specs/loja.json'), JSON.stringify(comAuth))
    await updateVault(dir, (store) => {
      store['homolog'] = { LOJA_API_KEY: 'chave-de-teste' }
    })
    const http = fakeApi('certo')
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const { data, text } = await call(s, { location: 'specs/loja.json', apply: true, derive: 'homolog' })
    expect(data.credentialsFromEnvironment, text).toEqual([{ connector: expect.any(String), from: 'LOJA_API_API_KEY', to: 'LOJA_API_KEY' }])
    expect(data.derived.failed, text).toBeUndefined()
    expect(data.derived.written.length).toBe(4)
    expect(http.sent.every((r) => JSON.stringify(r.headers).includes('chave-de-teste'))).toBe(true)
    expect(text).not.toContain('chave-de-teste')
  })

  it('import_postman com derive grava o sucesso que a resposta salva documenta', async () => {
    const dir = workspace()
    const collection = {
      info: { name: 'Loja', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        {
          name: 'Obter pedido',
          request: { method: 'GET', url: '{{LOJA_URL}}/pedidos/ped-7' },
          response: [{ name: 'OK', code: 200, status: 'OK', header: [{ key: 'Content-Type', value: 'application/json' }], body: '{"id":"ped-7","status":"novo"}' }]
        }
      ]
    }
    const s = createMcpServer({ workspaceDir: dir, http: fakeApi('certo') as never, auth: createAuthEngine() })
    const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'import_postman', arguments: { collection, apply: true, derive: 'homolog' } } })) as {
      result: { content: { text: string }[] }
    }
    const data = JSON.parse(res.result.content[0]!.text)
    expect(data.derived, res.result.content[0]!.text).toMatchObject({ environmentId: 'homolog', written: [expect.stringMatching(/\/ok$/)] })
    // A coleção não traz schema: o sucesso confere o formato do corpo salvo, para pegar a resposta que mudar de formato.
    expect(JSON.stringify(readAll(dir))).toContain('"operator":"matchesSchema","expected":{"type":"object","required":["id","status"]')
  })

  it('import_postman: campo do exemplo que a API não manda tira o formato, e o sucesso é gravado só com o status', async () => {
    const dir = workspace()
    const collection = {
      info: { name: 'Loja', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        {
          name: 'Obter pedido',
          request: { method: 'GET', url: '{{LOJA_URL}}/pedidos/ped-7' },
          response: [{ name: 'OK', code: 200, status: 'OK', header: [{ key: 'Content-Type', value: 'application/json' }], body: '{"id":"ped-7","status":"novo","cupom":"X"}' }]
        }
      ]
    }
    const s = createMcpServer({ workspaceDir: dir, http: fakeApi('certo') as never, auth: createAuthEngine() })
    const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'import_postman', arguments: { collection, apply: true, derive: 'homolog' } } })) as {
      result: { content: { text: string }[] }
    }
    const data = JSON.parse(res.result.content[0]!.text)
    expect(data.derived.written, res.result.content[0]!.text).toEqual([expect.stringMatching(/\/ok$/)])
    expect(JSON.stringify(readAll(dir))).not.toContain('matchesSchema')
  })

  it('a API fora do formato da spec: o sucesso não é gravado e volta em failed', async () => {
    const dir = workspace()
    const s = createMcpServer({ workspaceDir: dir, http: fakeApi('errado') as never, auth: createAuthEngine() })
    const { data, text } = await call(s, { location: 'specs/loja.json', apply: true, derive: 'homolog' })
    expect(data.derived.failed, text).toEqual([expect.objectContaining({ scenario: expect.stringMatching(/obterPedido\/ok$/), expected: 200, got: 200 })])
    expect(data.derived.written.some((w: string) => w.endsWith('obterPedido/ok'))).toBe(false)
  })
})

describe('adoptEnvironmentVariables', () => {
  const envs = [
    {
      variables: {
        LOJA_URL: { type: 'string', value: 'http://127.0.0.1:3000' },
        LOJA_API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
      }
    }
  ]
  it('só adota variável do próprio serviço: a chave da Loja nunca vai para a transportadora', () => {
    const connectors = [
      { id: 'loja-api', config: { baseUrl: 'https://api.loja.example', auth: { type: 'apiKey', name: 'X-Api-Key', in: 'header', value: '{{LOJA_API_API_KEY}}' } } },
      { id: 'transnorte', config: { baseUrl: 'https://api.transnorte.example/v2', auth: { type: 'apiKey', name: 'X-Api-Key', in: 'header', value: '{{TRANSNORTE_API_KEY}}' } } },
      { id: 'connector.loja.produtos', config: { baseUrl: '{{baseUrl}}' } }
    ]
    const r = adoptEnvironmentVariables(connectors, envs)
    expect(r.credentials).toEqual([{ connector: 'loja-api', from: 'LOJA_API_API_KEY', to: 'LOJA_API_KEY' }])
    expect(connectors[1]!.config.auth).toMatchObject({ value: '{{TRANSNORTE_API_KEY}}' })
    expect(connectors[1]!.config.baseUrl).toBe('https://api.transnorte.example/v2')
    expect(connectors[0]!.config.baseUrl).toBe('{{LOJA_URL}}')
    expect(connectors[2]!.config.baseUrl).toBe('{{LOJA_URL}}')
  })
})
