import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { GitBranch, GitChange, GitChangeKind, GitOperation } from '@shared/ipc'
import { setPluginGitAuth } from '@vvpost/core/plugins/git-auth'
import { t } from '../i18n'

/**
 * Git do workspace pelo executável `git` do sistema, como o VS Code faz: usa a
 * configuração, as credenciais e as chaves SSH que o usuário já tem, e não põe
 * uma implementação de Git no bundle.
 */

export class GitError extends Error {
  constructor(
    message: string,
    readonly code: 'NOT_INSTALLED' | 'NO_FOLDER' | 'FAILED' | 'TIMEOUT' | 'SECRET_LEAK'
  ) {
    super(message)
  }
}

/** Erros que nenhuma outra tentativa resolve: sem Git na máquina, ou a pasta do comando não existe. */
export const isFatalGitError = (err: unknown): err is GitError =>
  err instanceof GitError && (err.code === 'NOT_INSTALLED' || err.code === 'NO_FOLDER')

/**
 * O ENOENT do processo: o Node dá o mesmo código quando falta o executável e quando falta a pasta (`cwd`). Uma pasta
 * apagada ou movida não pode virar "Git não encontrado": a pessoa iria reinstalar o Git à toa.
 */
function spawnMissing(cwd: string): GitError {
  return existsSync(cwd)
    ? new GitError(t('Git não encontrado no PATH. Instale o Git e reabra o VVPost.'), 'NOT_INSTALLED')
    : new GitError(t('A pasta {dir} não existe: foi apagada, movida ou está num disco desconectado. Abra outra pasta no VVPost.', { dir: cwd }), 'NO_FOLDER')
}

/**
 * A conta do GitHub entrada no VVPost (github-account.ts): com ela, o Git do app autentica no host dela por um
 * cabeçalho passado só ao processo (GIT_CONFIG_*), sem gravar nada no .git/config nem pôr o token na linha de comando.
 * Sem conta, valem as credenciais da máquina.
 */
let githubAuth: { token: string; web: string; expiresAt?: number; refresh?: () => Promise<void> } | null = null

/**
 * `expiresAt` e `refresh`: o token que expira (o OAuth App com "Expire user access tokens", 8 h) é renovado antes do
 * próximo comando do Git, quando falta pouco para expirar.
 */
export function setGitHubAuth(auth: { token: string; web: string; expiresAt?: number; refresh?: () => Promise<void> } | null): void {
  githubAuth = auth
  // O Git dos plugins (índice de fonte Git e commit do plugin) usa a mesma conta: índice privado sem credencial na máquina.
  setPluginGitAuth(
    auth
      ? async () => {
          await freshAuth()
          return gitAuthEnv()
        }
      : null
  )
}

/** Renova o token da conta antes de rodar o Git, se ele expira em menos de 5 minutos. */
async function freshAuth(): Promise<void> {
  const auth = githubAuth
  if (auth?.expiresAt && auth.refresh && Date.now() > auth.expiresAt - 5 * 60_000) await auth.refresh().catch(() => undefined)
}

/** As variáveis que ligam o cabeçalho de autenticação do host do GitHub, somadas às GIT_CONFIG_* que já existam. */
export function gitAuthEnv(base: NodeJS.ProcessEnv = process.env): Record<string, string> {
  if (!githubAuth) return {}
  const start = Number(base['GIT_CONFIG_COUNT'] ?? 0) || 0
  const basic = Buffer.from(`x-access-token:${githubAuth.token}`).toString('base64')
  return {
    GIT_CONFIG_COUNT: String(start + 1),
    [`GIT_CONFIG_KEY_${start}`]: `http.${githubAuth.web.replace(/\/+$/, '')}/.extraheader`,
    [`GIT_CONFIG_VALUE_${start}`]: `AUTHORIZATION: basic ${basic}`
  }
}

/** Operações locais. Clone, fetch, pull e push usam NETWORK_TIMEOUT_MS. */
const LOCAL_TIMEOUT_MS = 30_000
const NETWORK_TIMEOUT_MS = 5 * 60_000

export async function git(
  cwd: string,
  args: string[],
  { timeoutMs = LOCAL_TIMEOUT_MS, stdin }: { timeoutMs?: number; stdin?: string } = {}
): Promise<string> {
  if (githubAuth?.expiresAt) await freshAuth()
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      ['-c', 'core.quotepath=false', '-c', 'color.ui=false', ...args],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: timeoutMs,
        windowsHide: true,
        env: {
          ...process.env,
          ...gitAuthEnv(),
          // Sem terminal para perguntar usuário e senha: sem credencial salva, falha em vez de travar.
          GIT_TERMINAL_PROMPT: '0',
          // Leituras (status) não disputam o index.lock com o Git que o usuário roda no terminal.
          GIT_OPTIONAL_LOCKS: '0',
          LC_ALL: 'C'
        }
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout)
        const e = err as NodeJS.ErrnoException & { killed?: boolean; signal?: string }
        if (e.code === 'ENOENT') return reject(spawnMissing(cwd))
        if (e.killed && e.signal) return reject(new GitError(t('git {x1} passou do tempo limite', { x1: args[0] }), 'TIMEOUT'))
        // Avisos (ex.: "LF will be replaced by CRLF" no Windows) não escondem o erro de verdade.
        // Sem erro no stderr, a explicação está no stdout (ex.: "nothing to commit").
        const split = (text: string) => text.trim().split(/\r?\n/).filter(Boolean)
        const warnings = split(stderr)
        const errors = warnings.filter((l) => !/^warning: |^The file will have its original line endings/i.test(l))
        const detail = (errors.length ? errors : split(stdout).length ? split(stdout) : warnings).slice(-6).join('\n')
        reject(new GitError(detail || e.message, 'FAILED'))
      }
    )
    if (stdin !== undefined) child.stdin?.on('error', () => { /* execFile reports an early exit */ })
    child.stdin?.end(stdin)
  })
}

/**
 * `git cat-file --batch`: o conteúdo de vários objetos (`<commit>:<caminho>`) num processo só. null para
 * o que não existe. No Windows cada processo do Git custa ~100 ms; um lint que lia 30 arquivos de um
 * commit passava 3 s esperando.
 */
export function catFiles(cwd: string, specs: readonly string[]): Promise<(string | null)[]> {
  if (!specs.length) return Promise.resolve([])
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      ['-c', 'core.quotepath=false', 'cat-file', '--batch'],
      {
        cwd,
        encoding: 'buffer',
        maxBuffer: 64 * 1024 * 1024,
        timeout: LOCAL_TIMEOUT_MS,
        windowsHide: true,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }
      },
      (err, stdout) => {
        if (err) {
          const e = err as NodeJS.ErrnoException
          return reject(e.code === 'ENOENT' ? spawnMissing(cwd) : new GitError(e.message, 'FAILED'))
        }
        resolve(parseBatch(stdout as Buffer, specs.length))
      }
    )
    // Uma linha por objeto; uma quebra de linha no nome mudaria a contagem, então esse objeto sai como inexistente.
    child.stdin?.end(specs.map((s) => (/[\r\n]/.test(s) ? 'missing:' : s)).join('\n') + '\n')
  })
}

/** A saída do --batch: `<oid> <tipo> <tamanho>` e o conteúdo, ou `<nome> missing` (e afins) sem conteúdo. */
export function parseBatch(out: Buffer, count: number): (string | null)[] {
  const result: (string | null)[] = []
  let at = 0
  while (result.length < count && at < out.length) {
    const end = out.indexOf(0x0a, at)
    if (end < 0) break
    const header = out.subarray(at, end).toString('utf8')
    at = end + 1
    const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header)
    if (!m) {
      result.push(null)
      continue
    }
    const size = Number(m[2])
    result.push(m[1] === 'blob' ? out.subarray(at, at + size).toString('utf8') : null)
    at += size + 1
  }
  while (result.length < count) result.push(null)
  return result
}

export async function isRepository(dir: string): Promise<boolean> {
  try {
    return (await git(dir, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true'
  } catch (err) {
    if (isFatalGitError(err)) throw err
    return false
  }
}

/** Raiz do repositório que contém `dir` (pode ser uma pasta acima). */
export async function repositoryRoot(dir: string): Promise<string> {
  return (await git(dir, ['rev-parse', '--show-toplevel'])).trim()
}

export interface StatusSummary {
  branch: string | null
  head: string | null
  upstream: string | null
  ahead: number
  behind: number
  changes: GitChange[]
}

export async function status(dir: string): Promise<StatusSummary> {
  return parseStatus(await git(dir, ['status', '--porcelain=v2', '--branch', '--untracked-files=all', '-z']))
}

/** Interpreta `git status --porcelain=v2 --branch -z`. */
export function parseStatus(out: string): StatusSummary {
  const summary: StatusSummary = { branch: null, head: null, upstream: null, ahead: 0, behind: 0, changes: [] }
  const records = out.split('\0')
  for (let i = 0; i < records.length; i++) {
    const rec = records[i]!
    if (!rec) continue
    if (rec.startsWith('# ')) {
      const [, key, ...rest] = rec.split(' ')
      const value = rest.join(' ')
      if (key === 'branch.oid') summary.head = value === '(initial)' ? null : value.slice(0, 7)
      else if (key === 'branch.head') summary.branch = value === '(detached)' ? null : value
      else if (key === 'branch.upstream') summary.upstream = value
      else if (key === 'branch.ab') {
        const m = /^\+(\d+) -(\d+)$/.exec(value)
        if (m) {
          summary.ahead = Number(m[1])
          summary.behind = Number(m[2])
        }
      }
      continue
    }
    const type = rec[0]
    if (type === '?') {
      summary.changes.push({ path: rec.slice(2), kind: 'untracked', staged: false, unstaged: true })
    } else if (type === '1') {
      // 1 XY sub mH mI mW hH hI path
      const parts = rec.split(' ')
      const xy = parts[1]!
      summary.changes.push(change(parts.slice(8).join(' '), xy))
    } else if (type === '2') {
      // 2 XY sub mH mI mW hH hI Xscore path, seguido do caminho original no próximo registro
      const parts = rec.split(' ')
      const xy = parts[1]!
      const origPath = records[++i]
      summary.changes.push({ ...change(parts.slice(9).join(' '), xy), kind: 'renamed', origPath })
    } else if (type === 'u') {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const parts = rec.split(' ')
      summary.changes.push({ path: parts.slice(10).join(' '), kind: 'conflicted', staged: false, unstaged: true })
    }
  }
  summary.changes.sort((a, b) => a.path.localeCompare(b.path))
  return summary
}

function change(path: string, xy: string): GitChange {
  const [x, y] = [xy[0]!, xy[1]!]
  const code = y !== '.' ? y : x
  const kinds: Record<string, GitChangeKind> = { A: 'added', D: 'deleted', R: 'renamed', C: 'added' }
  return { path, kind: kinds[code] ?? 'modified', staged: x !== '.', unstaged: y !== '.' }
}

export async function branches(dir: string): Promise<GitBranch[]> {
  const out = await git(dir, [
    'for-each-ref',
    '--format=%(HEAD)%00%(refname)%00%(refname:short)%00%(upstream:short)',
    'refs/heads',
    'refs/remotes'
  ])
  const list: GitBranch[] = []
  for (const line of out.split('\n')) {
    if (!line) continue
    const [head, ref, name, upstream] = line.split('\0') as [string, string, string, string]
    if (ref.endsWith('/HEAD')) continue
    const remote = ref.startsWith('refs/remotes/')
    list.push({ name, current: head === '*', remote, ...(upstream ? { upstream } : {}) })
  }
  return list
}

export async function remotes(dir: string): Promise<string[]> {
  return (await git(dir, ['remote'])).split('\n').filter(Boolean)
}

/** Conteúdo do arquivo no HEAD; null se ele não existe lá (arquivo novo ou repositório sem commits). */
export async function fileAtHead(dir: string, path: string): Promise<string | null> {
  try {
    return await git(dir, ['show', `HEAD:${path}`])
  } catch (err) {
    if (err instanceof GitError && err.code === 'FAILED') return null
    throw err
  }
}

/**
 * Dos arquivos alterados, os que no disco têm o mesmo conteúdo do HEAD (pelos filtros do Git,
 * como o core.autocrlf). Com autocrlf, um arquivo regravado com LF aparece como ` M` no status
 * mesmo sendo igual ao blob do HEAD, e o `commit --only` dele responderia "nada para commitar".
 */
export async function sameAsHead(dir: string, paths: string[]): Promise<Set<string>> {
  if (!paths.length) return new Set()
  let tree: string
  try {
    tree = await git(dir, ['ls-tree', '-z', 'HEAD', '--', ...paths])
  } catch (err) {
    if (err instanceof GitError && err.code === 'FAILED') return new Set()
    throw err
  }
  const head = new Map<string, string>()
  for (const rec of tree.split('\0')) {
    const m = /^\d+ blob ([0-9a-f]+)\t(.+)$/.exec(rec)
    if (m) head.set(m[2]!, m[1]!)
  }
  const candidates = paths.filter((p) => head.has(p))
  if (!candidates.length) return new Set()
  const hashes = (await git(dir, ['hash-object', '--', ...candidates])).trim().split(/\r?\n/)
  return new Set(candidates.filter((p, i) => hashes[i] === head.get(p)))
}

export async function isTracked(dir: string, path: string): Promise<boolean> {
  return (await git(dir, ['ls-files', '--', path])).trim().length > 0
}

/** Commita exatamente estes caminhos (novos, alterados ou apagados); o que mais estiver no index fica lá. */
export async function commit(dir: string, message: string, paths: string[]): Promise<string> {
  await git(dir, ['add', '-A', '--', ...paths])
  await git(dir, ['commit', '-m', message, '--only', '--', ...paths])
  return (await git(dir, ['rev-parse', '--short', 'HEAD'])).trim()
}

export async function init(dir: string): Promise<void> {
  await git(dir, ['init'])
}

export async function clone(parent: string, url: string, name: string): Promise<void> {
  await git(parent, ['clone', '--', url, name], { timeoutMs: NETWORK_TIMEOUT_MS })
}

export async function checkout(dir: string, branch: GitBranch): Promise<void> {
  if (!branch.remote) return void (await git(dir, ['switch', '--', branch.name]))
  // Branch remota (origin/x): cria a local x rastreando a remota, como o VS Code.
  const local = branch.name.slice(branch.name.indexOf('/') + 1)
  await git(dir, ['switch', '--track', '-c', local, branch.name])
}

/** A branch atual já tem commit (false num repositório recém-iniciado, com HEAD apontando para branch ainda sem commit). */
async function hasHead(dir: string): Promise<boolean> {
  try {
    await git(dir, ['rev-parse', '-q', '--verify', 'HEAD^{commit}'])
    return true
  } catch {
    return false
  }
}

/** Sem user.name/user.email na máquina, o commit do Juntar sai com o nome do VVPost em vez de falhar (como o commit inicial). */
async function identity(dir: string): Promise<string[]> {
  const read = async (key: string) => {
    try {
      return (await git(dir, ['config', key])).trim()
    } catch {
      return ''
    }
  }
  const [name, email] = await Promise.all([read('user.name'), read('user.email')])
  return [...(name ? [] : ['-c', 'user.name=VVPost']), ...(email ? [] : ['-c', 'user.email=vvpost@localhost'])]
}

/** O que sobrou do Juntar para a pessoa: arquivos em conflito, e se o merge ficou em andamento (o painel Git conclui). */
export interface MergeOutcome {
  /** Arquivos em conflito (os marcadores estão neles). */
  conflicted: string[]
  /** O merge ficou em andamento: conflito entre a branch atual e a outra. Sem ele, o conflito é com as mudanças sem commit. */
  merging: boolean
}

/**
 * Junta `branch` na atual: fast-forward quando dá; senão, commit de merge, também quando as duas não têm ancestral comum
 * (a principal que o VVBuilder começou com "Estado inicial" e a pasta que já tinha o próprio Git). As mudanças sem
 * commit vão para o autostash do Git e voltam por cima no fim, nada se perde: com conflito no merge, ele fica em
 * andamento (o painel Git resolve, e concluir traz as mudanças de volta); com conflito só na volta delas, o merge já
 * entrou e o conflito fica nos arquivos, com uma cópia no stash.
 */
export async function fastForward(dir: string, branch: string): Promise<MergeOutcome> {
  // A branch atual ainda sem commit (o projeto novo com git init, os arquivos do modelo sem commit): ela passa a
  // começar na outra e o index segue a nova ponta, sem tocar a árvore de trabalho. O que já estava na pasta fica como
  // mudança sobre ela (o arquivo de mesmo nome) ou como novo; o merge recusaria por sobrescrever arquivo sem commit.
  if (!(await hasHead(dir))) {
    const current = (await git(dir, ['symbolic-ref', '-q', 'HEAD'])).trim()
    const target = (await git(dir, ['rev-parse', '--verify', `refs/heads/${branch}^{commit}`])).trim()
    await git(dir, ['update-ref', current, target, ''])
    await git(dir, ['reset', '-q'])
    // O reset misto só popula o índice. Materialize os arquivos que só existem na entrega
    // antes de git add -A, ou o primeiro commit os registra como exclusões. Nunca force a escrita.
    const missing = await git(dir, ['ls-files', '--deleted', '-z'])
    if (missing) await git(dir, ['checkout-index', '-z', '--stdin'], { stdin: missing })
    // O que estava na pasta entra num commit sobre a principal: sem ele o VVBuilder nunca vê o modelo do projeto, a
    // entrega cria os mesmos arquivos e o próximo Juntar recusa (arquivo sem commit seria sobrescrito) ou conflita.
    if ((await git(dir, ['status', '--porcelain'])).trim()) {
      try {
        await git(dir, ['add', '-A'])
        await git(dir, [...(await identity(dir)), 'commit', '-q', '-m', t('Arquivos da pasta sobre {branch}', { branch })])
      } catch {
        await git(dir, ['reset', '-q']) // sem identidade do Git, por exemplo: ficam como mudança, como antes
      }
    }
    return { conflicted: [], merging: false }
  }
  const ref = `refs/heads/${branch}`
  const ancestor = async (a: string, b: string) => {
    try {
      await git(dir, ['merge-base', '--is-ancestor', a, b])
      return true
    } catch {
      return false
    }
  }
  const args = [...(await identity(dir)), 'merge', '--no-edit', '--autostash']
  if (await ancestor('HEAD', ref)) {
    args.push('--ff-only')
  } else {
    args.push('--no-ff')
    let base = ''
    try {
      base = (await git(dir, ['merge-base', 'HEAD', ref])).trim()
    } catch {
      // sem ancestral comum: o merge-base sai com erro
    }
    // A doc escrita na pasta e o código que o job fez no VVBuilder, em históricos que nunca se cruzaram (Victor, 18/12).
    if (!base) args.push('--allow-unrelated-histories')
  }
  try {
    await git(dir, [...args, branch])
  } catch (err) {
    // Com conflito, o merge fica em andamento para o painel Git resolver arquivo por arquivo, como no pull. Recusa antes
    // de começar (arquivo novo sem commit que a outra branch traz, por exemplo) sobe com o texto do Git.
    if ((await operation(dir)) !== 'merge') throw err
  }
  const conflicted = (await git(dir, ['diff', '--name-only', '--diff-filter=U'])).split(/\r?\n/).filter(Boolean)
  return { conflicted, merging: (await operation(dir)) === 'merge' }
}

/** O texto do que sobrou do Juntar, para a pessoa; null quando entrou limpo. */
export function mergeProblem(outcome: MergeOutcome, name: string, current: string): string | null {
  if (!outcome.conflicted.length) return null
  const shown = outcome.conflicted.slice(0, 5).join(', ')
  const files = outcome.conflicted.length > 5 ? t('{files} e mais {n}', { files: shown, n: outcome.conflicted.length - 5 }) : shown
  return outcome.merging
    ? t('{name} entrou em {current} com conflito em {files}: resolva os arquivos no painel Git e conclua o merge (ou desfaça o merge lá). As mudanças sem commit voltam quando o merge terminar.', { name, current, files })
    : t('{name} entrou em {current}, mas as mudanças sem commit da pasta conflitaram com o que chegou em {files}: resolva os arquivos no painel Git. Uma cópia delas ficou no stash do Git.', { name, current, files })
}

/** O Git recusou o Juntar antes de começar: o motivo dele, com o arquivo novo sem commit dito em português. */
export function mergeRefused(err: unknown, name: string, current: string): string {
  const error = (err instanceof Error ? err.message : String(err)).trim()
  const untracked = /untracked working tree files would be overwritten by merge:\s*\n([\s\S]*?)\n\s*(?:Please move|Aborting)/.exec(error)
  if (untracked) {
    const files = untracked[1]!.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join(', ')
    return t('{name} não entrou em {current}: estes arquivos novos na pasta, ainda sem commit, têm o mesmo nome de arquivos que chegam: {files}. Commite-os ou mova-os pelo painel Git e traga de novo.', { name, current, files })
  }
  return t('{name} não entrou em {current}: {error}', { name, current, error })
}

export async function createBranch(dir: string, name: string): Promise<void> {
  await git(dir, ['check-ref-format', '--branch', name])
  await git(dir, ['switch', '-c', name])
}

export async function fetch(dir: string): Promise<void> {
  await git(dir, ['fetch', '--all', '--prune'], { timeoutMs: NETWORK_TIMEOUT_MS })
}

/**
 * Pull com merge (nunca rebase, mesmo com pull.rebase na configuração): fast-forward
 * quando dá, commit de merge quando a branch divergiu. Com conflito, o repositório
 * fica no meio do merge e o painel resolve arquivo por arquivo; não é erro.
 */
export async function pull(dir: string): Promise<void> {
  try {
    await git(dir, ['pull', '--no-rebase', '--no-edit'], { timeoutMs: NETWORK_TIMEOUT_MS })
  } catch (err) {
    if (err instanceof GitError && err.code === 'FAILED' && (await operation(dir)) === 'merge') return
    throw err
  }
}

/** Operação do Git parada no meio (merge, rebase...) esperando o usuário. */
export async function operation(dir: string): Promise<GitOperation | null> {
  const checks: [string, GitOperation][] = [
    ['MERGE_HEAD', 'merge'],
    ['rebase-merge', 'rebase'],
    ['rebase-apply', 'rebase'],
    ['CHERRY_PICK_HEAD', 'cherry-pick'],
    ['REVERT_HEAD', 'revert']
  ]
  const gitDir = (await git(dir, ['rev-parse', '--absolute-git-dir'])).trim()
  for (const [file, op] of checks) {
    if (await exists(join(gitDir, file))) return op
  }
  return null
}

/** Versão do arquivo num estágio do index durante um conflito: 1 ancestral, 2 local, 3 remota. null se não existe nesse lado. */
export async function stageContent(dir: string, path: string, stageNumber: 1 | 2 | 3): Promise<string | null> {
  try {
    return await git(dir, ['show', `:${stageNumber}:${path}`])
  } catch (err) {
    if (err instanceof GitError && err.code === 'FAILED') return null
    throw err
  }
}

/** Marca o caminho como resolvido: adiciona o conteúdo atual, ou registra a remoção. */
export async function markResolved(dir: string, path: string, deleted: boolean): Promise<void> {
  if (deleted) await git(dir, ['rm', '--cached', '--ignore-unmatch', '--quiet', '--', path])
  else await git(dir, ['add', '--', path])
}

/** Commit de merge com a mensagem que o Git preparou. */
export async function commitMerge(dir: string): Promise<string> {
  await git(dir, ['commit', '--no-edit'])
  return (await git(dir, ['rev-parse', '--short', 'HEAD'])).trim()
}

export async function abortMerge(dir: string): Promise<void> {
  await git(dir, ['merge', '--abort'])
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/** Sem upstream, publica a branch no remoto (origin, ou o único que houver) e passa a rastreá-la. */
export async function push(dir: string, upstream: string | null): Promise<void> {
  if (upstream) return void (await git(dir, ['push'], { timeoutMs: NETWORK_TIMEOUT_MS }))
  const all = await remotes(dir)
  const remote = all.includes('origin') ? 'origin' : all[0]
  if (!remote) throw new GitError(t('O repositório não tem remoto configurado para o push.'), 'FAILED')
  await git(dir, ['push', '-u', remote, 'HEAD'], { timeoutMs: NETWORK_TIMEOUT_MS })
}

/** Nome da pasta que o `git clone` criaria para a URL. */
export function repoNameFromUrl(url: string): string {
  const last = url.trim().replace(/[\\/]+$/, '').split(/[\\/:]/).at(-1) ?? ''
  return last.replace(/\.git$/, '') || 'repositorio'
}
