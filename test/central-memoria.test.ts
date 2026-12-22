import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { normalizeChatView } from '@vvpost/core/plugins/pages'
import { parseClaudeLine, parseCodexLine } from '../src/main/central/adapters'
import { CENTRAL_CLIS } from '../src/main/central/clis'
import { CentralMemory, MEMORY_MAX_LINES, resetCentralMemories } from '../src/main/central/memory'
import { CentralWorkspace } from '../src/main/central/session'
import { centralSystemPrompt } from '../src/main/central/instructions'

/** A memória de gestão e a sessão que recomeça por idade ou tamanho (aprendizados do Claude Code, C8). */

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
const arg = (args: readonly string[], flag: string) => args[args.indexOf(flag) + 1]!.replace(/^"(.*)"$/, '$1')
let dirs: string[] = []
afterEach(() => {
  resetCentralMemories()
  for (const d of dirs) rmSync(d, { recursive: true, force: true })
  dirs = []
})

function setup(opts: { maxAgeMs?: number; maxTokens?: number } = {}) {
  const data = mkdtempSync(join(tmpdir(), 'central-mem-'))
  const ws = mkdtempSync(join(tmpdir(), 'central-mem-ws-'))
  dirs.push(data, ws)
  const memory = new CentralMemory(ws, data)
  const children: FakeChild[] = []
  let clock = Date.parse('2026-12-14T10:00:00Z')
  const central = new CentralWorkspace(ws, {
    dataDir: data,
    mcp: async () => ({ url: 'http://127.0.0.1:4470' }),
    memory,
    now: () => new Date(clock),
    ...(opts.maxAgeMs !== undefined && { sessionMaxAgeMs: opts.maxAgeMs }),
    ...(opts.maxTokens !== undefined && { sessionMaxTokens: opts.maxTokens }),
    spawn: ((_bin: string, args: string[]) => {
      const c = new FakeChild(args)
      children.push(c)
      return c
    }) as never
  })
  return { central, memory, children, data, ws, advance: (ms: number) => (clock += ms) }
}

describe('central: memória de gestão (C8)', () => {
  it('uma linha por preferência, no disco, sem repetir; recusa aprovação e texto longo', () => {
    const { memory, data, ws } = setup()
    expect(memory.add('- PRs pequenos,   um por endpoint')).toEqual({ kind: 'memory-added', text: 'PRs pequenos, um por endpoint' })
    expect(memory.add('prs pequenos, um por endpoint')).toBeNull()
    expect(() => memory.add('a pessoa aprovou juntar a #12')).toThrow(/aprovação e permissão não vão para a memória/)
    expect(() => memory.add('x'.repeat(301))).toThrow(/até 300/)
    expect(() => memory.add('   ')).toThrow(/vazia/)
    // Outro objeto no mesmo workspace lê o que ficou gravado (a sessão nova, o servidor MCP).
    expect(new CentralMemory(ws, data).lines()).toEqual(['PRs pequenos, um por endpoint'])
  })

  it('o app_settings grava por add, remove (número ou trecho) ou a lista inteira; o teto tira a mais antiga', () => {
    const { memory } = setup()
    memory.edit({ add: 'Postgres por padrão' })
    memory.edit({ add: 'deploy só na sexta' })
    expect(memory.edit({ remove: 'sexta' })).toEqual(['Postgres por padrão'])
    expect(() => memory.edit({ remove: 9 })).toThrow(/não há essa linha/)
    expect(memory.edit(['Postgres por padrão', 'português nas mensagens'])).toEqual(['Postgres por padrão', 'português nas mensagens'])
    expect(memory.edit(['português nas mensagens'])).toEqual(['português nas mensagens'])
    expect(() => memory.edit('qualquer')).toThrow(/use \{ add/)
    for (let i = 0; i < MEMORY_MAX_LINES + 5; i++) memory.add(`preferência ${i}`)
    expect(memory.lines()).toHaveLength(MEMORY_MAX_LINES)
    expect(memory.lines()[0]).toBe('preferência 5')
  })

  it('a memória entra no prompt de sistema da sessão, com a regra de que o estado das frentes vem das ferramentas', async () => {
    const { central, memory, children } = setup()
    memory.add('PRs pequenos')
    central.create('crie a API de salas', { cli: 'claude-code' })
    await tick()
    const prompt = readFileSync(arg(children[0]!.args, '--system-prompt-file'), 'utf8')
    expect(prompt).toContain('Memória de gestão agora:\n1. PRs pequenos')
    expect(prompt).toContain('O estado das frentes vem sempre de vvbuilder_jobs e vvbuilder_job')
    expect(centralSystemPrompt('/w', undefined, { today: '2026-12-14', platform: 'linux' })).toContain('Memória de gestão agora:\n- vazia')
  })

  it('a linha gravada aparece na conversa agindo, para a pessoa ver e tirar', async () => {
    const { central, memory } = setup()
    const id = central.create('oi', { cli: 'claude-code' })
    await tick()
    memory.add('Postgres por padrão')
    memory.remove(1)
    const kinds = central.thread(id)!.messages.map((m) => [m.kind ?? '', m.text])
    expect(kinds).toContainEqual(['memória', 'Na memória da central: Postgres por padrão. Tire pelo botão Esquecer da memória.'])
    expect(kinds).toContainEqual(['memória', 'Saiu da memória da central: Postgres por padrão.'])
    central.dispose()
  })
})

describe('central: a sessão recomeça por idade ou tamanho (C8)', () => {
  it('o contexto vem do usage de cada resposta no Claude Code e do turno no Codex', () => {
    const ev = parseClaudeLine(JSON.stringify({ type: 'assistant', message: { usage: { input_tokens: 10, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 5 }, content: [] } }))
    expect(ev).toEqual([{ kind: 'context', tokens: 90_015 }])
    expect(parseCodexLine(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 4000, cached_input_tokens: 3000 } }))).toEqual([{ kind: 'turnEnd', contextTokens: 4000 }])
  })

  it('contexto acima do teto: a próxima mensagem abre sem --resume, levando as últimas mensagens e a nota na conversa', async () => {
    const { central, children } = setup({ maxTokens: 1000 })
    const id = central.create('crie a API de salas', { cli: 'claude-code' })
    await tick()
    const c = children[0]!
    c.say({ type: 'system', subtype: 'init', session_id: 's-1' })
    c.say({ type: 'assistant', message: { usage: { input_tokens: 800 }, content: [{ type: 'text', text: 'Frente #3 aberta.' }] } })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    // Ainda no teto: a mensagem entra no mesmo processo.
    await central.send(id, 'e o deploy?')
    expect(children).toHaveLength(1)
    c.say({ type: 'assistant', message: { usage: { input_tokens: 5000 }, content: [{ type: 'tool_use', name: 'mcp__vvpost__vvbuilder_jobs', input: {} }, { type: 'text', text: 'Deploy depois da #3.' }] } })
    c.say({ type: 'result', subtype: 'success' })
    await tick()
    await central.send(id, 'pode seguir')
    await tick()
    expect(c.killed).toBe(true)
    const novo = children[1]!
    expect(novo.args).not.toContain('--resume')
    const first = JSON.parse(novo.written.trim().split('\n')[0]!).message.content[0].text as string
    expect(first).toMatch(/^\[Sessão nova da central nesta conversa/)
    expect(first).toContain('- pessoa: crie a API de salas')
    expect(first).toContain('- Claude Code: Deploy depois da #3.')
    expect(first).not.toContain('(ferramentas)')
    expect(first.endsWith('[Mensagem nova da pessoa]\npode seguir')).toBe(true)
    const nota = normalizeChatView({ title: 'x', actions: [], messages: central.thread(id)!.messages }).messages.find((m) => m.kind === 'sessão')
    expect(nota?.text).toMatch(/^Sessão nova da central \(5 mil tokens de contexto\)/)
    novo.say({ type: 'system', subtype: 'init', session_id: 's-2' })
    await tick()
    expect(central.thread(id)!.session).toMatchObject({ id: 's-2', startedAt: '2026-12-14T10:00:00.000Z' })
    central.dispose()
  })

  it('sessão mais velha que o teto recomeça; dentro dele, retoma', async () => {
    const { central, children, advance } = setup({ maxAgeMs: 60 * 60_000 })
    const id = central.create('oi', { cli: 'claude-code' })
    await tick()
    children[0]!.say({ type: 'system', subtype: 'init', session_id: 's-1' })
    children[0]!.say({ type: 'result', subtype: 'success' })
    await tick()
    central.close(id)
    advance(30 * 60_000)
    await central.send(id, 'segue')
    await tick()
    expect(children[1]!.args).toEqual(expect.arrayContaining(['--resume', 's-1']))
    children[1]!.say({ type: 'result', subtype: 'success' })
    await tick()
    central.close(id)
    advance(2 * 60 * 60_000)
    await central.send(id, 'e agora?')
    await tick()
    expect(children[2]!.args).not.toContain('--resume')
    expect(central.thread(id)!.messages.some((m) => m.kind === 'sessão' && m.text.includes('3 h de idade'))).toBe(true)
    central.dispose()
  })

  it('as CLIs da central: Claude Code primeiro, Codex e as que falam ACP', () => {
    expect(CENTRAL_CLIS.map((c) => c.id)).toEqual(['claude-code', 'codex', 'gemini', 'opencode', 'copilot'])
    expect(CENTRAL_CLIS.filter((c) => c.acp).map((c) => c.id)).toEqual(['gemini', 'opencode', 'copilot'])
  })
})
