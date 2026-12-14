import { execFile } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import type { PluginManifest } from '@vvpost/schemas'
import { t } from '../i18n'
import { writeZip } from './archive'
import { ensureBuildKit } from './buildkit'
import { pluginGitEnv } from './git-auth'
import { runBundle } from './bundle'
import { readManifest } from './manager'
import type { Fetcher } from './registry'
import { sha256Hex } from './registry'
import { INSTALL_RECORD, listPluginFiles, SIGNATURE_FILE } from './signature'

/**
 * Catálogo de plugins: montar um plugin a partir do repositório do autor.
 *
 * O índice prende cada versão a um commit. O VVPost busca só esse commit (sem hooks, submódulos, LFS
 * nem links), monta o plugin por uma receita que ele mesmo conhece (`build` no manifesto: `none`, `npm`
 * ou `bundle`, nunca um comando do autor) e empacota o resultado num .zip canônico. O SHA-256 desse pacote
 * é o `artifactSha256` do índice: o CI do índice e o app de quem instala chegam ao mesmo número, ou a
 * instalação para.
 */

export type BuildRecipe = 'none' | 'npm' | 'bundle'

export interface PluginSourceRef {
  repository: string
  /** SHA-1 completo do commit. */
  commit: string
  /** Pasta do plugin no repositório (monorepo); padrão: a raiz. */
  path?: string
}

export interface SourceOptions {
  /** Executável do git (padrão: git do sistema). */
  git?: string
  /** Aceita repositório local (caminho ou file://): só para testes e índices em pasta. */
  allowLocal?: boolean
  signal?: AbortSignal
}

export interface BuildOptions {
  /** Executável do npm (padrão: VVPOST_NPM ou npm do sistema). */
  npm?: string
  /** Registro do npm de onde as dependências podem vir (padrão: registry.npmjs.org). */
  registry?: string
  /** Pasta do kit de build da receita bundle (padrão: defaultBuildKitDir). */
  buildKitDir?: string
  /** Quem baixa o kit de build (padrão: fetch). */
  fetcher?: Fetcher
  signal?: AbortSignal
}

export interface BuiltPlugin {
  dir: string
  manifest: PluginManifest
  recipe: BuildRecipe
  /** Dependências com script de instalação: o script não rodou (--ignore-scripts). */
  installScripts: string[]
}

export interface CanonicalPackage {
  zip: Buffer
  sha256: string
  files: string[]
}

export class SourceBuildError extends Error {}

const COMMIT = /^[0-9a-f]{40}$/
const SUBPATH = /^(\.|[A-Za-z0-9_][A-Za-z0-9_.-]*(\/[A-Za-z0-9_][A-Za-z0-9_.-]*)*)$/
const DEFAULT_REGISTRY = 'https://registry.npmjs.org/'
/** Os limites do instalador de arquivos. */
export const SOURCE_LIMITS = { maxFiles: 5_000, maxBytes: 100 * 1024 * 1024 }
/** Não entram no pacote: a pasta do Git, a do CI e as dependências de quem desenvolve. */
const SKIP_DIRS = new Set(['.git', '.github', 'node_modules'])

/** Configuração do git para buscar código de terceiros: nada do repositório roda nem sai da pasta. */
function hardenedGit(allowLocal: boolean): string[] {
  return [
    '-c', 'core.hooksPath=/dev/null',
    '-c', 'core.symlinks=false',
    '-c', 'core.autocrlf=false',
    '-c', 'core.eol=lf',
    '-c', 'core.fsmonitor=false',
    '-c', 'submodule.recurse=false',
    '-c', 'fetch.recurseSubmodules=false',
    '-c', 'filter.lfs.smudge=',
    '-c', 'filter.lfs.process=',
    '-c', 'filter.lfs.required=false',
    '-c', `protocol.file.allow=${allowLocal ? 'always' : 'never'}`,
    '-c', 'protocol.ext.allow=never'
  ]
}

function run(cmd: string, args: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal; maxBuffer?: number }): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      cmd,
      args,
      { cwd: options.cwd, env: options.env, signal: options.signal, maxBuffer: options.maxBuffer ?? 16 * 1024 * 1024, windowsHide: true, shell: process.platform === 'win32' && /\.cmd$/i.test(cmd) },
      (err, stdout, stderr) => {
        if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') reject(new SourceBuildError(t('{cmd} não foi encontrado: instale-o para montar plugins da fonte', { cmd })))
        else if (err) reject(new SourceBuildError(`${cmd}: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`))
        else resolvePromise(stdout)
      }
    )
  })
}

function checkRepository(repository: string, allowLocal: boolean): void {
  if (/^https:\/\/[^\s@]+$/.test(repository) || /^git@[A-Za-z0-9.-]+:[^\s]+$/.test(repository)) return
  if (allowLocal && !/^-/.test(repository)) return
  throw new SourceBuildError(t('repositório recusado: {repository} (use https:// ou git@)', { repository }))
}

/**
 * Busca um commit do repositório numa pasta nova e devolve a pasta do plugin dentro dela.
 * Recusa submódulos, links e repositórios acima dos limites do instalador.
 */
export async function fetchPluginSource(ref: PluginSourceRef, dest: string, options: SourceOptions = {}): Promise<string> {
  const git = options.git ?? 'git'
  const allowLocal = options.allowLocal ?? false
  if (!COMMIT.test(ref.commit)) throw new SourceBuildError(t('commit inválido: {commit} (o SHA completo, de 40 caracteres)', { commit: ref.commit }))
  const sub = ref.path ?? '.'
  if (!SUBPATH.test(sub) || sub.split('/').some((p) => p === '..' || p === '.git')) throw new SourceBuildError(t('pasta do plugin inválida: {path}', { path: sub }))
  checkRepository(ref.repository, allowLocal)
  // A conta do GitHub entrada no VVPost, quando há (git-auth.ts): plugin em repositório privado instala com ela.
  const env: NodeJS.ProcessEnv = { ...process.env, ...(await pluginGitEnv()), GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', GIT_ASKPASS: '', SSH_ASKPASS: '' }
  const base = hardenedGit(allowLocal)
  await mkdir(dest, { recursive: true })
  await run(git, [...base, 'init', '-q', dest], { env, signal: options.signal })
  await run(git, [...base, '-C', dest, 'fetch', '-q', '--depth', '1', '--no-tags', '--', ref.repository, ref.commit], { env, signal: options.signal })
  const head = (await run(git, ['-C', dest, 'rev-parse', 'FETCH_HEAD'], { env })).trim()
  if (head !== ref.commit) throw new SourceBuildError(t('o repositório entregou {head}, não o commit pedido {commit}', { head, commit: ref.commit }))
  // Só a pasta do plugin conta (num monorepo, o resto não entra). Modo 120000 é link e 160000 é
  // submódulo: nenhum dos dois entra num plugin.
  const tree = await run(git, ['-C', dest, 'ls-tree', '-r', '-z', '--full-tree', 'FETCH_HEAD', ...(sub === '.' ? [] : ['--', `${sub}/`])], { env, maxBuffer: 64 * 1024 * 1024 })
  let files = 0
  for (const line of tree.split('\0').filter(Boolean)) {
    const tab = line.indexOf('\t')
    const mode = line.slice(0, line.indexOf(' '))
    const name = line.slice(tab + 1)
    if (mode === '120000') throw new SourceBuildError(t('{name}: o repositório tem um link simbólico', { name }))
    if (mode === '160000') throw new SourceBuildError(t('{name}: o repositório tem um submódulo', { name }))
    if (++files > SOURCE_LIMITS.maxFiles) throw new SourceBuildError(t('o repositório passa de {n} arquivos', { n: SOURCE_LIMITS.maxFiles }))
  }
  if (files === 0) throw new SourceBuildError(t('pasta do plugin inválida: {path}', { path: sub }))
  // Os bytes do commit, sem conversão: o .gitattributes do repositório e o core.autocrlf do Windows
  // mudariam o fim de linha (e o hash) conforme a máquina. info/attributes vence o do repositório.
  await mkdir(join(dest, '.git', 'info'), { recursive: true })
  await writeFile(join(dest, '.git', 'info', 'attributes'), '* -text -eol -filter -ident -working-tree-encoding\n')
  if (sub !== '.') await run(git, [...base, '-C', dest, 'sparse-checkout', 'set', '--no-cone', `/${sub}/`], { env, signal: options.signal })
  await run(git, [...base, '-C', dest, 'checkout', '-q', '--detach', 'FETCH_HEAD'], { env, signal: options.signal })
  await rm(join(dest, '.git'), { recursive: true, force: true })
  const dir = resolve(dest, sub)
  if (dir !== resolve(dest) && !dir.startsWith(resolve(dest) + sep)) throw new SourceBuildError(t('pasta do plugin inválida: {path}', { path: sub }))
  return dir
}

/** A receita declarada, ou a padrão: npm quando há package-lock.json com dependências. */
export async function recipeOf(srcDir: string, manifest: PluginManifest): Promise<BuildRecipe> {
  if (manifest.build) return manifest.build
  const lock = await readLock(srcDir)
  return lock && Object.keys(lock.packages ?? {}).some((k) => k !== '') ? 'npm' : 'none'
}

export interface LockFile {
  lockfileVersion?: number
  packages?: Record<string, { name?: string; resolved?: string; integrity?: string; link?: boolean; dev?: boolean; hasInstallScript?: boolean; version?: string }>
}

async function readLock(srcDir: string): Promise<LockFile | null> {
  const text = await readFile(join(srcDir, 'package-lock.json'), 'utf8').catch(() => null)
  if (text === null) return null
  try {
    return JSON.parse(text) as LockFile
  } catch (err) {
    throw new SourceBuildError(t('package-lock.json: JSON inválido ({message})', { message: (err as Error).message }))
  }
}

/**
 * Confere o package-lock.json antes do npm ci: toda dependência de produção vem do registro, com
 * integridade sha512, sem link nem Git. Devolve as que têm script de instalação (que não roda).
 */
export function checkLockfile(lock: LockFile, registry = DEFAULT_REGISTRY): { problems: string[]; installScripts: string[] } {
  const problems: string[] = []
  const installScripts: string[] = []
  if (!lock.lockfileVersion || lock.lockfileVersion < 2 || !lock.packages) problems.push(t('package-lock.json precisa do lockfileVersion 2 ou 3 (npm 7 ou mais novo)'))
  for (const [key, pkg] of Object.entries(lock.packages ?? {})) {
    if (key === '' || pkg.dev) continue
    const name = key.replace(/^.*node_modules\//, '')
    if (pkg.link) problems.push(t('{name}: dependência por link não é aceita', { name }))
    else if (!pkg.resolved?.startsWith(registry)) problems.push(t('{name}: dependência fora do registro {registry} ({resolved})', { name, registry, resolved: pkg.resolved ?? '?' }))
    else if (!pkg.integrity?.startsWith('sha512-')) problems.push(t('{name}: sem integridade sha512 no package-lock.json', { name }))
    if (pkg.hasInstallScript) installScripts.push(name)
  }
  return { problems, installScripts }
}

async function copySource(srcDir: string, outDir: string): Promise<void> {
  const walk = async (from: string, rel: string): Promise<void> => {
    for (const e of await readdir(from, { withFileTypes: true })) {
      if (!rel && SKIP_DIRS.has(e.name)) continue
      if (e.name === '.git') continue
      const relPath = rel ? `${rel}/${e.name}` : e.name
      if (!rel && (relPath === SIGNATURE_FILE || relPath === INSTALL_RECORD)) continue
      const source = join(from, e.name)
      if (e.isDirectory()) await walk(source, relPath)
      else if (e.isFile()) {
        const target = join(outDir, ...relPath.split('/'))
        await mkdir(dirname(target), { recursive: true })
        await copyFile(source, target)
      } else throw new SourceBuildError(t('{rel}: só arquivos e pastas entram no plugin', { rel: relPath }))
    }
  }
  await walk(srcDir, '')
}

/**
 * Monta o plugin de `srcDir` em `outDir` (que não pode existir): copia os arquivos (sem .git,
 * .github, node_modules e assinatura) e, na receita npm, instala as dependências de produção do
 * lockfile sem rodar scripts.
 */
export async function buildPlugin(srcDir: string, outDir: string, options: BuildOptions = {}): Promise<BuiltPlugin> {
  // Na receita bundle, o main ainda não existe na fonte: ele sai do bundle.
  const read = await readManifest(srcDir, { requireMain: false })
  if ('error' in read) throw new SourceBuildError(read.error)
  const { manifest } = read
  const recipe = await recipeOf(srcDir, manifest)
  if (recipe !== 'bundle') {
    const withMain = await readManifest(srcDir)
    if ('error' in withMain) throw new SourceBuildError(withMain.error)
  } else {
    if (!manifest.entry) throw new SourceBuildError(t('a receita bundle precisa do entry no manifesto (o arquivo-fonte, como src/index.ts)'))
    if (!/\.c?js$/.test(manifest.main)) throw new SourceBuildError(t('na receita bundle, o main é o arquivo gerado em CommonJS (.js ou .cjs)'))
  }
  if (await stat(outDir).catch(() => null)) throw new SourceBuildError(t('a pasta de saída já existe: {dir}', { dir: outDir }))
  await mkdir(outDir, { recursive: true })
  let installScripts: string[] = []
  let work: string | null = null
  try {
    await copySource(srcDir, outDir)
    if (recipe === 'npm') {
      installScripts = await npmInstall(srcDir, outDir, options, true)
    } else if (recipe === 'bundle') {
      // As dependências ficam numa cópia de trabalho: no pacote entra só o main gerado.
      work = await mkdtemp(join(tmpdir(), 'vvpost-bundle-'))
      await copySource(srcDir, work)
      installScripts = await npmInstall(srcDir, work, options, false)
      const kitDir = await ensureBuildKit({ ...(options.buildKitDir && { dir: options.buildKitDir }), ...(options.fetcher && { fetcher: options.fetcher }), ...(options.signal && { signal: options.signal }) })
      const outFile = resolve(outDir, manifest.main)
      if (!outFile.startsWith(resolve(outDir) + sep)) throw new SourceBuildError(t('main fora da pasta do plugin'))
      await mkdir(dirname(outFile), { recursive: true })
      await runBundle({ kitDir, workDir: work, entry: manifest.entry!, outFile, outDir, ...(options.signal && { signal: options.signal }) }).catch((err: Error) => {
        throw new SourceBuildError(err.message)
      })
    }
    const built = await readManifest(outDir)
    if ('error' in built) throw new SourceBuildError(built.error)
    return { dir: outDir, manifest: built.manifest, recipe, installScripts }
  } catch (err) {
    await rm(outDir, { recursive: true, force: true })
    throw err
  } finally {
    if (work) await rm(work, { recursive: true, force: true })
  }
}

/**
 * npm ci das dependências de produção do lockfile em `dir`, sem rodar scripts. Na receita bundle, um lockfile sem
 * dependências (ou nenhum) não roda o npm. Devolve as dependências com script de instalação.
 */
async function npmInstall(srcDir: string, dir: string, options: BuildOptions, required: boolean): Promise<string[]> {
  const lock = await readLock(srcDir)
  if (!lock) {
    if (required) throw new SourceBuildError(t('a receita npm precisa do package-lock.json'))
    return []
  }
  if (!required && !Object.entries(lock.packages ?? {}).some(([k, p]) => k !== '' && !p.dev)) return []
  const registry = options.registry ?? DEFAULT_REGISTRY
  const check = checkLockfile(lock, registry)
  if (check.problems.length) throw new SourceBuildError(check.problems.join('; '))
  const cache = await mkdtemp(join(tmpdir(), 'vvpost-npm-'))
  try {
    const npm = options.npm ?? process.env['VVPOST_NPM'] ?? (process.platform === 'win32' ? 'npm.cmd' : 'npm')
    // Ambiente mínimo: o npm não lê o .npmrc da pessoa (outro registro, tokens) nem o do repositório.
    const env: NodeJS.ProcessEnv = {
      PATH: process.env['PATH'],
      ...(process.env['SYSTEMROOT'] && { SYSTEMROOT: process.env['SYSTEMROOT'] }),
      ...(process.env['HTTPS_PROXY'] && { HTTPS_PROXY: process.env['HTTPS_PROXY'] }),
      ...(process.env['NO_PROXY'] && { NO_PROXY: process.env['NO_PROXY'] }),
      ...(process.env['NODE_EXTRA_CA_CERTS'] && { NODE_EXTRA_CA_CERTS: process.env['NODE_EXTRA_CA_CERTS'] }),
      HOME: cache,
      USERPROFILE: cache,
      npm_config_cache: join(cache, 'cache'),
      npm_config_userconfig: join(cache, 'npmrc'),
      npm_config_globalconfig: join(cache, 'npmrc-global'),
      npm_config_update_notifier: 'false'
    }
    await rm(join(dir, '.npmrc'), { force: true })
    await run(npm, ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--no-bin-links', `--registry=${registry}`], { cwd: dir, env, signal: options.signal })
  } finally {
    await rm(cache, { recursive: true, force: true })
  }
  // Arquivos que o npm grava e que mudam entre máquinas.
  await rm(join(dir, 'node_modules', '.package-lock.json'), { force: true })
  await rm(join(dir, 'node_modules', '.bin'), { recursive: true, force: true })
  return check.installScripts
}

/** O pacote canônico da pasta montada (sem a assinatura): arquivos em ordem, datas zeradas. */
export async function canonicalPackage(dir: string): Promise<CanonicalPackage> {
  const files = await listPluginFiles(dir)
  if (files.length > SOURCE_LIMITS.maxFiles) throw new SourceBuildError(t('o plugin passa de {n} arquivos', { n: SOURCE_LIMITS.maxFiles }))
  const entries = await Promise.all(files.map(async (rel) => ({ path: rel, data: await readFile(join(dir, ...rel.split('/'))) })))
  const bytes = entries.reduce((n, e) => n + e.data.length, 0)
  if (bytes > SOURCE_LIMITS.maxBytes) throw new SourceBuildError(t('o plugin passa de {mb} MB', { mb: SOURCE_LIMITS.maxBytes / 1024 / 1024 }))
  const zip = writeZip(entries)
  return { zip, sha256: sha256Hex(zip), files }
}

/** O que o manifesto contribui, como o índice guarda (para a busca e para comparar versões). */
export function contributesSummary(manifest: PluginManifest): Record<string, string[]> {
  const c = manifest.contributes
  const out: Record<string, string[]> = {}
  const add = (key: string, values: string[] | undefined) => {
    if (values?.length) out[key] = [...values].sort()
  }
  add('nodes', c.nodes?.map((n) => n.type))
  add('adapters', c.adapters?.map((a) => a.protocol))
  add('exporters', c.exporters?.map((e) => e.id))
  add('publishers', c.publishers?.map((p) => p.id))
  add('extractors', c.extractors?.map((x) => x.id))
  add('iconPacks', c.diagrams?.iconPacks?.map((p) => p.prefix))
  add('pages', c.pages?.map((p) => p.id))
  return out
}
