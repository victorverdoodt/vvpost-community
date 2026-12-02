import { summarizeReport, type ReportOutcome, type ReportSummary, type ReportTest, type RunReportInput } from './summary'

/**
 * Histórico comparado (plano de perfis, histórico e relatórios, etapa 3): duas execuções comparadas
 * teste a teste pela chave estável `<chave>@<ambiente>` (a mesma do `--skip` e do relatório). Não depende
 * do banco: o motor compara dois relatórios; o Histórico do app e o `--baseline` do CLI só escolhem a
 * referência.
 */

/** O resultado de um teste num ambiente, como o Histórico guarda e a comparação lê. */
export interface TestResultRow {
  /** Chave estável com o ambiente: scenario:<conector>/<endpoint>/<cenário>[#n]@<ambiente> ou flow:<fluxo>[#<caso>]@<ambiente>. */
  key: string
  kind: ReportTest['kind']
  label: string
  environmentId: string
  outcome: ReportOutcome
  durationMs: number
  /** Código do motivo da falha (HTTP_STATUS, TIMEOUT, ASSERTION <alvo>...). */
  reason?: string
  message?: string
}

/** A execução de referência: de onde veio, para o topo da seção de regressões. */
export interface BaselineInfo {
  /** Arquivo do relatório, "Histórico #12"... */
  label?: string
  startedAt?: number
  /** Id da execução no Histórico. */
  runId?: number
  git?: { commit?: string; branch?: string }
  profileId?: string
}

export interface ComparisonEntry {
  key: string
  kind: ReportTest['kind']
  label: string
  environmentId: string
  before?: ReportOutcome
  after?: ReportOutcome
  beforeMs?: number
  afterMs?: number
  /** Motivo e mensagem da falha de agora (regressão, continua falhando, novo com falha). */
  reason?: string
  message?: string
  /** Na linha do tempo: quantas vezes alternou entre passar e falhar (instável). */
  flips?: number
}

export interface ReportComparison {
  baseline: BaselineInfo
  /** Passou na referência e falhou agora. */
  regressions: ComparisonEntry[]
  /** Falhou na referência e passou agora. */
  fixed: ComparisonEntry[]
  stillFailing: ComparisonEntry[]
  /** Só agora (sem resultado na referência). */
  added: ComparisonEntry[]
  /** Só na referência. */
  removed: ComparisonEntry[]
  /** Duração acima de `ratio` vezes e mais `minMs` que a referência. */
  slower: ComparisonEntry[]
  /** Alternou entre passar e falhar nas últimas execuções (só com o Histórico). */
  flaky: ComparisonEntry[]
}

export interface CompareOptions {
  /** Mais lento: duração acima disto vezes a da referência (padrão 1,5). */
  slowerRatio?: number
  /** ... e mais isto em ms (padrão 200), para um teste de 10 ms não virar "mais lento" com 20 ms. */
  slowerMinMs?: number
}

export const DEFAULT_SLOWER_RATIO = 1.5
export const DEFAULT_SLOWER_MIN_MS = 200
/** Instável: 3 ou mais alternâncias entre passar e falhar nas últimas 10 execuções. */
export const FLAKY_WINDOW = 10
export const FLAKY_MIN_FLIPS = 3

/** Falhou (falha de asserção, erro ou fluxo pulado pela dependência); excluído não conta como resultado. */
export const isFailing = (o: ReportOutcome | undefined): boolean => o === 'failed' || o === 'error' || o === 'skipped'
const ran = (o: ReportOutcome | undefined): o is ReportOutcome => o !== undefined && o !== 'excluded'

/** Os resultados de um relatório, um por teste e ambiente, com o motivo das falhas. */
export function testResults(summary: ReportSummary): TestResultRow[] {
  const failures = new Map(summary.failureGroups.flatMap((g) => g.failures.map((f) => [f.key, f] as const)))
  const out: TestResultRow[] = []
  for (const test of summary.tests) {
    for (const [environmentId, cell] of Object.entries(test.results)) {
      const key = `${test.key}${environmentId ? `@${environmentId}` : ''}`
      const f = failures.get(key)
      out.push({
        key,
        kind: test.kind,
        label: test.label,
        environmentId,
        outcome: cell.outcome,
        durationMs: cell.durationMs,
        ...(f && { reason: f.reason, message: f.message })
      })
    }
  }
  return out
}

const byLabel = (a: ComparisonEntry, b: ComparisonEntry) => a.label.localeCompare(b.label) || a.environmentId.localeCompare(b.environmentId)

/** Compara os resultados de duas execuções, teste a teste. */
export function compareResults(before: TestResultRow[], after: TestResultRow[], baseline: BaselineInfo = {}, options: CompareOptions = {}): ReportComparison {
  const ratio = options.slowerRatio ?? DEFAULT_SLOWER_RATIO
  const minMs = options.slowerMinMs ?? DEFAULT_SLOWER_MIN_MS
  const old = new Map(before.filter((r) => ran(r.outcome)).map((r) => [r.key, r]))
  const now = new Map(after.filter((r) => ran(r.outcome)).map((r) => [r.key, r]))
  const c: ReportComparison = { baseline, regressions: [], fixed: [], stillFailing: [], added: [], removed: [], slower: [], flaky: [] }
  const entry = (b: TestResultRow | undefined, a: TestResultRow | undefined): ComparisonEntry => {
    const base = (a ?? b)!
    return {
      key: base.key,
      kind: base.kind,
      label: base.label,
      environmentId: base.environmentId,
      ...(b && { before: b.outcome, beforeMs: b.durationMs }),
      ...(a && { after: a.outcome, afterMs: a.durationMs }),
      ...(a?.reason && { reason: a.reason }),
      ...(a?.message && { message: a.message })
    }
  }
  for (const [key, a] of now) {
    const b = old.get(key)
    if (!b) {
      c.added.push(entry(undefined, a))
      continue
    }
    const wasBad = isFailing(b.outcome)
    const isBad = isFailing(a.outcome)
    if (!wasBad && isBad) c.regressions.push(entry(b, a))
    else if (wasBad && !isBad) c.fixed.push(entry(b, a))
    else if (wasBad && isBad) c.stillFailing.push(entry(b, a))
    // Mais lento só entre dois resultados que passaram: uma falha rápida ou um timeout já aparecem acima.
    if (!wasBad && !isBad && a.durationMs > b.durationMs * ratio && a.durationMs - b.durationMs >= minMs) c.slower.push(entry(b, a))
  }
  // Tirado pelo filtro agora (excluído) não é removido: o teste existe, só não rodou.
  const listed = new Set(after.map((r) => r.key))
  for (const [key, b] of old) if (!listed.has(key)) c.removed.push(entry(b, undefined))
  for (const list of [c.regressions, c.fixed, c.stillFailing, c.added, c.removed]) list.sort(byLabel)
  c.slower.sort((x, y) => y.afterMs! / Math.max(1, y.beforeMs!) - x.afterMs! / Math.max(1, x.beforeMs!))
  return c
}

/** Compara dois relatórios (o JSON de um `vvpost run` antigo e o de agora, por exemplo). */
export function compareReports(before: RunReportInput | ReportSummary, after: RunReportInput | ReportSummary, baseline: BaselineInfo = {}, options: CompareOptions = {}): ReportComparison {
  const summary = (x: RunReportInput | ReportSummary) => ('failureGroups' in x ? x : summarizeReport(x))
  return compareResults(testResults(summary(before)), testResults(summary(after)), baseline, options)
}

/** Quantas vezes a sequência alternou entre passar e falhar (excluído e sem resultado não contam). */
export function flipCount(outcomes: readonly ReportOutcome[]): number {
  let flips = 0
  let last: boolean | undefined
  for (const o of outcomes) {
    if (!ran(o)) continue
    const bad = isFailing(o)
    if (last !== undefined && bad !== last) flips++
    last = bad
  }
  return flips
}

/** Instável: alternou entre passar e falhar 3 ou mais vezes nas últimas 10 execuções (a mais antiga primeiro). */
export function isFlaky(outcomes: readonly ReportOutcome[], window = FLAKY_WINDOW, minFlips = FLAKY_MIN_FLIPS): boolean {
  return flipCount(outcomes.slice(-window)) >= minFlips
}

/**
 * Marca os instáveis: `timeline` tem, por chave com ambiente, os resultados das últimas execuções do
 * mesmo perfil (a mais antiga primeiro, a de agora no fim).
 */
export function withFlaky(comparison: ReportComparison, after: TestResultRow[], timeline: ReadonlyMap<string, readonly ReportOutcome[]>): ReportComparison {
  const flaky: ComparisonEntry[] = []
  for (const r of after) {
    const series = timeline.get(r.key)
    if (!series) continue
    const flips = flipCount(series.slice(-FLAKY_WINDOW))
    if (flips >= FLAKY_MIN_FLIPS) flaky.push({ key: r.key, kind: r.kind, label: r.label, environmentId: r.environmentId, after: r.outcome, afterMs: r.durationMs, flips })
  }
  return { ...comparison, flaky: flaky.sort(byLabel) }
}

/**
 * O que o `--fail-on-regression` barra: teste que passava e falhou, ou teste novo que já nasce falhando.
 * O que já falhava na referência (a suíte legada com falhas conhecidas) não muda o código de saída.
 */
export function newFailures(c: ReportComparison): ComparisonEntry[] {
  return [...c.regressions, ...c.added.filter((e) => isFailing(e.after))]
}

/** Totais da comparação, para o topo do relatório e a resposta do MCP. */
export function comparisonCounts(c: ReportComparison) {
  return {
    regressions: c.regressions.length,
    fixed: c.fixed.length,
    stillFailing: c.stillFailing.length,
    added: c.added.length,
    removed: c.removed.length,
    slower: c.slower.length,
    flaky: c.flaky.length
  }
}

/**
 * Compara os resultados de agora com uma referência; com a linha do tempo da referência (as execuções
 * anteriores da mesma seleção, sem a de agora), marca também os instáveis.
 */
export function compareWithBaseline(
  before: { rows: TestResultRow[]; info: BaselineInfo; timeline?: ReadonlyMap<string, readonly ReportOutcome[]> },
  after: TestResultRow[],
  options: CompareOptions = {}
): ReportComparison {
  const c = compareResults(before.rows, after, before.info, options)
  if (!before.timeline) return c
  const series = new Map(after.map((r) => [r.key, [...(before.timeline!.get(r.key) ?? []), r.outcome]]))
  return withFlaky(c, after, series)
}
