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
})
