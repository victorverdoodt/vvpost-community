import { randomBytes } from 'node:crypto'
import type { FileDiff, PluginReview, PluginReviewFile } from '@shared/ipc'
import type { PluginReviewDirective } from '@vvpost/core/plugins/pages'
import { catFiles, git, GitError } from './git'
import { fetchBundle, repoInfo, root, type PageSend } from './page-repo'
import { isEnvironmentFile, redactedText } from './vault'
import { t } from '../i18n'

/**
 * A revisão que um plugin pede (`review` na resposta, contributes.pages[].repo): o VVPost baixa a branch proposta pelo
 * conector da página, guarda numa ref escondida (refs/vvpost/review/<id>, nunca uma branch) e o painel Git mostra os
 * commits e o diff de cada arquivo contra a base, antes de a pessoa decidir. A decisão volta ao plugin (method
 * "review.action"), e a ref some quando a revisão fecha. Nada aqui mexe na árvore de trabalho, no index ou nas branches.
 */

export const REVIEW_REF = 'refs/vvpost/review/'
const MAX_FILES = 1000
const MAX_COMMITS = 50
const MAX_DIFF_BYTES = 2 * 1024 * 1024

interface Session extends PluginReview {
  dir: string
  top: string
  ref: string
  /** O commit de onde o diff parte: o merge-base da base com a proposta (ou a árvore vazia, em histórias sem ponto comum). */
  from: string
}

const sessions = new Map<string, Session>()

const quiet = async (top: string, args: string[]): Promise<string | null> => {
  try {
    return (await git(top, args)).trim() || null
  } catch (err) {
    if (err instanceof GitError && err.code === 'FAILED') return null
    throw err
  }
}

const KIND: Record<string, PluginReviewFile['kind']> = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'added', T: 'modified' }

/** `git diff --name-status -z -M`: status, caminho e, em rename e cópia, o caminho novo. */
export function parseNameStatus(out: string): PluginReviewFile[] {
  const parts = out.split('\0')
  const files: PluginReviewFile[] = []
  for (let i = 0; i < parts.length && files.length < MAX_FILES; ) {
    const status = parts[i++]
    if (!status) continue
    const letter = status[0]!
    if (letter === 'R' || letter === 'C') {
      const from = parts[i++]!
      const to = parts[i++]!
      files.push(letter === 'R' ? { path: to, kind: 'renamed', origPath: from } : { path: to, kind: 'added' })
    } else {
      const path = parts[i++]!
      files.push({ path, kind: KIND[letter] ?? 'modified' })
    }
  }
  return files
}

/** Abre a revisão: baixa a proposta, acha a base e lista commits e arquivos. Uma nova do mesmo plugin e key troca a anterior. */
export async function openReview(
  dir: string,
  directive: PluginReviewDirective,
  owner: { pluginId: string; pageId: string; environmentId?: string },
  send: PageSend
): Promise<PluginReview> {
  const top = await root(dir)
  const id = randomBytes(6).toString('hex')
  const ref = `${REVIEW_REF}${id}`
  const { head } = await fetchBundle(top, directive.url, ref, send, 'review')
  try {
    for (const old of [...sessions.values()]) {
      if (old.pluginId === owner.pluginId && old.pageId === owner.pageId && (old.key ?? '') === (directive.key ?? '')) await closeReview(old.id)
    }
    await prune(top, id)
    const info = await repoInfo(top)
    const candidates = [directive.base, info.defaultBranch, info.branch].filter((b): b is string => !!b)
    let base: string | null = null
    for (const b of candidates) {
      if (await quiet(top, ['rev-parse', '-q', '--verify', `refs/heads/${b}^{commit}`])) {
        base = b
        break
      }
    }
    const baseRef = base ? `refs/heads/${base}` : 'HEAD'
    const mergeBase = (await quiet(top, ['rev-parse', '-q', '--verify', `${baseRef}^{commit}`])) ? await quiet(top, ['merge-base', baseRef, head.head]) : null
    const from = mergeBase ?? (await git(top, ['hash-object', '-t', 'tree', '--stdin'])).trim()
    const [nameStatus, log] = await Promise.all([
      git(top, ['diff', '--name-status', '-z', '-M', from, head.head]),
      git(top, ['log', `--format=%H%x1f%s%x1f%an%x1f%aI`, `-n`, String(MAX_COMMITS), ...(mergeBase ? [`${mergeBase}..${head.head}`] : [head.head])])
    ])
    const commits = log
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [hash, subject, author, date] = line.split('\x1f') as [string, string, string, string]
        return { hash, subject: subject.slice(0, 200), author: author.slice(0, 100), date }
      })
    const session: Session = {
      id,
      pluginId: owner.pluginId,
      pageId: owner.pageId,
      ...(owner.environmentId && { environmentId: owner.environmentId }),
      title: directive.title ?? t('Revisão de {pluginId}', { pluginId: owner.pluginId }),
      ...(directive.detail && { detail: directive.detail }),
      ...(directive.key && { key: directive.key }),
      head: head.head,
      base: base ?? 'HEAD',
      ...(mergeBase && { mergeBase }),
      files: parseNameStatus(nameStatus),
      commits,
      actions: directive.actions ?? [],
      ...(directive.notes && { notes: true }),
      dir,
      top,
      ref,
      from
    }
    sessions.set(id, session)
    return view(session)
  } catch (err) {
    await quiet(top, ['update-ref', '-d', ref])
    throw err
  }
}

/** A ref escondida de uma revisão que o app não conhece mais (fechou sem limpar, app reaberto) sai. */
async function prune(top: string, keep: string): Promise<void> {
  const refs = ((await quiet(top, ['for-each-ref', '--format=%(refname)', REVIEW_REF.slice(0, -1)])) ?? '').split('\n').filter(Boolean)
  for (const r of refs) {
    const id = r.slice(REVIEW_REF.length)
    if (id !== keep && !sessions.has(id)) await quiet(top, ['update-ref', '-d', r])
  }
}

const view = ({ dir: _d, top: _t, ref: _r, from: _f, ...rest }: Session): PluginReview => rest

export function getReview(id: string): PluginReview | null {
  const s = sessions.get(id)
  return s ? view(s) : null
}

/** As revisões abertas no workspace `dir` (o painel Git avisa delas). */
export function listReviews(dir: string | null): PluginReview[] {
  return [...sessions.values()].filter((s) => s.dir === dir).map(view)
}

/** Para chamar o plugin de volta: dono, key, head e base da revisão. */
export function reviewOwner(id: string): Session | null {
  return sessions.get(id) ?? null
}

export async function closeReview(id: string): Promise<void> {
  const s = sessions.get(id)
  if (!s) return
  sessions.delete(id)
  // A pasta pode ter sumido (workspace apagado ou trocado): a revisão fecha do mesmo jeito.
  await git(s.top, ['update-ref', '-d', s.ref]).catch(() => undefined)
}

/** O diff de um arquivo da revisão: a versão da base (merge-base) e a da proposta, lado a lado. */
export async function reviewDiff(id: string, path: string): Promise<FileDiff> {
  const s = sessions.get(id)
  if (!s) throw new Error(t('Esta revisão já foi fechada.'))
  const file = s.files.find((f) => f.path === path)
  if (!file) throw new Error(t('{path} não está na revisão.', { path }))
  const [before, after] = await catFiles(s.top, [
    file.kind === 'added' || !s.mergeBase ? 'missing:' : `${s.mergeBase}:${file.origPath ?? file.path}`,
    file.kind === 'deleted' ? 'missing:' : `${s.head}:${file.path}`
  ])
  const texts = [before, after]
  if (texts.some((x) => (x?.length ?? 0) > MAX_DIFF_BYTES || x?.includes('\0'))) return { path, before: null, after: null, tooLarge: true }
  // Arquivo de ambiente mostra o segredo como no painel de mudanças: redigido. O caminho é da raiz do repositório, e o
  // workspace pode estar numa pasta dele (vvpost/environments/...).
  const at = path.lastIndexOf('environments/')
  const env = at >= 0 && (at === 0 || path[at - 1] === '/') && isEnvironmentFile(path.slice(at))
  const clean = (x: string | null) => (x !== null && env ? redactedText(x) : x)
  return { path, before: clean(before ?? null), after: clean(after ?? null) }
}
