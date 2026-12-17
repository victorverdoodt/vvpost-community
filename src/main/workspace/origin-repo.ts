import { stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { t } from '../i18n'
import { git } from './git'
import { cleanRemote } from './page-repo'

/**
 * O repositório de origem de um job (contrato do relay, seção 5): o plugin devolve em receive e review o `path` gravado
 * quando o job foi criado (origem.caminho) e o `remote` (origem.remoto). Com path, o app usa o Git dessa pasta, nunca o
 * do workspace aberto; com remote, a pasta tem de ter esse remoto entre os dela. Qualquer divergência é recusada com a
 * mensagem, e nada é trazido.
 */

/**
 * A chave de um remoto para comparar: host/dono/nome, sem .git no fim, sem usuário e sem porta, em minúsculas. https,
 * ssh://, git@host:dono/nome e git:// do mesmo repositório dão a mesma chave; uma pasta local vira file:<caminho>.
 */
export function remoteKey(url: string): string | null {
  const raw = url.trim().replace(/[\\/]+$/, '')
  if (!raw) return null
  const tail = (path: string) =>
    path
      .replace(/^\/+|\/+$/g, '')
      .replace(/\.git$/i, '')
      .toLowerCase()
  if (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('/') || raw.startsWith('.')) return `file:${tail(resolve(raw).replace(/\\/g, '/'))}`
  if (!raw.includes('://')) {
    // scp-like: [usuário@]host:dono/nome
    const m = /^(?:[^@/]+@)?([^:/]+):(.+)$/.exec(raw)
    return m ? `${m[1]!.toLowerCase()}/${tail(m[2]!)}` : null
  }
  try {
    const u = new URL(raw)
    if (u.protocol === 'file:') return `file:${tail(decodeURIComponent(u.pathname))}`
    if (!u.hostname) return null
    return `${u.hostname.toLowerCase()}/${tail(decodeURIComponent(u.pathname))}`
  } catch {
    return null
  }
}

/** Os remotos de uma pasta Git (git remote -v), sem repetir. */
async function remotesOf(dir: string): Promise<string[]> {
  const out = await git(dir, ['remote', '-v'])
  const urls = out
    .split(/\r?\n/)
    .map((line) => /^\S+\s+(\S+)/.exec(line.trim())?.[1])
    .filter((u): u is string => !!u)
  return [...new Set(urls)]
}

export interface OriginDeps {
  isDir?: (path: string) => Promise<boolean>
  /** A raiz do Git da pasta; lança quando ela não é um repositório. */
  root?: (path: string) => Promise<string>
  remotes?: (path: string) => Promise<string[]>
}

/**
 * A pasta do Git em que o receive (ou a prévia) do job roda: path existe, é um repositório Git e, com remote, tem esse
 * remoto. Lança com a mensagem para a pessoa quando não.
 */
export async function originGitDir(path: string, remote: string | undefined, deps: OriginDeps = {}): Promise<string> {
  const isDir = deps.isDir ?? ((p: string) => stat(p).then((s) => s.isDirectory(), () => false))
  const root = deps.root ?? (async (p: string) => (await git(p, ['rev-parse', '--show-toplevel'])).trim())
  const remotes = deps.remotes ?? remotesOf
  if (!isAbsolute(path)) throw new Error(t('O caminho do repositório do job não é absoluto ({path}). Nada foi trazido.', { path }))
  if (!(await isDir(path))) throw new Error(t('A pasta do repositório do job não existe nesta máquina: {path}. Abra o job na máquina em que ele foi criado (ou clone o repositório nesse caminho). Nada foi trazido.', { path }))
  let top: string
  try {
    top = await root(path)
  } catch {
    throw new Error(t('{path} não é um repositório Git. Nada foi trazido.', { path }))
  }
  if (!top) throw new Error(t('{path} não é um repositório Git. Nada foi trazido.', { path }))
  if (remote) {
    const wanted = remoteKey(remote)
    const have = await remotes(path).catch(() => [])
    if (!wanted || !have.some((r) => remoteKey(r) === wanted)) {
      throw new Error(
        t('O repositório em {path} não tem o remoto do job ({remote}); os remotos dele: {remotes}. Nada foi trazido.', {
          path,
          remote: cleanRemote(remote),
          remotes: have.map(cleanRemote).join(', ') || t('nenhum')
        })
      )
    }
  }
  return path
}

/** A mesma pasta (o workspace aberto é o repositório do job): resolve e, no Windows, sem diferença de maiúsculas. */
export function sameDir(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  const norm = (p: string) => {
    const r = resolve(p).replace(/[\\/]+$/, '')
    return platform === 'win32' || platform === 'darwin' ? r.toLowerCase() : r
  }
  return norm(a) === norm(b)
}
