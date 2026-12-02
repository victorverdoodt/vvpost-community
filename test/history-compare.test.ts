import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { main, type Io } from '../src/main/cli'
import {
  compareReports,
  compareResults,
  compareWithBaseline,
  flipCount,
  htmlReport,
  isFlaky,
  markdownReport,
  newFailures,
  summarizeReport,
  testResults,
  type RunReportInput,
  type TestResultRow
} from '@vvpost/core/report'
import { openHistoryStore } from '../src/main/history/store'
import { flowRun, scenarioRun } from '../src/main/history/record'
import { runSelection, scenarioSelection } from '../src/main/history/selection'
import type { FlowRunReport, ScenarioResult, ScenarioRunReport } from '@shared/ipc'

// Histórico comparado (etapa 3 do plano de perfis, histórico e relatórios): a chave estável por teste,
// os resultados no Histórico, a comparação no motor, --baseline e --fail-on-regression no CLI e a seção
// de regressões nos relatórios.

const row = (key: string, outcome: TestResultRow['outcome'], durationMs = 100, environmentId = 'hml'): TestResultRow => ({
  key: `${key}@${environmentId}`,
  kind: key.startsWith('flow:') ? 'flow' : 'scenario',
  label: key.replace(/^\w+:/, ''),
  environmentId,
  outcome,
  durationMs
})

describe('compareResults (motor)', () => {
  it('separa regressões, corrigidos, continuam falhando, novos, removidos e mais lentos', () => {
    const before = [
      row('scenario:loja/a/ok', 'passed'),
      row('scenario:loja/b/ok', 'failed'),
      row('scenario:loja/c/ok', 'error'),
      row('scenario:loja/d/ok', 'passed', 100),
      row('scenario:loja/e/ok', 'passed'),
      row('scenario:loja/f/ok', 'passed', 10),
      row('flow:compra', 'passed')
    ]
    const after = [
      { ...row('scenario:loja/a/ok', 'failed'), reason: 'HTTP_STATUS', message: '500' },
      row('scenario:loja/b/ok', 'passed'),
      row('scenario:loja/c/ok', 'failed'),
      row('scenario:loja/d/ok', 'passed', 400),
      // Tirado pelo filtro agora: não é "removido".
      row('scenario:loja/e/ok', 'excluded'),
      // 10 ms → 30 ms é 3×, mas só 20 ms a mais: não é "mais lento".
      row('scenario:loja/f/ok', 'passed', 30),
      row('scenario:loja/novo/ok', 'failed'),
      // Fluxo pulado pela dependência conta como falha.
      row('flow:compra', 'skipped')
    ]
    const c = compareResults(before, after, { label: 'ontem.json' })
    expect(c.regressions.map((e) => e.key)).toEqual(['flow:compra@hml', 'scenario:loja/a/ok@hml'])
    expect(c.regressions[1]).toMatchObject({ before: 'passed', after: 'failed', reason: 'HTTP_STATUS', message: '500' })
    expect(c.fixed.map((e) => e.key)).toEqual(['scenario:loja/b/ok@hml'])
    expect(c.stillFailing.map((e) => e.key)).toEqual(['scenario:loja/c/ok@hml'])
    expect(c.added.map((e) => e.key)).toEqual(['scenario:loja/novo/ok@hml'])
    expect(c.removed).toEqual([])
    expect(c.slower.map((e) => [e.key, e.beforeMs, e.afterMs])).toEqual([['scenario:loja/d/ok@hml', 100, 400]])
    // --fail-on-regression: regressão e teste novo falhando; o que já falhava não conta.
    expect(newFailures(c).map((e) => e.key)).toEqual(['flow:compra@hml', 'scenario:loja/a/ok@hml', 'scenario:loja/novo/ok@hml'])
    // Sem o teste agora (nem como excluído): removido.
    expect(compareResults(before, after.filter((r) => !r.key.includes('/e/'))).removed.map((e) => e.key)).toEqual(['scenario:loja/e/ok@hml'])
    // Os limites do perfil.
    expect(compareResults(before, after, {}, { slowerRatio: 2, slowerMinMs: 10 }).slower.map((e) => e.key)).toEqual(['scenario:loja/d/ok@hml', 'scenario:loja/f/ok@hml'])
  })

  it('instável: 3 ou mais alternâncias entre passar e falhar nas últimas 10', () => {
    expect(flipCount(['passed', 'failed', 'passed', 'failed'])).toBe(3)
    expect(flipCount(['passed', 'excluded', 'passed', 'error', 'skipped'])).toBe(1)
    expect(isFlaky(['passed', 'failed', 'passed'])).toBe(false)
    expect(isFlaky(['passed', 'failed', 'passed', 'failed'])).toBe(true)
    // Só as últimas 10 contam.
    expect(isFlaky(['passed', 'failed', 'passed', 'failed', ...Array(10).fill('passed')])).toBe(false)
    const timeline = new Map([['scenario:loja/a/ok@hml', ['passed', 'failed', 'passed'] as const]])
    const c = compareWithBaseline({ rows: [row('scenario:loja/a/ok', 'passed')], info: {}, timeline }, [row('scenario:loja/a/ok', 'failed')])
    expect(c.flaky).toMatchObject([{ key: 'scenario:loja/a/ok@hml', flips: 3 }])
  })
})

/** Um lote de cenários em dois ambientes, com os resultados pedidos. */
function scenarioReport(outcomes: Record<string, ScenarioResult['outcome']>, durationMs = 50): ScenarioRunReport {
  const results: ScenarioResult[] = Object.entries(outcomes).map(([key, outcome]) => {
    const [endpointId, scenarioId, environmentId] = key.split('/')
    return {
      endpointId: endpointId!,
      scenarioId: scenarioId!,
      environmentId: environmentId!,
      outcome,
      request: { method: 'GET', url: `http://x/${endpointId}` },
      ...(outcome !== 'error' && { status: outcome === 'passed' ? 200 : 500 }),
      durationMs,
      assertions: outcome === 'failed' ? [{ target: 'status', operator: 'equals', expected: 200, actual: 500, passed: false, message: '<b>500</b>' }] : [],
      ...(outcome === 'error' && { error: { code: 'TIMEOUT', message: 'tempo esgotado' } })
    } as ScenarioResult
  })
  const totals = { passed: 0, failed: 0, error: 0 }
  for (const r of results) totals[r.outcome]++
  return { runId: 'r', connectorId: 'loja', startedAt: Date.now(), durationMs: 100, results, totals, canceled: false }
}

const input = (report: ScenarioRunReport): RunReportInput => ({ startedAt: report.startedAt, durationMs: 100, environments: ['hml'], scenarios: [report], flows: [], canceled: false })

describe('relatórios com a comparação', () => {
  it('HTML e Markdown trazem a seção de regressões e a marca "regrediu" na matriz, escapando o que veio da resposta', () => {
    const before = input(scenarioReport({ 'itens/ok/hml': 'passed', 'itens/nome/hml': 'failed' }))
    const after = input(scenarioReport({ 'itens/ok/hml': 'failed', 'itens/nome/hml': 'passed' }))
    const comparison = compareReports(before, after, { label: '<ontem>.json', git: { commit: 'aaaabbbbccccdddd' } })
    const summary = summarizeReport(after)
    const html = htmlReport(after, summary, { comparison })
    expect(html).toContain('Comparação com a referência')
    expect(html).toContain('&lt;ontem&gt;.json')
    expect(html).toContain('commit aaaabbbbcccc')
    expect(html).toMatch(/Regressões<\/span> 1/)
    expect(html).toMatch(/Corrigidos<\/span> 1/)
    expect(html).toContain('class="tag t-reg">regrediu')
    expect(html).not.toContain('<b>500</b>')
    const md = markdownReport(after, summary, { comparison })
    expect(md).toContain('### 🔻 Comparação com a referência')
    expect(md).toContain('1 regressão · 1 corrigido · 0 mais lento')
    expect(md).toMatch(/\*\*Regressões\*\*\n\n- `loja\/itens\/ok` em hml · `ASSERTION status`/)
    // Sem regressão, o ícone verde.
    expect(markdownReport(before, summarizeReport(before), { comparison: compareReports(before, before) })).toContain('### ✅ Comparação com a referência')
  })
})

describe('Histórico: resultado por teste, perfil e referência', () => {
  let dir = ''
  beforeEach(() => {
    rmSync(dir, { recursive: true, force: true })
    dir = mkdtempSync(join(tmpdir(), 'vvpost-history-compare-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('grava os resultados, filtra por perfil, acha a referência da mesma seleção e marca os instáveis', async () => {
    const store = await openHistoryStore(join(dir, 'h.db'))
    try {
      const sequence: ScenarioResult['outcome'][] = ['passed', 'failed', 'passed', 'failed']
      const ids: number[] = []
      for (const outcome of sequence) {
        ids.push((await store.addRun(scenarioRun(scenarioReport({ 'itens/ok/hml': outcome, 'itens/nome/hml': 'passed' }), [], 'Cenários', { profileId: 'smoke' })))!)
      }
      // Outra seleção (sem perfil) e um lote avulso do agente: não entram na referência do perfil.
      await store.addRun(scenarioRun(scenarioReport({ 'itens/ok/hml': 'passed' }), [], 'Cenários'))
      await store.addRun(scenarioRun(scenarioReport({ 'itens/ok/hml': 'passed' }), [], 'Lote', { batch: true, profileId: 'smoke' }))

      expect(await store.results(ids[0]!)).toEqual([
        expect.objectContaining({ key: 'scenario:loja/itens/ok@hml', outcome: 'passed', label: 'loja/itens/ok' }),
        expect.objectContaining({ key: 'scenario:loja/itens/nome@hml', outcome: 'passed' })
      ])
      expect((await store.list({ profileId: 'smoke' })).map((r) => r.id).slice(-4)).toEqual([...ids].reverse())
      expect(await store.profiles()).toEqual(['smoke'])

      const selection = runSelection({ source: 'scenarios', profileId: 'smoke', selection: scenarioSelection('loja', ['hml']) })
      const [run] = await store.list({ profileId: 'smoke', limit: 1, source: 'scenarios' })
      expect(run!.selection).not.toBe(selection) // o lote avulso tem a dele
      expect((await store.lastRun(selection))!.id).toBe(ids[3])
      expect((await store.lastRun(selection, ids[3]))!.id).toBe(ids[2])

      const compared = await store.compare(ids[3]!)
      expect(compared!.baseline.id).toBe(ids[2])
      expect(compared!.comparison.regressions.map((e) => e.key)).toEqual(['scenario:loja/itens/ok@hml'])
      expect(compared!.comparison.flaky).toMatchObject([{ key: 'scenario:loja/itens/ok@hml', flips: 3 }])
      // Com a referência escolhida.
      expect((await store.compare(ids[3]!, ids[1]))!.comparison.stillFailing.map((e) => e.key)).toEqual(['scenario:loja/itens/ok@hml'])
      expect(await store.compare(ids[0]!)).toBeNull()

      const timeline = await store.timeline(['scenario:loja/itens/ok@hml'], { limit: 3, selection })
      expect(timeline.get('scenario:loja/itens/ok@hml')!.map((p) => p.outcome)).toEqual(['failed', 'passed', 'failed'])
      expect((await store.comparable(ids[3]!)).slice(0, 3).map((r) => r.id)).toEqual([ids[2], ids[1], ids[0]])

      // Apagar a execução leva os resultados junto (a retenção é a mesma).
      await store.delete(ids[3]!)
      expect(await store.results(ids[3]!)).toEqual([])
    } finally {
      await store.close()
    }
  })

  it('o resultado por teste passa pelo sanitizer: segredo na mensagem da falha não chega ao disco', async () => {
    const { createSecretSanitizer } = await import('@vvpost/core/sanitizer')
    const secret = 'tok-9f8e7d6c5b4a39281706'
    const sanitizer = createSecretSanitizer()
    sanitizer.add(secret)
    const path = join(dir, 's.db')
    const store = await openHistoryStore(path)
    try {
      const report = scenarioReport({ 'itens/ok/hml': 'failed' })
      report.results[0]!.assertions[0]!.message = `recebido ${secret}`
      const id = await store.addRun(scenarioRun(report, [], 'Cenários'), { sanitizer, level: 'metadata' })
      const [result] = await store.results(id!)
      expect(result!.message).not.toContain(secret)
      expect(result!.message).toContain('recebido')
    } finally {
      await store.close()
    }
    expect(readFileSync(path).includes(secret)).toBe(false)
  })

  it('cada caso de fluxo em cada ambiente tem a sua referência', async () => {
    const store = await openHistoryStore(join(dir, 'f.db'))
    try {
      const report = (caseId: string, outcome: FlowRunReport['outcome']): FlowRunReport => ({
        runId: 'f',
        flowId: 'compra',
        startedAt: Date.now(),
        durationMs: 10,
        results: [],
        outcome,
        case: { id: caseId, name: caseId, failures: outcome === 'success' ? [] : ['esperava 200'] }
      })
      const a1 = await store.addRun(flowRun(report('a', 'success'), [], 'hml'))
      await store.addRun(flowRun(report('b', 'failed'), [], 'hml'))
      const a2 = await store.addRun(flowRun(report('a', 'failed'), [], 'hml'))
      const c = await store.compare(a2!)
      expect(c!.baseline.id).toBe(a1)
      expect(c!.comparison.regressions).toMatchObject([{ key: 'flow:compra#a@hml', before: 'passed', after: 'failed' }])
    } finally {
      await store.close()
    }
  })
})

// --- CLI: --baseline, --fail-on-regression e vvpost report compare ---

let server: Server
let origin = ''
let root = ''
let workspace = ''
/** O que o servidor quebra agora. */
let broken = new Set<string>()

const put = (path: string, data: unknown) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), JSON.stringify(data, null, 2))
}

beforeAll(async () => {
  server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    const name = (req.url ?? '').split('?')[0]!.slice(1)
    res.statusCode = broken.has(name) ? 500 : 200
    res.end(JSON.stringify({ ok: !broken.has(name) }))
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => {
  await new Promise((r) => server.close(r))
  rmSync(root, { recursive: true, force: true })
})

beforeEach(() => {
  broken = new Set()
  rmSync(root, { recursive: true, force: true })
  root = mkdtempSync(join(tmpdir(), 'vvpost-baseline-'))
  workspace = join(root, 'ws')
  const endpoint = (id: string) => ({ id, name: id, method: 'GET', path: `/${id}`, scenarios: [{ id: 'ok', name: 'OK', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }] })
  put('connectors/loja.connector.vvpost.json', { id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: '{{BASE_URL}}' }, endpoints: ['a', 'b', 'legado'].map(endpoint) })
  put('environments/hml.env.json', { id: 'hml', name: 'hml', variables: { BASE_URL: { type: 'string', value: origin } } })
  put('.vvpost/profiles.json', { profiles: [{ id: 'smoke', name: 'Smoke', environments: ['hml'], select: { connectors: ['loja'] } }] })
})

async function cli(args: string[]) {
  let stdout = ''
  let stderr = ''
  const io: Io = {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: join(root, 'user-data'), GITHUB_SHA: 'abc123def4567890' },
    cwd: root,
    isTTY: false,
    appDir: join(root, 'app')
  }
  const code = await main(['--workspace', workspace, ...args], io)
  return { code, stdout, stderr }
}
const read = (path: string) => readFileSync(join(root, path), 'utf8')

describe('vvpost run --baseline', () => {
  it('compara com o JSON do job anterior; --fail-on-regression ignora a falha que já existia', async () => {
    broken = new Set(['legado'])
    const first = await cli(['run', '--profile', 'smoke', '--json', 'antes.json'])
    expect(first.code).toBe(1)

    // A falha conhecida continua: com --fail-on-regression, sai com 0.
    const same = await cli(['run', '--profile', 'smoke', '--baseline', 'antes.json', '--fail-on-regression'])
    expect(same.stdout).toContain('Comparado com antes.json')
    expect(same.stdout).toContain('0 regressões')
    expect(same.code).toBe(0)
    // Sem a opção, o código de saída é o de sempre.
    expect((await cli(['run', '--profile', 'smoke', '--baseline', 'antes.json'])).code).toBe(1)

    // Quebrou "a" e consertou "legado": regressão, código 1, e a seção nos relatórios.
    broken = new Set(['a'])
    const worse = await cli(['run', '--profile', 'smoke', '--baseline', 'antes.json', '--fail-on-regression', '--json', 'depois.json', '--html', 'r.html', '--markdown', 'r.md'])
    expect(worse.code).toBe(1)
    expect(worse.stdout).toMatch(/Regressões:\n {2}loja\/a\/ok \[hml\] · ASSERTION status/)
    expect(worse.stdout).toMatch(/Corrigidos:\n {2}loja\/legado\/ok \[hml\]/)
    const json = JSON.parse(read('depois.json'))
    expect(json.comparison.counts).toMatchObject({ regressions: 1, fixed: 1 })
    expect(json.comparison.baseline).toMatchObject({ label: 'antes.json', profileId: 'smoke', git: { commit: 'abc123def4567890' } })
    expect(json.meta.comparison).toBeUndefined()
    expect(read('r.html')).toContain('Comparação com a referência')
    expect(read('r.md')).toContain('1 regressão · 1 corrigido')

    // vvpost report compare: os dois JSON, sem rodar nada.
    const compared = await cli(['report', 'compare', 'antes.json', 'depois.json', '--fail-on-regression', '--markdown', 'c.md'])
    expect(compared.code).toBe(1)
    expect(compared.stdout).toContain('1 regressões, 1 corrigidos')
    expect(read('c.md')).toContain('Comparação com a referência')
    expect((await cli(['report', 'compare', 'antes.json'])).code).toBe(2)
  })

  it('--baseline last lê a última execução do mesmo perfil no histórico', async () => {
    const none = await cli(['run', '--profile', 'smoke', '--baseline', 'last', '--history', 'metadata'])
    expect(none.code).toBe(0)
    expect(none.stderr).toContain('nenhuma execução anterior')
    broken = new Set(['b'])
    const r = await cli(['run', '--profile', 'smoke', '--baseline', 'last', '--fail-on-regression', '--history', 'metadata'])
    expect(r.stderr).toBe('')
    expect(r.stdout).toContain('Comparado com Histórico #1')
    expect(r.stdout).toMatch(/Regressões:\n {2}loja\/b\/ok \[hml\]/)
    expect(r.code).toBe(1)
    const store = await openHistoryStore(join(root, 'user-data', 'vvpost.db'))
    try {
      const [last] = await store.list({ profileId: 'smoke' })
      expect(last).toMatchObject({ profileId: 'smoke', gitCommit: 'abc123def4567890', selection: 'profile:smoke' })
      expect((await store.results(last!.id)).find((x) => x.key === 'scenario:loja/b/ok@hml')).toMatchObject({ outcome: 'failed', reason: 'ASSERTION status' })
    } finally {
      await store.close()
    }
  })

  it('erros de uso: --fail-on-regression sem --baseline e baseline que não é relatório', async () => {
    const a = await cli(['run', '--profile', 'smoke', '--fail-on-regression'])
    expect(a.code).toBe(2)
    expect(a.stderr).toContain('--fail-on-regression precisa de --baseline')
    writeFileSync(join(root, 'x.json'), '{"a":1}')
    const b = await cli(['run', '--profile', 'smoke', '--baseline', 'x.json'])
    expect(b.code).toBe(2)
    expect(b.stderr).toContain('não é um relatório JSON do vvpost run')
  })
})

describe('chave estável', () => {
  it('é a mesma do relatório, do Histórico e do --skip (com a iteração e o caso)', () => {
    const report = scenarioReport({ 'itens/ok/hml': 'passed' })
    report.results[0]!.iteration = 2
    const keys = testResults(summarizeReport(input(report))).map((r) => r.key)
    expect(keys).toEqual(['scenario:loja/itens/ok#2@hml'])
  })
})
