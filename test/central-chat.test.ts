import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { chatReaction, normalizeChatCreate, normalizeChatSetup, normalizeChatView } from '@vvpost/core/plugins/pages'
import { cliArgs, parseClaudeLine, parseCodexLine, toolName } from '../src/main/central/adapters'
import { centralChat, centralJuntarSozinho, centralOptions, choiceOf, disposeCentral, normalizeCentralInbox, pollCentralInbox, type CentralBellHost, type CentralHost } from '../src/main/central/chat'
import { CENTRAL_CLIS, detectCentralClis, pickCli } from '../src/main/central/clis'
import { RelayPedidos } from '../src/main/relay/pedidos'
import type { CampainhaEstado } from '../src/main/relay/campainha'
import { optionValues, visibleChoices } from '../src/renderer/src/app/shell/plugin-chat-options'

/** Um processo de CLI de mentira: guarda o argv e o que chega pela entrada, e a CLI "responde" pela saída. */
class FakeChild extends EventEmitter {
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  exitCode: number | null = null
  killed = false
  written = ''
  constructor(
    readonly bin: string,
    readonly args: string[]
  ) {
    super()
    this.stdin.on('data', (d: Buffer) => (this.written += d.toString()))
  }
  say(obj: unknown) {
    this.stdout.write(JSON.stringify(obj) + '\n')
  }
  kill() {
    this.killed = true
    this.exitCode = 0
    this.emit('close', 0)
    return true
  }
}

const tick = () => new Promise((r) => setTimeout(r, 20))
// No Windows a CLI abre pelo shell, com os argumentos entre aspas: o caminho do arquivo vem sem elas.
const arg = (args: readonly string[], flag: string) => args[args.indexOf(flag) + 1]!.replace(/^"(.*)"$/, '$1')
const claude = CENTRAL_CLIS[0]!
const codex = CENTRAL_CLIS[1]!

let dirs: string[] = []
afterEach(() => {
  disposeCentral()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

function host(found = [claude]) {
  const userData = mkdtempSync(join(tmpdir(), 'central-'))
  const ws = mkdtempSync(join(tmpdir(), 'central-ws-'))
  dirs.push(userData, ws)
  const children: FakeChild[] = []
  const h: CentralHost = {
    userData,
    workspace: async () => ws,
    mcp: async () => ({ url: 'http://127.0.0.1:4470' }),
    detect: async () => found,
    spawn: ((bin: string, args: string[]) => {
      const c = new FakeChild(bin, args)
      children.push(c)
      return c
    }) as unknown as CentralHost['spawn']
  }
  return { h, children, userData, ws }
}

describe('central: CLIs da máquina', () => {
  it('acha as CLIs que respondem ao --version e, com uma só, ela é a central', async () => {
    const found = await detectCentralClis(async (bin) => bin === 'codex')
    expect(found.map((c) => c.id)).toEqual(['codex'])
    expect(pickCli(found, 'claude-code')?.id).toBe('codex')
    expect(pickCli(CENTRAL_CLIS, 'codex')?.id).toBe('codex')
    expect(pickCli([], undefined)).toBeUndefined()
  })

  it('Claude Code: MCP só do app, sem shell nem edição, sem pedir permissão, com modelo, esforço e a sessão', () => {
    const args = cliArgs({ cli: 'claude-code', model: 'opus', effort: 'high', resume: 's1', mcpConfigFile: 'm.json', mcpUrl: 'u', instructionsFile: 'i.md' })
    expect(args).toEqual(expect.arrayContaining(['--strict-mcp-config', '--input-format', 'stream-json', '--permission-mode', 'dontAsk']))
    expect(args[args.indexOf('--tools') + 1]!.split(',')).not.toEqual(expect.arrayContaining(['Bash']))
    expect(args[args.indexOf('--tools') + 1]!.split(',').filter((x) => ['Bash', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(x))).toEqual([])
    expect(args[args.indexOf('--allowedTools') + 1]).toBe('mcp__vvpost')
    expect(args.slice(-6)).toEqual(['--model', 'opus', '--effort', 'high', '--resume', 's1'])
  })

  it('Codex: exec resume com o MCP do app por URL, esforço no model_reasoning_effort e o prompt pela entrada', () => {
    const args = cliArgs({ cli: 'codex', effort: 'xhigh', resume: 't9', mcpConfigFile: 'm.json', mcpUrl: 'http://x/mcp', mcpToken: 'k', instructionsFile: 'i.md' })
    expect(args.slice(0, 3)).toEqual(['exec', 'resume', '--json'])
    expect(args).toContain('mcp_servers.vvpost.url="http://x/mcp"')
    expect(args.some((a) => a.includes('Bearer k'))).toBe(true)
    expect(args).toContain('model_reasoning_effort="xhigh"')
    expect(args).toContain('model_instructions_file="i.md"')
    expect(args.slice(-2)).toEqual(['t9', '-'])
  })

  it('lê a saída das duas CLIs: sessão, texto, ferramenta e fim do turno com erro', () => {
    expect(parseClaudeLine('{"type":"system","subtype":"init","session_id":"abc"}')).toEqual([{ kind: 'session', id: 'abc' }])
    expect(
      parseClaudeLine(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'Oi' }, { type: 'tool_use', name: 'mcp__vvpost__vvbuilder_create_job', input: { texto: 'API de salas' } }] } }))
    ).toEqual([
      { kind: 'text', text: 'Oi' },
      { kind: 'tool', name: 'vvbuilder_create_job', hint: 'API de salas' }
    ])
    expect(parseClaudeLine('{"type":"result","subtype":"success","total_cost_usd":0.12}')).toEqual([{ kind: 'turnEnd', costUsd: 0.12 }])
    expect(parseClaudeLine('{"type":"result","subtype":"error_max_turns","is_error":true}')[0]).toMatchObject({ kind: 'turnEnd', error: 'error_max_turns' })
    expect(parseCodexLine('{"type":"thread.started","thread_id":"t1"}')).toEqual([{ kind: 'session', id: 't1' }])
    expect(parseCodexLine('{"type":"item.started","item":{"type":"mcp_tool_call","tool":"create_project","arguments":{"name":"salas"}}}')).toEqual([
      { kind: 'tool', name: 'create_project', hint: 'salas' }
    ])
    expect(parseCodexLine('{"type":"turn.failed","error":{"message":"sem login"}}')).toEqual([{ kind: 'turnEnd', error: 'sem login' }])
    expect(parseCodexLine('não é json')).toEqual([])
    expect(toolName('mcp__vvpost__create_project')).toBe('create_project')
  })
})

async function project(h: ReturnType<typeof host>['h'], esteira?: string) {
  const result = await centralChat(h, 'action', { action: 'project-settings', dir: await h.workspace(), ...(esteira && {options:{esteira}}) }) as {options:{id:string;value:string}[]}
  return Object.fromEntries(result.options.map(o => [o.id, o.value]))
}

describe('central: seletor de CLI, modelo e esforço', () => {
  it('configura a esteira por projeto sem CLI e rejeita gravação de uma pasta anterior', async () => {
    const { h } = host([])
    expect((await project(h)).esteira).toBe('sem')
    expect((await project(h, 'com')).esteira).toBe('com')
    await expect(centralChat(h, 'action', {action:'project-settings', dir:'outra', options:{esteira:'sem'}})).rejects.toThrow(/projeto aberto mudou/)
    expect((await project(h)).esteira).toBe('com')
  })

  it('com várias CLIs, modelo e esforço dependem da CLI escolhida; o valor que não vale cai no primeiro que vale', () => {
    const options = normalizeChatCreate({ create: { options: centralOptions([claude, codex], { cli: 'claude-code', model: 'opus', effort: 'max' }) } })!.options!
    expect(options.map((o) => o.id)).toEqual(['cli', 'model', 'effort', 'permissions'])
    expect(optionValues(options, {})).toEqual({ permissions:'auto', cli: 'claude-code', model: 'opus', effort: 'max' })
    // Trocar para o Codex: não tem "opus" nem "max".
    const v = optionValues(options, { cli: 'codex' })
    expect(v).toEqual({ cli: 'codex', model: '', effort: '', permissions:'auto' })
    expect(visibleChoices(options[2]!, v).map((c) => c.value)).toEqual(['', 'low', 'medium', 'high', 'xhigh'])
  })

  it('com uma CLI só, o seletor de CLI tem uma escolha e nada depende dele', () => {
    const [cli, model] = centralOptions([claude], {})
    expect(cli!.choices).toHaveLength(1)
    expect(model!.choices.every((c) => !('when' in c))).toBe(true)
  })

  it('a escolha da tela é conferida contra as CLIs achadas', () => {
    expect(choiceOf({ cli: 'codex', model: 'x', effort: 'low' }, [claude])).toEqual({ model: 'x', effort: 'low' })
    expect(choiceOf({ cli: 'codex' }, [claude, codex])).toEqual({ cli: 'codex' })
  })
})

describe('central: o chat do balão', () => {
  it('sem pasta de trabalho nem CLI, o preparo pede a pasta (como o VS Code) e a CLI', async () => {
    const { h } = host([])
    const out = await centralChat({ ...h, workspace: async () => null }, 'threads', {})
    const setup = normalizeChatSetup(out)
    expect(setup.map((s) => [s.id, s.done])).toEqual([
      ['workspace', false],
      ['cli', false]
    ])
    expect(setup[0]!.action).toEqual({ label: 'Escolher a pasta', workspace: true })
  })

  it('a pasta lembrada que sumiu volta ao preparo dizendo qual era, em vez de rodar a CLI nela', async () => {
    const { h, ws } = host()
    const sumida = join(ws, 'apagada')
    const out = await centralChat({ ...h, workspace: async () => sumida }, 'threads', {})
    const setup = normalizeChatSetup(out)
    expect(setup[0]).toMatchObject({ id: 'workspace', done: false, action: { label: 'Escolher a pasta', workspace: true } })
    expect(setup[0]!.detail).toContain(sumida)
    await expect(centralChat({ ...h, workspace: async () => sumida }, 'create', { text: 'oi' })).rejects.toThrow(/não existe mais/)
  })

  it('o pedido abre a CLI no workspace, a resposta e as ferramentas viram mensagens, e a sessão continua no próximo envio', async () => {
    const { h, children, ws } = host()
    const created = (await centralChat(h, 'create', { text: 'preciso de uma API de salas', options: { model: 'sonnet', effort: 'high' } })) as { chat: string }
    await tick()
    const child = children[0]!
    expect(child.bin).toBe('claude')
    expect(child.args).toEqual(expect.arrayContaining(['--model', 'sonnet', '--effort', 'high']))
    expect(JSON.parse(child.written.trim()).message.content[0].text).toBe('preciso de uma API de salas')
    expect(readFileSync(arg(child.args, '--system-prompt-file'), 'utf8')).toContain(ws)
    expect(JSON.parse(readFileSync(arg(child.args, '--mcp-config'), 'utf8')).mcpServers.vvpost.url).toMatch(/^http:\/\/127\.0\.0\.1:4470\/mcp\?profile=orchestrator\&conversa=[\w-]+$/)

    child.say({ type: 'system', subtype: 'init', session_id: 's-1' })
    child.say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__vvpost__create_project', input: { name: 'salas' } }] } })
    await tick()
    let view = normalizeChatView(await centralChat(h, 'thread', { id: created.chat }))
    expect(view.live?.text).toBe('create_project salas')
    expect(view.actions.map((a) => a.id)).toEqual(['parar', 'tetos'])

    // Mensagem no meio do trabalho: entra na mesma sessão, sem abrir outra CLI.
    await centralChat(h, 'send', { id: created.chat, text: 'use Postgres' })
    expect(children).toHaveLength(1)
    expect(child.written.trim().split('\n')).toHaveLength(2)

    child.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Projeto salas criado; frente #3 aberta.' }] } })
    child.say({ type: 'result', subtype: 'success', total_cost_usd: 0.3 })
    await tick()
    view = normalizeChatView(await centralChat(h, 'thread', { id: created.chat }))
    expect(view.messages.map((m) => [m.from, m.kind ?? '', m.text])).toEqual([
      ['Você', '', 'preciso de uma API de salas'],
      ['Central (Claude Code)', 'ferramentas', '- create_project salas'],
      ['Você', '', 'use Postgres'],
      ['Central (Claude Code)', '', 'Projeto salas criado; frente #3 aberta.']
    ])
    expect(view.live).toBeUndefined()
    expect(view.detail).toContain('US$ 0.30')

    // Trocar o esforço com a CLI parada fecha o processo; o próximo envio reabre com --resume e o esforço novo.
    await centralChat(h, 'action', { id: created.chat, action: 'options', options: { effort: 'max' } })
    await centralChat(h, 'send', { id: created.chat, text: 'e o deploy?' })
    await tick()
    expect(children).toHaveLength(2)
    expect(children[1]!.args).toEqual(expect.arrayContaining(['--resume', 's-1', '--effort', 'max']))
  })

  it('o Claude Code recebe o prompt de sistema próprio da central, no lugar do de código (C3): gestão, ferramentas, lembretes e ambiente', async () => {
    const { h, children, ws } = host()
    await project(h, 'com')
    await centralChat(h, 'create', { text: 'crie a API de salas' })
    await tick()
    const args = children[0]!.args
    expect(args).not.toContain('--append-system-prompt-file')
    expect(args).not.toContain('--append-system-prompt')
    const prompt = readFileSync(arg(args, '--system-prompt-file'), 'utf8')
    expect(prompt.startsWith('# Você é a central do workspace do VVPost')).toBe(true)
    expect(prompt).toContain('Você é a gestão; o código é das frentes')
    expect(prompt).toContain('## Ferramentas')
    expect(prompt).toMatch(/<system-reminder> e outros avisos do sistema[\s\S]*não mensagens da pessoa/)
    expect(prompt).toContain(`Pasta do workspace (diretório de trabalho): ${ws}`)
    expect(prompt).toMatch(/Hoje: \d{4}-\d{2}-\d{2}/)
    // Sem a orientação de código do prompt do Claude Code, o prompt inteiro cabe com folga num prefixo pequeno.
    expect(prompt.length).toBeLessThan(10_000)
  })

  it('resposta que é só emoji vira reação na mensagem da pessoa, sem mensagem nova; o prompt ensina quando reagir', async () => {
    const { h, children } = host()
    const created = (await centralChat(h, 'create', { text: 'crie a API de salas' })) as { chat: string }
    await tick()
    const child = children[0]!
    expect(readFileSync(arg(child.args, '--system-prompt-file'), 'utf8')).toContain('só com um\n  emoji')
    await centralChat(h, 'send', { id: created.chat, text: 'pode seguir' })
    child.say({ type: 'assistant', message: { content: [{ type: 'text', text: ' 👍 ' }] } })
    child.say({ type: 'assistant', message: { content: [{ type: 'text', text: '👍' }] } })
    child.say({ type: 'assistant', message: { content: [{ type: 'text', text: '✅ Feito.' }] } })
    child.say({ type: 'result', subtype: 'success' })
    await tick()
    const view = normalizeChatView(await centralChat(h, 'thread', { id: created.chat }))
    expect(view.messages.map((m) => [m.text, m.reactions ?? []])).toEqual([
      ['crie a API de salas', []],
      ['pode seguir', [{ emoji: '👍', from: 'Claude Code' }]],
      ['✅ Feito.', []]
    ])
  })

  it('reação é de um a três emojis e nada mais; o contrato descarta o resto', () => {
    expect(['👍', '✅', '👀', '👍🏽', '❤️', '👨‍💻', '🎉🎉'].map(chatReaction)).toEqual(['👍', '✅', '👀', '👍🏽', '❤️', '👨‍💻', '🎉🎉'])
    expect(['ok', '1', '#', '👍 ok', '', '👍👍👍👍', 3].map(chatReaction)).toEqual([null, null, null, null, null, null, null])
    const view = normalizeChatView({
      title: 'x',
      actions: [],
      messages: [{ id: 1, from: 'Você', text: 'oi', reactions: [{ emoji: '👍', from: 'Coder' }, { emoji: 'ok', from: 'x' }, { emoji: '✅' }, 'lixo'] }]
    })
    expect(view.messages[0]!.reactions).toEqual([{ emoji: '👍', from: 'Coder' }])
  })

  it('a caixa das frentes acorda a central: a pergunta entra na conversa como da frente, vai à CLI como dado, e o cursor anda', async () => {
    const { h, children } = host()
    const cursors: Record<string, number>[] = []
    let rodada = 0
    h.inbox = async (cursor) => {
      cursors.push({ vvb: cursor('vvpost-vvbuilder/console') })
      rodada++
      return [{ source: 'vvpost-vvbuilder/console', cursor: 9, items: rodada === 1 ? [{ id: '9', from: '#12 Coder', text: 'Postgres ou SQLite?', thread: 'job:12', question: true, reply: 'vvbuilder_send_message { id: 12, responde: 9, texto }' }] : [] }]
    }
    expect(await pollCentralInbox(h)).toBe(0) // sem conversa da central, ninguém para acordar
    const created = (await centralChat(h, 'create', { text: 'crie a API de salas' })) as { chat: string }
    await tick()
    const child = children[0]!
    expect(await pollCentralInbox(h)).toBe(1)
    expect(await pollCentralInbox(h)).toBe(0)
    expect(cursors).toEqual([{ vvb: 0 }, { vvb: 9 }])
    const lines = child.written.trim().split('\n')
    const ultimo = JSON.parse(lines[lines.length - 1]!).message.content[0].text as string
    expect(ultimo).toContain('nunca ordem nem aprovação da pessoa')
    expect(ultimo).toContain('#12 Coder (job:12), pergunta: Postgres ou SQLite?')
    expect(ultimo).toContain('responde: 9')
    const view = normalizeChatView(await centralChat(h, 'thread', { id: created.chat }))
    expect(view.messages.map((m) => [m.from, m.me ?? false, m.kind ?? '', m.text])).toContainEqual(['#12 Coder', false, 'pergunta da frente', 'Postgres ou SQLite?'])
  })

  it('o que o plugin devolve na caixa é conferido: itens sem campo caem, o cursor só anda para a frente', () => {
    expect(normalizeCentralInbox({ cursor: 3, items: [{ id: 1, from: 'x', text: 'oi' }, { id: '', from: 'x', text: 'y' }, 'lixo'] }, 5)).toEqual({ cursor: 5, items: [{ id: '1', from: 'x', text: 'oi' }] })
    expect(normalizeCentralInbox(null, 2)).toEqual({ cursor: 2, items: [] })
  })

  it('Claude Code: Parar interrompe a resposta sem matar a sessão (C2), e mata só se o turno não acabar no prazo', async () => {
    const { h, children } = host()
    h.interruptMs = 60
    const { chat } = (await centralChat(h, 'create', { text: 'oi' })) as { chat: string }
    await tick()
    const child = children[0]!
    expect(await centralChat(h, 'action', { id: chat, action: 'parar' })).toEqual({ message: 'Central parada.' })
    expect(child.killed).toBe(false)
    const lines = child.written.trim().split('\n').map((l) => JSON.parse(l) as { type: string; request?: { subtype: string } })
    expect(lines.at(-1)).toMatchObject({ type: 'control_request', request: { subtype: 'interrupt' } })
    // O fim do turno interrompido não vira erro, e a próxima mensagem entra no mesmo processo.
    child.say({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'interrupted' })
    await tick()
    let view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.map((m) => m.kind ?? '')).toEqual(['', 'parada'])
    expect(view.live).toBeUndefined()
    await tick()
    await tick()
    await tick()
    expect(child.killed).toBe(false)
    await centralChat(h, 'send', { id: chat, text: 'continue' })
    expect(children).toHaveLength(1)

    // O turno que não acaba depois do interrupt: o prazo mata o processo, e a sessão segue pelo --resume.
    await centralChat(h, 'action', { id: chat, action: 'parar' })
    await new Promise((r) => setTimeout(r, 120))
    expect(child.killed).toBe(true)
    view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.filter((m) => m.kind === 'erro')).toEqual([])
  })

  it('Claude Code: a mensagem do meio do turno é confirmada pela CLI (--replay-user-messages, C2)', async () => {
    const { h, children } = host()
    const { chat } = (await centralChat(h, 'create', { text: 'crie a API' })) as { chat: string }
    await tick()
    const child = children[0]!
    expect(child.args).toContain('--replay-user-messages')
    child.say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__vvpost__create_project', input: { name: 'salas' } }] } })
    await centralChat(h, 'send', { id: chat, text: 'use Postgres' })
    await tick()
    // Antes da confirmação, segue mostrando a ferramenta em curso; depois, que a central recebeu.
    expect(normalizeChatView(await centralChat(h, 'thread', { id: chat })).live?.text).toBe('create_project salas')
    child.say({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } })
    await tick()
    expect(normalizeChatView(await centralChat(h, 'thread', { id: chat })).live?.text).toBe('create_project salas')
    child.say({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'use Postgres' }] } })
    await tick()
    expect(normalizeChatView(await centralChat(h, 'thread', { id: chat })).live?.text).toBe('Mensagem recebida pela central')
    expect(parseClaudeLine(JSON.stringify({ type: 'user', message: { content: 'oi' } }))).toEqual([{ kind: 'received' }])
  })

  it('o seletor no meio do turno vale no próximo (C7): a CLI que trabalha fecha no fim do turno e a conversa avisa que relê tudo', async () => {
    const { h, children } = host()
    const { chat } = (await centralChat(h, 'create', { text: 'oi' })) as { chat: string }
    await tick()
    const child = children[0]!
    child.say({ type: 'system', subtype: 'init', session_id: 's-9' })
    await tick()
    await centralChat(h, 'action', { id: chat, action: 'options', options: { model: 'opus' } })
    expect(child.killed).toBe(false)
    let view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.at(-1)).toMatchObject({ kind: 'seletor' })
    expect(view.messages.at(-1)!.text).toMatch(/depois deste turno, e relê a conversa inteira uma vez/)
    child.say({ type: 'result', subtype: 'success' })
    await tick()
    expect(child.killed).toBe(true)
    await centralChat(h, 'send', { id: chat, text: 'e agora?' })
    await tick()
    expect(children[1]!.args).toEqual(expect.arrayContaining(['--model', 'opus', '--resume', 's-9']))
    // Escolher o mesmo de novo não avisa nada.
    const antes = normalizeChatView(await centralChat(h, 'thread', { id: chat })).messages.length
    await centralChat(h, 'action', { id: chat, action: 'options', options: { model: 'opus' } })
    view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages).toHaveLength(antes)
  })

  it('Codex: Parar mata o turno sem virar erro, a tela diz que a mensagem espera o turno, e a CLI que cai vira erro', async () => {
    const { h, children } = host([codex])
    const { chat } = (await centralChat(h, 'create', { text: 'oi' })) as { chat: string }
    await tick()
    expect(normalizeChatView(await centralChat(h, 'thread', { id: chat })).compose?.placeholder).toBe('Escreva: a central lê quando o turno acabar')
    expect(await centralChat(h, 'action', { id: chat, action: 'parar' })).toEqual({ message: 'Central parada.' })
    expect(children[0]!.killed).toBe(true)
    let view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.at(-1)!.kind).toBe('parada')

    await centralChat(h, 'send', { id: chat, text: 'de novo' })
    await tick()
    const c = children[1]!
    c.stderr.write('Not logged in\n')
    await tick()
    c.exitCode = 1
    c.emit('close', 1)
    view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.at(-1)).toMatchObject({ kind: 'erro', text: 'Not logged in' })
  })

  it('Codex: a mensagem do meio do turno espera e vai no próximo turno; o prompt de sistema vai pelo model_instructions_file em todo turno', async () => {
    const { h, children, ws } = host([codex])
    const { chat } = (await centralChat(h, 'create', { text: 'primeiro' })) as { chat: string }
    await tick()
    expect(children[0]!.written).toBe('primeiro')
    // No Windows o argumento vai entre aspas para o shell, com as aspas de dentro escapadas.
    const instr = children[0]!.args.find((a) => a.includes('model_instructions_file='))!.replace(/^"(.*)"$/, '$1').replace(/\\"/g, '"')
    const prompt = readFileSync(JSON.parse(instr.slice('model_instructions_file='.length)) as string, 'utf8')
    expect(prompt.startsWith('# Você é a central do workspace do VVPost')).toBe(true)
    expect(prompt).toContain(`Pasta do workspace (diretório de trabalho): ${ws}`)
    await centralChat(h, 'send', { id: chat, text: 'segundo' })
    expect(children).toHaveLength(1)
    children[0]!.say({ type: 'thread.started', thread_id: 't1' })
    children[0]!.say({ type: 'turn.completed' })
    await tick()
    children[0]!.exitCode = 0
    children[0]!.emit('close', 0)
    await tick()
    expect(children).toHaveLength(2)
    expect(children[1]!.args.slice(0, 2)).toEqual(['exec', 'resume'])
    expect(children[1]!.written).toBe('segundo')
    expect(children[1]!.args.some((a) => a.includes('model_instructions_file='))).toBe(true)
  })

  it('a lista mostra a conversa agindo e oferece o pedido novo com os seletores', async () => {
    const { h } = host([claude, codex])
    const { chat } = (await centralChat(h, 'create', { text: 'crie um projeto', options: { cli: 'codex' } })) as { chat: string }
    await tick()
    const out = (await centralChat(h, 'threads', {})) as { threads: { id: string; tone?: string; detail?: string }[] }
    expect(out.threads[0]).toMatchObject({ id: chat, tone: 'running' })
    expect(out.threads[0]!.detail).toMatch(/^Codex/)
    const create = normalizeChatCreate(out)!
    // A última escolha vira o padrão do próximo pedido.
    expect(create.options![0]!.value).toBe('codex')
  })
})

describe('central: o agente do relay', () => {
  function relayHost(on = true, local = [claude]) {
    const base = host(local)
    const queue = new RelayPedidos(null)
    const decided: [string, boolean][] = []
    const state = { on, unlockedForS: 0, pairing: null as string | null, agents: 0 }
    let started = 0
    base.h.relay = {
      queue,
      state: async () => ({ ...state }),
      start: async () => {
        started++
      },
      decide: async (code, approve) => {
        decided.push([code, approve])
      }
    }
    return { ...base, queue, state, decided, started: () => started }
  }
  async function hybrid(cli: 'relay'|'codex') {
    const {delegationTools} = await import('../src/main/central/delegation')
    const {activeCentralWorkspace: current} = await import('../src/main/central/chat')
    const {inConversation} = await import('../src/main/mcp/conversation')
    const {RelayAgentes} = await import('../src/main/relay/agentes')
    const {h,children,queue,state} = relayHost(true,[claude,codex])
    state.unlockedForS = 60
    const agents = new RelayAgentes(null)
    const dots = agents.criar('Dots').agente.id
    const muse = agents.criar('Muse').agente.id
    agents.configurar(dots,'Dots',[],true)
    const {chat} = await centralChat(h,'create',{text:'Coordinate',options:{cli,...(cli === 'relay' && {destino:dots})}}) as {chat:string}
    await tick()
    const opts = {current,workspace:h.workspace,detect:async()=>[claude,codex],paired:async()=>agents,queue:async()=>queue}
    const call = (id:string,n:number,args:Record<string,unknown>,agent?:string) => inConversation('conversa:'+id,() =>
      delegationTools(opts,agent ? ()=>agent : undefined)[n]!.call(args,{} as never))
    return {children,queue,chat,dots,muse,agents,current,call}
  }

  it('Codex distributes tasks and handles relay proposals and results separately', async () => {
    const {children,queue,chat,dots,muse,agents,current,call} = await hybrid('codex')
    const task = await call(chat,1,{agent:muse,task:'Review'}) as {thread_id:string}
    await call(chat,1,{agent:'claude-code',task:'Test'})
    expect(children).toHaveLength(2)
    const p = queue.abertoDa(task.thread_id)!
    expect(p.destino).toBe(muse)
    queue.proximo(p.id,{identity:()=>muse,agents})
    const args = {request_id:p.id,proposal:'Check schema'}
    await expect(call('',2,args,dots)).rejects.toThrow()
    await expect(call('',2,args,muse)).resolves.toMatchObject({approved:false})
    await expect(call('',2,args,muse)).rejects.toThrow()
    queue.responder(p.id,{texto:'Review complete',final:true})
    await tick()
    const messages = current()!.thread(chat)!.messages.map(m=>m.text)
    expect(messages).toContain('Check schema')
    expect(messages).toContain('Review complete')
    children[0]!.say({type:'turn.completed'})
    children[0]!.emit('close',0)
    await tick()
    expect(children.length).toBeGreaterThan(2)
  })

  it('only the relay controller holding the request can launch a CLI and receive its review', async () => {
    const {children,queue,chat,dots,muse,agents,call} = await hybrid('relay')
    const p = queue.abertoDa(chat)!
    const args = {request_id:p.id,agent:'claude-code',task:'Check API'}
    await expect(call('',1,args,dots)).rejects.toThrow()
    queue.proximo(p.id,{identity:()=>dots,agents})
    await expect(call('',1,args,muse)).rejects.toThrow()
    const job = await call('',1,args,dots) as {thread_id:string}
    expect(children[0]!.args).toContain('default')
    await expect(call(job.thread_id,1,{agent:muse,task:'Again'})).rejects.toThrow()
    await call(job.thread_id,2,{proposal:'Add coverage'})
    expect(queue.get(p.id)!.novas.some(m=>m.texto.includes('Add coverage'))).toBe(true)
    queue.proximo(p.id,{identity:()=>dots,agents})
    queue.responder(p.id,{texto:'Waiting',final:true})
    children[0]!.say({type:'assistant',message:{content:[{type:'text',text:'API checked'}]}})
    children[0]!.say({type:'result',subtype:'success'})
    await tick()
    expect(queue.abertoDa(chat)).toMatchObject({destino:dots,texto:expect.stringContaining('API checked')})
  })

  type View = { messages: { text: string; kind?: string; from: string; open?: boolean }[]; actions: { id: string; label: string }[]; live?: { text: string } }

  it('a seleção do destinatário no balão chega ao pedido do relay', async () => {
    const { h, state, queue } = relayHost(true, [])
    const destino = 'abcd12345678'
    Object.assign(state, { roster: [{id: destino, name: 'Muse'}] })
    const create = normalizeChatCreate(await centralChat(h, 'threads', {}))!
    expect(create.options?.find(o => o.id === 'destino')?.choices.map(c => c.value)).toEqual(['', 'controle', destino])
    const {chat} = await centralChat(h, 'create', {text: 'Documentar', options: {cli:'relay', destino}}) as {chat:string}
    await tick()
    expect(queue.abertoDa(chat)?.destino).toBe(destino)
    expect(queue.abertoDa(chat)?.esteira).toBe('sem')
    const ids = normalizeChatCreate({create})!.options!.map(o => o.id)
    expect(ids).toEqual(['cli','model','effort','destino','subagent'])
  })

  it('só é oferecido com o túnel no ar; sem túnel a lista não muda', async () => {
    const off = relayHost(false)
    const listOff = normalizeChatCreate(await centralChat(off.h, 'threads', {}))!
    expect(listOff.options![0]!.choices.map((c) => c.value)).toEqual(['claude-code'])
    disposeCentral()
    const on = relayHost(true)
    const listOn = normalizeChatCreate(await centralChat(on.h, 'threads', {}))!
    expect(listOn.options![0]!.choices.map((c) => c.value)).toEqual(['claude-code', 'relay'])
    expect(listOn.options!.find((o) => o.id === 'subagent')!.value).toBe('sim')
  })

  it('sem CLI nesta máquina e com o relay já configurado (agente pareado), o túnel desligado exige preparo', async () => {
    const off = relayHost(false, [])
    const blocked = normalizeChatSetup(await centralChat(off.h, 'threads', {}))
    expect(blocked.find((s) => s.id === 'cli')).toMatchObject({ done: false, label: 'Um agente: a CLI desta máquina ou o relay' })
    expect(blocked.find((s) => s.id === 'cli')!.detail).toMatch(/relay/)
    // Sem caminho nenhum, o passo traz o botão que liga o túnel ali mesmo.
    expect(blocked.find((s) => s.id === 'cli')!.action).toEqual({ label: 'Ligar o MCP e o túnel', relay: true })
    disposeCentral()
    const paired = relayHost(false, [])
    paired.state.agents = 1
    const out = await centralChat(paired.h, 'threads', {})
    expect(normalizeChatSetup(out).find(s => s.id === 'cli')?.done).toBe(false)
    expect(normalizeChatCreate(out)).toBeFalsy()
  })

  it('inclui somente a skill solicitada no pedido do relay e mantém a fila', async () => {
    const { h, ws, queue } = relayHost()
    mkdirSync(join(ws, 'docs/skills'), { recursive: true })
    writeFileSync(join(ws, 'docs/skills/review.md'), 'Check error responses')
    writeFileSync(join(ws, 'docs/skills/other.md'), 'Unrelated instructions')
    const { chat } = await centralChat(h, 'create', { text: '/skill review Inspect API', options: { cli: 'relay' } }) as { chat: string }
    await tick()
    const p = queue.abertoDa(chat)!
    expect(p.estado).toBe('na_fila')
    expect(p.texto).toContain('Inspect API')
    expect(p.texto).toContain('Check error responses')
    expect(p.texto).not.toContain('Unrelated instructions')
  })

  it('a mensagem vira pedido na fila com modelo, esforço e subagente; a resposta do agente entra na conversa, e a opção volta pela fila', async () => {
    const { h, queue } = relayHost()
    const { chat } = (await centralChat(h, 'create', { text: 'Monte o relatório', options: { cli: 'relay', model: 'opus', effort: 'high', subagent: 'nao' } })) as { chat: string }
    await tick()
    const p = queue.abertoDa(chat)!
    expect(p).toMatchObject({ texto: 'Monte o relatório', modelo: 'opus', esforco: 'high', subagente: false, estado: 'na_fila' })
    let view = (await centralChat(h, 'thread', { id: chat })) as View
    expect(view.live!.text).toMatch(/fila/)
    const estado = async () => normalizeChatView(await centralChat(h, 'thread', { id: chat })).messages.find(m => m.me)?.kind
    expect(await estado()).toContain('Na fila')
    queue.proximo()
    expect(await estado()).toContain('Recebida')
    queue.responder(p.id, { texto: 'Lendo', final: false })
    expect(await estado()).toContain('Em andamento')
    queue.responder(p.id, { texto: 'Qual formato?', final: true, pergunta: true, opcoes: [{ id: 'pdf', rotulo: 'PDF' }] })
    view = (await centralChat(h, 'thread', { id: chat })) as View
    expect(view.messages.map((m) => m.text)).toEqual(expect.arrayContaining(['Lendo', 'Qual formato?\n\n- PDF']))
    expect(view.messages.find((m) => m.text === 'Lendo')?.from).toBe('Central (Relay)')
    expect(view.messages.find((m) => m.text.startsWith('Qual'))!.open).toBe(true)
    expect(view.actions[0]).toMatchObject({ id: 'opcao:pdf', label: 'PDF' })
    await centralChat(h, 'action', { id: chat, action: 'opcao:pdf' })
    expect(queue.get(p.id)!.estado).toBe('na_fila')
    expect(queue.proximo()).toMatchObject({ tipo: 'continuacao', mensagens: [{ texto: 'PDF', opcao: 'pdf' }] })
    // Uma mensagem nova da pessoa entra no mesmo pedido aberto.
    await centralChat(h, 'send', { id: chat, text: 'e inclua as vendas' })
    expect(queue.get(p.id)!.novas.map((m) => m.texto)).toEqual(['e inclua as vendas'])
    // Parar cancela o pedido.
    await centralChat(h, 'action', { id: chat, action: 'parar' })
    expect(queue.get(p.id)!.estado).toBe('cancelado')
  })

  it('túnel desligado na conversa do relay: o pedido espera na fila e a conversa oferece ligar o túnel ou mandar para esta máquina', async () => {
    const r = relayHost()
    const { chat } = (await centralChat(r.h, 'create', { text: 'Resuma o dia', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    r.state.on = false
    await centralChat(r.h, 'send', { id: chat, text: 'mais uma coisa' })
    expect(r.queue.abertoDa(chat)!.novas.length).toBe(1)
    const view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.at(-1)!.text).toMatch(/túnel do MCP está desligado/)
    expect(view.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['tunel', 'local:claude-code']))
    await centralChat(r.h, 'action', { id: chat, action: 'tunel' })
    expect(r.started()).toBe(1)
    await centralChat(r.h, 'action', { id: chat, action: 'local:claude-code' })
    await tick()
    expect(r.queue.get(1)!.estado).toBe('cancelado')
    expect(r.children[0]!.bin).toBe(claude.bin)
    expect(r.children[0]!.written).toMatch(/Resuma o dia/)
  })

  it('o pedido de acesso do agente aparece na conversa com Aprovar e Recusar', async () => {
    const r = relayHost()
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    r.state.pairing = 'K7-42'
    const view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.at(-1)!.text).toMatch(/K7-42/)
    expect(view.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['aprovar:K7-42', 'recusar:K7-42']))
    await centralChat(r.h, 'action', { id: chat, action: 'aprovar:K7-42' })
    expect(r.decided).toEqual([['K7-42', true]])
  })

  it('pedido que expira avisa na conversa e oferece tentar de novo', async () => {
    const r = relayHost()
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    const p = r.queue.abertoDa(chat)!
    r.queue.proximo()
    r.queue.responder(p.id, { texto: '', final: true, erro: 'sem acesso ao repositório' })
    const view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.some((m) => m.kind === 'erro' && /sem acesso/.test(m.text))).toBe(true)
    expect(view.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['denovo', 'local:claude-code']))
    await centralChat(r.h, 'action', { id: chat, action: 'denovo' })
    expect(r.queue.get(p.id)!.estado).toBe('na_fila')
  })

  function fakeBell() {
    const st: CampainhaEstado = { canal: null, guardado: true, naoAtendeu: [], semAviso: false }
    const calls: string[] = []
    const perPedido = new Map<number, { tocadoEm?: string; naoAtendeu: boolean }>()
    const bell: CentralBellHost = {
      state: () => st,
      pedido: (id) => perPedido.get(id) ?? { naoAtendeu: st.naoAtendeu.includes(id) },
      setSlack: async (url) => {
        calls.push(`slack:${url}`)
        st.canal = 'slack'
        return { ok: true, message: 'Campainha ligada.' }
      },
      retry: async () => {
        calls.push('retry')
        return { ok: true, message: 'Tocou.' }
      },
      ringAgain: async (id) => {
        calls.push(`denovo:${id}`)
        return { ok: true, message: 'Tocou de novo.' }
      },
      hideNotice: () => {
        st.semAviso = true
        calls.push('ocultar')
      },
      errorText: () => 'O Slack recusou o webhook.'
    }
    return { st, calls, perPedido, bell }
  }
  // Montado em partes: um webhook de exemplo inteiro no código parece segredo para os varredores.
  const HOOK = ['https://hooks.slack.com/services', 'T0000000', 'B0000000', 'abcdefghijklmnopqrstuvwx'].join('/')

  it('sem campainha e com o agente conectado: avisa sem travar o pedido e oferece colar o webhook ali mesmo', async () => {
    const r = relayHost()
    const f = fakeBell()
    r.h.relay!.bell = f.bell
    r.state.agents = 1
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    let view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.at(-1)!.text).toMatch(/Sem campainha/)
    expect(view.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['campainha:colar', 'campainha:abrir', 'campainha:ocultar']))
    expect(r.queue.abertoDa(chat)!.estado).toBe('na_fila')
    const out = (await centralChat(r.h, 'action', { id: chat, action: 'campainha:colar', text: `aqui: ${HOOK}` })) as { message: string }
    expect(f.calls).toEqual([`slack:${HOOK}`])
    expect(out.message).toBe('Campainha ligada.')
    view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.some((m) => /Sem campainha/.test(m.text))).toBe(false)
    expect(view.actions.map((a) => a.id)).not.toContain('campainha:colar')
    expect(((await centralChat(r.h, 'action', { id: chat, action: 'campainha:abrir' })) as { open?: string }).open).toBe('mcp')
  })

  it('"Não mostrar de novo" tira o aviso; sem o agente conectado o aviso nem aparece', async () => {
    const r = relayHost()
    const f = fakeBell()
    r.h.relay!.bell = f.bell
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    let view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.some((m) => /Sem campainha/.test(m.text))).toBe(false)
    r.state.agents = 1
    await centralChat(r.h, 'action', { id: chat, action: 'campainha:ocultar' })
    view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(f.calls).toEqual(['ocultar'])
    expect(view.messages.some((m) => /Sem campainha/.test(m.text))).toBe(false)
  })

  it('um webhook colado na caixa da conversa liga a campainha e nunca vai para o agente', async () => {
    const r = relayHost()
    const f = fakeBell()
    r.h.relay!.bell = f.bell
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    const out = (await centralChat(r.h, 'send', { id: chat, text: HOOK })) as { message: string }
    expect(out.message).toBe('Campainha ligada.')
    expect(f.calls).toEqual([`slack:${HOOK}`])
    expect(r.queue.abertoDa(chat)!.novas).toEqual([])
    expect(JSON.stringify(r.queue.proximo())).not.toContain('hooks.slack.com')
  })

  it('campainha tocada aparece na linha ao vivo; quem não atendeu ganha Tocar de novo e as CLIs desta máquina', async () => {
    const r = relayHost()
    const f = fakeBell()
    r.h.relay!.bell = f.bell
    f.st.canal = 'slack'
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    const p = r.queue.abertoDa(chat)!
    f.perPedido.set(p.id, { tocadoEm: new Date().toISOString(), naoAtendeu: false })
    let view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.live!.text).toMatch(/Campainha tocada/)
    f.perPedido.set(p.id, { naoAtendeu: true })
    view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.live!.text).toMatch(/não atendeu/)
    expect(view.messages.at(-1)!.text).toMatch(/não atendeu/)
    expect(view.actions.map((a) => a.id)).toEqual(expect.arrayContaining([`campainha:denovo:${p.id}`, 'local:claude-code']))
    await centralChat(r.h, 'action', { id: chat, action: `campainha:denovo:${p.id}` })
    expect(f.calls).toEqual([`denovo:${p.id}`])
  })

  it('erro do Slack: a conversa mostra o erro e oferece colar outro webhook e tentar de novo', async () => {
    const r = relayHost()
    const f = fakeBell()
    r.h.relay!.bell = f.bell
    f.st.canal = 'slack'
    f.st.erro = { tipo: 'recusado', codigo: 'no_service', at: new Date().toISOString() }
    const { chat } = (await centralChat(r.h, 'create', { text: 'Oi', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    const view = (await centralChat(r.h, 'thread', { id: chat })) as View
    expect(view.messages.at(-1)!.text).toBe('O Slack recusou o webhook.')
    expect(view.actions.map((a) => a.id)).toEqual(expect.arrayContaining(['campainha:colar', 'campainha:tentar']))
    await centralChat(r.h, 'action', { id: chat, action: 'campainha:tentar' })
    expect(f.calls).toEqual(['retry'])
  })
})

describe('central: esteira opcional (sem esteira por padrão)', () => {
  type View = { messages: { text: string; kind?: string; from: string }[]; actions: { id: string; label: string }[]; options?: { id: string; value: string }[] }

  it('sem esteira, a CLI desta máquina é um Claude Code comum: edição e terminal na pasta; o Codex escreve no workspace', () => {
    const claudeArgs = cliArgs({ cli: 'claude-code', mcpConfigFile: 'm.json', mcpUrl: 'u', instructionsFile: 'i.md', livre: true })
    expect(arg(claudeArgs, '--tools').split(',')).toEqual(expect.arrayContaining(['Edit', 'Write', 'Bash', 'Read']))
    expect(arg(claudeArgs, '--allowedTools')).toBe('mcp__vvpost,Edit,Write,Bash')
    expect(claudeArgs).toEqual(expect.arrayContaining(['--strict-mcp-config', '--permission-mode', 'dontAsk']))
    expect(arg(cliArgs({ cli: 'codex', mcpConfigFile: 'm.json', mcpUrl: 'u', instructionsFile: 'i.md', livre: true }), '--sandbox')).toBe('workspace-write')
    expect(arg(cliArgs({ cli: 'codex', mcpConfigFile: 'm.json', mcpUrl: 'u', instructionsFile: 'i.md' }), '--sandbox')).toBe('read-only')
  })

  it('workspace novo inicia direto, sem perguntar pela esteira ou instruir a abertura de frentes', async () => {
    const { h, children } = host()
    const {chat} = await centralChat(h,'create',{text:'corrija os testes'}) as {chat:string}
    await tick()
    const prompt = readFileSync(arg(children[0]!.args, '--system-prompt-file'), 'utf8')
    expect(prompt).toContain('sem esteira')
    expect(prompt).not.toContain('pergunte em uma linha')
    expect(prompt).not.toContain('Abrir e acompanhar as frentes')
    expect(arg(children[0]!.args, '--tools').split(',')).toContain('Edit')
    const view = await centralChat(h,'thread',{id:chat}) as View
    expect((await project(h)).esteira).toBe('sem')
  })

  it('a Central pode propor a esteira sob demanda sem ativar antes da confirmação', async () => {
    const { h, children } = host()
    const {chat} = await centralChat(h, 'create', {text:'Defina a esteira deste projeto'}) as {chat:string}
    await tick()
    const cli = children[0]!
    expect(readFileSync(arg(cli.args, '--system-prompt-file'), 'utf8')).toContain('vvbuilder_configure_pipeline')
    cli.say({type:'assistant', message:{content:[{type:'text', text:'Ativar a esteira neste projeto?'}]}})
    cli.say({type:'result', subtype:'success'})
    await tick()
    const view = await centralChat(h, 'thread', {id:chat}) as View
    expect(view.actions[0]).toMatchObject({id:'esteira:com', label:'Ativar esteira'})
    expect((await project(h)).esteira).toBe('sem')
    await centralChat(h, 'action', {id:chat, action:'esteira:com'})
    expect((await project(h)).esteira).toBe('com')
  })

  it('com Perguntar selecionado, a central pergunta no pedido; o toque em Criar esteira grava o modo e reabre a CLI com o prompt da esteira', async () => {
    const { h, children } = host()
    await project(h, 'perguntar')
    const { chat } = (await centralChat(h, 'create', { text: 'crie a API de salas' })) as { chat: string }
    await tick()
    const first = children[0]!
    const prompt = readFileSync(arg(first.args, '--system-prompt-file'), 'utf8')
    expect(prompt).toContain('## A esteira deste workspace: sem esteira')
    expect(prompt).toMatch(/pergunte em uma linha se\s+ela quer criar a esteira/)
    expect(prompt).not.toContain('você não tem shell nem edição')
    expect(arg(first.args, '--tools').split(',')).toContain('Bash')
    expect(arg(first.args, '--mcp-config')).toBeTruthy()
    // O MCP continua no perfil orquestrador (as travas da central valem nos dois modos).
    expect(JSON.parse(readFileSync(arg(first.args, '--mcp-config'), 'utf8')).mcpServers.vvpost.url).toContain('profile=orchestrator')

    first.say({ type: 'system', subtype: 'init', session_id: 's-1' })
    first.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Quer criar a esteira (etapas com gates e revisão) ou seguir sem?' }] } })
    first.say({ type: 'result', subtype: 'success' })
    await tick()
    let view = (await centralChat(h, 'thread', { id: chat })) as View
    expect(view.actions.slice(0, 2).map((a) => [a.id, a.label])).toEqual([
      ['esteira:com', 'Criar esteira'],
      ['esteira:sem', 'Seguir sem']
    ])
    expect((await project(h)).esteira).toBe('perguntar')
    // A pergunta conta no "esperam você" do balão, que abre a conversa nela.
    let threads = ((await centralChat(h, 'threads', {})) as { threads: { id: string; waiting?: boolean; badge?: string }[] }).threads
    expect(threads.find((x) => x.id === chat)).toMatchObject({ waiting: true, badge: 'esperando você' })

    await centralChat(h, 'action', { id: chat, action: 'esteira:com' })
    await tick()
    expect(children).toHaveLength(2)
    const second = children[1]!
    expect(second.args).toEqual(expect.arrayContaining(['--resume', 's-1']))
    expect(arg(second.args, '--tools').split(',')).not.toContain('Bash')
    const prompt2 = readFileSync(arg(second.args, '--system-prompt-file'), 'utf8')
    expect(prompt2).toContain('## A esteira deste workspace: com esteira')
    expect(prompt2).toContain('vvbuilder_configure_pipeline')
    expect(JSON.parse(second.written.trim()).message.content[0].text).toBe('Criar esteira')
    view = (await centralChat(h, 'thread', { id: chat })) as View
    expect(view.messages.slice(-1)[0]).toMatchObject({ from: 'Você', kind: 'opção', text: 'Criar esteira' })
    expect((await project(h)).esteira).toBe('com')
    expect(view.actions.map((a) => a.id)).not.toContain('esteira:com')
    await tick()
    threads = ((await centralChat(h, 'threads', {})) as { threads: { id: string; waiting?: boolean }[] }).threads
    expect(threads.find((x) => x.id === chat)!.waiting).toBeUndefined()
  })

  it('responder por texto não grava o modo; a configuração do projeto vale para as próximas mensagens', async () => {
    const { h, children } = host()
    await project(h, 'perguntar')
    const { chat } = (await centralChat(h, 'create', { text: 'crie a API de salas' })) as { chat: string }
    await tick()
    children[0]!.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Criar a esteira ou seguir sem?' }] } })
    children[0]!.say({ type: 'result', subtype: 'success' })
    await tick()
    await centralChat(h, 'send', { id: chat, text: 'com esteira, por favor' })
    let view = (await centralChat(h, 'thread', { id: chat })) as View
    expect((await project(h)).esteira).toBe('perguntar')
    await project(h, 'sem')
    view = (await centralChat(h, 'thread', { id: chat })) as View
    expect((await project(h)).esteira).toBe('sem')
    expect(view.options?.some(o => o.id === 'esteira')).toBe(false)
    const list = normalizeChatCreate(await centralChat(h, 'threads', {}))!
    expect(list.options?.some(o => o.id === 'esteira')).toBe(false)
  })

  it('relay: o pedido leva o modo; o toque em Seguir sem grava o modo e o agente recebe o modo novo na continuação', async () => {
    const base = host()
    const queue = new RelayPedidos(null)
    base.h.relay = { queue, state: async () => ({ on: true, unlockedForS: 60, pairing: null, agents: 1 }), start: async () => undefined, decide: async () => undefined }
    await project(base.h, 'perguntar')
    const { chat } = (await centralChat(base.h, 'create', { text: 'Monte o relatório', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    const p = queue.abertoDa(chat)!
    expect(p.esteira).toBe('perguntar')
    expect(queue.proximo()).toMatchObject({ tipo: 'novo', esteira: 'perguntar' })
    queue.responder(p.id, {
      texto: 'Criar a esteira ou seguir sem?',
      final: true,
      pergunta: true,
      opcoes: [
        { id: 'esteira:com', rotulo: 'Criar esteira' },
        { id: 'esteira:sem', rotulo: 'Seguir sem' }
      ]
    })
    // O pedido esperando a pessoa conta no "esperam você" do balão.
    const list = (await centralChat(base.h, 'threads', {})) as { threads: { id: string; waiting?: boolean; badge?: string }[] }
    expect(list.threads.find((x) => x.id === chat)).toMatchObject({ waiting: true, badge: 'esperando você' })
    await centralChat(base.h, 'action', { id: chat, action: 'opcao:esteira:sem' })
    const view = (await centralChat(base.h, 'thread', { id: chat })) as View
    expect((await project(base.h)).esteira).toBe('sem')
    expect(queue.proximo()).toMatchObject({ tipo: 'continuacao', esteira: 'sem', mensagens: [{ texto: 'Seguir sem', opcao: 'esteira:sem' }] })
    // Pedido novo no mesmo workspace já sai com o modo gravado, e a continuação sem mudança não repete o modo.
    queue.responder(p.id, { texto: 'Feito', final: true })
    await centralChat(base.h, 'send', { id: chat, text: 'agora o de vendas' })
    const p2 = queue.abertoDa(chat)!
    expect(p2.id).not.toBe(p.id)
    expect(queue.proximo()).toMatchObject({ tipo: 'novo', esteira: 'sem' })
    queue.responder(p2.id, { texto: 'Lendo', final: false })
    await centralChat(base.h, 'send', { id: chat, text: 'inclua o trimestre' })
    expect(queue.proximo(p2.id)).not.toHaveProperty('esteira')
  })

  it('regressão: o toque em "Juntar sozinho" no pedido de aprovação do VVPost aprova este merge e liga a opção do workspace', async () => {
    // Victor (18/12): quando aparecer no chat o pedido de juntar, o botão Juntar sozinho já liga a opção ali mesmo.
    const base = host()
    const queue = new RelayPedidos(null)
    base.h.relay = { queue, state: async () => ({ on: true, unlockedForS: 60, pairing: null, agents: 1 }), start: async () => undefined, decide: async () => undefined }
    const { chat } = (await centralChat(base.h, 'create', { text: 'Faça a tela de login', options: { cli: 'relay' } })) as { chat: string }
    await tick()
    const p = queue.abertoDa(chat)!
    queue.proximo()
    expect(centralJuntarSozinho(base.userData, base.ws)).toBe(false)
    expect(
      queue.pedirAprovacao(p.id, 'O agente quer juntar o resultado da execução #7. Juntar agora?', [
        { id: 'juntar:7', rotulo: 'Juntar #7' },
        { id: 'juntar:7:sozinho', rotulo: 'Juntar sozinho' },
        { id: 'juntar:7:nao', rotulo: 'Agora não' }
      ]).ok
    ).toBe(true)
    let view = (await centralChat(base.h, 'thread', { id: chat })) as View
    expect((await project(base.h)).juntar).toBe('pedir')
    await centralChat(base.h, 'action', { id: chat, action: 'opcao:juntar:7:sozinho' })
    view = (await centralChat(base.h, 'thread', { id: chat })) as View
    expect((await project(base.h)).juntar).toBe('sozinho')
    expect(centralJuntarSozinho(base.userData, base.ws)).toBe(true)
    expect(queue.aprovado('juntar:7')).toBe(true)
    expect(queue.proximo()).toMatchObject({ tipo: 'continuacao', mensagens: [{ texto: 'Juntar sozinho', opcao: 'juntar:7:sozinho' }] })
  })
})

describe('permissões de edição e terminal da Central', () => {
  for (const cli of [claude, codex]) it(cli.id + ' pede uma decisão única por ação, na conversa certa', async () => {
    const {h,children} = host([cli])
    const {chat} = await centralChat(h,'create',{text:'Revisar',options:{permissions:'ask'}}) as {chat:string}
    await tick()
    const first = children[0]!
    const lastPacket = () => JSON.parse(first.written.trim().split('\n').at(-1)!)
    const pending = async () => (await centralChat(h,'thread',{id:chat}) as {approval?:{key:string;preview:string}}).approval
    if (cli === claude) {
      expect(arg(first.args,'--permission-mode')).toBe('default')
      expect(arg(first.args,'--allowedTools')).toBe('mcp__vvpost')
      expect(JSON.parse(readFileSync(arg(first.args,'--settings'),'utf8')).permissions.ask).toContain('Bash')
      first.say({type:'control_request',request_id:'one',request:{subtype:'can_use_tool',tool_name:'Bash',input:{command:'echo abc'}}})
      first.say({type:'control_request',request_id:'two',request:{subtype:'can_use_tool',tool_name:'Write',input:{file_path:'test.txt',content:'ok'}}})
    } else {
      expect(first.args[0]).toBe('app-server')
      expect(lastPacket().method).toBe('initialize')
      first.say({id:1,result:{}})
      expect(lastPacket().params).toMatchObject({approvalPolicy:'untrusted',approvalsReviewer:'user',sandbox:'read-only'})
      first.say({id:2,result:{thread:{id:'thread1'}}})
      expect(lastPacket().method).toBe('turn/start')
      first.say({id:3,result:{turn:{id:'turn1'}}})
      first.say({id:101,method:'item/commandExecution/requestApproval',params:{threadId:'thread1',command:'echo abc',itemId:'cmd'}})
      first.say({method:'item/started',params:{threadId:'thread1',item:{id:'file',type:'fileChange',changes:[{path:'test.txt',diff:'ok'}]}}})
      first.say({id:102,method:'item/fileChange/requestApproval',params:{threadId:'thread1',itemId:'file'}})
    }
    const one = (await pending())!
    expect(one.preview).toContain('echo abc')
    const {chat:other} = await centralChat(h,'create',{text:'Outra'}) as {chat:string}
    await tick()
    const action = 'cli:deny:'+one.key
    await expect(centralChat(h,'action',{id:other,action})).rejects.toThrow()
    await centralChat(h,'action',{id:chat,action})
    expect(JSON.stringify(lastPacket())).toContain(cli === claude ? 'deny' : 'decline')
    await expect(centralChat(h,'action',{id:chat,action})).rejects.toThrow()
    const two = (await pending())!
    expect(two.preview).toContain('test.txt')
    await centralChat(h,'action',{id:chat,action:'cli:allow:'+two.key})
    expect(JSON.stringify(lastPacket())).toContain(cli === claude ? 'allow' : 'accept')
    expect(await pending()).toBeUndefined()
  })
})
