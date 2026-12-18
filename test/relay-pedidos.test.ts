import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ATIVO_MS, EXPIRA_MS, MAX_DEVOLUCOES, PRAZO_MS, RelayPedidos, type NovoPedido } from '../src/main/relay/pedidos'

let dirs: string[] = []
afterEach(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

function clock() {
  let now = Date.parse('2026-12-18T10:00:00Z')
  return { now: () => now, advance: (ms: number) => (now += ms) }
}

const novo = (over: Partial<NovoPedido> = {}): NovoPedido => ({ conversa: 'c1', workspace: '/ws', texto: 'Monte o relatório da semana', historico: [], subagente: true, ...over })

describe('relay: a fila de pedidos da central', () => {
  it('pega, responde parcial e final; o pedido com pergunta e opções espera a pessoa, e a escolha volta pela fila', () => {
    const c = clock()
    const q = new RelayPedidos(null, { now: c.now })
    const p = q.criar(novo({ modelo: 'opus', esforco: 'high' }))
    expect(q.pendentes().map((x) => x.id)).toEqual([p.id])
    const e = q.proximo()
    expect(e).toMatchObject({ pedido: p.id, tipo: 'novo', modelo: 'opus', esforco: 'high', subagente: true, mais_na_fila: 0 })
    expect(q.proximo()).toBeNull()
    expect(q.responder(p.id, { texto: 'Lendo as fontes', final: false })).toMatchObject({ ok: true })
    expect(q.get(p.id)!.estado).toBe('respondendo')
    const r = q.responder(p.id, { texto: 'Qual formato?', final: true, pergunta: true, opcoes: [{ id: 'pdf', rotulo: 'PDF' }, { id: 'doc', rotulo: 'Doc' }] })
    expect(r).toMatchObject({ ok: true })
    expect(q.get(p.id)!.estado).toBe('esperando')
    expect(q.mensagem(p.id, 'PDF', 'pdf').ok).toBe(true)
    const cont = q.proximo()
    expect(cont).toMatchObject({ pedido: p.id, tipo: 'continuacao' })
    expect(cont && 'mensagens' in cont ? cont.mensagens : []).toMatchObject([{ texto: 'PDF', opcao: 'pdf' }])
    q.responder(p.id, { texto: 'Pronto: relatório.pdf', final: true })
    expect(q.get(p.id)!.estado).toBe('concluido')
    expect(q.responder(p.id, { texto: 'mais', final: true })).toMatchObject({ ok: false, code: 'ENCERRADO' })
  })

  it('quem pega e some devolve o pedido em 15 minutos; na terceira devolução, falhou; 24 h na fila, expirou', () => {
    const c = clock()
    const q = new RelayPedidos(null, { now: c.now })
    const p = q.criar(novo())
    for (let i = 0; i < MAX_DEVOLUCOES; i++) {
      expect(q.proximo()).not.toBeNull()
      c.advance(PRAZO_MS + 1)
      q.manter()
    }
    expect(q.get(p.id)!.estado).toBe('falhou')
    expect(q.deNovo(p.id)).toBe(true)
    expect(q.get(p.id)!.estado).toBe('na_fila')
    c.advance(EXPIRA_MS + 1)
    q.manter()
    expect(q.get(p.id)!.estado).toBe('expirado')
  })

  it('a mensagem da pessoa no pedido com o agente entra nas novas e ele vê na fila; cancelar fecha', () => {
    const q = new RelayPedidos(null, { now: clock().now })
    const p = q.criar(novo())
    q.proximo()
    expect(q.pendentes()).toEqual([])
    q.mensagem(p.id, 'e inclua as vendas')
    expect(q.pendentes().map((x) => x.id)).toEqual([p.id])
    expect(q.abertoDa('c1')!.id).toBe(p.id)
    expect(q.cancelar(p.id)).toBeTruthy()
    expect(q.abertoDa('c1')).toBeUndefined()
  })

  it('o agente conta como ativo com espera aberta, com pedido pego ou com chamada nos últimos 2 minutos sem "pode dormir"', async () => {
    const c = clock()
    const q = new RelayPedidos(null, { now: c.now })
    expect(q.agenteAtivo()).toBe(false)
    q.notarChamada()
    expect(q.agenteAtivo()).toBe(true)
    c.advance(ATIVO_MS + 1)
    expect(q.agenteAtivo()).toBe(false)
    // A busca que acha a fila vazia diz "pode dormir": parado, mesmo logo depois da chamada.
    q.notarChamada()
    expect(q.proximo()).toBeNull()
    expect(q.agenteAtivo()).toBe(false)
    // Com um pedido pego e sem resposta final, ativo até o prazo.
    const p = q.criar(novo())
    q.proximo()
    c.advance(ATIVO_MS + 1)
    expect(q.agenteAtivo()).toBe(true)
    q.responder(p.id, { texto: 'feito', final: true })
    expect(q.agenteAtivo()).toBe(false)
    // A espera do proximo_pedido aberta é o sinal mais forte.
    const ctl = new AbortController()
    const waiting = q.esperar(60_000, ctl.signal)
    expect(q.agenteAtivo()).toBe(true)
    ctl.abort()
    expect(await waiting).toBe(false)
    expect(q.agenteAtivo()).toBe(false)
  })

  it('o pedido com o agente que ganhou resposta da pessoa não o segura como ativo: sem chamada em 2 minutos, ele está parado', () => {
    const c = clock()
    const q = new RelayPedidos(null, { now: c.now })
    const p = q.criar(novo())
    q.notarChamada()
    q.proximo()
    c.advance(ATIVO_MS + 1)
    expect(q.agenteAtivo()).toBe(true)
    q.mensagem(p.id, 'aprovado', 'aprovar')
    expect(q.agenteAtivo()).toBe(false)
    // Ele chama de novo e pega a resposta: ativo outra vez.
    q.notarChamada()
    expect(q.proximo(p.id)).toMatchObject({ mensagens: [{ texto: 'aprovado', opcao: 'aprovar' }] })
    expect(q.agenteAtivo()).toBe(true)
  })

  it('esperar acorda quando chega pedido', async () => {
    const q = new RelayPedidos(null)
    const waiting = q.esperar(5_000)
    q.criar(novo())
    expect(await waiting).toBe(true)
  })

  it('o modo da esteira: vai no pedido novo; mudar o modo muda só os abertos do workspace e volta uma vez na continuação', () => {
    const q = new RelayPedidos(null)
    const a = q.criar(novo({ esteira: 'perguntar' }))
    const outro = q.criar(novo({ conversa: 'c2', workspace: '/outro', esteira: 'perguntar' }))
    const teste = q.criar(novo({ conversa: 'c3', teste: 'ABC123', esteira: 'perguntar' }))
    expect(teste.esteira).toBeUndefined()
    expect(q.proximo(a.id)).toMatchObject({ tipo: 'novo', esteira: 'perguntar' })
    expect(q.setEsteira('/ws', 'com')).toBe(1)
    expect(q.get(outro.id)!.esteira).toBe('perguntar')
    q.mensagem(a.id, 'Criar esteira', 'esteira:com')
    expect(q.proximo(a.id)).toMatchObject({ tipo: 'continuacao', esteira: 'com' })
    q.mensagem(a.id, 'e o resto')
    expect(q.proximo(a.id)).not.toHaveProperty('esteira')
    expect(q.setEsteira('/ws', 'com')).toBe(0)
  })

  it('grava em arquivo só do dono e relê', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pedidos-'))
    dirs.push(dir)
    const file = join(dir, 'relay', 'pedidos.json')
    const q = new RelayPedidos(file)
    const p = q.criar(novo())
    expect(JSON.parse(readFileSync(file, 'utf8')).pedidos[0].id).toBe(p.id)
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
    const again = new RelayPedidos(file)
    expect(again.get(p.id)!.texto).toBe('Monte o relatório da semana')
    expect(again.criar(novo()).id).toBe(p.id + 1)
  })
})
