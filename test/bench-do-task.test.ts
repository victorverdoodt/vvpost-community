import { describe, expect, it } from 'vitest'
import { mcpConfig, medir, resultadoDoTask } from '../bench/agentes/rodar.mjs'

// O braço do do_task no benchmark de agentes (--do-task): o MCP liga a ferramenta só nele, e o custo do laço, que o
// Claude Code não vê, entra somado no da rodada.

describe('do_task no benchmark de agentes', () => {
  it('o MCP liga o do_task só no braço pedido (explícito, porque a chave no ambiente o ligaria em todo braço)', () => {
    expect(mcpConfig('vvpost', '/r', '/s').mcpServers.vvpost.env.VVPOST_DO_TASK).toBe('0')
    expect(mcpConfig('vvpost', '/r', '/s', false, false, true).mcpServers.vvpost.env.VVPOST_DO_TASK).toBe('1')
    expect(mcpConfig('baseline', '/r', '/s', false, false, true).mcpServers).toEqual({})
  })

  it('lê a resposta do do_task, delegada ou não', () => {
    const texto = JSON.stringify([{ type: 'text', text: JSON.stringify({ delegated: true, done: true, requests: 4, costUsd: 0.0123, model: 'claude-haiku-5-5' }) }])
    expect(resultadoDoTask(texto)).toEqual({ delegou: true, terminou: true, requisicoes: 4, custoUsd: 0.0123, modelo: 'claude-haiku-5-5' })
    expect(resultadoDoTask('{"delegated": false, "pending": []}')).toMatchObject({ delegou: false, custoUsd: null })
  })

  it('soma o custo do laço ao do Claude Code e conta as chamadas', () => {
    const resposta = JSON.stringify({ delegated: true, done: true, requests: 3, costUsd: 0.02, model: 'claude-haiku-5-5' })
    const linhas = [
      { type: 'system', subtype: 'init', model: 'claude-sonnet-5-5', tools: [], mcp_servers: [] },
      { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__vvpost__do_task', input: { pedido: 'x' } }] } },
      { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: resposta }] }] } },
      { type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.1, num_turns: 2, usage: {} }
    ].map((e) => JSON.stringify(e))
    const m = medir(linhas)
    expect(m.custoUsd).toBeCloseTo(0.12)
    expect(m.doTask).toMatchObject({ chamadas: 1, delegou: 1, terminou: 1, requisicoes: 3, custoAgenteUsd: 0.1 })
    expect(medir(linhas.filter((l) => !l.includes('do_task'))).doTask).toBeUndefined()
  })
})
