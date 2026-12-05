import { describe, expect, it } from 'vitest'
import { custoPorAcerto, medirRequisicoes } from '../bench/agentes/requisicoes.mjs'

const usage = (entrada: number, escrita: number, leitura: number) => ({ input_tokens: entrada, cache_creation_input_tokens: escrita, cache_read_input_tokens: leitura, output_tokens: 10 })
const assistente = (id: string, u: object, blocos: object[], pai: string | null = null) =>
  JSON.stringify({ type: 'assistant', parent_tool_use_id: pai, message: { id, usage: u, content: blocos } })
const ferramenta = (nome: string) => ({ type: 'tool_use', id: `t-${nome}-${Math.random()}`, name: nome, input: {} })

describe('requisições ao modelo (bench/agentes/requisicoes.mjs)', () => {
  it('conta message.id distintos: um lote de ferramentas na mesma requisição é uma só', () => {
    const linhas = [
      JSON.stringify({ type: 'system', subtype: 'init' }),
      // O Claude Code grava um evento por bloco, todos com o mesmo id e o mesmo usage.
      assistente('m1', usage(2, 20_000, 0), [ferramenta('Read')]),
      assistente('m1', usage(2, 20_000, 0), [ferramenta('Edit')]),
      assistente('m1', usage(2, 20_000, 0), [ferramenta('Bash')]),
      JSON.stringify({ type: 'user', message: { content: [] } }),
      assistente('m2', usage(2, 1_000, 20_000), [ferramenta('mcp__vvpost__sync_code')]),
      assistente('m3', usage(1, 500, 21_000), [{ type: 'text', text: 'feito' }]),
      'linha que não é json'
    ]
    const m = medirRequisicoes(linhas)
    expect(m).toEqual({ requisicoes: 3, contexto1Turno: 20_002, contextoSomado: 20_002 + 21_002 + 21_501, ferramentasPorRequisicao: 4 / 3 })
  })

  it('o contexto do 1º turno é o da sessão principal, mesmo se um subagente responder antes', () => {
    const m = medirRequisicoes([assistente('s1', usage(0, 5_000, 0), [], 'toolu_x'), assistente('m1', usage(1, 24_000, 0), [])])
    expect(m?.requisicoes).toBe(2)
    expect(m?.contexto1Turno).toBe(24_001)
  })

  it('sem mensagem do Claude Code com id (Codex, transcrição vazia) não mede', () => {
    expect(medirRequisicoes([JSON.stringify({ type: 'turn.completed' })])).toBeNull()
  })

  it('custo por rodada correta divide o gasto de todas as rodadas pelas que acertaram', () => {
    const r = (custoUsd: number, ok: boolean) => ({ custoUsd, qualidade: { ok } })
    expect(custoPorAcerto([r(0.1, true), r(0.2, false), r(0.3, true)])).toBeCloseTo(0.3)
    expect(custoPorAcerto([r(0.1, false)])).toBeNull()
    expect(custoPorAcerto([{ qualidade: { ok: true } }])).toBeNull()
  })
})
