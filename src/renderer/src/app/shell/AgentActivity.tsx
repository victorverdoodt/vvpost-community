import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Bot, ChevronDown, GripVertical, Loader2 } from 'lucide-react'
import { agentLog, CORNERS, isCorner, nearestCorner, type Corner, type ReviewEntry } from '@shared/agent-log'
import { Badge, formatTime, IconButton } from '../../design-system'
import { callLine, subscribeAgentCalls, type AgentCall } from '../../lib/mcp-activity'
import { navigate } from '../../lib/navigate'
import { PendingReviews, reviewTitle, useAiReviews } from './AiReviewNotice'
import { t } from '../../i18n'

/** Quanto o painel fica aberto depois da última resposta, sem nada pendente; depois recolhe (não some). */
const LINGER_MS = 10_000
const CORNER_KEY = 'vvpost.agentLog.corner'
const COLLAPSED_KEY = 'vvpost.agentLog.collapsed'

const PLACE: Record<Corner, string> = {
  'bottom-right': 'right-5 bottom-9',
  'bottom-left': 'left-5 bottom-9',
  'top-right': 'right-3 top-12',
  'top-left': 'left-3 top-12'
}

const time = (at: string) => formatTime(Date.parse(at))

function stored<T>(key: string, check: (v: unknown) => v is T, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return check(v) ? v : fallback
  } catch {
    return fallback
  }
}
function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Sem armazenamento (janela privada): a preferência vale só nesta sessão.
  }
}
const isFlag = (v: unknown): v is '1' | '0' => v === '1' || v === '0'

/** Uma chamada em duas linhas: o que o agente pediu e o que o VVPost respondeu. */
export function AgentCallLines({ call }: { call: AgentCall }) {
  return (
    <li className="flex flex-col">
      <span className="break-all">→ {callLine(call)}</span>
      {!call.done ? (
        <span className="pl-3 text-muted">{t('… em andamento')}</span>
      ) : call.error ? (
        <span className="pl-3 break-all text-danger">✗ {call.result ?? call.error}</span>
      ) : (
        <span className="pl-3 break-all text-success">✓ {call.result ?? 'ok'}</span>
      )}
    </li>
  )
}

/** Leituras seguidas da mesma ferramenta numa linha só, com cada uma ao abrir: o log fica curto. */
function ReadGroup({ tool, calls }: { tool: string; calls: AgentCall[] }) {
  return (
    <li>
      <details>
        <summary className="cursor-pointer break-all text-muted marker:text-muted">
          → {tool} <span className="text-fg">×{calls.length}</span> · {t('leituras')}
        </summary>
        <ol className="flex flex-col gap-0.5 pl-3">
          {calls.map((c) => (
            <AgentCallLines key={c.call} call={c} />
          ))}
        </ol>
      </details>
      <span className="block pl-3 break-all text-success">✓ {calls.at(-1)!.result ?? 'ok'}</span>
    </li>
  )
}

/** Um aviso de revisão no log: pendente (os botões ficam no topo do painel) ou como saiu. */
function ReviewLine({ review }: { review: ReviewEntry }) {
  return (
    <li className="flex flex-col">
      <span className="break-all text-warning">⚠ {reviewTitle(review.item)}</span>
      {review.state === 'pending' ? (
        <span className="pl-3 text-muted">{t('aguardando sua revisão (acima)')}</span>
      ) : review.state === 'approved' ? (
        <span className="pl-3 text-success">✓ {t('aprovada às {time}', { time: time(review.closedAt!) })}</span>
      ) : (
        <span className="pl-3 text-muted">
          {t('saiu da revisão às {time}: salva no editor, aprovada no Catálogo ou pela linha de comando', { time: time(review.closedAt!) })}
        </span>
      )}
    </li>
  )
}

/**
 * Log do que o agente fez pelo MCP neste workspace (pelo servidor do app ou pelo vvpost-mcp que o
 * cliente iniciou), com os avisos de alteração da IA que pedem revisão. Abre na primeira chamada, tem
 * altura máxima com rolagem, se arrasta para outro canto e recolhe num botão em vez de sumir. Os avisos
 * pendentes ficam no topo até serem resolvidos; o log guarda como cada um saiu.
 */
export function AgentActivity({ quiet = false }: { quiet?: boolean }) {
  const [calls, setCalls] = useState<readonly AgentCall[]>([])
  const reviews = useAiReviews()
  const [corner, setCorner] = useState<Corner>(() => stored(CORNER_KEY, isCorner, 'bottom-right'))
  // Recolhido pela pessoa: fica assim até ela abrir. Recolhido sozinho: abre na próxima chamada.
  const [collapsed, setCollapsed] = useState(() => stored(COLLAPSED_KEY, isFlag, '0') === '1')
  const [idle, setIdle] = useState(false)
  const [hover, setHover] = useState(false)
  const [drag, setDrag] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const panel = useRef<HTMLElement>(null)
  const log = useRef<HTMLOListElement>(null)
  const atEnd = useRef(true)

  useEffect(() => subscribeAgentCalls(setCalls), [])

  const pending = reviews.pending
  const lines = agentLog(calls, reviews.entries)
  // Chamada ou resposta nova, ou aviso novo: o painel recolhido sozinho volta a abrir.
  const signature = calls.reduce((n, c) => n + (c.done ? 2 : 1), 0) + (quiet ? 0 : pending.length * 1000)
  useEffect(() => setIdle(false), [signature])

  const running = calls.some((c) => !c.done)
  useEffect(() => {
    if (idle || collapsed || running || hover || (pending.length && !quiet)) return
    const timer = setTimeout(() => setIdle(true), LINGER_MS)
    return () => clearTimeout(timer)
  }, [idle, collapsed, running, hover, pending.length, quiet, signature])

  // O log rola sozinho para a última linha, a não ser que a pessoa tenha subido para ler.
  useLayoutEffect(() => {
    const el = log.current
    if (el && atEnd.current) el.scrollTop = el.scrollHeight
  }, [lines.length, signature, collapsed, idle])

  const setCollapsedBy = (v: boolean) => {
    setCollapsed(v)
    setIdle(false)
    store(COLLAPSED_KEY, v ? '1' : '0')
  }
  const moveTo = (c: Corner) => {
    setCorner(c)
    store(CORNER_KEY, c)
  }

  // Arrastar pela alça e soltar: o painel se ancora no canto mais perto. Clique sem arrastar troca de canto.
  const onGrip = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 })
  }
  const onGripMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (drag) setDrag({ ...drag, dx: e.clientX - drag.x, dy: e.clientY - drag.y })
  }
  const onGripUp = () => {
    if (!drag) return
    const rect = panel.current?.getBoundingClientRect()
    if (Math.hypot(drag.dx, drag.dy) < 4 || !rect) moveTo(CORNERS[(CORNERS.indexOf(corner) + 1) % CORNERS.length]!)
    else moveTo(nearestCorner(rect.left + rect.width / 2, rect.top + rect.height / 2, window.innerWidth, window.innerHeight))
    setDrag(null)
  }

  if (!lines.length) return null
  const surface = calls.at(-1)?.surface === 'app' ? t('servidor do app') : calls.length ? t('iniciado pelo cliente') : null
  const shownPending = quiet ? [] : pending

  if (collapsed || (idle && !shownPending.length)) {
    return (
      <button
        type="button"
        aria-label={t('Mostrar o log do agente')}
        title={t('Mostrar o log do agente')}
        onClick={() => setCollapsedBy(false)}
        className={`fixed ${PLACE[corner]} z-50 flex items-center gap-1.5 rounded-full border ${pending.length ? 'border-warning' : 'border-accent'} bg-elevated/95 px-3 py-1 text-[12px] text-fg shadow-lg hover:bg-surface`}
      >
        {running ? <Loader2 size={13} className="animate-spin text-accent" aria-hidden /> : <Bot size={13} className="text-accent" aria-hidden />}
        {t('Agente')}
        {pending.length > 0 && <Badge tone="warning">{t('{n} para revisar', { n: pending.length })}</Badge>}
      </button>
    )
  }

  return (
    <section
      ref={panel}
      role="status"
      aria-live="polite"
      aria-label={t('Atividade do agente pelo MCP')}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined}
      className={`fixed ${PLACE[corner]} z-50 flex max-h-[min(70vh,560px)] w-[440px] max-w-[calc(100vw-2.5rem)] flex-col gap-2 rounded-lg border ${shownPending.length ? 'border-warning' : 'border-accent'} bg-elevated/95 px-3.5 py-2.5 font-mono text-[12px] leading-relaxed text-fg shadow-lg`}
    >
      <header className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label={t('Arrastar para outro canto')}
          title={t('Arrastar para outro canto (clique troca de canto)')}
          onPointerDown={onGrip}
          onPointerMove={onGripMove}
          onPointerUp={onGripUp}
          onPointerCancel={() => setDrag(null)}
          className={`-ml-1 flex h-5 w-4 items-center justify-center text-muted hover:text-fg ${drag ? 'cursor-grabbing' : 'cursor-grab'}`}
        >
          <GripVertical size={13} aria-hidden />
        </button>
        <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" title={t('Abrir MCP & IA')} onClick={() => navigate({ module: 'mcp' })}>
          {t('Agente · MCP do VVPost')} {surface && <span className="text-muted">({surface})</span>}
        </button>
        <IconButton label={t('Recolher o log do agente')} className="h-5 w-5" onClick={() => setCollapsedBy(true)}>
          <ChevronDown size={13} aria-hidden />
        </IconButton>
      </header>
      {shownPending.length > 0 && <PendingReviews pending={shownPending} approve={reviews.approve} error={reviews.error} />}
      <ol
        ref={log}
        aria-label={t('Log do agente nesta sessão')}
        onScroll={(e) => {
          const el = e.currentTarget
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
        }}
        className="flex min-h-0 flex-col gap-0.5 overflow-auto"
      >
        {lines.map((line) =>
          line.kind === 'call' ? (
            <AgentCallLines key={`c:${line.call.call}`} call={line.call} />
          ) : line.kind === 'reads' ? (
            <ReadGroup key={`g:${line.calls[0]!.call}`} tool={line.tool} calls={line.calls} />
          ) : (
            <ReviewLine key={`r:${line.review.id}`} review={line.review} />
          )
        )}
      </ol>
    </section>
  )
}
