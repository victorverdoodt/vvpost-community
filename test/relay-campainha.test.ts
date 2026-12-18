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

describe('relay: toda resposta da pessoa acorda o agente', () => {
  it('a resposta num pedido que já está com o agente toca quando ele parou de chamar', async () => {
    const s = setup()
    await ligada(s)
    const a = s.queue.criar(novo())
    s.queue.notarChamada()
    s.queue.proximo()
    s.clock.advance(3 * 60_000)
    await s.bell.verificar()
    expect(s.posts).toEqual([])
    s.queue.mensagem(a.id, 'Pode juntar', 'juntar:sim')
    await s.bell.verificar()
    expect(s.posts).toEqual([])
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts).toEqual([{ url: WEBHOOK, text: `VVPost: pedido ${a.id}` }])
    // Ele pegou a resposta: para de tocar.
    s.queue.notarChamada()
    s.queue.proximo(a.id)
    s.clock.advance(INSISTE_MS[0]!)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
  })

  it('aprovar o acesso do chat toca já pelos pedidos que esperam, sem esperar a insistência', async () => {
    const s = setup()
    await ligada(s)
    const a = s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
    s.clock.advance(JUNTA_MS)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
    s.bell.acordar()
    await s.bell.verificar()
    expect(s.posts).toEqual([{ url: WEBHOOK, text: `VVPost: pedido ${a.id}` }, { url: WEBHOOK, text: `VVPost: pedido ${a.id}` }])
  })

  it('aprovar o acesso sem pedido esperando toca uma vez com "acesso liberado"', async () => {
    const s = setup()
    await ligada(s)
    s.bell.acordar()
    await s.bell.verificar()
    expect(s.posts).toEqual([{ url: WEBHOOK, text: 'VVPost: acesso liberado' }])
    s.clock.advance(INSISTE_MS[0]!)
    await s.bell.verificar()
    expect(s.posts).toHaveLength(1)
  })
})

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

describe('relay: a campainha do GitHub', () => {
  /** Um GitHub de mentira: o repositório, o PR aberto (ou não) e os comentários. */
  function github(opts: { privado?: boolean; prAberto?: number; push?: boolean; comentario?: () => number; token?: string | null } = {}) {
    let now = Date.parse('2026-12-18T10:00:00Z')
    const clock = { now: () => now, advance: (ms: number) => (now += ms) }
    const queue = new RelayPedidos(null, { now: clock.now })
    const calls: { method: string; path: string; body?: unknown }[] = []
    const comentarios: string[] = []
    let dir = ''
    const file = () => (dir ||= (dirs.push(mkdtempSync(join(tmpdir(), 'vvpost-campainha-gh-'))), dirs[dirs.length - 1]!))
    const make = (f: string | null) =>
      new RelayCampainha(f, queue, {
        now: clock.now,
        semTick: true,
        // O Slack daqui recusa: nenhum teste sai para a rede.
        post: async () => ({ status: 404, text: 'no_service' }),
        githubToken: async () => (opts.token === undefined ? 'gho_conta' : opts.token),
        githubApi: async (method, path, token, body) => {
          expect(token).toBe('gho_conta')
          calls.push({ method, path, ...(body !== undefined && { body }) })
          if (method === 'GET' && path === '/repos/victor/relay') return { status: 200, json: { private: opts.privado ?? true, default_branch: 'main', permissions: { push: opts.push ?? true } } }
          if (method === 'GET' && path.startsWith('/repos/victor/relay/pulls?')) return { status: 200, json: opts.prAberto ? [{ number: opts.prAberto }] : [] }
          if (method === 'GET' && path === '/repos/victor/relay/git/ref/heads/main') return { status: 200, json: { object: { sha: 'abc123' } } }
          if (method === 'POST' && path === '/repos/victor/relay/git/refs') return { status: 201, json: {} }
          if (method === 'GET' && path.startsWith('/repos/victor/relay/contents/')) return { status: 404, json: {} }
          if (method === 'PUT' && path === '/repos/victor/relay/contents/.vvpost-relay.md') return { status: 201, json: {} }
          if (method === 'POST' && path === '/repos/victor/relay/pulls') return { status: 201, json: { number: 7 } }
          if (method === 'POST' && /^\/repos\/victor\/relay\/issues\/\d+\/comments$/.test(path)) {
            const status = opts.comentario?.() ?? 201
            if (status < 300) comentarios.push((body as { body: string }).body)
            return { status, json: {} }
          }
          return { status: 404, json: {} }
        }
      })
    const bell = make(null)
    bells.push(bell)
    return { clock, queue, bell, calls, comentarios, make, file }
  }

  it('abre o PR rascunho na branch vvpost-relay, comenta o teste e os pedidos só com o número', async () => {
    const s = github()
    const out = await s.bell.definirGitHub('https://github.com/victor/relay')
    expect(out.ok).toBe(true)
    expect(s.calls.find((c) => c.path === '/repos/victor/relay/git/refs')?.body).toEqual({ ref: 'refs/heads/vvpost-relay', sha: 'abc123' })
    expect(s.calls.find((c) => c.method === 'POST' && c.path === '/repos/victor/relay/pulls')?.body).toMatchObject({ head: 'vvpost-relay', base: 'main', draft: true, title: 'VVPost relay (não juntar)' })
    expect(s.bell.estado()).toMatchObject({ canal: 'github', github: { repo: 'victor/relay', pr: 7 } })
    expect(s.comentarios).toEqual([expect.stringMatching(/^VVPost: pedido \d+$/)])
    expect(s.calls.at(-1)?.path).toBe('/repos/victor/relay/issues/7/comments')
    // O agente responde ao teste; um pedido depois toca no mesmo PR.
    const tst = s.queue.proximo() as { pedido: number; teste: string }
    s.queue.responder(tst.pedido, { texto: tst.teste, final: true })
    expect(s.bell.estado().eventosOk).toBeTruthy()
    s.clock.advance(3 * 60_000)
    const p = s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.comentarios.at(-1)).toBe(`VVPost: pedido ${p.id}`)
    expect(JSON.stringify(s.calls)).not.toContain('Monte o relatório')
  })

  it('usa o PR da campainha que já está aberto, sem criar branch', async () => {
    const s = github({ prAberto: 12 })
    expect((await s.bell.definirGitHub('victor/relay')).ok).toBe(true)
    expect(s.bell.estado().github).toEqual({ repo: 'victor/relay', pr: 12 })
    expect(s.calls.some((c) => c.path.endsWith('/git/refs') || c.path.endsWith('/pulls'))).toBe(false)
  })

  it('recusa repositório público, sem escrita, nome inválido ou sem conta do GitHub', async () => {
    expect((await github({ privado: false }).bell.definirGitHub('victor/relay')).message).toMatch(/repositório privado/)
    expect((await github({ push: false }).bell.definirGitHub('victor/relay')).message).toMatch(/não pode escrever/)
    expect((await github().bell.definirGitHub('não é repo')).message).toMatch(/dono\/nome/)
    const semConta = github({ token: null })
    expect((await semConta.bell.definirGitHub('victor/relay')).message).toMatch(/conta do GitHub/)
    expect(semConta.bell.ligada()).toBe(false)
  })

  it('a recusa do GitHub para a campainha com o motivo; a rede tenta de novo', async () => {
    let status = 201
    const s = github({ comentario: () => status })
    await s.bell.definirGitHub('victor/relay')
    const tst = s.queue.proximo() as { pedido: number; teste: string }
    s.queue.responder(tst.pedido, { texto: tst.teste, final: true })
    s.clock.advance(3 * 60_000)
    status = 502
    s.queue.criar(novo())
    s.clock.advance(GRACA_MS)
    await s.bell.verificar()
    expect(s.bell.erroTexto()).toMatch(/GitHub não respondeu/)
    status = 404
    s.clock.advance(REDE_MS)
    await s.bell.verificar()
    expect(s.bell.estado().erro).toMatchObject({ tipo: 'recusado', codigo: '404' })
    expect(s.bell.erroTexto()).toMatch(/PR da campainha não existe mais/)
  })

  it('guarda o repositório e o PR (sem segredo) e escolher o Slack tira o GitHub', async () => {
    const s = github()
    const f = join(s.file(), 'campainha.json')
    const bell = s.make(f)
    bells.push(bell)
    await bell.definirGitHub('victor/relay')
    expect(JSON.parse(readFileSync(f, 'utf8')).github).toEqual({ repo: 'victor/relay', pr: 7 })
    const outra = s.make(f)
    bells.push(outra)
    expect(outra.estado()).toMatchObject({ canal: 'github', github: { repo: 'victor/relay', pr: 7 } })
    // Slack sem cofre: vale em memória, e o GitHub sai.
    expect((await outra.definirSlack(WEBHOOK)).ok).toBe(false) // o Slack de mentira recusa o teste, mas o canal troca
    expect(outra.estado().canal).toBe('slack')
    outra.remover()
    expect(outra.ligada()).toBe(false)
  })
})
