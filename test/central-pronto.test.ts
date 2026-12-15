import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeChatView } from '@vvpost/core/plugins/pages'
import { centralChat, disposeCentral, type CentralHost } from '../src/main/central/chat'
import { CENTRAL_CLIS } from '../src/main/central/clis'
import { claudeGoalEvaluator, goalArgs, goalPrompt, goalSaid, goalTranscript, parseGoalVerdict, type GoalEvaluator, type GoalInput } from '../src/main/central/goal'

/** O pronto do pedido e o avaliador independente (aprendizados do Claude Code, C9). */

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
let dirs: string[] = []
afterEach(() => {
  disposeCentral()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

function host(evaluate: GoalEvaluator) {
  const userData = mkdtempSync(join(tmpdir(), 'central-pronto-'))
  const ws = mkdtempSync(join(tmpdir(), 'central-pronto-ws-'))
  dirs.push(userData, ws)
  const children: FakeChild[] = []
  const h: CentralHost = {
    userData,
    workspace: async () => ws,
    mcp: async () => ({ url: 'http://127.0.0.1:4470' }),
    detect: async () => [CENTRAL_CLIS[0]!],
    goalEvaluator: evaluate,
    spawn: ((_bin: string, args: string[]) => {
      const c = new FakeChild(args)
      children.push(c)
      return c
    }) as unknown as CentralHost['spawn']
  }
  return { h, children }
}

describe('central: o pronto do pedido (C9)', () => {
  it('acha a linha "Pronto quando" na resposta, com ou sem negrito', () => {
    expect(goalSaid('Vou abrir a frente.\n**Pronto quando:** vvpost run passa nos cenários de salas.\nSigo.')).toBe('vvpost run passa nos cenários de salas.')
    expect(goalSaid('- Pronto quando: a #3 entregue e junta')).toBe('a #3 entregue e junta')
    expect(goalSaid('Está pronto quando quiser.')).toBeNull()
  })

  it('o avaliador lê a conversa curta e devolve um dos três vereditos', () => {
    const tr = goalTranscript([
      { from: 'Você', me: true, text: 'crie a API' },
      { from: '#3 esteira', kind: 'da frente', text: 'x'.repeat(500) }
    ])
    expect(tr.split('\n')[0]).toBe('- pessoa: crie a API')
    expect(tr.split('\n')[1]).toMatch(/^- #3 esteira \(da frente\): x{400}…$/)
    expect(parseGoalVerdict('ok {"veredito":"atingido","motivo":"a #3 entregou com gates verdes"}')).toEqual({ state: 'met', reason: 'a #3 entregou com gates verdes' })
    expect(parseGoalVerdict('{"veredito":"ainda_nao","motivo":"falta juntar"}')).toEqual({ state: 'not-yet', reason: 'falta juntar' })
    expect(parseGoalVerdict('{"veredito":"impossivel","motivo":"a pessoa desistiu"}')?.state).toBe('impossible')
    expect(parseGoalVerdict('{"veredito":"talvez"}')).toBeNull()
    expect(goalPrompt({ condition: 'c', transcript: 't' })).toContain('Condição de pronto: c')
    const args = goalArgs()
    expect(args).toEqual(expect.arrayContaining(['--model', 'haiku', '--max-turns', '1', '--strict-mcp-config']))
    expect(args[args.indexOf('--tools') + 1]).toBe('')
  })

  it('o avaliador do Claude Code lê o result do --output-format json; sem resposta legível, null', async () => {
    const spawned: FakeChild[] = []
    const spawn = ((_b: string, args: string[]) => {
      const c = new FakeChild(args)
      spawned.push(c)
      return c
    }) as never
    const run = claudeGoalEvaluator(spawn)
    const p = run({ condition: 'c', transcript: 't' })
    await tick()
    expect(spawned[0]!.written).toContain('Condição de pronto: c')
    spawned[0]!.stdout.write(JSON.stringify({ type: 'result', result: '{"veredito":"atingido","motivo":"feito"}' }))
    spawned[0]!.emit('close', 0)
    expect(await p).toEqual({ state: 'met', reason: 'feito' })
    const q = run({ condition: 'c', transcript: 't' })
    await tick()
    spawned[1]!.stdout.write('erro')
    spawned[1]!.emit('close', 1)
    expect(await q).toBeNull()
  })

  it('depois do turno o avaliador julga; "ainda não" vai à central com a próxima mensagem, "atingido" aparece e encerra', async () => {
    const calls: GoalInput[] = []
    const answers = [
      { state: 'not-yet' as const, reason: 'a #3 ainda não entregou' },
      { state: 'met' as const, reason: 'a #3 entregou com gates verdes' }
    ]
    const { h, children } = host(async (input) => {
      calls.push(input)
      return answers.shift() ?? null
    })
    const { chat } = (await centralChat(h, 'create', { text: 'crie a API de salas' })) as { chat: string }
    await tick()
    const c = children[0]!
    c.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Abri a #3.\nPronto quando: a #3 entregue e os cenários de salas passando.' }] } })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.condition).toBe('a #3 entregue e os cenários de salas passando.')
    expect(calls[0]!.transcript).toContain('- pessoa: crie a API de salas')
    let view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.detail).toContain('pronto quando: a #3 entregue')
    expect(view.detail).toContain('(ainda não)')
    // Sem mensagem nova, não julga de novo.
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    expect(calls).toHaveLength(1)

    await centralChat(h, 'send', { id: chat, text: 'como está?' })
    const lines = c.written.trim().split('\n')
    const last = JSON.parse(lines[lines.length - 1]!).message.content[0].text as string
    expect(last).toMatch(/^como está\?\n\n\[Avaliador do pronto \(do app, não da pessoa\), sobre "a #3 entregue[^"]*": ainda não: a #3 ainda não entregou\]$/)
    c.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'A #3 entregou; gates verdes.' }] } })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    expect(calls).toHaveLength(2)
    view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.at(-1)).toMatchObject({ from: 'Avaliador do pronto', kind: 'pronto', text: 'Pedido pronto: a #3 entregou com gates verdes' })
    // Atingido encerra: o turno seguinte não chama o avaliador.
    await centralChat(h, 'send', { id: chat, text: 'valeu' })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    expect(calls).toHaveLength(2)
  })

  it('"impossível" aparece para a pessoa e chega à central como orientação; condição nova recomeça o julgamento', async () => {
    const answers = [{ state: 'impossible' as const, reason: 'a pessoa negou o acesso ao banco' }, { state: 'not-yet' as const, reason: 'falta' }]
    let n = 0
    const { h, children } = host(async () => {
      n++
      return answers.shift() ?? null
    })
    const { chat } = (await centralChat(h, 'create', { text: 'migre o banco' })) as { chat: string }
    await tick()
    const c = children[0]!
    c.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Pronto quando: o banco migrado.' }] } })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    const view = normalizeChatView(await centralChat(h, 'thread', { id: chat }))
    expect(view.messages.at(-1)).toMatchObject({ kind: 'impossível' })
    expect(view.messages.at(-1)!.text).toContain('a pessoa negou o acesso ao banco')
    await centralChat(h, 'send', { id: chat, text: 'então só documente' })
    const lines = c.written.trim().split('\n')
    expect(JSON.parse(lines[lines.length - 1]!).message.content[0].text).toContain('impossível: a pessoa negou o acesso ao banco. Conte à pessoa')
    c.say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Pronto quando: a página do banco escrita.' }] } })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    expect(n).toBe(2)
  })

  it('o prompt ensina a escrever a condição de pronto', async () => {
    const { h, children } = host(async () => null)
    await centralChat(h, 'create', { text: 'oi' })
    await tick()
    const args = children[0]!.args
    const prompt = readFileSync(args[args.indexOf('--system-prompt-file') + 1]!.replace(/^"(.*)"$/, '$1'), 'utf8')
    expect(prompt).toContain('"Pronto quando: <estado final que se confere>"')
  })
})
