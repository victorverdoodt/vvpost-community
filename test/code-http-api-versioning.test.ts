import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { codeDrift, readCodeHttp, type CatalogEndpoint } from '@vvpost/core/docs/code-http'
import { versionLabel } from '../packages/extractors/src/api-versioning'

/**
 * ASP.NET API Versioning (Asp.Versioning): a rota `api/v{version:apiVersion}/x` vira a versão concreta (`/api/v1/x`),
 * uma rota por versão que a ação atende, e o mesmo caminho em duas versões por query ou header é uma rota só. Antes,
 * o segmento saía como `v{}` e o catálogo (`/api/v1/x`) e o código pareciam duas APIs diferentes.
 */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-apiversion-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), data)
  }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return dir
}

const routes = (h: { routes: { method: string; path: string }[] }) => h.routes.map((r) => `${r.method} ${r.path}`).sort()

describe('ASP.NET API Versioning nas rotas do código', () => {
  it('Minimal API com o segmento v{version:apiVersion} e sem versão declarada: a versão padrão (v1)', async () => {
    const dir = repo({
      'Api/Extensions/Versionamento.cs':
        'services.AddApiVersioning(o =>\n{\n    o.DefaultApiVersion = new ApiVersion(1, 0);\n    o.ApiVersionReader = new UrlSegmentApiVersionReader();\n});\n',
      'Api/Endpoints/PedidoEndpoints.cs': [
        'public static class PedidoEndpoints',
        '{',
        '    public static void MapPedidos(this IEndpointRouteBuilder app)',
        '    {',
        '        var pedidos = app.MapGroup("/api/v{version:apiVersion}/pedidos").RequireAuthorization();',
        '        pedidos.MapGet("/", async (IPedidos s) => Results.Ok(await s.Listar()));',
        '        pedidos.MapGet("/{id:guid}", async (Guid id, IPedidos s) =>',
        '        {',
        '            var p = await s.Obter(id);',
        '            return p is null ? Results.NotFound() : Results.Ok(p);',
        '        }).WithName("ObterPedido");',
        '        pedidos.MapPost("/", (NovoPedido p) => Results.Accepted());',
        '        app.MapGet("/api/v{version:apiVersion}/lojas/{codigo}/ativa", (string codigo) => Results.Ok());',
        '    }',
        '}',
        ''
      ].join('\n')
    })
    expect(routes(await readCodeHttp(dir))).toEqual(['GET /api/v1/lojas/{}/ativa', 'GET /api/v1/pedidos', 'GET /api/v1/pedidos/{}', 'POST /api/v1/pedidos'])
  })

  it('o DefaultApiVersion configurado em outro arquivo vale para as rotas sem versão declarada', async () => {
    const dir = repo({
      'Api/Extensions/Versionamento.cs': 'services.AddApiVersioning(options =>\n{\n    options.DefaultApiVersion = new ApiVersion(2, 0);\n});\n',
      'Api/Endpoints/Pedidos.cs': 'var pedidos = app.MapGroup("/api/v{version:apiVersion}/pedidos");\npedidos.MapGet("/", h);\n',
      'Api/Controllers/NotasController.cs': '[Route("api/v{version:apiVersion}/[controller]")]\npublic class NotasController : ControllerBase\n{\n    [HttpGet]\n    public IActionResult Listar() => Ok();\n}\n',
      'Api/Endpoints/Recibos.cs': 'var recibos = app.MapGroup("/api/v{version:apiVersion}/recibos").HasApiVersion(3.0);\nrecibos.MapGet("/", h);\n'
    })
    const h = await readCodeHttp(dir)
    expect(routes(h)).toEqual(['GET /api/v2/notas', 'GET /api/v2/pedidos', 'GET /api/v3/recibos'])
    // Dois padrões diferentes no repositório (duas APIs): fica o da biblioteca, sem chutar um deles.
    writeFileSync(join(dir, 'Api/Outra.cs'), 'o.DefaultApiVersion = new ApiVersion(4, 0);\n')
    expect(routes(await readCodeHttp(dir))).toEqual(['GET /api/v1/notas', 'GET /api/v1/pedidos', 'GET /api/v3/recibos'])
  })

  it('Minimal API com conjunto de versões, HasApiVersion no grupo e MapToApiVersion na rota', async () => {
    const dir = repo({
      'Api/Clientes.cs': [
        'var versoes = app.NewApiVersionSet()',
        '    .HasApiVersion(new ApiVersion(1, 0))',
        '    .HasApiVersion(2.0)',
        '    .ReportApiVersions()',
        '    .Build();',
        'var clientes = app.MapGroup("api/v{version:apiVersion}/clientes").WithApiVersionSet(versoes);',
        'clientes.MapGet("/", h);',
        'clientes.MapPost("/", async (NovoCliente c) =>',
        '{',
        '    await Task.Yield();',
        '    return Results.Created();',
        '}).MapToApiVersion(2.0);',
        'clientes.MapDelete("/{id}", h)',
        '    .MapToApiVersion(new ApiVersion(1, 0));',
        'var api = app.NewVersionedApi("Faturas");',
        'var faturasV3 = api.MapGroup("/api/v{version:apiVersion}/faturas").HasApiVersion(3, 0).HasDeprecatedApiVersion("2.5-beta");',
        'faturasV3.MapGet("/{id:int}", h);',
        ''
      ].join('\n')
    })
    expect(routes(await readCodeHttp(dir))).toEqual([
      'DELETE /api/v1/clientes/{}',
      'GET /api/v1/clientes',
      'GET /api/v2.5-beta/faturas/{}',
      'GET /api/v2/clientes',
      'GET /api/v3/faturas/{}',
      'POST /api/v2/clientes'
    ])
  })

  it('controller com [ApiVersion] na classe e [MapToApiVersion] na ação: uma rota por versão, sem v{}', async () => {
    const dir = repo({
      'Api/Controllers/ContasController.cs': [
        '[ApiController]',
        '[ApiVersion("1.0")]',
        '[ApiVersion("2.0", Deprecated = true)]',
        '[Route("api/v{version:apiVersion}/[controller]")]',
        'public class ContasController : ControllerBase',
        '{',
        '    [HttpGet]',
        '    public IActionResult Listar() => Ok();',
        '',
        '    [HttpGet("{id}")]',
        '    [MapToApiVersion("2.0")]',
        '    public IActionResult Obter(int id) => Ok();',
        '',
        '    [HttpPost, MapToApiVersion("1.0")]',
        '    public IActionResult Criar() => Ok();',
        '}',
        ''
      ].join('\n')
    })
    expect(routes(await readCodeHttp(dir))).toEqual(['GET /api/v1/contas', 'GET /api/v2/contas', 'GET /api/v2/contas/{}', 'POST /api/v1/contas'])
  })

  it('versão por query string ou header: o mesmo caminho em duas versões é uma rota só', async () => {
    const reader = 'options.ApiVersionReader = ApiVersionReader.Combine(new QueryStringApiVersionReader("api-version"), new HeaderApiVersionReader("X-Api-Version"));\n'
    const controller = (v: string, cls: string) =>
      `[ApiController]\n[ApiVersion("${v}")]\n[Route("api/faturas")]\npublic class ${cls} : ControllerBase\n{\n    [HttpGet]\n    public IActionResult Listar() => Ok();\n\n    [HttpGet("{id}")]\n    public IActionResult Obter(int id) => Ok();\n}\n`
    const dir = repo({
      'Api/Program.cs': reader,
      'Api/Controllers/Faturas.cs': `${controller('1.0', 'FaturasV1Controller')}\n${controller('2.0', 'FaturasV2Controller')}`,
      'Api/Controllers/FaturasV3Controller.cs': controller('3.0', 'FaturasV3Controller'),
      'Api/Recibos.cs': 'var recibos = app.NewApiVersionSet().HasApiVersion(1.0).HasApiVersion(2.0).Build();\napp.MapGet("/api/recibos", h).WithApiVersionSet(recibos);\n'
    })
    expect(routes(await readCodeHttp(dir))).toEqual(['GET /api/faturas', 'GET /api/faturas/{}', 'GET /api/recibos'])
  })

  it('com a versão concreta, o catálogo em /api/v1 e o código batem (sem rota "nova" duplicada)', async () => {
    const dir = repo({
      'Api/Endpoints/Pedidos.cs':
        'var pedidos = app.MapGroup("/api/v{version:apiVersion}/pedidos");\npedidos.MapGet("/", h);\npedidos.MapPost("/aceitar", h);\n'
    })
    const catalog: CatalogEndpoint[] = [
      { connectorId: 'loja', endpointId: 'listar', method: 'GET', paths: ['/api/v1/pedidos'], file: 'loja.json' },
      { connectorId: 'loja', endpointId: 'aceitar', method: 'POST', paths: ['/api/v1/pedidos/aceitar'], file: 'loja.json' },
      { connectorId: 'loja', endpointId: 'cancelar', method: 'DELETE', paths: ['/api/v1/pedidos/{id}'], file: 'loja.json' }
    ]
    // O conector é reconhecido como a API deste código: só o endpoint que o código não tem é acusado.
    expect(codeDrift(await readCodeHttp(dir), catalog).map((d) => `${d.code} ${d.label}`)).toEqual(['code-route-missing loja/cancelar'])
  })

  it('o rótulo da versão no caminho: maior, menor só quando não é zero, e o status', () => {
    expect(['"1.0"', '1.0', '1', '1, 0', 'new ApiVersion(1, 0)', 'new Asp.Versioning.ApiVersion(1.0)', '"1.0", Deprecated = true'].map(versionLabel)).toEqual(['1', '1', '1', '1', '1', '1', '1'])
    expect(['"2.1"', '2, 1', '"2.0-beta"', '3, 0, "rc"', '"2024-01-15"'].map(versionLabel)).toEqual(['2.1', '2.1', '2-beta', '3-rc', '2024-01-15'])
    expect(versionLabel('versaoAtual')).toBeNull()
  })
})
