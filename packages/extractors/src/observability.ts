import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, lineOf, withoutComments } from '../../core/src/docs/facts/shared'

/**
 * Observabilidade como fatos citáveis (a página `type: runbook` cita `metric:pedidos_criados_total`, `alert:FilaParada`):
 *
 * - do código: as métricas com nome (`Meter.CreateCounter`, `CreateHistogram`, prom-client, Micrometer,
 *   prometheus_client, client_golang, o `meter.createCounter` do OpenTelemetry), os spans e as fontes de spans
 *   (`ActivitySource`, `StartActivity("x")`, `tracer.startActiveSpan`, `@WithSpan`) e os eventos de log estruturado
 *   (`[LoggerMessage(EventId = 3, ...)]`);
 * - da configuração: as regras de alerta do Prometheus (`groups[].rules[].alert`, também no PrometheusRule do
 *   Kubernetes), os dashboards do Grafana versionados em JSON (com as métricas que os painéis consultam) e os SLOs
 *   (OpenSLO `kind: SLO`, Sloth).
 */

const METRIC_TYPES = 'Counter|UpDownCounter|Histogram|Gauge|ObservableCounter|ObservableGauge|ObservableUpDownCounter'

function codeFacts(file: string, raw: string): BackendFact[] {
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const out: BackendFact[] = []
  const add = (kind: string, name: string | undefined, index: number, detail?: string) => {
    if (!name || out.some((f) => f.kind === kind && f.name === name)) return
    out.push({ kind, name, file, line: lineOf(text, index), ...(detail && { detail }) })
  }
  // .NET System.Diagnostics.Metrics e OpenTelemetry (JS, Python, Go): meter.CreateCounter<long>("x"), meter.createHistogram('x'), meter.create_counter("x"), meter.Int64Counter("x")
  for (const m of text.matchAll(new RegExp(`\\.(?:Create|create)(${METRIC_TYPES})(?:<[^>(]*>)?\\(\\s*(?:name\\s*:\\s*)?['"]([\\w.:/-]+)['"]`, 'g'))) add('metric', m[2], m.index ?? 0, m[1])
  for (const m of text.matchAll(/\.create_(counter|up_down_counter|histogram|gauge|observable_counter|observable_gauge)\(\s*(?:name\s*=\s*)?['"]([\w.:/-]+)['"]/g)) add('metric', m[2], m.index ?? 0, m[1])
  for (const m of text.matchAll(/\.(?:Int64|Float64)(Counter|UpDownCounter|Histogram|Gauge|ObservableCounter|ObservableGauge)\(\s*"([\w.:/-]+)"/g)) add('metric', m[2], m.index ?? 0, m[1])
  // prom-client: new client.Counter({ name: 'x', help: ... })
  for (const m of text.matchAll(/\bnew\s+(?:\w+\.)?(Counter|Gauge|Histogram|Summary)\(\s*\{[^}]*?\bname\s*:\s*['"]([\w:]+)['"]/g)) add('metric', m[2], m.index ?? 0, m[1])
  // prometheus_client: Counter('x_total', 'ajuda')
  if (/prometheus_client/.test(text)) for (const m of text.matchAll(/\b(Counter|Gauge|Histogram|Summary|Info|Enum)\(\s*['"]([\w:]+)['"]/g)) add('metric', m[2], m.index ?? 0, m[1])
  // client_golang: prometheus.NewCounterVec(prometheus.CounterOpts{ Name: "x" })
  for (const m of text.matchAll(/\b(Counter|Gauge|Histogram|Summary)Opts\{[^}]*?\bName\s*:\s*"([\w:]+)"/g)) {
    const ns = /\bNamespace\s*:\s*"(\w+)"/.exec(m[0])?.[1]
    const sub = /\bSubsystem\s*:\s*"(\w+)"/.exec(m[0])?.[1]
    add('metric', [ns, sub, m[2]].filter(Boolean).join('_'), m.index ?? 0, m[1])
  }
  // Micrometer: Counter.builder("x"), registry.counter("x"), @Timed("x"), @Counted("x")
  for (const m of text.matchAll(/\b(Counter|Timer|Gauge|DistributionSummary|LongTaskTimer)\.builder\(\s*"([\w.-]+)"/g)) add('metric', m[2], m.index ?? 0, m[1])
  for (const m of text.matchAll(/\b\w*[rR]egistry\.(counter|timer|gauge|summary)\(\s*"([\w.-]+)"/g)) add('metric', m[2], m.index ?? 0, m[1])
  for (const m of text.matchAll(/@(Timed|Counted)\(\s*(?:value\s*=\s*)?"([\w.-]+)"/g)) add('metric', m[2], m.index ?? 0, m[1])
  // Spans: ActivitySource("Unevie.Api"), StartActivity("x"), startActiveSpan('x'), start_as_current_span("x"), tracer.Start(ctx, "x"), @WithSpan("x")
  for (const m of text.matchAll(/\bnew\s+ActivitySource\(\s*"([\w.-]+)"/g)) add('span', m[1], m.index ?? 0, 'ActivitySource')
  for (const m of text.matchAll(/\.StartActivity\(\s*(?:\$?"([^"{]+)"|nameof\(\s*(\w+)\s*\))/g)) add('span', m[1] ?? m[2], m.index ?? 0, 'Activity')
  for (const m of text.matchAll(/\b\w*[tT]racer\w*\.(?:startActiveSpan|startSpan|start_as_current_span|start_span|spanBuilder)\(\s*['"]([^'"\n]+)['"]/g)) add('span', m[1], m.index ?? 0, 'span')
  for (const m of text.matchAll(/\b\w*[tT]racer\w*\.Start\(\s*\w+\s*,\s*"([^"\n]+)"/g)) add('span', m[1], m.index ?? 0, 'span')
  for (const m of text.matchAll(/@WithSpan\(\s*(?:value\s*=\s*)?"([^"]+)"/g)) add('span', m[1], m.index ?? 0, '@WithSpan')
  // Log estruturado: [LoggerMessage(EventId = 3, Level = LogLevel.Warning, Message = "...")] partial void X(...)
  for (const m of text.matchAll(/\[LoggerMessage\(([^\]]*)\)\]\s*(?:(?:public|private|internal|static|partial)\s+)*void\s+(\w+)/g)) {
    const args = m[1]!
    const id = /EventId\s*=\s*(\d+)|^\s*(\d+)\s*,/.exec(args)
    const level = /LogLevel\.(\w+)/.exec(args)?.[1]
    const name = /EventName\s*=\s*"([^"]+)"/.exec(args)?.[1] ?? m[2]
    add('log-event', name, m.index ?? 0, [id && `EventId ${id[1] ?? id[2]}`, level].filter(Boolean).join(' · '))
  }
  for (const m of text.matchAll(/\bLoggerMessage\.Define(?:<[^>(]*>)?\(\s*LogLevel\.(\w+)\s*,\s*new\s+EventId\(\s*(\d+)\s*(?:,\s*"([^"]+)")?/g)) {
    add('log-event', m[3] ?? `EventId ${m[2]}`, m.index ?? 0, `EventId ${m[2]} · ${m[1]}`)
  }
  return out
}

/** As regras de alerta do Prometheus num YAML (o arquivo de regras ou o PrometheusRule). */
function alerts(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  for (const m of text.matchAll(/^(\s*)-?\s*alert\s*:\s*['"]?([\w.:-]+)['"]?\s*$/gm)) {
    const block = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 2000).split(/^\s*-\s*(?:alert|record)\s*:/m)[0]!
    const severity = /^\s+severity\s*:\s*['"]?(\w+)/m.exec(block)?.[1]
    const expr = /^\s+expr\s*:\s*[|>]?-?\s*([^\n]*)/m.exec(block)?.[1]?.trim()
    const metrics = expr ? [...new Set([...expr.matchAll(/\b([a-zA-Z_:][\w:]*)\s*(?:\{|\[|\))/g)].map((x) => x[1]!).filter((x) => !/^(rate|irate|increase|sum|avg|max|min|count|by|without|histogram_quantile|absent|on|ignoring|delta|deriv|time|vector|label_replace|topk|bottomk|clamp_min|clamp_max)$/.test(x)))] : []
    out.push({
      kind: 'alert',
      name: m[2]!,
      file,
      line: lineOf(text, m.index ?? 0),
      detail: [severity, expr && expr.length > 80 ? `${expr.slice(0, 77)}...` : expr].filter(Boolean).join(' · '),
      ...(metrics.length && { links: metrics.map((x) => ({ rel: 'metric', to: `metric:${x}` })) })
    })
  }
  return out
}

/** Os SLOs: OpenSLO (`kind: SLO`), Sloth (`slos: - name:`) e o PrometheusServiceLevel. */
function slos(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  let offset = 0
  for (const doc of text.split(/^---[^\n]*$/m)) {
    const at = offset
    offset += doc.length + 4
    if (/^kind\s*:\s*SLO\s*$/m.test(doc)) {
      const name = /^metadata\s*:\s*\n(?:\s+.*\n)*?\s+name\s*:\s*['"]?([\w.-]+)/m.exec(doc)?.[1]
      const target = /^\s+-?\s*target(?:Percent)?\s*:\s*([\d.]+)/m.exec(doc)?.[1]
      const window = /^\s+-?\s*duration\s*:\s*['"]?(\w+)/m.exec(doc)?.[1]
      if (name) out.push({ kind: 'slo', name, file, line: lineOf(text, at + doc.search(/^kind\s*:/m)), detail: ['OpenSLO', target && `meta ${target}`, window && `janela ${window}`].filter(Boolean).join(' · ') })
    }
    if (/^\s*slos\s*:/m.test(doc) && /^(?:version\s*:\s*["']?prometheus\/v1|kind\s*:\s*PrometheusServiceLevel)/m.test(doc)) {
      for (const m of doc.matchAll(/^\s*-\s*name\s*:\s*['"]?([\w.-]+)['"]?\s*\n((?:\s{2,}[^\n]*\n?)*)/gm)) {
        const objective = /^\s+objective\s*:\s*([\d.]+)/m.exec(m[2] ?? '')?.[1]
        if (objective) out.push({ kind: 'slo', name: m[1]!, file, line: lineOf(text, at + (m.index ?? 0)), detail: `Sloth · meta ${objective}` })
      }
    }
  }
  return out
}

/** O dashboard do Grafana em JSON: o título, os painéis e as métricas que eles consultam. */
function dashboard(file: string, text: string): BackendFact[] {
  if (!/"panels"\s*:/.test(text) || !/"title"\s*:/.test(text)) return []
  let json: { title?: unknown; uid?: unknown; panels?: unknown; dashboard?: { title?: unknown; uid?: unknown; panels?: unknown } }
  try {
    json = JSON.parse(text)
  } catch {
    return []
  }
  const d = json.dashboard && typeof json.dashboard === 'object' ? json.dashboard : json
  if (typeof d.title !== 'string' || !Array.isArray(d.panels)) return []
  const panels: unknown[] = []
  const walk = (list: unknown[]) => {
    for (const p of list) {
      panels.push(p)
      if (p && typeof p === 'object' && Array.isArray((p as { panels?: unknown }).panels)) walk((p as { panels: unknown[] }).panels)
    }
  }
  walk(d.panels)
  const metrics = new Set<string>()
  for (const p of panels) {
    for (const t of ((p as { targets?: unknown })?.targets as { expr?: unknown }[] | undefined) ?? []) {
      if (typeof t?.expr !== 'string') continue
      for (const m of t.expr.matchAll(/\b([a-zA-Z_:][\w:]*)\s*\{/g)) metrics.add(m[1]!)
    }
  }
  const at = text.indexOf('"title"')
  // O nome citável não tem espaço: o uid do dashboard, ou o nome do arquivo; o título vai no detalhe.
  const name = typeof d.uid === 'string' && /^[\w.-]+$/.test(d.uid) ? d.uid : file.slice(file.lastIndexOf('/') + 1).replace(/(\.dashboard)?\.json$/i, '')
  return [
    {
      kind: 'dashboard',
      name,
      file,
      line: lineOf(text, Math.max(0, at)),
      detail: `Grafana · ${d.title} · ${panels.length} painéis`,
      ...(metrics.size && { links: [...metrics].map((x) => ({ rel: 'metric', to: `metric:${x}` })) })
    }
  ]
}

/** O dashboard versionado: um .json numa pasta de dashboards ou do Grafana. */
export const DASHBOARD_FILE = /(^|\/)(dashboards?|grafana)\/(?:[^/]+\/)*[^/]+\.json$|\.dashboard\.json$/i
const YAML = /\.ya?ml$/i

export const observabilitySource: FactSource = {
  id: 'observability',
  kinds: ['metric', 'span', 'log-event', 'alert', 'dashboard', 'slo'],
  matches: (file) => CODE.test(file) || YAML.test(file) || DASHBOARD_FILE.test(file),
  facts(file, text) {
    if (DASHBOARD_FILE.test(file)) return dashboard(file, text)
    if (YAML.test(file)) return [...(/\balert\s*:/.test(text) ? alerts(file, text) : []), ...(/\bslos?\b|kind\s*:\s*SLO/.test(text) ? slos(file, text) : [])]
    if (!/Meter|meter|Counter|Histogram|Gauge|Activity|[tT]racer|Span|LoggerMessage|Timed|Counted|prometheus/.test(text)) return []
    return codeFacts(file, text)
  },
  renameable: ['metric', 'span', 'log-event', 'alert', 'dashboard', 'slo'],
  citation: (f) => citeByName(f.kind, f.name)
}
