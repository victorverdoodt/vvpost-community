import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Check, X } from 'lucide-react'
import type { AiReviewItem } from '@shared/ipc'
import { Badge, Button, IconButton } from '../../design-system'
import { AiReviewDetails, aiReviewReason } from '../../modules/connectors/AiReviewDetails'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t } from '../../i18n'

/** Itens listados no aviso; o resto fica no Catálogo e no painel MCP & IA. */
const SHOWN = 3
/** Um lote do MCP grava vários arquivos: uma leitura só depois do último aviso do disco. */
const DEBOUNCE_MS = 300

/** Uma alteração é "nova" pela chave e pelo instante da marca: a IA mexer de novo traz o aviso de volta. */
const signature = (i: AiReviewItem) => `${i.key}@${i.at}`

/**
 * Aviso quando a IA altera pelo MCP algo que pede a revisão do usuário (auth, destino ou credenciais
 * de um conector, código ou TLS sem verificação num fluxo): aparece sozinho, com "Ver detalhes" (o diff
 * desde a última revisão) e "Aprovar" ali mesmo, sem procurar o recurso para salvar. O X esconde as
 * alterações de agora até a IA mexer de novo; o Catálogo e o painel MCP & IA continuam listando.
 */
export function AiReviewNotice({ hidden = false }: { hidden?: boolean }) {
  const [items, setItems] = useState<AiReviewItem[]>([])
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set())
  const [details, setDetails] = useState<AiReviewItem | null>(null)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const load = useCallback(() => {
    void window.vvpost.listAiReview().then((r) => {
      if (r.ok) setItems(r.value)
    })
  }, [])

  useEffect(() => {
    const later = () => {
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(load, DEBOUNCE_MS)
    }
    load()
    window.addEventListener('focus', later)
    window.addEventListener(WORKSPACE_CHANGED, later)
    return () => {
      if (timer.current) clearTimeout(timer.current)
      window.removeEventListener('focus', later)
      window.removeEventListener(WORKSPACE_CHANGED, later)
    }
  }, [load])

  // O detalhe aberto acompanha a lista: aprovado no Catálogo ou salvo no editor, ele fecha.
  useEffect(() => {
    if (details && !items.some((i) => i.key === details.key)) setDetails(null)
  }, [items, details])

  const approve = (keys?: string[]) =>
    void window.vvpost.approveAiReview(keys).then((r) => {
      if (!r.ok) return setError(r.message)
      setError(null)
      setDetails(null)
      window.dispatchEvent(new Event(WORKSPACE_CHANGED))
      load()
    })

  // Marca sem o arquivo é de antes deste aviso (não se sabe se veio da IA) e fica só no Catálogo.
  const visible = items.filter((i) => i.file && !i.unreviewed && !dismissed.has(signature(i)))
  const central = visible.some((i) => i.central)
  const dialog = details && (
    <AiReviewDetails
      item={items.find((i) => i.key === details.key) ?? details}
      onApprove={() => approve([details.key])}
      onClose={() => setDetails(null)}
    />
  )
  if (!visible.length || hidden) return dialog || null
  const single = visible.length === 1 ? visible[0] : null
  return (
    <>
      <section
        aria-label={t('Alterações da IA para revisar')}
        className="fixed top-12 right-3 z-40 flex w-[400px] max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-[var(--radius-card)] border border-warning/40 bg-elevated p-3 text-xs text-fg shadow-[var(--shadow-overlay)]"
      >
        <header className="flex items-start gap-2">
          <Bot size={16} className="mt-px shrink-0 text-warning" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {single
                ? single.kind === 'flow'
                  ? t('A IA alterou o fluxo {name}', { name: single.name ?? single.id })
                  : t('A IA alterou o conector {name}', { name: single.name ?? single.id })
                : t('{n} alterações da IA esperam sua revisão', { n: visible.length })}
            </p>
            <p className="text-muted">
              {central
                ? t('A política da organização manda aprovar no console do Control Plane. Até lá, a IA só monta as requisições, sem disparar.')
                : t('Até você aprovar, a IA só monta as requisições, sem disparar.')}
            </p>
          </div>
          <IconButton
            label={t('Esconder até a próxima alteração da IA')}
            className="h-5 w-5"
            onClick={() => setDismissed((prev) => new Set([...prev, ...visible.map(signature)]))}
          >
            <X size={12} aria-hidden />
          </IconButton>
        </header>
        <ul className="flex flex-col gap-1">
          {visible.slice(0, SHOWN).map((item) => (
            <li key={item.key} className="flex items-center gap-2 rounded-[var(--radius-control)] bg-surface px-2 py-1.5">
              {!single && <Badge tone={item.kind === 'flow' ? 'info' : 'warning'}>{item.kind === 'flow' ? t('fluxo') : t('conector')}</Badge>}
              <div className="min-w-0 flex-1">
                {!single && (
                  <p className="truncate" title={item.id}>
                    {item.name ?? item.id}
                  </p>
                )}
                <p className={single ? 'line-clamp-2 break-words text-muted' : 'truncate text-muted'} title={aiReviewReason(item)}>
                  {aiReviewReason(item)}
                </p>
              </div>
              <Button size="sm" onClick={() => setDetails(item)}>
                {t('Ver detalhes')}
              </Button>
              {!item.central && (
                <Button size="sm" variant={single ? 'primary' : undefined} icon={single ? <Check size={14} aria-hidden /> : undefined} onClick={() => approve([item.key])}>
                  {t('Aprovar')}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {visible.length > SHOWN && <p className="text-muted">{t('e mais {n} no Catálogo', { n: visible.length - SHOWN })}</p>}
        {error && <p className="text-danger">{error}</p>}
        {!single && !central && (
          <div className="flex justify-end">
            <Button size="sm" variant="primary" icon={<Check size={14} aria-hidden />} onClick={() => approve(visible.map((i) => i.key))}>
              {t('Aprovar todas')}
            </Button>
          </div>
        )}
      </section>
      {dialog}
    </>
  )
}
