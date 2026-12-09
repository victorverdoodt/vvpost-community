import { ToolError, type McpTool, type ToolContext } from './tools'

/**
 * O contrato do backend e a migração para `.obk` pelo MCP, nos mesmos passos do terminal (`vvpost backend init|sync|
 * migrate` e `vvpost migrate --obk`). Antes só existiam no CLI: o agente que migrava a documentação de um backend
 * para o formato atual ouvia que o MCP não gerava o contrato em lote e tinha de escrever objeto por objeto
 * (upsertBackend) ou pedir o terminal. O CLI segue a fonte: aqui ele roda no mesmo processo, com a saída em JSON.
 */

const ACTIONS = ['init', 'sync', 'migrate', 'project', 'import'] as const
type Action = (typeof ACTIONS)[number]

function blocked(ctx: ToolContext): void {
  if (ctx.readOnly) throw new ToolError('servidor MCP em modo somente leitura: nada é gravado no projeto', { code: 'BLOCKED' })
  if (ctx.reference) throw new ToolError(`o projeto "${ctx.reference.project}" é uma referência só para leitura: a mudança vai no repositório de origem`, { code: 'BLOCKED' })
  if (ctx.noWrite) throw new ToolError('a edição do projeto está desligada neste servidor MCP (--no-write)', { code: 'BLOCKED' })
}

/** `vvpost backend <sub>` no mesmo processo; os extratores dos plugins já foram registrados pelo servidor MCP. */
async function runBackend(ctx: ToolContext, argv: string[]): Promise<Record<string, unknown>> {
  const { backendCommand } = await import('../cli/backend')
  let out = ''
  let err = ''
  const code = await backendCommand([...argv, '--workspace', ctx.workspaceDir, '--json', '-'], {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    env: { ...process.env, VVPOST_NO_PLUGINS: '1' },
    cwd: ctx.workspaceDir,
    isTTY: false,
    appDir: '',
    ...(ctx.signal && { signal: ctx.signal })
  })
  const text = ctx.sanitizer.text(err.trim())
  let json: Record<string, unknown> = {}
  try {
    json = out.trim() ? (JSON.parse(out) as Record<string, unknown>) : {}
  } catch {
    json = { output: ctx.sanitizer.text(out.trim()) }
  }
  // 1 é o --check com o contrato atrás do código: é resposta, não erro.
  if (code === 2 || (code !== 0 && code !== 1)) throw new ToolError(text.replace(/^vvpost backend \w+: /, '') || `vvpost backend saiu com ${code}`)
  return { ...json, ...(text && { warnings: text.split('\n').filter(Boolean) }), ...(code === 1 && { behind: true }) }
}

export const backendContract: McpTool = {
  name: 'backend_contract',
  title: 'Contrato do backend e migração para .obk',
  description:
    'Em lote, como o vvpost backend: init grava o contrato.obk do código; sync refaz o extraído; migrate e project passam o vvpost.backend.json e o projeto em JSON a .obk; import traz a AsyncAPI (spec) como declared. check só relata.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: { type: 'string', enum: [...ACTIONS] },
      kinds: { type: 'array', items: { type: 'string' }, description: 'Só esses tipos (table, route).' },
      check: { type: 'boolean' },
      force: { type: 'boolean', description: 'init sobre o contrato atual.' },
      spec: { type: 'string' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    const action = args['action'] as Action
    if (!ACTIONS.includes(action)) throw new ToolError(`action: ${ACTIONS.join(', ')}`, { code: 'INVALID_ARGS' })
    const check = args['check'] === true
    if (!check) blocked(ctx)
    if (action === 'project') {
      const { migrateToObk } = await import('../project/migrate-obk')
      const r = await migrateToObk(ctx.workspaceDir, { dryRun: check })
      return { ...r, written: !check, ...(!r.converted.length && !r.skipped.length && { note: 'nenhum arquivo em JSON para converter' }) }
    }
    if (action === 'import') {
      const spec = typeof args['spec'] === 'string' ? args['spec'].trim() : ''
      if (!spec) throw new ToolError('import pede spec: o caminho da AsyncAPI', { code: 'INVALID_ARGS' })
      const argv = ['import', spec, ...(check ? ['--check'] : [])]
      return { action, ...(await runBackend(ctx, argv)) }
    }
    const kinds = Array.isArray(args['kinds']) ? (args['kinds'] as unknown[]).filter((k): k is string => typeof k === 'string' && !!k.trim()) : []
    const argv: string[] = [action, ...kinds.flatMap((k) => ['--kind', k.trim()])]
    if (check) argv.push('--check')
    if (args['force'] === true) {
      if (action !== 'init') throw new ToolError('force só vale no init', { code: 'INVALID_ARGS' })
      argv.push('--force')
    }
    const r = await runBackend(ctx, argv)
    return { action, ...r }
  }
}

export const BACKEND_TOOLS: readonly McpTool[] = [backendContract]
