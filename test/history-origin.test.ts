import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { normalizeEndpointHistory, normalizeHistoryRuns } from '@vvpost/core/plugins/pages'
import { openHistoryStore } from '../src/main/history/store'
import { pluginRun, requestRun, scenarioRun } from '../src/main/history/record'
import type { ScenarioResult, ScenarioRunReport } from '@shared/ipc'

// Origens de plugin no Histórico (contributes.pages[].history, 0.5.8): o que o plugin devolve em history.runs vira uma
// execução do Histórico marcada com a origem (o VVBuilder, job #N), com filtro próprio, sem gravar duas vezes, e a
// história de um endpoint junta as execuções de todas as origens que passaram por ele.

function scenarios(connectorId: string, outcomes: Record<string, ScenarioResult['outcome']>): ScenarioRunReport {
  const results = Object.entries(outcomes).map(([key, outcome]) => {
    const [endpointId, scenarioId] = key.split('/')
    return {
      endpointId: endpointId!,
      scenarioId: scenarioId!,
      environmentId: 'local',
      outcome,
      request: { method: 'GET', url: `http://x/${endpointId}` },
      status: outcome === 'passed' ? 200 : 500,
      durationMs: 10,
      assertions: []
    } as ScenarioResult
  })
  const totals = { passed: 0, failed: 0, error: 0 }
  for (const r of results) totals[r.outcome]++
  return { runId: 'r', connectorId, startedAt: Date.now() - 60_000, durationMs: 30, results, totals, canceled: false }
}

/** O JSON do `vvpost run --json` como o VVBuilder guarda no gate do contrato. */
// O `--json` grava o resumo antes do resultado: a chave scenarios do resumo (os totais) é sobrescrita pela lista.
const cliJson = (s: ScenarioRunReport) => ({
  version: 1,
  outcome: s.totals.failed ? 'failed' : 'passed',
  flowsSummary: { success: 0, failed: 0 },
  startedAt: s.startedAt,
  durationMs: 40,
  environments: ['local'],
  scenarios: [s],
  flows: [],
  canceled: false
})

describe('history.runs e history.endpoint: o que o plugin devolve, conferido', () => {
  it('fica só o que tem id, ref.label e relatório do vvpost run --json; o resto sai sem derrubar a lista', () => {
    const report = cliJson(scenarios('loja', { 'pedidos/ok': 'passed' }))
    const runs = normalizeHistoryRuns({
      runs: [
        { id: 12, at: '2026-12-09T03:00:00Z', title: 'Gate', ref: { label: 'job #12', chat: 'job:12', route: 'execucoes/12', token: 's' }, report },
        { id: 12, ref: { label: 'repetido' }, report },
        { id: 'sem-ref', report },
        { id: 'sem-relatorio', ref: { label: 'x' } },
        { id: 'versao-2', ref: { label: 'x' }, report: { ...report, version: 2 } },
        { id: 'sem-listas', ref: { label: 'x' }, report: { startedAt: 1 } }
      ]
    })
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ id: '12', at: Date.parse('2026-12-09T03:00:00Z'), title: 'Gate', ref: { label: 'job #12', chat: 'job:12', route: 'execucoes/12' } })
    expect(runs[0]!.ref).not.toHaveProperty('token')
    expect(normalizeHistoryRuns(Array.from({ length: 30 }, (_, i) => ({ id: i, ref: { label: 'j' }, report })))).toHaveLength(20)
    expect(normalizeHistoryRuns(null)).toEqual([])
  })

  it('history.endpoint: itens com id e título, estado curto, tom de uma lista fixa', () => {
    expect(
      normalizeEndpointHistory({
        items: [
          { id: 7, title: '#7 Endpoint Pedidos', state: 'entregue', tone: 'success', at: '2026-12-08', chat: 'job:7', extra: 1 },
          { id: 8, title: '#8', tone: 'roxo' },
          { title: 'sem id' }
        ]
      })
    ).toEqual([
      { id: '7', title: '#7 Endpoint Pedidos', state: 'entregue', tone: 'success', at: '2026-12-08', chat: 'job:7' },
      { id: '8', title: '#8' }
    ])
  })
})

describe('Histórico: execuções de plugin com a origem e a história do endpoint', () => {
  let dir = ''
  beforeEach(() => {
    rmSync(dir, { recursive: true, force: true })
    dir = mkdtempSync(join(tmpdir(), 'vvpost-history-origin-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('grava a execução do plugin como CLI com a origem, filtra por ela, lista os ids conhecidos e acha pelo endpoint', async () => {
    const store = await openHistoryStore(join(dir, 'h.db'))
    try {
      const origin = { pluginId: 'vvpost-vvbuilder', pageId: 'console', label: 'VVBuilder', id: '12', ref: { label: 'job #12', chat: 'job:12' } }
      const [run] = normalizeHistoryRuns([{ id: 12, ref: origin.ref, report: cliJson(scenarios('loja', { 'pedidos/ok': 'passed', 'pedidos/vazio': 'failed', 'itens/ok': 'passed' })) }])
      const id = await store.addRun(pluginRun(run!, origin))
      // Uma execução do app no mesmo endpoint, e uma requisição avulsa do Quick Request pelo endpoint.
      await store.addRun(scenarioRun(scenarios('loja', { 'pedidos/ok': 'passed' }), [], 'Cenários de loja'))
      await store.addRun(
        requestRun(
          { id: 'q', method: 'GET', url: '/pedidos', headers: [], connectorId: 'loja', endpointId: 'pedidos' },
          { ok: false, error: { code: 'TIMEOUT', message: 'x' }, timings: { totalMs: 5 } } as never,
          undefined
        )
      )
      // Outro conector com o mesmo id de endpoint não entra.
      await store.addRun(scenarioRun(scenarios('outra', { 'pedidos/ok': 'failed' }), [], 'Cenários de outra'))

      const [saved] = await store.list({ origin: 'vvpost-vvbuilder/console' })
      expect(saved).toMatchObject({ id, source: 'cli', origin, outcome: 'failed', title: 'VVBuilder · job #12', totals: { passed: 2, failed: 1, error: 0 } })
      expect((await store.list({ origin: true })).map((r) => r.id)).toEqual([id])
      expect(await store.list({ origin: 'outro/plugin' })).toEqual([])
      expect((await store.list({})).find((r) => r.id !== id)?.origin).toBeNull()
      expect(await store.originIds('vvpost-vvbuilder/console')).toEqual(['12'])
      expect(await store.hasOrigin('vvpost-vvbuilder/console/12')).toBe(true)
      expect(await store.hasOrigin('vvpost-vvbuilder/console/13')).toBe(false)
      // As requisições de fora não reproduzem daqui.
      expect((await store.get(id!))!.exchanges.every((x) => !x.replayable)).toBe(true)

      const history = await store.endpointRuns('loja', 'pedidos')
      expect(history.map((h) => h.run.title)).toEqual(['GET /pedidos', 'Cenários de loja', 'VVBuilder · job #12'])
      // O resultado é só o do endpoint: no job #12, 1 passou e 1 falhou em pedidos (itens não conta).
      expect(history[2]).toMatchObject({ outcome: 'failed', totals: { passed: 1, failed: 1, error: 0 } })
      expect(history[2]!.tests).toHaveLength(2)
      expect(history[0]).toMatchObject({ outcome: 'error', totals: { passed: 0, failed: 0, error: 1 } })
      expect(await store.endpointRuns('loja', 'nada')).toEqual([])
    } finally {
      await store.close()
    }
  })
})
