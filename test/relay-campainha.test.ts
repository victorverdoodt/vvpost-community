import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GRACA_MS, INSISTE_MS, JUNTA_MS, REDE_MS, RelayCampainha, TESTE_CONVERSA, TESTE_MS, TETO_HORA, ULTIMA_ESPERA_MS, type CampainhaCofre } from '../src/main/relay/campainha'
import { RelayPedidos, type NovoPedido } from '../src/main/relay/pedidos'

let dirs: string[] = []
const bells: RelayCampainha[] = []
afterEach(() => {
  for (const b of bells.splice(0)) b.dispose()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

// Montado em partes: um webhook de exemplo inteiro no código parece segredo para os varredores.
const WEBHOOK = ['https://hooks.slack.com/services', 'T0123ABCD', 'B0456EFGH', 'abcdefghijklmnopqrstuvwx'].join('/')
const novo = (over: Partial<NovoPedido> = {}): NovoPedido => ({ conversa: 'c1', workspace: '/ws', texto: 'Monte o relatório da semana', subagente: true, ...over })

/** Um cofre de mentira: "cifra" invertendo e marcando, para conferir que o arquivo não tem o webhook. */
const cofre: CampainhaCofre = {
  disponivel: () => true,
  cifrar: (s) => `enc:${Buffer.from([...s].reverse().join('')).toString('base64')}`,
  decifrar: (s) => [...Buffer.from(s.slice(4), 'base64').toString()].reverse().join('')
}

function setup(options: { file?: string | null; status?: () => { status: number; text: string } | Error; pronto?: () => boolean; semCofre?: boolean } = {}) {
  let now = Date.parse('2026-12-18T10:00:00Z')
  const clock = { now: () => now, advance: (ms: number) => (now += ms) }
  const queue = new RelayPedidos(null, { now: clock.now })
  const posts: { url: string; text: string }[] = []
  const bell = new RelayCampainha(options.file ?? null, queue, {
    ...(!options.semCofre && { cofre }),
    now: clock.now,
    semTick: true,
    ...(options.pronto && { pronto: options.pronto }),
    post: async (url, body) => {
      const r = options.status?.() ?? { status: 200, text: 'ok' }
      if (r instanceof Error) throw r
      // Só os toques que o Slack aceitou contam como postados.
      if (r.status >= 200 && r.status < 300) posts.push({ url, text: (JSON.parse(body) as { text: string }).text })
      return r
    }
  })
  bells.push(bell)
  return { clock, queue, bell, posts }
}

/** Liga a campainha e responde o teste, para começar do zero. */
async function ligada(s: ReturnType<typeof setup>) {
  expect((await s.bell.definirSlack(WEBHOOK)).ok).toBe(true)
  const tst = s.queue.proximo()!
  expect(tst).toMatchObject({ teste: expect.stringMatching(/^T-\d{4}$/) })
  s.queue.responder((tst as { pedido: number }).pedido, { texto: (tst as { teste: string }).teste, final: true })
  s.posts.length = 0
  // O agente acabou de responder: ativo por 2 min. Passa disso para os testes começarem com ele parado.
  s.clock.advance(3 * 60_000)
}

describe('relay: a campainha do Slack', () => {
  it('toca só com o agente parado, depois da carência, com só o número, e junta pedidos em sequência', async () => {
    const s = setup()
    await ligada(s)
    const a = s.queue.criar(novo())
    await s.bell.verificar()
    expect(s.posts).toEqual([])
    s.clock.advance(10_000)
    const b = s.queue.criar(novo({ texto: 'Outro pedido' }))
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts).toEqual([{ url: WEBHOOK, text: `VVPost: pedidos ${a.id}, ${b.id}` }])
    expect(s.bell.doPedido(a.id).tocadoEm).toBeTruthy()
    // O agente acordou e pegou: para de tocar por esses pedidos.
    s.queue.notarChamada()
    s.queue.proximo()
    s.queue.proximo()
    s.clock.advance(INSISTE_MS[0]!)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
  })

  it('com o agente ativo não toca: o pedido espera na fila e o rodapé avisa', async () => {
    const s = setup()
    await ligada(s)
    s.queue.notarChamada()
    s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts).toEqual([])
    // Dormiu (a busca achou a fila vazia antes? não: passou dos 2 min sem chamada): toca.
    s.clock.advance(2 * 60_000)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
  })

  it('sem o túnel no ar não toca', async () => {
    let on = false
    const s = setup({ pronto: () => on })
    await ligada(s)
    s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts).toEqual([])
    on = true
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
  })

  it('insiste em 5, 15 e 30 minutos e depois diz que o agente não atendeu; Tocar de novo recomeça', async () => {
    const s = setup()
    await ligada(s)
    const p = s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    for (const wait of INSISTE_MS) {
      s.clock.advance(wait - 1000)
      await s.bell.verificar()
      s.clock.advance(1000)
      await s.bell.verificar()
    }
    expect(s.posts).toHaveLength(4)
    expect(s.bell.doPedido(p.id).naoAtendeu).toBe(false)
    s.clock.advance(ULTIMA_ESPERA_MS)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(4)
    expect(s.bell.doPedido(p.id).naoAtendeu).toBe(true)
    expect(s.bell.estado().naoAtendeu).toEqual([p.id])
    s.clock.advance(60 * 60_000)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(4)
    expect((await s.bell.tocarDeNovo(p.id)).ok).toBe(true)
    expect(s.posts).toHaveLength(5)
    expect(s.bell.doPedido(p.id).naoAtendeu).toBe(false)
  })

  it('o webhook recusado pelo Slack para a campainha até a pessoa colar outro ou tentar de novo; sem rede, tenta em 1 min', async () => {
    let answer: { status: number; text: string } | Error = { status: 200, text: 'ok' }
    const s = setup({ status: () => answer })
    await ligada(s)
    s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    answer = { status: 404, text: 'no_service' }
    await s.bell.verificar()
    expect(s.bell.estado().erro).toMatchObject({ tipo: 'recusado', codigo: 'no_service' })
    expect(s.bell.erroTexto()).toContain('revogado')
    s.clock.advance(10 * 60_000)
    answer = { status: 200, text: 'ok' }
    await s.bell.verificar()
    expect(s.posts).toHaveLength(0)
    expect((await s.bell.tentarAgora()).ok).toBe(true)
    expect(s.posts).toHaveLength(1)
    expect(s.bell.estado().erro).toBeUndefined()

    // Sem internet: erro de rede, e a próxima tentativa sai em 1 min.
    s.queue.criar(novo({ texto: 'Mais um' }))
    s.clock.advance(Math.max(GRACA_MS, JUNTA_MS))
    answer = new Error('ENOTFOUND')
    await s.bell.verificar()
    expect(s.bell.estado().erro).toMatchObject({ tipo: 'rede' })
    answer = { status: 200, text: 'ok' }
    s.clock.advance(REDE_MS / 2)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
    s.clock.advance(REDE_MS / 2)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(2)
  })

  it('no máximo 30 toques por hora', async () => {
    const s = setup()
    await ligada(s)
    for (let i = 0; i < TETO_HORA + 5; i++) {
      s.queue.criar(novo({ texto: `pedido ${i}` }))
      s.clock.advance(Math.max(GRACA_MS, JUNTA_MS))
      await s.bell.verificar()
    }
    // O teste de ligar já contou um toque na hora.
    expect(s.posts.length).toBe(TETO_HORA - 1)
  })

  it('confere o formato do webhook e guarda só cifrado; sem cofre, só na memória', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-campainha-'))
    dirs.push(dir)
    const file = join(dir, 'campainha.json')
    const s = setup({ file })
    expect((await s.bell.definirSlack('https://example.com/hook')).ok).toBe(false)
    expect(s.bell.ligada()).toBe(false)
    expect((await s.bell.definirSlack(`  ${WEBHOOK}\n`)).ok).toBe(true)
    const raw = readFileSync(file, 'utf8')
    expect(raw).not.toContain('hooks.slack.com')
    expect(raw).not.toContain('abcdefghijklmnopqrstuvwx')
    expect(s.bell.estado()).toMatchObject({ canal: 'slack', guardado: true, mascarado: 'hooks.slack.com/services/…uvwx' })
    expect(JSON.stringify(s.bell.estado())).not.toContain('abcdefghijklmnopqrstuvwx')
    // Abrindo de novo, decifra.
    const again = new RelayCampainha(file, new RelayPedidos(null), { cofre, semTick: true })
    bells.push(again)
    expect(again.ligada()).toBe(true)

    const dir2 = mkdtempSync(join(tmpdir(), 'vvpost-campainha-'))
    dirs.push(dir2)
    const file2 = join(dir2, 'campainha.json')
    const sem = setup({ file: file2, semCofre: true })
    const out = await sem.bell.definirSlack(WEBHOOK)
    expect(out.ok).toBe(true)
    expect(out.message).toContain('até fechar o VVPost')
    expect(readFileSync(file2, 'utf8')).not.toContain('slack')
    const reopened = new RelayCampainha(file2, new RelayPedidos(null), { semTick: true })
    bells.push(reopened)
    expect(reopened.ligada()).toBe(false)
  })

  it('o teste: um pedido com código, um toque na hora, Eventos ok quando o agente responde; sem resposta em 10 min sai da fila', async () => {
    const s = setup()
    expect((await s.bell.definirSlack(WEBHOOK)).ok).toBe(true)
    expect(s.posts).toHaveLength(1)
    const tst = s.bell.estado().teste!
    expect(tst).toMatchObject({ estado: 'esperando', codigo: expect.stringMatching(/^T-\d{4}$/) })
    const p = s.queue.get(tst.pedido)!
    expect(p).toMatchObject({ conversa: TESTE_CONVERSA, teste: tst.codigo, estado: 'na_fila' })
    s.clock.advance(42_000)
    const e = s.queue.proximo()
    expect(e).toMatchObject({ pedido: p.id, teste: tst.codigo })
    s.queue.responder(p.id, { texto: tst.codigo, final: true })
    expect(s.bell.estado().teste).toMatchObject({ estado: 'ok', voltaS: 42 })
    expect(s.bell.estado().eventosOk).toMatchObject({ voltaS: 42 })

    // Outro teste, sem resposta: em 10 min, sem_resposta e o pedido cancelado.
    s.clock.advance(JUNTA_MS)
    expect((await s.bell.testar()).ok).toBe(true)
    const t2 = s.bell.estado().teste!
    s.clock.advance(TESTE_MS)
    await s.bell.verificar()
    expect(s.bell.estado().teste).toMatchObject({ estado: 'sem_resposta' })
    expect(s.queue.get(t2.pedido)!.estado).toBe('cancelado')
  })

  it('Não mostrar de novo fica gravado; tirar a campainha esquece o webhook', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-campainha-'))
    dirs.push(dir)
    const file = join(dir, 'campainha.json')
    const s = setup({ file })
    s.bell.ocultarAviso()
    expect(new RelayCampainha(file, new RelayPedidos(null), { semTick: true }).estado().semAviso).toBe(true)
    await s.bell.definirSlack(WEBHOOK)
    s.bell.remover()
    expect(s.bell.ligada()).toBe(false)
    expect(readFileSync(file, 'utf8')).not.toContain('enc:')
  })

  it('a etapa da esteira que espera o relay toca como um pedido, junto dele, insiste e para; a mesma etapa não recomeça', async () => {
    const s = setup()
    await ligada(s)
    s.queue.criar(novo())
    s.bell.etapa('t-1')
    await s.bell.verificar()
    expect(s.posts).toEqual([])
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts.map((p) => p.text)).toEqual(['VVPost: pedido 2 e etapa da esteira'])
    s.queue.cancelar(2)
    // A vigia relê a mesma etapa: a insistência segue (5, 15, 30 min) e para depois do quarto toque.
    s.bell.etapa('t-1')
    for (const ms of INSISTE_MS) {
      s.clock.advance(ms)
      await s.bell.verificar()
    }
    expect(s.posts.map((p) => p.text)).toEqual(['VVPost: pedido 2 e etapa da esteira', ...INSISTE_MS.map(() => 'VVPost: etapa da esteira')])
    s.clock.advance(60 * 60_000)
    await s.bell.verificar()
    expect(s.posts.length).toBe(4)
    // O agente pegou (a vigia não vê mais a etapa) e outra etapa abriu: toca de novo.
    s.bell.etapa(null)
    s.bell.etapa('t-2')
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts.at(-1)!.text).toBe('VVPost: etapa da esteira')
  })
})
