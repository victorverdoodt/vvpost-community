import { describe, expect, it } from 'vitest'
import { RESULTADO_TOOLS, type McpResultados } from '../src/main/mcp/resultado-tools'
import type { ToolContext } from '../src/main/mcp/tools'
import { RelayPedidos } from '../src/main/relay/pedidos'

const tool = (name: string) => RESULTADO_TOOLS.find((t) => t.name === name)!

/** O app no lugar do VVBuilder: guarda o que o agente pediu e diz se o workspace está em "Juntar sozinho". */
function fakeHost(sozinho = false) {
  const calls: string[] = []
  const host: McpResultados = {
    ver: async (job) => (calls.push(`ver:${job}`), { job, branch: `vvbuilder/job-${job}`, atual: 'main', arquivos: [{ arquivo: 'a.ts' }, { arquivo: 'b.ts' }], dosDoisLados: ['a.ts'] }),
    juntar: async (job) => (calls.push(`juntar:${job}`), { job, juntado: true, em: 'main' }),
    trazer: async (job, arquivos) => (calls.push(`trazer:${job}:${arquivos.join(',')}`), { job, trazidos: arquivos, pulados: [] }),
    juntarSozinho: async () => sozinho
  }
  return { host, calls }
}

const ctx = (resultados: McpResultados, relayQueue?: RelayPedidos): ToolContext => ({ workspaceDir: '/ws', resultados, ...(relayQueue && { relayQueue }) }) as unknown as ToolContext

function pedidoComAgente() {
  const q = new RelayPedidos(null)
  const p = q.criar({ conversa: 'c1', workspace: '/ws', texto: 'faça a tela de login', historico: [], subagente: true })
  q.proximo()
  return { q, p }
}

describe('mcp: o resultado do VVBuilder para o agente (ver, juntar, trazer)', () => {
  it('ver_resultado e trazer_arquivos vão direto ao app; juntar fora do relay pede o sim da pessoa (confirmado)', async () => {
    const { host, calls } = fakeHost()
    await expect(tool('ver_resultado').call({ job: 7 }, ctx(host))).resolves.toMatchObject({ job: 7, atual: 'main' })
    await expect(tool('trazer_arquivos').call({ job: 7, arquivos: ['a.ts'] }, ctx(host))).resolves.toMatchObject({ trazidos: ['a.ts'] })
    await expect(tool('juntar_resultado').call({ job: 7 }, ctx(host))).rejects.toMatchObject({ details: { code: 'APPROVAL_REQUIRED' } })
    expect(calls).toEqual(['ver:7', 'trazer:7:a.ts'])
    await expect(tool('juntar_resultado').call({ job: 7, confirmado: true }, ctx(host))).resolves.toMatchObject({ juntado: true })
    expect(calls).toContain('juntar:7')
  })

  it('regressão: pelo relay, juntar põe a pergunta com Juntar, Juntar sozinho e Agora não na conversa; só o toque da pessoa aprova', async () => {
    // Victor (18/12): a aprovação do merge vem no chat, com o botão "Juntar sozinho" ali mesmo.
    const { host, calls } = fakeHost()
    const { q, p } = pedidoComAgente()
    // confirmado do agente não vale pelo relay.
    const out = (await tool('juntar_resultado').call({ job: 7, confirmado: true }, ctx(host, q))) as Record<string, unknown>
    expect(out).toMatchObject({ aguardando_aprovacao: true, pedido: p.id })
    expect(calls).not.toContain('juntar:7')
    const pergunta = q.get(p.id)!.respostas.at(-1)!
    expect(pergunta).toMatchObject({ pergunta: true, de: 'vvpost' })
    expect(pergunta.opcoes?.map((o) => o.id)).toEqual(['juntar:7', 'juntar:7:sozinho', 'juntar:7:nao'])
    expect(pergunta.texto).toMatch(/#7.*2 arquivos.*1 deles/)
    expect(q.get(p.id)!.estado).toBe('esperando')

    // "Agora não" não aprova; o toque em Juntar aprova uma vez só.
    expect(q.mensagem(p.id, 'Agora não', 'juntar:7:nao').ok).toBe(true)
    expect(q.aprovado('juntar:7')).toBe(false)
    q.proximo()
    await tool('juntar_resultado').call({ job: 7 }, ctx(host, q))
    expect(q.mensagem(p.id, 'Juntar #7', 'juntar:7').ok).toBe(true)
    await expect(tool('juntar_resultado').call({ job: 7 }, ctx(host, q))).resolves.toMatchObject({ juntado: true })
    expect(calls.filter((c) => c === 'juntar:7')).toHaveLength(1)
    expect(q.aprovado('juntar:7')).toBe(false)
  })

  it('o texto da pessoa com o id da opção não aprova: só a opção que o VVPost pôs na pergunta', () => {
    const { q, p } = pedidoComAgente()
    q.responder(p.id, { texto: 'Junto?', final: true, pergunta: true, opcoes: [{ id: 'juntar:7', rotulo: 'Juntar' }] })
    expect(q.mensagem(p.id, 'Juntar', 'juntar:7').ok).toBe(true)
    // A pergunta foi do agente (não do VVPost): a opção dele não vira aprovação.
    expect(q.aprovado('juntar:7')).toBe(false)
  })

  it('com "Juntar sozinho" ligado no workspace, junta sem perguntar', async () => {
    const { host, calls } = fakeHost(true)
    const { q } = pedidoComAgente()
    await expect(tool('juntar_resultado').call({ job: 8 }, ctx(host, q))).resolves.toMatchObject({ juntado: true })
    expect(calls).toEqual(['juntar:8'])
  })
})
