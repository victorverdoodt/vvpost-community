import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { validateProject } from '@vvpost/schemas'
import { isProjectDir, PROJECT_FILE, projectGitFolder, projectLayout, type ProjectGit, type WorkspaceProject } from '@vvpost/core/projects'
import { fastForward, git, isFatalGitError, isRepository, operation, repoNameFromUrl, repositoryRoot } from './git'
import { cleanRemote } from './page-repo'
import { t } from '../i18n'

/**
 * O Git de cada projeto do workspace (docs/git-workspace.md, Git de cada projeto). O campo git do vvpost.project.json diz
 * onde está o código: sem ele, o Git da raiz do workspace; com pasta, um Git próprio dentro da pasta do projeto (que o
 * Git da raiz ignora); com conector e repo, o repositório veio do conector Git. O Explorador, o `vvpost git`, o
 * `project_git` do MCP e o vvpost.repo das páginas de plugin chamam este módulo: o mesmo resultado nos quatro.
 */

/** O id do Compartilhado (a raiz do workspace) nas operações por projeto, como no MCP. */
export const SHARED = '/'

export type { GitFolderState, ProjectGitMode, ProjectGitStep, ProjectGitView, WorkspaceGitView } from '@shared/ipc'
import type { GitFolderState, ProjectGitMode, ProjectGitStep, ProjectGitView, WorkspaceGitView } from '@shared/ipc'

const quiet = async (dir: string, args: string[]): Promise<string | null> => {
  try {
    return (await git(dir, args)).trim() || null
  } catch (err) {
    if (isFatalGitError(err)) throw err
    return null
  }
}

export async function gitFolderState(dir: string): Promise<GitFolderState> {
  const empty: GitFolderState = { dir, repo: false, top: null, branch: null, head: null, defaultBranch: null, remote: null, name: null, changes: 0 }
  if (!existsSync(dir) || !(await isRepository(dir))) return empty
  const top = await repositoryRoot(dir).then((s) => s.trim(), () => dir)
  const [branch, head, originHead, origin, status] = await Promise.all([
    quiet(top, ['symbolic-ref', '--short', '-q', 'HEAD']),
    quiet(top, ['rev-parse', '-q', '--verify', 'HEAD^{commit}']),
    quiet(top, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']),
    quiet(top, ['remote', 'get-url', 'origin']),
    quiet(top, ['status', '--porcelain', '--', '.'])
  ])
  const remote = origin ? cleanRemote(origin) : null
  return {
    dir,
    repo: true,
    top,
    branch,
    head,
    // A principal: a do origin (origin/HEAD), ou a branch atual num repositório sem remoto, como o vvpost.repo.info().
    defaultBranch: originHead ? originHead.replace(/^origin\//, '') : branch,
    remote,
    name: (remote && repoNameFromUrl(remote)) || top.split(/[\\/]/).at(-1) || null,
    changes: status ? status.split('\n').filter(Boolean).length : 0
  }
}

function modeOf(project?: Pick<WorkspaceProject, 'git'>): ProjectGitMode {
  if (project?.git?.conector) return 'conector'
  if (project?.git?.pasta) return 'proprio'
  return 'raiz'
}

function steps(mode: ProjectGitMode, state: GitFolderState): ProjectGitStep[] {
  if (!state.repo) return ['init', 'connector', 'create']
  // Com Git e sem remoto, dá para criar no provedor e ligar; o projeto do Git da raiz pode ganhar Git próprio.
  if (!state.remote) return ['create', 'link']
  return mode === 'conector' ? [] : ['link']
}

/**
 * O Git do Compartilhado e de cada projeto do workspace de `dir` (a raiz ou a pasta de um projeto). `open` diz qual está
 * aberto: o projeto de `dir`, ou o Compartilhado quando `dir` é a raiz.
 */
export async function workspaceGit(dir: string): Promise<WorkspaceGitView> {
  const layout = projectLayout(dir)
  const rootState = await gitFolderState(layout.root)
  // O Compartilhado não "liga" a outro Git: ele é o da raiz.
  const shared: ProjectGitView = { id: SHARED, name: t('Compartilhado'), folder: '', mode: 'raiz', state: rootState, next: steps('raiz', rootState).filter((s) => s !== 'link') }
  const projects = await Promise.all(
    layout.projects.map(async (p): Promise<ProjectGitView> => {
      const mode = modeOf(p)
      const own = projectGitFolder(layout.root, p)
      const state = own ? await gitFolderState(own) : { ...rootState, dir: join(layout.root, p.folder) }
      return { id: p.id, name: p.name, folder: p.folder, mode, ...(p.git && { git: p.git }), state, next: steps(mode, state) }
    })
  )
  const inProject = isProjectDir(dir) ? layout.projects.find((p) => p.folder === basename(dir)) : undefined
  return { root: layout.root, open: inProject ? inProject.id : SHARED, shared, projects }
}

function findProject(root: string, id: string | undefined): WorkspaceProject | undefined {
  if (!id || id === SHARED) return undefined
  const layout = projectLayout(root)
  const project = layout.projects.find((p) => p.id === id)
  if (!project) {
    const known = layout.projects.map((p) => p.id).join(', ')
    throw new Error(t('projeto "{id}" não existe no workspace ({known})', { id, known: known || t('o workspace não tem projetos') }))
  }
  return project
}

/** A pasta do Git do projeto `id` (ou do Compartilhado): a de git.pasta, ou a raiz do workspace. */
export function projectGitDir(dir: string, id?: string): string {
  const root = projectLayout(dir).root
  const project = findProject(root, id)
  return (project && projectGitFolder(root, project)) ?? root
}

/** Normaliza a pasta pedida: "." ou um caminho relativo que fica dentro da pasta do projeto. */
export function normalizePasta(pasta: unknown): string {
  if (pasta === undefined || pasta === null || pasta === '') return '.'
  const text = String(pasta).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
  if (!text || text === '.') return '.'
  if (text.startsWith('/') || /^[a-zA-Z]:/.test(text) || text.split('/').some((p) => p === '..' || p === '' || p === '.')) {
    throw new Error(t('a pasta do Git fica dentro da pasta do projeto: {pasta}', { pasta: text }))
  }
  return text
}

/** Grava o campo git no vvpost.project.json do projeto (null tira), validando o arquivo inteiro antes. */
export async function writeProjectGit(root: string, id: string, value: ProjectGit | null): Promise<void> {
  const project = findProject(root, id)!
  const file = join(root, project.folder, PROJECT_FILE)
  const doc = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
  if (value) doc['git'] = value
  else delete doc['git']
  const valid = validateProject(doc)
  if (!valid.ok) throw new Error(t('{file}: {message}', { file: `${project.folder}/${PROJECT_FILE}`, message: valid.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ') }))
  await writeFile(file, `${JSON.stringify(doc, null, 2)}\n`)
}

/**
 * O Git da raiz não leva o Git próprio de um projeto: a pasta dele entra no .gitignore da raiz do workspace (uma linha
 * por pasta, sem repetir). Sem isso, `git add` na raiz gravaria a pasta como um repositório embutido.
 */
export async function ignoreInRoot(root: string, absolute: string): Promise<boolean> {
  const rel = relative(root, absolute).split(sep).join('/')
  if (!rel || rel.startsWith('..')) return false
  const line = `/${rel}/`
  const file = join(root, '.gitignore')
  const text = await readFile(file, 'utf8').catch(() => '')
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return false
  await writeFile(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${line}\n`)
  return true
}

/** Os Gits próprios de todos os projetos, ignorados na raiz (antes de iniciar o Git da raiz). */
async function ignoreAllOwn(root: string): Promise<void> {
  for (const p of projectLayout(root).projects) {
    const own = projectGitFolder(root, p)
    if (own) await ignoreInRoot(root, own)
  }
}

/** Sem user.name/user.email na máquina, o commit inicial sai com o nome do VVPost em vez de falhar. */
async function identity(dir: string): Promise<string[]> {
  const [name, email] = await Promise.all([quiet(dir, ['config', 'user.name']), quiet(dir, ['config', 'user.email'])])
  return [...(name ? [] : ['-c', 'user.name=VVPost']), ...(email ? [] : ['-c', 'user.email=vvpost@localhost'])]
}

/** Commit inicial com o que já está na pasta (vazio se não há nada), como o "Iniciar Git aqui" promete. */
async function initialCommit(dir: string): Promise<string | null> {
  await git(dir, ['add', '-A'])
  await git(dir, [...(await identity(dir)), 'commit', '-q', '--allow-empty', '-m', t('Início do repositório (VVPost)')])
  return quiet(dir, ['rev-parse', 'HEAD'])
}

export interface CommitResult {
  project: string
  dir: string
  /** Nada para commitar: o head ficou como estava. */
  committed: boolean
  head: string | null
  /** Quantos arquivos entraram no commit. */
  files: number
}

/**
 * Commita tudo o que mudou no Git do projeto (o próprio, ou o da raiz), como o "Commitar tudo" do painel Git: o
 * contrato que a central escreveu vira histórico antes de ela pedir uma execução ao VVBuilder, que trabalha sobre os
 * commits. Sem user.name/user.email na máquina, sai com o nome do VVPost. O push fica com a pessoa.
 */
export async function commitProjectGit(dir: string, id: string | undefined, message: string, opts: { paths?: readonly string[] } = {}): Promise<CommitResult> {
  const text = message.trim()
  if (!text) throw new Error(t('Escreva a mensagem do commit.'))
  const root = projectLayout(dir).root
  const project = findProject(root, id)
  const target = projectGitDir(root, project?.id)
  if (!(await isRepository(target))) throw new Error(t('O projeto não tem Git: project_git {op} inicia.', { op: '{ op: "init" }' }))
  // Com paths (os arquivos de contexto do iniciar_projeto), só eles entram: o que a pessoa deixou mudado na pasta fica.
  // :(literal): o caminho vale como escrito, nunca como padrão do Git (um "c*" ou ":(exclude)" não pega outros arquivos).
  const only = opts.paths?.length ? ['--', ...opts.paths.map((p) => `:(literal)${p}`)] : []
  await git(target, ['add', '-A', ...only])
  const staged = (await quiet(target, ['diff', '--cached', '--name-only', ...only]))?.split('\n').filter(Boolean) ?? []
  const base = { project: project?.id ?? SHARED, dir: target }
  if (!staged.length) return { ...base, committed: false, head: await quiet(target, ['rev-parse', '-q', '--verify', 'HEAD']), files: 0 }
  await git(target, [...(await identity(target)), 'commit', '-q', '-m', text.slice(0, 2000), ...only])
  return { ...base, committed: true, head: await quiet(target, ['rev-parse', 'HEAD']), files: staged.length }
}

export interface MergeResult {
  project: string
  dir: string
  branch: string
  /** A branch atual, que recebeu a outra. */
  into: string
  /** Já estava junto: nada mudou. */
  merged: boolean
  head: string | null
}

/**
 * Junta `branch` na branch atual do Git do projeto (a entrega que o VVBuilder deixou em vvbuilder/principal, por
 * exemplo): fast-forward quando dá, commit de merge quando a atual andou. Com conflito, o merge fica em andamento para
 * resolver nos arquivos (ou no painel Git) e lança; com mudança local que o merge sobrescreveria, o Git recusa antes.
 */
export async function mergeProjectGit(dir: string, id: string | undefined, branch: string): Promise<MergeResult> {
  const name = branch.trim()
  if (!name) throw new Error(t('Diga a branch a juntar.'))
  const root = projectLayout(dir).root
  const project = findProject(root, id)
  const target = projectGitDir(root, project?.id)
  if (!(await isRepository(target))) throw new Error(t('O projeto não tem Git: project_git {op} inicia.', { op: '{ op: "init" }' }))
  const tip = await quiet(target, ['rev-parse', '-q', '--verify', `refs/heads/${name}^{commit}`])
  if (!tip) throw new Error(t('Branch {name} não encontrada.', { name }))
  const into = (await quiet(target, ['symbolic-ref', '--short', '-q', 'HEAD'])) ?? 'HEAD'
  const base = { project: project?.id ?? SHARED, dir: target, branch: name, into }
  const before = await quiet(target, ['rev-parse', '-q', '--verify', 'HEAD^{commit}'])
  if (into === name || (before && (await isAncestor(target, tip, before)))) return { ...base, merged: false, head: before }
  try {
    await fastForward(target, name)
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err)
    if ((await operation(target)) === 'merge') {
      throw new Error(t('{name} entrou em {current} com conflito: resolva os arquivos no painel Git e conclua o merge (ou desfaça o merge lá).', { current: into, name }))
    }
    throw new Error(t('{name} não entrou em {current}: há mudanças na pasta que o merge sobrescreveria. Commite-as pelo painel Git e junte de novo. ({error})', { current: into, name, error }))
  }
  return { ...base, merged: true, head: await quiet(target, ['rev-parse', '-q', '--verify', 'HEAD']) }
}

async function isAncestor(dir: string, a: string, b: string): Promise<boolean> {
  try {
    await git(dir, ['merge-base', '--is-ancestor', a, b])
    return true
  } catch (err) {
    if (isFatalGitError(err)) throw err
    return false
  }
}

export interface InitResult {
  project: string
  dir: string
  /** Já era um repositório: nada mudou. */
  existed: boolean
  head: string | null
  /** O campo git gravado no vvpost.project.json (projeto com Git próprio). */
  git?: ProjectGit
}

/**
 * Inicia o Git: do Compartilhado (a raiz do workspace) ou de um projeto. Num projeto, `pasta` diz onde (padrão: o que o
 * vvpost.project.json já diz, ou "." a própria pasta); o campo git é gravado e a pasta entra no .gitignore da raiz.
 * Faz o commit inicial com o que já está lá. Uma pasta que já é repositório fica como está.
 */
export async function initProjectGit(dir: string, id?: string, opts: { pasta?: unknown } = {}): Promise<InitResult> {
  const root = projectLayout(dir).root
  const project = findProject(root, id)
  if (!project) {
    if (await isRepository(root)) return { project: SHARED, dir: root, existed: true, head: await quiet(root, ['rev-parse', '-q', '--verify', 'HEAD']) }
    await ignoreAllOwn(root)
    await git(root, ['init', '-q'])
    return { project: SHARED, dir: root, existed: false, head: await initialCommit(root) }
  }
  const pasta = project.git?.pasta && opts.pasta === undefined ? project.git.pasta : normalizePasta(opts.pasta)
  const target = pasta === '.' ? join(root, project.folder) : join(root, project.folder, ...pasta.split('/'))
  const value: ProjectGit = { ...project.git, pasta }
  // Pasta que já é a raiz de um repositório (não só dentro do Git da raiz): só liga.
  const top = existsSync(target) && (await isRepository(target)) ? await repositoryRoot(target).then((s) => s.trim(), () => null) : null
  const existed = !!top && samePath(top, target)
  if (!existed) await mkdir(target, { recursive: true })
  await ignoreInRoot(root, target)
  await writeProjectGit(root, project.id, value)
  if (existed) return { project: project.id, dir: target, existed: true, head: await quiet(target, ['rev-parse', '-q', '--verify', 'HEAD']), git: value }
  await git(target, ['init', '-q'])
  return { project: project.id, dir: target, existed: false, head: await initialCommit(target), git: value }
}

const samePath = (a: string, b: string): boolean => {
  // O nome real no disco: no Windows o tmpdir() vem curto (RUNNER~1) e o Git devolve o longo; links também se resolvem.
  const real = (p: string) => {
    try {
      return realpathSync.native(p)
    } catch {
      return p
    }
  }
  const norm = (p: string) => real(p).replace(/[\\/]+$/, '').replace(/\\/g, '/')
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b)
}

export interface CloneResult {
  project: string
  dir: string
  repo: string
  git: ProjectGit
  /** A branch que ficou no checkout (null: o repositório do provedor está vazio). */
  branch: string | null
}

/**
 * Clona `dono/nome` do conector na pasta do projeto (git.pasta; padrão: uma subpasta com o nome do repositório) e liga
 * o projeto a ele. Com a pasta vazia ou nova, `git clone`; com arquivos (o vvpost.project.json em pasta "."), init,
 * origin e checkout da principal por cima, sem apagar nada; um arquivo que o checkout sobrescreveria faz a operação falhar
 * antes de mexer. O Git usa as credenciais da máquina, como no painel Git.
 */
export async function cloneIntoProject(dir: string, id: string, repo: string, url: string, opts: { pasta?: unknown; conector?: 'github' } = {}): Promise<CloneResult> {
  const root = projectLayout(dir).root
  const project = findProject(root, id)
  // O Compartilhado clona na raiz do workspace: é como se começa de um repositório do VVPost que já existe.
  const pasta = !project ? '.' : opts.pasta === undefined ? normalizePasta(repo.split('/')[1]) : normalizePasta(opts.pasta)
  const target = !project ? root : pasta === '.' ? join(root, project.folder) : join(root, project.folder, ...pasta.split('/'))
  if (existsSync(target) && (await isRepository(target)) && samePath((await repositoryRoot(target)).trim(), target)) {
    throw new Error(t('{dir} já é um repositório Git: use link para ligar o projeto a ele.', { dir: relative(root, target) || '.' }))
  }
  if (project) await ignoreInRoot(root, target)
  const contents = existsSync(target) ? readdirSync(target) : []
  let branch: string | null
  if (!contents.length) {
    await mkdir(join(target, '..'), { recursive: true })
    await git(join(target, '..'), ['clone', '-q', '--', url, target.split(/[\\/]/).at(-1)!], { timeoutMs: 5 * 60_000 })
    branch = await quiet(target, ['symbolic-ref', '--short', '-q', 'HEAD'])
    if (!(await quiet(target, ['rev-parse', '-q', '--verify', 'HEAD']))) branch = null
  } else {
    await git(target, ['init', '-q'])
    await git(target, ['remote', 'add', 'origin', url])
    await git(target, ['fetch', '-q', 'origin'], { timeoutMs: 5 * 60_000 })
    const originHead = (await quiet(target, ['ls-remote', '--symref', 'origin', 'HEAD']))?.match(/ref: refs\/heads\/(\S+)/)?.[1] ?? null
    branch = originHead
    if (branch) await git(target, ['checkout', '-q', '-b', branch, '--track', `origin/${branch}`])
    else await initialCommit(target)
  }
  const value: ProjectGit = { pasta, conector: opts.conector ?? 'github', repo }
  if (project) await writeProjectGit(root, project.id, value)
  return { project: project?.id ?? SHARED, dir: target, repo, git: value, branch }
}

/**
 * Liga o projeto a um repositório que já existe: `repo` do conector (o origin da pasta passa a apontar para ele, se não
 * tem origin) e/ou a pasta do Git próprio. Não clona nem faz push: só grava o campo git.
 */
export async function linkProject(dir: string, id: string, opts: { pasta?: unknown; repo?: string; url?: string; conector?: 'github' }): Promise<{ project: string; git: ProjectGit; remote: string | null }> {
  const root = projectLayout(dir).root
  const project = findProject(root, id)
  if (!project) throw new Error(t('Escolha o projeto a ligar (o Compartilhado usa o Git da raiz).'))
  const pasta = opts.pasta === undefined ? (project.git?.pasta ?? '.') : normalizePasta(opts.pasta)
  const target = pasta === '.' ? join(root, project.folder) : join(root, project.folder, ...pasta.split('/'))
  const value: ProjectGit = { pasta, ...(opts.repo && { conector: opts.conector ?? 'github', repo: opts.repo }) }
  let remote: string | null = null
  if (existsSync(target) && (await isRepository(target)) && samePath((await repositoryRoot(target)).trim(), target)) {
    remote = await quiet(target, ['remote', 'get-url', 'origin'])
    if (!remote && opts.url) {
      await git(target, ['remote', 'add', 'origin', opts.url])
      remote = opts.url
    }
  } else if (opts.repo) {
    throw new Error(t('{dir} ainda não é um repositório Git: use clone para trazer {repo}, ou init antes.', { dir: relative(root, target) || '.', repo: opts.repo }))
  } else {
    throw new Error(t('{dir} ainda não é um repositório Git: use init para começar um.', { dir: relative(root, target) || '.' }))
  }
  await ignoreInRoot(root, target)
  await writeProjectGit(root, project.id, value)
  return { project: project.id, git: value, remote: remote && cleanRemote(remote) }
}

/** Projeto que volta a usar o Git da raiz: tira o campo git (a pasta e o repositório ficam no disco). */
export async function unlinkProject(dir: string, id: string): Promise<void> {
  const root = projectLayout(dir).root
  if (!findProject(root, id)) throw new Error(t('Escolha o projeto.'))
  await writeProjectGit(root, id, null)
}
