import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { PluginChatInfo } from '@shared/ipc'
import { Bot, ChevronDown, GripVertical, Loader2, MessagesSquare } from 'lucide-react'
import { agentLog, CORNERS, isCorner, nearestCorner, type Corner, type ReviewEntry } from '@shared/agent-log'
import { Badge, formatTime, IconButton } from '../../design-system'
import { callLine, subscribeAgentCalls, type AgentCall } from '../../lib/mcp-activity'
import { navigate } from '../../lib/navigate'
import { PendingReviews, reviewTitle, useAiReviews } from './AiReviewNotice'
import { t } from '../../i18n'
import { OPEN_PLUGIN_CHAT, openPluginChat, PendingChatNotice, PluginChatPanel, useChatThreads, usePluginChats } from './PluginChatPanel'
import { PluginChatSetup } from './PluginChatSetup'
import { chatKey, setupPending } from './plugin-chat-view'

/** Quanto o painel fica aberto depois da última resposta, sem nada pendente; depois recolhe (não some). */
const LINGER_MS = 10_000
const CORNER_KEY = 'vvpost.agentLog.corner'
const COLLAPSED_KEY = 'vvpost.agentLog.collapsed'
/** Abaixo desta largura (px) o balão aberto (440 px) toma metade da área de trabalho. */
const NARROW_WINDOW = 1100
const TAB_KEY = 'vvpost.agentLog.tab'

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
        <span className="pl-3 text-muted">{t('saiu da revisão às {time}: salva no editor, aprovada no Catálogo ou pela linha de comando', { time: time(review.closedAt!) })}</span>
      )}
    </li>
  )
}

type ChatState = ReturnType<typeof useChatThreads>

/**
 * Lê as conversas de um chat de plugin e avisa pelo sistema a conversa que passou a esperar alguém (aprovar, responder),
 * mesmo com o app minimizado. Um por plugin com chat, sem desenhar nada: o balão recebe o estado de todos e mostra uma
 * aba para cada. A primeira leitura só marca o que já esperava, para não notificar o que a pessoa já viu.
 */
function ChatWatcher({ chat, environmentId, onState }: { chat: PluginChatInfo; environmentId: string; onState(key: string, state: ChatState): void }) {
  const state = useChatThreads(chat, environmentId)
  const key = chatKey(chat)
  useEffect(() => onState(key, state), [key, state.threads, state.error, state.setup, state.create, state.reload]) // eslint-disable-line react-hooks/exhaustive-deps
  const notified = useRef<Set<string> | null>(null)
  useEffect(() => {
    const now = state.threads.filter((th) => th.waiting)
    if (notified.current === null) {
      if (state.threads.length || state.error === null) notified.current = new Set(now.map((th) => th.id))
      return
    }
    for (const th of now) {
      if (notified.current.has(th.id)) continue
      notified.current.add(th.id)
      if (typeof Notification === 'undefined' || Notification.permission === 'denied') continue
      const show = () => {
        const n = new Notification(t('{name}: {title}', { name: chat.title, title: th.title }), {
          body: th.detail ?? t('Espera você.'),
          tag: `${chat.pluginId}/${th.id}`
        })
        n.onclick = () => {
          window.focus()
          openPluginChat(chat.pluginId, chat.pageId, th.id)
        }
      }
      if (Notification.permission === 'granted') show()
      else void Notification.requestPermission().then((p) => p === 'granted' && show())
    }
    for (const id of [...notified.current]) if (!now.some((th) => th.id === id)) notified.current.delete(id)
  }, [chat, state.threads, state.error])
  return null
}

/**
 * Log do que o agente fez pelo MCP neste workspace (pelo servidor do app ou pelo vvpost-mcp que o
 * cliente iniciou), com os avisos de alteração da IA que pedem revisão. Abre na primeira chamada, tem
 * altura máxima com rolagem, se arrasta para outro canto e recolhe num botão em vez de sumir. Os avisos
 * pendentes ficam no topo até serem resolvidos; o log guarda como cada um saiu.
 */
export function AgentActivity({ quiet = false, environmentId = '', panel: visiblePanel = null }: { quiet?: boolean; environmentId?: string; panel?: string | null }) {
  const [calls, setCalls] = useState<readonly AgentCall[]>([])
  // Cada página de plugin com chat (contributes.pages[].chat, como o do VVBuilder) vira uma aba do balão; o log do MCP, a última.
  const allChats = usePluginChats()
  const [states, setStates] = useState<Record<string, ChatState>>({})
  // A pessoa abriu a central nesta sessão (pela barra de status).
  const [asked, setAsked] = useState(false)
  // A central só vira aba quando está em uso (a pessoa abriu, ou ela tem conversas): parada, ela abre pela barra de
  // status, e o balão segue como era (a aba do plugin, ou o log do agente sem abas).
  const isHub = (c: PluginChatInfo) => c.pluginId === 'vvpost' && c.pageId === 'central'
  const hubActive = asked || allChats.some((c) => isHub(c) && !!states[chatKey(c)]?.threads.length)
  const chats = allChats.filter((c) => !isHub(c) || hubActive)
  const onState = useCallback((key: string, state: ChatState) => setStates((all) => ({ ...all, [key]: state })), [])
  const waitingOf = (key: string) => states[key]?.threads.filter((th) => th.waiting).length ?? 0
  const waiting = chats.reduce((n, c) => n + waitingOf(chatKey(c)), 0)
  const [tab, setTab] = useState<string>(() => stored(TAB_KEY, (v): v is string => typeof v === 'string', 'chat'))
  // A aba lembrada de um plugin que saiu (ou o "chat" de antes de haver uma aba por plugin) cai no primeiro chat.
  const chat = chats.find((c) => chatKey(c) === tab) ?? (tab === 'mcp' ? undefined : chats[0])
  const shownTab = chat ? chatKey(chat) : 'mcp'
  const chatState = chat ? states[chatKey(chat)] : undefined
  // A barra de status e a notificação abrem o chat do plugin que pediu.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ pluginId: string; pageId: string }>).detail
      setTab(d?.pluginId ? chatKey(d) : 'chat')
      setOpenedOnPage(true)
      if (d?.pluginId === 'vvpost' && d.pageId === 'central') setAsked(true)
      setCollapsed(false)
      setIdle(false)
    }
    window.addEventListener(OPEN_PLUGIN_CHAT, onOpen)
    return () => window.removeEventListener(OPEN_PLUGIN_CHAT, onOpen)
  }, [])
  const pickTab = (v: string) => {
    setTab(v)
    store(TAB_KEY, v)
  }
  const reviews = useAiReviews()
  const [corner, setCorner] = useState<Corner>(() => stored(CORNER_KEY, isCorner, 'bottom-right'))
  // Recolhido pela pessoa: fica assim até ela abrir. Recolhido sozinho: abre na próxima chamada.
  // Sem escolha gravada, o balão abre; numa janela estreita ele cobriria metade do trabalho, então começa recolhido.
  const [collapsed, setCollapsed] = useState(() => stored(COLLAPSED_KEY, isFlag, window.innerWidth < NARROW_WINDOW ? '1' : '0') === '1')
  // Na página do próprio plugin as conversas já estão na tela e o balão cobriria o formulário dela: fica recolhido
  // enquanto a página está aberta, até a pessoa abrir (pelo botão, pela barra de status ou por uma notificação).
  const onOwnPage = !!chat && visiblePanel === `plugin:${chat.pluginId}:${chat.pageId}`
  const [openedOnPage, setOpenedOnPage] = useState(false)
  useEffect(() => setOpenedOnPage(false), [visiblePanel])
  const [idle, setIdle] = useState(false)
  const [hover, setHover] = useState(false)
  const [drag, setDrag] = useState<{
    x: number
    y: number
    dx: number
    dy: number
  } | null>(null)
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
    if (idle || collapsed || running || hover || shownTab !== 'mcp' || (pending.length && !quiet)) return
    const timer = setTimeout(() => setIdle(true), LINGER_MS)
    return () => clearTimeout(timer)
  }, [idle, collapsed, running, hover, shownTab, pending.length, quiet, signature])

  // O log rola sozinho para a última linha, a não ser que a pessoa tenha subido para ler.
  useLayoutEffect(() => {
    const el = log.current
    if (el && atEnd.current) el.scrollTop = el.scrollHeight
  }, [lines.length, signature, collapsed, idle])

  const setCollapsedBy = (v: boolean) => {
    setIdle(false)
    // Abrir ou recolher na página do plugin vale só para esta visita: a escolha gravada é a do resto do app.
    if (onOwnPage) return setOpenedOnPage(!v)
    setCollapsed(v)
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

  // Os chats são lidos mesmo sem aba: a contagem e o aviso do sistema não dependem dela.
  const watchers = allChats.map((c) => <ChatWatcher key={chatKey(c)} chat={c} environmentId={environmentId} onState={onState} />)
  if (!lines.length && !chats.length) return <>{watchers}</>
  const surface = calls.at(-1)?.surface === 'app' ? t('servidor do app') : calls.length ? t('iniciado pelo cliente') : null
  const shownPending = quiet ? [] : pending

  if ((onOwnPage ? !openedOnPage : collapsed) || (idle && !shownPending.length)) {
    return (
      <>
        {watchers}
        <button
          type="button"
          aria-label={chat ? t('Abrir o chat de {name}', { name: chat.title }) : t('Mostrar o log do agente')}
          title={chats.length > 1 ? chats.map((c) => c.title).join(' · ') : chat ? t('Abrir o chat de {name}', { name: chat.title }) : t('Mostrar o log do agente')}
          onClick={() => setCollapsedBy(false)}
          className={`fixed ${PLACE[corner]} z-50 flex items-center gap-1.5 rounded-full border ${pending.length || waiting ? 'border-warning' : 'border-accent'} bg-elevated px-3 py-1 text-[12px] text-fg shadow-lg hover:bg-surface`}
        >
          {running ? (
            <Loader2 size={13} className="animate-spin text-accent" aria-hidden />
          ) : chat ? (
            <MessagesSquare size={13} className="text-accent" aria-hidden />
          ) : (
            <Bot size={13} className="text-accent" aria-hidden />
          )}
          {chat ? chat.title : t('Agente')}
          {waiting > 0 && <Badge tone="warning">{t('{n} esperam você', { n: waiting })}</Badge>}
          {pending.length > 0 && <Badge tone="warning">{t('{n} para revisar', { n: pending.length })}</Badge>}
        </button>
      </>
    )
  }

  return (
    <>
      {watchers}
      <section
        ref={panel}
        role="status"
        aria-live="polite"
        aria-label={t('Atividade do agente pelo MCP')}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={drag ? { transform: `translate(${drag.dx}px, ${drag.dy}px)` } : undefined}
        className={`fixed ${PLACE[corner]} z-50 flex max-h-[min(70vh,560px)] w-[440px] max-w-[calc(100vw-2.5rem)] flex-col gap-2 rounded-lg border ${shownPending.length ? 'border-warning' : 'border-accent'} bg-elevated px-3.5 py-2.5 text-[12px] leading-relaxed text-fg shadow-lg`}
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
          {chats.length ? (
            <div role="tablist" aria-label={t('Balão do agente')} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto">
              {[
                ...chats.map((c) => ({
                  id: chatKey(c),
                  label: c.title,
                  waiting: waitingOf(chatKey(c))
                })),
                { id: 'mcp', label: t('MCP'), waiting: 0 }
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={shownTab === v.id}
                  onClick={() => pickTab(v.id)}
                  className={`shrink-0 border-b-2 px-1.5 py-0.5 ${shownTab === v.id ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'}`}
                >
                  {v.label}
                  {v.waiting > 0 && <span className="ml-1 text-warning tabular-nums">{v.waiting}</span>}
                </button>
              ))}
              {shownTab === 'mcp' && surface && <span className="truncate pl-1 text-muted">({surface})</span>}
            </div>
          ) : (
            <button type="button" className="min-w-0 flex-1 truncate text-left font-mono hover:underline" title={t('Abrir MCP & IA')} onClick={() => navigate({ module: 'mcp' })}>
              {t('Agente · MCP do VVPost')} {surface && <span className="text-muted">({surface})</span>}
            </button>
          )}
          <IconButton label={t('Recolher o log do agente')} className="h-5 w-5" onClick={() => setCollapsedBy(true)}>
            <ChevronDown size={13} aria-hidden />
          </IconButton>
        </header>
        {shownPending.length > 0 && <PendingReviews pending={shownPending} approve={reviews.approve} error={reviews.error} />}
        {chat && chatState && setupPending(chatState.setup) && <PendingChatNotice key={chatKey(chat)} chat={chat} />}
        {chat && chatState && setupPending(chatState.setup) && <PluginChatSetup chat={chat} setup={chatState.setup!} onRetry={chatState.reload} />}
        {chat && chatState && !setupPending(chatState.setup) && (
          <PluginChatPanel key={chatKey(chat)} chat={chat} environmentId={environmentId} threads={chatState.threads} create={chatState.create} error={chatState.error} reloadThreads={chatState.reload} />
        )}
        {shownTab === 'mcp' && !lines.length && <p className="text-muted">{t('Nenhuma chamada do agente pelo MCP nesta sessão.')}</p>}
        <ol
          ref={log}
          aria-label={t('Log do agente nesta sessão')}
          onScroll={(e) => {
            const el = e.currentTarget
            atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8
          }}
          className={`${shownTab === 'mcp' ? 'flex' : 'hidden'} min-h-0 flex-col gap-0.5 overflow-auto font-mono`}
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
    </>
  )
}
