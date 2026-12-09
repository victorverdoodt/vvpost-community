import { useEffect, useRef, useState } from 'react'
import type { PluginPageEntry } from '@shared/ipc'
import { t } from '../../i18n'

/** O que a página recebe em vvpost.context() e vvpost.onContext. */
export interface PluginPageContext {
  pluginId: string
  pageId: string
  connector: string | null
  /** O prefixo das branches de vvpost.repo; null quando a página não declara repo. */
  repo: string | null
  /** O que vvpost.findings lê (history, contract, docs); vazio quando a página não declara findings. */
  findings: string[]
  /** A página declara containers (vvpost.containers). */
  containers: boolean
  environmentId: string | null
  colorScheme: 'light' | 'dark'
  /**
   * As cores, fontes e cantos do VVPost (os tokens do design system): a ponte os aplica como variáveis CSS
   * (--vvpost-surface, --vvpost-fg, --vvpost-accent...) no documento da página, que fica com a cara do app.
   */
  theme: Record<string, string>
  /** O item do Explorador que abriu a página (vvpost.onRoute recebe os seguintes). */
  route: string | null
}

type Call = { type: 'vvpost-page-call'; id: number; op: 'request' | 'call' | 'repo' | 'findings' | 'containers'; payload: unknown }

const isCall = (data: unknown): data is Call => {
  const d = data as Partial<Call> | null
  return !!d && d.type === 'vvpost-page-call' && typeof d.id === 'number' && (d.op === 'request' || d.op === 'call' || d.op === 'repo' || d.op === 'findings' || d.op === 'containers')
}

/** O esquema do app (o body do VVPost diz color-scheme), não o do sistema: a página acompanha o que a pessoa vê. */
const colorScheme = (): 'light' | 'dark' => (getComputedStyle(document.body).colorScheme.includes('light') ? 'light' : 'dark')

const TOKENS = ['surface', 'panel', 'elevated', 'fg', 'muted', 'faint', 'border', 'border-subtle', 'accent', 'accent-hover', 'success', 'warning', 'danger', 'info'] as const

/** Os tokens do design system como a página os recebe: surface, fg, accent... e font-sans, font-mono, radius-control, radius-card. */
export function pageTheme(): Record<string, string> {
  const css = getComputedStyle(document.documentElement)
  const theme: Record<string, string> = {}
  for (const name of TOKENS) {
    const value = css.getPropertyValue(`--color-${name}`).trim()
    if (value) theme[name] = value
  }
  for (const name of ['font-sans', 'font-mono', 'radius-control', 'radius-card']) {
    const value = css.getPropertyValue(`--${name}`).trim()
    if (value) theme[name] = value
  }
  return theme
}

/**
 * Uma página de plugin (contributes.pages) em `plugin-page.html`: iframe sandbox só com allow-scripts (origem opaca, sem
 * acesso ao app, ao preload nem ao Node) e CSP sem rede. O HTML do plugin chega por postMessage; as chamadas de
 * window.vvpost voltam por aqui e vão ao main process, que prende as requisições ao conector da página.
 */
export function PluginPageFrame(props: { page: PluginPageEntry; html: string; environmentId: string | null; route?: { path: string; n: number } | null }) {
  const { page, html, environmentId } = props
  const frame = useRef<HTMLIFrameElement>(null)
  const [session] = useState(() => `${page.pluginId}:${page.id}:${crypto.randomUUID()}`)
  const environment = useRef(environmentId)
  environment.current = environmentId
  const route = useRef(props.route ?? null)
  route.current = props.route ?? null

  const context = (): PluginPageContext => ({
    pluginId: page.pluginId,
    pageId: page.id,
    connector: page.connector ?? null,
    repo: page.repo?.branches ?? null,
    findings: page.findings ?? [],
    containers: !!page.containers,
    environmentId: environment.current,
    colorScheme: colorScheme(),
    theme: pageTheme(),
    route: route.current?.path ?? null
  })

  // A página fechou ou trocou: o main cancela o que ela tinha em andamento.
  useEffect(() => () => void window.vvpost.closePluginPage(session), [session])

  useEffect(() => {
    const reply = (id: number, body: { ok: true; value: unknown } | { ok: false; error: { code?: string; message: string } }) =>
      frame.current?.contentWindow?.postMessage({ type: 'vvpost-page-reply', id, ...body }, '*')
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return
      const data = e.data as { type?: string } | null
      if (data?.type === 'vvpost-page-ready') {
        frame.current?.contentWindow?.postMessage({ type: 'vvpost-page-html', html, context: context() }, '*')
        return
      }
      if (!isCall(data)) return
      const base = { session, pluginId: page.pluginId, pageId: page.id, ...(environment.current && { environmentId: environment.current }) }
      if (data.op === 'request') {
        void window.vvpost.pluginPageRequest({ ...base, request: data.payload }).then((r) => (r.ok ? reply(data.id, { ok: true, value: r.response }) : reply(data.id, { ok: false, error: r.error })))
      } else if (data.op === 'repo') {
        const { op, url, options } = (data.payload ?? {}) as { op?: unknown; url?: unknown; options?: unknown }
        void window.vvpost
          .pluginPageRepo({
            ...base,
            op: op === 'send' || op === 'receive' || op === 'init' || op === 'projects' || op === 'newProject' ? op : 'info',
            ...(typeof url === 'string' && { url }),
            ...(options && typeof options === 'object' ? { options: options as Record<string, unknown> } : {})
          })
          .then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: 'REPO_ERROR', message: r.message } })))
      } else if (data.op === 'containers') {
        const { op, url, agents } = (data.payload ?? {}) as { op?: unknown; url?: unknown; agents?: unknown }
        const ops = ['detect', 'status', 'up', 'stop', 'down', 'reset', 'connect', 'login'] as const
        void window.vvpost
          .pluginPageContainers({
            session,
            pluginId: page.pluginId,
            pageId: page.id,
            op: ops.find((o) => o === op) ?? 'status',
            ...(typeof url === 'string' && { url }),
            ...(Array.isArray(agents) && { agents: agents.map(String).slice(0, 10) })
          })
          .then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: 'CONTAINERS_ERROR', message: r.message } })))
      } else if (data.op === 'findings') {
        const { op, kinds, id, runId } = (data.payload ?? {}) as { op?: unknown; kinds?: unknown; id?: unknown; runId?: unknown }
        void window.vvpost
          .pluginPageFindings({
            ...base,
            op: op === 'evidence' ? 'evidence' : 'list',
            ...(Array.isArray(kinds) && { kinds: kinds.map(String) }),
            ...(typeof id === 'string' && { id }),
            ...(typeof runId === 'number' && { runId })
          })
          .then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: 'FINDINGS_ERROR', message: r.message } })))
      } else {
        const { method, params } = (data.payload ?? {}) as { method?: unknown; params?: unknown }
        void window.vvpost
          .pluginPageCall({ ...base, method: String(method ?? ''), ...(params !== undefined && { params }) })
          .then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: 'PLUGIN_ERROR', message: r.message } })))
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
    // context() lê o ambiente pelo ref: trocar o ambiente não recria a página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, page, session])

  // Trocar o ambiente avisa a página (vvpost.onContext), sem recarregar o HTML.
  useEffect(() => {
    frame.current?.contentWindow?.postMessage({ type: 'vvpost-page-context', context: context() }, '*')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [environmentId])

  // Um item do Explorador com a página já aberta: a rota vai por vvpost.onRoute, sem recarregar.
  const routeSeq = props.route?.n ?? 0
  useEffect(() => {
    if (!routeSeq || !props.route) return
    frame.current?.contentWindow?.postMessage({ type: 'vvpost-page-route', route: props.route.path }, '*')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeSeq])

  return (
    <iframe
      ref={frame}
      title={t('Página {title} do plugin {plugin}', { title: page.title, plugin: page.pluginName })}
      src="./plugin-page.html"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="min-h-0 w-full flex-1 border-0 bg-surface"
    />
  )
}
