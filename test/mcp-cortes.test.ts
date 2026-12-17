import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import type { PluginCommandEntry } from '@vvpost/core/plugins/commands'
import { createMcpServer, profileInstructions, serverInstructions, type JsonRpcResponse, type McpServer } from '../src/main/mcp/server'
import { pluginCommandDescription } from '../src/main/mcp/plugin-command-tools'
import { MCP_SEARCH_CUT, MCP_TOOL_PROFILES, MCP_UPFRONT_CUT } from '../src/shared/mcp-tools'

/**
 * Os cortes do Claude Code (M2 dos aprendizados do Claude Code): instruções do servidor e descrição de ferramenta
 * carregada de início param em 4.096 caracteres, a de ferramenta achada pela busca em 16.384, e a busca só compara a
 * parte dentro do corte menor. O que passa some sem aviso, então cada perfil é conferido aqui, com o teto em
 * perf-budgets.json (mcpClientCutChars). E M3: comando de plugin "reserved" vai com anthropic/requiresUserInteraction.
 */
const dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-cortes-'))
const http = createHttpDispatcher()
afterAll(async () => {
  await http.close()
  // No Windows a pasta segue presa (EBUSY) mesmo com retentativas, como no bench-dispatch.ts: a limpeza não reprova
  // os cortes medidos, e a pasta temporária fica para o sistema.
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EBUSY') throw err
  }
})

const cuts = () => (JSON.parse(readFileSync(join(__dirname, '..', 'perf-budgets.json'), 'utf8')) as Record<string, any>)['mcpClientCutChars'] as { upfront: number; search: number }

const entry = (name: string, access: 'read' | 'write' | 'destructive', effect?: 'start' | 'approve' | 'reserved', description = `Comando ${name} do plugin de teste.`): PluginCommandEntry => ({
  pluginId: 'teste',
  pluginName: 'Plugin de teste',
  version: '1.0.0',
  namespace: 'teste',
  command: { name, description, access, ...(effect && { effect }) } as PluginCommandEntry['command']
})
const commands: PluginCommandEntry[] = [
  entry('status', 'read'),
  entry('pedir', 'write', 'start'),
  entry('aprovar', 'destructive', 'approve'),
  entry('cota', 'write', 'reserved'),
  entry('liberar', 'destructive', 'reserved'),
  entry('longo', 'read', undefined, 'Lê o estado. '.repeat(600))
]
const pluginCommands = { list: async () => commands, invoker: { call: async () => null } as never }

let nextId = 1
const rpc = async (server: McpServer, method: string, params?: Record<string, unknown>) =>
  (await server.handle({ jsonrpc: '2.0', id: nextId++, method, ...(params && { params }) })) as JsonRpcResponse
type Listed = { name: string; description: string; _meta?: Record<string, unknown> }

type Variant = { name: string; options: Record<string, unknown> }
const variants: Variant[] = [
  { name: 'servidor inteiro', options: {} },
  { name: 'enxuto', options: { enxuto: true } },
  { name: 'núcleo', options: { nucleo: true } },
  { name: 'orchestrator', options: { profile: 'orchestrator' } },
  { name: 'worker', options: { profile: 'worker' } },
  { name: 'full', options: { profile: 'full' } },
  { name: 'worker com --tools leitura', options: { profile: 'worker', toolNames: new Set(MCP_TOOL_PROFILES.leitura) } },
  ...Object.entries(MCP_TOOL_PROFILES).map(([name, tools]) => ({ name: `--tools ${name}`, options: { toolNames: new Set([...tools, 'plugins']) } }))
]

async function listed(options: Record<string, unknown>) {
  const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), pluginCommands, trackExternalEdits: false, ...options })
  const init = (await rpc(server, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })).result as { instructions: string }
  const tools = ((await rpc(server, 'tools/list')).result as { tools: Listed[] }).tools
  return { instructions: init.instructions, tools }
}

describe('cortes do cliente (perf-budgets.json mcpClientCutChars)', () => {
  it('o teto do perf-budgets.json é o corte do Claude Code', () => {
    expect(cuts()).toMatchObject({ upfront: MCP_UPFRONT_CUT, search: MCP_SEARCH_CUT })
  })

  it('toda variante das instruções cabe no corte, com o resumo na primeira linha', () => {
    const texts = [
      serverInstructions(),
      serverInstructions(undefined, true),
      serverInstructions(undefined, false, true, 42),
      serverInstructions('/um/repositorio/de/codigo/com/um/caminho/comprido/o/bastante/para/contar', false, true, 42),
      profileInstructions('orchestrator'),
      profileInstructions('worker'),
      profileInstructions('worker', { names: new Set(MCP_TOOL_PROFILES.leitura), plugins: [] }),
      profileInstructions('orchestrator', { names: new Set(MCP_TOOL_PROFILES.contrato), plugins: ['vvbuilder_jobs'] })
    ]
    for (const text of texts) expect(text.length, text.slice(0, 60)).toBeLessThanOrEqual(cuts().upfront)
  })

  for (const v of variants)
    it(`${v.name}: instruções e descrição de cada ferramenta dentro do corte de quem a carrega`, async () => {
      const { instructions, tools } = await listed(v.options)
      expect(instructions.length).toBeLessThanOrEqual(cuts().upfront)
      for (const t of tools) {
        // A busca só compara o que fica dentro do corte menor: a adiada também cabe nele, para os termos no fim contarem.
        const cut = t._meta?.['anthropic/alwaysLoad'] ? cuts().upfront : Math.min(cuts().search, cuts().upfront)
        expect(t.description.length, t.name).toBeLessThanOrEqual(cut)
      }
    })

  it('comando de plugin com descrição comprida encurta o texto e mantém a origem no fim', () => {
    const long = commands.find((c) => c.command.name === 'longo')!
    const text = pluginCommandDescription(long)
    expect(long.command.description.length).toBeGreaterThan(MCP_UPFRONT_CUT)
    expect(text.length).toBeLessThanOrEqual(MCP_UPFRONT_CUT)
    expect(text).toContain('…\n(Plugin Plugin de teste 1.0.0; no terminal: vvpost teste longo.)')
    expect(pluginCommandDescription(commands[0]!)).toBe('Comando status do plugin de teste.\n(Plugin Plugin de teste 1.0.0; no terminal: vvpost teste status.)')
  })
})

describe('o que só a pessoa responde (anthropic/requiresUserInteraction)', () => {
  it('vai só nos comandos de plugin "reserved", em todo perfil que os anuncia', async () => {
    for (const options of [{}, { profile: 'orchestrator' }, { enxuto: true }]) {
      const { tools } = await listed(options)
      const marked = tools.filter((t) => t._meta?.['anthropic/requiresUserInteraction'] === true).map((t) => t.name).sort()
      expect(marked, JSON.stringify(options)).toEqual(['teste_cota', 'teste_liberar'])
      // O aprovar segue só destrutivo: o agente de fora pode aprovar com a confirmação do cliente (decisão de 09/12).
      expect(tools.find((t) => t.name === 'teste_aprovar')?._meta).toBeUndefined()
    }
  })

  it('a ferramenta sempre carregada mantém o alwaysLoad sem a marca da pessoa', async () => {
    const { tools } = await listed({})
    const always = tools.filter((t) => t._meta?.['anthropic/alwaysLoad'])
    expect(always.length).toBeGreaterThan(0)
    for (const t of always) expect(t._meta?.['anthropic/requiresUserInteraction'], t.name).toBeUndefined()
  })
})
