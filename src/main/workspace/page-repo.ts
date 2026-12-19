import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import type { PluginHttpRequest, PluginHttpResult } from '@vvpost/core/plugins/protocol'
import { fastForward, git, GitError, mergeProblem, mergeRefused, repoNameFromUrl, repositoryRoot } from './git'
import { t } from '../i18n'

/**
 * O Git do workspace aberto para uma página de plugin que declara `repo` (vvpost.repo): ler o estado, mandar o
 * histórico de uma branch local ao conector da página num bundle do Git e trazer de volta uma branch, sempre com o
 * prefixo que o manifesto declara. A página não vê o conteúdo: o bundle vai e volta pelo conector, com a auth do VVPost.
 * Só o merge solicitado e a restauração explícita de arquivos alteram a árvore de trabalho.
 */

/** Cada parte do bundle num pedido: 4 MB viram ~5,4 MB em base64, abaixo do teto de 10 MB da resposta. */
export const PART_BYTES = 4 * 1024 * 1024
/** Teto do bundle inteiro, para a ida e para a volta. */
export const MAX_BUNDLE_BYTES = 512 * 1024 * 1024
const BUNDLE_TIMEOUT_MS = 5 * 60_000

export type PageSend = (request: PluginHttpRequest) => Promise<PluginHttpResult>

export interface PageRepoInfo {
  /** Nome do repositório: o do remote origin, ou o da pasta. */
  name: string
  /** A branch atual; null com HEAD solto. */
  branch: string | null
  /** O commit do HEAD; null num repositório sem commits. */
  head: string | null
  /** A branch principal do origin (origin/HEAD), ou a atual. */
  defaultBranch: string | null
  /** URL do origin sem usuário, senha nem query. */
  remote: string | null
  /** Arquivos alterados e não commitados (não vão no bundle). */
  changes: number
}

const quiet = async (dir: string, args: string[]): Promise<string | null> => {
  try {
    return (await git(dir, args)).trim() || null
  } catch (err) {
    if (err instanceof GitError && err.code === 'FAILED') return null
    throw err
  }
}

/** Tira usuário, senha, query e fragmento: o que sai para a página não carrega credencial. */
export function cleanRemote(url: string): string {
  try {
    const u = new URL(url)
    u.username = ''
    u.password = ''
    u.search = ''
    u.hash = ''
    return u.toString()
  } catch {
    return url.replace(/^[^@/]+@(?=[^:/]+:)/, '') // scp-like (git@host:dono/repo): o usuário sai
  }
}

export async function root(dir: string): Promise<string> {
  try {
    return (await repositoryRoot(dir)).trim()
  } catch {
    throw new Error(t('o workspace aberto não é um repositório Git'))
  }
}

export async function repoInfo(dir: string): Promise<PageRepoInfo> {
  const top = await root(dir)
  const [branch, head, originHead, origin, status] = await Promise.all([
    quiet(top, ['symbolic-ref', '--short', '-q', 'HEAD']),
    quiet(top, ['rev-parse', '-q', '--verify', 'HEAD^{commit}']),
    quiet(top, ['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD']),
    quiet(top, ['remote', 'get-url', 'origin']),
    git(top, ['status', '--porcelain'])
  ])
  const remote = origin ? cleanRemote(origin) : null
  return {
    name: (remote && repoNameFromUrl(remote)) || basename(top),
    branch,
    head,
    defaultBranch: originHead ? originHead.replace(/^origin\//, '') : branch,
    remote,
    changes: status.split('\n').filter(Boolean).length
  }
}

const withPart = (url: string, part: number): string => `${url}${url.includes('?') ? '&' : '?'}part=${part}`

function ok(result: PluginHttpResult, what: string): string {
  if (!result.ok) throw new Error(`${what}: ${result.error.message}`)
  const r = result.response
  if (r.status < 200 || r.status >= 300) throw new Error(t('{what}: HTTP {status} {body}', { what, status: r.status, body: r.body.slice(0, 300) }))
  if (r.truncated) throw new Error(t('{what}: a resposta passou do teto de 10 MB (parte grande demais)', { what }))
  return r.body
}

async function branchName(top: string, name: unknown, label: string): Promise<string> {
  if (typeof name !== 'string' || !name || name.startsWith('-')) throw new Error(t('{label}: nome de branch inválido', { label }))
  try {
    await git(top, ['check-ref-format', '--branch', name])
  } catch {
    throw new Error(t('{label}: nome de branch inválido: {name}', { label, name }))
  }
  return name
}

/**
 * Manda o histórico da branch local `ref` (padrão: a principal) ao conector, em partes de PART_BYTES:
 * `POST url` com `{ ref, head, since, part, parts, data }` (data em base64). Com `since` ancestral do head, só o que
 * veio depois; igual ao head, nada sai. Com `onlyNew`, o since que não está na história do head (o serviço tem commits que
 * a branch local não tem) não manda nada e devolve `missing: true`, em vez de mandar tudo. Devolve o que mandou.
 */
export async function repoSend(dir: string, url: string, opts: { ref?: unknown; since?: unknown; onlyNew?: unknown }, send: PageSend) {
  const top = await root(dir)
  const info = await repoInfo(top)
  const ref = await branchName(top, opts.ref ?? info.defaultBranch, 'vvpost.repo.send')
  const head = await quiet(top, ['rev-parse', '-q', '--verify', `refs/heads/${ref}^{commit}`])
  if (!head) throw new Error(t('vvpost.repo.send: a branch local {ref} não existe', { ref }))
  let since = typeof opts.since === 'string' && /^[0-9a-f]{40,64}$/.test(opts.since) ? opts.since : null
  if (since === head) return { ref, head, since, parts: 0, bytes: 0 }
  // O since que não é ancestral do head (ou que não existe aqui: outra história, rebase) manda tudo, ou nada com onlyNew.
  if (since && !(await isAncestor(top, since, head))) {
    if (opts.onlyNew === true) return { ref, head, since, parts: 0, bytes: 0, missing: true as const }
    since = null
  }
  const tmp = await mkdtemp(join(tmpdir(), 'vvpost-repo-'))
  try {
    const file = join(tmp, 'repo.bundle')
    await git(top, ['bundle', 'create', '-q', file, `refs/heads/${ref}`, ...(since ? [`^${since}`] : [])], { timeoutMs: BUNDLE_TIMEOUT_MS })
    const bundled = (await git(top, ['bundle', 'list-heads', file])).trim()
    if (bundled !== head + ' refs/heads/' + ref) throw new Error(t('A branch mudou durante o envio. Sincronize novamente.'))
    const size = (await stat(file)).size
    if (size > MAX_BUNDLE_BYTES) throw new Error(t('vvpost.repo.send: o histórico de {ref} passa de 512 MB', { ref }))
    const bytes = await readFile(file)
    const parts = Math.max(1, Math.ceil(bytes.length / PART_BYTES))
    const transfer = createHash('sha256').update(bytes).digest('hex')
    for (let part = 0; part < parts; part++) {
      const data = bytes.subarray(part * PART_BYTES, (part + 1) * PART_BYTES).toString('base64')
      const body = JSON.stringify({ ref, head, since, part, parts, data, transfer })
      const receipt = ok(await send({ method: 'POST', url, headers: [{ name: 'content-type', value: 'application/json' }], body, timeoutMs: 120_000 }), 'vvpost.repo.send')
      if (part === parts - 1 && receipt.trim().startsWith('{')) {
        const result = JSON.parse(receipt)
        if (result.faltam || (result.head && result.head !== head)) throw new Error(t('O VVBuilder não confirmou o envio completo. Sincronize novamente.'))
      }
    }
    return { ref, head, since, parts, bytes: bytes.length }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

async function isAncestor(top: string, a: string, b: string): Promise<boolean> {
  try {
    await git(top, ['merge-base', '--is-ancestor', a, b])
    return true
  } catch {
    return false
  }
}

/**
 * Traz uma branch do conector: `GET url?part=n` responde `{ parts, data }` (data em base64) até completar o bundle,
 * que precisa ter uma branch só. Ela vira `branch` no repositório (com o prefixo do manifesto, nunca a atual), sem
 * mexer na árvore de trabalho. Os commits que o bundle pressupõe precisam existir aqui.
 */
export async function repoReceive(dir: string, url: string, opts: { branch?: unknown; merge?: unknown }, prefix: string, send: PageSend): Promise<RepoReceived> {
  const top = await root(dir)
  const branch = await branchName(top, opts.branch, 'vvpost.repo.receive')
  if (!branch.startsWith(prefix) || branch.length === prefix.length) {
    throw new Error(t('vvpost.repo.receive: a página só cria branches com o prefixo {prefix}', { prefix }))
  }
  const current = await quiet(top, ['symbolic-ref', '--short', '-q', 'HEAD'])
  if (current === branch) {
    throw new Error(t('vvpost.repo.receive: {branch} é a branch atual; troque de branch antes de trazer de novo', { branch }))
  }
  const before = opts.merge === true ? await quiet(top, ['rev-parse', '--verify', '-q', 'HEAD']) : null
  const { head } = await fetchBundle(top, url, `refs/heads/${branch}`, send, 'vvpost.repo.receive')
  const got: RepoReceived = { branch, head: head.head, bytes: head.bytes }
  if (opts.merge !== true) return got
  // Trazer para o projeto num clique só (Victor, 18/12): a branch entra na atual com merge de verdade, também sem
  // ancestral comum, e as mudanças sem commit voltam por cima (git.fastForward). A branch já chegou: o problema do merge
  // vai na resposta, não como erro, para a tela oferecer o painel Git e o Juntar de novo.
  if (!current) return { ...got, mergeError: t('{branch} chegou, mas a pasta não está numa branch (HEAD solto): troque para uma branch e junte pelo painel Git.', { branch }) }
  try {
    const [active, local, incoming] = await Promise.all([
      quiet(top, ['symbolic-ref', '--short', '-q', 'HEAD']),
      quiet(top, ['rev-parse', '--verify', '-q', 'HEAD']),
      quiet(top, ['rev-parse', '--verify', '-q', 'refs/heads/' + branch])
    ])
    if (active !== current || local !== before || incoming !== head.head) {
      return { ...got, mergeError: t('O Git mudou durante o recebimento. Confira a branch e a entrega no painel Git antes de juntar.') }
    }
    const outcome = await fastForward(top, branch)
    const problem = mergeProblem(outcome, branch, current)
    return problem ? { ...got, into: current, mergeError: problem } : { ...got, into: current, merged: true }
  } catch (err) {
    return { ...got, into: current, mergeError: mergeRefused(err, branch, current) }
  }
}

/** A branch trazida; com merge, a branch atual em que ela entrou (merged) ou o motivo de não ter entrado (mergeError). */
export interface RepoReceived {
  branch: string
  head: string
  bytes: number
  into?: string
  merged?: true
  mergeError?: string
}

/**
 * Baixa um bundle do conector (`GET url?part=n` responde `{ parts, data }`, data em base64), confere que serve para o
 * repositório e tem uma ref só, e a grava em `target` (`+ref:target`), sem mexer na árvore de trabalho. Os commits que o
 * bundle pressupõe precisam existir aqui. Usado pelo receive (uma branch) e pelo review (uma ref escondida).
 */
export async function fetchBundle(top: string, url: string, target: string, send: PageSend, label: string): Promise<{ head: { head: string; ref: string; bytes: number } }> {
  const chunks: Buffer[] = []
  let total = 0
  let expectedHead: unknown
  for (let part = 0, parts = 1; part < parts; part++) {
    const body = ok(await send({ method: 'GET', url: withPart(url, part), headers: [], timeoutMs: 120_000 }), label)
    let parsed: { parts?: unknown; data?: unknown; head?: unknown; part?: unknown }
    try {
      parsed = JSON.parse(body) as typeof parsed
    } catch {
      throw new Error(t('{label}: a resposta não é JSON com parts e data', { label }))
    }
    if (typeof parsed.data !== 'string' || typeof parsed.parts !== 'number' || parsed.parts < 1 || !Number.isInteger(parsed.parts)) {
      throw new Error(t('{label}: a resposta não é JSON com parts e data', { label }))
    }
    if (part === 0) expectedHead = parsed.head
    if ((part > 0 && parsed.parts !== parts) || !parsed.data || parsed.head !== expectedHead ||
        (parsed.part !== undefined && parsed.part !== part)) {
      throw new Error(t('O pacote Git mudou ou veio incompleto. Tente receber a entrega novamente.'))
    }
    parts = parsed.parts
    const chunk = Buffer.from(parsed.data, 'base64')
    total += chunk.length
    if (total > MAX_BUNDLE_BYTES) throw new Error(t('{label}: o bundle passa de 512 MB', { label }))
    chunks.push(chunk)
  }
  const tmp = await mkdtemp(join(tmpdir(), 'vvpost-repo-'))
  try {
    const file = join(tmp, 'repo.bundle')
    await writeFile(file, Buffer.concat(chunks))
    try {
      await git(top, ['bundle', 'verify', '-q', file], { timeoutMs: BUNDLE_TIMEOUT_MS })
    } catch (err) {
      throw new Error(t('{label}: o bundle não serve para este repositório ({detail})', { label, detail: (err as Error).message }))
    }
    const heads = (await git(top, ['bundle', 'list-heads', file])).split('\n').filter(Boolean)
    if (heads.length !== 1) throw new Error(t('{label}: o bundle precisa ter uma branch só (tem {n})', { label, n: heads.length }))
    const [head, ref] = heads[0]!.split(' ') as [string, string]
    if (expectedHead !== undefined && expectedHead !== head) {
      throw new Error(t('O pacote Git mudou ou veio incompleto. Tente receber a entrega novamente.'))
    }
    await git(top, ['fetch', '-q', '--no-tags', '--no-write-fetch-head', file, `+${ref}:${target}`], { timeoutMs: BUNDLE_TIMEOUT_MS })
    return { head: { head, ref, bytes: total } }
  } finally {
    await rm(tmp, { recursive: true, force: true })
  }
}

// ---- O resultado de um job para o agente (view_result e restore_files) ------------------------------------------
// O mesmo bundle do "Trazer para o projeto" (GET /api/jobs/<id>/vvpost?completo=1, pelo conector da página), mas numa
// ref escondida (refs/vvpost/resultado/<chave>), nunca numa branch: ver não muda nada na pasta, e trazer arquivos só
// escreve os arquivos pedidos na árvore de trabalho, sem commit nem index. Juntar é o receive com merge de sempre.

/** A ref escondida do resultado de um job. */
export const resultadoRef = (key: string): string => `refs/vvpost/resultado/${key.replace(/[^A-Za-z0-9._-]/g, '_')}`

/** O diff que volta ao agente: até 60 mil caracteres (o resto, arquivo por arquivo, com arquivo). */
export const MAX_DIFF_CHARS = 60_000
/** Arquivos por restore_files (uma pasta conta pelos arquivos dentro dela). */
export const MAX_TRAZER = 200

export interface RepoResultado {
  head: string
  /** A branch atual da pasta; null com HEAD solto. */
  atual: string | null
  /** O ancestral comum com o HEAD; null quando os históricos nunca se cruzaram (o merge junta mesmo assim). */
  base: string | null
  arquivos: { arquivo: string; mudanca: string; mais: number | null; menos: number | null }[]
  /** Arquivos que a entrega muda e que também mudaram aqui desde a base: o merge pode conflitar neles. */
  dosDoisLados: string[]
  /** Mudanças sem commit na pasta em arquivos que a entrega muda. */
  semCommit: string[]
  diff?: string
  cortado?: boolean
}

const lines = (out: string) => out.split(/\r?\n/).filter(Boolean)

/** Os arquivos com mudança sem commit na pasta (os caminhos do status, já sem o renomeado de origem). */
async function uncommitted(top: string): Promise<Set<string>> {
  const out = await git(top, ['status', '--porcelain', '-z', '--untracked-files=all'])
  const set = new Set<string>()
  const parts = out.split('\0')
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i]!
    if (entry.length < 4) continue
    set.add(entry.slice(3))
    if (entry[0] === 'R' || entry[0] === 'C') {
      const source = parts[++i]
      if (source && entry[0] === 'R') set.add(source)
    }
  }
  return set
}

/** Traz o bundle do job para a ref escondida e mostra o que ele muda em relação ao HEAD da pasta. */
export async function repoResultado(dir: string, url: string, key: string, send: PageSend, opts: { diff?: boolean; arquivo?: string } = {}): Promise<RepoResultado> {
  const top = await root(dir)
  const ref = resultadoRef(key)
  const { head } = await fetchBundle(top, url, ref, send, 'view_result')
  const atual = await quiet(top, ['symbolic-ref', '--short', '-q', 'HEAD'])
  const temHead = !!(await quiet(top, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']))
  const base = temHead ? await quiet(top, ['merge-base', 'HEAD', head.head]) : null
  // Sem ancestral comum, o que a entrega muda é a diferença inteira para o HEAD; sem HEAD, tudo o que ela tem.
  const de = base ?? (temHead ? 'HEAD' : '4b825dc642cb6eb9a060e54bf8d69288fbee4904')
  const status = lines(await git(top, ['diff', '--name-status', '--no-renames', de, head.head]))
  const stat = new Map<string, [number | null, number | null]>()
  for (const l of lines(await git(top, ['diff', '--numstat', '--no-renames', de, head.head]))) {
    const [a, b, file] = l.split('\t')
    if (file) stat.set(file, [a === '-' ? null : Number(a), b === '-' ? null : Number(b)])
  }
  const arquivos = status.map((l) => {
    const [mudanca, arquivo] = l.split('\t') as [string, string]
    const [mais, menos] = stat.get(arquivo) ?? [null, null]
    return { arquivo, mudanca, mais, menos }
  })
  const mudados = new Set(arquivos.map((a) => a.arquivo))
  const aqui = base ? new Set(lines(await git(top, ['diff', '--name-only', '--no-renames', base, 'HEAD']))) : new Set<string>()
  const local = await uncommitted(top)
  const out: RepoResultado = {
    head: head.head,
    atual,
    base,
    arquivos,
    dosDoisLados: [...mudados].filter((f) => aqui.has(f)),
    semCommit: [...mudados].filter((f) => local.has(f))
  }
  if (opts.diff !== false) {
    const diff = await git(top, ['--literal-pathspecs', 'diff', '--no-renames', de, head.head, ...(opts.arquivo ? ['--', opts.arquivo] : [])])
    out.diff = diff.length > MAX_DIFF_CHARS ? diff.slice(0, MAX_DIFF_CHARS) : diff
    if (diff.length > MAX_DIFF_CHARS) out.cortado = true
  }
  return out
}

/**
 * Escreve na árvore de trabalho da pasta os arquivos pedidos como estão no resultado do job (uma pasta traz os arquivos
 * dentro dela), sem commit e sem mexer no index. Um arquivo com mudança sem commit aqui só é sobrescrito com sobrescrever.
 */
export async function repoTrazerArquivos(
  dir: string,
  url: string,
  key: string,
  paths: readonly string[],
  send: PageSend,
  opts: { sobrescrever?: boolean } = {}
): Promise<{ head: string; trazidos: string[]; pulados: string[] }> {
  const pedidos = [...new Set(paths.map((p) => p.replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/\/+$/, '')))]
  if (!pedidos.length) throw new Error(t('restore_files: diga os arquivos (caminhos relativos à raiz do repositório)'))
  for (const p of pedidos) {
    if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').includes('..') || p.startsWith('.git/') || p === '.git') {
      throw new Error(t('restore_files: {path} não é um caminho relativo dentro do repositório', { path: p }))
    }
  }
  const top = await root(dir)
  const ref = resultadoRef(key)
  const { head } = await fetchBundle(top, url, ref, send, 'restore_files')
  const arquivos = (await git(top, ['--literal-pathspecs', 'ls-tree', '-rz', '--name-only', head.head, '--', ...pedidos])).split('\0').filter(Boolean)
  const achados = new Set(arquivos)
  const faltam = pedidos.filter((p) => !achados.has(p) && !arquivos.some((a) => a.startsWith(p + '/')))
  if (faltam.length) throw new Error(t('restore_files: o resultado não tem {files}', { files: faltam.slice(0, 10).join(', ') }))
  if (arquivos.length > MAX_TRAZER) throw new Error(t('restore_files: são {n} arquivos; traga até {max} por vez', { n: arquivos.length, max: MAX_TRAZER }))
  const local = await uncommitted(top)
  // status omite os ignorados, que também podem ser arquivos locais da pessoa.
  if (!opts.sobrescrever) {
    const others = await git(top, ['--literal-pathspecs', 'ls-files', '--others', '-z', '--', ...arquivos])
    for (const path of others.split('\0')) if (path) local.add(path)
  }
  const pulados = opts.sobrescrever ? [] : arquivos.filter((f) => local.has(f))
  const trazer = arquivos.filter((f) => !pulados.includes(f))
  if (trazer.length) await git(top, ['--literal-pathspecs', 'restore', `--source=${head.head}`, '--worktree', '--', ...trazer])
  return { head: head.head, trazidos: trazer, pulados }
}
