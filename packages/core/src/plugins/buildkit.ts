import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { t } from '../i18n'
import { defaultFetcher, sha256Hex, type Fetcher } from './registry'

/**
 * Kit de build da receita `bundle` (catálogo de plugins): o bundler não vem no instalador. Na primeira montagem que
 * precisa dele, o VVPost baixa o pacote oficial do `esbuild-wasm` do registro do npm, confere a integridade sha512
 * fixada aqui no código (a mesma do package-lock.json do repositório) e guarda só os arquivos que usa, cada um com o
 * SHA-256 também fixado. O WebAssembly roda no mesmo processo, sem binário nativo, worker ou subprocesso: por isso
 * cabe no modelo de permissões do Node (o processo do bundle lê só o kit e o plugin e grava só a saída).
 */

export interface BuildKit {
  name: string
  version: string
  /** Caminho do pacote no registro (sem o host). */
  tarball: string
  /** Integridade do .tgz, no formato do package-lock.json. */
  integrity: string
  /** Os arquivos que o VVPost usa e o SHA-256 de cada um. */
  files: Record<string, string>
  license: string
}

export const BUILD_KIT: BuildKit = {
  name: 'esbuild-wasm',
  version: '0.28.2',
  tarball: 'esbuild-wasm/-/esbuild-wasm-0.28.2.tgz',
  integrity: 'sha512-GccVwhv3mmOUVQHCQm2Ox/rby8n/EqUwvZxE6Pjfikrq/lWw9g9WX/u9EykWnpot3Ko6j426DgQdea2xWKIAQA==',
  files: {
    'esbuild.wasm': 'b1831a5c0f6cf688034fb94d0419812f165ea316a3380d3fc00a151e562d2eaf',
    'lib/browser.js': '91593b8f5d1021600a92443717a52e311bb1e1b772981f6aab76cd0ffba33169',
    'LICENSE.md': 'b40ec5baec7bb34fa5b1c09521fa3cd52d5fad7adafed74932a2010d3612a681'
  },
  license: 'MIT'
}

const DEFAULT_REGISTRY = 'https://registry.npmjs.org/'
const MAX_KIT_BYTES = 20 * 1024 * 1024
const MAX_UNPACKED_BYTES = 64 * 1024 * 1024

export class BuildKitError extends Error {}

/** Onde o kit fica: `VVPOST_BUILDKIT_DIR` ou `~/.vvpost/buildkit` (o app e o CLI dividem a mesma cópia). */
export function defaultBuildKitDir(env: NodeJS.ProcessEnv = process.env): string {
  return env['VVPOST_BUILDKIT_DIR']?.trim() || join(homedir(), '.vvpost', 'buildkit')
}

/** De onde o .tgz vem: o registro do npm, ou `VVPOST_BUILDKIT_REGISTRY` (o espelho de uma empresa). */
export function buildKitUrl(kit: BuildKit = BUILD_KIT, env: NodeJS.ProcessEnv = process.env): string {
  const base = env['VVPOST_BUILDKIT_REGISTRY']?.trim() || DEFAULT_REGISTRY
  return new URL(kit.tarball, base.endsWith('/') ? base : `${base}/`).toString()
}

/** Confere a integridade no formato do npm (sha512-<base64>). */
export function matchesIntegrity(data: Buffer, integrity: string): boolean {
  const m = /^sha512-(.+)$/.exec(integrity)
  return !!m && createHash('sha512').update(data).digest('base64') === m[1]
}

/** Lê os arquivos pedidos de um .tgz (ustar, como o npm publica); ignora o resto. */
export function readTarEntries(tgz: Buffer, wanted: ReadonlySet<string>): Map<string, Buffer> {
  let tar: Buffer
  try {
    tar = gunzipSync(tgz, { maxOutputLength: MAX_UNPACKED_BYTES })
  } catch (err) {
    throw new BuildKitError(t('o pacote do kit de build não abriu: {message}', { message: (err as Error).message }))
  }
  const out = new Map<string, Buffer>()
  let offset = 0
  let longName: string | null = null
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every((b) => b === 0)) break
    const field = (start: number, len: number) => header.subarray(start, start + len).toString('utf8').replace(/\0[\s\S]*$/, '')
    const size = parseInt(field(124, 12).trim() || '0', 8)
    if (!Number.isFinite(size) || size < 0) throw new BuildKitError(t('o pacote do kit de build está corrompido'))
    const type = field(156, 1)
    const prefix = field(345, 155)
    const name = longName ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100))
    longName = null
    const body = tar.subarray(offset + 512, offset + 512 + size)
    if (type === 'L') longName = body.toString('utf8').replace(/\0[\s\S]*$/, '')
    else if (type === '0' || type === '') {
      // O npm põe tudo em package/.
      const rel = name.replace(/^package\//, '')
      if (wanted.has(rel)) out.set(rel, Buffer.from(body))
    }
    offset += 512 + Math.ceil(size / 512) * 512
  }
  return out
}

export interface EnsureKitOptions {
  dir?: string
  fetcher?: Fetcher
  env?: NodeJS.ProcessEnv
  signal?: AbortSignal
  /** Só para testes: outro kit fixado. */
  kit?: BuildKit
}

async function intact(dir: string, kit: BuildKit): Promise<boolean> {
  for (const [rel, sha] of Object.entries(kit.files)) {
    const data = await readFile(join(dir, ...rel.split('/'))).catch(() => null)
    if (!data || sha256Hex(data) !== sha) return false
  }
  return true
}

/**
 * A pasta do kit, pronta: confere a cópia em disco (SHA-256 de cada arquivo) e, sem ela ou com ela diferente, baixa
 * o pacote do registro, confere a integridade e grava os arquivos. Nada que não confira com o código é usado.
 */
export async function ensureBuildKit(options: EnsureKitOptions = {}): Promise<string> {
  const kit = options.kit ?? BUILD_KIT
  const env = options.env ?? process.env
  const dir = join(options.dir ?? defaultBuildKitDir(env), `${kit.name}-${kit.version}`)
  if (await intact(dir, kit)) return dir
  const url = buildKitUrl(kit, env)
  const fetcher = options.fetcher ?? defaultFetcher
  let tgz: Buffer
  try {
    tgz = await fetcher(url, { maxBytes: MAX_KIT_BYTES, ...(options.signal && { signal: options.signal }) })
  } catch (err) {
    throw new BuildKitError(t('não foi possível baixar o kit de build ({name} {version}): {message}', { name: kit.name, version: kit.version, message: (err as Error).message }))
  }
  if (!matchesIntegrity(tgz, kit.integrity)) {
    throw new BuildKitError(t('o kit de build baixado de {url} não confere com a integridade fixada no VVPost', { url }))
  }
  const files = readTarEntries(tgz, new Set(Object.keys(kit.files)))
  for (const [rel, sha] of Object.entries(kit.files)) {
    const data = files.get(rel)
    if (!data || sha256Hex(data) !== sha) throw new BuildKitError(t('o kit de build não tem {file} como o VVPost espera', { file: rel }))
  }
  // Grava numa pasta nova e troca de uma vez: uma montagem ao mesmo tempo não lê um kit pela metade.
  const tmp = `${dir}.${process.pid}.${Date.now()}.tmp`
  await rm(tmp, { recursive: true, force: true })
  try {
    for (const [rel, data] of files) {
      const target = join(tmp, ...rel.split('/'))
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, data)
    }
    await rm(dir, { recursive: true, force: true })
    await mkdir(dirname(dir), { recursive: true })
    await rename(tmp, dir)
  } catch (err) {
    await rm(tmp, { recursive: true, force: true })
    if (await intact(dir, kit)) return dir
    throw err
  }
  return dir
}
