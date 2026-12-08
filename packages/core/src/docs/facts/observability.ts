import type { DriftItem } from '../architecture'
import type { BackendFact } from '../backend-facts'
import { codeWhere } from './where'

// O extrator (metric, span, log-event, alert, dashboard e slo) fica nos plugins oficiais:
// packages/extractors/src/observability.ts. Aqui, o {{> observability}} e o lint do alerta sobre métrica que o código
// não emite.

/** As seções do {{> observability}}, cada uma com o tipo de fato. */
export const OBSERVABILITY_SECTIONS: Readonly<Record<string, { kind: string; title: string }>> = {
  metrics: { kind: 'metric', title: 'Métricas' },
  spans: { kind: 'span', title: 'Spans' },
  logs: { kind: 'log-event', title: 'Eventos de log' },
  alerts: { kind: 'alert', title: 'Alertas' },
  dashboards: { kind: 'dashboard', title: 'Dashboards' },
  slos: { kind: 'slo', title: 'SLOs' }
}
export const OBSERVABILITY_KINDS = Object.values(OBSERVABILITY_SECTIONS).map((s) => s.kind)

type Fact = Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line' | 'links'>

const cell = (s: string) => s.replace(/\|/g, '\\|')
const metricsOf = (f: Fact) => (f.links ?? []).filter((l) => l.to.startsWith('metric:')).map((l) => l.to.slice('metric:'.length))

/** O nome do Prometheus de uma métrica do código: `unevie.pedidos.criados` vira `unevie_pedidos_criados` (e os sufixos do exportador). */
function promNames(name: string): string[] {
  const base = name.replace(/[.\-/]/g, '_')
  return [base, `${base}_total`, `${base}_bucket`, `${base}_count`, `${base}_sum`, `${base}_seconds`, `${base}_seconds_bucket`]
}

/**
 * `{{> observability [metrics|spans|logs|alerts|dashboards|slos]}}`: uma tabela por seção (ou só a pedida), com o nome
 * citável, o detalhe (o tipo da métrica, a severidade e a expressão do alerta, o título do dashboard, a meta do SLO),
 * as métricas que o alerta e o dashboard consultam e onde está. '' sem nenhum fato.
 */
export function renderObservabilityMarkdown(facts: readonly Fact[], section?: string): string {
  const sections = section ? [section] : Object.keys(OBSERVABILITY_SECTIONS)
  const parts: string[] = []
  for (const s of sections) {
    const def = OBSERVABILITY_SECTIONS[s]
    if (!def) continue
    const rows = facts.filter((f) => f.kind === def.kind).sort((a, b) => a.name.localeCompare(b.name))
    if (!rows.length) continue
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
    if (f.kind !== 'alert' && f.kind !== 'dashboard') continue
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
