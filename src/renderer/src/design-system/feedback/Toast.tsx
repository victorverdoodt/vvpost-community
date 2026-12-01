import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { cx } from '../cx'
import { t } from '../../i18n'

export type ToastTone = 'success' | 'info' | 'warning' | 'danger'

interface ToastItem {
  id: number
  tone: ToastTone
  message: string
}

type Notify = (message: string, tone?: ToastTone) => void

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
  const notify = useCallback<Notify>((message, tone = 'info') => {
    const id = next.current++
    setItems((all) => [...all.slice(-3), { id, tone, message }])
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
      // Sobre o X o aviso fica inteiro: ali o clique é para dispensá-lo.
      const onClose = cards.some((card) => Array.from(card.querySelectorAll('button')).some(over))
      setPeek(!onClose && cards.some(over))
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
  const { id, tone } = item
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(id), tone === 'danger' ? TTL_MS * 2 : TTL_MS)
    return () => clearTimeout(timer)
  }, [id, tone, onDismiss])
  const Icon = icons[tone]
  return (
    <div className="flex items-start gap-2 rounded-[var(--radius-card)] bg-elevated p-3 text-xs text-fg shadow-[var(--shadow-overlay)]">
      <Icon size={16} className={cx('mt-px shrink-0', colors[tone])} aria-hidden />
      <p className="min-w-0 flex-1 break-words">{item.message}</p>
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
