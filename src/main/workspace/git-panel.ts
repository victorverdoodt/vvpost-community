import { readdir, realpath, stat } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import type { GitRepoChoice } from '@shared/ipc'
import { t } from '../i18n'
import { git, isRepository, repositoryRoot } from './git'

/**
 * O repositório que o painel Git mostra. Um workspace pode ter Gits dentro dele (o de um projeto, a pasta de onde um
 * job do VVBuilder saiu): o painel abre na raiz e a pessoa troca para um deles, sem trocar o workspace. Foi o caso do
 * Victor: o Trazer levou a branch para o Git de E:\Work\Zappts\elfa-medalhao-esmeralda, e o painel, preso ao Git de
 * E:\Work\Zappts, não tinha como mostrá-la.
 */


const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor'])

/** Os Gits dentro do workspace, até dois níveis abaixo da raiz, sem pastas ocultas nem de dependências. */
export async function nestedRepos(root: string, opts: { depth?: number; max?: number } = {}): Promise<string[]> {
  const depth = opts.depth ?? 2
  const max = opts.max ?? 40
  const found: string[] = []
  const walk = async (dir: string, level: number): Promise<void> => {
    if (level > depth || found.length >= max) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (found.length >= max) return
      if (!e.isDirectory() || e.name.startsWith('.') || SKIP.has(e.name)) continue
      const sub = join(dir, e.name)
      if (await hasGit(sub)) found.push(sub)
      // Um Git dentro de outro Git que não é a raiz já basta: os submódulos dele ficam com ele.
      else await walk(sub, level + 1)
    }
  }
  await walk(root, 1)
  return found.sort((a, b) => a.localeCompare(b))
}

async function hasGit(dir: string): Promise<boolean> {
  try {
    await stat(join(dir, '.git'))
    return true
  } catch {
    return false
  }
}

async function same(a: string, b: string): Promise<boolean> {
  const real = async (p: string) => {
    const r = await realpath(p).catch(() => resolve(p))
    return process.platform === 'win32' ? r.toLowerCase() : r
  }
  return (await real(a)) === (await real(b))
}

/** A pasta pedida para o painel: tem de estar no workspace e ser a raiz de um Git. Devolve a raiz, como o Git a diz. */
export async function checkPanelRepo(root: string, dir: string): Promise<string> {
  if (!isAbsolute(dir)) throw new Error(t('A pasta do repositório não é absoluta ({path}).', { path: dir }))
  const rel = relative(await realpath(root).catch(() => root), await realpath(dir).catch(() => dir))
  if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(t('{path} fica fora do workspace aberto: abra essa pasta com Trocar pasta.', { path: dir }))
  if (!(await isRepository(dir).catch(() => false))) throw new Error(t('{path} não é um repositório Git.', { path: dir }))
  const top = await repositoryRoot(dir)
  if (!(await same(top, dir))) throw new Error(t('{path} fica dentro do Git de {root}: escolha a pasta do repositório.', { path: dir, root: top }))
  return dir
}

/** A raiz e os Gits dentro dela, para a lista do painel. */
export async function repoChoices(root: string): Promise<GitRepoChoice[]> {
  const branchOf = (dir: string) =>
    git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD']).then(
      (b) => b.trim() || null,
      () => null
    )
  const nested = await nestedRepos(root)
  return [
    { dir: root, label: t('Workspace ({name})', { name: basename(root) }), branch: await branchOf(root) },
    ...(await Promise.all(nested.map(async (dir) => ({ dir, label: relative(root, dir).split('\\').join('/'), branch: await branchOf(dir) }))))
  ]
}
