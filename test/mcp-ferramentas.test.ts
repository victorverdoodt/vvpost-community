import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { createMcpServer, serverInstructions, type JsonRpcResponse, type McpServer } from '../src/main/mcp/server'
import { usageReport } from '../src/main/mcp/usage'
import { MCP_TOOL_PROFILES, MCP_TOOL_SUMMARIES, resolveToolSelection, toolPatternMatches, toolSelected, type McpToolProfile } from '../src/shared/mcp-tools'
import type { PluginCommandEntry } from '@vvpost/core/plugins/commands'

// O que chega ao modelo: o _meta (anthropic/alwaysLoad) é só para o cliente decidir se adia a definição.
const modelChars = (tools: unknown[]) => JSON.stringify(tools, (k, v) => (k === '_meta' ? undefined : v)).length

// Perfis do --tools, o relatório do --usage e o teto do tools/list: cada definição anunciada vai em
// todo turno do agente, então o catálogo servido tem orçamento como o cold start.

const dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-ferramentas-'))
const http = createHttpDispatcher()
afterAll(async () => {
  await http.close()
  rmSync(dir, { recursive: true, force: true })
})

const ALL = MCP_TOOL_SUMMARIES.map(([name]) => name)
const serverWith = (toolNames?: Set<string>) => createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), ...(toolNames && { toolNames }) })
let nextId = 1
const rpc = async (server: McpServer, method: string, params?: Record<string, unknown>) =>
  (await server.handle({ jsonrpc: '2.0', id: nextId++, method, ...(params && { params }) })) as JsonRpcResponse
const listed = async (server: McpServer) => (await rpc(server, 'tools/list')).result as { tools: { name: string }[] }

describe('perfis de ferramentas (--tools)', () => {
  it('todo nome de perfil é uma ferramenta do servidor', () => {
    for (const names of Object.values(MCP_TOOL_PROFILES)) for (const name of names) expect(ALL).toContain(name)
  })

  it('resolve perfis, nomes e tudo; o que não existe volta em unknown', () => {
    expect(resolveToolSelection('tudo', ALL)).toEqual({ tools: null, unknown: [] })
    const mixed = resolveToolSelection('leitura, get_webhook_event', ALL)
    expect([...mixed.tools!]).toEqual([...MCP_TOOL_PROFILES.leitura, 'get_webhook_event'])
    expect(resolveToolSelection('contrato,nada', ALL).unknown).toEqual(['nada'])
  })

  it('o servidor anuncia e atende só as ferramentas do perfil', async () => {
    const server = serverWith(new Set(MCP_TOOL_PROFILES.leitura))
    expect((await listed(server)).tools.map((t) => t.name)).toEqual(ALL.filter((n) => (MCP_TOOL_PROFILES.leitura as readonly string[]).includes(n)))
    const refused = await rpc(server, 'tools/call', { name: 'edit_project', arguments: { operations: [] } })
    expect(refused.error?.code).toBe(-32602)
    const ok = await rpc(server, 'tools/call', { name: 'list_projects', arguments: {} })
    expect((ok.result as { isError: boolean }).isError).toBe(false)
  })

  it('o tools/list cabe no orçamento de perf-budgets.json, e cada perfil fica abaixo do catálogo inteiro', async () => {
    const budget = (JSON.parse(readFileSync(join(__dirname, '..', 'perf-budgets.json'), 'utf8')) as Record<string, any>)['mcpToolsListChars']
    const size = async (names?: readonly string[]) => modelChars((await listed(serverWith(names && new Set(names)))).tools)
    const all = await size()
    expect(all).toBeLessThanOrEqual(budget.max)
    for (const profile of Object.keys(MCP_TOOL_PROFILES) as McpToolProfile[]) {
      const chars = await size(MCP_TOOL_PROFILES[profile])
      expect(chars, profile).toBeLessThanOrEqual(budget.profiles[profile])
      expect(chars, profile).toBeLessThan(all)
    }
  })
})

describe('--tools com curingas e negação', () => {
  const plugin = (id: string, command: string) => ({ id, command })

  it('sem curinga nem negação, nada muda: o conjunto de sempre e sem rules', () => {
    expect(resolveToolSelection('leitura,plugins', ALL)).toEqual({ tools: new Set([...MCP_TOOL_PROFILES.leitura, 'plugins']), unknown: [] })
    expect(resolveToolSelection('tudo,nada', ALL)).toEqual({ tools: null, unknown: [] })
  })

  it('curingas, plugin:<id>/... e negação viram regras; a negação vence, inclusive a de um perfil', () => {
    const { tools, unknown, rules } = resolveToolSelection('leitura, vvbuilder_pipeline_*, plugin:vvpost-prototipos/*, -get_brand, -app_settings', ALL)
    expect(unknown).toEqual([])
    expect(tools!.has('get_brand')).toBe(true)
    expect(rules).toMatchObject({ all: false, allow: ['vvbuilder_pipeline_*', 'plugin:vvpost-prototipos/*'], deny: ['get_brand', 'app_settings'] })
    expect(toolSelected(rules!, { name: 'get_brand' })).toBe(false)
    expect(toolSelected(rules!, { name: 'get_source' })).toBe(true)
    expect(toolSelected(rules!, { name: 'vvbuilder_pipeline_status', plugin: plugin('vvpost-vvbuilder', 'estado-da-esteira') })).toBe(true)
    expect(toolSelected(rules!, { name: 'vvbuilder_jobs', plugin: plugin('vvpost-vvbuilder', 'jobs') })).toBe(false)
    expect(toolSelected(rules!, { name: 'prototipos_gerar', plugin: plugin('vvpost-prototipos', 'gerar') })).toBe(true)
    expect(toolSelected(rules!, { name: 'edit_project' })).toBe(false)
  })

  it('* vale todas menos as negadas; plugin:<id>/<comando> casa pelo comando com - ou _', () => {
    const { tools, rules } = resolveToolSelection('*,-install_plugins,-plugin:vvpost-prototipos/*,-plugin:vvpost-vvbuilder/pegar-tarefa', ALL)
    expect(tools).toBeNull()
    expect(toolSelected(rules!, { name: 'edit_project' })).toBe(true)
    expect(toolSelected(rules!, { name: 'install_plugins' })).toBe(false)
    expect(toolSelected(rules!, { name: 'prototipos_gerar', plugin: plugin('vvpost-prototipos', 'gerar') })).toBe(false)
    expect(toolSelected(rules!, { name: 'vvbuilder_claim_task', plugin: plugin('vvpost-vvbuilder', 'pegar-tarefa') })).toBe(false)
    expect(toolSelected(rules!, { name: 'vvbuilder_jobs', plugin: plugin('vvpost-vvbuilder', 'jobs') })).toBe(true)
    // O nome da ferramenta usa o namespace do plugin, não o id: plugin:<id> nunca casa só pelo nome.
    expect(toolPatternMatches('plugin:vvbuilder/*', { name: 'vvbuilder_jobs' })).toBe(false)
    expect(toolPatternMatches('plugin:vvpost-vvbuilder/pegar_tarefa', { name: 'x', plugin: plugin('vvpost-vvbuilder', 'pegar-tarefa') })).toBe(true)
    expect(toolPatternMatches('*_docs*', { name: 'get_docs_project' })).toBe(true)
    expect(toolPatternMatches('*_docs*', { name: 'get_source' })).toBe(false)
  })

  it('curinga que não casa com nada não é erro; nome exato desconhecido e formato inválido voltam em unknown', () => {
    expect(resolveToolSelection('nada_*', ALL)).toMatchObject({ unknown: [], rules: { allow: ['nada_*'] } })
    expect(resolveToolSelection('leitura,nada,-Ruim!,plugin:Id/x', ALL).unknown).toEqual(['nada', '-Ruim!', 'plugin:Id/x'])
    expect(resolveToolSelection('tudo,nada,-Ruim!', ALL).unknown).toEqual(['-Ruim!'])
  })

  it('a ajuda do mcp cita "curingas" na linha do --tools: o worker do VVBuilder sonda por essa palavra', () => {
    const help = readFileSync(join(__dirname, '..', 'src', 'main', 'mcp', 'cli.ts'), 'utf8')
    expect(help.split('\n').find((l) => l.trimStart().startsWith('--tools <lista>'))).toMatch(/curingas/)
  })

  it('o servidor aplica as regras nas suas e nas dos plugins, no tools/list e no tools/call', async () => {
    const entry = (pluginId: string, namespace: string, name: string): PluginCommandEntry => ({
      pluginId,
      pluginName: pluginId,
      version: '1.0.0',
      namespace,
      command: { name, description: name, access: 'read' } as PluginCommandEntry['command']
    })
    const pluginCommands = {
      list: async () => [entry('vvpost-vvbuilder', 'vvbuilder', 'estado-da-esteira'), entry('vvpost-vvbuilder', 'vvbuilder', 'jobs'), entry('vvpost-prototipos', 'prototipos', 'gerar')],
      invoker: { invokeCommand: async () => null } as never
    }
    const { rules } = resolveToolSelection('leitura,vvbuilder_pipeline_*,plugin:vvpost-prototipos/*,-get_brand', ALL)
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), pluginCommands, toolRules: rules!, trackExternalEdits: false })
    const names = (await listed(server)).tools.map((t) => t.name)
    expect(names).toEqual([...ALL.filter((n) => (MCP_TOOL_PROFILES.leitura as readonly string[]).includes(n) && n !== 'get_brand'), 'vvbuilder_pipeline_status', 'prototipos_gerar'])
    expect((await rpc(server, 'tools/call', { name: 'get_brand', arguments: {} })).error?.code).toBe(-32602)
    expect((await rpc(server, 'tools/call', { name: 'vvbuilder_jobs', arguments: {} })).error?.code).toBe(-32602)
  })
})

describe('prefixo da sessão (mcpSessionPrefixChars)', () => {
  // O que o Claude Code põe em toda requisição antes de qualquer chamada: as instruções (repositório com a regra), as
  // definições das ferramentas sempre carregadas e o nome das adiadas. Bench de 05/12: +4.546 tokens por requisição
  // contra o agente sem o VVPost, relidos em cada uma das ~10 requisições de uma tarefa.
  it('cabe no teto de perf-budgets.json', async () => {
    const budget = (JSON.parse(readFileSync(join(__dirname, '..', 'perf-budgets.json'), 'utf8')) as Record<string, any>)['mcpSessionPrefixChars']
    const tools = (await listed(serverWith())).tools as { name: string; _meta?: Record<string, unknown> }[]
    const always = tools.filter((t) => t._meta?.['anthropic/alwaysLoad'])
    const deferred = tools.filter((t) => !t._meta?.['anthropic/alwaysLoad']).map((t) => `mcp__vvpost__${t.name}`).join('\n')
    const chars = serverInstructions(undefined, true, false).length + modelChars(always) + deferred.length
    expect(budget.enforce).toBe(true)
    expect(chars).toBeLessThanOrEqual(budget.max)
  })
})

describe('relatório de uso (--usage)', () => {
  it('conta por ferramenta e sessão, lista as sem uso e sugere o menor perfil que cobre', () => {
    const report = usageReport([
      [
        { tool: 'get_api_catalog', ms: 3, inChars: 2, outChars: 100 },
        { tool: 'edit_project', ms: 9, inChars: 40, outChars: 300 },
        { tool: 'edit_project', ms: 9, inChars: 40, outChars: 100, error: 'INVALID_ARGS' }
      ],
      [{ tool: 'get_api_catalog', ms: 3, inChars: 2, outChars: 300 }]
    ])
    expect(report.sessions).toBe(2)
    expect(report.calls).toBe(4)
    expect(report.tools).toEqual([
      { tool: 'edit_project', calls: 2, sessions: 1, errors: 1, avgOutChars: 200 },
      { tool: 'get_api_catalog', calls: 2, sessions: 2, errors: 0, avgOutChars: 200 }
    ])
    expect(report.unused).not.toContain('edit_project')
    expect(report.unused).toContain('get_webhook_event')
    expect(report.suggestion).toBe('docs')
    expect(report.text).toContain('Sugestão: --tools docs')
  })

  it('sem perfil que cubra, sugere os nomes', () => {
    expect(usageReport([[{ tool: 'get_webhook_event', ms: 1, inChars: 1, outChars: 1 }]]).suggestion).toBe('get_webhook_event')
  })
})

describe('modo enxuto (--enxuto)', () => {
  const lean = () => createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), enxuto: true })

  it('anuncia as mesmas ferramentas mais describe_tool, com a primeira frase e só os tipos', async () => {
    const tools = (await listed(lean())).tools as { name: string; description: string; inputSchema: { properties: Record<string, object> } }[]
    expect(tools.map((t) => t.name)).toEqual([...ALL, 'describe_tool'])
    for (const t of tools.filter((x) => x.name !== 'describe_tool')) {
      expect(t.description.length, t.name).toBeLessThanOrEqual(120)
      for (const p of Object.values(t.inputSchema.properties)) expect(Object.keys(p).every((k) => k === 'type'), t.name).toBe(true)
    }
  })

  it('as poucas que quase toda tarefa usa vão sempre carregadas (anthropic/alwaysLoad), sem a busca de ferramentas', async () => {
    const tools = (await listed(serverWith())).tools as { name: string; _meta?: Record<string, unknown> }[]
    expect(tools.filter((t) => t._meta?.['anthropic/alwaysLoad'] === true).map((t) => t.name).sort()).toEqual(['edit_project', 'get_api_catalog', 'search_docs', 'sync_code'])
  })

  it('cabe no orçamento enxuto, abaixo de um terço do catálogo inteiro', async () => {
    const budget = (JSON.parse(readFileSync(join(__dirname, '..', 'perf-budgets.json'), 'utf8')) as Record<string, any>)['mcpToolsListChars']
    const chars = modelChars((await listed(lean())).tools)
    const all = modelChars((await listed(serverWith())).tools)
    expect(chars).toBeLessThanOrEqual(budget.enxuto)
    expect(chars).toBeLessThan(all / 3)
  })

  it('describe_tool devolve a descrição e o schema inteiros; o desconhecido é NOT_FOUND', async () => {
    const server = lean()
    const full = (await listed(serverWith())).tools.find((t) => t.name === 'edit_project')
    const r = (await rpc(server, 'tools/call', { name: 'describe_tool', arguments: { names: ['edit_project'] } })).result as any
    expect(r.isError).toBe(false)
    expect(r.structuredContent.tools[0]).toMatchObject({ name: 'edit_project', description: (full as any).description, inputSchema: (full as any).inputSchema })
    const miss = (await rpc(server, 'tools/call', { name: 'describe_tool', arguments: { names: ['nada'] } })).result as any
    expect(miss.isError).toBe(true)
    expect(JSON.parse(miss.content[0].text).code).toBe('NOT_FOUND')
  })

  it('a validação continua com o schema inteiro e aponta describe_tool', async () => {
    const r = (await rpc(lean(), 'tools/call', { name: 'edit_project', arguments: { operations: 'x' } })).result as any
    expect(r.isError).toBe(true)
    expect(JSON.parse(r.content[0].text).hint).toContain('describe_tool')
  })
})
