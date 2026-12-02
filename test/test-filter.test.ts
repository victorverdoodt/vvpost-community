import { describe, expect, it } from 'vitest'
import { applyFilter, compileFilter, filterFlowRows, parseFilterExpression, refMatches, TestFilterError, type TestItem } from '@vvpost/core/scenarios/filter'
import type { Flow } from '@vvpost/schemas'

const scenario = (connector: string, endpoint: string, id: string, tags: string[] = []): TestItem => ({ kind: 'scenario', name: id, tags, connector, endpoint, scenario: id })
const flow = (id: string, tags: string[] = [], caseId?: string): TestItem => ({ kind: 'flow', name: id, tags, flow: id, ...(caseId && { case: caseId }) })

describe('filtro de testes: expressão do --filter', () => {
  const smoke = scenario('billing', 'charge', 'ok', ['smoke', 'Pagamentos'])
  const slow = scenario('billing', 'charge', 'lento', ['smoke', 'lento'])
  const checkout = flow('flow.checkout', ['e2e'], 'cartao')

  it('tag, id, name, kind, connector, endpoint e flow, com & | ! e parênteses', () => {
    const run = (expr: string) => [smoke, slow, checkout].filter(parseFilterExpression(expr)).map((x) => x.scenario ?? x.case)
    expect(run('tag=smoke')).toEqual(['ok', 'lento'])
    expect(run('smoke')).toEqual(['ok', 'lento'])
    expect(run('tag=pagamentos')).toEqual(['ok'])
    expect(run('tag=smoke & !tag=lento')).toEqual(['ok'])
    expect(run('tag=smoke && tag!=lento')).toEqual(['ok'])
    expect(run('tag=e2e | tag=lento')).toEqual(['lento', 'cartao'])
    expect(run('!(tag=lento | kind=flow)')).toEqual(['ok'])
    expect(run('kind=fluxo')).toEqual(['cartao'])
    expect(run('id=charge/*')).toEqual(['ok', 'lento'])
    expect(run('id=billing/charge/ok')).toEqual(['ok'])
    expect(run('id~checkout')).toEqual(['cartao'])
    expect(run('id=flow.checkout')).toEqual(['cartao'])
    expect(run('id="flow.checkout#cartao"')).toEqual(['cartao'])
    expect(run("name~LENT")).toEqual(['lento'])
    expect(run('connector=billing & endpoint!=outro')).toEqual(['ok', 'lento'])
    expect(run('flow=flow.*')).toEqual(['cartao'])
    expect(run('tag~pag')).toEqual(['ok'])
    expect(run('tag!~pag and not kind=flow')).toEqual(['lento'])
  })

  it('erro de sintaxe diz onde', () => {
    for (const [expr, message] of [
      ['tag=', 'esperava um valor'],
      ['(tag=smoke', 'esperava ")"'],
      ['tag=smoke lento', '"lento" sobrando'],
      ['cor=azul', 'campo "cor" não existe'],
      ['kind=teste', 'kind "teste" não existe'],
      ['tag="a b"', 'não é uma tag válida'],
      ['', 'expressão vazia']
    ] as const) {
      expect(() => parseFilterExpression(expr), expr).toThrow(TestFilterError)
      expect(() => parseFilterExpression(expr), expr).toThrow(message)
    }
  })

  it('--skip: com "/" é cenário, sem é fluxo; <fluxo> casa todos os casos', () => {
    expect(refMatches('charge/ok', smoke)).toBe(true)
    expect(refMatches('billing/charge/*', slow)).toBe(true)
    expect(refMatches('charge', smoke)).toBe(false)
    expect(refMatches('flow.checkout', checkout)).toBe(true)
    expect(refMatches('flow.checkout#cartao', checkout)).toBe(true)
    expect(refMatches('flow.checkout#pix', checkout)).toBe(false)
    expect(refMatches('flow.checkout#cartao', flow('flow.checkout'))).toBe(false)
  })
})

describe('filtro de testes: dependsOn', () => {
  // criar ← consultar ← cancelar; listar sem dependência.
  const items = new Map<string, TestItem>([
    ['pedidos/criar', scenario('loja', 'pedidos', 'criar', ['lento'])],
    ['pedidos/consultar', scenario('loja', 'pedidos', 'consultar', ['smoke'])],
    ['pedidos/cancelar', scenario('loja', 'pedidos', 'cancelar', ['smoke'])],
    ['pedidos/listar', scenario('loja', 'pedidos', 'listar', ['smoke'])]
  ])
  const deps = (id: string) => ({ 'pedidos/consultar': ['pedidos/criar'], 'pedidos/cancelar': ['pedidos/consultar'] })[id] ?? []

  it('escolher por tag não tira a dependência (o motor a põe antes)', () => {
    const r = applyFilter(items, deps, compileFilter({ tags: ['smoke'] }))
    expect(r.chosen).toEqual(['pedidos/consultar', 'pedidos/cancelar', 'pedidos/listar'])
    expect(r.excluded).toEqual([])
  })

  it('tirar vale mais: quem depende do tirado, direta ou indiretamente, também não roda', () => {
    const r = applyFilter(items, deps, compileFilter({ tags: ['smoke'], excludeTags: ['lento'] }))
    expect(r.chosen).toEqual(['pedidos/listar'])
    expect(r.excluded).toEqual([
      { id: 'pedidos/consultar', dependency: 'pedidos/criar', reason: 'depende de pedidos/criar: tag lento excluída' },
      { id: 'pedidos/cancelar', dependency: 'pedidos/criar', reason: 'depende de pedidos/criar: tag lento excluída' }
    ])
    const skip = applyFilter(items, deps, compileFilter({ skip: ['pedidos/consultar'] }))
    expect(skip.chosen).toEqual(['pedidos/criar', 'pedidos/listar'])
    expect(skip.excluded.map((e) => [e.id, e.reason])).toEqual([
      ['pedidos/consultar', 'pulado por pedidos/consultar'],
      ['pedidos/cancelar', 'depende de pedidos/consultar: pulado por pedidos/consultar']
    ])
  })

  it('tag inválida no --tag é erro de uso', () => {
    expect(() => compileFilter({ tags: ['a b'] })).toThrow('--tag "a b"')
    expect(compileFilter({ tags: ['pag*'] }).chosen(scenario('c', 'e', 's', ['pagamentos']))).toBe(true)
  })

  it('fluxos: o caso soma as tags do fluxo, e a cascata segue o dependsOn de fluxo e de caso', () => {
    const base: Flow = { id: 'flow.login', name: 'Login', tags: ['auth'], nodes: [] }
    const compra: Flow = {
      id: 'flow.compra',
      name: 'Compra',
      tags: ['smoke'],
      nodes: [],
      cases: [
        { id: 'pix', name: 'Pix', dependsOn: ['flow.login'] },
        { id: 'cartao', name: 'Cartão', tags: ['lento'] }
      ]
    }
    const rows = [{ flow: compra, case: compra.cases![0] }, { flow: compra, case: compra.cases![1] }]
    const lento = filterFlowRows(rows, [base, compra], compileFilter({ excludeTags: ['lento'] }))
    expect(lento.chosen.map((r) => r.case?.id)).toEqual(['pix'])
    expect(lento.excluded).toEqual([{ id: 'flow.compra#cartao', reason: 'tag lento excluída' }])
    const semLogin = filterFlowRows(rows, [base, compra], compileFilter({ tags: ['smoke'], skip: ['flow.login'] }))
    expect(semLogin.chosen.map((r) => r.case?.id)).toEqual(['cartao'])
    expect(semLogin.excluded).toEqual([{ id: 'flow.compra#pix', dependency: 'flow.login', reason: 'depende de flow.login: pulado por flow.login' }])
  })
})
