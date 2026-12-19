import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { normalizeChatCreate, normalizeChatView } from '@vvpost/core/plugins/pages'
import { cliArgs } from '../src/main/central/adapters'
import { centralChat, disposeCentral, type CentralHost } from '../src/main/central/chat'
import { CENTRAL_CLIS } from '../src/main/central/clis'
import { nomeSeguro } from '../src/main/central/session'
import { sendFile } from '../src/main/mcp/context-tools'
import { McpPairing, pairingGate, RELAY_INSTRUCTIONS, unlockTool } from '../src/main/mcp/pairing'
import { ANEXO_PARTE } from '../src/main/mcp/relay-gate'
import { createMcpServer, type JsonRpcResponse } from '../src/main/mcp/server'
import { RelayPedidos } from '../src/main/relay/pedidos'

/**
 * Anexos nos dois sentidos (Victor, 18/12: "arquivos anexados ao chat, vão transicionar bidirecional certo?"): o que a
 * pessoa anexa na conversa chega ao agente do relay pelo pedido (relay_download_attachment), e o que o agente manda com
 * responder_pedido aparece como anexo na conversa.
 */

let dirs: string[] = []
const tmp = (p = 'vvpost-anexos-') => {
  const d = mkdtempSync(join(tmpdir(), p))
  dirs.push(d)
  return d
}
afterEach(() => {
  disposeCentral()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

const tick = () => new Promise((r) => setTimeout(r, 20))
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64')
let rpc = 1

function arquivo(nome: string, conteudo: string | Buffer) {
  const f = join(tmp(), nome)
  writeFileSync(f, conteudo)
  return f
}

describe('fila de pedidos: anexos', () => {
  it('a pessoa anexa no pedido e na mensagem; o agente vê nome, tipo e tamanho, nunca o caminho', () => {
    const q = new RelayPedidos(null)
    const f = arquivo('planta.png', 'PNGDATA')
    const p = q.criar({ conversa: 'c1', workspace: '/ws', texto: 'Use a planta', historico: [], subagente: true, anexos: [{ nome: 'planta.png', tipo: 'image/png', tamanho: 7, caminho: f }] })
    const e = q.proximo()!
    expect(e).toMatchObject({ tipo: 'novo', anexos: [{ id: 'a1', nome: 'planta.png', tipo: 'image/png', tamanho: 7 }] })
    expect(JSON.stringify(e)).not.toContain(f)
    expect(q.anexo(p.id, 'a1')).toMatchObject({ caminho: f, de: 'pessoa' })
    q.responder(p.id, { texto: 'Qual cor?', final: true, pergunta: true })
    const g = arquivo('cores.txt', 'azul')
    // Só o arquivo, sem texto: o pedido leva o nome no lugar.
    expect(q.mensagem(p.id, '', undefined, [{ nome: 'cores.txt', tamanho: 4, caminho: g }]).ok).toBe(true)
    const cont = q.proximo()!
    expect(cont).toMatchObject({ tipo: 'continuacao', mensagens: [{ texto: '[cores.txt]', anexos: [{ id: 'a2', nome: 'cores.txt', tamanho: 4 }] }] })
    expect(cont).not.toHaveProperty('anexos')
  })

  it('o agente manda arquivos com a resposta: a fila guarda uma cópia (a sessão de upload expira)', () => {
    const base = tmp()
    const q = new RelayPedidos(join(base, 'pedidos.json'))
    const p = q.criar({ conversa: 'c1', workspace: '/ws', texto: 'Gere o relatório', historico: [], subagente: true })
    q.proximo()
    const f = arquivo('relatorio.pdf', '%PDF-1.7')
    const r = q.responder(p.id, { texto: '', final: true, anexos: [{ nome: 'relatorio.pdf', tipo: 'application/pdf', tamanho: 8, caminho: f }] })
    expect(r.ok).toBe(true)
    const resp = q.get(p.id)!.respostas.at(-1)!
    expect(resp).toMatchObject({ texto: '[relatorio.pdf]', anexos: ['a1'] })
    const a = q.anexo(p.id, 'a1')!
    expect(a).toMatchObject({ de: 'agente', nome: 'relatorio.pdf', tamanho: 8 })
    expect(a.caminho).not.toBe(f)
    expect(a.caminho.startsWith(join(base, 'anexos', String(p.id)))).toBe(true)
    rmSync(f)
    expect(readFileSync(a.caminho, 'utf8')).toBe('%PDF-1.7')
  })
})

describe('gate do relay: relay_download_attachment e responder_pedido com anexos', () => {
  function setup() {
    const queue = new RelayPedidos(null)
    const pairing = new McpPairing({ code: () => 'K7-42', waitMs: 10 })
    const uploadsDir = tmp()
    const server = createMcpServer({
      workspaceDir: tmp(),
      http: createHttpDispatcher({}),
      auth: createAuthEngine(),
      tools: [sendFile],
      uploadsDir,
      extraTools: [unlockTool(pairing)],
      access: pairingGate(pairing),
      instructionsPrefix: RELAY_INSTRUCTIONS,
      relayGate: true,
      trackExternalEdits: false,
      relayQueue: queue
    } as Parameters<typeof createMcpServer>[0])
    type R = { isError: boolean; content: { type: string; text?: string; data?: string; mimeType?: string }[]; structuredContent?: Record<string, any> }
    const call = async (name: string, args: Record<string, unknown> = {}) =>
      ((await server.handle({ jsonrpc: '2.0', id: rpc++, method: 'tools/call', params: { name, arguments: args } })) as JsonRpcResponse).result as R
    const unlock = async () => {
      await call('unlock')
      expect(pairing.decide('K7-42', true)).toBe(true)
    }
    return { queue, server, call, unlock }
  }

  it('relay_download_attachment está na lista do gate com a fila, e o proximo_pedido diz como baixar', async () => {
    const { queue, server, call, unlock } = setup()
    const list = (await server.handle({ jsonrpc: '2.0', id: rpc++, method: 'tools/list' })) as JsonRpcResponse
    expect((list.result as { tools: { name: string }[] }).tools.map((t) => t.name)).toContain('relay_download_attachment')
    const f = arquivo('notas.txt', 'linha 1\nlinha 2')
    const png = arquivo('tela.png', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
    const p = queue.criar({
      conversa: 'c1',
      workspace: '/ws',
      texto: 'Veja os arquivos',
      historico: [],
      subagente: true,
      anexos: [
        { nome: 'notas.txt', tipo: 'text/plain', tamanho: 15, caminho: f },
        { nome: 'tela.png', tipo: 'image/png', tamanho: 4, caminho: png }
      ]
    })
    // Travado, como o resto do gate.
    expect((await call('relay_download_attachment', { pedido: p.id, anexo: 'a1' })).isError).toBe(true)
    await unlock()
    const got = await call('proximo_pedido')
    const text = got.content.map((c) => c.text).join('\n')
    expect(text).toMatch(/a1 notas\.txt \(15 bytes\)/)
    expect(text).toMatch(/relay_download_attachment \{ pedido: \d+, anexo \}/)
    expect(text).not.toContain(f)
    const txt = await call('relay_download_attachment', { pedido: p.id, anexo: 'a1' })
    expect(txt.isError).toBe(false)
    expect(txt.structuredContent).toMatchObject({ nome: 'notas.txt', parte: 1, total_partes: 1 })
    expect(Buffer.from(txt.structuredContent!['base64'], 'base64').toString()).toBe('linha 1\nlinha 2')
    // A imagem pequena vai também como imagem do MCP: o chat vê sem montar o base64.
    const img = await call('relay_download_attachment', { pedido: p.id, anexo: 'a2' })
    expect(img.content.find((c) => c.type === 'image')).toMatchObject({ mimeType: 'image/png', data: b64(Buffer.from([0x89, 0x50, 0x4e, 0x47])) })
    expect((await call('relay_download_attachment', { pedido: p.id, anexo: 'a9' })).isError).toBe(true)
    expect((await call('relay_download_attachment', { pedido: p.id, anexo: 'a1', parte: 2 })).isError).toBe(true)
  })

  it('arquivo grande vem em partes', async () => {
    const { queue, call, unlock } = setup()
    const big = Buffer.alloc(ANEXO_PARTE + 10, 7)
    const f = arquivo('dados.bin', big)
    const p = queue.criar({ conversa: 'c1', workspace: '/ws', texto: 'x', historico: [], subagente: true, anexos: [{ nome: 'dados.bin', tamanho: big.length, caminho: f }] })
    await unlock()
    const um = await call('relay_download_attachment', { pedido: p.id, anexo: 'a1' })
    expect(um.structuredContent).toMatchObject({ parte: 1, total_partes: 2 })
    expect(um.content[0]!.text).toMatch(/parte: 2/)
    const dois = await call('relay_download_attachment', { pedido: p.id, anexo: 'a1', parte: 2 })
    expect(Buffer.from(dois.structuredContent!['base64'], 'base64').length).toBe(10)
  })

  it('o agente manda um arquivo pelo upload_file e o anexa com responder_pedido { anexos: [{ upload }] }', async () => {
    const { queue, call, unlock } = setup()
    const p = queue.criar({ conversa: 'c1', workspace: '/ws', texto: 'Gere o CSV', historico: [], subagente: true })
    await unlock()
    await call('proximo_pedido')
    const sent = await call('executar', { acao: 'upload_file', argumentos: { name: 'saida.csv', base64: b64('a,b\n1,2\n'), part: 1, total_parts: 1 } })
    expect(sent.isError).toBe(false)
    const upload = String(sent.structuredContent?.['upload'] ?? JSON.parse(sent.content[0]!.text!)['upload'])
    expect((await call('responder_pedido', { pedido: p.id, texto: 'Segue o CSV.', final: true, anexos: [{ upload: 'up_nao_existe' }] })).isError).toBe(true)
    const done = await call('responder_pedido', { pedido: p.id, texto: 'Segue o CSV.', final: true, anexos: [{ upload }] })
    expect(done.isError).toBe(false)
    const a = queue.anexo(p.id, 'a1')!
    expect(a).toMatchObject({ de: 'agente', nome: 'saida.csv', tipo: 'text/csv', tamanho: 8 })
    expect(readFileSync(a.caminho, 'utf8')).toBe('a,b\n1,2\n')
    expect(queue.get(p.id)!.respostas.at(-1)).toMatchObject({ texto: 'Segue o CSV.', anexos: ['a1'] })
  })
})

describe('central: anexos na conversa', () => {
  const claude = CENTRAL_CLIS[0]!

  class FakeChild extends EventEmitter {
    stdin = new PassThrough()
    stdout = new PassThrough()
    stderr = new PassThrough()
    exitCode: number | null = null
    killed = false
    written = ''
    constructor(readonly args: string[]) {
      super()
      this.stdin.on('data', (d: Buffer) => (this.written += d.toString()))
    }
    kill() {
      this.killed = true
      this.exitCode = 0
      this.emit('close', 0)
      return true
    }
  }

  function host() {
    const userData = tmp('central-')
    const ws = tmp('central-ws-')
    const queue = new RelayPedidos(null)
    const shown: string[] = []
    const children: FakeChild[] = []
    const h: CentralHost = {
      userData,
      workspace: async () => ws,
      mcp: async () => ({ url: 'http://127.0.0.1:4470' }),
      detect: async () => [claude],
      spawn: ((_bin: string, args: string[]) => {
        const c = new FakeChild(args)
        children.push(c)
        return c
      }) as unknown as CentralHost['spawn'],
      showItem: (p) => shown.push(p),
      relay: { queue, state: async () => ({ on: true, unlockedForS: 60, pairing: null, agents: 1 }), start: async () => undefined, decide: async () => undefined }
    }
    return { h, queue, shown, children }
  }
  type View = ReturnType<typeof normalizeChatView>

  it('a caixa da central aceita anexos, no pedido novo e na conversa', async () => {
    const { h } = host()
    expect(normalizeChatCreate(await centralChat(h, 'threads', {}))!.attachments).toMatchObject({ max: 5 })
    const { chat } = (await centralChat(h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    expect(normalizeChatView(await centralChat(h, 'thread', { id: chat })).compose?.attachments).toMatchObject({ max: 5 })
  })

  it('o que a pessoa anexa chega ao agente do relay; o que ele manda de volta vira anexo da conversa', async () => {
    const { h, queue, shown } = host()
    const { chat } = (await centralChat(h, 'create', {
      text: 'Use este layout',
      options: { cli: 'relay' },
      attachments: [{ name: 'layout.png', type: 'image/png', size: 4, data: b64('PNG!') }]
    })) as { chat: string }
    await tick()
    const p = queue.abertoDa(chat)!
    const e = queue.proximo()!
    expect(e).toMatchObject({ anexos: [{ id: 'a1', nome: 'layout.png', tipo: 'image/png', tamanho: 4 }] })
    expect(readFileSync(queue.anexo(p.id, 'a1')!.caminho, 'utf8')).toBe('PNG!')
    // A mensagem da pessoa mostra o anexo, e o toque mostra o arquivo na pasta (nunca abre).
    let view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    const mine = view.messages.find((m) => m.me)!
    expect(mine.attachments).toEqual([{ name: 'layout.png', size: 4, action: `anexo:${mine.id}:0` }])
    expect(JSON.stringify(view)).not.toContain(h.userData)
    expect(await centralChat(h, 'action', { id: chat, action: mine.attachments![0]!.action })).toEqual({})
    expect(shown).toEqual([queue.anexo(p.id, 'a1')!.caminho])

    // A pessoa manda outro arquivo no meio: entra no pedido aberto.
    await centralChat(h, 'send', { id: chat, text: 'E este', attachments: [{ name: '../../segredo.txt', data: b64('ok') }] })
    const cont = queue.proximo()!
    expect(cont).toMatchObject({ tipo: 'continuacao', mensagens: [{ texto: 'E este', anexos: [{ id: 'a2', nome: 'segredo.txt' }] }] })
    expect(queue.anexo(p.id, 'a2')!.caminho.startsWith(join(h.userData))).toBe(true)

    // O agente responde com um arquivo: aparece como anexo da mensagem dele.
    const f = arquivo('tela-final.png', 'FINAL')
    expect(queue.responder(p.id, { texto: 'Pronto, segue a tela.', final: true, anexos: [{ nome: 'tela-final.png', tipo: 'image/png', tamanho: 5, caminho: f }] }).ok).toBe(true)
    await tick()
    view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    const reply = view.messages.find((m) => m.text === 'Pronto, segue a tela.')!
    expect(reply.attachments).toEqual([{ name: 'tela-final.png', size: 5, action: `anexo:${reply.id}:0` }])
    await centralChat(h, 'action', { id: chat, action: reply.attachments![0]!.action })
    expect(readFileSync(shown.at(-1)!, 'utf8')).toBe('FINAL')
    expect(await centralChat(h, 'action', { id: chat, action: `anexo:${reply.id}:7` })).toMatchObject({ tone: 'warning' })
  })

  it('com a CLI desta máquina, o Claude Code lê os anexos na pasta da conversa (--add-dir) e o texto diz onde estão', async () => {
    const { h, children } = host()
    const { chat } = (await centralChat(h, 'create', { text: 'Leia o log', options: { cli: 'claude-code' }, attachments: [{ name: 'erro.log', data: b64('boom') }] })) as { chat: string }
    await tick()
    const c = children[0]!
    const dir = c.args[c.args.indexOf('--add-dir') + 1]!.replace(/^"(.*)"$/, '$1')
    expect(dir).toContain(chat)
    // A mensagem vai em JSON (stream-json): no Windows o caminho tem barras invertidas escapadas.
    const sent = (JSON.parse(c.written.trim().split('\n')[0]!) as { message: { content: { text: string }[] } }).message.content[0]!.text
    const path = /erro\.log: (.+)$/m.exec(sent)![1]!
    expect(path.startsWith(dir)).toBe(true)
    expect(readFileSync(path, 'utf8')).toBe('boom')
    expect(cliArgs({ cli: 'claude-code', mcpConfigFile: 'm', mcpUrl: 'u', instructionsFile: 'i' })).not.toContain('--add-dir')
  })

  it('o nome do anexo vira um nome de arquivo seguro', () => {
    expect(nomeSeguro('../../etc/passwd')).toBe('passwd')
    expect(nomeSeguro('C:\\Users\\x\\a<b>.txt')).toBe('a_b_.txt')
    expect(nomeSeguro('CON.txt')).toBe('_CON.txt')
    expect(nomeSeguro('...')).toBe('anexo')
    expect(existsSync(nomeSeguro('x'))).toBe(false)
  })
})
