import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createSecretSanitizer } from '@vvpost/core/sanitizer'
import type { McpActivityEvent } from '../src/shared/ipc'
import { activityFile, countPresence, createActivityWriter, presenceDir, registerPresence, summarizeArgs, summarizeResult, watchActivity } from '../src/main/mcp/activity'
import { createMcpServer } from '../src/main/mcp/server'
import type { McpTool } from '../src/main/mcp/tools'
import { applyActivity } from '../src/shared/mcp-activity'

// O app mostra ao vivo o que o agente faz pelo MCP: o servidor (do app ou o stdio que o cliente
// inicia) grava início e fim de cada chamada num arquivo por workspace, e o app acompanha esse arquivo.

const base = mkdtempSync(join(tmpdir(), 'vvpost-activity-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('tempo esgotado')
    await new Promise((r) => setTimeout(r, 20))
  }
}

describe('resumo da chamada', () => {
  it('mostra valores curtos e só o nome do que é grande', () => {
    expect(summarizeArgs({ file: 'docs/guia-de-integracao.md', edits: [{ find: 'a', replace: 'b' }] })).toBe('{ file: "docs/guia-de-integracao.md", edits }')
    expect(summarizeArgs({ terms: ['get_charge'] })).toBe('{ terms: ["get_charge"] }')
    expect(summarizeArgs({ body: 'x'.repeat(200), apply: true })).toBe('{ body, apply: true }')
    expect(summarizeArgs({})).toBe('')
  })

  it('resume a resposta pelos campos que dizem o resultado, ou o erro', () => {
    expect(summarizeResult({ count: 1, matches: [{ file: 'a' }] })).toBe('count: 1, matches: 1')
    expect(summarizeResult({ error: 'sem permissão', code: 'BLOCKED' }, 'BLOCKED')).toBe('BLOCKED: sem permissão')
    expect(summarizeResult({ nada: { de: 'útil' } })).toBe('ok')
  })
})

describe('arquivo de atividade', () => {
  it('é o mesmo para a raiz do workspace e para um projeto dentro dela', () => {
    const root = join(base, 'ws')
    mkdirSync(join(root, 'loja'), { recursive: true })
    writeFileSync(join(root, 'loja', 'vvpost.project.json'), JSON.stringify({ id: 'loja', name: 'Loja' }))
    expect(activityFile(join(root, 'loja'), base)).toBe(activityFile(root, base))
    expect(activityFile(root, base)).not.toBe(activityFile(join(base, 'outro'), base))
  })

  it('o app recebe só as linhas novas, mesmo com o arquivo ainda inexistente ao começar', async () => {
    const file = join(base, 'acompanha', 'a.jsonl')
    const got: McpActivityEvent[] = []
    const watcher = watchActivity('ignorado', (events) => got.push(...events), file)
    try {
      const write = createActivityWriter('ignorado', file)
      write({ call: '1', phase: 'start', at: new Date().toISOString(), tool: 'find_references', args: '{ terms }' })
      write({ call: '1', phase: 'end', at: new Date().toISOString(), tool: 'find_references', result: 'count: 1' })
      await until(() => got.length === 2)
      expect(got.map((e) => e.phase)).toEqual(['start', 'end'])
    } finally {
      watcher.close()
    }
  })
})

describe('servidor', () => {
  const echo: McpTool = {
    name: 'eco',
    title: 'Eco',
    description: 'Devolve o que recebe.',
    inputSchema: { type: 'object', properties: { token: { type: 'string' }, file: { type: 'string' } } },
    call: async (args) => ({ written: true, file: args['file'] })
  }

  it('avisa início e fim de cada chamada, sem o valor de um segredo', async () => {
    const secret = `seg-${randomBytes(8).toString('hex')}`
    const sanitizer = createSecretSanitizer()
    sanitizer.add(secret)
    const events: McpActivityEvent[] = []
    const dir = mkdtempSync(join(base, 'srv-'))
    const server = createMcpServer({
      workspaceDir: dir,
      http: { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) } as never,
      auth: createAuthEngine(),
      tools: [echo],
      sanitizer,
      activity: (e) => events.push(e)
    })
    await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'eco', arguments: { token: secret, file: 'docs/a.md' } } })
    await until(() => events.length === 2)
    expect(events.map((e) => [e.tool, e.phase])).toEqual([
      ['eco', 'start'],
      ['eco', 'end']
    ])
    expect(events[0]!.call).toBe(events[1]!.call)
    expect(events[0]!.args).toBeUndefined()
    expect(events[1]!.args).toContain('file: "docs/a.md"')
    expect(JSON.stringify(events)).not.toContain(secret)
    expect(events[1]!.result).toBe('written: true, file: "docs/a.md"')
    expect(events[1]!.surface).toBe('stdio')

    await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'eco', arguments: { file: 3 } } })
    await until(() => events.length === 4)
    expect(events.at(-1)).toMatchObject({ phase: 'end', error: 'INVALID_ARGS' })
  })

  it('leituras também entram: ferramenta só de leitura, resource e prompt', async () => {
    const events: McpActivityEvent[] = []
    const dir = mkdtempSync(join(base, 'srv-'))
    const read: McpTool = { ...echo, name: 'ler', annotations: { readOnlyHint: true } }
    const server = createMcpServer({
      workspaceDir: dir,
      http: { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) } as never,
      auth: createAuthEngine(),
      tools: [echo, read],
      activity: (e) => events.push(e)
    })
    await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'ler', arguments: {} } })
    await until(() => events.length === 2)
    expect(events[0]).toMatchObject({ tool: 'ler', phase: 'start', readOnly: true })
    await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'eco', arguments: {} } })
    await until(() => events.length === 4)
    expect(events[2]!.readOnly).toBeUndefined()

    await server.handle({ jsonrpc: '2.0', id: 3, method: 'resources/read', params: { uri: 'vvpost://docs/guia' } })
    await server.handle({ jsonrpc: '2.0', id: 4, method: 'resources/read', params: { uri: 'vvpost://nada' } })
    await until(() => events.length === 8)
    expect(events.slice(4).map((e) => [e.tool, e.phase, e.args, e.error])).toEqual([
      ['resources/read', 'start', undefined, undefined],
      ['resources/read', 'end', '{ uri: "vvpost://docs/guia" }', undefined],
      ['resources/read', 'start', undefined, undefined],
      ['resources/read', 'end', '{ uri: "vvpost://nada" }', String(-32602)]
    ])
    expect(events[4]!.readOnly).toBe(true)
  })
})

describe('lista do app', () => {
  it('junta início e fim pela chamada, na ordem de início', () => {
    const at = new Date().toISOString()
    const calls = applyActivity(
      [],
      [
        { call: 'a', phase: 'start', at, tool: 'find_references', args: '{ terms }' },
        { call: 'b', phase: 'start', at, tool: 'write_docs_page' },
        { call: 'a', phase: 'end', at, tool: 'find_references', result: 'count: 1', ms: 4 }
      ]
    )
    expect(calls.map((c) => [c.tool, c.done, c.result])).toEqual([
      ['find_references', true, 'count: 1'],
      ['write_docs_page', false, undefined]
    ])
  })
})

describe('presença do vvpost-mcp por stdio', () => {
  it('conta o servidor enquanto ele roda e esquece quando sai', () => {
    const dir = join(base, 'presenca')
    expect(countPresence(join(base, 'ws'), dir)).toBe(0)
    const leave = registerPresence(join(base, 'ws'), dir)
    expect(countPresence(join(base, 'ws'), dir)).toBe(1)
    leave()
    expect(countPresence(join(base, 'ws'), dir)).toBe(0)
  })

  it('descarta o arquivo de um processo que morreu sem limpar', () => {
    const dir = join(base, 'presenca-morta')
    mkdirSync(dir, { recursive: true })
    // Um pid acima do máximo do sistema nunca está vivo.
    writeFileSync(join(dir, '2147483646.json'), '{}')
    writeFileSync(join(dir, 'lixo.txt'), '')
    expect(countPresence(join(base, 'ws'), dir)).toBe(0)
    expect(existsSync(join(dir, '2147483646.json'))).toBe(false)
  })

  it('fica ao lado do arquivo de atividade do mesmo workspace', () => {
    const ws = join(base, 'ws2')
    expect(presenceDir(ws, base)).toBe(activityFile(ws, base).replace(/\.jsonl$/, '.clients'))
  })
})
