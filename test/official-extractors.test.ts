import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins'
import { extractorFactSources, OFFICIAL_EXTRACTORS } from '@vvpost/core/docs/facts/plugin-extractors'
import { readBackendFacts } from '@vvpost/core/docs/facts/read'
import { EXTRACTOR_SOURCES } from '@vvpost/extractors'
import { ecosystemOf } from '@vvpost/extractors/ecosystems'
import { validatePluginManifest } from '@vvpost/schemas'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// O script é .mjs sem tipos e fica fora dos projetos do tsc: importado pelo caminho.
const { OFFICIAL_EXTRACTOR_PACKAGES } = (await import(pathToFileURL(join(ROOT, 'scripts', 'official-extractors.mjs')).href)) as {
  OFFICIAL_EXTRACTOR_PACKAGES: { id: string; detect: string[] }[]
}
const base = mkdtempSync(join(tmpdir(), 'vvpost-official-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function write(root: string, files: Record<string, string>) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
}

// Um repositório com um pouco de cada ecossistema.
const REPO: Record<string, string> = {
  'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web" />',
  'api/Cep.cs': 'public class ViaCep(HttpClient http) : IConsultaCep\n{\n    Task X() => http.GetAsync("https://viacep.com.br/ws/1/json/");\n}\n',
  'api/Program.cs': 'builder.Services.AddHttpClient("enrichment");\nvar s3 = new AmazonS3Client(cfg["Storage:Url"]);\n',
  'api/Limpeza.cs': 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromHours(1)); }\n}\n',
  'web/package.json': '{ "name": "web" }',
  'web/src/cep.ts': "export const cep = axios.create({ baseURL: process.env.CEP_URL })\ncron.schedule('0 3 * * *', () => limpar())\n",
  'worker/pyproject.toml': '[project]\nname = "w"\n',
  'worker/app.py': 'client = httpx.Client(base_url=settings.BUREAU_URL)\n',
  'svc/pom.xml': '<project />',
  'svc/src/Correio.java': '@FeignClient(name = "correio", url = "${correio.url}")\npublic interface CorreioClient {}\n',
  'infra/main.tf': 'resource "aws_scheduler_schedule" "noturno" {\n  schedule_expression = "cron(0 3 * * ? *)"\n  schedule_expression_timezone = "America/Sao_Paulo"\n}\nresource "aws_sqs_queue" "pedidos" {\n  name = "pedidos"\n}\n',
  'api/appsettings.json': '{ "Smtp": { "Host": "smtp" } }',
  'api/Pedidos.cs': 'app.MapGet("/pedidos/{id}", (int id) => id).RequireAuthorization("Gerente");\nthrow new ErroApi(409, "PEDIDO_DUPLICADO");\npublic record PedidoCriado(int Id, string Cliente);\n',
  'web/src/rotas.ts': "router.post('/carrinho', auth, salvar)\nconst url = process.env.FRETE_URL\n",
  'worker/rotas.py': '@app.get("/saude")\ndef saude():\n    return os.environ["DB_URL"]\n',
  'svc/src/main/resources/application.yml': 'spring:\n  datasource:\n    url: x\n',
  'svc/src/Pedido.java': '@GetMapping("/v1/pedidos")\npublic List<Pedido> listar() { return null; }\n',
  'gosvc/go.mod': 'module x\n',
  'gosvc/main.go': 'mux.HandleFunc("GET /status", status)\nurl := os.Getenv("PAGAMENTO_URL")\n',
  'rb/Gemfile': "source 'https://rubygems.org'\n",
  'rb/app/models/pedido.rb': "class Pedido < ApplicationRecord\nend\nENV['REDIS_URL']\n",
  'php/composer.json': '{}',
  'php/src/Rotas.php': "<?php\n$url = getenv('ESTOQUE_URL');\n",
  'db/migrations/001_pedidos.sql': 'CREATE TABLE pedidos (id int);\n',
  'prisma/schema.prisma': 'model Cliente {\n  id Int @id\n}\n',
  '.env.example': 'FRETE_URL=\nSMTP_SENHA=\n',
  // Desde a 2.4.0: o outbox em tabela (gravação e worker), o DotNetCore.CAP e o app ligado ao VVCloud pelo código.
  'api/Pedidos/Criar.cs': 'public class CriarPedido(Db db)\n{\n  void X() { db.OutboxMessages.Add(new OutboxMessage { Type = nameof(PedidoCriado) }); }\n}\n',
  'api/Outbox/Processar.cs': 'public class ProcessarOutbox(Db db, IBus bus)\n{\n  async Task X() { var m = await db.Set<OutboxMessage>().Where(x => x.ProcessedAt == null).ToListAsync(); await bus.Publish(m); }\n}\n',
  'api/Cap.cs': 'public class Avisos(ICapPublisher cap)\n{\n  Task X() => cap.PublishAsync("pedido.pago", 1);\n  [CapSubscribe("pedido.pago")]\n  public void Pago(int id) { }\n}\n',
  'api/Nuvem.cs': 'builder.Configuration.AddVVCloud();\n'
}

describe('extratores oficiais por ecossistema (official/<id> do vvpost-plugins)', () => {
  it('o núcleo não lê código: nenhum arquivo de packages/core importa packages/extractors, e as fontes embutidas são só o schema guardado', async () => {
    const { readdirSync, readFileSync } = await import('node:fs')
    const core = join(ROOT, 'packages', 'core', 'src')
    const files = (readdirSync(core, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts'))
    expect(files.filter((f) => /(?:from|import\()\s*['"][^'"]*(?:extractors\/src|@vvpost\/extractors)/.test(readFileSync(join(core, f), 'utf8')))).toEqual([])
    const { BUILTIN_FACT_SOURCES } = await import('@vvpost/core/docs/facts/index')
    expect(BUILTIN_FACT_SOURCES.map((s) => s.id)).toEqual(['db-schema'])
  })

  it('a detecção do núcleo e os pacotes declaram os mesmos ecossistemas e arquivos-marca', () => {
    expect(OFFICIAL_EXTRACTOR_PACKAGES.map((p) => [p.id, p.detect])).toEqual(OFFICIAL_EXTRACTORS.map((x) => [x.id, [...x.detect]]))
  })

  it('cada arquivo é de um ecossistema só, e os globs do manifesto cobrem os arquivos dele', async () => {
    const { fileGlob } = await import('@vvpost/core/docs/facts/project')
    const pkgs = OFFICIAL_EXTRACTOR_PACKAGES as unknown as { extractor: string; files: string[] }[]
    for (const file of Object.keys(REPO)) {
      const eco = ecosystemOf(file)
      const owners = pkgs.filter((p) => p.files.some((g) => fileGlob(g).test(file))).map((p) => p.extractor)
      if (eco) expect(owners, file).toContain(eco)
    }
  })

  it('montados pelo script, carregados como plugin, dão os mesmos fatos que todas as fontes de packages/extractors', async () => {
    const out = join(base, 'official')
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-official-extractors.mjs'), out], { stdio: 'pipe' })
    const repo = mkdtempSync(join(base, 'repo-'))
    write(repo, REPO)
    const userData = mkdtempSync(join(base, 'ud-'))
    // A pasta montada é a pasta de plugins do usuário: o mesmo caminho de um plugin instalado.
    const manager = new PluginManager({ officialDir: join(base, 'nenhum'), userDir: out, stateFile: join(userData, 'plugins.json') })
    try {
      const entries = await manager.extractors()
      expect(entries.map((e) => e.pluginId).sort()).toEqual(OFFICIAL_EXTRACTORS.map((x) => x.id).sort())
      for (const e of entries) {
        const { readFileSync } = await import('node:fs')
        expect(validatePluginManifest(JSON.parse(readFileSync(join(out, e.pluginId, 'vvpost-plugin.json'), 'utf8'))).ok).toBe(true)
      }
      const sources = entries.flatMap((e) => extractorFactSources(e).sources)
      const viaPlugin = await readBackendFacts(repo, { sources })
      const viaSources = await readBackendFacts(repo, { sources: EXTRACTOR_SOURCES })
      const key = (f: { kind: string; name: string; file: string; line: number; detail?: string; attributes?: unknown }) => `${f.kind}:${f.name} ${f.file}:${f.line} ${f.detail ?? ''} ${JSON.stringify(f.attributes ?? null)}`
      expect(viaPlugin.facts.map(key).sort()).toEqual(viaSources.facts.map(key).sort())
      // Todo ecossistema deu algum fato do código dele.
      for (const eco of ['dotnet', 'node', 'python', 'java', 'go', 'ruby', 'iac', 'contratos']) expect(viaPlugin.facts.some((f) => ecosystemOf(f.file) === eco), eco).toBe(true)
      // Os tipos sob demanda, com a config do projeto: o acesso por rota (com um marcador) e o esquema da mensagem.
      const config = { access: [{ regex: 'RequireAuthorization\\("(\\w+)"\\)', requires: 'policy:$1' }], messages: ['PedidoCriado'] }
      const onDemand = { kinds: ['route-access', 'message-schema'], config }
      const plug = await readBackendFacts(repo, { sources, ...onDemand })
      const all = await readBackendFacts(repo, { sources: EXTRACTOR_SOURCES, ...onDemand })
      expect(plug.facts.map(key).sort()).toEqual(all.facts.map(key).sort())
      expect(plug.facts.map((f) => `${f.kind}:${f.name}`)).toEqual(expect.arrayContaining(['route-access:GET /pedidos/{}', 'message-schema:PedidoCriado']))
      // Regressão (bancada dos grandes): pedir todos os tipos, os sob demanda entre eles, traz também os de sempre.
      const kinds = [...new Set(EXTRACTOR_SOURCES.flatMap((s) => s.kinds))]
      const plugAll = await readBackendFacts(repo, { sources, kinds, config })
      const allAll = await readBackendFacts(repo, { sources: EXTRACTOR_SOURCES, kinds, config })
      expect(plugAll.facts.map(key).sort()).toEqual(allAll.facts.map(key).sort())
      expect(plugAll.facts.some((f) => f.kind === 'route')).toBe(true)
      expect(viaPlugin.facts.map((f) => `${f.kind}:${f.name}`).sort()).toEqual(
        expect.arrayContaining(['integration:ViaCep', 'integration:enrichment', 'integration:s3', 'integration:cep', 'integration:client', 'integration:correio', 'schedule:LimpezaAnexos', 'schedule:aws_scheduler_schedule.noturno', 'route:GET /pedidos/{}', 'route:GET /status', 'error:PEDIDO_DUPLICADO', 'infra:aws_sqs_queue.pedidos', 'config:FRETE_URL'])
      )
      // Os fatos do código que entraram depois da 2.3.0 chegam pelo plugin (o alert do VVCloud lido num .cs só passa com
      // alert nos kinds do extrator de .NET).
      expect(viaPlugin.facts.map((f) => `${f.kind}:${f.name}`)).toEqual(
        expect.arrayContaining(['publish:OutboxMessages', 'publish:pedido.pago', 'queue:pedido.pago', 'alert:vvcloud.route_latency'])
      )
    } finally {
      await manager.shutdown()
    }
  }, 60_000)
})
