import { useEffect, useState } from 'react'
import type { FileDiff, PluginNativeOutcome, PluginReview, PluginReviewFile, PluginReviewNote } from '@shared/ipc'
import { ArrowLeft, GitCommitHorizontal, MessageSquarePlus, X } from 'lucide-react'
import { Button, DockablePane } from '../../design-system'
import { DiffView, type DiffSide } from './DiffView'
import type { DiffRow } from '@shared/json-diff'
import { useConfirmClick } from '../../lib/confirm-click'
import { t } from '../../i18n'

const KIND: Record<PluginReviewFile['kind'], { letter: string; title: string; color: string }> = {
  added: { letter: 'A', title: t('Adicionado'), color: 'text-success' },
  modified: { letter: 'M', title: t('Modificado'), color: 'text-warning' },
  deleted: { letter: 'D', title: t('Apagado'), color: 'text-danger' },
  renamed: { letter: 'R', title: t('Renomeado'), color: 'text-info' }
}

const short = (hash: string | undefined) => (hash ? hash.slice(0, 10) : '')

/** A nota sendo escrita: a linha e o texto, antes de entrar na lista. */
type Draft = { side: DiffSide; line: number; excerpt: string; text: string; index?: number }

/**
 * A revisão que um plugin abriu no painel Git (review na resposta): os commits e o diff de cada arquivo da proposta
 * contra a base, e as ações do plugin (aprovar, pedir mudança...). A proposta fica numa ref escondida: nada aqui muda a
 * árvore de trabalho nem as branches. A ação respondida volta ao plugin e a revisão fecha. Quando o plugin aceita notas
 * (`notes`), clicar no número de uma linha abre uma nota presa a ela, e as notas vão com a ação.
 */
export function ReviewView(props: {
  review: PluginReview
  onBack: () => void
  onDone: (outcome: PluginNativeOutcome | null, error?: string) => void
}) {
  const { review } = props
  const [focused, setFocused] = useState<string | null>(review.files[0]?.path ?? null)
  const [diff, setDiff] = useState<FileDiff | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState<PluginReviewNote[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const canNote = !!review.notes && review.actions.length > 0

  useEffect(() => {
    setFocused(review.files[0]?.path ?? null)
    setComment('')
    setNotes([])
    setDraft(null)
  }, [review.id])

  useEffect(() => setDraft(null), [focused])

  useEffect(() => {
    if (!focused) return setDiff(null)
    let live = true
    void window.vvpost.pluginReviewDiff(review.id, focused).then((r) => {
      if (!live) return
      if (r.ok) {
        setDiff(r.value)
        setError(null)
      } else {
        setDiff(null)
        setError(r.message)
      }
    })
    return () => {
      live = false
    }
  }, [review.id, focused])

  // Recusar e o que mais o plugin marcar com confirm pedem um segundo clique.
  const confirmClick = useConfirmClick()
  const needsText = review.actions.some((a) => a.text === 'required' || a.text === 'optional')
  const act = (id: string) => {
    setBusy(true)
    setError(null)
    const payload = { id: review.id, action: id, ...(comment.trim() && { text: comment.trim() }), ...(notes.length && { notes }) }
    void window.vvpost.pluginReviewAction(payload).then((r) => {
      setBusy(false)
      if (r.ok) props.onDone(r.value)
      else setError(r.message)
    })
  }
  const close = () => {
    setBusy(true)
    void window.vvpost.pluginReviewClose(review.id).then(() => {
      setBusy(false)
      props.onDone(null)
    })
  }

  const file = review.files.find((f) => f.path === focused)
  const saveDraft = () => {
    if (!draft || !focused || !draft.text.trim()) return
    const note: PluginReviewNote = { path: focused, line: draft.line, side: draft.side, text: draft.text.trim(), ...(draft.excerpt.trim() && { excerpt: draft.excerpt.trim().slice(0, 400) }) }
    setNotes((all) => (draft.index === undefined ? [...all, note] : all.map((n, i) => (i === draft.index ? note : n))))
    setDraft(null)
  }
  const onLine = (side: DiffSide, cell: { line: number; text: string }) =>
    setDraft((d) => (d && d.side === side && d.line === cell.line && d.index === undefined ? null : { side, line: cell.line, excerpt: cell.text, text: '' }))
  /** As notas e a nota sendo escrita de cada linha da linha do diff, logo abaixo dela. */
  const after = (row: DiffRow) => {
    if (row.kind === 'gap') return null
    const at = (side: DiffSide, line?: number) => line !== undefined && ((n: { side: DiffSide; line: number }) => n.side === side && n.line === line)
    const matches = [at('base', row.left?.line), at('head', row.right?.line)].filter((m): m is (n: { side: DiffSide; line: number }) => boolean => !!m)
    const here = notes.map((n, i) => ({ n, i })).filter(({ n }) => n.path === focused && matches.some((m) => m(n)))
    const editing = draft && matches.some((m) => m(draft)) ? draft : null
    if (!here.length && !editing) return null
    return (
      <div className="flex flex-col gap-1.5">
        {here.map(({ n, i }) =>
          editing?.index === i ? null : (
            <div key={i} className="flex items-start gap-2 text-xs" aria-label={t('Nota na linha {line}', { line: n.line })}>
              <MessageSquarePlus size={12} aria-hidden className="mt-0.5 shrink-0 text-accent" />
              <span className="shrink-0 font-mono text-muted">
                {n.side === 'base' ? t('antes') : t('proposta')} {n.line}
              </span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap">{n.text}</span>
              <button type="button" className="text-muted hover:text-fg" onClick={() => setDraft({ side: n.side, line: n.line, excerpt: n.excerpt ?? '', text: n.text, index: i })}>
                {t('Editar')}
              </button>
              <button type="button" className="text-muted hover:text-danger" onClick={() => setNotes((all) => all.filter((_, j) => j !== i))}>
                {t('Apagar')}
              </button>
            </div>
          )
        )}
        {editing && (
          <div className="flex flex-col gap-1.5">
            <textarea
              autoFocus
              aria-label={t('Nota na linha {line}', { line: editing.line })}
              className="h-16 resize-none border px-2.5 py-1.5 text-xs"
              placeholder={t('O que mudar nesta linha (vai com a decisão)')}
              value={editing.text}
              onChange={(e) => setDraft({ ...editing, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) saveDraft()
                if (e.key === 'Escape') setDraft(null)
              }}
            />
            <div className="flex gap-1.5">
              <Button size="sm" variant="primary" disabled={!editing.text.trim()} onClick={saveDraft}>
                {editing.index === undefined ? t('Adicionar nota') : t('Salvar nota')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {t('Cancelar')}
              </Button>
            </div>
          </div>
        )}
      </div>
    )
  }
  const notesOf = (path: string) => notes.filter((n) => n.path === path).length
  return (
    <div className="flex min-h-0 flex-1 flex-col" role="region" aria-label={t('Revisão: {title}', { title: review.title })}>
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
        <Button size="sm" variant="ghost" icon={<ArrowLeft size={14} aria-hidden />} onClick={props.onBack}>
          {t('Mudanças')}
        </Button>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{review.title}</div>
          <div className="truncate text-xs text-muted">
            {review.detail ? `${review.detail} · ` : ''}
            {t('{files} arquivo(s) e {commits} commit(s) contra {base}', { files: review.files.length, commits: review.commits.length, base: review.base })}
            <span className="ml-1 font-mono">
              ({short(review.mergeBase)}…{short(review.head)})
            </span>
          </div>
        </div>
        <Button size="sm" variant="ghost" icon={<X size={14} aria-hidden />} disabled={busy} onClick={close}>
          {t('Fechar a revisão')}
        </Button>
      </header>

      <div className="flex min-h-0 flex-1">
        <DockablePane
          as="section"
          id="git.review"
          title={t('Arquivos ({length})', { length: review.files.length })}
          dockLabel={t('a lista da revisão')}
          label={t('Largura da lista da revisão')}
          defaultSize={320}
          min={220}
          max={640}
          className="flex flex-col border-r border-border"
          aria-label={t('Arquivos da revisão')}
        >
          <ul className="min-h-0 flex-1 overflow-auto px-2" aria-label={t('Arquivos da revisão')}>
            {review.files.length === 0 && <li className="px-2 py-1 text-xs text-muted">{t('A proposta não muda nenhum arquivo.')}</li>}
            {review.files.map((f) => {
              const k = KIND[f.kind]
              return (
                <li key={f.path}>
                  <button
                    type="button"
                    aria-current={focused === f.path ? 'true' : undefined}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs ${focused === f.path ? 'bg-border' : 'hover:bg-border/50'}`}
                    title={f.origPath ? `${f.origPath} → ${f.path}` : f.path}
                    onClick={() => setFocused(f.path)}
                  >
                    <span className="min-w-0 flex-1 truncate font-mono">{f.path}</span>
                    {notesOf(f.path) > 0 && (
                      <span className="shrink-0 text-accent" title={t('{count} nota(s) neste arquivo', { count: notesOf(f.path) })}>
                        {notesOf(f.path)}
                      </span>
                    )}
                    <span className={`w-3 shrink-0 font-mono font-semibold ${k.color}`} title={k.title}>
                      {k.letter}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {review.commits.length > 0 && (
            <details className="border-t border-border">
              <summary className="cursor-pointer px-4 py-2 text-xs font-semibold tracking-wide text-muted uppercase">
                {t('Commits ({length})', { length: review.commits.length })}
              </summary>
              <ul className="max-h-40 overflow-auto px-2 pb-2" aria-label={t('Commits da revisão')}>
                {review.commits.map((c) => (
                  <li key={c.hash} className="flex items-start gap-2 px-2 py-1 text-xs" title={`${c.hash}\n${c.author} · ${c.date}`}>
                    <GitCommitHorizontal size={12} aria-hidden className="mt-0.5 shrink-0 text-muted" />
                    <span className="font-mono text-muted">{c.hash.slice(0, 7)}</span>
                    <span className="min-w-0 flex-1 truncate">{c.subject}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {review.actions.length > 0 && (
            <div className="flex flex-col gap-2 border-t border-border p-3">
              {needsText && (
                <textarea
                  aria-label={t('Comentário da revisão')}
                  className="h-20 resize-none border px-2.5 py-1.5 text-xs"
                  placeholder={t('Comentário (vai com a decisão)')}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
              )}
              {canNote && (
                <div className="text-xs text-muted" aria-live="polite">
                  {notes.length
                    ? t('{count} nota(s) no diff vão com a decisão.', { count: notes.length })
                    : t('Clique no número de uma linha do diff para anotar.')}
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {review.actions.map((a) => (
                  <Button
                    key={a.id}
                    size="md"
                    variant={a.primary ? 'primary' : 'secondary'}
                    disabled={busy || (a.text === 'required' && !comment.trim() && !notes.length)}
                    title={a.text === 'required' ? (canNote ? t('Precisa do comentário ou de uma nota no diff') : t('Precisa do comentário')) : undefined}
                    onClick={() => confirmClick.click(a.id, a.confirm) && act(a.id)}
                  >
                    {confirmClick.armed === a.id && a.confirm ? a.confirm : a.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </DockablePane>
        <section className="flex min-w-0 flex-1 flex-col">
          {error && (
            <div role="alert" className="border-b border-danger/40 bg-danger/10 px-4 py-2 text-xs text-danger">
              {error}
            </div>
          )}
          {diff && file ? (
            <>
              <div className="border-b border-border px-4 py-2 font-mono text-xs">{file.origPath ? `${file.origPath} → ${file.path}` : file.path}</div>
              <DiffView
                diff={diff}
                labels={[file.kind === 'added' ? t('Arquivo novo') : review.base, file.kind === 'deleted' ? t('Apagado') : t('Proposta')]}
                {...(canNote && { onLine, after })}
              />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-muted">{t('Escolha um arquivo para ver o diff.')}</div>
          )}
        </section>
      </div>
    </div>
  )
}
