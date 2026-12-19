import { describe, expect, it } from 'vitest'
import { chatAttachments, normalizeChatCreate, normalizeChatThreads, normalizeChatView, normalizeDocPages, normalizeExplorerItems, normalizeOutcome, normalizeReviewNotes, normalizeStatus, PLUGIN_METHOD, repoDirective, REVIEW_MAX_NOTES } from '@vvpost/core/plugins/pages'
import { pageRelayState, RELAY_PAGE_PLUGINS } from '@vvpost/core/plugins/page-relay'

describe('contratos de página de plugin: chat, docs, menu, status, ação e repo', () => {
  it('ação de item do Explorador só com rótulo e method válido', () => {
    const items = normalizeExplorerItems([
      { id: 'a', label: 'A', action: { label: 'Trazer a branch', method: 'trazer', params: { job: 7 }, extra: 1 } },
      { id: 'b', label: 'B', action: { label: 'X', method: 'Errado!' } },
      { id: 'c', label: 'C', action: { method: 'trazer' } }
    ])
    expect(items).toEqual([
      { id: 'a', label: 'A', action: { label: 'Trazer a branch', method: 'trazer', params: { job: 7 } } },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' }
    ])
    expect(PLUGIN_METHOD.test('chat.threads')).toBe(true)
    expect(PLUGIN_METHOD.test('../fora')).toBe(false)
    expect(PLUGIN_METHOD.test('a'.repeat(65))).toBe(false)
  })

  it('repo: sync e receive só com url (e branch), sem outros campos', () => {
    expect(repoDirective({ sync: { url: 'http://o/api/repos/x', ref: 'main', since: 'abc', token: 's' }, receive: { url: 'http://o/r' } })).toEqual({
      sync: { url: 'http://o/api/repos/x', ref: 'main', since: 'abc' }
    })
    expect(repoDirective({ sync: { url: 'http://o/x', since: 'abc', onlyNew: true } })).toEqual({ sync: { url: 'http://o/x', since: 'abc', onlyNew: true } })
    expect(repoDirective({ receive: { url: 'http://o/r', branch: 'vvbuilder/principal', merge: true } })).toEqual({ receive: { url: 'http://o/r', branch: 'vvbuilder/principal', merge: true } })
    expect(repoDirective({ receive: { url: 'http://o/r', branch: 'vvbuilder/principal', merge: 'sim' } })).toEqual({ receive: { url: 'http://o/r', branch: 'vvbuilder/principal' } })
    expect(repoDirective({ sync: { url: 'http://o/x', onlyNew: 'sim' } })).toEqual({ sync: { url: 'http://o/x' } })
    expect(repoDirective({ receive: { url: 'http://o/r', branch: 'vvbuilder/job-7' } })).toEqual({ receive: { url: 'http://o/r', branch: 'vvbuilder/job-7' } })
    expect(repoDirective([])).toEqual({})
    // review: url obrigatória, até 6 ações com id e label, sem campo desconhecido.
    expect(
      repoDirective({
        review: {
          url: '/api/jobs/7/vvpost/previa',
          title: '#7 Corrige o login',
          base: 'main',
          key: 7,
          token: 's',
          actions: [{ id: 'aprovar', label: 'Aprovar', primary: true, text: 'optional' }, { id: 'aprovar', label: 'repetida' }, { label: 'sem id' }, ...Array.from({ length: 8 }, (_, i) => ({ id: `a${i}`, label: `A${i}` }))]
        }
      })
    ).toEqual({
      review: {
        url: '/api/jobs/7/vvpost/previa',
        title: '#7 Corrige o login',
        base: 'main',
        key: '7',
        actions: [{ id: 'aprovar', label: 'Aprovar', primary: true, text: 'optional' }, ...Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, label: `A${i}` }))]
      }
    })
    expect(repoDirective({ review: { title: 'sem url' } })).toEqual({})
    // notes só com true: o plugin aceita notas na linha do diff.
    expect(repoDirective({ review: { url: '/p', notes: true } })).toEqual({ review: { url: '/p', notes: true } })
    expect(repoDirective({ review: { url: '/p', notes: 'sim' } })).toEqual({ review: { url: '/p' } })
    expect(repoDirective(null)).toEqual({})
  })

  it('chat.threads: { threads } ou a lista, sem repetidos, com waiting só quando true', () => {
    const threads = normalizeChatThreads({
      threads: [
        { id: 'job:7', title: '#7 Paginação', detail: 'Espera aprovação', badge: 'aprovar', tone: 'warning', waiting: true, x: 1 },
        { id: 'job:7', title: 'de novo' },
        { id: 'conversa:2', title: 'Conversa', waiting: 'sim', tone: 'roxo' },
        { title: 'sem id' }
      ]
    })
    expect(threads).toEqual([
      { id: 'job:7', title: '#7 Paginação', detail: 'Espera aprovação', badge: 'aprovar', tone: 'warning', waiting: true },
      { id: 'conversa:2', title: 'Conversa' }
    ])
    expect(normalizeChatThreads(Array.from({ length: 150 }, (_, i) => ({ id: `t${i}`, title: `T${i}` })))).toHaveLength(100)
    expect(normalizeChatThreads('oi')).toEqual([])
  })

  it('chat.thread: mensagens, ações (até 20) e a caixa de escrever, só os campos conhecidos', () => {
    const view = normalizeChatView({
      title: '#7 Paginação',
      route: 'execucoes/7',
      messages: [
        { id: 1, from: 'Planner', to: 'Coder', kind: 'pergunta', text: 'Qual página?', open: true, at: '2026-12-08T10:00:00Z', attachments: [{ name: 'log.txt', size: 10 }, { size: 3 }], html: '<b>' },
        { id: 'm2', from: 'Você', me: true, text: 'A 2', replyTo: 1, quote: 'Qual página?' },
        { id: 'm3', text: 'sem autor' },
        { id: 'm4', from: 'Coder', text: 'x'.repeat(30_000) }
      ],
      actions: [{ id: 'aprovar', label: 'Aprovar', primary: true }, { id: 'pedir', label: 'Pedir mudança', text: 'required' }, { id: 'ruim' }, ...Array.from({ length: 22 }, (_, i) => ({ id: `a${i}`, label: `A${i}` }))],
      compose: { placeholder: 'Mensagem', to: [{ value: 'todos', label: 'Todos' }, { value: 'x' }] }
    })
    expect(view.title).toBe('#7 Paginação')
    expect(view.route).toBe('execucoes/7')
    expect(view.messages.map((m) => m.id)).toEqual(['1', 'm2', 'm4'])
    expect(view.messages[0]).toEqual({ id: '1', from: 'Planner', to: 'Coder', kind: 'pergunta', text: 'Qual página?', open: true, at: '2026-12-08T10:00:00Z', attachments: [{ name: 'log.txt', size: 10 }] })
    expect(view.messages[1]).toEqual({ id: 'm2', from: 'Você', me: true, text: 'A 2', replyTo: '1', quote: 'Qual página?' })
    expect(view.messages[2]!.text).toHaveLength(20_000)
    expect(view.actions.map((a) => a.id)).toEqual(['aprovar', 'pedir', ...Array.from({ length: 17 }, (_, i) => `a${i}`)])
    expect(view.actions[1]).toEqual({ id: 'pedir', label: 'Pedir mudança', text: 'required' })
    expect(view.compose).toEqual({ placeholder: 'Mensagem', to: [{ value: 'todos', label: 'Todos' }] })
    expect(normalizeChatView('oi')).toEqual({ title: '', messages: [], actions: [] })
  })

  it('chat.thread guarda só as 500 últimas mensagens', () => {
    const view = normalizeChatView({ title: 'T', messages: Array.from({ length: 600 }, (_, i) => ({ id: i, from: 'A', text: `m${i}` })) })
    expect(view.messages).toHaveLength(500)
    expect(view.messages[0]!.id).toBe('100')
  })

  it('chat.thread e review: confirm na ação vira a frase do segundo clique (true usa o rótulo)', () => {
    const view = normalizeChatView({ title: 'T', actions: [{ id: 'recusar', label: 'Recusar', confirm: 'Clique de novo para recusar' }, { id: 'cancelar', label: 'Cancelar', confirm: true }, { id: 'x', label: 'X', confirm: 3 }] })
    expect(view.actions).toEqual([{ id: 'recusar', label: 'Recusar', confirm: 'Clique de novo para recusar' }, { id: 'cancelar', label: 'Cancelar', confirm: 'Cancelar?' }, { id: 'x', label: 'X', confirm: '3' }])
    expect(repoDirective({ review: { url: '/p', actions: [{ id: 'recusar', label: 'Recusar', confirm: 'Recusar mesmo?' }] } }).review!.actions).toEqual([{ id: 'recusar', label: 'Recusar', confirm: 'Recusar mesmo?' }])
  })

  it('regressão V3: chat.threads pode oferecer o pedido novo (create), com até 3 botões', () => {
    expect(normalizeChatCreate({ threads: [], create: { placeholder: 'Peça algo', detail: 'No repositório x', actions: [{ id: 'executar', label: 'Executar', primary: true }, { id: 'executar', label: 'de novo' }, { label: 'sem id' }, { id: 'conversar', label: 'Conversar' }, { id: 'a', label: 'A' }, { id: 'b', label: 'B' }], cor: 'x' } })).toEqual({
      placeholder: 'Peça algo',
      detail: 'No repositório x',
      actions: [{ id: 'executar', label: 'Executar', primary: true }, { id: 'conversar', label: 'Conversar' }, { id: 'a', label: 'A' }]
    })
    expect(normalizeChatCreate({ threads: [], create: true })).toEqual({})
    expect(normalizeChatCreate({ threads: [] })).toBeUndefined()
    expect(normalizeChatCreate([{ id: 't', title: 'T' }])).toBeUndefined()
  })

  it('a caixa do chat aceita anexos quando a página pede, com os tetos do app', () => {
    expect(normalizeChatCreate({ create: { attachments: true } })).toEqual({ attachments: { max: 5, maxBytes: 10 * 1024 * 1024 } })
    const view = normalizeChatView({ title: 'T', compose: { attachments: { accept: 'image/*,.log', max: 50, maxBytes: 1e12 } } })
    expect(view.compose).toEqual({ attachments: { accept: 'image/*,.log', max: 10, maxBytes: 25 * 1024 * 1024 } })
    expect(normalizeChatView({ title: 'T', compose: { attachments: 'sim' } }).compose).toEqual({})
    const data = Buffer.from('erro na linha 3').toString('base64')
    expect(chatAttachments([{ name: 'C:\\logs\\app.log', type: 'text/plain', data }])).toEqual([{ name: 'app.log', type: 'text/plain', size: 15, data }])
    expect(chatAttachments(undefined)).toEqual([])
    expect(() => chatAttachments([{ name: 'x', data: 'não é base64' }])).toThrow('Anexo inválido: x')
    expect(() => chatAttachments(Array.from({ length: 11 }, () => ({ name: 'a', data })))).toThrow('Até 10 anexos por mensagem.')
    expect(() => chatAttachments([{ name: 'grande.bin', data: 'A'.repeat(34 * 1024 * 1024) }])).toThrow('grande.bin passa de 25 MB.')
  })

  it('regressão V2, V5 e V7: a resposta traz tom, texto para copiar, conversa para abrir e pedido sugerido', () => {
    expect(normalizeOutcome({ message: 'A execução #12 está com você.', tone: 'success', copy: { label: 'Cole no terminal', text: 'python3 assumir.py 12\u0007\r\n' }, chat: 'job:12', extra: 1 })).toEqual({
      message: 'A execução #12 está com você.',
      tone: 'success',
      copy: { label: 'Cole no terminal', text: 'python3 assumir.py 12' },
      chat: 'job:12'
    })
    expect(normalizeOutcome({ copy: 'linha\ncom duas', tone: 'roxo' })).toEqual({ copy: { text: 'linha\ncom duas' } })
    expect(normalizeOutcome({ copy: 'x'.repeat(3000) }).copy!.text).toHaveLength(2000)
    expect(normalizeOutcome({ draft: 'Trabalhe no endpoint\n\ncom cenários' })).toEqual({ draft: 'Trabalhe no endpoint\n\ncom cenários' })
    expect(normalizeOutcome({ message: '   ', draft: '  ' })).toEqual({})
    expect(normalizeOutcome('oi')).toEqual({})
  })

  it('docs: páginas com id, título e Markdown, sem repetidas, cortadas em 200 KB', () => {
    const pages = normalizeDocPages({
      pages: [
        { id: 'regras', title: 'Regras e aprendizados', group: 'vvpost', markdown: '# Regras' },
        { id: 'regras', title: 'de novo', markdown: '' },
        { id: 'sem-md', title: 'Sem Markdown' },
        { id: 'grande', title: 'Grande', markdown: 'x'.repeat(300 * 1024) }
      ]
    })
    expect(pages.map((p) => p.id)).toEqual(['regras', 'grande'])
    expect(pages[0]).toEqual({ id: 'regras', title: 'Regras e aprendizados', group: 'vvpost', markdown: '# Regras' })
    expect(pages[1]!.markdown).toHaveLength(200 * 1024)
    expect(normalizeDocPages(undefined)).toEqual([])
  })

  it('status: texto curto com tom e dica, ou nada', () => {
    expect(normalizeStatus({ text: 'VVBuilder: 2 esperam você', tone: 'warning', title: 'Abrir o chat', cor: 'red' })).toEqual({ text: 'VVBuilder: 2 esperam você', tone: 'warning', title: 'Abrir o chat' })
    expect(normalizeStatus({ text: 'x'.repeat(100) })!.text).toHaveLength(48)
    expect(normalizeStatus({ tone: 'warning' })).toBeNull()
    expect(normalizeStatus('livre')).toBeNull()
  })

  it('notas na linha do diff: só de arquivos da revisão, linha inteira, texto com quebras, sem repetidas e até 50', () => {
    const paths = ['src/a.js', 'b.txt']
    expect(
      normalizeReviewNotes(
        [
          { path: 'src/a.js', line: 12, side: 'head', text: '  trate o 404\r\naqui ', excerpt: '  return   null ', extra: 1 },
          { path: 'src/a.js', line: 12, side: 'head', text: 'trate o 404\naqui', excerpt: 'outro' },
          { path: 'b.txt', line: 3, side: 'base', text: 'por que saiu?' },
          { path: 'b.txt', line: 4, side: 'meio', text: 'lado desconhecido vira head' },
          { path: 'fora.js', line: 1, text: 'arquivo fora da revisão' },
          { path: 'b.txt', line: 0, text: 'linha zero' },
          { path: 'b.txt', line: 1.5, text: 'linha quebrada' },
          { path: 'b.txt', line: 2, text: '   ' },
          'texto solto'
        ],
        paths
      )
    ).toEqual([
      { path: 'src/a.js', line: 12, side: 'head', text: 'trate o 404\naqui', excerpt: 'return null' },
      { path: 'b.txt', line: 3, side: 'base', text: 'por que saiu?' },
      { path: 'b.txt', line: 4, side: 'head', text: 'lado desconhecido vira head' }
    ])
    const many = Array.from({ length: 70 }, (_, i) => ({ path: 'b.txt', line: i + 1, text: 'x' }))
    expect(normalizeReviewNotes(many, paths)).toHaveLength(REVIEW_MAX_NOTES)
    expect(normalizeReviewNotes({ path: 'b.txt' }, paths)).toEqual([])
    expect(normalizeReviewNotes([{ path: 'b.txt', line: 1, text: 'x'.repeat(3000) }], paths)[0]!.text).toHaveLength(2000)
  })
})

describe('vvpost.relay da página', () => {
  it('a página vê o estado e o código do pedido, nunca o endereço com o token nem o log', () => {
    const state = pageRelayState({
      status: 'ready',
      step: 'pronto',
      lines: ['token abc'],
      url: 'https://x.devtunnels.ms/mcp/segredo',
      tunnel: 'devtunnel',
      persistent: true,
      port: 4321,
      pairing: { code: ' K7Q-42 ', expiresInS: 299.6 },
      unlockedForS: -5,
      secretsFile: '/home/x/relay/secrets.json',
      bell: { on: true, masked: 'hooks.slack.com/services/…wxyz', saved: true, eventsOk: { at: '2026-12-18T10:00:00.000Z', roundTripS: 12 } }
    })
    expect(state).toEqual({ status: 'ready', tunnel: 'devtunnel', pairing: { code: 'K7Q-42', expiresInS: 300 }, unlockedForS: 0, bell: { on: true, eventsOkAt: '2026-12-18T10:00:00.000Z' } })
    expect(JSON.stringify(state)).not.toMatch(/segredo|token|secrets|4321|hooks|wxyz/)
    expect(pageRelayState(null)).toEqual({ status: 'off', tunnel: null, pairing: null, unlockedForS: 0, bell: { on: false, eventsOkAt: null } })
    expect(pageRelayState({ status: 'estranho', pairing: { code: 7 } }).pairing).toBeNull()
    expect(RELAY_PAGE_PLUGINS).toEqual(['vvpost-vvbuilder'])
  })
})
