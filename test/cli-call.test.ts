import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { contractText } from '@vvpost/core/docs/facts/contract-format'
import { main, type Io } from '../src/main/cli'

// vvpost call: o execute_dry_run pelo terminal. O agente chama a API sem carregar ferramenta do MCP, com as
// mesmas travas: a credencial vem do cofre e não aparece, a produção só aceita --plan, dado pessoal sai mascarado.
const SECRET = `k-${randomBytes(8).toString('hex')}`
const CPF = '123.456.789-09'
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const pedidos = [
  { id: 'p1', status: 'cancelado', motivo: 'endereço errado', totalCentavos: 1000, cpf: CPF },
  { id: 'p2', status: 'cancelado', motivo: 'endereço errado', totalCentavos: 2500, cpf: CPF },
  { id: 'p3', status: 'cancelado', motivo: 'desistiu', totalCentavos: 700, cpf: CPF }
]

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-call-'))
  dirs.push(dir)
  const env = (id: string, name: string) => ({
    id,
    name,
    variables: { BASE_URL: { type: 'string', value: `https://${id}.exemplo.com` }, API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } }
  })
  const files: Record<string, unknown> = {
    // O workspace fica em api/, dentro do repositório: o call acha sozinho, da raiz.
    'api/connectors/loja.connector.vvpost.json': {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}', headers: { 'x-api-key': '{{API_KEY}}' } },
      endpoints: [
        {
          id: 'listarPedidos',
          name: 'Pedidos',
          method: 'GET',
          path: '/pedidos',
          query: { status: 'aberto' },
          examples: [
            {
              id: 'ok',
              name: '200',
              status: 200,
              body: { pedidos: [] },
              schema: { type: 'object', properties: { pedidos: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, cpf: { type: 'string', 'x-sensitive': 'cpf' }, totalCentavos: { type: 'integer' } } } } } }
            }
          ]
        },
        { id: 'obterPedido', name: 'Pedido', method: 'GET', path: '/pedidos/{id}' }
      ]
    },
    'api/environments/homolog.env.json': env('homolog', 'Homologação'),
    'api/environments/producao.env.json': env('producao', 'Produção'),
    'api/.vvpost/secrets.local.json': { homolog: { API_KEY: SECRET }, producao: { API_KEY: SECRET } }
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

function fakeApi() {
  const sent: HttpRequestInput[] = []
  const reply = (status: number, body: unknown): HttpResult => {
    const text = JSON.stringify(body)
    return {
      ok: true,
      response: { status, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 5 } }
    }
  }
  return {
    sent,
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      const key = input.headers.find((h) => h.name.toLowerCase() === 'x-api-key')?.value
      if (key !== SECRET) return reply(401, { erro: 'sem chave' })
      const url = new URL(input.url)
      if (url.pathname === '/pedidos') return reply(200, { pedidos: pedidos.filter((p) => p.status === url.searchParams.get('status')) })
      if (url.pathname.startsWith('/pedidos/')) return reply(404, { erro: 'não existe', chaveRecebida: key })
      return reply(404, {})
    },
    cancel: () => {}
  }
}

async function run(args: string[], cwd: string, http = fakeApi()) {
  let out = ''
  let err = ''
  const io: Io = {
    stdout: (s) => (out += s),
    stderr: (s) => (err += s),
    env: { VVPOST_MCP_HISTORY: '0', VVPOST_MCP_ACTIVITY: '0', VVPOST_VAULT_DIR: join(cwd, '.cofre-vazio'), LANG: 'pt_BR.UTF-8' },
    cwd,
    isTTY: false,
    appDir: cwd,
    http: http as unknown as Io['http']
  }
  const code = await main(['call', ...args], io)
  return { code, out, err, sent: http.sent }
}

describe('vvpost call', () => {
  it('sem argumentos lista ambientes, endpoints com a query padrão e a forma da resposta', async () => {
    const r = await run([], repo())
    expect(r.code).toBe(0)
    expect(r.out).toContain('Ambientes: homolog, producao (protegido: só --plan)')
    expect(r.out).toContain('loja.listarPedidos  GET /pedidos ?status (padrão aberto) → {pedidos[]{id, cpf, totalCentavos:int}}')
    expect(r.out).toContain('loja.obterPedido  GET /pedidos/{id}')
  })

  it('acha o endpoint de um conector filho, que tem ponto no id', async () => {
    const dir = repo()
    writeFileSync(
      join(dir, 'api/connectors/loja.extra.connector.vvpost.json'),
      `${JSON.stringify({ id: 'loja.extra', name: 'Extra', version: '1.0.0', extends: 'loja', endpoints: [{ id: 'listarCupons', name: 'Cupons', method: 'GET', path: '/cupons' }] }, null, 2)}\n`
    )
    const r = await run(['loja.extra.listarCupons'], dir)
    expect(r.err).not.toContain('não existe')
    expect(new URL(r.sent[0]!.url).pathname).toBe('/cupons')
  })

  it('chama com a chave do cofre, sem mostrá-la, e faz a conta com --where e --sum na lista da resposta', async () => {
    const r = await run(['listarPedidos', '-q', 'status=cancelado', '--where', 'motivo=endereço errado', '--count', '--sum', 'totalCentavos'], repo())
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toContain('200 GET /pedidos?status=cancelado (homolog)')
    expect(JSON.parse(r.out.split('\n')[1]!)).toEqual({ rows: 3, matched: 2, count: 2, sum: { totalCentavos: 3500 } })
    expect(r.sent[0]!.headers.find((h) => h.name === 'x-api-key')?.value).toBe(SECRET)
    expect(r.out).not.toContain(SECRET)
  })

  it('mascara o dado pessoal do corpo e respeita o --select', async () => {
    const r = await run(['loja.listarPedidos', '-q', 'status=cancelado', '--select', 'pedidos[].id,pedidos[].cpf'], repo())
    expect(r.code).toBe(0)
    expect(r.out).not.toContain(CPF)
    expect(r.out).toContain('REDACTED')
    expect(r.out).toContain('"id":"p1"')
  })

  it('a chave que a API devolve no corpo sai mascarada; 404 sai com código 1', async () => {
    const r = await run(['GET', '/pedidos/p9'], repo())
    expect(r.code).toBe(1)
    expect(r.out).toContain('404 GET /pedidos/p9 (homolog)')
    expect(r.out).not.toContain(SECRET)
  })

  it('ambiente protegido: recusa com código 3 e nada é enviado; --plan só monta', async () => {
    const dir = repo()
    const r = await run(['listarPedidos', '--env', 'producao'], dir)
    expect(r.code).toBe(3)
    expect(r.err).toContain('ambiente protegido')
    expect(r.err).toContain('--plan')
    expect(r.sent).toHaveLength(0)
    const plan = await run(['listarPedidos', '--env', 'producao', '--plan'], dir)
    expect(plan.code).toBe(0)
    expect(plan.sent).toHaveLength(0)
    expect(plan.out).not.toContain(SECRET)
  })

  it('erros de uso dizem o que existe', async () => {
    const dir = repo()
    expect((await run(['listar'], dir)).err).toContain('loja.listarPedidos')
    expect((await run(['listarPedidos', '-q', 'status'], dir)).err).toContain('chave=valor')
    expect((await run(['--help'], dir)).out).toContain('vvpost call <endpoint>')
  })
})

describe('os mesmos ganhos pelo MCP', () => {
  const mcp = async (dir: string, name: string, args: Record<string, unknown>, http = fakeApi()) => {
    const { createMcpServer } = await import('../src/main/mcp/server')
    const { createAuthEngine } = await import('@vvpost/core/connectors/auth')
    const server = createMcpServer({ workspaceDir: join(dir, 'api'), http: http as never, auth: createAuthEngine(), trackExternalEdits: false })
    const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
    return { text: r.result.content[0]!.text, isError: !!r.result.isError, sent: http.sent }
  }

  it('get_api_catalog { view: "summary" } traz a query padrão, a resposta, os campos e o ambiente protegido', async () => {
    const r = JSON.parse((await mcp(repo(), 'get_api_catalog', { view: 'summary' })).text)
    expect(r.connectors[0].routes).toContain('listarPedidos: GET /pedidos ?status (padrão aberto) → {pedidos[]{id, cpf, totalCentavos:int}}')
    expect(r.protectedEnvironments).toEqual(['producao'])
  })

  it('get_api_catalog { view: "ob" } devolve o contrato em texto puro, sem segredo, e um conector com connectorId', async () => {
    const dir = repo()
    const r = await mcp(dir, 'get_api_catalog', { view: 'ob' })
    expect(r.isError, r.text).toBe(false)
    expect(r.text.startsWith('openbackend 0 ')).toBe(true)
    expect(r.text).toContain('  GET /pedidos listarPedidos')
    expect(r.text).not.toContain('REQUIRED_SECRET')
    // O que o OB não descreve vem em comentários no fim, para a visão substituir o resumo em JSON.
    expect(r.text).toContain('# ambientes protegidos (só com confirmação): producao')
    const um = await mcp(dir, 'get_api_catalog', { view: 'ob', connectorId: 'loja' })
    expect(um.text).toContain('connector loja')
    const nada = await mcp(dir, 'get_api_catalog', { view: 'ob', connectorId: 'nao-existe' })
    expect(nada.isError).toBe(true)
  })

  it('get_api_catalog { view: "ob" } traz o contrato do backend (contrato.obk) junto, sem precisar ler o arquivo', async () => {
    const dir = repo()
    writeFileSync(join(dir, 'api/contrato.obk'), contractText('contrato.obk', { objects: { table: { pedidos: { summary: 'Os pedidos da loja' } } } } as never))
    const r = await mcp(dir, 'get_api_catalog', { view: 'ob' })
    expect(r.text).toContain('# contrato do backend: contrato.obk (edite com edit_project upsertBackend)')
    expect(r.text).toContain('pedidos')
    expect(r.text).toContain('Os pedidos da loja')
  })

  it('contrato grande: a view ob traz o resumo, e find_references e replace_references apontam o renameBackend', async () => {
    const dir = repo()
    const tables = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`tabela_${i}`, { summary: `A tabela número ${i} do contrato grande` }]))
    tables['payment_transactionevent'] = { summary: 'Eventos de pagamento' }
    writeFileSync(join(dir, 'api/contrato.obk'), contractText('contrato.obk', { objects: { table: tables } } as never))
    const ob = await mcp(dir, 'get_api_catalog', { view: 'ob' })
    expect(ob.text).toContain('Grande demais para vir inteiro')
    expect(ob.text).toContain('table 401')
    expect(ob.text).not.toContain('Eventos de pagamento')

    const found = JSON.parse((await mcp(dir, 'find_references', { terms: ['payment_transactionevent'] })).text)
    expect(found.count).toBeGreaterThan(0)
    expect(found.matches[0].file).toBe('contrato.obk')
    expect(found.contract.objects[0].rename).toEqual({ op: 'renameBackend', kind: 'table', name: 'payment_transactionevent', newName: '<novo nome>' })

    const dry = JSON.parse((await mcp(dir, 'replace_references', { from: 'payment_transactionevent', to: 'payment_transactionevent_v2', in: ['contrato.obk'], dryRun: true })).text)
    expect(dry.note).toContain('renameBackend')
    expect(dry.contract.objects[0].rename.newName).toBe('payment_transactionevent_v2')
  })

  it('execute_dry_run aceita "<conector>.<endpoint>" ou o id único, sem connectorId', async () => {
    const dir = repo()
    const a = await mcp(dir, 'execute_dry_run', { environmentIds: ['homolog'], request: { endpointId: 'loja.listarPedidos', overrides: { query: { status: 'cancelado' } }, aggregate: { from: 'pedidos[]', sum: ['totalCentavos'] } } })
    expect(a.isError).toBe(false)
    expect(JSON.parse(a.text).results[0].aggregate).toMatchObject({ count: 3, sum: { totalCentavos: 4200 } })
    const b = await mcp(dir, 'execute_dry_run', { environmentIds: ['homolog'], request: { endpointId: 'obterPedido', overrides: { pathParams: { id: 'p1' } } } })
    expect(JSON.parse(b.text).results[0].status).toBe(404)
    const c = await mcp(dir, 'execute_dry_run', { environmentIds: ['homolog'], request: { endpointId: 'nada' } })
    expect(c.isError).toBe(true)
    expect(c.text).toContain('conectores: loja')
  })

  it('conector filho tem ponto no id: "<pai>.<filho>.<endpoint>" e "<filho>.<endpoint>" acham o endpoint', async () => {
    const dir = repo()
    writeFileSync(
      join(dir, 'api/connectors/loja.pedidos.connector.vvpost.json'),
      JSON.stringify({ id: 'loja.pedidos', extends: 'loja', name: 'Pedidos', version: '1.0.0', endpoints: [{ id: 'umPedido', name: 'Um', method: 'GET', path: '/pedidos/{id}' }] })
    )
    for (const endpointId of ['loja.pedidos.umPedido', 'pedidos.umPedido']) {
      const r = await mcp(dir, 'execute_dry_run', { environmentIds: ['homolog'], request: { endpointId, overrides: { pathParams: { id: 'p1' } } } })
      expect(r.isError, r.text).toBe(false)
      expect(JSON.parse(r.text).results[0].request.url).toContain('/pedidos/p1')
    }
  })
})
