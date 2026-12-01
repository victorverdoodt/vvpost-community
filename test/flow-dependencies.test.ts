import { describe, expect, it } from 'vitest'
import type { Flow } from '@vvpost/schemas'
import { validateFlow } from '@vvpost/schemas'
import type { FlowRunReport } from '@vvpost/core/types'
import { planFlowRows, rowsOfFlow, runFlowPlan, type FlowJob } from '@vvpost/core/flows/dependencies'

const flow = (id: string, extra: Partial<Flow> = {}): Flow => ({ id, name: id, nodes: [], ...extra })
const ids = (rows: { flow: Flow; case?: { id: string } }[]) => rows.map((r) => (r.case ? `${r.flow.id}#${r.case.id}` : r.flow.id))
const report = (job: FlowJob, outcome: FlowRunReport['outcome']): FlowRunReport => ({ runId: '', flowId: job.row.flow.id, startedAt: 0, durationMs: 0, results: [], outcome })

describe('dependsOn entre fluxos: o plano', () => {
  const login = flow('login')
  const pedido = flow('pedido', { dependsOn: ['login'], cases: [{ id: 'ok', name: 'ok' }, { id: 'ruim', name: 'ruim', dependsOn: ['#ok'] }] })
  const relatorio = flow('relatorio', { dependsOn: ['pedido#ok'] })

  it('põe as dependências antes, mesmo fora da seleção, e diz quais entraram só por isso', () => {
    const plan = planFlowRows(rowsOfFlow(relatorio), [login, pedido, relatorio])
    expect(ids(plan.rows)).toEqual(['login', 'pedido#ok', 'relatorio'])
    expect([...plan.added]).toEqual(['login', 'pedido#ok'])
    expect(plan.deps.get('relatorio')).toEqual(['pedido#ok'])
    expect(plan.errors).toEqual([])
  })

  it('"<fluxo>" espera todos os casos; "#<caso>" é outro caso do mesmo fluxo', () => {
    const plan = planFlowRows([{ flow: flow('fim', { dependsOn: ['pedido'] }) }], [login, pedido])
    expect(ids(plan.rows)).toEqual(['login', 'pedido#ok', 'pedido#ruim', 'fim'])
    expect(plan.deps.get('pedido#ruim')).toEqual(['login', 'pedido#ok'])
  })

  it('ciclo e referência que não existe são erro só da linha que os alcança', () => {
    const a = flow('a', { dependsOn: ['b'] })
    const b = flow('b', { dependsOn: ['a'] })
    const c = flow('c', { dependsOn: ['nada'] })
    const d = flow('d', { dependsOn: ['pedido#nenhum'] })
    const plan = planFlowRows([a, c, d, login].map((f) => ({ flow: f })), [a, b, c, d, login, pedido])
    expect(plan.errors.map((e) => [e.row.flow.id, e.error])).toEqual([
      ['a', 'dependsOn em ciclo: a → b → a'],
      ['c', 'c depende de nada, que não é um fluxo comum do workspace'],
      ['d', 'd depende de pedido#nenhum, mas o fluxo pedido não tem o caso nenhum']
    ])
    expect(ids(plan.rows)).toEqual(['login'])
  })

  it('um caso que cita o próprio fluxo é ciclo', () => {
    const f = flow('f', { cases: [{ id: 'x', name: 'x', dependsOn: ['f'] }] })
    expect(planFlowRows(rowsOfFlow(f), [f]).errors[0]!.error).toBe('dependsOn em ciclo: f#x → f#x')
  })

  it('o schema recusa o que dá para ver no próprio arquivo', () => {
    const bad = validateFlow({ id: 'f', name: 'f', nodes: [], dependsOn: ['f', '#x'], cases: [{ id: 'x', name: 'x', dependsOn: ['#x', '#y', 'outro#z'] }] })
    expect(bad.ok).toBe(false)
    const messages = bad.ok ? [] : bad.issues.map((i) => `${i.path}: ${i.message}`)
    expect(messages).toEqual(expect.arrayContaining([
      expect.stringMatching(/^\/dependsOn\/0: /),
      expect.stringMatching(/^\/dependsOn\/1: /),
      '/cases/0/dependsOn/0: "#x": um caso não pode depender de si mesmo',
      '/cases/0/dependsOn/1: caso "y" não existe no fluxo'
    ]))
    expect(messages.some((m) => m.startsWith('/cases/0/dependsOn/2'))).toBe(false)
    expect(validateFlow({ id: 'f', name: 'f', nodes: [], dependsOn: ['g#c', 'h'] }).ok).toBe(true)
    expect(validateFlow({ id: 'f', name: 'f', nodes: [], dependsOn: ['tem espaço'] }).ok).toBe(false)
  })
})

describe('dependsOn entre fluxos: a execução', () => {
  it('roda cada linha depois das que ela espera, no mesmo ambiente, e pula quem depende de uma que falhou', async () => {
    const a = flow('a')
    const b = flow('b', { dependsOn: ['a'] })
    const c = flow('c', { dependsOn: ['b'] })
    const plan = planFlowRows([c].map((f) => ({ flow: f })), [a, b, c])
    const started: string[] = []
    const runs = await runFlowPlan({
      plan,
      environmentIds: ['dev', 'hml'],
      concurrency: 8,
      run: async (job) => {
        started.push(`${job.rowId}@${job.environmentId}`)
        await new Promise((r) => setTimeout(r, 5))
        // Em hml o "a" falha: b e c ficam pulados lá, e rodam em dev.
        return report(job, job.rowId === 'a' && job.environmentId === 'hml' ? 'failed' : 'success')
      }
    })
    expect(started).toEqual(['a@dev', 'a@hml', 'b@dev', 'c@dev'])
    const byKey = Object.fromEntries(runs.map((r) => [`${r.job.rowId}@${r.job.environmentId}`, r.report]))
    expect(byKey['b@hml']).toMatchObject({ outcome: 'failed', results: [], skipped: { code: 'DEPENDENCY_FAILED', dependency: 'a', message: 'depende de a, que não passou; não rodou' } })
    expect(byKey['c@hml']!.skipped).toMatchObject({ dependency: 'b', message: 'depende de b, que foi pulado; não rodou' })
    expect(byKey['c@dev']!.outcome).toBe('success')
    // Na ordem do plano, ambiente por ambiente.
    expect(runs.map((r) => `${r.job.rowId}@${r.job.environmentId}`)).toEqual(['a@dev', 'a@hml', 'b@dev', 'b@hml', 'c@dev', 'c@hml'])
  })

  it('sem dependência entre si, respeita o paralelismo; fluxo com webhook roda sozinho, depois dos outros', async () => {
    const hook = flow('hook', { nodes: [{ id: 'w', name: 'W', type: 'webhook', webhook: {} } as unknown as Flow['nodes'][number]] })
    const flows = [flow('x1'), flow('x2'), flow('x3'), hook, flow('x4')]
    const plan = planFlowRows(flows.map((f) => ({ flow: f })), flows)
    let running = 0
    let peak = 0
    const order: string[] = []
    await runFlowPlan({
      plan,
      environmentIds: [''],
      concurrency: 2,
      run: async (job) => {
        running++
        peak = Math.max(peak, running)
        if (job.rowId === 'hook') expect(running).toBe(1)
        await new Promise((r) => setTimeout(r, 5))
        order.push(job.rowId)
        running--
        return report(job, 'success')
      }
    })
    expect(peak).toBe(2)
    expect(order.at(-1)).toBe('hook')
  })

  it('um fluxo que depende do de webhook espera por ele', async () => {
    const hook = flow('hook', { nodes: [{ id: 'w', name: 'W', type: 'webhook', webhook: {} } as unknown as Flow['nodes'][number]] })
    const depois = flow('depois', { dependsOn: ['hook'] })
    const order: string[] = []
    await runFlowPlan({
      plan: planFlowRows([{ flow: depois }, { flow: flow('solto') }], [hook, depois]),
      environmentIds: [''],
      concurrency: 4,
      run: async (job) => {
        order.push(job.rowId)
        return report(job, 'success')
      }
    })
    expect(order).toEqual(['solto', 'hook', 'depois'])
  })

  it('parado, não começa mais nada: quem não rodou fica fora do resultado', async () => {
    const flows = [flow('a'), flow('b'), flow('c')]
    let stop = false
    const runs = await runFlowPlan({
      plan: planFlowRows(flows.map((f) => ({ flow: f })), flows),
      environmentIds: [''],
      concurrency: 1,
      stopped: () => stop,
      run: async (job) => {
        stop = true
        return report(job, 'success')
      }
    })
    expect(runs.map((r) => r.job.rowId)).toEqual(['a'])
  })
})
