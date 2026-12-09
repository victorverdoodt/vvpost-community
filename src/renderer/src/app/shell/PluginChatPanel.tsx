import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Circle, ExternalLink, Paperclip, Send } from 'lucide-react'
import type { PluginChatInfo, PluginChatMessage, PluginChatSetupStep, PluginChatThread, PluginChatView, PluginStatusItem } from '@shared/ipc'
import { Button, cx, formatBytes, formatTime, IconButton } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { PLUGINS_CHANGED, pluginPanelId } from '../../panels/plugin-panels'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t } from '../../i18n'
import { PluginChatSteps } from './PluginChatSteps'

const TONE: Record<NonNullable<PluginChatThread['tone']>, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  muted: 'text-faint',
  running: 'text-info'
}
const OPEN_KEY = 'vvpost.agentLog.chatThread'

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(`${OPEN_KEY}:${key}`)
  } catch {
    return null
  }
}
function remember(key: string, id: string | null): void {
  try {
    if (id) localStorage.setItem(`${OPEN_KEY}:${key}`, id)
    else localStorage.removeItem(`${OPEN_KEY}:${key}`)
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
  const [error, setError] = useState<string | null>(null)
  const [setup, setSetup] = useState<PluginChatSetupStep[] | undefined>(undefined)
  const load = useCallback(() => {
    if (!chat) return
    void window.vvpost.pluginChat({ pluginId: chat.pluginId, pageId: chat.pageId, op: 'threads', ...(environmentId && { environmentId }) }).then((r) => {
      if (r.ok) {
        const v = r.value as { threads: PluginChatThread[]; setup?: PluginChatSetupStep[] }
        setThreads(v.threads)
        setSetup(v.setup)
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
  return { threads, error, setup, reload: load }
}

function Bubble({ m, onReply }: { m: PluginChatMessage; onReply?: () => void }) {
  return (
    <li className={cx('flex max-w-[92%] flex-col rounded-lg border px-2.5 py-1.5', m.me ? 'self-end border-accent/60 bg-accent/10' : 'self-start border-border bg-surface', m.open && 'border-warning')}>
      <div className="flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
        <span className="font-semibold text-fg">{m.from}</span>
        {m.to && <span className="text-muted">→ {m.to}</span>}
        {m.kind && <span className={cx('rounded-full border px-1.5 leading-4', m.open ? 'border-warning text-warning' : 'border-border text-muted')}>{m.open ? t('pergunta aberta') : m.kind}</span>}
        {m.at && <span className="ml-auto text-faint">{formatTime(Date.parse(m.at))}</span>}
      </div>
      {m.quote && <p className="mt-0.5 border-l-2 border-border pl-1.5 text-[11px] text-muted">{m.quote}</p>}
      <p className="mt-0.5 break-words whitespace-pre-wrap text-[12.5px] leading-snug text-fg">{m.text}</p>
      {!!m.attachments?.length && (
        <div className="mt-1 flex flex-wrap gap-1">
          {m.attachments.map((a, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded border border-border px-1.5 text-[11px] text-muted">
              <Paperclip size={10} aria-hidden />
              {a.name}
              {a.size !== undefined && ` · ${formatBytes(a.size)}`}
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
export function PluginChatPanel(props: { chat: PluginChatInfo; environmentId: string; threads: PluginChatThread[]; error: string | null; reloadThreads(): void }) {
  const { chat, environmentId } = props
  const key = `${chat.pluginId}/${chat.pageId}`
  const [openId, setOpenId] = useState<string | null>(() => remembered(key))
  const [view, setView] = useState<PluginChatView | null>(null)
  const [viewError, setViewError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [to, setTo] = useState('')
  const [replyTo, setReplyTo] = useState<PluginChatMessage | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const atEnd = useRef(true)
  const base = { pluginId: chat.pluginId, pageId: chat.pageId, ...(environmentId && { environmentId }) }

  useEffect(() => {
    const onOpen = (e: Event) => {
      const d = (e as CustomEvent<{ pluginId: string; pageId: string; threadId?: string }>).detail
      if (d.pluginId === chat.pluginId && d.pageId === chat.pageId && d.threadId) open(d.threadId)
    }
    window.addEventListener(OPEN_PLUGIN_CHAT, onOpen)
    return () => window.removeEventListener(OPEN_PLUGIN_CHAT, onOpen)
  })
  const open = (id: string | null) => {
    setOpenId(id)
    remember(key, id)
    setView(null)
    setViewError(null)
    setReplyTo(null)
    setNotice(null)
    atEnd.current = true
  }

  const loadView = useCallback(() => {
    if (!openId) return
    void window.vvpost.pluginChat({ ...base, op: 'thread', params: { id: openId } }).then((r) => {
      if (r.ok) {
        setView(r.value as PluginChatView)
        setViewError(null)
      } else setViewError(r.message)
    })
    // base muda a cada render; o que importa é o chat, o ambiente e a conversa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.pluginId, chat.pageId, environmentId, openId])
  useEffect(() => {
    loadView()
    const id = setInterval(() => document.visibilityState === 'visible' && loadView(), chat.refreshSeconds * 1000)
    return () => clearInterval(id)
  }, [loadView, chat.refreshSeconds])

  useLayoutEffect(() => {
    const el = list.current
    if (el && atEnd.current) el.scrollTop = el.scrollHeight
  }, [view?.messages.length])

  const after = (r: Awaited<ReturnType<typeof window.vvpost.pluginChat>>) => {
    setBusy(false)
    if (!r.ok) {
      setNotice(r.message)
      return
    }
    const v = r.value as { message?: string; received?: { branch?: string }; review?: { id: string } }
    // A resposta pediu uma revisão: o diff abre no painel Git, ao lado do chat.
    if (v.review) navigate({ module: 'git', reviewId: v.review.id })
    setNotice(v.message ?? (v.received?.branch ? t('A branch {branch} está no repositório.', { branch: v.received.branch }) : v.review ? t('A revisão abriu no painel Git.') : null))
    atEnd.current = true
    loadView()
    props.reloadThreads()
  }
  const send = () => {
    const text = draft.trim()
    if (!text || !openId || busy) return
    setBusy(true)
    void window.vvpost
      .pluginChat({ ...base, op: 'send', params: { id: openId, text, ...(to && { to }), ...(replyTo && { replyTo: replyTo.id }) } })
      .then((r) => {
        if (r.ok) {
          setDraft('')
          setReplyTo(null)
        }
        after(r)
      })
  }
  const act = (action: string) => {
    if (!openId || busy) return
    setBusy(true)
    void window.vvpost.pluginChat({ ...base, op: 'action', params: { id: openId, action, ...(draft.trim() && { text: draft.trim() }) } }).then((r) => {
      if (r.ok) setDraft('')
      after(r)
    })
  }

  if (!openId) {
    return (
      <div className="flex min-h-0 flex-col gap-1">
        {props.error && <p className="text-[12px] text-danger">{props.error}</p>}
        {!props.threads.length && !props.error && <p className="py-2 text-[12px] text-muted">{t('Nenhuma conversa agora.')}</p>}
        <ul className="flex min-h-0 flex-col overflow-auto" aria-label={t('Conversas de {name}', { name: chat.title })}>
          {props.threads.map((th) => (
            <li key={th.id}>
              <button type="button" onClick={() => open(th.id)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-surface">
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
      </div>
    )
  }

  const requires = view?.actions.some((a) => a.text === 'required') ?? false
  return (
    <div className="flex min-h-0 flex-col gap-1.5">
      <div className="flex items-center gap-1">
        <IconButton label={t('Voltar às conversas')} className="h-6 w-6" onClick={() => open(null)}>
          <ArrowLeft size={13} aria-hidden />
        </IconButton>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-fg">{view?.title ?? '…'}</span>
          {view?.detail && <span className="block truncate text-[11px] text-muted">{view.detail}</span>}
        </span>
        {view?.route !== undefined && (
          <IconButton label={t('Abrir em {name}', { name: chat.title })} className="h-6 w-6" onClick={() => navigate({ module: pluginPanelId(chat.pluginId, chat.pageId), route: view.route! })}>
            <ExternalLink size={13} aria-hidden />
          </IconButton>
        )}
      </div>
      <PluginChatSteps steps={view?.steps} />
      {viewError && <p className="text-[12px] text-danger">{viewError}</p>}
      <ol
        ref={list}
        aria-label={t('Mensagens')}
        onScroll={(e) => {
          const el = e.currentTarget
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="flex min-h-[80px] flex-col gap-1.5 overflow-auto"
      >
        {view && !view.messages.length && <li className="text-[12px] text-muted">{t('Ninguém falou ainda.')}</li>}
        {view?.messages.map((m) => (
          <Bubble
            key={m.id}
            m={m}
            {...(m.open && {
              onReply: () => {
                setReplyTo(m)
                setTo('')
              }
            })}
          />
        ))}
      </ol>
      {notice && <p className="text-[12px] text-muted">{notice}</p>}
      {view && (view.compose || view.actions.length > 0) && (
        <div className="flex shrink-0 flex-col gap-1 border-t border-border pt-1.5">
          {replyTo && (
            <div className="flex items-center gap-1 text-[11px] text-muted">
              <span className="min-w-0 flex-1 truncate">{t('Respondendo a {name}: {text}', { name: replyTo.from, text: replyTo.text })}</span>
              <button type="button" className="text-accent hover:underline" onClick={() => setReplyTo(null)}>
                {t('Cancelar')}
              </button>
            </div>
          )}
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                send()
              }
            }}
            rows={2}
            aria-label={t('Mensagem')}
            placeholder={view.compose?.placeholder ?? t('Escreva uma mensagem')}
            className="w-full resize-none rounded border border-border bg-surface px-2 py-1 text-[12.5px] text-fg outline-none focus:border-accent"
          />
          <div className="flex flex-wrap items-center gap-1">
            {view.actions.map((a) => (
              <Button key={a.id} size="sm" variant={a.primary ? 'primary' : 'secondary'} disabled={busy || (a.text === 'required' && !draft.trim())} onClick={() => act(a.id)}>
                {a.label}
              </Button>
            ))}
            <span className="flex-1" />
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
              <Button size="sm" variant="primary" disabled={busy || !draft.trim()} onClick={send} title={t('Ctrl+Enter envia')}>
                <Send size={12} aria-hidden /> {replyTo ? t('Responder') : t('Enviar')}
              </Button>
            )}
          </div>
          {requires && !draft.trim() && <p className="text-[11px] text-faint">{t('Algumas ações pedem um comentário na caixa acima.')}</p>}
        </div>
      )}
    </div>
  )
}

/** Pede ao balão do canto que abra o chat de uma página (barra de status, notificação). */
export const OPEN_PLUGIN_CHAT = 'vvpost:open-plugin-chat'
export function openPluginChat(pluginId: string, pageId: string, threadId?: string): void {
  if (threadId) remember(`${pluginId}/${pageId}`, threadId)
  window.dispatchEvent(new CustomEvent(OPEN_PLUGIN_CHAT, { detail: { pluginId, pageId, threadId } }))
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
      {items.map((i) => (
        <button
          key={`${i.pluginId}/${i.pageId}`}
          type="button"
          title={i.title ?? i.text}
          onClick={() => (i.chat ? openPluginChat(i.pluginId, i.pageId) : navigate({ module: pluginPanelId(i.pluginId, i.pageId) }))}
          className={cx('flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-border/60', i.tone === 'warning' && 'text-warning', i.tone === 'danger' && 'text-danger')}
        >
          <span aria-hidden className={cx('h-1.5 w-1.5 shrink-0 rounded-full', STATUS_TONE[i.tone ?? 'muted'])} />
          {i.text}
        </button>
      ))}
    </>
  )
}
