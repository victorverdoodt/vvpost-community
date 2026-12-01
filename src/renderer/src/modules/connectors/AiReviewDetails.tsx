import { useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, X } from 'lucide-react'
import type { AiReviewDiff, AiReviewItem } from '@shared/ipc'
import { Badge, Button, IconButton } from '../../design-system'
import { DiffView } from '../git/DiffView'
import { navigate } from '../../lib/navigate'
import { locale, t } from '../../i18n'

/** Abre o conector no Catálogo ou o fluxo no Flow Studio. */
export function openAiReviewItem(item: AiReviewItem): void {
  if (item.kind === 'flow') navigate({ module: 'flows', flowId: item.id })
  else navigate({ module: 'catalog', connectorId: item.id })
}

/** O que se confirma ao aprovar, quando a marca não diz. */
export const aiReviewReason = (item: AiReviewItem): string =>
  item.reason ?? (item.kind === 'flow' ? t('nós de código escritos pela IA') : t('auth, destino ou credenciais alterados pela IA'))

/**
 * "Ver detalhes" de uma alteração da IA: o que se confirma e o diff do arquivo desde a última revisão,
 * com os botões de abrir o recurso e de aprovar ali mesmo. Com a revisão no console do Control Plane,
 * o app não aprova.
 */
export function AiReviewDetails(props: {
  item: AiReviewItem
  onApprove: () => void
  onClose: () => void
  /** Abrir o recurso de outro jeito (o Catálogo seleciona o conector sem navegar); sem isto, navega. */
  onOpen?: () => void
}) {
  const { item } = props
  const [diff, setDiff] = useState<AiReviewDiff | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => close.current?.focus(), [])
  useEffect(() => {
    let live = true
    void window.vvpost.diffAiReview(item.key).then((r) => {
      if (!live) return
      if (r.ok) setDiff(r.value)
      else setError(r.message)
    })
    return () => {
      live = false
    }
  }, [item.key, item.at])

  const unchanged = diff && diff.hasBefore && !diff.tooLarge && diff.before === diff.after
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-8" onMouseDown={props.onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Alteração da IA: {name}', { name: item.name ?? item.id })}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && props.onClose()}
        className="flex max-h-full w-[min(64rem,95vw)] flex-col overflow-hidden rounded-[var(--radius-card)] bg-panel shadow-[var(--shadow-overlay)]"
      >
        <header className="flex items-center gap-2 border-b border-border px-3 py-2 text-xs">
          <Badge tone={item.kind === 'flow' ? 'info' : 'warning'}>{item.kind === 'flow' ? t('fluxo') : t('conector')}</Badge>
          <span className="min-w-0 flex-1 truncate font-semibold" title={item.id}>
            {item.name ?? item.id}
          </span>
          <IconButton ref={close} label={t('Fechar')} onClick={props.onClose}>
            <X size={14} aria-hidden />
          </IconButton>
        </header>
        <div className="flex flex-col gap-1 border-b border-border px-3 py-2 text-xs">
          <p className="text-fg">{aiReviewReason(item)}</p>
          <p className="text-muted">
            {t('Alterado pela IA em {when}', { when: new Date(item.at).toLocaleString(locale()) })}
            {diff?.path && <span className="font-mono"> · {diff.path}</span>}
          </p>
          {item.central && (
            <p className="text-warning">
              {item.request !== undefined
                ? t('A política da organização manda aprovar no console do Control Plane (pedido #{request}).', { request: item.request })
                : t('A política da organização manda aprovar no console do Control Plane.')}
            </p>
          )}
        </div>
        <div className="flex min-h-48 flex-1 flex-col overflow-hidden">
          {error ? (
            <p className="p-4 text-xs text-danger">{error}</p>
          ) : diff === undefined ? (
            <p className="p-4 text-xs text-muted">{t('Carregando o diff…')}</p>
          ) : diff === null ? (
            <p className="p-4 text-xs text-muted">{t('Esta marca não guardou o arquivo: abra o recurso para ver como ele está.')}</p>
          ) : unchanged ? (
            <p className="p-4 text-xs text-muted">{t('O arquivo não mudou: a revisão vem do que ele herda (a base ou um ambiente). Abra o recurso para conferir a auth e o destino efetivos.')}</p>
          ) : (
            <>
              {!diff.hasBefore && !diff.tooLarge && (
                <p className="border-b border-border px-3 py-1.5 text-xs text-muted">{t('A versão anterior não foi guardada (alteração antiga ou importada): o diff mostra o arquivo inteiro.')}</p>
              )}
              <DiffView
                diff={diff}
                labels={[diff.hasBefore ? (diff.before === null ? t('Arquivo novo') : t('Antes da IA')) : t('Sem versão anterior'), diff.after === null ? t('Apagado') : t('Agora')]}
              />
            </>
          )}
        </div>
        <footer className="flex items-center justify-end gap-2 border-t border-border px-3 py-2">
          <Button
            size="sm"
            icon={<ExternalLink size={14} aria-hidden />}
            onClick={() => {
              if (props.onOpen) props.onOpen()
              else openAiReviewItem(item)
              props.onClose()
            }}
          >
            {item.kind === 'flow' ? t('Abrir no Flow Studio') : t('Abrir no Catálogo')}
          </Button>
          {!item.central && (
            <Button size="sm" variant="primary" icon={<Check size={14} aria-hidden />} onClick={props.onApprove}>
              {t('Aprovar')}
            </Button>
          )}
        </footer>
      </div>
    </div>
  )
}
