import { describe, expect, it } from 'vitest'
import { comparar, markdown, resultadoDoTask, resumoDoTask } from '../bench/agentes/do-task.mjs'

// O braço do do_task no benchmark de agentes (rodar.mjs --do-task): o custo do laço que a ferramenta chama, que o
// Claude Code não vê, entra somado no da rodada, e a comparação mostra os dois braços por tarefa.

describe('do_task no benchmark de agentes', () => {
  it('lê a resposta do do_task, delegada ou não', () => {
    const texto = JSON.stringify([{ type: 'text', text: JSON.stringify({ delegated: true, done: true, requests: 4, costUsd: 0.0123, model: 'claude-haiku-5-5' }) }])
    expect(resultadoDoTask(texto)).toEqual({ delegou: true, terminou: true, requisicoes: 4, custoUsd: 0.0123, modelo: 'claude-haiku-5-5' })
    expect(resultadoDoTask('{"delegated": false, "pending": []}')).toMatchObject({ delegou: false, custoUsd: null })
  })

  it('soma as chamadas de uma rodada', () => {
    const cada = [resultadoDoTask('{"delegated": true, "done": true, "requests": 3, "costUsd": 0.02}'), resultadoDoTask('{"delegated": false}')]
    expect(resumoDoTask(cada, 0.1)).toMatchObject({ chamadas: 2, delegou: 1, terminou: 1, requisicoes: 3, custoUsd: 0.02, custoAgenteUsd: 0.1 })
  })

  it('compara os braços por tarefa', () => {
    const r = (tarefa: string, ok: boolean, custoUsd: number, doTask?: object) => ({ tarefa, custoUsd, requisicoes: 10, qualidade: { ok, nota: ok ? 1 : 0.5 }, ...(doTask && { doTask }) })
    const c = comparar([r('a', true, 0.3), r('a', false, 0.4)], [r('a', true, 0.2, { chamadas: 1, custoUsd: 0.05, requisicoes: 4 }), r('a', true, 0.25)])
    expect(c.total.sem).toMatchObject({ rodadas: 2, corretas: 1, custoUsd: 0.35 })
    expect(c.total.com).toMatchObject({ rodadas: 2, corretas: 2, chamouDoTask: 1, custoDoTaskUsd: 0.025 })
    expect(markdown(c)).toContain('| a | 1/2 · 0.75 | 2/2 · 1.00 |')
  })
})
