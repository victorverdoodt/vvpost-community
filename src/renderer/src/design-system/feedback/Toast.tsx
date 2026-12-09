import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, Copy, Info, TriangleAlert, X } from 'lucide-react'
import { cx } from '../cx'
import { t } from '../../i18n'

export type ToastTone = 'success' | 'info' | 'warning' | 'danger'

/**
 * `keep`: o aviso fica até a pessoa dispensar, recebe o ponteiro e deixa selecionar o texto. `copy`: um botão Copiar com
 * esse texto (um caminho, um comando); implica `keep`. Regra: o que a pessoa precisa copiar ou abrir depois não vai num
 * aviso que some sozinho.
 */
export interface ToastOptions {
  keep?: boolean
  copy?: string
}

interface ToastItem {
  id: number
  tone: ToastTone
  message: string
  keep: boolean
  copy?: string
}

type Notify = (message: string, tone?: ToastTone, options?: ToastOptions) => void

const ToastContext = createContext<Notify>(() => {})

/**
 * Confirmações, alertas e erros curtos, no canto inferior direito, acima da barra de status.
 * O aviso nunca tranca o que está embaixo: o clique atravessa o cartão (só o X é dele), e com o
 * ponteiro em cima ele quase some, para ver o botão do Inspector ou do formulário que cobre.
 */
export function useToast(): Notify {
  return useContext(ToastContext)
}

const TTL_MS = 4000
const icons = { success: CircleCheck, info: Info, warning: TriangleAlert, danger: CircleAlert }
const colors = { success: 'text-success', info: 'text-info', warning: 'text-warning', danger: 'text-danger' }

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const [peek, setPeek] = useState(false)
  const next = useRef(1)
  const stack = useRef<HTMLDivElement>(null)
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), [])
  const notify = useCallback<Notify>((message, tone = 'info', options) => {
    const id = next.current++
    const keep = !!(options?.keep || options?.copy)
    setItems((all) => [...all.slice(-3), { id, tone, message, keep, ...(options?.copy && { copy: options.copy }) }])
  }, [])
  const value = useMemo(() => notify, [notify])

  // Os cartões não recebem o ponteiro (o clique tem que chegar ao que está embaixo), então o
  // "ponteiro em cima" vem da posição do mouse contra os cartões, não de :hover.
  const hasItems = items.length > 0
  useEffect(() => {
    if (!hasItems) {
      setPeek(false)
      return
    }
    const onMove = (e: PointerEvent) => {
      const over = (el: Element) => {
        const r = el.getBoundingClientRect()
        return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
      }
      const cards = Array.from(stack.current?.children ?? [])
      // Sobre o X o aviso fica inteiro: ali o clique é para dispensá-lo. O aviso que fica (keep) é para ler e copiar:
      // não esmaece.
      const onClose = cards.some((card) => Array.from(card.querySelectorAll('button')).some(over))
      const onKept = cards.some((card) => card.hasAttribute('data-keep') && over(card))
      setPeek(!onClose && !onKept && cards.some(over))
    }
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [hasItems])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* aria-live sem role="status": os painéis usam role="status" para o próprio resultado. */}
      <div
        ref={stack}
        aria-live="polite"
        data-toasts=""
        data-peek={peek || undefined}
        className="pointer-events-none fixed right-3 bottom-10 z-50 flex w-80 flex-col gap-2 transition-opacity duration-150 data-[peek]:opacity-20"
      >
        {items.map((t) => (
          <ToastCard key={t.id} item={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  // O prazo conta de quando o aviso aparece. Com onDismiss nas dependências, cada render do app
  // recriava o timer e o aviso não saía mais: ficavam quatro empilhados sobre o Inspector.
  const { id, tone, keep } = item
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (keep) return
    const timer = setTimeout(() => onDismiss(id), tone === 'danger' ? TTL_MS * 2 : TTL_MS)
    return () => clearTimeout(timer)
  }, [id, tone, keep, onDismiss])
  const Icon = icons[tone]
  const copy = () => {
    if (!item.copy) return
    void navigator.clipboard.writeText(item.copy).then(() => setCopied(true))
  }
  return (
    <div
      data-keep={keep || undefined}
      className={cx(
        'flex items-start gap-2 rounded-[var(--radius-card)] bg-elevated p-3 text-xs text-fg shadow-[var(--shadow-overlay)]',
        keep && 'pointer-events-auto select-text'
      )}
    >
      <Icon size={16} className={cx('mt-px shrink-0', colors[tone])} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="break-words">{item.message}</p>
        {item.copy && (
          <div className="flex items-start gap-1.5">
            <code className="min-w-0 flex-1 rounded bg-surface px-1.5 py-1 font-mono text-[11px] break-all">{item.copy}</code>
            <button type="button" onClick={copy} className="flex shrink-0 items-center gap-1 rounded px-1 py-1 text-accent hover:bg-surface" aria-label={t('Copiar')}>
              <Copy size={12} aria-hidden />
              {copied ? t('Copiado') : t('Copiar')}
            </button>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(id)}
        aria-label={t('Dispensar aviso')}
        className="pointer-events-auto text-muted hover:text-fg"
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}
