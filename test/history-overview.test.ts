import { describe, expect, it } from 'vitest'
import { outcomeCounts } from '../src/renderer/src/modules/history/overview'

// R12 da auditoria de UX (25/10): sem execução escolhida, o inspector do Histórico mostrava um
// segundo estado vazio ao lado do da lista. Agora ele resume a lista e o que o histórico grava.
describe('resumo do Histórico no inspector', () => {
  it('regressão R12: conta a lista por resultado, na ordem ok, falhou, erro, cancelado, sem os zerados', () => {
    const runs = [{ outcome: 'error' }, { outcome: 'passed' }, { outcome: 'passed' }, { outcome: 'canceled' }] as const
    expect(outcomeCounts(runs)).toEqual([
      ['passed', 2],
      ['error', 1],
      ['canceled', 1]
    ])
  })

  it('lista vazia não tem linhas', () => {
    expect(outcomeCounts([])).toEqual([])
  })
})
