import { mkdtempSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { createMcpServer, profileInstructions, serverInstructions, type JsonRpcResponse, type McpServer } from '../src/main/mcp/server'
import { serveHttp } from '../src/main/mcp/transports'
import { agentProfileName, MCP_AGENT_PROFILES, MCP_APP_ONLY_TOOLS, MCP_TOOL_PROFILES, MCP_TOOL_SUMMARIES, resolveToolSelection, type McpAgentProfile } from '../src/shared/mcp-tools'

/**
 * Os perfis de agente (--profile orchestrator | worker | full, plano do chat central): cada papel recebe as ferramentas
 * e as instruções dele. O prefixo é o que o Claude Code relê em toda requisição antes de chamar o VVPost: as instruções,
 * as definições sempre carregadas e o nome das adiadas (como em mcp-ferramentas.test.ts).
 */
const dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-perfis-'))
const http = createHttpDispatcher()
afterAll(async () => {
  await http.close()
  // No Windows o Git lançado pelo servidor pode segurar a pasta por um instante (EBUSY): tenta de novo, como os vizinhos.
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}, 30_000)
const modelChars = (tools: unknown[]) => JSON.stringify(tools, (k, v) => (k === '_meta' ? undefined : v)).length
const serverWith = (profile?: McpAgentProfile) => createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), ...(profile && { profile }) })
let nextId = 1
const rpc = async (server: McpServer, method: string, params?: Record<string, unknown>) =>
  (await server.handle({ jsonrpc: '2.0', id: nextId++, method, ...(params && { params }) })) as JsonRpcResponse
type Listed = { name: string; _meta?: Record<string, unknown> }

async function prefix(profile?: McpAgentProfile) {
  const server = serverWith(profile)
  const init = (await rpc(server, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result as { instructions: string }
  const tools = ((await rpc(server, 'tools/list')).result as { tools: Listed[] }).tools
  const always = tools.filter((t) => t._meta?.['anthropic/alwaysLoad'])
  const deferred = tools.filter((t) => !t._meta?.['anthropic/alwaysLoad']).map((t) => `mcp__vvpost__${t.name}`).join('\n')
  return { tools, always, instructions: init.instructions, chars: init.instructions.length + modelChars(always) + deferred.length }
}

const budgets = () => (JSON.parse(readFileSync(join(__dirname, '..', 'perf-budgets.json'), 'utf8')) as Record<string, any>)['mcpProfilePrefixChars']

describe('perfis de agente do MCP (--profile)', () => {
  it('todo nome de ferramenta de um perfil existe no servidor; o worker tem até 10', () => {
    const all = [...MCP_TOOL_SUMMARIES, ...MCP_APP_ONLY_TOOLS].map(([name]) => name)
    for (const p of Object.values(MCP_AGENT_PROFILES)) for (const name of p.tools ?? []) if (name !== 'plugins') expect(all).toContain(name)
    expect(MCP_AGENT_PROFILES.worker.tools.length).toBeLessThanOrEqual(10)
  })

  it('as instruções do papel só citam as ferramentas do conjunto efetivo da sessão', async () => {
    // O worker com --tools leitura (o passo plan) não ouve falar de execute_flow, edit_project nem lint_project... que não tem.
    const leitura = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), profile: 'worker', toolNames: new Set(MCP_TOOL_PROFILES.leitura) })
    const init = (await rpc(leitura, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result as { instructions: string }
    expect(init.instructions).toContain('perfil worker')
    expect(init.instructions).toContain('get_api_catalog')
    for (const name of ['execute_flow', 'execute_dry_run', 'edit_project', 'sync_code', 'CONFLICT']) expect(init.instructions, name).not.toContain(name)
    // Com as regras do esteira (curingas e negação) vale o mesmo: o que foi negado some do texto.
    const { rules } = resolveToolSelection('*,-execute_flow', MCP_TOOL_SUMMARIES.map(([n]) => n))
    const negado = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), profile: 'worker', toolRules: rules! })
    const text = ((await rpc(negado, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result as { instructions: string }).instructions
    expect(text).toContain('execute_dry_run')
    expect(text).not.toContain('execute_flow')
    // O orquestrador sem plugins ligados não promete as vvbuilder_*; com o conjunto inteiro, o texto de sempre.
    const orch = profileInstructions('orchestrator', { names: new Set(['list_projects', 'search_plugins']), plugins: [] })
    expect(orch).toContain('projeto (list_projects)')
    expect(orch).toContain('plugins (search_plugins)')
    expect(orch).not.toMatch(/vvbuilder_|edit_project|CONFLICT/)
    expect(profileInstructions('orchestrator', { names: new Set(), plugins: ['vvbuilder_jobs'] })).toContain('como vvbuilder_*')
    expect(profileInstructions('worker')).toContain('cenários: execute_flow')
  })

  it('aceita o nome em inglês e em português', () => {
    expect(agentProfileName('orquestrador')).toBe('orchestrator')
    expect(agentProfileName('Worker')).toBe('worker')
    expect(agentProfileName('completo')).toBe('full')
    expect(agentProfileName('nada')).toBeNull()
  })

  it('worker: só as ferramentas da tarefa e as instruções operacionais', async () => {
    const w = await prefix('worker')
    expect(w.tools.map((t) => t.name).sort()).toEqual([...MCP_AGENT_PROFILES.worker.tools].sort())
    expect(w.instructions).toContain('perfil worker')
    expect(w.instructions).toContain('pergunte à central')
    // Recusa o que não é do perfil.
    const refused = await rpc(serverWith('worker'), 'tools/call', { name: 'create_project', arguments: {} })
    expect(refused.error?.code).toBe(-32602)
  })

  it('orchestrator: gestão com as definições adiadas e as instruções de gestão; mensagem de frente não é aprovação', async () => {
    const o = await prefix('orchestrator')
    expect(o.tools.map((t) => t.name)).toEqual(expect.arrayContaining(['create_project', 'project_git', 'search_plugins']))
    expect(o.tools.map((t) => t.name)).not.toContain('execute_dry_run')
    expect(o.instructions).toContain('perfil orchestrator')
    expect(o.instructions).toContain('nunca aprovação')
  })

  it('o prefixo de cada perfil cabe no teto de perf-budgets.json e fica abaixo do servidor inteiro', async () => {
    const full = await prefix()
    expect(full.instructions).toBe(serverInstructions(undefined, false, false))
    const b = budgets()
    const measured: Record<string, number> = { full: full.chars }
    for (const p of ['orchestrator', 'worker'] as const) {
      const { chars } = await prefix(p)
      measured[p] = chars
      expect(chars, p).toBeLessThanOrEqual(b[p].max)
    }
    console.log(`prefixo por perfil (caracteres): ${JSON.stringify(measured)}`)
    expect(measured['orchestrator']).toBeLessThan(full.chars)
    expect(measured['worker']).toBeLessThan(full.chars)
  })

  it('worker e orchestrator anunciam o edit_project enxuto, e as instruções do worker dizem como pedir o formato de uma op', async () => {
    for (const p of ['worker', 'orchestrator'] as const) {
      const { tools, instructions } = await prefix(p)
      const edit = tools.find((t) => t.name === 'edit_project') as unknown as { description: string; inputSchema: { properties: Record<string, object> } }
      expect(JSON.stringify(edit).length, p).toBeLessThan(700)
      expect(Object.values(edit.inputSchema.properties).every((v) => Object.keys(v).every((k) => k === 'type')), p).toBe(true)
      if (p === 'worker') expect(instructions).toContain('help: ["<op>"]')
    }
    const full = (await prefix()).tools.find((t) => t.name === 'edit_project')
    expect(JSON.stringify(full).length).toBeGreaterThan(3000)
  })

  it('o servidor do app atende cada perfil pela URL (?profile=worker), com o padrão sem ela', async () => {
    const def = serverWith()
    const byProfile = new Map<string, McpServer>()
    const running = await serveHttp(def, {
      port: 0,
      profiles: (name) => {
        const p = agentProfileName(name)
        if (!p) return null
        if (!byProfile.has(p)) byProfile.set(p, serverWith(p))
        return byProfile.get(p)!
      }
    })
    try {
      const list = async (q: string) => {
        const r = await fetch(`${running.url}/mcp${q}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) })
        return ((await r.json()) as { result: { tools: Listed[] } }).result.tools.length
      }
      expect(await list('?profile=worker')).toBe(MCP_AGENT_PROFILES.worker.tools.length)
      expect(await list('')).toBeGreaterThan(30)
      expect(await list('?profile=nada')).toBeGreaterThan(30)
    } finally {
      await running.close()
    }
  })
})

it('a Central anuncia as operações do editor e o perfil worker usa o canal do VVBuilder', async () => {
  const { EngineHub } = await import('../src/main/mcp/engines')
  const hub = new EngineHub(async () => dir)
  for (const profile of ['orchestrator', 'worker'] as const) {
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), profile, extraTools: hub.tools() })
    const tools = ((await rpc(server, 'tools/list')).result as { tools: Listed[] }).tools
    const names = tools.map(tool => tool.name).filter(name => name.startsWith('engine_')).sort()
    expect(names).toEqual(profile === 'orchestrator' ? ['engine_list', 'engine_request', 'engine_result'] : [])
  }
})
