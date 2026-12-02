import { useCallback, useEffect, useRef, useState } from 'react'
import { Check } from 'lucide-react'
import type { AiReviewItem } from '@shared/ipc'
import { applyReviewList, type ReviewEntry } from '@shared/agent-log'
import { Badge, Button } from '../../design-system'
import { AiReviewDetails, aiReviewReason } from '../../modules/connectors/AiReviewDetails'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t } from '../../i18n'

/** Um lote do MCP grava vários arquivos: uma leitura só depois do último aviso do disco. */
const DEBOUNCE_MS = 300

export const reviewTitle = (item: AiReviewItem): string =>
  item.kind === 'flow' ? t('A IA alterou o fluxo {name}', { name: item.name ?? item.id }) : t('A IA alterou o conector {name}', { name: item.name ?? item.id })

/**
 * As alterações da IA pelo MCP que pedem a revisão do usuário (auth, destino ou credenciais de um
 * conector, código ou TLS sem verificação num fluxo), como entradas do log do agente: cada uma fica
 * pendente até ser aprovada aqui ou resolvida em outro lugar (salvar no editor, o Catálogo, a linha de
 * comando), e o log guarda como saiu.
 */
export function useAiReviews() {
  const [entries, setEntries] = useState<ReviewEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const approvedHere = useRef(new Set<string>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const load = useCallback(() => {
    void window.vvpost.listAiReview().then((r) => {
      if (!r.ok) return
      const keys = new Set(approvedHere.current)
      setEntries((prev) => applyReviewList(prev, r.value, new Date().toISOString(), keys))
      // A aprovação daqui vale para a saída da lista que ela causou; a próxima marca da chave é outra história.
      const listed = new Set(r.value.map((i) => i.key))
      for (const k of keys) if (!listed.has(k)) approvedHere.current.delete(k)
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

  const approve = useCallback(
    (keys: string[]) =>
      void window.vvpost.approveAiReview(keys).then((r) => {
        if (!r.ok) return setError(r.message)
        setError(null)
        for (const k of keys) approvedHere.current.add(k)
        window.dispatchEvent(new Event(WORKSPACE_CHANGED))
        load()
      }),
    [load]
  )

  return { entries, pending: entries.filter((e) => e.state === 'pending'), approve, error }
}

/**
 * Os avisos que esperam revisão, no topo do log do agente: o que se confirma, "Ver detalhes" (o diff
 * desde a última revisão) e "Aprovar" ali mesmo, sem procurar o recurso para salvar. Ficam até serem
 * resolvidos: nem o tempo nem recolher o painel os tiram.
 */
export function PendingReviews({ pending, approve, error }: { pending: ReviewEntry[]; approve: (keys: string[]) => void; error: string | null }) {
  const [details, setDetails] = useState<AiReviewItem | null>(null)
  // O detalhe aberto acompanha a lista: aprovado no Catálogo ou salvo no editor, ele fecha.
  useEffect(() => {
    if (details && !pending.some((e) => e.item.key === details.key)) setDetails(null)
  }, [pending, details])
  const central = pending.some((e) => e.item.central)
  return (
    <>
      <section aria-label={t('Alterações da IA para revisar')} className="flex shrink-0 flex-col gap-1.5 rounded-[var(--radius-control)] border border-warning/40 bg-warning/10 p-2 font-sans">
        <p className="font-semibold">
          {pending.length === 1 ? reviewTitle(pending[0]!.item) : t('{n} alterações da IA esperam sua revisão', { n: pending.length })}
        </p>
        <p className="text-muted">
          {central
            ? t('A política da organização manda aprovar no console do Control Plane. Até lá, a IA só monta as requisições, sem disparar.')
            : t('Até você aprovar, a IA só monta as requisições, sem disparar.')}
        </p>
        <ul className="flex max-h-40 flex-col gap-1 overflow-auto">
          {pending.map(({ id, item }) => (
            <li key={id} className="flex items-center gap-2 rounded-[var(--radius-control)] bg-surface px-2 py-1.5">
              <Badge tone={item.kind === 'flow' ? 'info' : 'warning'}>{item.kind === 'flow' ? t('fluxo') : t('conector')}</Badge>
              <div className="min-w-0 flex-1">
                <p className="truncate" title={item.id}>
                  {item.name ?? item.id}
                </p>
                <p className="truncate text-muted" title={aiReviewReason(item)}>
                  {aiReviewReason(item)}
                </p>
              </div>
              <Button size="sm" onClick={() => setDetails(item)}>
                {t('Ver detalhes')}
              </Button>
              {!item.central && (
                <Button size="sm" variant="primary" icon={<Check size={14} aria-hidden />} onClick={() => approve([item.key])}>
                  {t('Aprovar')}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {error && <p className="text-danger">{error}</p>}
        {pending.length > 1 && !central && (
          <div className="flex justify-end">
            <Button size="sm" variant="primary" icon={<Check size={14} aria-hidden />} onClick={() => approve(pending.map((e) => e.item.key))}>
              {t('Aprovar todas')}
            </Button>
          </div>
        )}
      </section>
      {details && (
        <AiReviewDetails
          item={pending.find((e) => e.item.key === details.key)?.item ?? details}
          onApprove={() => approve([details.key])}
          onClose={() => setDetails(null)}
        />
      )}
    </>
  )
}
