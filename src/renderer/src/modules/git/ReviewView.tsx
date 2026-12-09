import { useEffect, useState } from 'react'
import type { FileDiff, PluginNativeOutcome, PluginReview, PluginReviewFile } from '@shared/ipc'
import { ArrowLeft, GitCommitHorizontal, X } from 'lucide-react'
import { Button, DockablePane } from '../../design-system'
import { DiffView } from './DiffView'
import { useConfirmClick } from '../../lib/confirm-click'
import { t } from '../../i18n'

const KIND: Record<PluginReviewFile['kind'], { letter: string; title: string; color: string }> = {
  added: { letter: 'A', title: t('Adicionado'), color: 'text-success' },
  modified: { letter: 'M', title: t('Modificado'), color: 'text-warning' },
  deleted: { letter: 'D', title: t('Apagado'), color: 'text-danger' },
  renamed: { letter: 'R', title: t('Renomeado'), color: 'text-info' }
}

const short = (hash: string | undefined) => (hash ? hash.slice(0, 10) : '')

/**
 * A revisão que um plugin abriu no painel Git (review na resposta): os commits e o diff de cada arquivo da proposta
 * contra a base, e as ações do plugin (aprovar, pedir mudança...). A proposta fica numa ref escondida: nada aqui muda a
 * árvore de trabalho nem as branches. A ação respondida volta ao plugin e a revisão fecha.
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

  useEffect(() => {
    setFocused(review.files[0]?.path ?? null)
    setComment('')
  }, [review.id])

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
    void window.vvpost.pluginReviewAction({ id: review.id, action: id, ...(comment.trim() && { text: comment.trim() }) }).then((r) => {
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
              <div className="flex flex-wrap gap-1.5">
                {review.actions.map((a) => (
                  <Button
                    key={a.id}
                    size="md"
                    variant={a.primary ? 'primary' : 'secondary'}
                    disabled={busy || (a.text === 'required' && !comment.trim())}
                    title={a.text === 'required' ? t('Precisa do comentário') : undefined}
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
              <DiffView diff={diff} labels={[file.kind === 'added' ? t('Arquivo novo') : review.base, file.kind === 'deleted' ? t('Apagado') : t('Proposta')]} />
            </>
          ) : (
            <div className="flex flex-1 items-center justify-center text-sm text-muted">{t('Escolha um arquivo para ver o diff.')}</div>
          )}
        </section>
      </div>
    </div>
  )
}
