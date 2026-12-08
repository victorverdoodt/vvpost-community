import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { codeDrift, normalizePath, readCodeHttp } from '@vvpost/core/docs/code-http'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function repo(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-code-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return dir
}

const routes = (h: { routes: { method: string; path: string }[] }) => h.routes.map((r) => `${r.method} ${r.path}`).sort()
const calls = (h: { calls: { method: string; path: string }[] }) => h.calls.map((r) => `${r.method} ${r.path}`).sort()

describe('rotas e chamadas HTTP do código', () => {
  it('node:http com o roteamento à mão: pathname === e pathname.match, o método na condição ou no bloco', async () => {
    const dir = repo({
      'src/server.js': [
        "const server = http.createServer(async (req, res) => {",
        "  const { pathname } = new URL(req.url, 'http://x')",
        "  if (req.method === 'GET' && pathname === '/profissionais') return listar(res)",
        "  if (pathname === '/consultas') {",
        "    if (req.method === 'GET') return listarConsultas(res)",
        "    if (req.method === 'POST') return criar(req, res)",
        "  }",
        "  const m = pathname.match(/^\\/consultas\\/([^/]+)\\/cancelar$/)",
        "  if (m && req.method === 'POST') return cancelar(m[1], res)",
        "  const p = /^\\/profissionais\\/([^/]+)$/.exec(pathname)",
        "  if (p) return obter(p[1], res)",
        "  if (req.method === 'DELETE') {",
        "    if (pathname === '/agenda') return limpar(res)",
        "  }",
        "  if (pathname === '/') return res.end()",
        "})"
      ].join('\n'),
      // O despachante noutro arquivo, com o método por parâmetro e o caminho em `caminho` (o agente escreve assim).
      'src/servidor.js': [
        "export function despachar(method, url, corpo) {",
        "  const caminho = url.pathname.replace(/\\/+$/, '') || '/'",
        "  if (caminho === '/medicos' && method === 'GET') return [200, []]",
        "  let m",
        "  if ((m = caminho.match(/^\\/medicos\\/([^/]+)\\/agenda$/)) && method === 'PUT') return [200, corpo]",
        "}"
      ].join('\n'),
      // O front que compara a URL da tela não tem rota.
      'src/tela.js': "if (location.pathname === '/login') voltar()\n"
    })
    expect(routes(await readCodeHttp(dir))).toEqual(['DELETE /agenda', 'GET /consultas', 'GET /medicos', 'GET /profissionais', 'GET /profissionais/{}', 'POST /consultas', 'POST /consultas/{}/cancelar', 'PUT /medicos/{}/agenda'])
  })

  it('lê os frameworks comuns e ignora os testes', async () => {
    const dir = repo({
      'src/express.js': "app.get('/pedidos', h)\nrouter.post(`/pedidos/:id/cancelar`, h)\n",
      'src/tabela.js': "const rotas = [\n  ['GET', /^\\/produtos$/, f],\n  ['POST', /^\\/pedidos\\/([\\w-]+)\\/cancelamento$/, f],\n  ['DELETE', '/carrinho/{id}', f]\n]\n",
      // O agente escreve o parâmetro como classe com barra ([^/]+) e às vezes com nome (?<id>...).
      'src/agenda.js': "const rotas = [\n  ['GET', /^\\/consultas\\/([^/]+)$/, f],\n  ['POST', /^\\/consultas\\/(?<id>[^/]+)\\/cancelamento$/, f]\n]\n",
      'Api/Program.cs': 'app.MapGet("/pacientes/{id:guid}", h);\napp.MapPost("pacientes", h);\n',
      'Api/Controller.cs': '[HttpPut("contas/{id}")]\n',
      'svc/Ctl.java': '@GetMapping("/v1/itens")\n@PostMapping(value = "/v1/itens")\n',
      'py/main.py': '@app.get("/saude")\n@bp.route("/login", methods=["POST"])\n',
      'go/main.go': 'mux.HandleFunc("PATCH /perfil/{id}", h)\n',
      'src/frete.js': "await fetch(`${base}/cotacoes`, { method: 'POST', body })\nawait axios.get(BASE + '/x')\nawait got.get(`${url}/rastreio/${id}`)\n",
      'Api/Cliente.cs': 'await http.PostAsJsonAsync($"{baseUrl}/cobrancas", req);\n',
      'test/app.test.js': "app.get('/so-no-teste', h)\n",
      'src/app.spec.ts': "app.get('/tambem-teste', h)\n"
    })
    const h = await readCodeHttp(dir)
    expect(routes(h)).toEqual([
      'DELETE /carrinho/{}',
      'GET /consultas/{}',
      'GET /pacientes/{}',
      'GET /pedidos',
      'GET /produtos',
      'GET /saude',
      'GET /v1/itens',
      'PATCH /perfil/{}',
      'POST /consultas/{}/cancelamento',
      'POST /login',
      'POST /pacientes',
      'POST /pedidos/{}/cancelamento',
      'POST /pedidos/{}/cancelar',
      'POST /v1/itens',
      'PUT /contas/{}'
    ])
    expect(calls(h)).toEqual(['GET /rastreio/{}', 'POST /cobrancas', 'POST /cotacoes'])
  })

  it('frameworks com prefixo em outra linha: NestJS, Spring, Rails, rota por arquivo, gRPC e grupos (Go, MapGroup)', async () => {
    const dir = repo({
      'src/articles.controller.ts': "@Controller('articles')\nexport class ArticlesController {\n  @Get()\n  list() {}\n  @Post(':slug/comments')\n  comment() {}\n}\n",
      'src/main/java/OwnerController.java': '@RestController\n@RequestMapping("/owners")\nclass OwnerController {\n  @GetMapping\n  List<Owner> all() {}\n  @PostMapping("/{ownerId}/pets")\n  Pet add() {}\n}\n',
      'config/routes.rb': "Rails.application.routes.draw do\n  get '/about', to: 'pages#about'\n  resources :posts, only: [:index, :show] do\n    resources :comments, only: [:create]\n  end\n  namespace :admin do\n    post 'reindex', to: 'search#reindex'\n  end\nend\n",
      'packages/medusa/src/api/admin/products/[id]/route.ts': 'export const GET = async () => {}\nexport async function DELETE() {}\n',
      'web/app/(loja)/api/carrinho/route.ts': 'export async function POST() {}\n',
      'protos/demo.proto': 'syntax = "proto3";\npackage hipstershop;\nservice CartService {\n  rpc AddItem(AddItemRequest) returns (Empty) {}\n  rpc GetCart(GetCartRequest) returns (Cart) {}\n}\nmessage Empty {}\n',
      'routers/web.go':
        'm.Get("/explore/repos", explore.Repos)\nm.Post("/user/login", auth.SignInPost)\nm.Group("/repos/{owner}", func() {\n\tm.Get("/issues", h)\n\tm.Group("/settings", func() {\n\t\tm.Combo("/hooks").Get(h).Post(bind(f{}), h)\n\t}, reqAdmin)\n})\nm.Get("/fim", h)\n',
      'Catalog/Api.cs': 'var api = app.MapGroup("api/catalog");\nvar v2 = api.MapGroup("v2");\napi.MapGet("/items/{id:int}", h);\nv2.MapDelete("/items/{id}", h);\n'
    })
    expect(routes(await readCodeHttp(dir))).toEqual([
      'DELETE /admin/products/{}',
      'DELETE /api/catalog/v2/items/{}',
      'GET /about',
      'GET /admin/products/{}',
      'GET /api/catalog/items/{}',
      'GET /articles',
      'GET /explore/repos',
      'GET /fim',
      'GET /owners',
      'GET /posts',
      'GET /posts/{}',
      'GET /repos/{}/issues',
      'GET /repos/{}/settings/hooks',
      'POST /admin/reindex',
      'POST /api/carrinho',
      'POST /articles/{}/comments',
      'POST /hipstershop.cartservice/additem',
      'POST /hipstershop.cartservice/getcart',
      'POST /owners/{}/pets',
      'POST /posts/{}/comments',
      'POST /repos/{}/settings/hooks',
      'POST /user/login'
    ])
  })

  it('openapi-fetch (api.GET em maiúsculas) é chamada, não rota; Gin (r.GET) continua rota', async () => {
    const dir = repo({
      'src/tela.tsx': "await ok(api.DELETE('/contas/certificado'))\nconst r = api.GET('/pacientes/{pacienteId}', { params })\nawait meuClient.POST('/anexos')\n",
      'go/main.go': 'r.GET("/saude", h)\n',
      'src/server.js': "app.get('/pedidos', h)\n"
    })
    const h = await readCodeHttp(dir)
    expect(routes(h)).toEqual(['GET /pedidos', 'GET /saude'])
    expect(calls(h)).toEqual(['DELETE /contas/certificado', 'GET /pacientes/{}', 'POST /anexos'])
  })

  it('normaliza os parâmetros de cada estilo', () => {
    expect(['/a/:id', '/a/{id}', '/a/<int:id>', '/a/${id}', '/A/{id:guid}/', '/a/{id}?x=1'].map(normalizePath)).toEqual(Array(6).fill('/a/{}'))
  })

  it('o drift: rota sem endpoint, endpoint sem rota e chamada sem conector; catálogo só de terceiros não acusa rotas', () => {
    const http = {
      files: 2,
      routes: [
        { method: 'GET' as const, path: '/pedidos', file: 'src/app.js', line: 1 },
        { method: 'POST' as const, path: '/pedidos', file: 'src/app.js', line: 2 },
        { method: 'GET' as const, path: '/rastreio/{}', file: 'src/app.js', line: 3 }
      ],
      calls: [
        { method: 'POST' as const, path: '/cotacoes', file: 'src/frete.js', line: 4 },
        { method: 'POST' as const, path: '/coletas', file: 'src/frete.js', line: 9 }
      ]
    }
    const loja = [
      { connectorId: 'loja', endpointId: 'listar', method: 'GET', paths: ['/pedidos'], file: 'connectors/loja.json' },
      { connectorId: 'loja', endpointId: 'criar', method: 'POST', paths: ['/pedidos'], file: 'connectors/loja.json' },
      { connectorId: 'loja', endpointId: 'cancelar', method: 'POST', paths: ['/pedidos/{id}/cancelar'], file: 'connectors/loja.json' }
    ]
    const transnorte = [{ connectorId: 'transnorte', endpointId: 'cotar', method: 'POST', paths: ['/v2/cotacoes', '/cotacoes'], file: 'connectors/tn.json' }]
    const items = codeDrift(http, [...loja, ...transnorte]).map((i) => `${i.code} ${i.file}:${i.line ?? '-'} ${i.label}`)
    expect(items).toEqual([
      'code-route-undocumented src/app.js:3 GET /rastreio/{}',
      'code-route-missing connectors/loja.json:- loja/cancelar',
      'code-call-undocumented src/frete.js:9 POST /coletas'
    ])
    expect(codeDrift(http, transnorte).map((i) => i.code)).toEqual([])
  })

  it('no lint do workspace, com o arquivo relativo ao workspace', async () => {
    const dir = repo({
      'src/app.js': "app.get('/pedidos', h)\napp.post('/pedidos', h)\napp.get('/pedidos/:id/rastreio', h)\n",
      'api/connectors/loja.connector.vvpost.json': {
        id: 'loja',
        name: 'Loja',
        version: '1.0.0',
        config: { baseUrl: 'https://loja.example' },
        endpoints: [
          { id: 'listar', name: 'Listar', method: 'GET', path: '/pedidos' },
          { id: 'criar', name: 'Criar', method: 'POST', path: '/pedidos' }
        ]
      }
    })
    const { findings } = await lintWorkspace(join(dir, 'api'))
    expect(findings.filter((f) => f.code.startsWith('code-')).map((f) => `${f.severity} ${f.code} ${f.file}:${f.line}`)).toEqual(['warn code-route-undocumented ../src/app.js:3'])
  })
})
