import { useProjectPreferences } from './useProjectPreferences'
import { BUILDER_THREAD_PREFIX } from './plugin-chat-view'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AlertCircle, ArrowDown, ArrowLeft, PanelLeft, X, Check, Circle, Copy, ExternalLink, MessagesSquare, Paperclip, Plus, Send } from 'lucide-react'
import type { PluginChatCreate, PluginChatInfo, PluginChatMessage, PluginChatSetupStep, PluginChatThread, PluginChatView, PluginNativeOutcome, PluginStatusItem } from '@shared/ipc'
import { Button, cx, formatBytes, formatTime, IconButton } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { PLUGINS_CHANGED, pluginPanelId } from '../../panels/plugin-panels'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { useConfirmClick } from '../../lib/confirm-click'
import { t } from '../../i18n'
import { PluginChatSteps } from './PluginChatSteps'
import { ChatText } from './chat-text'
import { askTarget, noticeOf, type ChatNotice } from './plugin-chat-view'
import { PluginChatLive } from './PluginChatLive'
import { optionValues, PluginChatOptions, CliPermission } from './PluginChatOptions'
import { AttachButton, AttachChips, useChatAttachments } from './chat-attach'
import { followEnd, readAtEnd, scrollToEnd } from '../../lib/stick-to-end'

const TONE: Record<NonNullable<PluginChatThread['tone']>, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  muted: 'text-faint',
  running: 'text-info'
}
const OPEN_KEY = 'vvpost.agentLog.chatThread'

/**
 * A conversa aberta no balão, uma só para todos os chats (`<plugin>/<página>|<conversa>`): o balão mostra a lista de
 * conversas de todos ou uma conversa aberta, como as threads do Claude Code.
 */
function stored(): [string, string] | null {
  try {
    const v = localStorage.getItem(OPEN_KEY)
    const at = v?.indexOf('|') ?? -1
    return v && at > 0 ? [v.slice(0, at), v.slice(at + 1)] : null
  } catch {
    return null
  }
}
function remembered(key: string): string | null {
  const v = stored()
  return v && v[0] === key ? v[1] : null
}
/** O chat (`<plugin>/<página>`) da conversa que estava aberta no balão. */
export function rememberedChat(): string | null {
  return stored()?.[0] ?? null
}
function remember(key: string, id: string | null): void {
  try {
    if (id) localStorage.setItem(OPEN_KEY, `${key}|${id}`)
    else if (stored()?.[0] === key) localStorage.removeItem(OPEN_KEY)
  } catch {
    // sem armazenamento local: só não lembra
  }
}

/** As páginas de plugin com chat, relidas ao ligar ou desligar um plugin. */
export function usePluginChats(): PluginChatInfo[] {
  const [chats, setChats] = useState<PluginChatInfo[]>([])
  useEffect(() => {
    const load = () => void window.vvpost.pluginChats().then((r) => r.ok && setChats(r.value))
    load()
    window.addEventListener(PLUGINS_CHANGED, load)
    return () => window.removeEventListener(PLUGINS_CHANGED, load)
  }, [])
  return chats
}

/** As conversas de um chat, relidas a cada refreshSeconds com a janela visível (o balão conta as que esperam alguém). */
export function useChatThreads(chat: PluginChatInfo | undefined, environmentId: string) {
  const [threads, setThreads] = useState<PluginChatThread[]>([])
  const [create, setCreate] = useState<PluginChatCreate | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)
  const [setup, setSetup] = useState<PluginChatSetupStep[] | undefined>(undefined)
  const load = useCallback(() => {
    if (!chat) return
    void window.vvpost.pluginChat({ pluginId: chat.pluginId, pageId: chat.pageId, op: 'threads', ...(environmentId && { environmentId }) }).then((r) => {
      if (r.ok) {
        const v = r.value as { threads: PluginChatThread[]; setup?: PluginChatSetupStep[]; create?: PluginChatCreate }
        setThreads(v.threads)
        setSetup(v.setup)
        setCreate(v.create)
        setError(null)
      } else setError(r.message)
    })
  }, [chat, environmentId])
  useEffect(() => {
    load()
    const events = ['focus', WORKSPACE_CHANGED, PLUGINS_CHANGED]
    for (const name of events) window.addEventListener(name, load)
    const id = setInterval(() => document.visibilityState === 'visible' && load(), (chat?.refreshSeconds ?? 10) * 1000)
    return () => {
      for (const name of events) window.removeEventListener(name, load)
      clearInterval(id)
    }
  }, [load, chat?.refreshSeconds])
  return { threads, create, error, setup, reload: load }
}

export { noticeOf, type ChatNotice } from './plugin-chat-view'

const NOTICE_TONE: Record<ChatNotice['tone'], string> = {
  success: 'border-success/40 text-fg',
  warning: 'border-warning/60 text-warning',
  danger: 'border-danger/60 text-danger',
  muted: 'border-border text-muted',
  running: 'border-accent/40 text-fg'
}

/**
 * Trocar para a branch trazida: o checkout é pedido por quem usa o app (o plugin só traz a branch, nunca muda a árvore
 * de trabalho). Com mudança não commitada, o Git recusa e o aviso diz por quê.
 */
function SwitchBranch({ branch }: { branch: NonNullable<ChatNotice['branch']> }) {
  const [state, setState] = useState<{ busy?: boolean; done?: string; error?: string }>({})
  // A branch está no Git de outra pasta (a de onde o job saiu): o painel Git abre nesse repositório, sem trocar o workspace.
  if (branch.path)
    return (
      <div className="flex flex-col gap-0.5">
        <div>
          <Button size="sm" variant={branch.merged ? 'secondary' : 'primary'} onClick={() => navigate({ module: 'git', repoDir: branch.path! })}>
            {t('Abrir no painel Git')}
          </Button>
        </div>
        {!branch.merged && <p className="text-[11px] text-muted">{t('Ela está no repositório do job, em {path}: o painel Git abre nesse repositório.', { path: branch.path })}</p>}
      </div>
    )
  if (branch.project) return <p className="text-[11px] text-muted">{t('Para ver o que ela trouxe, troque para ela no painel Git do projeto {project}.', { project: branch.project })}</p>
  if (state.done) return <p className="text-[11px] text-success">{state.done}</p>
  const run = (call: () => ReturnType<typeof window.vvpost.checkoutBranch>, done: string) => {
    setState({ busy: true })
    void call().then((r) => {
      if (!r.ok) return setState({ error: r.message })
      setState({ done })
      window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    })
  }
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="primary"
          disabled={!!state.busy}
          onClick={() => run(() => window.vvpost.fastForwardBranch(branch.name), t('{name} entrou na sua branch: o Explorador já mostra a entrega.', { name: branch.name }))}
        >
          {t('Juntar na branch atual')}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={!!state.busy}
          onClick={() => run(() => window.vvpost.checkoutBranch(branch.name), t('Na branch {name}: o Explorador já mostra o que ela trouxe.', { name: branch.name }))}
        >
          {t('Trocar para {name}', { name: branch.name })}
        </Button>
      </div>
      {state.error && <p className="text-[11px] text-danger">{state.error}</p>}
    </div>
  )
}

function Notice({ notice, onClose }: { notice: ChatNotice; onClose(): void }) {
  const [copied, setCopied] = useState(false)
  const Icon = notice.tone === 'danger' || notice.tone === 'warning' ? AlertCircle : Check
  return (
    <div role={notice.tone === 'danger' ? 'alert' : 'status'} className={cx('flex flex-col gap-1 rounded border px-2 py-1 text-[12px]', NOTICE_TONE[notice.tone])}>
      <div className="flex items-start gap-1.5">
        <Icon size={13} aria-hidden className={cx('mt-0.5 shrink-0', notice.tone === 'success' ? 'text-success' : undefined)} />
        <p className="min-w-0 flex-1 break-words select-text">{notice.text}</p>
        <button type="button" className="shrink-0 text-[11px] text-muted hover:text-fg" onClick={onClose} aria-label={t('Dispensar o aviso')}>
          ×
        </button>
      </div>
      {notice.branch && <SwitchBranch branch={notice.branch} />}
      {notice.copy && (
        <div className="flex flex-col gap-0.5">
          {notice.copy.label && <span className="text-[11px] text-muted">{notice.copy.label}</span>}
          <div className="flex items-start gap-1">
            <pre className="min-w-0 flex-1 overflow-x-auto rounded bg-surface px-1.5 py-1 font-mono text-[11.5px] whitespace-pre-wrap break-all text-fg select-text">{notice.copy.text}</pre>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                void navigator.clipboard.writeText(notice.copy!.text).then(
                  () => setCopied(true),
                  () => setCopied(false)
                )
              }
            >
              <Copy size={12} aria-hidden /> {copied ? t('Copiado') : t('Copiar')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

function Bubble({ m, onReply, ask, onAttachment }: { m: PluginChatMessage; onReply?: () => void; ask?: boolean; onAttachment?: (action: string) => void }) {
  return (
    <li
      data-msg={m.id}
      className={cx(
        'flex min-w-0 max-w-[94%] flex-col gap-1 rounded-xl border px-3 py-2 transition-shadow',
        m.me ? 'self-end rounded-br-sm border-accent/30 bg-accent/10' : 'self-start rounded-bl-sm border-border bg-surface',
        m.open && 'border-warning',
        ask && 'border-warning ring-2 ring-warning/60'
      )}
    >
      <div className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
        <span className="font-semibold text-fg">{m.from}</span>
        {m.to && <span className="text-muted">→ {m.to}</span>}
        {m.kind && <span className={cx('rounded-full border px-1.5 leading-4', m.open ? 'border-warning text-warning' : 'border-border text-muted')}>{m.open ? t('pergunta aberta') : m.kind}</span>}
        {m.at && <span className="ml-auto text-faint">{formatTime(Date.parse(m.at))}</span>}
      </div>
      {m.quote && <p className="mt-0.5 border-l-2 border-border pl-1.5 text-[11px] text-muted">{m.quote}</p>}
      <ChatText text={m.text} />
      {!!m.attachments?.length && (
        <div className="mt-1 flex flex-wrap gap-1">
          {m.attachments.map((a, i) =>
            a.action && onAttachment ? (
              <button
                key={i}
                type="button"
                title={t('Mostrar na pasta')}
                onClick={() => onAttachment(a.action!)}
                className="inline-flex items-center gap-1 rounded border border-border px-1.5 text-[11px] text-muted hover:border-accent hover:text-fg"
              >
                <Paperclip size={10} aria-hidden />
                {a.name}
                {a.size !== undefined && ` · ${formatBytes(a.size)}`}
              </button>
            ) : (
              <span key={i} className="inline-flex items-center gap-1 rounded border border-border px-1.5 text-[11px] text-muted">
                <Paperclip size={10} aria-hidden />
                {a.name}
                {a.size !== undefined && ` · ${formatBytes(a.size)}`}
              </span>
            )
          )}
        </div>
      )}
      {!!m.reactions?.length && (
        <div className={cx('mt-1 flex flex-wrap gap-1', m.me && 'self-end')}>
          {m.reactions.map((r, i) => (
            <span key={i} title={r.from} aria-label={`${r.from}: ${r.emoji}`} className="inline-flex items-center rounded-full border border-border bg-surface px-1.5 text-[12px] leading-5">
              {r.emoji}
            </span>
          ))}
        </div>
      )}
      {onReply && (
        <button type="button" onClick={onReply} className="mt-1 self-start text-[11px] text-accent hover:underline">
          {t('Responder')}
        </button>
      )}
    </li>
  )
}

/**
 * O chat de uma página de plugin no balão do canto (contributes.pages[].chat): a lista de conversas e a conversa aberta,
 * desenhadas pelo app com o que o processo do plugin devolve. Escrever, responder uma pergunta e as ações da conversa
 * (aprovar, pedir mudança...) vão ao plugin; o que volta é conferido no main antes de chegar aqui.
 */
export function PluginChatPanel(props: {
  chat: PluginChatInfo
  environmentId: string
  threads: PluginChatThread[]
  unified?: boolean
  worker?: PluginChatInfo | undefined
  create?: PluginChatCreate | undefined
  error: string | null
  reloadThreads(): void
  /** Outra conversa (de outro chat) abriu no balão, ou a pessoa voltou à lista: esta fecha a sua. */
  shut?: boolean
  /** Abriu (true) ou fechou (false) uma conversa: o balão mostra só ela, ou a lista de todos os chats. */
  onOpenChange?(open: boolean): void
}) {
  const { chat, environmentId } = props
  const key = `${chat.pluginId}/${chat.pageId}`
  const [selection, setOpenId] = useState<string | null>(() => remembered(key))
  const builder = props.unified && selection?.startsWith(BUILDER_THREAD_PREFIX)
  const source = builder ? props.worker : chat
  const openId = builder ? selection!.slice(BUILDER_THREAD_PREFIX.length) : selection
  const [view, setView] = useState<PluginChatView | null>(null)
  const [viewError, setViewError] = useState<string | null>(null)
  const [sidebar, setSidebar] = useState(() => window.innerWidth >= 760)
  const drafts = useRef(new Map<string, string>())
  const [draft, setDraft] = useState('')
  const [deferred, setDeferred] = useState<string | null>(null)
  const loadVersion = useRef(0)
  const scope = key + '|' + environmentId + '|' + selection
  const [to, setTo] = useState('')
  const [replyTo, setReplyTo] = useState<PluginChatMessage | null>(null)
  const [busy, setBusy] = useState(false)
  // Os seletores (CLI, modelo, esforço) que a pessoa mexeu, por cima do que a conversa ou o pedido novo trazem.
  const [requestOptions, setRequestOptions] = useState<Record<string, string>>({})
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState<ChatNotice | null>(null)
  // O pedido novo (chat.create): a caixa do balão vazio, o "Novo pedido" da lista e o pedido sugerido pelo menu de contexto.
  const [request, setRequest] = useState<{ text: string; target?: unknown; focus?: boolean } | null>(null)
  // A mensagem mandada aparece na hora, até a conversa relida trazer a do plugin.
  const [echo, setEcho] = useState<PluginChatMessage[]>([])
  // Os arquivos da caixa da conversa aberta e da caixa de pedido novo, quando a página os aceita (compose/create.attachments).
  const attach = useChatAttachments(view?.compose?.attachments)
  const attachNew = useChatAttachments(props.create?.attachments)
  // Mensagens que chegaram com a lista rolada para cima.
  const [unseen, setUnseen] = useState(0)
  // Aberta pelo "esperam você" (balão, lista, notificação, barra de status): ao chegar, rola até a mensagem que pede a
  // ação e destaca ela e os botões por uns segundos.
  const askPending = useRef(false)
  const [askTick, setAskTick] = useState(0)
  const [asked, setAsked] = useState<string | null>(null)
  const confirmClick = useConfirmClick()
  const list = useRef<HTMLOListElement>(null)
  const atEnd = useRef(true)
  const seenCount = useRef(0)
  const base = { pluginId: source?.pluginId ?? chat.pluginId, pageId: source?.pageId ?? chat.pageId, ...(environmentId && { environmentId }) }

  const open = (id: string | null, keep?: ChatNotice | null, ask?: boolean) => {
    // A mesma conversa: fica a que está na tela (a leitura não roda de novo para o mesmo id).
    const same = id === selection
    setOpenId(id)
    remember(key, id)
    props.onOpenChange?.(!!id)
    askPending.current = !!id && !!ask
    setAsked(null)
    if (ask) setAskTick((n) => n + 1)
    if (!same) {
      loadVersion.current++
      setView(null)
      setDeferred(null)
      if (selection) {
        if (draft) drafts.current.set(selection, draft)
        else drafts.current.delete(selection)
      }
      setDraft(id ? drafts.current.get(id) ?? '' : '')
      attach.clear()
    }
    setViewError(null)
    setReplyTo(null)
    setNotice(keep ?? null)
    setEcho([])
    setPicked({})
    setUnseen(0)
    seenCount.current = 0
    confirmClick.disarm()
    atEnd.current = true
  }
  // Quem pediu para abrir o chat (barra de status, notificação, Explorador, menu de contexto) pode mandar junto o aviso
  // da resposta e o pedido sugerido; o balão fechado ainda não tem o painel, então o pedido espera aqui.
  const consume = () => {
    const p = takePending(key)
    if (!p) return
    if (p.threadId) open(p.threadId, p.notice, p.ask)
    else if (p.notice) setNotice(p.notice)
    if (p.draft !== undefined) {
      if (!p.threadId) open(null, p.notice)
      setRequest({ text: p.draft, ...(p.target !== undefined && { target: p.target }), focus: true })
    }
  }
  useEffect(() => {
    consume()
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ pluginId: string; pageId: string; threadId?: string; ask?: boolean }>).detail
      if (d.pluginId !== chat.pluginId || d.pageId !== chat.pageId) return
      if (pending.has(key)) consume()
      else if (d.threadId) open(d.threadId, null, d.ask)
    }
    window.addEventListener(OPEN_PLUGIN_CHAT, onOpen)
    return () => window.removeEventListener(OPEN_PLUGIN_CHAT, onOpen)
  })

  // Outra conversa abriu no balão: esta volta à lista (só quando muda, para não fechar a que acabou de abrir).
  useEffect(() => {
    if (props.shut && openId) open(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.shut])

  const loadView = useCallback(() => {
    if (!openId || !source) return
    const version = ++loadVersion.current
    void window.vvpost.pluginChat({ ...base, op: 'thread', params: { id: openId } }).then((r) => {
      if (version !== loadVersion.current) return
      if (r.ok) {
        const v = r.value as PluginChatView
        setView(v)
        setEcho([])
        setViewError(null)
        // Chegou mensagem com a lista rolada para cima: conta, para o "novas mensagens".
        if (seenCount.current && v.messages.length > seenCount.current && !atEnd.current) setUnseen((n) => n + v.messages.length - seenCount.current)
        seenCount.current = v.messages.length
      } else setViewError(r.message)
    })
    // base muda a cada render; o que importa é o chat, o ambiente e a conversa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.pluginId, source?.pageId, environmentId, selection])
  useEffect(() => {
    loadView()
    const id = setInterval(() => document.visibilityState === 'visible' && loadView(), chat.refreshSeconds * 1000)
    return () => clearInterval(id)
  }, [loadView, chat.refreshSeconds])

  const shown = view ? [...view.messages, ...echo] : echo
  // A conversa abre no fim e segue as novas; uma mensagem que muda (reação, texto relido) também, enquanto a pessoa
  // está no fim.
  useLayoutEffect(() => {
    const el = list.current
    if (el && atEnd.current) scrollToEnd(el)
  }, [view, echo])
  // Chegou a conversa aberta pelo "esperam você": rola até a mensagem que pede a ação, no meio da lista, e destaca.
  useLayoutEffect(() => {
    const el = list.current
    if (!askPending.current || !view || !el) return
    askPending.current = false
    const target = askTarget(view.messages)
    if (!target) return
    const node = el.querySelector<HTMLElement>(`[data-msg="${CSS.escape(target)}"]`)
    node?.scrollIntoView?.({ block: 'center' })
    atEnd.current = readAtEnd(el, atEnd.current)
    setAsked(target)
  }, [view, askTick])
  useEffect(() => {
    if (!asked) return
    const id = setTimeout(() => setAsked(null), 4000)
    return () => clearTimeout(id)
  }, [asked])
  // O balão esconde a seção (display: none) e o navegador zera a rolagem: ao reaparecer, e quando a lista ou uma
  // mensagem muda de altura, volta ao fim se a pessoa estava lá.
  useEffect(() => {
    const el = list.current
    if (!el) return
    return followEnd(el, () => atEnd.current)
  }, [selection])
  const toEnd = () => {
    const el = list.current
    if (el) scrollToEnd(el)
    atEnd.current = true
    setUnseen(0)
  }

  const after = (r: Awaited<ReturnType<typeof window.vvpost.pluginChat>>) => {
    setBusy(false)
    if (!r.ok) {
      setEcho([])
      setNotice({ text: r.message, tone: 'danger' })
      return
    }
    const v = r.value as PluginNativeOutcome
    // A resposta pediu uma revisão: o diff abre no painel Git, ao lado do chat.
    if (v.review) navigate({ module: 'git', reviewId: v.review.id })
    // Configurar campainha, na central: a tela do MCP.
    if (v.open === 'mcp') navigate({ module: 'mcp' })
    const said = noticeOf(v)
    // Trouxe e juntou na branch atual: o Explorador e o painel Git leem a pasta de novo.
    if ((v.received as { merged?: unknown } | undefined)?.merged === true) window.dispatchEvent(new Event(WORKSPACE_CHANGED))
    // A resposta levou a outra conversa (o pedido virou "job:12"): abre nela, com o aviso.
    if (v.chat && v.chat !== openId) open(builder ? BUILDER_THREAD_PREFIX + v.chat : v.chat, said)
    else {
      setNotice(said)
      atEnd.current = true
      loadView()
    }
    props.reloadThreads()
  }
  const send = () => {
    const text = draft.trim()
    if (!text || !openId || busy || !view?.compose) return
    if (view.compose.defer) {
      setDeferred(scope)
      return
    }
    setBusy(true)
    setNotice(null)
    const files = attach.files
    setEcho([
      {
        id: `eco-${Date.now()}`,
        from: t('Você'),
        me: true,
        text,
        ...(replyTo && { quote: `${replyTo.from}: ${replyTo.text.slice(0, 160)}` }),
        ...(files.length && { attachments: files.map((f) => ({ name: f.name, size: f.size })) }),
        kind: t('enviando')
      }
    ])
    atEnd.current = true
    // A caixa esvazia na hora, com a mensagem no eco; se o plugin recusar, o texto volta para a caixa.
    setDraft('')
    void window.vvpost
      .pluginChat({
        ...base,
        op: 'send',
        params: {
          id: openId,
          text,
          ...(view?.compose?.to?.[0]?.value === 'relay' && !replyTo ? { to: 'relay' } : to && to !== 'relay' ? { to } : {}),
          ...(replyTo && { replyTo: replyTo.id }),
          ...(view?.options && { options: optionValues(view.options, picked) }),
          ...(files.length && { attachments: files })
        }
      })
      .then((r) => {
        if (r.ok) {
          setReplyTo(null)
          attach.clear()
        } else setDraft((d) => d || text)
        after(r)
      })
  }
  useEffect(() => {
    const disarm = () => setDeferred(null)
    window.addEventListener(WORKSPACE_CHANGED, disarm)
    return () => window.removeEventListener(WORKSPACE_CHANGED, disarm)
  }, [])
  // This is an armed draft, never a relay message. Leaving the conversation disarms it.
  useEffect(() => {
    if (!deferred) return
    if (scope !== deferred || !view?.compose || viewError) return setDeferred(null)
    if (!view.compose.defer && !busy) {
      setDeferred(null)
      send()
    }
  }, [scope, deferred, view, busy, viewError])
  const act = (action: string, confirm?: string) => {
    if (!openId || busy) return
    if (!confirmClick.click(action, confirm)) return
    setBusy(true)
    void window.vvpost.pluginChat({ ...base, op: 'action', params: { id: openId, action, ...(draft.trim() && { text: draft.trim() }) } }).then((r) => {
      if (r.ok && !openId.startsWith('conversa:')) setDraft('')
      after(r)
    })
  }
  // O clique num anexo (attachments[].action): a ação sem o rascunho da caixa, que fica como está.
  const openAttachment = (action: string) => {
    if (!openId) return
    void window.vvpost.pluginChat({ ...base, op: 'action', params: { id: openId, action } }).then(after)
  }
  // Mudar um seletor numa conversa vale na hora (ação `options`), como trocar o modelo no Claude Code.
  const pick = (id: string, value: string) => {
    const next = { ...picked, [id]: value }
    setPicked(next)
    if (!openId || !view?.options) return
    void window.vvpost.pluginChat({ ...base, op: 'action', params: { id: openId, action: 'options', options: optionValues(view.options, next) } }).then((r) => {
      if (!r.ok) setNotice({ text: r.message, tone: 'danger' })
      else loadView()
    })
  }
  const requestText = request?.text ?? ''
  const create = (action?: string) => {
    const text = requestText.trim()
    if (!text || busy) return
    setBusy(true)
    setNotice(null)
    const options = props.create?.options
    void window.vvpost
      .pluginChat({
        ...base,
        op: 'create',
        params: {
          text,
          ...(action && { action }),
          ...(request?.target !== undefined && { target: request.target }),
          ...(options && { options: optionValues(options, requestOptions) }),
          ...(attachNew.files.length && { attachments: attachNew.files })
        }
      })
      .then((r) => {
        if (r.ok) {
          setRequest(null)
          setRequestOptions({})
          attachNew.clear()
        }
        after(r)
      })
  }

  const history = (
    <ul className="flex min-h-0 flex-col overflow-auto overscroll-contain" aria-label={props.unified ? t('Conversas') : t('Conversas de {name}', { name: chat.title })}>
          {props.threads.map((th) => (
            <li key={th.id}>
              <button type="button" disabled={busy} aria-current={selection === th.id ? 'page' : undefined} title={th.title} onClick={() => {
                if (selection !== th.id) open(th.id, null, th.waiting)
                if (window.innerWidth < 760) setSidebar(false)
              }} className="flex w-full aria-[current=page]:bg-accent/15 items-center gap-2.5 rounded-lg border-b border-border px-2 py-2.5 text-left hover:bg-surface">
                <Circle size={8} strokeWidth={0} fill="currentColor" aria-hidden className={th.waiting ? 'text-warning' : th.tone ? TONE[th.tone] : 'text-faint'} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] text-fg">{th.title}</span>
                  {th.detail && <span className="block truncate text-[11px] text-muted">{th.detail}</span>}
                </span>
                {th.badge && <span className={cx('shrink-0 text-[11px] tabular-nums', th.waiting ? 'text-warning' : 'text-faint')}>{th.badge}</span>}
              </button>
            </li>
          ))}
        </ul>
  )
  function frame(content: ReactNode) {
    if (!props.unified) return content
    return (
      <div className="relative flex h-[min(65vh,510px)] min-h-0 flex-1 gap-3">
        {sidebar && (
          <aside className="absolute inset-y-0 left-0 z-10 flex w-[min(240px,80%)] shrink-0 flex-col gap-2 rounded-xl border border-border bg-panel p-2 shadow-lg min-[760px]:static min-[760px]:shadow-none">
            <button type="button" disabled={busy} onClick={() => {
              if (selection) open(null)
              if (window.innerWidth < 760) setSidebar(false)
            }} className="flex items-center gap-2 rounded-lg bg-accent/10 px-2 py-2 text-xs font-semibold text-fg hover:bg-accent/20">
              <Plus size={14} aria-hidden /> {t('Central')}
            </button>
            <span className="px-2 text-[11px] font-medium text-muted">{t('Conversas')}</span>
            {history}
          </aside>
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-center gap-2">
            <IconButton label={t('Alternar lista de conversas')} className="ml-auto h-6 w-6 min-[760px]:ml-0" onClick={() => setSidebar(!sidebar)}>
              <PanelLeft size={15} aria-hidden />
            </IconButton>
            {!selection && <span className="text-xs font-medium text-muted">{t('Novo pedido')}</span>}
          </div>
          {content}
        </div>
      </div>
    )
  }

  if (!openId) {
    const offer = props.create ?? (request && !props.unified ? {} : undefined)
    const boxOpen = !!offer && (props.unified || !!request || (!props.threads.length && !props.error))
    const buttons = offer?.actions?.length ? offer.actions : [{ id: '', label: t('Enviar'), primary: true }]
    const main = buttons.find((b) => b.primary) ?? buttons[0]!
    return frame(
      <div className={cx('flex min-h-0 flex-col gap-1', props.unified && 'flex-1 justify-center')}>
        {props.error && <p className="text-[12px] text-danger">{props.error}</p>}
        {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
        {boxOpen && (
          <div className="flex max-h-[58vh] shrink-0 flex-col gap-2 overflow-auto rounded-2xl border border-border bg-panel p-3 focus-within:border-accent" role="group" aria-label={t('Pedido novo a {name}', { name: chat.title })}>
            {!props.unified && <span className="text-[12px] font-semibold text-fg">{t('Peça algo a {name}', { name: chat.title })}</span>}
            {offer.detail && !props.unified && <span className="text-[11px] text-muted">{offer.detail}</span>}
            <textarea
              value={requestText}
              // O pedido sugerido pelo menu de contexto chega com o foco, para a pessoa ajustar e mandar.
              autoFocus={request?.focus}
              onChange={(e) => setRequest((r) => ({ ...r, text: e.target.value, focus: false }))}
              onPaste={attachNew.onPaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  create(main.id || undefined)
                }
              }}
              rows={request?.target !== undefined ? 5 : 3}
              aria-label={t('O pedido')}
              placeholder={offer.placeholder ?? t('Descreva o que você quer')}
              className="min-h-14 max-h-40 w-full resize-y rounded-lg border border-transparent bg-surface px-3 py-2 text-[13px] leading-5 text-fg outline-none focus:border-accent"
            />
            <PluginChatOptions options={offer.options} values={optionValues(offer.options, requestOptions)} disabled={busy} onChange={(id, value) => setRequestOptions((p) => ({ ...p, [id]: value }))} />
            <AttachChips state={attachNew} />
            <div className="flex flex-wrap items-center gap-1">
              <AttachButton state={attachNew} disabled={busy} />
              {props.unified && <CliPermission options={offer.options} values={optionValues(offer.options, requestOptions)} disabled={busy} onChange={(id, value) => setRequestOptions(p => ({...p, [id]:value}))} />}
              {props.unified && <MergeApproval />}
              {(props.unified ? !!requestText || !!attachNew.files.length : !!props.threads.length) && (
                <Button aria-label={t('Cancelar')} title={t('Cancelar')} size="sm" variant="ghost" disabled={busy} onClick={() => {
                  setRequest(null)
                  setRequestOptions({})
                  attachNew.clear()
                }}>
                  <X size={13} aria-hidden />
                </Button>
              )}
              <span className="flex-1" />
              {buttons.map((b) => (
                <Button key={b.id || 'enviar'} size="sm" variant={b.primary ? 'primary' : 'secondary'} disabled={busy || !requestText.trim()} onClick={() => create(b.id || undefined)} title={b === main ? t('Ctrl+Enter envia') : undefined}>
                  {b === main && <Send size={12} aria-hidden />} {b.label}
                </Button>
              ))}
            </div>
          </div>
        )}
        {!boxOpen && offer && (
          <Button size="sm" variant="secondary" className="self-start" onClick={() => setRequest({ text: '', focus: true })}>
            <Plus size={12} aria-hidden /> {t('Novo pedido')}
          </Button>
        )}
        {!props.threads.length && !props.error && !offer && <p className="py-2 text-[12px] text-muted">{t('Nenhuma conversa agora.')}</p>}
        {!props.unified && history}
      </div>
    )
  }

  const approval = props.unified && !builder ? (view as (PluginChatView & {approval?: {key:string; preview:string}}) | null)?.approval : undefined
  const decide = (decision: 'allow' | 'deny') => {
    if (!approval || busy || !openId) return
    setBusy(true)
    void window.vvpost.pluginChat({ ...base, op:'action', params:{id:openId, action:'cli:' + decision + ':' + approval.key} }).then(after)
  }
  const requires = view?.actions.some((a) => a.text === 'required') ?? false
  return frame(
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <IconButton label={props.unified ? t('Voltar à Central') : t('Voltar às conversas')} className="h-6 w-6" onClick={() => open(null)}>
          <ArrowLeft size={13} aria-hidden />
        </IconButton>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-fg">{view?.title ?? '…'}</span>
          {view?.detail && <span className="block truncate text-[11px] text-muted">{view.detail}</span>}
        </span>
        {view?.route !== undefined && (
          <IconButton label={t('Abrir em {name}', { name: source?.title ?? chat.title })} className="h-6 w-6" onClick={() => navigate({ module: pluginPanelId(base.pluginId, base.pageId), route: view.route! })}>
            <ExternalLink size={13} aria-hidden />
          </IconButton>
        )}
      </div>
      <PluginChatSteps steps={view?.steps} />
      <PluginChatLive live={view?.live} />
      {viewError && <p className="text-[12px] text-danger">{viewError}</p>}
      <ol
        ref={list}
        aria-label={t('Mensagens')}
        onScroll={(e) => {
          const el = e.currentTarget
          atEnd.current = readAtEnd(el, atEnd.current)
          if (atEnd.current) setUnseen(0)
        }}
        className="flex min-h-[80px] flex-1 flex-col gap-1.5 overflow-auto overscroll-contain px-1 py-2"
      >
        {view && !shown.length && <li className="text-[12px] text-muted">{t('Ninguém falou ainda.')}</li>}
        {shown.map((m) => (
          <Bubble
            key={m.id}
            m={m}
            ask={asked === m.id}
            onAttachment={openAttachment}
            {...(m.open && {
              onReply: () => {
                setReplyTo(m)
                setTo('')
              }
            })}
          />
        ))}
      </ol>
      {unseen > 0 && (
        <button type="button" onClick={toEnd} className="flex items-center gap-1 self-center rounded-full border border-accent/60 bg-accent/10 px-2 text-[11px] text-accent">
          <ArrowDown size={11} aria-hidden /> {t('Novas mensagens abaixo')}
        </button>
      )}
      {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
      {approval && (
        <section role="alert" className="flex max-h-[42vh] shrink-0 flex-col gap-2 overflow-auto rounded-xl border border-warning bg-panel p-3">
          <strong>{t('Permitir esta ação da CLI?')}</strong>
          <pre dir="ltr" className="min-h-12 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface p-2 text-[11px]">{approval.preview}</pre>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy} onClick={() => decide('deny')}>{t('Recusar ação')}</Button>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => decide('allow')}>{t('Permitir uma vez')}</Button>
          </div>
        </section>
      )}
      {view && !approval && (view.compose || view.actions.length > 0) && (
        <div className={cx('flex max-h-[44vh] shrink-0 flex-col gap-2 overflow-auto rounded-xl border bg-panel p-2 transition-colors focus-within:border-accent', asked && view.actions.length ? 'border-warning' : 'border-border')}>
          {replyTo && (
            <div className="flex items-center gap-1 text-[11px] text-muted">
              <span className="min-w-0 flex-1 truncate">{t('Respondendo a {name}: {text}', { name: replyTo.from, text: replyTo.text })}</span>
              <button type="button" className="text-accent hover:underline" onClick={() => setReplyTo(null)}>
                {t('Cancelar')}
              </button>
            </div>
          )}
          {deferred && <div className="flex items-center justify-between gap-2 text-xs text-muted" role="status">
            {t('Envio após a resposta. Mantenha a conversa aberta.')}
            <button className="text-accent" onClick={() => setDeferred(null)}>{t('Cancelar envio')}</button>
          </div>}
          <textarea
            readOnly={!!deferred}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPaste={deferred ? undefined : attach.onPaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                send()
              }
            }}
            rows={2}
            aria-label={t('Mensagem')}
            placeholder={view.compose?.placeholder ?? t('Escreva uma mensagem')}
            className="min-h-14 max-h-40 w-full resize-y rounded-lg border border-transparent bg-surface px-3 py-2 text-[13px] leading-5 text-fg outline-none focus:border-accent"
          />
          <PluginChatOptions options={view.options} values={optionValues(view.options, picked)} onChange={pick} />
          <AttachChips state={attach} />
          <div className="flex flex-wrap items-center gap-1">
            {(['main', 'checks', 'preview'] as const).map(group => {
              const buttons = view.actions.filter(a => {
                if (a.id.startsWith('preview-')) return group === 'preview'
                if (/^(verificar|verify-)/.test(a.id)) return group === 'checks'
                return group === 'main'
              }).map(a => {
              const armed = confirmClick.armed === a.id && !!a.confirm
              return (
                <Button key={a.id} size="sm" variant={armed ? 'danger' : a.primary ? 'primary' : 'secondary'} disabled={busy || (a.text === 'required' && !draft.trim())} onClick={() => act(a.id, a.confirm)}>
                  {armed ? a.confirm : a.label}
                </Button>
              )
                          })
              if (!buttons.length) return null
              if (group === 'main') return buttons
              return (
                <details key={group} className="rounded-md border border-border bg-surface px-2 py-1 text-xs open:w-full">
                  <summary className="cursor-pointer font-medium">{group === 'preview' ? t('Ambiente') : t('Verificações')}</summary>
                  <div className="mt-2 flex flex-wrap gap-1">{buttons}</div>
                </details>
              )
            })}
            <span className="flex-1" />
            {view.compose && props.unified && !builder && <CliPermission options={view.options} values={optionValues(view.options, picked)} disabled={busy || !!view.live} onChange={pick} />}
            {view.compose && props.unified && !builder && <MergeApproval />}
            {view.compose && !props.unified && <span className="text-[10px] text-muted">{t('Ctrl + Enter')}</span>}
            {view.compose && <AttachButton state={attach} disabled={busy || !!deferred} />}
            {view.compose?.to && !replyTo && (
              <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('Para quem')} className="h-6 rounded border border-border bg-surface px-1 text-[12px] text-fg">
                {view.compose.to.map((o) => (
                  <option key={o.value} value={o.value === view.compose!.to![0]!.value ? '' : o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            )}
            {view.compose && (
              <Button size="sm" variant="primary" disabled={busy || !!deferred || !draft.trim()} onClick={send} title={t('Ctrl+Enter envia')}>
                <Send size={12} aria-hidden /> {view.compose.defer ? t('Enviar depois') : replyTo ? t('Responder') : t('Enviar')}
              </Button>
            )}
          </div>
          {requires && !draft.trim() && <p className="text-[11px] text-faint">{t('Algumas ações pedem um comentário na caixa acima.')}</p>}
        </div>
      )}
    </div>
  )
}

/** Pede ao balão do canto que abra o chat de uma página (barra de status, notificação, resposta de ação ou de menu). */
/**
 * O aviso que espera o chat abrir, mostrado enquanto o balão ainda está no passo a passo (sem agente pronto): a branch
 * trazida não pode esperar o login para oferecer Juntar na branch atual.
 */
export function PendingChatNotice({ chat }: { chat: PluginChatInfo }) {
  const key = `${chat.pluginId}/${chat.pageId}`
  const [notice, setNotice] = useState<ChatNotice | null>(null)
  useEffect(() => {
    const take = () => {
      const p = pending.get(key)
      if (!p?.notice || p.draft !== undefined || p.threadId) return
      pending.delete(key)
      setNotice(p.notice)
    }
    take()
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ pluginId: string; pageId: string }>).detail
      if (`${d.pluginId}/${d.pageId}` === key) take()
    }
    window.addEventListener(OPEN_PLUGIN_CHAT, onOpen)
    return () => window.removeEventListener(OPEN_PLUGIN_CHAT, onOpen)
  }, [key])
  return notice ? <Notice notice={notice} onClose={() => setNotice(null)} /> : null
}

export const OPEN_PLUGIN_CHAT = 'vvpost:open-plugin-chat'
/** O que vai junto ao abrir: o aviso da resposta e o pedido sugerido (com o alvo do menu de contexto). */
export interface OpenChatExtra {
  notice?: ChatNotice | null
  draft?: string
  target?: unknown
  /** Abre pelo "esperam você": a conversa rola até a mensagem que pede a ação. Sem threadId, o balão abre a primeira que espera. */
  ask?: boolean
}
const pending = new Map<string, OpenChatExtra & { threadId?: string }>()
function takePending(key: string) {
  const p = pending.get(key)
  pending.delete(key)
  return p
}
export function openPluginChat(pluginId: string, pageId: string, threadId?: string, extra?: OpenChatExtra): void {
  if (pluginId === 'vvpost-vvbuilder' && pageId === 'console' && (threadId || !extra?.ask)) {
    if (threadId) threadId = BUILDER_THREAD_PREFIX + threadId
    pluginId = 'vvpost'
    pageId = 'central'
  }
  const key = `${pluginId}/${pageId}`
  if (threadId) remember(key, threadId)
  // Com o balão fechado, o painel ainda não existe: ele lê o que ficou aqui ao montar.
  if (extra && (extra.notice || extra.draft !== undefined || (extra.ask && threadId))) pending.set(key, { ...extra, ...(threadId && { threadId }) })
  window.dispatchEvent(new CustomEvent(OPEN_PLUGIN_CHAT, { detail: { pluginId, pageId, threadId, ...(extra?.ask && { ask: true }) } }))
}

const STATUS_TONE: Record<NonNullable<PluginStatusItem['tone']>, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  muted: 'bg-faint',
  running: 'bg-info'
}

/** Os itens dos plugins na barra de status (contributes.pages[].status), relidos a cada refreshSeconds. */
export function PluginStatusItems({ environmentId }: { environmentId: string }) {
  const [items, setItems] = useState<PluginStatusItem[]>([])
  const load = useCallback(() => void window.vvpost.pluginStatus(environmentId || undefined).then((r) => r.ok && setItems(r.value)), [environmentId])
  useEffect(() => {
    load()
    const events = ['focus', WORKSPACE_CHANGED, PLUGINS_CHANGED]
    for (const name of events) window.addEventListener(name, load)
    return () => {
      for (const name of events) window.removeEventListener(name, load)
    }
  }, [load])
  const every = Math.min(...items.map((i) => i.refreshSeconds), 600)
  useEffect(() => {
    if (!items.length) return
    const id = setInterval(() => document.visibilityState === 'visible' && load(), every * 1000)
    return () => clearInterval(id)
  }, [every, items.length, load])
  return (
    <>
      <button
        type="button"
        title={t('Abrir a central: um chat que opera o VVPost e o VVBuilder por você')}
        onClick={() => openPluginChat('vvpost', 'central')}
        className="flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-border/60"
      >
        <MessagesSquare size={11} aria-hidden className="text-accent" />
        {t('Central')}
      </button>
      {items.map((i) => (
        <button
          key={`${i.pluginId}/${i.pageId}`}
          type="button"
          title={i.title ?? i.text}
          onClick={() => (i.chat ? openPluginChat(i.pluginId, i.pageId, undefined, i.tone === 'warning' ? { ask: true } : undefined) : navigate({ module: pluginPanelId(i.pluginId, i.pageId) }))}
          className={cx('flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-border/60', i.tone === 'warning' && 'text-warning', i.tone === 'danger' && 'text-danger')}
        >
          <span aria-hidden className={cx('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_TONE[i.tone ?? 'muted'])} />
          {i.text}
        </button>
      ))}
    </>
  )
}

function MergeApproval() {
  const { project, dir, error, saving, refresh } = useProjectPreferences()
  const mode = project?.options.find(o => o.id === 'juntar')
  if (error) return <span role="alert" className="text-danger">{error}</span>
  if (!mode || !dir) return null
  return (
    <select aria-label={t('Aprovação de merge do projeto')} title={t('Aprovação de merge do projeto')}
      className="h-7 min-w-0 max-w-full rounded-md bg-panel px-1 text-[11px] text-muted hover:text-fg"
      value={mode.value} disabled={saving} onChange={event => void refresh(dir, { juntar: event.target.value })}>
      <option value="pedir">{t('Merge com aprovação')}</option>
      <option value="sozinho">{t('Merge automático')}</option>
    </select>
  )
}
