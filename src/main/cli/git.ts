import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { enclosingProjectDir, projectLayout } from '@vvpost/core/projects'
import { inLocale } from './help-en'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda em inglês fica logo abaixo.
const HELP_PT = `Uso: vvpost git <operação> [opções]

O Git de cada projeto do workspace (o campo git do vvpost.project.json) e o conector Git do GitHub. O mesmo que os
botões do Explorador e a ferramenta project_git do MCP.

  login [--token]              entra com a conta do GitHub no VVPost: mostra um código para autorizar em github.com
                               (--token: cola um token pessoal, lido sem eco ou do stdin)
  logout                       sai da conta do GitHub do VVPost (o token sai do cofre)
  whoami                       a conta do GitHub em uso: a do VVPost ou a da máquina
  status                       o Git do Compartilhado e de cada projeto (da raiz, próprio ou do conector)
  init [--project id]          inicia o Git (o da raiz, sem --project) com o commit inicial do que já está na pasta
  commit -m <mensagem> [--project id]  commita tudo o que mudou no Git do projeto (o push fica com você)
  merge <branch> [--project id]  junta a branch na atual (fast-forward ou merge; com conflito, resolva no painel Git)
       [--pasta p]             num projeto, a pasta do Git próprio (padrão "." a pasta do projeto)
  repos [--query texto]        os repositórios do GitHub da credencial desta máquina
  create [nome] [--project id] cria um repositório no GitHub (privado; --public para público, --owner org) e liga
  clone <dono/nome> [--project id] [--pasta p]
                               clona no projeto e liga (sem --project: na raiz do workspace, como base)
  link [dono/nome] --project id [--pasta p]
                               liga o projeto a um Git que já está na pasta (e ao repositório do conector)
  unlink --project id          o projeto volta a usar o Git da raiz (nada é apagado)
  setup <formato> [--projects a,b] [--base dono/nome]
                               monta o workspace num formato: unico, central, separados ou hibrido

A credencial do GitHub é a conta entrada no VVPost (vvpost git login, ou Entrar com GitHub no app) e, sem ela, a da
máquina: GH_TOKEN, o gh auth login ou a que o Git já guarda. O token fica no cofre do sistema e não vai para o
workspace nem para o VVBuilder. Push fica com a pessoa (painel Git ou git push).

  --workspace, --json -        como nos outros comandos
`

// i18n-ignore-next-line: a ajuda em inglês.
const HELP_EN = `Usage: vvpost git <operation> [options]

The Git of each workspace project (the git field of vvpost.project.json) and the GitHub Git connector. The same as the
Explorer buttons and the project_git MCP tool.

  login [--token]              signs in to GitHub inside VVPost: shows a code to authorize at github.com
                               (--token: paste a personal token, read without echo or from stdin)
  logout                       signs out of VVPost's GitHub account (the token leaves the vault)
  whoami                       the GitHub account in use: VVPost's or the machine's
  status                       the Git of Shared and of each project (root, own or from the connector)
  init [--project id]          starts Git (the root's, without --project) with an initial commit of what is there
  commit -m <message> [--project id]  commits everything that changed in the project's Git (pushing stays with you)
  merge <branch> [--project id]  merges the branch into the current one (fast-forward or merge; resolve conflicts in the Git panel)
       [--pasta p]             in a project, the folder of its own Git (default "." the project folder)
  repos [--query text]         the GitHub repositories of this machine's credential
  create [name] [--project id] creates a GitHub repository (private; --public for public, --owner org) and links it
  clone <owner/name> [--project id] [--pasta p]
                               clones into the project and links it (without --project: at the workspace root, as base)
  link [owner/name] --project id [--pasta p]
                               links the project to a Git already in the folder (and to the connector repository)
  unlink --project id          the project goes back to the root Git (nothing is deleted)
  setup <format> [--projects a,b] [--base owner/name]
                               sets the workspace up in a format: unico, central, separados or hibrido

The GitHub credential is the account signed in to VVPost (vvpost git login, or Sign in with GitHub in the app) and,
without it, the machine's: GH_TOKEN, gh auth login or the one Git already stores. The token stays in the system vault
and never goes into the workspace or VVBuilder. Push stays with the person (Git panel or git push).

  --workspace, --json -        as in the other commands
`

// i18n-ignore-next-line: a ajuda em inglês fica logo abaixo.
const NEW_PT = `Uso: vvpost projects new <nome> [--git raiz|novo|dono/nome] [--pasta p] [--description texto]

Cria um projeto no workspace (subpasta com vvpost.project.json, o id vem do nome) e escolhe o Git do código dele:
  raiz        o Git da raiz do workspace (padrão)
  novo        um Git próprio na pasta do projeto (ou em --pasta), com o commit inicial
  dono/nome   clona o repositório do GitHub na pasta do projeto (--pasta; padrão: o nome do repositório)
`

// i18n-ignore-next-line: a ajuda em inglês.
const NEW_EN = `Usage: vvpost projects new <name> [--git raiz|novo|owner/name] [--pasta p] [--description text]

Creates a workspace project (a subfolder with vvpost.project.json, the id comes from the name) and picks its code's Git:
  raiz        the workspace root Git (default)
  novo        its own Git in the project folder (or in --pasta), with an initial commit
  owner/name  clones the GitHub repository into the project folder (--pasta; default: the repository name)
`

export const gitHelp = (): string => inLocale(HELP_PT, HELP_EN)
export const projectsNewHelp = (): string => inLocale(NEW_PT, NEW_EN)

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  pasta: { type: 'string' },
  query: { type: 'string' },
  message: { type: 'string', short: 'm' },
  limit: { type: 'string' },
  owner: { type: 'string' },
  public: { type: 'boolean' },
  token: { type: 'boolean' },
  description: { type: 'string' },
  projects: { type: 'string' },
  base: { type: 'string' },
  git: { type: 'string' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

function rootOf(io: Io, workspace: string | undefined): string {
  const folder = resolve(io.cwd, workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Error(t('workspace não encontrado: {folder}', { folder }))
  const base = workspace === undefined && io.env['VVPOST_WORKSPACE'] === undefined && !enclosingProjectDir(folder) ? workspaceFor(folder) : folder
  return projectLayout(enclosingProjectDir(base) ?? base).root
}

/** vvpost git login | logout | whoami: a conta do GitHub no VVPost. */
async function accountCommand(op: 'login' | 'logout' | 'whoami', withToken: boolean, asJson: boolean, io: Io): Promise<number> {
  const m = await import('../workspace/github-account')
  const show = (status: Awaited<ReturnType<typeof m.gitHubAccountStatus>>) => {
    if (asJson) return io.stdout(`${JSON.stringify(status, null, 2)}\n`)
    const a = status.account
    io.stdout(`${a ? (a.source === 'vvpost' ? t('GitHub: {login} (conta do VVPost)', { login: a.login }) : t('GitHub: {login} (credencial da máquina)', { login: a.login })) : t('GitHub: sem conta. Entre com vvpost git login.')}\n`)
  }
  try {
    if (op === 'whoami') {
      show(await m.gitHubAccountStatus({ env: io.env }))
      return 0
    }
    if (op === 'logout') {
      await m.forgetGitHubAccount(io.env)
      show(await m.gitHubAccountStatus({ env: io.env }))
      return 0
    }
    if (withToken || !m.githubClientId(io.env)) {
      if (!io.readSecret) throw new Error(t('sem terminal para ler o token: passe pelo stdin'))
      if (!withToken) io.stderr(`${t('O login de um clique ainda não está disponível nesta versão: cole um token pessoal (repo e read:org).')}\n`)
      await m.saveGitHubToken(await io.readSecret(t('Token do GitHub: ')), { env: io.env })
    } else {
      const code = await m.startDeviceLogin({ env: io.env })
      io.stderr(`${t('Abra {uri} e digite o código {code}. Esperando a autorização…', { uri: code.verificationUri, code: code.userCode })}\n`)
      await io.openExternal?.(code.verificationUri).catch(() => undefined)
      await m.finishDeviceLogin(code, { env: io.env, ...(io.signal && { signal: io.signal }) })
    }
    show(await m.gitHubAccountStatus({ env: io.env }))
    return 0
  } catch (err) {
    io.stderr(`vvpost git ${op}: ${(err as Error).message}\n`)
    return 1
  }
}

async function provider(io: Io) {
  const [{ githubProvider }, { gitHubToken, applyGitHubAuth }] = await Promise.all([import('../workspace/git-connector'), import('../workspace/github-account')])
  // O clone e o fetch do Git deste processo autenticam pela conta do VVPost, quando há.
  await applyGitHubAuth(io.env)
  return githubProvider({ token: () => gitHubToken(io.env), ...(io.env['VVPOST_GITHUB_API'] && { api: io.env['VVPOST_GITHUB_API'] }) })
}

type Parsed = { values: Record<string, string | boolean | undefined>; positionals: string[] }

function parse(argv: string[], label: string, io: Io): Parsed | null {
  try {
    return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true }) as Parsed
  } catch (err) {
    io.stderr(`${label}: ${(err as Error).message}\n`)
    return null
  }
}

export async function gitCommand(argv: string[], io: Io): Promise<number> {
  const parsed = parse(argv, 'vvpost git', io)
  if (!parsed) return 2
  const { values, positionals } = parsed
  const op = positionals[0]
  if (values['help'] || !op || op === 'help') {
    io.stdout(gitHelp())
    return op || values['help'] ? 0 : 2
  }
  if (op === 'login' || op === 'logout' || op === 'whoami') return accountCommand(op, values['token'] === true, values['json'] === '-', io)
  const { isProjectGitOp, runProjectGit, setupWorkspace, WORKSPACE_FORMATS } = await import('../workspace/project-git-op')
  const asJson = values['json'] === '-'
  const str = (k: string) => (typeof values[k] === 'string' ? (values[k] as string) : undefined)
  const project = str('project') ?? io.env['VVPOST_PROJECT']
  try {
    const root = rootOf(io, str('workspace'))
    let result: unknown
    if (op === 'setup') {
      const format = positionals[1]
      if (!format || !(WORKSPACE_FORMATS as readonly string[]).includes(format)) throw new Error(t('use vvpost git setup <{formats}>', { formats: WORKSPACE_FORMATS.join('|') }))
      const projects = str('projects')?.split(',').map((s) => s.trim()).filter(Boolean)
      result = await setupWorkspace(root, { format: format as (typeof WORKSPACE_FORMATS)[number], ...(projects && { projects }), ...(str('base') && { base: str('base') }) }, await provider(io))
    } else {
      const name = op === 'repos' ? 'list' : op
      if (!isProjectGitOp(name)) throw new Error(t('operação desconhecida "{op}" (status, init, commit, merge, repos, create, clone, link, unlink ou setup)', { op }))
      const repo = name === 'clone' || name === 'link' ? positionals[1] : undefined
      const limit = str('limit') ? Number(str('limit')) : undefined
      result = await runProjectGit(
        root,
        {
          op: name,
          ...(project && { project }),
          ...(str('pasta') !== undefined && { pasta: str('pasta') }),
          ...(repo && { repo }),
          ...(name === 'merge' && positionals[1] && { branch: positionals[1] }),
          ...(name === 'create' && positionals[1] && { name: positionals[1] }),
          ...(str('owner') && { owner: str('owner') }),
          ...(values['public'] === true && { private: false }),
          ...(str('description') && { description: str('description') }),
          ...(str('query') && { query: str('query') }),
          ...(str('message') && { message: str('message') }),
          ...(limit && Number.isInteger(limit) && { limit })
        },
        await provider(io)
      )
    }
    io.stdout(asJson ? `${JSON.stringify(result, null, 2)}\n` : `${describe(op, result)}\n`)
    return 0
  } catch (err) {
    io.stderr(`vvpost git ${op}: ${(err as Error).message}\n`)
    return 1
  }
}

export async function projectsNewCommand(argv: string[], io: Io): Promise<number> {
  const parsed = parse(argv, 'vvpost projects new', io)
  if (!parsed) return 2
  const { values, positionals } = parsed
  if (values['help']) {
    io.stdout(projectsNewHelp())
    return 0
  }
  const name = positionals.join(' ').trim()
  if (!name) {
    io.stderr(`vvpost projects new: ${t('use vvpost projects new <nome> [--git raiz|novo|dono/nome]')}\n`)
    return 2
  }
  const str = (k: string) => (typeof values[k] === 'string' ? (values[k] as string) : undefined)
  try {
    const { newProject } = await import('../workspace/project-git-op')
    const result = await newProject(rootOf(io, str('workspace')), { name, ...(str('description') && { description: str('description') }), ...(str('git') && { git: str('git') }), ...(str('pasta') !== undefined && { pasta: str('pasta') }) }, await provider(io))
    io.stdout(values['json'] === '-' ? `${JSON.stringify(result, null, 2)}\n` : `${t('Projeto {id} criado em {folder}.', { id: result.project, folder: result.folder })}\n`)
    return 0
  } catch (err) {
    io.stderr(`vvpost projects new: ${(err as Error).message}\n`)
    return 1
  }
}

type View = { id: string; name: string; mode: string; git?: { pasta?: string; repo?: string }; state: { repo: boolean; branch: string | null; remote: string | null; changes: number }; next: string[] }

/** O resultado em texto, para a pessoa no terminal; o --json - traz tudo. */
function describe(op: string, result: unknown): string {
  const r = result as Record<string, unknown>
  if (op === 'status' || op === 'setup') {
    const view = (op === 'setup' ? r['git'] : r) as { root: string; shared: View; projects: View[] }
    return [`Workspace ${view.root}`, ...[view.shared, ...view.projects].map(line)].join('\n')
  }
  if (op === 'repos') {
    const repos = (r['repos'] as { fullName: string; private: boolean; description: string | null }[]) ?? []
    return repos.length ? repos.map((x) => `${x.fullName}${x.private ? `  (${t('privado')})` : ''}${x.description ? `  ${x.description}` : ''}`).join('\n') : t('Nenhum repositório.')
  }
  return JSON.stringify(result, null, 2)
}

function line(v: View): string {
  const where = v.mode === 'raiz' ? t('Git: o da raiz') : v.mode === 'conector' ? t('Git: {repo} (conector, em {pasta})', { repo: v.git?.repo ?? '', pasta: v.git?.pasta ?? '.' }) : t('Git: próprio, em {pasta}', { pasta: v.git?.pasta ?? '.' })
  const state = v.state.repo ? `${v.state.branch ?? 'HEAD'}${v.state.remote ? ` ${v.state.remote}` : ` ${t('(sem remoto)')}`}${v.state.changes ? ` ${t('{n} alterado(s)', { n: v.state.changes })}` : ''}` : t('sem Git')
  const next = v.next.length ? `  ${t('próximo: {steps}', { steps: v.next.join(', ') })}` : ''
  return `  ${v.id === '/' ? t('Compartilhado') : `${v.id}  ${v.name}`}  ${where}  ${state}${next}`
}
