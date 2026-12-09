import { describe, expect, it } from 'vitest'
import type { HistoryRunDetail, HistoryRunSummary, LintFindingView, LintReport } from '@shared/ipc'
import type { TestResultRow } from '@vvpost/core/report/compare'
import { belongs, historyEvidence, historyFindings, lintFindings, MAX_EVIDENCE_CHARS, type HistoryReader } from '../src/main/workspace/page-findings'

const connectors = new Set(['loja'])
const flows = new Set(['compra'])

const run = (id: number, extra: Partial<HistoryRunSummary> = {}): HistoryRunSummary =>
  ({ id, createdAt: id * 1000, title: `execução ${id}`, outcome: 'failed', totals: { passed: 1, failed: 1, error: 0 }, ...extra }) as HistoryRunSummary

const row = (key: string, outcome: TestResultRow['outcome'], extra: Partial<TestResultRow> = {}): TestResultRow => ({
  key,
  kind: 'scenario',
  label: key,
  environmentId: 'local',
  outcome,
  durationMs: 1,
  ...extra
})

/** Histórico falso: as execuções da mais nova para a mais antiga, como o store devolve. */
function store(runs: HistoryRunSummary[], results: Record<number, TestResultRow[]>): HistoryReader {
  return {
    list: async () => [...runs].sort((a, b) => b.id - a.id),
    results: async (id) => results[id] ?? [],
    get: async (id) => (runs.find((r) => r.id === id) as unknown as HistoryRunDetail) ?? null
  }
}

describe('achados do workspace para a página (vvpost.findings)', () => {
  it('um teste é do workspace só quando o conector ou o fluxo existe aqui', () => {
    expect(belongs('scenario:loja/pedido/ok@local', connectors, flows)).toBe(true)
    expect(belongs('scenario:outro/pedido/ok@local', connectors, flows)).toBe(false)
    expect(belongs('flow:compra#1@local', connectors, flows)).toBe(true)
    expect(belongs('flow:compra@local', connectors, flows)).toBe(true)
    expect(belongs('flow:venda@local', connectors, flows)).toBe(false)
    expect(belongs('qualquer', connectors, flows)).toBe(false)
  })

  it('vermelho no último resultado e instável quando alterna; o resto fica de fora', async () => {
    const verde = 'scenario:loja/pedido/ok@local'
    const vermelho = 'scenario:loja/pedido/erro@local'
    const instavel = 'flow:compra@local'
    const alheio = 'scenario:outro/x/y@local'
    const outcomes: Record<string, TestResultRow['outcome'][]> = {
      [verde]: ['passed', 'passed', 'passed', 'passed', 'passed'],
      [vermelho]: ['passed', 'passed', 'passed', 'passed', 'failed'],
      [instavel]: ['passed', 'failed', 'passed', 'failed', 'passed'],
      [alheio]: ['failed', 'failed', 'failed', 'failed', 'failed']
    }
    const runs = [1, 2, 3, 4, 5].map((id) => run(id))
    const results: Record<number, TestResultRow[]> = {}
    runs.forEach((r, i) => {
      results[r.id] = Object.entries(outcomes).map(([key, o]) => row(key, o[i]!, o[i] === 'failed' ? { reason: 'HTTP_STATUS', message: 'esperava 200' } : {}))
    })
    // Execução cancelada ou sem totais não conta.
    runs.push(run(6, { outcome: 'canceled' }), run(7, { totals: null }))
    results[6] = [row(verde, 'failed')]
    results[7] = [row(verde, 'failed')]

    const found = await historyFindings(store(runs, results), connectors, flows)
    expect(found.map((f) => [f.id, f.state, f.severity, f.runId])).toEqual([
      [vermelho, 'falhando', 'error', 5],
      // A evidência do instável é a última falha dele.
      [instavel, 'instavel', 'warn', 4]
    ])
    expect(found[0]!.detail).toContain('HTTP_STATUS: esperava 200')
    expect(found[1]!.flips).toBe(4)
  })

  it('o lint vira achados de contrato e de documentação, só error e warn', () => {
    const f = (code: string, severity: LintFindingView['severity'], extra: Partial<LintFindingView> = {}): LintFindingView => ({
      code,
      message: `msg ${code}`,
      severity,
      file: 'loja.obk',
      format: 'vvpost',
      ...extra
    })
    const report: LintReport = {
      findings: [
        f('code-route-missing', 'warn', { label: 'GET /pedidos', hint: 'crie o endpoint' }),
        f('endpoint-scenario', 'error', { line: 3 }),
        f('doc-broken-reference', 'warn', { file: 'docs/a.md' }),
        f('doc-stale', 'info'),
        f('naming', 'error')
      ],
      summary: { error: 2, warn: 2, info: 1, hint: 0 },
      issues: [],
      fixable: 0
    }
    const { contract, docs } = lintFindings(report)
    expect(contract.map((c) => [c.id, c.title, c.detail])).toEqual([
      ['code-route-missing:loja.obk:GET /pedidos', 'code-route-missing · GET /pedidos', 'msg code-route-missing crie o endpoint'],
      ['endpoint-scenario:loja.obk:3', 'endpoint-scenario', 'msg endpoint-scenario']
    ])
    expect(docs.map((d) => [d.kind, d.file])).toEqual([['docs', 'docs/a.md']])
    expect(lintFindings(null)).toEqual({ contract: [], docs: [] })
  })

  it('a evidência traz o teste no topo e o relatório, com teto', async () => {
    const key = 'scenario:loja/pedido/erro@local'
    const s = store([run(9)], { 9: [row(key, 'failed', { reason: 'TIMEOUT', message: 'passou de 30 s' })] })
    const text = await historyEvidence(s, 9, key, async () => 'corpo do relatório')
    expect(text).toContain(`# ${key}`)
    expect(text).toContain('failed (TIMEOUT)')
    expect(text).toContain('#9 execução 9')
    expect(text).toContain('passou de 30 s')
    expect(text.endsWith('corpo do relatório')).toBe(true)

    const big = await historyEvidence(s, 9, key, async () => 'x'.repeat(MAX_EVIDENCE_CHARS * 2))
    expect(big.length).toBeLessThan(MAX_EVIDENCE_CHARS + 100)

    await expect(historyEvidence(s, 10, key, async () => '')).rejects.toThrow('#10')
    await expect(historyEvidence(s, 9, 'scenario:loja/x/y@local', async () => '')).rejects.toThrow('scenario:loja/x/y@local')
  })
})
