import { isAbsolute, relative, resolve } from 'node:path'
import { codeRoot, repoRoot } from '@vvpost/core/docs/codemap'
import { ToolError, type McpTool, type ToolContext } from './tools'

/**
 * Paridade entre o terminal e o MCP (decisão do Victor, 07/12: o core é um só para que CLI, MCP e app não se comportem
 * de jeitos diferentes). Cada comando do `vvpost` tem aqui a ferramenta do MCP que faz o mesmo ou, para o que só faz
 * sentido com uma pessoa no terminal, o porquê. O que não tem ferramenta própria roda pelo `vvpost_cli`, que chama o
 * mesmo `main` do CLI no processo do MCP. O test/cli-mcp-paridade.test.ts lê os comandos do CLI e falha quando um deles
 * não está neste mapa: comando novo no terminal já nasce com o caminho pelo MCP.
 */
export const CLI_MCP_PARITY: Record<string, { tools: readonly string[] } | { human: string }> = {
  run: { tools: ['execute_dry_run', 'execute_flow'] },
  report: { tools: ['vvpost_cli'] },
  list: { tools: ['get_api_catalog'] },
  projects: { tools: ['list_projects'] },
  'projects new': { tools: ['create_project'] },
  git: { tools: ['project_git'] },
  migrate: { tools: ['vvpost_cli', 'backend_contract'] },
  doctor: { tools: ['check_readiness'] },
  validate: { tools: ['vvpost_cli'] },
  lint: { tools: ['lint_project'] },
  export: { tools: ['export_project'] },
  import: { tools: ['import_openapi', 'import_postman', 'import_collection', 'import_bundle'] },
  docs: { tools: ['generate_docs'] },
  'docs init': { tools: ['save_docs_project'] },
  'docs templates': { tools: ['get_docs_project'] },
  'docs types': { tools: ['vvpost_cli'] },
  'docs agents': { tools: ['vvpost_cli', 'install_agent_rules'] },
  'docs skills': { tools: ['vvpost_cli'] },
  'docs export': { tools: ['export_docs'] },
  'docs coverage': { tools: ['vvpost_cli'] },
  'docs asyncapi': { tools: ['vvpost_cli'] },
  'docs files': { tools: ['vvpost_cli'] },
  'docs translated': { tools: ['vvpost_cli'] },
  schema: { tools: ['edit_project'] },
  sync: { tools: ['sync_openapi', 'sync_code'] },
  call: { tools: ['execute_dry_run'] },
  search: { tools: ['search_docs'] },
  db: { tools: ['query_database'] },
  backend: { tools: ['backend_contract'] },
  guard: { tools: ['vvpost_cli'] },
  webhooks: { tools: ['list_webhook_events', 'get_webhook_event'] },
  mock: { human: 'sobe um servidor que fica no ar até o Ctrl+C; o agente lê as respostas de exemplo pelo get_source' },
  connect: { human: 'registra o próprio servidor MCP nos clientes de IA; a regra no AGENTS.md é o install_agent_rules' },
  secrets: { human: 'valor de segredo nunca passa pelo agente: a pessoa grava no cofre (setVariable com secret marca a variável)' },
  'secrets gen': { tools: ['vvpost_cli'] },
  'secrets engine-token': { human: 'o token que deixa um contêiner ler o cofre pelo Secret Engine: fica com a pessoa, que o põe no .env do VVBuilder' },
  login: { human: 'entrada da pessoa no Control Plane do VVPost Enterprise, pelo navegador' },
  plugin: { human: 'instalar, chaves e assinatura de quem publica plugin: ficam com a pessoa (buscar é o search_plugins)' },
  certify: { human: 'certificar é a pessoa dizendo que revisou: o agente lê o estado (certified no get_source, doc-certified-changed no lint_project) e nunca certifica' },
  release: { human: 'conferir o instalador baixado do VVPost, antes de instalar: é da pessoa, na máquina dela' }
}

/** Os comandos que o vvpost_cli roda: os do mapa que não têm ferramenta própria. */
export const CLI_TOOL_COMMANDS = Object.entries(CLI_MCP_PARITY)
  .filter(([, v]) => 'tools' in v && v.tools.includes('vvpost_cli'))
  .map(([k]) => k)

/** Só leem: rodam também com o servidor em --no-write. */
const READS = new Set(['validate', 'docs types', 'docs coverage', 'docs skills', 'docs agents', 'docs asyncapi', 'report'])
const READ_FLAGS = new Set(['--check', '--dry-run'])
/** Opções que o servidor fixa (o projeto da sessão) ou que gravam fora dele. */
const FIXED = new Set(['--workspace', '--project', '-w'])
const PATH_FLAGS = new Set(['--out', '-o', '--html', '--markdown', '--junit', '--json'])

function commandOf(args: string[]): string {
  if (args[0] === 'secrets' && args[1] === 'gen') return 'secrets gen'
  return args[0] === 'docs' && args[1] && !args[1].startsWith('-') ? `docs ${args[1]}` : (args[0] ?? '')
}

/** Arquivo de saída fora do projeto e do repositório que o contém: recusado (`-` é a saída padrão). */
function checkPaths(ctx: ToolContext, args: string[]): void {
  const roots = [repoRoot(ctx.workspaceDir), codeRoot(ctx.workspaceDir)]
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    const [flag, inline] = a.includes('=') ? [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)] : [a, undefined]
    if (FIXED.has(flag)) throw new ToolError(`${flag}: o projeto é o da sessão (list_projects { open } troca)`, { code: 'INVALID_ARGS' })
    if (!PATH_FLAGS.has(flag)) continue
    const value = inline ?? args[i + 1]
    if (!value || value === '-') continue
    const target = resolve(ctx.workspaceDir, value)
    const inside = roots.some((r) => {
      const rel = relative(r, target)
      return !rel.startsWith('..') && !isAbsolute(rel)
    })
    if (!inside) throw new ToolError(`${flag} ${value}: grave dentro do projeto ou do repositório`, { code: 'INVALID_ARGS' })
  }
}

export const vvpostCli: McpTool = {
  name: 'vvpost_cli',
  title: 'Comando do vvpost',
  description: `O mesmo comando do terminal, no processo do MCP: ${CLI_TOOL_COMMANDS.join(', ')}. args como no terminal (--json - para JSON; --help mostra as opções), sem --workspace.`,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['args'],
    properties: { args: { type: 'array', items: { type: 'string' }, description: 'Ex.: ["docs", "coverage", "--json", "-"]' } }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async call(input, ctx) {
    const args = Array.isArray(input['args']) ? (input['args'] as unknown[]).map(String) : []
    if (args[0] === 'vvpost') args.shift()
    const command = commandOf(args)
    const entry = CLI_MCP_PARITY[command] ?? CLI_MCP_PARITY[args[0] ?? '']
    if (!CLI_TOOL_COMMANDS.includes(command)) {
      const hint = !entry ? `comandos: ${CLI_TOOL_COMMANDS.join(', ')}` : 'human' in entry ? `fica com a pessoa: ${entry.human}` : `use ${entry.tools.join(' ou ')}`
      throw new ToolError(`"${command || '(vazio)'}" não roda pelo vvpost_cli: ${hint}`, { code: 'INVALID_ARGS' })
    }
    const help = args.includes('--help') || args.includes('-h')
    const writesFile = args.some((a, i) => PATH_FLAGS.has(a.split('=')[0]!) && (a.includes('=') ? a.split('=')[1] : args[i + 1]) !== '-')
    const reads = help || (!writesFile && (READS.has(command) || args.some((a) => READ_FLAGS.has(a)) || (command === 'guard' && !args.includes('--install'))))
    if (!reads) {
      if (ctx.readOnly) throw new ToolError('servidor MCP em modo somente leitura: nada é gravado no projeto', { code: 'BLOCKED' })
      if (ctx.reference) throw new ToolError(`o projeto "${ctx.reference.project}" é uma referência só para leitura`, { code: 'BLOCKED' })
      if (ctx.noWrite) throw new ToolError('a edição do projeto está desligada neste servidor MCP (--no-write)', { code: 'BLOCKED' })
    }
    checkPaths(ctx, args)
    const { main } = await import('../cli')
    let out = ''
    let err = ''
    // Os extratores dos plugins o servidor MCP já registrou: o comando não abre os processos de novo.
    const code = await main([...args, '--workspace', ctx.workspaceDir], {
      stdout: (s) => void (out += s),
      stderr: (s) => void (err += s),
      env: { ...process.env, VVPOST_NO_PLUGINS: '1' },
      cwd: ctx.workspaceDir,
      isTTY: false,
      appDir: '',
      ...(ctx.signal && { signal: ctx.signal })
    })
    const stdout = ctx.sanitizer.text(out.trim())
    let json: unknown
    try {
      json = stdout ? JSON.parse(stdout) : undefined
    } catch {
      json = undefined
    }
    return { command, exitCode: code, ...(json !== undefined ? { json } : stdout && { stdout }), ...(err.trim() && { stderr: ctx.sanitizer.text(err.trim()) }) }
  }
}

export const CLI_TOOLS: readonly McpTool[] = [vvpostCli]
