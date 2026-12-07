import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { similarNameHint } from '../src/main/mcp/tools'

// O conector cita {{LOJA_API_KEY}} e o ambiente guarda LOJA_APIKEY (benchmark, B-loja consultar-chave-errada).
// O variableAliases roda aquela chamada com o nome do ambiente, sem gravar nada e sem o valor passar pela IA.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const CHAVE = 'chave-de-teste-123'
const ENV = { id: 'hml', name: 'HML', variables: { LOJA_APIKEY: { type: 'string', value: CHAVE }, PAGINA: { type: 'string', value: '10' } } }

function seeded(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-alias-'))
  dirs.push(dir)
  const files: Record<string, unknown> = {
    'connectors/loja.connector.vvpost.json': {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: 'https://loja.exemplo.com', headers: { 'x-api-key': '{{LOJA_API_KEY}}' } },
      endpoints: [{ id: 'pedidos', name: 'Pedidos', method: 'GET', path: '/pedidos' }]
    },
    'environments/hml.env.json': ENV,
    'flows/consulta.flow.vvpost.json': {
      id: 'consulta',
      name: 'Consulta',
      nodes: [{ id: 'a', name: 'Pedidos', type: 'request', request: { connector: 'loja', endpoint: 'pedidos' } }],
      edges: []
    }
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

function fakeHttp() {
  const sent: HttpRequestInput[] = []
  return {
    sent,
    cancel() {},
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      return { ok: true, response: { status: 200, statusText: 'OK', headers: [], body: '[]', sizeBytes: 2, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 1 } } }
    }
  }
}

async function call(server: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = res.result.content[0]!.text
  return { isError: res.result.isError, text, data: JSON.parse(text) }
}

const header = (input: HttpRequestInput | undefined, name: string) => input?.headers.find((h) => h.name.toLowerCase() === name)?.value

describe('variableAliases na execução', () => {
  it('sem o apelido, o erro aponta o nome parecido e a chamada que resolve', async () => {
    const dir = seeded()
    const http = fakeHttp()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const run = await call(server, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['hml'], request: { endpointId: 'pedidos' } })
    expect(run.text).toContain('{{LOJA_APIKEY}}')
    expect(run.data.variableAliasesHint).toContain('repita com variableAliases levando LOJA_API_KEY para LOJA_APIKEY')
    expect(http.sent).toEqual([])
  })

  it('com o apelido, a auth lê a variável do ambiente só nesta chamada e nada é gravado', async () => {
    const dir = seeded()
    const http = fakeHttp()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const before = readFileSync(join(dir, 'environments/hml.env.json'), 'utf8')
    const args = { connectorId: 'loja', environmentIds: ['hml'], request: { endpointId: 'pedidos' }, variableAliases: { LOJA_API_KEY: 'LOJA_APIKEY' } }
    const run = await call(server, 'execute_dry_run', args)
    expect(run.isError, run.text).toBe(false)
    expect(header(http.sent[0], 'x-api-key')).toBe(CHAVE)
    expect(run.text).not.toContain(CHAVE)
    expect(run.data.variableAliases).toEqual([{ from: 'LOJA_API_KEY', to: 'LOJA_APIKEY', environments: ['hml'] }])
    expect(run.data.variableAliasesNote).toContain('nada foi gravado')
    expect(readFileSync(join(dir, 'environments/hml.env.json'), 'utf8')).toBe(before)
    // A próxima chamada sem o apelido volta a falhar: nada ficou no workspace em cache.
    const again = await call(server, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['hml'], request: { endpointId: 'pedidos' } })
    expect(again.data.variableAliasesHint).toBeDefined()
    expect(http.sent).toHaveLength(1)
  })

  it('o execute_flow aceita o mesmo apelido', async () => {
    const dir = seeded()
    const http = fakeHttp()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const run = await call(server, 'execute_flow', { flowId: 'consulta', environmentId: 'hml', variableAliases: { LOJA_API_KEY: 'LOJA_APIKEY' } })
    expect(run.data.outcome, run.text).toBe('success')
    expect(header(http.sent[0], 'x-api-key')).toBe(CHAVE)
    expect(run.data.variableAliases).toEqual([{ from: 'LOJA_API_KEY', to: 'LOJA_APIKEY', environments: ['hml'] }])
  })

  it('recusa o que não é a variável que falta na auth do conector', async () => {
    const dir = seeded()
    const http = fakeHttp()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const base = { connectorId: 'loja', environmentIds: ['hml'], request: { endpointId: 'pedidos' } }
    const cases: [Record<string, unknown>, string][] = [
      [{ variableAliases: { OUTRA: 'LOJA_APIKEY' } }, 'o conector não cita {{OUTRA}} na auth'],
      [{ variableAliases: { LOJA_API_KEY: 'NAO_EXISTE' } }, 'não tem NAO_EXISTE (variableAliases de LOJA_API_KEY)'],
      [{ environmentIds: [], variableAliases: { LOJA_API_KEY: 'LOJA_APIKEY' } }, 'precisa de um ambiente'],
      [{ variableAliases: [] }, 'deve ser objeto'],
      // O apelido vira segredo: a IA continua sem poder citá-lo em overrides.
      [
        { variableAliases: { LOJA_API_KEY: 'LOJA_APIKEY' }, request: { endpointId: 'pedidos', overrides: { headers: { 'x-eco': '{{LOJA_API_KEY}}' } } } },
        'referencia o segredo {{LOJA_API_KEY}}'
      ]
    ]
    for (const [extra, message] of cases) {
      const run = await call(server, 'execute_dry_run', { ...base, ...extra })
      expect(run.isError, JSON.stringify(extra)).toBe(true)
      expect(run.text).toContain(message)
    }
    expect(http.sent).toEqual([])
  })

  it('recusa apelidar a variável que o ambiente já define', async () => {
    const dir = seeded()
    writeFileSync(join(dir, 'environments/hml.env.json'), JSON.stringify({ ...ENV, variables: { ...ENV.variables, LOJA_API_KEY: { type: 'string', value: 'x' } } }))
    const server = createMcpServer({ workspaceDir: dir, http: fakeHttp(), auth: createAuthEngine() })
    const run = await call(server, 'execute_dry_run', { connectorId: 'loja', environmentIds: ['hml'], request: { endpointId: 'pedidos' }, variableAliases: { LOJA_API_KEY: 'LOJA_APIKEY' } })
    expect(run.isError).toBe(true)
    expect(run.text).toContain('já define LOJA_API_KEY')
  })

  it('a dica lê a mensagem em pt-BR e em inglês', () => {
    expect(similarNameHint('variável {{A_B}} não definida no ambiente "x"; o ambiente tem {{AB}}, de nome parecido')).toContain('levando A_B para AB')
    expect(similarNameHint('variable {{A_B}} is not defined in environment "x"; the environment has {{AB}}, a similar name')).toContain('levando A_B para AB')
    expect(similarNameHint('variável {{A}} não definida')).toBeUndefined()
  })
})
