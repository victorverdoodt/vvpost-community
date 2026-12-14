import { projectLayout } from '@vvpost/core/projects'
import { ToolError, type McpTool } from './tools'

/**
 * project_git: o Git de cada projeto do workspace e o conector Git do GitHub, como o `vvpost git` e os botões do
 * Explorador (docs/git-workspace.md, O mesmo setup pela tela, pela CLI e pelo MCP). O projeto é o argumento project
 * de sempre ("/": o Compartilhado, a raiz). setup monta o workspace inteiro num formato numa chamada só.
 */
const projectGit: McpTool = {
  name: 'project_git',
  title: 'Git dos projetos e conector Git',
  description:
    'Git de cada projeto e conector GitHub; project é o projeto ("/": a raiz). ' +
    'op: status; account; init {pasta}; commit {message}; merge {branch}; list {query}; create {name, owner, private}; clone {repo, pasta}; link {repo, pasta}; unlink; ' +
    'setup {format: unico|central|separados|hibrido, projects, base} monta o workspace numa chamada. Push fica com a pessoa.',
  inputSchema: {
    type: 'object',
    required: ['op'],
    additionalProperties: false,
    properties: {
      op: { enum: ['status', 'account', 'init', 'commit', 'merge', 'list', 'create', 'clone', 'link', 'unlink', 'setup'] },
      pasta: { type: 'string', description: 'Pasta do Git, relativa ao projeto ("." padrão).' },
      repo: { type: 'string', description: 'dono/nome' },
      name: { type: 'string' },
      owner: { type: 'string' },
      private: { type: 'boolean' },
      query: { type: 'string' },
      message: { type: 'string' },
      branch: { type: 'string' },
      format: { enum: ['unico', 'central', 'separados', 'hibrido'] },
      projects: { type: 'array', items: { type: 'string' } },
      base: { type: 'string', description: 'Repo VVPost (dono/nome) clonado como base.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  async call(args, ctx) {
    const op = String(args['op'])
    const reads = op === 'status' || op === 'list' || op === 'account'
    if (!reads && (ctx.readOnly || ctx.noWrite)) throw new ToolError('a edição está desligada neste servidor MCP', { code: 'BLOCKED' })
    const [{ runProjectGit, setupWorkspace }, account] = await Promise.all([import('../workspace/project-git-op'), import('../workspace/github-account')])
    // A conta do GitHub entrada no VVPost (vvpost git login): o agente usa, mas nunca entra nem vê o token.
    if (op === 'account') return account.gitHubAccountStatus()
    await account.applyGitHubAuth()
    const layout = projectLayout(ctx.workspaceDir)
    const project = layout.current?.id ?? '/'
    try {
      if (op === 'setup') {
        if (typeof args['format'] !== 'string') throw new ToolError('setup pede format', { code: 'INVALID_ARGS', hint: 'unico, central, separados ou hibrido' })
        return await setupWorkspace(layout.root, {
          format: args['format'] as 'unico',
          ...(Array.isArray(args['projects']) && { projects: (args['projects'] as unknown[]).map(String) }),
          ...(typeof args['base'] === 'string' && { base: args['base'] })
        })
      }
      const str = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : undefined)
      return await runProjectGit(layout.root, {
        op: op as 'status',
        project,
        ...(str('pasta') !== undefined && { pasta: str('pasta') }),
        ...(str('repo') && { repo: str('repo') }),
        ...(str('name') && { name: str('name') }),
        ...(str('owner') && { owner: str('owner') }),
        ...(typeof args['private'] === 'boolean' && { private: args['private'] }),
        ...(str('query') && { query: str('query') }),
        ...(str('message') && { message: str('message') }),
        ...(str('branch') && { branch: str('branch') })
      })
    } catch (err) {
      if (err instanceof ToolError) throw err
      const code = (err as { code?: string }).code === 'NO_CREDENTIAL' ? 'BLOCKED' : 'VALIDATION'
      throw new ToolError((err as Error).message, { code, hint: code === 'BLOCKED' ? 'a pessoa entra no GitHub pelo VVPost (Entrar com GitHub ou vvpost git login) e a chamada repete' : 'project_git { op: "status" } mostra o Git de cada projeto' })
    }
  }
}

export const PROJECT_GIT_TOOLS: readonly McpTool[] = [projectGit]
