import type { LintReport, HistoryRunSummary, HistoryRunDetail } from '@shared/ipc'
import type { TestResultRow } from '@vvpost/core/report/compare'
import { FLAKY_MIN_FLIPS, FLAKY_WINDOW, flipCount } from '@vvpost/core/report/compare'
import { t } from '../i18n'

/**
 * Os achados do workspace aberto para uma página de plugin que declara `findings` (vvpost.findings): o que está
 * vermelho ou instável no Histórico de testes, o que o lint acusa no contrato (rota do código fora do .obk, rota sem
 * cenário, backend que mudou) e na documentação. Só leitura, e só o que é deste workspace: o Histórico é do app
 * inteiro, então um teste só entra quando o conector (ou o fluxo) dele existe aqui. O relatório de evidência
 * (vvpost.findings.evidence) sai do Histórico, que já grava sem os segredos.
 */

export type FindingKind = 'history' | 'contract' | 'docs'
export const FINDING_KINDS: readonly FindingKind[] = ['history', 'contract', 'docs']

export interface PageFinding {
  /** Estável entre leituras: a chave do teste no Histórico ou código, arquivo e rótulo do lint. */
  id: string
  kind: FindingKind
  title: string
  detail: string
  severity: 'error' | 'warn' | 'info' | 'hint'
  file?: string
  /** history: falhando (o último resultado falhou) ou instável (alternou nas últimas execuções). */
  state?: 'falhando' | 'instavel'
  /** history: a execução de onde sai a evidência e quando foi. */
  runId?: number
  at?: number
  /** history: quantas vezes alternou entre passar e falhar nas últimas FLAKY_WINDOW execuções. */
  flips?: number
}

export interface HistoryReader {
  list(query: { limit?: number }): Promise<HistoryRunSummary[]>
  results(runId: number): Promise<TestResultRow[]>
  get(runId: number): Promise<HistoryRunDetail | null>
}

const FAILING = new Set(['failed', 'error'])
/** As execuções olhadas no Histórico, da mais nova para trás. */
export const HISTORY_RUNS = 60
export const MAX_FINDINGS = 200

/** O teste é deste workspace: scenario:<conector>/... com o conector aqui, ou flow:<fluxo>... com o fluxo aqui. */
export function belongs(key: string, connectors: ReadonlySet<string>, flows: ReadonlySet<string>): boolean {
  const scenario = /^scenario:([^/]+)\//.exec(key)
  if (scenario) return connectors.has(scenario[1]!)
  const flow = /^flow:([^#@]+)/.exec(key)
  return !!flow && flows.has(flow[1]!)
}

/**
 * Os testes vermelhos ou instáveis: por chave, os resultados das últimas execuções (a mais nova manda no estado).
 * Falhando quando o último resultado falhou; instável quando alternou FLAKY_MIN_FLIPS vezes ou mais.
 */
export async function historyFindings(store: HistoryReader, connectors: ReadonlySet<string>, flows: ReadonlySet<string>): Promise<PageFinding[]> {
  const runs = (await store.list({ limit: HISTORY_RUNS })).filter((r) => r.outcome !== 'canceled' && r.totals)
  // Da mais antiga para a mais nova, para a série de cada teste ficar na ordem do tempo.
  const series = new Map<string, { row: TestResultRow; runId: number; at: number; outcomes: string[]; lastFailure?: { runId: number; at: number; row: TestResultRow } }>()
  for (const run of [...runs].reverse()) {
    for (const row of await store.results(run.id)) {
      if (!belongs(row.key, connectors, flows)) continue
      const s = series.get(row.key) ?? { row, runId: run.id, at: run.createdAt, outcomes: [] }
      s.row = row
      s.runId = run.id
      s.at = run.createdAt
      s.outcomes.push(row.outcome)
      if (FAILING.has(row.outcome)) s.lastFailure = { runId: run.id, at: run.createdAt, row }
      series.set(row.key, s)
    }
  }
  const out: PageFinding[] = []
  for (const [key, s] of series) {
    const flips = flipCount(s.outcomes.slice(-FLAKY_WINDOW) as TestResultRow['outcome'][])
    const failing = FAILING.has(s.row.outcome)
    if (!failing && flips < FLAKY_MIN_FLIPS) continue
    const evidence = failing ? { runId: s.runId, at: s.at, row: s.row } : s.lastFailure ?? { runId: s.runId, at: s.at, row: s.row }
    const why = [evidence.row.reason, evidence.row.message].filter(Boolean).join(': ')
    out.push({
      id: key,
      kind: 'history',
      title: s.row.label,
      detail: failing
        ? t('falhando no ambiente {env}{why}', { env: s.row.environmentId, why: why ? ` (${why.slice(0, 300)})` : '' })
        : t('instável no ambiente {env}: alternou {n} vezes nas últimas execuções{why}', { env: s.row.environmentId, n: flips, why: why ? ` (última falha: ${why.slice(0, 300)})` : '' }),
      severity: failing ? 'error' : 'warn',
      state: failing ? 'falhando' : 'instavel',
      runId: evidence.runId,
      at: evidence.at,
      flips
    })
  }
  return out.sort((a, b) => (a.state === b.state ? (b.at ?? 0) - (a.at ?? 0) : a.state === 'falhando' ? -1 : 1)).slice(0, MAX_FINDINGS)
}

/** Do lint: o que é do contrato (código × .obk, rota sem cenário, backend) e o que é da documentação. */
const CONTRACT = /^(code-route|code-call|code-error|code-integration|backend-|endpoint-scenario|scenario-status-assertion|example-schema|db-)/
const DOCS = /^doc-/

export function lintFindings(report: LintReport | null): { contract: PageFinding[]; docs: PageFinding[] } {
  const contract: PageFinding[] = []
  const docs: PageFinding[] = []
  for (const f of report?.findings ?? []) {
    if (f.severity !== 'error' && f.severity !== 'warn') continue
    const kind: FindingKind | null = CONTRACT.test(f.code) ? 'contract' : DOCS.test(f.code) ? 'docs' : null
    if (!kind) continue
    const finding: PageFinding = {
      id: `${f.code}:${f.file}:${f.label ?? f.line ?? ''}`,
      kind,
      title: `${f.code}${f.label ? ` · ${f.label}` : ''}`,
      detail: f.hint ? `${f.message} ${f.hint}` : f.message,
      severity: f.severity,
      file: f.file
    }
    ;(kind === 'contract' ? contract : docs).push(finding)
  }
  return { contract: contract.slice(0, MAX_FINDINGS), docs: docs.slice(0, MAX_FINDINGS) }
}

/** Teto da evidência que vai para a página (e dali para o job). */
export const MAX_EVIDENCE_CHARS = 30_000

/**
 * A evidência de um achado do Histórico: o relatório em markdown da execução, com o teste do achado no topo.
 * Só para uma chave que é deste workspace e que está na execução pedida.
 */
export async function historyEvidence(
  store: HistoryReader,
  runId: number,
  key: string,
  render: (detail: HistoryRunDetail) => Promise<string>
): Promise<string> {
  const detail = await store.get(runId)
  if (!detail) throw new Error(t('a execução #{id} não está mais no Histórico', { id: runId }))
  const row = (await store.results(runId)).find((r) => r.key === key)
  if (!row) throw new Error(t('o teste {key} não está na execução #{id}', { key, id: runId }))
  const head = [
    `# ${row.label}`,
    '',
    `- ${t('Resultado')}: ${row.outcome}${row.reason ? ` (${row.reason})` : ''}`,
    `- ${t('Ambiente')}: ${row.environmentId}`,
    `- ${t('Execução')}: #${runId} ${detail.title} (${new Date(detail.createdAt).toISOString().slice(0, 16)}Z)`,
    ...(row.message ? ['', '```', row.message.slice(0, 2000), '```'] : []),
    '',
    '---',
    ''
  ].join('\n')
  const body = await render(detail)
  const text = head + body
  return text.length > MAX_EVIDENCE_CHARS ? `${text.slice(0, MAX_EVIDENCE_CHARS)}\n\n… (${t('relatório cortado')})` : text
}
