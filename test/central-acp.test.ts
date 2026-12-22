import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeChatView } from '@vvpost/core/plugins/pages'
import { acpDecision, AcpClient, acpToolName, type AcpOptions } from '../src/main/central/acp'
import type { CentralEvent } from '../src/main/central/adapters'
import { centralChat, disposeCentral, type CentralHost } from '../src/main/central/chat'
import { CENTRAL_CLIS, detectCentralClis } from '../src/main/central/clis'
import { acpEnv } from '../src/main/central/session'

type Packet = Record<string, any>

/** Uma CLI ACP de mentira, só o protocolo: guarda o que o cliente manda e responde como a CLI. */
function harness(over: Partial<AcpOptions> = {}) {
  const sent: Packet[] = []
  const events: CentralEvent[] = []
  const asked: { input: Packet; reply(allow: boolean): void }[] = []
  const client = new AcpClient({
    cwd: '/ws',
    mcpName: 'vvpost',
    mcpUrl: 'http://127.0.0.1:4470/mcp?profile=orchestrator',
    instructions: '# Você é a central',
    policy: 'leitura',
    write: (p) => sent.push(p),
    emit: (ev) => events.push(ev),
    askPerson: (_id, input, reply) => asked.push({ input, reply }),
    ...over
  })
  const say = (obj: unknown) => client.line(JSON.stringify(obj))
  const last = (method: string) => [...sent].reverse().find((p) => p['method'] === method)!
  const answer = (method: string, result: unknown) => say({ jsonrpc: '2.0', id: last(method)['id'], result })
  const init = (
    caps: Packet = {
      loadSession: true,
      mcpCapabilities: { http: true, sse: true }
    }
  ) => answer('initialize', { protocolVersion: 1, agentCapabilities: caps })
  return { client, sent, events, asked, say, last, answer, init }
}

describe('central pelo ACP: o protocolo', () => {
  it('abre a sessão com o MCP do app por HTTP e manda as instruções só na primeira mensagem do processo', () => {
    const h = harness({ mcpToken: 'tk' })
    h.client.start('primeiro')
    expect(h.sent[0]).toMatchObject({
      method: 'initialize',
      params: { protocolVersion: 1, clientCapabilities: { terminal: false } }
    })
    h.init()
    expect(h.last('session/new')['params']).toEqual({
      cwd: '/ws',
      mcpServers: [
        {
          type: 'http',
          name: 'vvpost',
          url: 'http://127.0.0.1:4470/mcp?profile=orchestrator',
          headers: [{ name: 'Authorization', value: 'Bearer tk' }]
        }
      ]
    })
    h.answer('session/new', { sessionId: 's1' })
    expect(h.events[0]).toEqual({ kind: 'session', id: 's1' })
    const first = h.last('session/prompt')['params']
    expect(first.sessionId).toBe('s1')
    expect(first.prompt[0].text).toBe('# Você é a central\n\n---\n\nprimeiro')

    // O texto vem em pedaços: vira uma mensagem antes da ferramenta e outra no fim do turno.
    h.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Vou ' }
        }
      }
    })
    h.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'olhar.' }
        }
      }
    })
    h.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'list_projects (vvpost MCP Server)',
          kind: 'other',
          rawInput: { project: 'loja' }
        }
      }
    })
    h.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Pronto.' }
        }
      }
    })
    h.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: { sessionUpdate: 'usage_update', used: 12000, size: 1000000 }
      }
    })
    h.answer('session/prompt', { stopReason: 'end_turn' })
    expect(h.events.slice(1)).toEqual([
      { kind: 'text', text: 'Vou olhar.' },
      { kind: 'tool', name: 'list_projects', hint: 'loja' },
      { kind: 'context', tokens: 12000 },
      { kind: 'text', text: 'Pronto.' },
      { kind: 'turnEnd' }
    ])

    h.client.prompt('segundo')
    expect(h.last('session/prompt')['params'].prompt[0].text).toBe('segundo')
  })

  it('continua a sessão pelo session/load, sem repetir a conversa antiga na tela; se não carrega, abre outra', () => {
    const h = harness({ resume: 's-velha' })
    h.client.start('oi')
    h.init()
    expect(h.last('session/load')['params']).toMatchObject({
      sessionId: 's-velha',
      cwd: '/ws'
    })
    h.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 's-velha',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'conversa antiga' }
        }
      }
    })
    h.answer('session/load', {})
    expect(h.events).toEqual([{ kind: 'session', id: 's-velha' }])
    // As instruções vão também na sessão retomada: as regras podem ter mudado desde o processo anterior.
    expect(h.last('session/prompt')['params'].prompt[0].text).toContain('# Você é a central')

    const g = harness({ resume: 's-sumiu' })
    g.client.start('oi')
    g.init()
    g.say({
      jsonrpc: '2.0',
      id: g.last('session/load')['id'],
      error: { code: -32002, message: 'Session not found' }
    })
    expect(g.last('session/new')).toBeDefined()
    g.answer('session/new', { sessionId: 's2' })
    expect(g.events).toEqual([{ kind: 'session', id: 's2' }])

    // Sem loadSession na CLI, nem tenta.
    const n = harness({ resume: 's-x' })
    n.client.start('oi')
    n.init({ mcpCapabilities: { http: true } })
    expect(n.sent.some((p) => p['method'] === 'session/load')).toBe(false)
  })

  it('escolhe o modelo pelo que a CLI lista (models ou a opção de categoria model) e ignora o que ela não tem', () => {
    const a = harness({ model: 'gemini-x' })
    a.client.start('oi')
    a.init()
    a.answer('session/new', {
      sessionId: 's',
      models: {
        currentModelId: 'p',
        availableModels: [{ modelId: 'gemini-x', name: 'X' }]
      }
    })
    expect(a.last('session/set_model')['params']).toEqual({
      sessionId: 's',
      modelId: 'gemini-x'
    })
    expect(a.sent.some((p) => p['method'] === 'session/prompt')).toBe(false)
    a.answer('session/set_model', {})
    expect(a.last('session/prompt')).toBeDefined()

    const b = harness({ model: 'opencode/big-pickle' })
    b.client.start('oi')
    b.init()
    b.answer('session/new', {
      sessionId: 's',
      configOptions: [
        {
          id: 'model',
          category: 'model',
          type: 'select',
          currentValue: 'x',
          options: [{ value: 'opencode/big-pickle', name: 'Big Pickle' }]
        }
      ]
    })
    expect(b.last('session/set_config_option')['params']).toEqual({
      sessionId: 's',
      configId: 'model',
      value: 'opencode/big-pickle'
    })
    // A recusa do modelo não derruba o pedido: vai com o padrão da CLI.
    b.say({
      jsonrpc: '2.0',
      id: b.last('session/set_config_option')['id'],
      error: { code: -32602, message: 'no' }
    })
    expect(b.last('session/prompt')).toBeDefined()

    const c = harness({ model: 'nao-tem' })
    c.client.start('oi')
    c.init()
    c.answer('session/new', {
      sessionId: 's',
      models: { availableModels: [{ modelId: 'outro' }] }
    })
    expect(c.sent.some((p) => p['method'] === 'session/set_model')).toBe(false)
    expect(c.last('session/prompt')).toBeDefined()
  })

  it('a CLI sem MCP por HTTP, sem login ou que recusa vira erro do turno', () => {
    const a = harness()
    a.client.start('oi')
    a.init({ mcpCapabilities: { http: false } })
    expect(a.events).toEqual([
      {
        kind: 'turnEnd',
        error: expect.stringContaining('MCP do app por HTTP')
      }
    ])

    const b = harness()
    b.client.start('oi')
    b.init()
    b.say({
      jsonrpc: '2.0',
      id: b.last('session/new')['id'],
      error: { code: -32000, message: 'Authentication required' }
    })
    expect(b.events).toEqual([{ kind: 'turnEnd', error: 'Authentication required' }])

    const c = harness()
    c.client.start('oi')
    c.init()
    c.answer('session/new', { sessionId: 's' })
    c.answer('session/prompt', { stopReason: 'refusal' })
    expect(c.events.at(-1)).toEqual({
      kind: 'turnEnd',
      error: 'A CLI recusou o pedido.'
    })
  })

  it('Parar manda o session/cancel e o fim do turno não é erro', () => {
    const h = harness()
    expect(h.client.cancel()).toBe(false)
    h.client.start('oi')
    h.init()
    h.answer('session/new', { sessionId: 's' })
    expect(h.client.cancel()).toBe(true)
    expect(h.last('session/cancel')).toEqual({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId: 's' }
    })
    h.answer('session/prompt', { stopReason: 'cancelled' })
    expect(h.events.at(-1)).toEqual({ kind: 'turnEnd' })
  })

  it('permissão: leitura e o MCP passam; edição e terminal são negados com a esteira, liberados sem ela, ou perguntados à pessoa', () => {
    expect(acpDecision('read', 'leitura')).toBe('allow')
    expect(acpDecision('fetch', 'leitura')).toBe('allow')
    expect(acpDecision('other', 'leitura')).toBe('allow')
    expect(acpDecision(undefined, 'leitura')).toBe('allow')
    for (const k of ['edit', 'delete', 'move', 'execute']) {
      expect(acpDecision(k, 'leitura')).toBe('reject')
      expect(acpDecision(k, 'livre')).toBe('allow')
      expect(acpDecision(k, 'perguntar')).toBe('ask')
    }
    const options = [
      { optionId: 'sempre', name: 'Always', kind: 'allow_always' },
      { optionId: 'uma', name: 'Once', kind: 'allow_once' },
      { optionId: 'nao', name: 'No', kind: 'reject_once' }
    ]
    const req = (h: ReturnType<typeof harness>, id: number, kind: string) =>
      h.say({
        jsonrpc: '2.0',
        id,
        method: 'session/request_permission',
        params: {
          sessionId: 's',
          toolCall: {
            toolCallId: 'x',
            title: 'Shell',
            kind,
            rawInput: { command: 'rm -rf .' }
          },
          options
        }
      })
    const reply = (h: ReturnType<typeof harness>, id: number) => h.sent.find((p) => p['id'] === id && 'result' in p)?.['result']

    const leitura = harness()
    req(leitura, 90, 'execute')
    expect(reply(leitura, 90)).toEqual({
      outcome: { outcome: 'selected', optionId: 'nao' }
    })
    req(leitura, 91, 'other')
    expect(reply(leitura, 91)).toEqual({
      outcome: { outcome: 'selected', optionId: 'uma' }
    })

    const perguntar = harness({ policy: 'perguntar' })
    req(perguntar, 92, 'edit')
    expect(reply(perguntar, 92)).toBeUndefined()
    expect(perguntar.asked[0]!.input).toMatchObject({
      tool: 'Shell',
      kind: 'edit',
      input: { command: 'rm -rf .' }
    })
    perguntar.asked[0]!.reply(true)
    expect(reply(perguntar, 92)).toEqual({
      outcome: { outcome: 'selected', optionId: 'uma' }
    })

    // Sem quem pergunte à pessoa, nega; e fs/terminal não são oferecidos.
    const sem = harness({ policy: 'perguntar', askPerson: undefined })
    req(sem, 93, 'edit')
    expect(reply(sem, 93)).toEqual({
      outcome: { outcome: 'selected', optionId: 'nao' }
    })
    sem.say({
      jsonrpc: '2.0',
      id: 94,
      method: 'fs/read_text_file',
      params: { path: '/etc/passwd' }
    })
    expect(sem.sent.find((p) => p['id'] === 94)).toMatchObject({
      error: { code: -32601 }
    })
  })

  it('o nome da ferramenta sai sem o sufixo do servidor MCP', () => {
    expect(acpToolName({ title: 'vvbuilder_jobs (vvpost MCP Server)' })).toBe('vvbuilder_jobs')
    expect(acpToolName({ kind: 'read' })).toBe('read')
    expect(acpToolName({})).toBe('ferramenta')
  })

  it('o OpenCode pergunta antes de editar ou rodar comando; as outras CLIs ficam com o ambiente da pessoa', () => {
    const env = acpEnv('opencode', { PATH: '/bin' })
    expect(env['PATH']).toBe('/bin')
    expect(JSON.parse(env['OPENCODE_PERMISSION']!)).toEqual({
      edit: 'ask',
      bash: 'ask',
      external_directory: 'ask'
    })
    expect(acpEnv('gemini', { PATH: '/bin' })).toEqual({ PATH: '/bin' })
  })
})

/** O processo da CLI na central: o que chega pela entrada vira pacotes; a "CLI" responde pela saída. */
class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  exitCode: number | null = null
  killed = false
  packets: Packet[] = []
  constructor(
    readonly bin: string,
    readonly args: string[],
    readonly env: NodeJS.ProcessEnv | undefined
  ) {
    super()
    let buf = ''
    this.stdin.on('data', (d: Buffer) => {
      buf += d.toString()
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        this.packets.push(JSON.parse(buf.slice(0, i)) as Packet)
        buf = buf.slice(i + 1)
      }
    })
  }
  say(obj: unknown) {
    this.stdout.write(JSON.stringify(obj) + '\n')
  }
  last(method: string) {
    return [...this.packets].reverse().find((p) => p['method'] === method)
  }
  answer(method: string, result: unknown) {
    this.say({ jsonrpc: '2.0', id: this.last(method)!['id'], result })
  }
  kill() {
    this.killed = true
    this.exitCode = 0
    this.emit('close', 0)
    return true
  }
}

const tick = () => new Promise((r) => setTimeout(r, 20))
const gemini = CENTRAL_CLIS.find((c) => c.id === 'gemini')!
const opencode = CENTRAL_CLIS.find((c) => c.id === 'opencode')!

describe('central pelo ACP: a conversa', () => {
  let dirs: string[] = []
  afterEach(() => {
    disposeCentral()
    for (const d of dirs) rmSync(d, { recursive: true, force: true })
    dirs = []
  })

  function host(found = [gemini]) {
    const userData = mkdtempSync(join(tmpdir(), 'central-acp-'))
    const ws = mkdtempSync(join(tmpdir(), 'central-acp-ws-'))
    dirs.push(userData, ws)
    const children: FakeChild[] = []
    const h: CentralHost = {
      userData,
      workspace: async () => ws,
      mcp: async () => ({ url: 'http://127.0.0.1:4470', token: 'tk' }),
      detect: async () => found,
      spawn: ((bin: string, args: string[], opts: { env?: NodeJS.ProcessEnv }) => {
        const c = new FakeChild(bin, args, opts.env)
        children.push(c)
        return c
      }) as unknown as CentralHost['spawn']
    }
    return { h, children, ws }
  }

  async function opened(children: FakeChild[], i = 0) {
    await tick()
    const c = children[i]!
    c.answer('initialize', {
      protocolVersion: 1,
      agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } }
    })
    await tick()
    return c
  }

  it('acha as CLIs ACP instaladas e abre a escolhida com o argumento do modo ACP', async () => {
    const found = await detectCentralClis(async (bin) => ['gemini', 'opencode', 'copilot'].includes(bin))
    expect(found.map((c) => [c.id, c.acp])).toEqual([
      ['gemini', ['--acp']],
      ['opencode', ['acp']],
      ['copilot', ['--acp', '--stdio']]
    ])
    const { h, children } = host([opencode])
    await centralChat(h, 'create', { text: 'oi' })
    await tick()
    expect(children[0]!.bin).toBe('opencode')
    expect(children[0]!.args).toEqual(['acp'])
    expect(children[0]!.env?.['OPENCODE_PERMISSION']).toBeDefined()
  })

  it('a mensagem do meio do turno espera e vai no próximo session/prompt da mesma sessão; Parar cancela sem matar', async () => {
    const { h, children, ws } = host()
    const { chat } = (await centralChat(h, 'create', { text: 'primeiro' })) as {
      chat: string
    }
    const c = await opened(children)
    const opened_ = c.last('session/new')!['params']
    expect(opened_.cwd).toBe(ws)
    expect(opened_.mcpServers[0]).toMatchObject({
      type: 'http',
      name: 'vvpost',
      headers: [{ name: 'Authorization', value: 'Bearer tk' }]
    })
    expect(opened_.mcpServers[0].url).toContain('/mcp?profile=orchestrator&conversa=')
    c.answer('session/new', { sessionId: 'g1' })
    await tick()
    const first = c.last('session/prompt')!['params'].prompt[0].text as string
    expect(first.startsWith('# Você é a central do workspace do VVPost')).toBe(true)
    expect(first.endsWith('primeiro')).toBe(true)
    expect(normalizeChatView(await centralChat(h, 'thread', { id: chat })).compose?.placeholder).toBe('Escreva: a central lê quando o turno acabar')

    await centralChat(h, 'send', { id: chat, text: 'segundo' })
    await tick()
    expect(c.packets.filter((p) => p['method'] === 'session/prompt')).toHaveLength(1)
    c.say({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'g1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Feito o primeiro.' }
        }
      }
    })
    c.answer('session/prompt', { stopReason: 'end_turn' })
    await tick()
    const prompts = c.packets.filter((p) => p['method'] === 'session/prompt')
    expect(prompts).toHaveLength(2)
    expect(prompts[1]!['params'].prompt[0].text).toBe('segundo')
    expect(children).toHaveLength(1)
    let view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.some((m) => m.text === 'Feito o primeiro.' && m.from.includes('Gemini CLI'))).toBe(true)

    expect(await centralChat(h, 'action', { id: chat, action: 'parar' })).toEqual({ message: 'Central parada.' })
    expect(c.last('session/cancel')).toEqual({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId: 'g1' }
    })
    expect(c.killed).toBe(false)
    c.answer('session/prompt', { stopReason: 'cancelled' })
    await tick()
    view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.some((m) => m.kind === 'erro')).toBe(false)

    // A próxima mensagem segue na mesma sessão, sem processo novo.
    await centralChat(h, 'send', { id: chat, text: 'terceiro' })
    await tick()
    expect(children).toHaveLength(1)
    expect(c.last('session/prompt')!['params'].prompt[0].text).toBe('terceiro')
  })

  it('com a esteira, a central pelo ACP nega edição e terminal sem perguntar e libera o MCP do app', async () => {
    const { h, children, ws } = host()
    await centralChat(h, 'action', {
      action: 'project-settings',
      dir: ws,
      options: { esteira: 'com' }
    })
    await centralChat(h, 'create', { text: 'oi' })
    const c = await opened(children)
    c.answer('session/new', { sessionId: 'g1' })
    await tick()
    const options = [
      { optionId: 'ok', kind: 'allow_once' },
      { optionId: 'no', kind: 'reject_once' }
    ]
    c.say({
      jsonrpc: '2.0',
      id: 77,
      method: 'session/request_permission',
      params: {
        sessionId: 'g1',
        toolCall: { toolCallId: 'e', title: 'WriteFile', kind: 'edit' },
        options
      }
    })
    c.say({
      jsonrpc: '2.0',
      id: 78,
      method: 'session/request_permission',
      params: {
        sessionId: 'g1',
        toolCall: {
          toolCallId: 'm',
          title: 'vvbuilder_pedir (vvpost MCP Server)',
          kind: 'other'
        },
        options
      }
    })
    await tick()
    expect(c.packets.find((p) => p['id'] === 77)!['result']).toEqual({
      outcome: { outcome: 'selected', optionId: 'no' }
    })
    expect(c.packets.find((p) => p['id'] === 78)!['result']).toEqual({
      outcome: { outcome: 'selected', optionId: 'ok' }
    })
  })
})
