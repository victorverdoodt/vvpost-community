import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { projectLayout } from '@vvpost/core/projects'
import { git, isRepository, repositoryRoot } from './git'
import { FULL_NAME, githubProvider, type GitProvider } from './git-connector'
import { cloneIntoProject, commitProjectGit, initProjectGit, mergeProjectGit, linkProject, normalizePasta, projectGitDir, SHARED, unlinkProject, workspaceGit } from './project-git'
import { t } from '../i18n'

/**
 * Uma operação de Git de projeto, igual para o Explorador, o `vvpost git`, o `project_git` do MCP e o vvpost.repo das
 * páginas de plugin (docs/git-workspace.md, O mesmo setup pela tela, pela CLI e pelo MCP).
 */
export type ProjectGitOp = 'status' | 'init' | 'commit' | 'merge' | 'list' | 'create' | 'clone' | 'link' | 'unlink'
export const PROJECT_GIT_OPS: readonly ProjectGitOp[] = ['status', 'init', 'commit', 'merge', 'list', 'create', 'clone', 'link', 'unlink']

export interface ProjectGitInput {
  op: ProjectGitOp
  /** id do projeto; "/" ou ausente é o Compartilhado (a raiz). */
  project?: string
  /** init, clone, link, create: pasta do Git próprio, relativa à do projeto. */
  pasta?: string
  /** clone e link: dono/nome no conector. */
  repo?: string
  /** create: nome do repositório novo (padrão: o id do projeto, ou o nome da pasta do workspace). */
  name?: string
  /** create: organização dona (padrão: a conta da credencial). */
  owner?: string
  /** create: privado (padrão true). */
  private?: boolean
  description?: string
  /** commit: a mensagem. */
  message?: string
  /** merge: a branch que entra na atual. */
  branch?: string
  /** list: filtro por dono/nome e descrição. */
  query?: string
  limit?: number
}

export function isProjectGitOp(op: unknown): op is ProjectGitOp {
  return typeof op === 'string' && (PROJECT_GIT_OPS as readonly string[]).includes(op)
}

const isShared = (id: string | undefined) => !id || id === SHARED

export async function runProjectGit(dir: string, input: ProjectGitInput, provider: GitProvider = githubProvider()): Promise<unknown> {
  const root = projectLayout(dir).root
  const project = isShared(input.project) ? undefined : input.project
  switch (input.op) {
    case 'status':
      return workspaceGit(root)
    case 'init':
      return initProjectGit(root, project, { pasta: input.pasta })
    case 'commit':
      return commitProjectGit(root, project, input.message ?? '')
    case 'merge':
      return mergeProjectGit(root, project, input.branch ?? '')
    case 'list':
      return { provider: provider.id, repos: await provider.list({ ...(input.query && { query: input.query }), ...(input.limit && { limit: input.limit }) }) }
    case 'clone': {
      const repo = requireRepo(input.repo)
      return cloneIntoProject(root, project ?? SHARED, repo, provider.cloneUrl(repo), { ...(input.pasta !== undefined && { pasta: input.pasta }), conector: provider.id })
    }
    case 'link': {
      if (!project) throw new Error(t('O Compartilhado usa o Git da raiz: escolha um projeto para ligar.'))
      const repo = input.repo ? requireRepo(input.repo) : undefined
      return linkProject(root, project, { ...(input.pasta !== undefined && { pasta: input.pasta }), ...(repo && { repo, url: provider.cloneUrl(repo), conector: provider.id }) })
    }
    case 'unlink':
      if (!project) throw new Error(t('O Compartilhado usa o Git da raiz: escolha um projeto.'))
      await unlinkProject(root, project)
      return { project, git: null }
    case 'create': {
      const name = (input.name ?? project ?? root.split(/[\\/]/).at(-1) ?? '').trim()
      const created = await provider.create({ name, ...(input.owner && { owner: input.owner }), private: input.private !== false, ...(input.description && { description: input.description }) })
      const url = provider.cloneUrl(created.fullName)
      if (!project) {
        // O Compartilhado: inicia o Git da raiz se falta e põe o repositório novo como origin. O push fica com a pessoa.
        await initProjectGit(root)
        const remote = (await git(root, ['remote'])).split('\n').filter(Boolean)
        if (!remote.includes('origin')) await git(root, ['remote', 'add', 'origin', url])
        return { created, project: SHARED, origin: remote.includes('origin') ? 'mantido' : 'adicionado' }
      }
      const pasta = normalizePasta(input.pasta ?? projectLayout(root).projects.find((p) => p.id === project)?.git?.pasta ?? '.')
      const target = projectGitDir(root, project) === root ? join(root, folderOf(root, project), ...(pasta === '.' ? [] : pasta.split('/'))) : projectGitDir(root, project)
      const own = existsSync(target) && (await isRepository(target)) && (await repositoryRoot(target)).trim().replace(/\\/g, '/') === target.replace(/\\/g, '/')
      if (!own) await initProjectGit(root, project, { pasta })
      const linked = await linkProject(root, project, { pasta, repo: created.fullName, url, conector: provider.id })
      return { created, ...linked }
    }
  }
}

function folderOf(root: string, id: string): string {
  const p = projectLayout(root).projects.find((x) => x.id === id)
  if (!p) throw new Error(t('projeto "{id}" não existe no workspace ({known})', { id, known: projectLayout(root).projects.map((x) => x.id).join(', ') || t('o workspace não tem projetos') }))
  return p.folder
}

function requireRepo(repo: string | undefined): string {
  if (!repo || !FULL_NAME.test(repo)) throw new Error(t('Repositório inválido: {repo} (use dono/nome).', { repo: repo ?? '' }))
  return repo
}

/** O Git de um projeto novo: o da raiz, um novo na pasta do projeto, ou um repositório do conector (dono/nome). */
export type NewProjectGit = 'raiz' | 'novo' | string

/**
 * `vvpost projects new` / create_project com git / "Criar projeto novo" do Explorador: a subpasta com o
 * vvpost.project.json e, conforme `git`, nada mais (o da raiz), um Git próprio com commit inicial, ou o clone do conector.
 */
export async function newProject(
  dir: string,
  input: { name: string; description?: string; git?: NewProjectGit; pasta?: string },
  provider: GitProvider = githubProvider()
): Promise<{ project: string; folder: string; git: unknown }> {
  const { createProject } = await import('./projects')
  const { slug } = await import('../importers/postman')
  const root = projectLayout(dir).root
  const folder = await createProject(root, input.name, input.description)
  const id = projectLayout(root).projects.find((p) => join(root, p.folder) === folder)?.id ?? slug(input.name)
  const mode = input.git ?? 'raiz'
  if (mode === 'raiz') return { project: id, folder, git: null }
  if (mode === 'novo') return { project: id, folder, git: await initProjectGit(root, id, { pasta: input.pasta ?? '.' }) }
  const repo = requireRepo(mode)
  return { project: id, folder, git: await cloneIntoProject(root, id, repo, provider.cloneUrl(repo), { ...(input.pasta !== undefined && { pasta: input.pasta }), conector: provider.id }) }
}

/**
 * Os formatos de workspace que o assistente oferece (docs/git-workspace.md, Formatos do workspace). Todos cabem no mesmo
 * modelo: o Git da raiz guarda o Compartilhado e o campo git de cada projeto diz onde está o código dele.
 */
export type WorkspaceFormat = 'unico' | 'central' | 'separados' | 'hibrido'
export const WORKSPACE_FORMATS: readonly WorkspaceFormat[] = ['unico', 'central', 'separados', 'hibrido']

/** Como cada formato monta o Git: o da raiz (sim/não) e a pasta do Git próprio de cada projeto (null: o da raiz). */
export const FORMAT_GIT: Record<WorkspaceFormat, { root: boolean; pasta: string | null }> = {
  // Docs, VVPost e código no mesmo Git.
  unico: { root: true, pasta: null },
  // Um Git central de docs e VVPost; o código de cada projeto no Git dele, numa subpasta.
  central: { root: true, pasta: 'codigo' },
  // Cada projeto com o VVPost e o código no Git dele; a raiz é só a pasta que junta.
  separados: { root: false, pasta: '.' },
  // O Compartilhado é o repositório base; cada projeto tem o Git dele e estende o base (extends, herda:).
  hibrido: { root: true, pasta: '.' }
}

export interface WorkspaceSetupInput {
  format: WorkspaceFormat
  /** Projetos a criar já no formato (nomes). */
  projects?: string[]
  /** Começar de um repositório do VVPost que já existe (dono/nome), clonado como o Compartilhado. */
  base?: string
}

/** Monta o workspace de `dir` no formato pedido: o clone da base (se houver), o Git da raiz e os projetos. */
export async function setupWorkspace(dir: string, input: WorkspaceSetupInput, provider: GitProvider = githubProvider()) {
  const shape = FORMAT_GIT[input.format]
  if (!shape) throw new Error(t('Formato de workspace desconhecido: {format}', { format: String(input.format) }))
  const root = projectLayout(dir).root
  const steps: string[] = []
  if (input.base) {
    const repo = requireRepo(input.base)
    await cloneIntoProject(root, SHARED, repo, provider.cloneUrl(repo), { conector: provider.id })
    steps.push(t('base {repo} clonada como o Compartilhado', { repo }))
  }
  const projects: string[] = []
  for (const name of (input.projects ?? []).map((n) => n.trim()).filter(Boolean)) {
    const created = await newProject(root, { name, git: shape.pasta ? 'novo' : 'raiz', ...(shape.pasta && { pasta: shape.pasta }) }, provider)
    projects.push(created.project)
  }
  if (shape.root && !(await isRepository(root))) {
    await initProjectGit(root)
    steps.push(t('Git da raiz iniciado'))
  }
  return { format: input.format, root, projects, steps, git: await workspaceGit(root) }
}
