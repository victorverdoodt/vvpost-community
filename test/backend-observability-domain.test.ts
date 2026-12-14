import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { observabilitySource } from '@vvpost/extractors/observability'
import { statesSource } from '@vvpost/extractors/states'
import { errorsSource } from '@vvpost/extractors/errors'
import { observabilityDrift, renderObservabilityMarkdown } from '@vvpost/core/docs/facts/observability'
import { errorsModel, renderErrorsMarkdown, renderStatesMarkdown, statesModel } from '@vvpost/core/docs/facts/domain'
import { backendCoverage } from '@vvpost/core/docs/facts/coverage'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'

const base = mkdtempSync(join(tmpdir(), 'vvpost-obs-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const facts = (src: { facts: (f: string, t: string) => { kind: string; name: string; detail?: string }[] }, file: string, text: string) => src.facts(file, text).map((f) => [f.kind, f.name, f.detail])

describe('observabilidade', () => {
  it('métricas, spans e eventos de log do código', () => {
    // O Une Vie (07/12): o contador dos erros do front.
    const cs = `public sealed class ErrosFront
{
    static readonly Meter Medidor = new("Unevie.Api");
    static readonly ActivitySource Fonte = new ActivitySource("Unevie.Api");
    readonly Counter<long> erros = Medidor.CreateCounter<long>("unevie.front.erros", description: "x");
    void X() { using var a = Fonte.StartActivity("importar paciente"); }
    [LoggerMessage(EventId = 3, Level = LogLevel.Warning, Message = "Fila parada")]
    static partial void FilaParada(ILogger logger);
}`
    expect(facts(observabilitySource, 'src/ErrosFront.cs', cs)).toEqual([
      ['metric', 'unevie.front.erros', 'Counter'],
      ['span', 'Unevie.Api', 'ActivitySource'],
      ['span', 'importar paciente', 'Activity'],
      ['log-event', 'FilaParada', 'EventId 3 · Warning']
    ])
    expect(facts(observabilitySource, 'web/m.ts', "import client from 'prom-client'\nconst c = new client.Counter({ name: 'pedidos_criados_total', help: 'x' })\ntracer.startActiveSpan('checkout', (s) => s.end())")).toEqual([
      ['metric', 'pedidos_criados_total', 'Counter'],
      ['span', 'checkout', 'span']
    ])
    expect(facts(observabilitySource, 'app/m.py', 'from prometheus_client import Histogram\nLAT = Histogram("api_latencia_seconds", "x")\n')).toEqual([['metric', 'api_latencia_seconds', 'Histogram']])
    expect(facts(observabilitySource, 'svc/m.go', 'var c = promauto.NewCounterVec(prometheus.CounterOpts{\n  Namespace: "loja",\n  Name: "pedidos_total",\n}, nil)')).toEqual([['metric', 'loja_pedidos_total', 'Counter']])
    expect(facts(observabilitySource, 'svc/P.java', 'Counter.builder("pedidos.criados").register(registry);\n@Timed("checkout")\nvoid x() {}')).toEqual([
      ['metric', 'pedidos.criados', 'Counter'],
      ['metric', 'checkout', 'Timed']
    ])
  })

  it('alertas do Prometheus, dashboards do Grafana e SLOs', () => {
    const rules = 'groups:\n  - name: api\n    rules:\n      - alert: ErrosDoFrontAltos\n        expr: rate(unevie_front_erros_total[5m]) > 1\n        for: 10m\n        labels:\n          severity: page\n      - alert: ApiFora\n        expr: up{job="api"} == 0\n'
    const got = observabilitySource.facts('monitoring/alerts.yml', rules)
    expect(got.map((f) => [f.kind, f.name, f.detail, f.links?.map((l) => l.to)])).toEqual([
      ['alert', 'ErrosDoFrontAltos', 'page · rate(unevie_front_erros_total[5m]) > 1', ['metric:unevie_front_erros_total']],
      ['alert', 'ApiFora', 'up{job="api"} == 0', ['metric:up']]
    ])
    const dash = JSON.stringify({ uid: 'api-geral', title: 'API: visão geral', panels: [{ title: 'Erros', targets: [{ expr: 'sum(rate(unevie_front_erros_total{app="api"}[5m]))' }] }, { type: 'row', panels: [{ title: 'Latência', targets: [{ expr: 'histogram_quantile(0.95, api_latencia_seconds_bucket{x="y"})' }] }] }] })
    expect(observabilitySource.facts('grafana/api.json', dash).map((f) => [f.name, f.detail, f.links?.map((l) => l.to)])).toEqual([
      ['api-geral', 'Grafana · API: visão geral · 3 painéis', ['metric:unevie_front_erros_total', 'metric:api_latencia_seconds_bucket']]
    ])
    const slo = 'apiVersion: openslo/v1\nkind: SLO\nmetadata:\n  name: api-disponivel\nspec:\n  timeWindow:\n    - duration: 28d\n  objectives:\n    - target: 0.995\n'
    expect(facts(observabilitySource, 'slos/api.yaml', slo)).toEqual([['slo', 'api-disponivel', 'OpenSLO · meta 0.995 · janela 28d']])
    expect(facts(observabilitySource, 'slos/sloth.yml', 'version: "prometheus/v1"\nservice: "api"\nslos:\n  - name: "requisicoes"\n    objective: 99.9\n')).toEqual([['slo', 'requisicoes', 'Sloth · meta 99.9']])
  })

  it('{{> observability}} e o alerta sobre métrica que o código não emite mais', () => {
    const all = [
      ...observabilitySource.facts('src/M.cs', 'var c = meter.CreateCounter<long>("unevie.front.erros");'),
      ...observabilitySource.facts('ops/alerts.yml', 'groups:\n  - name: a\n    rules:\n      - alert: Erros\n        expr: rate(unevie_front_erros_total[5m]) > 1\n      - alert: Velho\n        expr: rate(unevie_importacoes_total[5m]) > 1\n      - alert: Fora\n        expr: up == 0\n')
    ]
    const md = renderObservabilityMarkdown(all)
    expect(md).toContain('**Métricas**')
    expect(md).toContain('| `unevie.front.erros` | Counter | `src/M.cs:1` |')
    expect(md).toContain('| `Erros` | rate(unevie_front_erros_total[5m]) > 1 | `unevie_front_erros_total` | `ops/alerts.yml:4` |')
    expect(renderObservabilityMarkdown(all, 'metrics')).not.toContain('Alertas')
    expect(observabilityDrift(all, (f) => f).map((d) => d.message)).toEqual(['alerta Velho consulta a métrica unevie_importacoes_total, que o código não emite'])
  })
})

describe('erros e estados do domínio', () => {
  it('os enums de estado de cada linguagem, sem os outros enums', () => {
    expect(facts(statesSource, 'src/Modelo.cs', 'public enum StatusExame { Solicitado, Preliminar = 2, [Obsoleto] Final }\npublic enum TipoExame { Sangue, Imagem }')).toEqual([['state', 'StatusExame', 'Solicitado, Preliminar, Final']])
    expect(facts(statesSource, 'svc/Pedido.java', 'public enum OrderState { CREATED("c"), PAID("p"); private final String x; }')).toEqual([['state', 'OrderState', 'CREATED, PAID']])
    expect(facts(statesSource, 'web/tipos.ts', "export type StatusPedido = 'aberto' | 'pago' | 'cancelado'\nexport type Cor = 'azul' | 'rosa'")).toEqual([['state', 'StatusPedido', 'aberto, pago, cancelado']])
    expect(facts(statesSource, 'app/models.py', 'class SituacaoPedido(str, Enum):\n    ABERTO = "aberto"\n    PAGO = "pago"\n\nclass X:\n    pass\n')).toEqual([['state', 'SituacaoPedido', 'ABERTO, PAGO']])
    expect(facts(statesSource, 'svc/estado.go', 'type OrderStatus string\n\nconst (\n\tOrderOpen OrderStatus = "open"\n\tOrderPaid OrderStatus = "paid"\n)\n')).toEqual([['state', 'OrderStatus', 'OrderOpen, OrderPaid']])
    expect(facts(statesSource, 'prisma/schema.prisma', 'enum PaymentStatus {\n  PENDING\n  PAID @map("pago")\n}\n')).toEqual([['state', 'PaymentStatus', 'PENDING, PAID']])
    expect(facts(statesSource, 'db/001.sql', "CREATE TYPE order_status AS ENUM ('open', 'paid');")).toEqual([['state', 'OrderStatus', 'open, paid']])
    expect(facts(statesSource, 'app/models/pedido.rb', 'class Pedido < ApplicationRecord\n  enum status: { aberto: 0, pago: 1 }\nend\n')).toEqual([['state', 'PedidoStatus', 'aberto, pago']])
  })

  it('{{> errors}} e {{> states}} com as respostas do catálogo; o estado do catálogo conta na cobertura', () => {
    const all = [
      ...errorsSource.facts('src/Agenda.cs', 'throw new ErroApi(409, "HORARIO_OCUPADO");\nthrow new ErroApi(404, "PACIENTE_SUMIU");'),
      ...statesSource.facts('src/Modelo.cs', 'public enum StatusExame { Solicitado, Final }\npublic enum SituacaoAnexo { Pendente, Disponivel }')
    ]
    const connectors = [
      {
        id: 'unevie',
        endpoints: [
          { id: 'agendar', examples: [{ status: 409, body: { codigo: 'HORARIO_OCUPADO' } }] },
          { id: 'exame', examples: [{ status: 200, body: { status: 'solicitado' }, schema: { properties: { status: { enum: ['solicitado', 'final'] } } } }] }
        ]
      }
    ]
    expect(renderErrorsMarkdown(errorsModel(all, connectors))).toContain('| `HORARIO_OCUPADO` | ErroApi | `unevie/agendar 409` | `src/Agenda.cs:1` |')
    expect(renderErrorsMarkdown(errorsModel(all, connectors))).toContain('| `PACIENTE_SUMIU` | ErroApi | — |')
    const states = renderStatesMarkdown(statesModel(all, connectors))
    expect(states).toContain('| `StatusExame` | `Solicitado`, `Final` | `unevie/exame` | `src/Modelo.cs:1` |')
    expect(states).toContain('| `SituacaoAnexo` | `Pendente`, `Disponivel` | — |')
    const cov = backendCoverage({ facts: all.filter((f) => f.kind === 'state'), pages: [], endpoints: [], catalogText: JSON.stringify(connectors), kinds: ['state'] })
    expect(cov.kinds[0]).toMatchObject({ kind: 'state', total: 2, cited: 1 })
    const listed = backendCoverage({ facts: all, pages: [{ file: 'docs/x.md', text: '{{> states}}\n\n{{> errors}}' }], endpoints: [], catalogText: '', kinds: ['state', 'error'] })
    expect(listed.total).toMatchObject({ total: 4, cited: 4 })
  })

  it('as diretivas montam do repositório e o lint acusa a métrica que sumiu', async () => {
    const root = mkdtempSync(join(base, 'repo-'))
    for (const [f, text] of Object.entries({
      'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web" />',
      'api/Medidas.cs': 'class M { Counter<long> c = meter.CreateCounter<long>("loja.pedidos"); }\npublic enum StatusPedido { Aberto, Pago }\n',
      'ops/alerts.yml': 'groups:\n  - name: a\n    rules:\n      - alert: SemPedidos\n        expr: rate(loja_pedidos_total[1h]) == 0\n      - alert: Velho\n        expr: rate(loja_carrinhos_total[1h]) == 0\n',
      'vvpost/docs/runbook.md': '---\ntype: runbook\n---\n# Runbook\n\n{{> observability}}\n'
    })) {
      mkdirSync(dirname(join(root, f)), { recursive: true })
      writeFileSync(join(root, f), text)
    }
    mkdirSync(join(root, '.git'))
    const dir = join(root, 'vvpost')
    const ws = await loadWorkspace(dir)
    const doc = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '# Loja\n\n{{> observability alerts}}\n\n{{> states}}\n', config: { toc: false } })
    expect(doc.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(doc.markdown).toContain('| `SemPedidos` | rate(loja_pedidos_total[1h]) == 0 | `loja_pedidos_total` | `ops/alerts.yml:4` |')
    expect(doc.markdown).toContain('| `StatusPedido` | `Aberto`, `Pago` | — | `api/Medidas.cs:2` |')
    const bad = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '# Loja\n\n{{> observability traces}}\n', config: { toc: false } })
    expect(bad.diagnostics.map((d) => d.message).join('\n')).toContain('observability não conhece "traces"')
    const lint = await lintWorkspace(dir)
    expect(lint.findings.filter((f) => f.code === 'code-metric-missing').map((f) => f.message)).toEqual(['alerta Velho consulta a métrica loja_carrinhos_total, que o código não emite'])
  })

  it('sinais do VVCloud: o vvcloud_app do Terraform, com os limites escritos e os do Postgres pelo template', () => {
    const tf = `module "x" {}\n\nresource "vvcloud_app" "loja" {\n  name     = "loja"\n  template = "dotnet-static-postgres"\n}\n\nlocals {\n  extra_env = { VVCLOUD_TELEMETRY_ROUTE_P95_MS = "800", VVCLOUD_TELEMETRY_MEMORY = "0.85" }\n}\n`
    const got = observabilitySource.facts('infra/loja.tf', tf)
    expect(got.map((f) => f.name)).toEqual([
      'vvcloud.health', 'vvcloud.latency', 'vvcloud.memory', 'vvcloud.cpu', 'vvcloud.route_latency', 'vvcloud.route_errors',
      'vvcloud.connections', 'vvcloud.locks', 'vvcloud.long_query', 'vvcloud.slow_query', 'vvcloud.incident', 'vvcloud.log_error', 'vvcloud.deploy_guard'
    ])
    expect(got.every((f) => f.kind === 'alert' && f.line === 3 && f.file === 'infra/loja.tf')).toBe(true)
    const by = (n: string) => got.find((f) => f.name === `vvcloud.${n}`)!
    expect(by('route_latency').detail).toBe('VVCloud · p95 de uma rota acima de 800 ms em 15 min, com 20 requisições ou mais (OpenTelemetry) · abre com 3 leituras · MCP telemetry_alerts · webhook telemetry.alert')
    expect(by('route_latency').links).toEqual([{ rel: 'metric', to: 'metric:http_server_request_duration_seconds' }])
    expect(by('memory').detail).toContain('85% do limite de memória')
    expect(by('route_errors').detail).toContain('5% das respostas em 5xx')
    expect(by('log_error').detail).toContain('MCP log_errors · webhook log.error')
    // Sem banco no app, sem os sinais do Postgres; com a telemetria desligada no arquivo, só incidentes, erros de log e a guarda.
    expect(observabilitySource.facts('a.tf', 'resource "vvcloud_app" "a" {\n  name = "a"\n  template = "http-api"\n}\n').map((f) => f.name)).not.toContain('vvcloud.locks')
    expect(observabilitySource.facts('a.tf', 'resource "vvcloud_app" "a" {\n  template = "http-api"\n  database = var.database\n}\n').map((f) => f.name)).toContain('vvcloud.slow_query')
    expect(observabilitySource.facts('a.tf', 'resource "vvcloud_app" "a" {\n  template = "http-api"\n}\nVVCLOUD_TELEMETRY_INTERVAL_S = "0"\n').map((f) => f.name)).toEqual(['vvcloud.incident', 'vvcloud.log_error', 'vvcloud.deploy_guard'])
    expect(observabilitySource.facts('a.tf', 'resource "aws_s3_bucket" "a" {}\n')).toEqual([])
  })

  it('sinais do VVCloud: o código que lê o cofre do VVCloud (o Program.cs do Une Vie)', () => {
    const cs = `// No VVCloud, variáveis e segredos do ambiente vêm do cofre (AddVVCloud).
var builder = WebApplication.CreateBuilder(args);
builder.Configuration.AddVVCloud(o => o.Optional = true);
builder.Services.AddDbContext<Db>(o => o.UseNpgsql(cs));
`
    const got = observabilitySource.facts('src/Unevie.Api/Program.cs', cs)
    expect(got.map((f) => [f.name, f.line])).toContainEqual(['vvcloud.slow_query', 3])
    expect(got).toHaveLength(13)
    expect(observabilitySource.facts('web/config.ts', "const file = process.env.VVCLOUD_CONFIG_FILE\n").map((f) => f.name)).not.toContain('vvcloud.locks')
    // A cópia do provider do cofre no repositório (Infra/VVCloud.cs do Une Vie) não é a ligação: o sinal fica no Program.cs.
    const provider = 'public static class X\n{\n    public string? Address { get; set; } = Environment.GetEnvironmentVariable("VVCLOUD_VAULT_ADDR");\n    public static IConfigurationBuilder AddVVCloud(this IConfigurationBuilder builder) => builder;\n}\n'
    expect(observabilitySource.facts('src/Infra/VVCloud.cs', provider)).toEqual([])
    // Só o comentário não liga o app ao VVCloud.
    expect(observabilitySource.facts('src/X.cs', '// roda no VVCloud com AddVVCloud()\nclass X {}\n')).toEqual([])
  })

  it('sinais do VVCloud no {{> observability}}, na cobertura e o lint do app sem OpenTelemetry', async () => {
    const write = (root: string, files: Record<string, string>) => {
      for (const [f, text] of Object.entries(files)) {
        mkdirSync(dirname(join(root, f)), { recursive: true })
        writeFileSync(join(root, f), text)
      }
      mkdirSync(join(root, '.git'))
    }
    const program = 'var b = WebApplication.CreateBuilder(args);\nb.Configuration.AddVVCloud();\n'
    const semOtel = mkdtempSync(join(base, 'vvcloud-'))
    write(semOtel, {
      'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"><ItemGroup><PackageReference Include="Npgsql" Version="10.0.0" /></ItemGroup></Project>',
      'api/Program.cs': program,
      'ops/alerts.yml': 'groups:\n  - name: a\n    rules:\n      - alert: SemPedidos\n        expr: rate(loja_pedidos_total[1h]) == 0\n',
      'vvpost/docs/runbook.md': '---\ntype: runbook\n---\n# Runbook\n\n{{> observability}}\n'
    })
    const dir = join(semOtel, 'vvpost')
    const ws = await loadWorkspace(dir)
    const doc = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '# Loja\n\n{{> observability}}\n\n## Só o VVCloud\n\n{{> observability vvcloud}}\n', config: { toc: false } })
    expect(doc.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(doc.markdown).toContain('**Sinais do VVCloud**')
    expect(doc.markdown).toContain('| `vvcloud.route_errors` | rota com 5% das respostas em 5xx (5 ou mais) em 15 min (OpenTelemetry); abre com 3 leituras | MCP `telemetry_alerts`, webhook `telemetry.alert` | `api/Program.cs:2` |')
    // Sem seção, a tabela dos alertas não repete os sinais; pedida sozinha (alerts), mostra todos.
    const alertas = doc.markdown.split('**Alertas**')[1]!.split('**Sinais do VVCloud**')[0]!
    expect(alertas).toContain('`SemPedidos`')
    expect(alertas).not.toContain('vvcloud.')
    const onlyAlerts = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '# Loja\n\n{{> observability alerts}}\n', config: { toc: false } })
    expect(onlyAlerts.markdown).toContain('`vvcloud.health`')
    const facts = (await import('@vvpost/core/docs/facts/docs')).workspaceFacts
    const all = (await facts(ws)).facts.filter((f) => f.kind === 'alert')
    const cov = backendCoverage({ facts: all, pages: [{ file: 'docs/x.md', text: '{{> observability vvcloud}}' }], endpoints: [], catalogText: '', kinds: ['alert'] })
    expect(cov.kinds[0]).toMatchObject({ kind: 'alert', total: all.length, cited: all.length - 1 })
    const lint = await lintWorkspace(dir)
    expect(lint.findings.filter((f) => f.code === 'code-vvcloud-no-otel').map((f) => [f.file, f.line])).toEqual([['../api/Program.cs', 2]])

    // Com o exportador OTLP no csproj, o lint fica quieto.
    const comOtel = mkdtempSync(join(base, 'vvcloud-otel-'))
    write(comOtel, {
      'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"><ItemGroup><PackageReference Include="OpenTelemetry.Exporter.OpenTelemetryProtocol" Version="1.20.1" /></ItemGroup></Project>',
      'api/Program.cs': program,
      'vvpost/docs/runbook.md': '# Runbook\n\n{{> observability vvcloud}}\n'
    })
    expect((await lintWorkspace(join(comOtel, 'vvpost'))).findings.filter((f) => f.code === 'code-vvcloud-no-otel')).toEqual([])
  })
})
