import type { DriftItem } from '../architecture'
import type { BackendFact } from '../backend-facts'
import { codeWhere } from './where'

// O extrator (metric, span, log-event, alert, dashboard e slo) fica nos plugins oficiais:
// packages/extractors/src/observability.ts. Aqui, o {{> observability}} e o lint do alerta sobre métrica que o código
// não emite.

/** O prefixo dos sinais do VVCloud (`alert:vvcloud.route_latency`), que o extrator tira do Terraform ou do código. */
export const VVCLOUD_PREFIX = 'vvcloud.'

/**
 * As seções do {{> observability}}, cada uma com o tipo de fato (e o prefixo do nome). `alerts` pedido sozinho mostra
 * todos os alertas; sem seção, os sinais do VVCloud saem na tabela deles e não entre os alertas.
 */
export const OBSERVABILITY_SECTIONS: Readonly<Record<string, { kind: string; title: string; prefix?: string }>> = {
  metrics: { kind: 'metric', title: 'Métricas' },
  spans: { kind: 'span', title: 'Spans' },
  logs: { kind: 'log-event', title: 'Eventos de log' },
  alerts: { kind: 'alert', title: 'Alertas' },
  vvcloud: { kind: 'alert', title: 'Sinais do VVCloud', prefix: VVCLOUD_PREFIX },
  dashboards: { kind: 'dashboard', title: 'Dashboards' },
  slos: { kind: 'slo', title: 'SLOs' }
}
export const OBSERVABILITY_KINDS = [...new Set(Object.values(OBSERVABILITY_SECTIONS).map((s) => s.kind))]

const isVVCloud = (f: Pick<BackendFact, 'kind' | 'name'>) => f.kind === 'alert' && f.name.startsWith(VVCLOUD_PREFIX)

type Fact = Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line' | 'links'>

const cell = (s: string) => s.replace(/\|/g, '\\|')
const metricsOf = (f: Fact) => (f.links ?? []).filter((l) => l.to.startsWith('metric:')).map((l) => l.to.slice('metric:'.length))

/** O nome do Prometheus de uma métrica do código: `unevie.pedidos.criados` vira `unevie_pedidos_criados` (e os sufixos do exportador). */
function promNames(name: string): string[] {
  const base = name.replace(/[.\-/]/g, '_')
  return [base, `${base}_total`, `${base}_bucket`, `${base}_count`, `${base}_sum`, `${base}_seconds`, `${base}_seconds_bucket`]
}

/**
 * `{{> observability [metrics|spans|logs|alerts|vvcloud|dashboards|slos]}}`: uma tabela por seção (ou só a pedida), com o nome
 * citável, o detalhe (o tipo da métrica, a severidade e a expressão do alerta, o título do dashboard, a meta do SLO),
 * as métricas que o alerta e o dashboard consultam e onde está. '' sem nenhum fato.
 */
export function renderObservabilityMarkdown(facts: readonly Fact[], section?: string): string {
  const sections = section ? [section] : Object.keys(OBSERVABILITY_SECTIONS)
  const parts: string[] = []
  for (const s of sections) {
    const def = OBSERVABILITY_SECTIONS[s]
    if (!def) continue
    const rows = facts
      .filter((f) => f.kind === def.kind && (def.prefix ? f.name.startsWith(def.prefix) : section || !isVVCloud(f)))
      .sort((a, b) => a.name.localeCompare(b.name))
    if (!rows.length) continue
    if (def.prefix === VVCLOUD_PREFIX) {
      parts.push([...(section ? [] : [`**${def.title}**`, '']), vvcloudTable(rows)].join('\n'))
      continue
    }
    const withMetrics = def.kind === 'alert' || def.kind === 'dashboard'
    parts.push(
      [
        ...(section ? [] : [`**${def.title}**`, '']),
        `| Nome | Detalhe |${withMetrics ? ' Métricas |' : ''} Onde |`,
        `| --- | --- |${withMetrics ? ' --- |' : ''} --- |`,
        ...rows.map((f) => {
          const metrics = metricsOf(f)
          const m = withMetrics ? ` ${metrics.length ? metrics.slice(0, 6).map((x) => `\`${cell(x)}\``).join(', ') : '—'} |` : ''
          return `| \`${cell(f.name)}\` | ${cell(f.detail ?? '—')} |${m} ${codeWhere(f.file, f.line) ?? '—'} |`
        })
      ].join('\n')
    )
  }
  return parts.join('\n\n')
}

/**
 * Os sinais do VVCloud numa tabela que diz onde vê-los ao vivo: o detalhe do extrator é
 * `VVCloud · <o que vigia> · abre com N leituras · MCP <ferramenta> · webhook <evento>`.
 */
function vvcloudTable(rows: readonly Fact[]): string {
  return [
    '| Sinal | O que vigia | Ao vivo | Onde |',
    '| --- | --- | --- | --- |',
    ...rows.map((f) => {
      const parts = (f.detail ?? '').split(' · ').filter((p) => p && p !== 'VVCloud')
      const live = parts.filter((p) => p.startsWith('MCP ') || p.startsWith('webhook '))
      const what = parts.filter((p) => !live.includes(p))
      const liveCell = live.map((p) => p.replace(/^(MCP|webhook) (.+)$/, (_a, k: string, v: string) => `${k} \`${v}\``)).join(', ')
      return `| \`${cell(f.name)}\` | ${cell(what.join('; ') || '—')} | ${liveCell || '—'} | ${codeWhere(f.file, f.line) ?? '—'} |`
    })
  ].join('\n')
}

/** O pacote ou a variável que liga o OpenTelemetry com o exportador OTLP (o que o VVCloud lê para os sinais das rotas). */
const OTLP = /otlp|OpenTelemetryProtocol|opentelemetry[-/.](?:sdk-node|distro|auto-instrumentations|spring-boot-starter|javaagent|instrumentation\.AspNetCore)/i

/**
 * O app no VVCloud sem o SDK do OpenTelemetry com o exportador OTLP (code-vvcloud-no-otel): o VVCloud põe o
 * endereço do coletor no serviço, mas sem o SDK as rotas não mandam métrica e o `vvcloud.route_latency` e o
 * `vvcloud.route_errors` nunca abrem; ficam só as sondas. Só quando o repositório tem algum pacote lido (sem manifesto,
 * não há como saber) e só num achado, na linha da ligação com o VVCloud.
 */
export function vvcloudDrift(facts: readonly Pick<BackendFact, 'kind' | 'name' | 'file' | 'line'>[], fromWs: (file: string) => string): DriftItem[] {
  const route = facts.find((f) => f.kind === 'alert' && f.name === `${VVCLOUD_PREFIX}route_latency`)
  if (!route) return []
  const deps = facts.filter((f) => f.kind === 'dependency')
  if (!deps.length) return []
  if (deps.some((f) => OTLP.test(f.name)) || facts.some((f) => f.kind === 'config' && /^OTEL_/.test(f.name))) return []
  return [
    {
      code: 'code-vvcloud-no-otel' as const,
      message: 'o app roda no VVCloud sem o SDK do OpenTelemetry: os sinais das rotas (vvcloud.route_latency, vvcloud.route_errors) não abrem',
      hint: 'Adicione o SDK com o exportador OTLP (no .NET, OpenTelemetry.Exporter.OpenTelemetryProtocol com a instrumentação do ASP.NET Core): o VVCloud já põe o OTEL_EXPORTER_OTLP_ENDPOINT no serviço. Sem ele, valem só as sondas.',
      file: fromWs(route.file),
      line: route.line,
      label: 'vvcloud'
    }
  ]
}

/**
 * O alerta ou dashboard que consulta uma métrica do próprio serviço que o código não emite mais
 * (code-metric-missing). Só quando o código tem métricas (sem nenhuma, as consultas são de exportadores de fora) e só
 * as métricas com o prefixo de alguma do código (`unevie_`), para não acusar `up` ou `node_cpu_seconds_total`.
 */
export function observabilityDrift(facts: readonly Fact[], fromWs: (file: string) => string): DriftItem[] {
  const code = facts.filter((f) => f.kind === 'metric')
  if (!code.length) return []
  const known = new Set(code.flatMap((f) => promNames(f.name)))
  const prefixes = new Set(code.map((f) => f.name.replace(/[.\-/]/g, '_').split('_')[0]!).filter((p) => p.length >= 3))
  const out: DriftItem[] = []
  for (const f of facts) {
    if ((f.kind !== 'alert' && f.kind !== 'dashboard') || isVVCloud(f)) continue
    for (const m of metricsOf(f)) {
      if (known.has(m) || !prefixes.has(m.split('_')[0]!)) continue
      out.push({
        code: 'code-metric-missing' as const,
        message: `${f.kind === 'alert' ? 'alerta' : 'dashboard'} ${f.name} consulta a métrica ${m}, que o código não emite`,
        hint: 'A métrica mudou de nome ou saiu do código: atualize a consulta do alerta ou do painel, ou volte a emitir a métrica.',
        file: fromWs(f.file),
        line: f.line,
        label: f.name
      })
    }
  }
  return out
}
