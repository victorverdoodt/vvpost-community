import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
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
