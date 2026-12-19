import type { CentralCliId } from './clis'

/**
 * A linha de comando e a leitura da saída de cada CLI da central, sem processo (o runner em session.ts abre o processo).
 * As duas recebem o prompt de sistema próprio da central no lugar do de código. Claude Code fica de pé entre as mensagens (`--input-format stream-json`): a mensagem mandada no meio do trabalho entra
 * na mesma sessão, como digitar no Claude Code enquanto ele trabalha. Codex roda um `exec` por turno e retoma a sessão;
 * a mensagem do meio espera o turno acabar.
 */

export interface CentralTurnConfig {
  cli: CentralCliId
  model?: string
  effort?: string
  /** A sessão da CLI para continuar (o session_id do Claude Code, o thread_id do Codex). */
  resume?: string
  /** O arquivo do MCP do app no formato do Claude Code. */
  mcpConfigFile: string
  /** A URL do MCP do app (Codex) e o token, se o servidor pede. */
  mcpUrl: string
  mcpToken?: string
  /** O arquivo com o prompt de sistema da central, no lugar do da CLI (Claude Code: --system-prompt-file; Codex:
   * model_instructions_file; plano aprendizados, C3). */
  instructionsFile: string
  /** Sem esteira (central/esteira.ts): a central trabalha como um Claude Code comum, com edição e terminal na pasta. */
  livre?: boolean
  ask?: boolean
  permissionFile?: string
  /** A pasta com os anexos da conversa: o Claude Code lê ali também (--add-dir); o Codex lê em qualquer pasta. */
  anexosDir?: string
}

/** O que a central faz enquanto trabalha, já sem o formato de cada CLI. */
export type CentralEvent =
  | { kind: 'session'; id: string }
  | { kind: 'text'; text: string }
  | { kind: 'tool'; name: string; hint?: string }
  | { kind: 'turnEnd'; error?: string; costUsd?: number; contextTokens?: number }
  /** O tamanho do contexto da última requisição (Claude Code). */
  | { kind: 'context'; tokens: number }
  /** A CLI confirmou que a mensagem da pessoa entrou na sessão (Claude Code com --replay-user-messages). */
  | { kind: 'received' }

/** As ferramentas da central no Claude Code com esteira: leitura e web; o MCP do VVPost inteiro, sem pedir; nada de shell nem edição. */
export const CLAUDE_TOOLS = 'Read,Glob,Grep,WebSearch,WebFetch,TodoWrite'
/** Sem esteira, as de um Claude Code comum: as de cima mais edição e terminal, na pasta do workspace. */
export const CLAUDE_TOOLS_LIVRE = 'Read,Glob,Grep,Edit,Write,Bash,WebSearch,WebFetch,TodoWrite'
export const MCP_NAME = 'vvpost'

/** O argv da CLI (sem o executável). O Claude Code recebe as mensagens pela entrada; o Codex, o prompt pela entrada ("-"). */
export function cliArgs(c: CentralTurnConfig): string[] {
  if (c.cli === 'claude-code') {
    return [
      '-p',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--verbose',
      // A mensagem que entra no meio do turno volta na saída: a tela confirma que a central recebeu (C2).
      '--replay-user-messages',
      '--strict-mcp-config',
      '--mcp-config',
      c.mcpConfigFile,
      '--system-prompt-file',
      c.instructionsFile,
      '--tools',
      c.livre ? CLAUDE_TOOLS_LIVRE : CLAUDE_TOOLS,
      '--allowedTools',
      c.livre && !c.ask ? `mcp__${MCP_NAME},Edit,Write,Bash` : `mcp__${MCP_NAME}`,
      '--permission-mode',
      c.ask ? 'default' : 'dontAsk',
      ...(c.ask && c.permissionFile ? ['--permission-prompt-tool', 'stdio', '--settings', c.permissionFile] : []),
      ...(c.anexosDir ? ['--add-dir', c.anexosDir] : []),
      ...(c.model ? ['--model', c.model] : []),
      ...(c.effort ? ['--effort', c.effort] : []),
      ...(c.resume ? ['--resume', c.resume] : [])
    ]
  }
  if (c.ask) return ['app-server', '--listen', 'stdio://']
  const toml = (v: string) => JSON.stringify(v)
  return [
    'exec',
    ...(c.resume ? ['resume'] : []),
    '--json',
    '--skip-git-repo-check',
    '--sandbox',
    c.livre ? 'workspace-write' : 'read-only',
    '-c',
    `mcp_servers.${MCP_NAME}.url=${toml(c.mcpUrl)}`,
    ...(c.mcpToken ? ['-c', `mcp_servers.${MCP_NAME}.http_headers={ Authorization = ${toml(`Bearer ${c.mcpToken}`)} }`] : []),
    '-c',
    `mcp_servers.${MCP_NAME}.tool_timeout_sec=600`,
    '-c',
    'approval_policy="never"',
    // O prompt de sistema da central no lugar das instruções de base do Codex (as de código), como no Claude Code.
    '-c',
    `model_instructions_file=${toml(c.instructionsFile)}`,
    ...(c.model ? ['-m', c.model] : []),
    ...(c.effort ? ['-c', `model_reasoning_effort=${toml(c.effort)}`] : []),
    ...(c.resume ? [c.resume] : []),
    '-'
  ]
}

/** A mensagem da pessoa na entrada do Claude Code (stream-json), uma por linha. */
export function claudeUserLine(text: string): string {
  return JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text }] } }) + '\n'
}

/**
 * Interromper a resposta sem matar a sessão (Claude Code em stream-json, o interrupt() do Agent SDK): o turno acaba, a
 * sessão continua, e o que a pessoa mandou antes ainda chega.
 */
export function claudeInterruptLine(id: string): string {
  return JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'interrupt' } }) + '\n'
}

/** O MCP do app no formato do --mcp-config do Claude Code. */
export function claudeMcpConfig(url: string, token?: string): string {
  return JSON.stringify({ mcpServers: { [MCP_NAME]: { type: 'http', url, ...(token && { headers: { Authorization: `Bearer ${token}` } }) } } }, null, 2)
}

/** Uma pista curta do que a ferramenta recebeu (o nome do projeto, o id da execução), sem o corpo inteiro. */
export function toolHint(input: unknown): string | undefined {
  if (!input || typeof input !== 'object') return undefined
  const o = input as Record<string, unknown>
  for (const k of ['name', 'project', 'id', 'job', 'titulo', 'op', 'path', 'pattern', 'query', 'texto', 'text', 'args']) {
    const v = o[k]
    if (typeof v === 'string' && v.trim()) return v.trim().replace(/\s+/g, ' ').slice(0, 80)
    if (typeof v === 'number') return String(v)
    if (Array.isArray(v) && v.length) return v.map(String).join(' ').slice(0, 80)
  }
  return undefined
}

/** O nome da ferramenta para a pessoa: sem o prefixo mcp__vvpost__. */
export const toolName = (raw: string) => (raw.startsWith('mcp__') ? raw.split('__').slice(2).join('__') || raw : raw)

function json(line: string): Record<string, unknown> | null {
  const s = line.trim()
  if (!s.startsWith('{')) return null
  try {
    const v = JSON.parse(s) as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** O tamanho do contexto do turno (tokens de entrada, com o cache), para a sessão recomeçar quando passar do teto (C8). */
function contextOf(usage: unknown, keys: readonly string[]): number | undefined {
  if (!usage || typeof usage !== 'object') return undefined
  const u = usage as Record<string, unknown>
  const n = keys.reduce((sum, k) => sum + (typeof u[k] === 'number' && Number.isFinite(u[k]) ? (u[k] as number) : 0), 0)
  return n > 0 ? n : undefined
}

/** Uma linha do stream-json do Claude Code. */
export function parseClaudeLine(line: string): CentralEvent[] {
  const m = json(line)
  if (!m) return []
  if (m['type'] === 'system' && m['subtype'] === 'init' && typeof m['session_id'] === 'string') return [{ kind: 'session', id: m['session_id'] }]
  // A mensagem da pessoa de volta (--replay-user-messages); o resultado de ferramenta também vem como "user", sem texto.
  if (m['type'] === 'user') {
    const msg = m['message'] as { content?: unknown } | undefined
    const blocks = Array.isArray(msg?.content) ? (msg!.content as Record<string, unknown>[]) : typeof msg?.content === 'string' ? [{ type: 'text' }] : []
    return blocks.some((b) => b['type'] === 'text') ? [{ kind: 'received' }] : []
  }
  if (m['type'] === 'assistant') {
    const msg = m['message'] as { content?: unknown; usage?: unknown } | undefined
    const out: CentralEvent[] = []
    // O usage da resposta é o de uma requisição: o tamanho do contexto agora (o do result soma o turno inteiro).
    const ctx = contextOf(msg?.usage, ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'])
    if (ctx) out.push({ kind: 'context', tokens: ctx })
    for (const b of Array.isArray(msg?.content) ? (msg!.content as Record<string, unknown>[]) : []) {
      if (b['type'] === 'text' && typeof b['text'] === 'string' && b['text'].trim()) out.push({ kind: 'text', text: b['text'] })
      if (b['type'] === 'tool_use' && typeof b['name'] === 'string') {
        const hint = toolHint(b['input'])
        out.push({ kind: 'tool', name: toolName(b['name']), ...(hint && { hint }) })
      }
    }
    return out
  }
  if (m['type'] === 'result') {
    const cost = typeof m['total_cost_usd'] === 'number' ? m['total_cost_usd'] : undefined
    const failed = m['is_error'] === true || (typeof m['subtype'] === 'string' && m['subtype'] !== 'success')
    const error = failed ? String(m['result'] ?? m['subtype'] ?? 'erro').slice(0, 500) : undefined
    return [{ kind: 'turnEnd', ...(error && { error }), ...(cost !== undefined && { costUsd: cost }) }]
  }
  return []
}

/** Uma linha do exec --json do Codex. */
export function parseCodexLine(line: string): CentralEvent[] {
  const m = json(line)
  if (!m) return []
  const item = m['item'] && typeof m['item'] === 'object' ? (m['item'] as Record<string, unknown>) : {}
  if (m['type'] === 'thread.started' && typeof m['thread_id'] === 'string') return [{ kind: 'session', id: m['thread_id'] }]
  if (m['type'] === 'item.started' && item['type'] === 'mcp_tool_call') {
    const hint = toolHint(item['arguments'])
    return [{ kind: 'tool', name: String(item['tool'] ?? '?'), ...(hint && { hint }) }]
  }
  if (m['type'] === 'item.completed' && item['type'] === 'agent_message' && typeof item['text'] === 'string' && item['text'].trim()) return [{ kind: 'text', text: item['text'] }]
  if (m['type'] === 'turn.completed') {
    // No Codex o input_tokens já conta o que veio do cache (cached_input_tokens é uma parte dele); soma as requisições
    // do turno, então passa do contexto de verdade quando há ferramentas, e a sessão recomeça um pouco antes.
    const ctx = contextOf(m['usage'], ['input_tokens'])
    return [{ kind: 'turnEnd', ...(ctx && { contextTokens: ctx }) }]
  }
  if (m['type'] === 'turn.failed') {
    const err = m['error'] as { message?: unknown } | undefined
    return [{ kind: 'turnEnd', error: String(err?.message ?? 'erro').slice(0, 500) }]
  }
  return []
}

export const parseLine = (cli: CentralCliId, line: string) => (cli === 'claude-code' ? parseClaudeLine(line) : parseCodexLine(line))
