import { MCP_TOOL_SUMMARIES } from '@shared/mcp-tools'
import type { McpTool } from './tools'

/**
 * O núcleo (--nucleo): os agentes que mandam todas as definições de ferramenta em todo turno (OpenCode, Cursor,
 * clientes sem busca de ferramentas) pagavam ~19 mil tokens por turno pelas 31. Três ferramentas fazem quase todas as
 * chamadas medidas; elas vão inteiras. As outras atendem por duas portas: vvpost_consultar (só as de leitura) e
 * vvpost_operar (as que gravam ou chamam APIs). A porta só troca o nome: a chamada segue o caminho comum (validação
 * pelo schema da ferramenta, política, travas de revisão, sanitizer), então nada fica mais solto que a chamada direta.
 */
export const NUCLEO: readonly string[] = ['get_api_catalog', 'execute_dry_run', 'edit_project']

export const GATE_READ = 'vvpost_consultar'
export const GATE_WRITE = 'vvpost_operar'
export const GATES: ReadonlySet<string> = new Set([GATE_READ, GATE_WRITE])

const readOnly = (t: McpTool) => t.annotations?.['readOnlyHint'] === true

const SUMMARIES = new Map(MCP_TOOL_SUMMARIES)

/** O resumo da ferramenta (o mesmo do app) ou a primeira frase da descrição: o bastante para escolher. */
function brief(t: McpTool): string {
  const summary = SUMMARIES.get(t.name)
  if (summary) return `${t.name}: ${summary}`
  const first = t.description.split('\n')[0]!
  const dot = first.search(/[.:;]\s/)
  const text = dot > 0 && dot < 90 ? first.slice(0, dot) : first.slice(0, 90)
  return `${t.name}: ${text.trim()}`
}

function gate(name: string, title: string, what: string, list: McpTool[], readOnlyGate: boolean): McpTool {
  return {
    name,
    title,
    description:
      `${what} Chame { tool, args } com os argumentos da ferramenta; { tool, help: true } devolve a descrição e o schema dela, e argumento errado devolve o schema no erro.\n` +
      list.map((t) => `- ${brief(t)}`).join('\n'),
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['tool'],
      properties: {
        tool: { enum: list.map((t) => t.name) },
        args: { type: 'object' },
        help: { type: 'boolean' }
      }
    },
    annotations: readOnlyGate ? { readOnlyHint: true, openWorldHint: false } : { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    // Não roda: o servidor abre a porta antes (openGate) e chama a ferramenta de verdade.
    async call() {
      throw new Error(`${name} é atendida pelo servidor`)
    }
  }
}

/** As portas para as ferramentas fora do núcleo (só as que existem neste servidor). */
export function gateTools(behind: readonly McpTool[]): McpTool[] {
  const reads = behind.filter(readOnly)
  const writes = behind.filter((t) => !readOnly(t))
  return [
    ...(reads.length ? [gate(GATE_READ, 'Consultar o VVPost', 'As outras ferramentas de leitura do VVPost (não gravam nada).', reads, true)] : []),
    ...(writes.length ? [gate(GATE_WRITE, 'Operar o VVPost', 'As outras ferramentas do VVPost que gravam ou chamam APIs.', writes, false)] : [])
  ]
}

export type GateOpening = { tool: McpTool; args: Record<string, unknown> } | { reply: unknown; isError: boolean }

/**
 * Abre a porta: a ferramenta pedida e os argumentos dela, ou a resposta pronta (help, ou o erro). Uma ferramenta que
 * grava nunca passa pela porta de leitura, para a marca de leitura da porta continuar verdadeira.
 */
export function openGate(gateName: string, sent: Record<string, unknown>, behind: readonly McpTool[]): GateOpening {
  const wanted = sent['tool']
  const allowed = behind.filter((t) => (gateName === GATE_READ ? readOnly(t) : !readOnly(t)))
  const tool = allowed.find((t) => t.name === wanted)
  if (!tool) {
    const other = behind.find((t) => t.name === wanted)
    const hint = other ? `${String(wanted)} vai pela ${gateName === GATE_READ ? GATE_WRITE : GATE_READ}` : `ferramentas desta porta: ${allowed.map((t) => t.name).join(', ')}`
    return { reply: { error: `ferramenta desconhecida nesta porta: ${String(wanted)}`, code: 'INVALID_ARGS', hint }, isError: true }
  }
  if (sent['help'] === true) return { reply: { tool: tool.name, description: tool.description, inputSchema: tool.inputSchema }, isError: false }
  const args = sent['args'] ?? {}
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return { reply: { error: 'args deve ser um objeto com os argumentos da ferramenta', code: 'INVALID_ARGS' }, isError: true }
  }
  return { tool, args: args as Record<string, unknown> }
}
