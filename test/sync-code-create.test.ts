import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Criação "código primeiro" (descrição→serviço, 04/12): com o VVPost a criação custava US$ 0,55 contra 0,23 sem spec,
// porque o agente escrevia à mão um openapi.json da API que acabara de codar, levava recusas do import_openapi e tentava
// subir o servidor. Agora o sync_code { create } deriva o catálogo das rotas do código e das respostas da API local.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })

function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

// Uma agenda mínima no estilo que o agente escreve: tabela de rotas com regex e um erro com status e código.
const APP = `import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'

class ErroApi extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.status = status; this.codigo = codigo }
}
const consultas = []
function buscar(id) {
  const c = consultas.find((x) => x.id === id)
  if (!c) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'Consulta não encontrada.')
  return c
}
const rotas = [
  ['GET', /^\\/consultas$/, () => [200, { consultas }]],
  ['POST', /^\\/consultas$/, (_p, corpo) => {
    if (!corpo || typeof corpo.paciente !== 'string') throw new ErroApi(400, 'DADOS_INVALIDOS', 'paciente é obrigatório.')
    if (consultas.some((c) => c.inicio === corpo.inicio && c.status !== 'cancelada')) throw new ErroApi(409, 'HORARIO_OCUPADO', 'Horário ocupado.')
    const c = { id: randomUUID(), paciente: corpo.paciente, inicio: corpo.inicio, status: 'agendada' }
    consultas.push(c)
    return [201, c]
  }],
  ['GET', /^\\/consultas\\/([^/]+)$/, ([id]) => [200, buscar(id)]],
  ['POST', /^\\/consultas\\/([^/]+)\\/cancelamento$/, ([id]) => {
    const c = buscar(id)
    if (c.status === 'cancelada') throw new ErroApi(409, 'CONSULTA_JA_CANCELADA', 'Já cancelada.')
    c.status = 'cancelada'
    return [200, c]
  }]
]
createServer(async (req, res) => {
  let texto = ''
  for await (const parte of req) texto += parte
  const url = new URL(req.url, 'http://x')
  try {
    for (const [metodo, re, fn] of rotas) {
      const m = re.exec(url.pathname)
      if (m && metodo === req.method) {
        const [status, corpo] = fn(m.slice(1), texto ? JSON.parse(texto) : undefined)
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(corpo))
        return
      }
    }
    throw new ErroApi(404, 'ROTA_INEXISTENTE', 'Rota inexistente.')
  } catch (e) {
    res.writeHead(e.status ?? 500, { 'content-type': 'application/json' }).end(JSON.stringify({ erro: { codigo: e.codigo ?? 'ERRO_INTERNO', mensagem: e.message } }))
  }
}).listen(Number(process.env.PORT) || 3000, process.env.HOST)
`

function agenda(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-create-'))
  dirs.push(dir)
  write(dir, {
    'package.json': JSON.stringify({ name: 'agenda-api', description: 'Agenda de consultas', type: 'module', scripts: { start: 'node src/server.js' } }),
    'api/vvpost.docs.json': JSON.stringify({ title: 'Agenda API' }),
    'api/environments/local.env.json': JSON.stringify({ id: 'local', name: 'Local', variables: { AGENDA_URL: { type: 'string', value: 'http://127.0.0.1:3000' } } }),
    'api/docs/projeto.md': '# Agenda API\n\nA agenda de consultas da clínica.\n'
  })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  // O código entra depois do commit, como o agente o escreve: o diff do sync vê tudo como novo.
  write(dir, { 'src/server.js': APP })
  return dir
}

async function mcp(dir: string) {
  const { createMcpServer } = await import('../src/main/mcp/server')
  const { createAuthEngine } = await import('@vvpost/core/connectors/auth')
  const { createHttpDispatcher } = await import('@vvpost/core/http/dispatcher')
  const server = createMcpServer({ workspaceDir: join(dir, 'api'), codeRepo: dir, http: createHttpDispatcher(), auth: createAuthEngine(), trackExternalEdits: false })
  let id = 0
  return async (name: string, args: Record<string, unknown>) => {
    const r = (await server.handle({ jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
    return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
  }
}

// O projeto novo grava em fluxos: o conector se lê pelo workspace, como o app e o MCP o veem.
async function connector(dir: string) {
  const { loadWorkspace } = await import('@vvpost/core/connectors/workspace')
  return (await loadWorkspace(join(dir, 'api'))).connectors.get('agenda') as any
}

describe('sync_code { create }: o catálogo sai do código', () => {
  it('cria o conector com as rotas, os exemplos observados e os erros do handler, a página que cita, e nada fica pendente', async () => {
    const dir = agenda()
    const call = await mcp(dir)
    const r = await call('sync_code', { create: { connector: 'agenda', requests: { 'POST /consultas': { body: { paciente: 'Ana', inicio: '2030-01-01T10:00:00-03:00' } } } } })
    expect(r.isError).toBe(false)
    expect(r.created).toMatchObject({ connector: 'agenda', baseUrl: '{{AGENDA_URL}}', page: 'api/docs/projeto.md' })
    expect(r.created.endpoints).toEqual([
      'GET /consultas → 200',
      'POST /consultas → 201, 400 DADOS_INVALIDOS, 409 HORARIO_OCUPADO',
      'GET /consultas/{id} → 200, 404 CONSULTA_NAO_ENCONTRADA',
      'POST /consultas/{id}/cancelamento → 200, 404 CONSULTA_NAO_ENCONTRADA, 409 CONSULTA_JA_CANCELADA'
    ])
    expect(r.pending).toEqual([])

    const c = await connector(dir)
    expect(c).toMatchObject({ id: 'agenda', name: 'Agenda API', description: 'Agenda de consultas', config: { baseUrl: '{{AGENDA_URL}}' } })
    const criar = c.endpoints.find((e: { id: string }) => e.id === 'post-consultas')
    // O corpo que o agente deu vira o corpo padrão; a resposta 201 vira o exemplo com o formato.
    expect(criar.body).toEqual({ paciente: 'Ana', inicio: '2030-01-01T10:00:00-03:00' })
    const ok = criar.examples.find((x: { status: number }) => x.status === 201)
    expect(ok.schema).toMatchObject({ type: 'object', required: ['id', 'paciente', 'inicio', 'status'] })
    // O 409 não foi provocado: vem da linha do código, com a mensagem dela, no formato dos erros observados.
    const ocupado = criar.examples.find((x: { status: number }) => x.status === 409)
    expect(ocupado.body).toEqual({ erro: { codigo: 'HORARIO_OCUPADO', mensagem: 'Horário ocupado.' } })
    expect(ocupado.description).toContain('src/server.js:')
    // Só o que não depende de estado vira cenário (corpo vazio, id que não existe, a lista).
    expect(criar.scenarios.map((s: { id: string }) => s.id)).toEqual(['erro-400'])
    const ler = c.endpoints.find((e: { id: string }) => e.id === 'get-consultas-id')
    expect(ler.path).toBe('/consultas/{id}')
    expect(ler.scenarios).toEqual([expect.objectContaining({ id: 'erro-404', overrides: { pathParams: { id: 'nao-existe-vvpost' } } })])

    const page = readFileSync(join(dir, 'api/docs/projeto.md'), 'utf8')
    expect(page).toContain('{{> endpoint agenda/post-consultas-id-cancelamento}}')
    expect(page).toContain('{{> facts error}}')
    expect(page).toContain('Rotas em `src/server.js`.')

    // Os cenários gravados passam contra a API que o VVPost sobe, e o lint não acusa os erros do código.
    const run = await call('execute_dry_run', { connectorId: 'agenda', environmentIds: ['local'], startApi: true })
    expect(run.totals, JSON.stringify(run).slice(0, 1500)).toMatchObject({ failed: 0, error: 0 })
    expect(run.totals.passed).toBe(4)
    const lint = await call('lint_project', {})
    expect(JSON.stringify(lint)).not.toContain('code-error-uncataloged')
  }, 60_000)

  it('rota nova depois: create no conector que existe só acrescenta o endpoint', async () => {
    const dir = agenda()
    const call = await mcp(dir)
    expect((await call('sync_code', { create: 'agenda' })).isError).toBe(false)
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'agenda')
    write(dir, { 'src/server.js': APP.replace("  ['GET', /^\\/consultas$/", "  ['GET', /^\\/saude$/, () => [200, { ok: true }]],\n  ['GET', /^\\/consultas$/") })
    const r = await call('sync_code', { create: 'agenda' })
    expect(r.created.endpoints).toEqual(['GET /saude → 200'])
    expect((await connector(dir)).endpoints.map((e: { id: string }) => e.id)).toContain('get-saude')
    expect(readFileSync(join(dir, 'api/docs/projeto.md'), 'utf8').match(/\{\{> endpoint agenda\/get-saude\}\}/g)).toHaveLength(1)
    // Sem rota nova, diz o que fazer em vez de gravar nada.
    const again = await call('sync_code', { create: 'agenda' })
    expect(again.isError).toBe(true)
    expect(again.error).toContain('já estão no catálogo')
  }, 60_000)

  it('roteador que o extrator não lê: diz para listar as rotas em requests, e com elas cria do mesmo jeito', async () => {
    const dir = agenda()
    write(dir, {
      'src/server.js': `import { createServer } from 'node:http'
const consultas = []
const rotas = {
  'GET /consultas': () => [200, { consultas }],
  'POST /consultas': (corpo) => (corpo?.paciente ? [201, { id: String(consultas.push(corpo)), ...corpo }] : [400, { erro: { codigo: 'DADOS_INVALIDOS', mensagem: 'paciente' } }])
}
createServer(async (pedido, resposta) => {
  let texto = ''
  for await (const parte of pedido) texto += parte
  const rota = rotas[pedido.method + ' ' + new URL(pedido.url, 'http://x').pathname]
  const [status, corpo] = rota ? rota(texto ? JSON.parse(texto) : undefined) : [404, { erro: { codigo: 'ROTA_INEXISTENTE' } }]
  resposta.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(corpo))
}).listen(Number(process.env.PORT) || 3000, process.env.HOST)
`
    })
    const call = await mcp(dir)
    const none = await call('sync_code', { create: 'agenda' })
    expect(none.isError).toBe(true)
    expect(none.error).toContain('Liste cada rota em requests')
    const r = await call('sync_code', { create: { connector: 'agenda', requests: { 'GET /consultas': {}, 'POST /consultas': { body: { paciente: 'Ana' } } } } })
    expect(r.isError).toBe(false)
    expect(r.created.routes).toContain('requests')
    expect(r.created.endpoints).toEqual(['GET /consultas → 200', 'POST /consultas → 201, 400 DADOS_INVALIDOS'])
    expect(readFileSync(join(dir, 'api/docs/projeto.md'), 'utf8')).toContain('{{> endpoint agenda/post-consultas}}')
  }, 60_000)

  it('recusa o que não dá para derivar (id inválido, pedido sem método); sem a API (startApi: false fica sem exemplo)', async () => {
    const dir = agenda()
    const call = await mcp(dir)
    expect((await call('sync_code', { create: 'Agenda API' })).error).toContain('create.connector')
    expect((await call('sync_code', { create: { connector: 'agenda', requests: { consultas: {} } } })).error).toContain('MÉTODO')
    const offline = await call('sync_code', { create: { connector: 'agenda', startApi: false } })
    expect(offline.created.probe).toEqual({ skipped: 'startApi: false' })
    expect(offline.created.endpoints[0]).toBe('GET /consultas → sem resposta')
  }, 60_000)
})
