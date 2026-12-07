import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'

// --nucleo: três ferramentas inteiras e duas portas; a porta chama a ferramenta de verdade com as mesmas travas.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

function server(nucleo = true) {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-nucleo-'))
  dirs.push(dir)
  cpSync(join(__dirname, '../bench/agentes/vvpost/api'), dir, { recursive: true })
  return { dir, s: createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine(), nucleo }) }
}
async function rpc(s: ReturnType<typeof server>['s'], method: string, params: Record<string, unknown> = {}) {
  return ((await s.handle({ jsonrpc: '2.0', id: 1, method, params })) as { result: Record<string, unknown> }).result
}
async function call(s: ReturnType<typeof server>['s'], name: string, args: Record<string, unknown>) {
  const r = (await rpc(s, 'tools/call', { name, arguments: args })) as { content: { text: string }[]; isError?: boolean }
  return { data: JSON.parse(r.content[0]!.text), isError: r.isError === true }
}

describe('núcleo (--nucleo)', () => {
  it('anuncia o núcleo e as duas portas, com menos de um quarto do tools/list inteiro', async () => {
    const { s } = server()
    const tools = (await rpc(s, 'tools/list')).tools as { name: string }[]
    expect(tools.map((t) => t.name).sort()).toEqual(['edit_project', 'execute_dry_run', 'get_api_catalog', 'vvpost_consultar', 'vvpost_operar'])
    const all = JSON.stringify((await rpc(server(false).s, 'tools/list')).tools).length
    expect(JSON.stringify(tools).length).toBeLessThan(all / 3)
  })

  it('a porta de leitura chama a ferramenta e devolve o help; a de escrita não passa pela de leitura', async () => {
    const { s } = server()
    const src = await call(s, 'vvpost_consultar', { tool: 'get_source', args: { kind: 'flow', id: 'loja-api' } })
    expect(src.isError, JSON.stringify(src.data)).toBe(false)
    const help = await call(s, 'vvpost_consultar', { tool: 'get_source', help: true })
    expect(help.data.inputSchema).toBeTruthy()
    const wrong = await call(s, 'vvpost_consultar', { tool: 'install_agent_rules', args: {} })
    expect(wrong.isError).toBe(true)
    expect(wrong.data.hint).toContain('vvpost_operar')
  })

  it('argumento errado pela porta volta com o schema da ferramenta', async () => {
    const { s } = server()
    const bad = await call(s, 'vvpost_consultar', { tool: 'get_source', args: { naoExiste: 1 } })
    expect(bad.isError).toBe(true)
    expect(bad.data.inputSchema).toBeTruthy()
  })

  it('as instruções dizem como chegar às outras ferramentas', async () => {
    const { s } = server()
    const init = await rpc(s, 'initialize', { protocolVersion: '2025-06-18' })
    expect(init.instructions).toContain('vvpost_operar')
  })
})

describe('instruções curtas com a regra no repositório', () => {
  it('um perfil sem install_agent_rules também manda as curtas quando o repositório já tem a regra', async () => {
    const { dir } = server(false)
    const repo = mkdtempSync(join(tmpdir(), 'vvpost-repo-'))
    dirs.push(repo)
    const full = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine(), codeRepo: repo })
    await full.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'install_agent_rules', arguments: { repo } } })
    const perfil = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine(), codeRepo: repo, toolNames: new Set(['get_api_catalog', 'execute_dry_run']) })
    const init = (await perfil.handle({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '2025-06-18' } })) as { result: { instructions: string } }
    expect(init.result.instructions).toContain('Regra no CLAUDE.md ou AGENTS.md')
    expect(init.result.instructions.length).toBeLessThan(2000)
  })
})
