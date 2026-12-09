import { lstat, mkdir, open, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { projectGitFolder, projectLayout } from '@vvpost/core/projects'
import { changedOnDisk, versionOf } from './file-version'
import { git, isRepository, repositoryRoot } from './git'
import { t } from '../i18n'

/**
 * O grupo Código do Explorador (docs/interface.md, Explorador): a árvore da pasta do código do projeto aberto, uma pasta
 * por vez, sem o que o .gitignore ignora, e os arquivos de texto abertos e gravados numa aba. A pasta do código é a do
 * Git próprio do projeto (git.pasta), ou a pasta do projeto; num workspace sem projetos, a do workspace. Nada sai dela:
 * caminho com "..", absoluto, dentro de .git ou por um link que aponta para fora é recusado.
 */

export interface CodeEntry {
  name: string
  /** Relativo à pasta do código, com "/". */
  path: string
  dir: boolean
}

export interface CodeListing {
  /** A pasta do código, absoluta (o título da árvore). */
  root: string
  entries: CodeEntry[]
  /** A pasta tem mais entradas do que o limite: as primeiras ficam. */
  truncated: boolean
}

export interface CodeFile {
  file: string
  /** Texto do arquivo; vazio quando binário ou grande demais. */
  text: string
  /** Versão do texto lido (file-version): vai de volta na gravação. */
  version: string | null
  size: number
  binary?: true
  tooLarge?: true
}

/** Entradas lidas por pasta: uma pasta com dezenas de milhares de arquivos não trava a árvore. */
export const MAX_ENTRIES = 2000
/** Arquivo maior que isto abre como "grande demais" (o editor é de texto). */
export const MAX_FILE_BYTES = 1024 * 1024
/** Sem Git para dizer o que é ignorado, estas pastas ficam de fora (gerado ou dependência). */
const WITHOUT_GIT = new Set(['node_modules', 'dist', 'out', 'build', 'bin', 'obj', '.next', '.cache'])

/** A pasta do código do projeto aberto em `dir` (a raiz do workspace ou a pasta de um projeto). */
export function codeRoot(dir: string): string {
  const layout = projectLayout(dir)
  const current = layout.current
  if (!current) return resolve(dir)
  return projectGitFolder(layout.root, current) ?? join(layout.root, current.folder)
}

/** Normaliza o caminho pedido e confere que fica dentro da pasta do código (sem .git). */
export function codePath(root: string, file: unknown): { rel: string; abs: string } {
  const text = typeof file === 'string' ? file.trim().replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '') : ''
  if (text === '' || text === '.') return { rel: '', abs: resolve(root) }
  const parts = text.split('/')
  if (text.startsWith('/') || /^[a-zA-Z]:/.test(text) || parts.some((p) => p === '' || p === '.' || p === '..' || p === '.git')) {
    throw new Error(t('caminho fora da pasta do código: {file}', { file: text }))
  }
  return { rel: parts.join('/'), abs: join(resolve(root), ...parts) }
}

/** Confere, já no disco, que o caminho (resolvidos os links) continua dentro da pasta do código. */
async function inside(root: string, abs: string): Promise<void> {
  const [base, real] = await Promise.all([realpath(root), realpath(abs)])
  if (real !== base && !real.startsWith(base + sep)) throw new Error(t('caminho fora da pasta do código: {file}', { file: relative(root, abs) }))
}

/** Das entradas, as que o Git ignora (.gitignore, exclude e o global). Fora de um Git, nenhuma. */
async function ignoredBy(root: string, rels: string[]): Promise<Set<string> | null> {
  if (!(await isRepository(root).catch(() => false))) return null
  const ignored = new Set<string>()
  // check-ignore sai com 1 quando nada é ignorado; um erro aqui só deixa tudo à vista.
  for (let i = 0; i < rels.length; i += 200) {
    const chunk = rels.slice(i, i + 200)
    const out = await git(root, ['check-ignore', '--', ...chunk]).catch(() => '')
    for (const line of out.split('\n')) if (line.trim()) ignored.add(line.trim().replace(/\\/g, '/').replace(/\/$/, ''))
  }
  return ignored
}

/** Uma pasta da árvore do código: pastas primeiro, por nome. */
export async function listCodeDir(root: string, dir?: unknown): Promise<CodeListing> {
  const { rel, abs } = codePath(root, dir)
  if (rel) await inside(root, abs)
  const all = (await readdir(abs, { withFileTypes: true })).filter((e) => e.name !== '.git')
  const truncated = all.length > MAX_ENTRIES
  const items = all.slice(0, MAX_ENTRIES).map((e) => ({
    name: e.name,
    path: rel ? `${rel}/${e.name}` : e.name,
    dir: e.isDirectory()
  }))
  const ignored = await ignoredBy(
    root,
    items.map((e) => (e.dir ? `${e.path}/` : e.path))
  )
  const entries = items
    .filter((e) => (ignored ? !ignored.has(e.path) : !(e.dir && WITHOUT_GIT.has(e.name))))
    .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
  return { root: resolve(root), entries, truncated }
}

/** Um arquivo do código para a aba: texto e versão; binário ou grande demais, só o tamanho. */
export async function readCodeFile(root: string, file: unknown): Promise<CodeFile> {
  const { rel, abs } = codePath(root, file)
  if (!rel) throw new Error(t('caminho fora da pasta do código: {file}', { file: '.' }))
  await inside(root, abs)
  const info = await lstat(abs)
  if (!info.isFile()) throw new Error(t('{file} não é um arquivo', { file: rel }))
  if (info.size > MAX_FILE_BYTES) return { file: rel, text: '', version: null, size: info.size, tooLarge: true }
  const handle = await open(abs, 'r')
  try {
    const head = Buffer.alloc(Math.min(info.size, 8000))
    await handle.read(head, 0, head.length, 0)
    if (head.includes(0)) return { file: rel, text: '', version: null, size: info.size, binary: true }
  } finally {
    await handle.close()
  }
  const text = await readFile(abs, 'utf8')
  return { file: rel, text, version: versionOf(text), size: info.size }
}

/**
 * Grava um arquivo do código. Com `version`, só se o disco ainda tem o texto daquela versão (senão, a mudança de fora
 * não é sobrescrita); sem `version`, o arquivo é novo e não pode existir.
 */
export async function writeCodeFile(root: string, input: { file: unknown; text: unknown; version?: unknown }): Promise<{ file: string; version: string }> {
  const { rel, abs } = codePath(root, input.file)
  if (!rel) throw new Error(t('caminho fora da pasta do código: {file}', { file: '.' }))
  if (typeof input.text !== 'string') throw new Error(t('texto inválido'))
  const current = await readFile(abs, 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null
    throw err
  })
  if (typeof input.version === 'string') {
    if (current === null || versionOf(current) !== input.version) throw new Error(changedOnDisk(rel))
    await inside(root, abs)
  } else {
    if (current !== null) throw new Error(t('{file} já existe', { file: rel }))
    // A pasta mais próxima que já existe decide: um link para fora não leva o arquivo novo junto.
    let parent = dirname(abs)
    while (parent.length > resolve(root).length && !(await lstat(parent).then(() => true, () => false))) parent = dirname(parent)
    await inside(root, parent)
    await mkdir(dirname(abs), { recursive: true })
  }
  await writeFile(abs, input.text, 'utf8')
  return { file: rel, version: versionOf(input.text)! }
}

/**
 * Os arquivos com mudança não commitada dentro de `dir` (relativos a ela, com "/"), do Git que a contém: o que o
 * Explorador conta em cada grupo. Fora de um Git, nenhum.
 */
export async function changedFiles(dir: string): Promise<string[]> {
  if (!(await isRepository(dir).catch(() => false))) return []
  const top = (await repositoryRoot(dir)).trim()
  const out = await git(dir, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.']).catch(() => '')
  // O Git devolve a raiz já com os links resolvidos (o /tmp do macOS é /private/tmp).
  const base = relative(await realpath(top), await realpath(dir)).split(sep).join('/')
  const files: string[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!
    if (entry.length < 4) continue
    // Num renomeado (R/C), o caminho de origem vem no campo seguinte: fica de fora.
    if (entry[0] === 'R' || entry[0] === 'C') i++
    const path = entry.slice(3)
    if (!base) files.push(path)
    else if (path.startsWith(`${base}/`)) files.push(path.slice(base.length + 1))
  }
  return files
}
