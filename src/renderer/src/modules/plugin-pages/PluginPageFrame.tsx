import { useEffect, useRef, useState } from 'react'
import type { PluginPageEntry } from '@shared/ipc'
import { t } from '../../i18n'
import { usePromptDialog } from '../../design-system'
import { noticeOf, openPluginChat } from '../../app/shell/PluginChatPanel'
import { appColorScheme as colorScheme, pageTheme } from '../../design-system/content/app-theme'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { navigate } from '../../lib/navigate'
import { pageRelayState, RELAY_PAGE_PLUGINS } from '@vvpost/core/plugins/page-relay'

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
  /** A página declara secrets (vvpost.secrets: nomes dos segredos e o valor cifrado para chaves públicas, com confirmação). */
  secrets: boolean
  /** A página lê o modo relay do MCP (vvpost.relay: o estado e o código do pedido de acesso do chat). */
  relay: boolean
  environmentId: string | null
  colorScheme: 'light' | 'dark'
  /**
   * As cores, fontes e cantos do VVPost (os tokens do design system): a ponte os aplica como variáveis CSS
   * (--vvpost-surface, --vvpost-fg, --vvpost-accent...) no documento da página, que fica com a cara do app.
   */
  theme: Record<string, string>
  /** O item do Explorador que abriu a página (vvpost.onRoute recebe os seguintes). */
  route: string | null
  /** O arquivo da aba, quando a página abre como editor dele (contributes.pages[].editor). */
  file: string | null
}

type Call = { type: 'vvpost-page-call'; id: number; op: 'request' | 'call' | 'repo' | 'findings' | 'containers' | 'secrets' | 'file' | 'relay'; payload: unknown }

const isCall = (data: unknown): data is Call => {
  const d = data as Partial<Call> | null
  return !!d && d.type === 'vvpost-page-call' && typeof d.id === 'number' && (d.op === 'request' || d.op === 'call' || d.op === 'repo' || d.op === 'findings' || d.op === 'containers' || d.op === 'secrets' || d.op === 'file' || d.op === 'relay')
}

/** A impressão curta de uma chave pública (os 8 primeiros bytes do SHA-256, em hex), para a pessoa conferir. */
async function keyFingerprint(publicKey: string): Promise<string> {
  try {
    const bytes = Uint8Array.from(atob(publicKey), (c) => c.charCodeAt(0))
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    return [...hash.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('').replace(/(.{4})(?!$)/g, '$1:')
  } catch {
    return '?'
  }
}

export { pageTheme }

/**
 * Uma página de plugin (contributes.pages) em `plugin-page.html`: iframe sandbox só com allow-scripts (origem opaca, sem
 * acesso ao app, ao preload nem ao Node) e CSP sem rede. O HTML do plugin chega por postMessage; as chamadas de
 * window.vvpost voltam por aqui e vão ao main process, que prende as requisições ao conector da página.
 */
export function PluginPageFrame(props: { page: PluginPageEntry; html: string; environmentId: string | null; route?: { path: string; n: number } | null; file?: string }) {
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
    secrets: !!page.secrets?.seal,
    relay: RELAY_PAGE_PLUGINS.includes(page.pluginId),
    environmentId: environment.current,
    colorScheme: colorScheme(),
    theme: pageTheme(),
    route: route.current?.path ?? null,
    file: props.file ?? null
  })

  // vvpost.secrets.seal: a pessoa confirma cada envio aqui, fora do iframe; um pedido por vez.
  const dialog = usePromptDialog()
  const asking = useRef(false)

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
      if (data?.type === 'vvpost-open-chat' && page.chat && 'threadId' in data &&
          typeof data.threadId === 'string' && /^conversa:[1-9][0-9]{0,15}$/.test(data.threadId)) {
        openPluginChat(page.pluginId, page.id, data.threadId)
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
            op: op === 'send' || op === 'receive' || op === 'init' || op === 'projects' || op === 'skills' || op === 'newProject' ? op : 'info',
            ...(typeof url === 'string' && { url }),
            ...(options && typeof options === 'object' ? { options: options as Record<string, unknown> } : {})
          })
          .then((r) => {
            if (!r.ok) return reply(data.id, { ok: false, error: { code: 'REPO_ERROR', message: r.message } })
            reply(data.id, { ok: true, value: r.value })
            // A branch que a página trouxe ganha o aviso do balão, com Juntar na branch atual e Trocar: a página não
            // mexe na árvore de trabalho, e sem o aviso a pessoa não tinha o próximo passo (só o painel Git).
            const got = op === 'receive' ? (r.value as { branch?: unknown; path?: unknown; into?: unknown; merged?: unknown; mergeError?: unknown } | null) : null
            const branch = got?.branch
            // Juntou na branch atual (receive com merge): o Explorador e o painel Git leem a pasta de novo.
            if (got?.merged === true) window.dispatchEvent(new Event(WORKSPACE_CHANGED))
            if (page.chat && typeof branch === 'string') {
              const project = (options as { project?: unknown } | undefined)?.project
              const received = {
                branch,
                ...(typeof got?.path === 'string' ? { path: got.path } : typeof project === 'string' && { project }),
                ...(typeof got?.into === 'string' && { into: got.into }),
                ...(got?.merged === true && { merged: true }),
                ...(typeof got?.mergeError === 'string' && { mergeError: got.mergeError })
              }
              openPluginChat(page.pluginId, page.id, undefined, { notice: noticeOf({ received }) })
            }
          })
      } else if (data.op === 'containers') {
        const { op, url, agents, kits, clear } = (data.payload ?? {}) as { op?: unknown; url?: unknown; agents?: unknown; kits?: unknown; clear?: unknown }
        const ops = ['detect', 'status', 'up', 'stop', 'down', 'reset', 'connect', 'login', 'kits', 'kitsSource', 'kitsChoose'] as const
        void window.vvpost
          .pluginPageContainers({
            session,
            pluginId: page.pluginId,
            pageId: page.id,
            op: ops.find((o) => o === op) ?? 'status',
            ...(typeof url === 'string' && { url }),
            ...(Array.isArray(agents) && { agents: agents.map(String).slice(0, 10) }),
            ...(Array.isArray(kits) && { kits: kits.map(String).slice(0, 20) }),
            ...(clear === true && { clear: true })
          })
          .then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: 'CONTAINERS_ERROR', message: r.message } })))
      } else if (data.op === 'file') {
        // Só a aba de um arquivo (editor da página) lê e grava, e só o arquivo dela.
        const target = props.file
        const { op, text, version } = (data.payload ?? {}) as { op?: unknown; text?: unknown; version?: unknown }
        if (!target) return reply(data.id, { ok: false, error: { code: 'NO_FILE', message: t('Esta página não está aberta como editor de um arquivo.') } })
        if (op === 'write' && typeof text !== 'string') return reply(data.id, { ok: false, error: { code: 'INVALID', message: t('vvpost.file.write espera o texto do arquivo.') } })
        const call =
          op === 'write'
            ? window.vvpost.codeFiles({ op: 'write', file: target, text: text as string, ...(typeof version === 'string' && { version }) })
            : window.vvpost.codeFiles({ op: 'read', file: target })
        void call.then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: 'FILE_ERROR', message: r.message } })))
      } else if (data.op === 'relay') {
        void relay(data.payload).then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: r.code, message: r.message } })))
      } else if (data.op === 'secrets') {
        void secrets(base, data.payload).then((r) => (r.ok ? reply(data.id, { ok: true, value: r.value }) : reply(data.id, { ok: false, error: { code: r.code, message: r.message } })))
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
    // vvpost.relay: o estado do túnel do MCP e o pedido de acesso do chat, sem o endereço (que leva o token). Aprovar
    // pede a confirmação da pessoa aqui, fora do iframe, e só vale para o código que está esperando agora; Recusar não
    // pede; open() leva à tela do MCP, onde ficam o túnel e o endereço.
    const relay = async (payload: unknown): Promise<{ ok: true; value: unknown } | { ok: false; code: string; message: string }> => {
      if (!RELAY_PAGE_PLUGINS.includes(page.pluginId)) return { ok: false, code: 'RELAY_DENIED', message: t('Esta página não lê o modo relay do MCP.') }
      const p = (payload ?? {}) as { op?: unknown; code?: unknown }
      if (p.op === 'open') {
        navigate({ module: 'mcp' })
        return { ok: true, value: null }
      }
      const now = pageRelayState(await window.vvpost.getMcpRelay())
      if (p.op !== 'approve' && p.op !== 'deny') return { ok: true, value: now }
      const code = String(p.code ?? '').trim()
      if (!now.pairing || now.pairing.code !== code) return { ok: false, code: 'RELAY_NO_REQUEST', message: t('Nenhum pedido de acesso com esse código: ele foi respondido ou expirou.') }
      if (p.op === 'approve') {
        if (asking.current) return { ok: false, code: 'RELAY_BUSY', message: t('Já há uma confirmação esperando a sua resposta.') }
        asking.current = true
        try {
          const confirmed = await dialog.confirm({
            title: t('Aprovar o acesso do chat com o código {code}?', { code }),
            message: t('Um chat pediu para usar o MCP do VVPost pelo túnel. Aprove só se a conversa do chat mostrar o mesmo código, {code}: o acesso vale até 30 minutos sem uso.', { code }),
            confirmLabel: t('Aprovar {code}', { code })
          })
          if (!confirmed) return { ok: false, code: 'CANCELLED', message: t('A pessoa não aprovou o acesso.') }
        } finally {
          asking.current = false
        }
      }
      const r = await window.vvpost.decideMcpRelay(code, p.op === 'approve')
      return r.ok ? { ok: true, value: pageRelayState(r.value) } : { ok: false, code: 'RELAY_ERROR', message: r.message }
    }
    const secrets = async (
      base: { session: string; pluginId: string; pageId: string; environmentId?: string },
      payload: unknown
    ): Promise<{ ok: true; value: unknown } | { ok: false; code: string; message: string }> => {
      const p = (payload ?? {}) as { op?: unknown; name?: unknown; as?: unknown; recipients?: unknown }
      const list = await window.vvpost.pluginPageSecrets({ ...base, op: 'list' })
      if (!list.ok) return { ok: false, code: 'SECRETS_ERROR', message: list.message }
      if (p.op !== 'seal') return { ok: true, value: list.value }
      const name = String(p.name ?? '')
      const as = p.as === undefined ? name : String(p.as)
      const recipients = (Array.isArray(p.recipients) ? p.recipients : []).slice(0, 50).map((r) => {
        const x = (r ?? {}) as { id?: unknown; publicKey?: unknown; publicKeyPq?: unknown }
        return { id: String(x.id ?? ''), publicKey: String(x.publicKey ?? ''), ...(typeof x.publicKeyPq === 'string' && x.publicKeyPq && { publicKeyPq: x.publicKeyPq }) }
      })
      const known = list.value as { environment?: string; secrets?: { name: string; configured: boolean }[] }
      const secret = known.secrets?.find((s) => s.name === name)
      if (!secret) return { ok: false, code: 'SECRETS_ERROR', message: t('O ambiente {environment} não tem o segredo {name}.', { environment: known.environment ?? '', name }) }
      if (!secret.configured) return { ok: false, code: 'SECRETS_ERROR', message: t('O segredo {name} não tem valor no cofre local do ambiente {environment}.', { name, environment: known.environment ?? '' }) }
      if (!recipients.length) return { ok: false, code: 'SECRETS_ERROR', message: t('Diga de 1 a 50 destinatários, cada um com a chave pública.') }
      if (asking.current) return { ok: false, code: 'SECRETS_BUSY', message: t('Já há um pedido de segredo esperando a sua confirmação.') }
      asking.current = true
      try {
        const lines = await Promise.all(recipients.map(async (r) => `• ${r.id} (${await keyFingerprint(r.publicKey)}${r.publicKeyPq ? ', ML-KEM-768' : ''})`))
        const confirmed = await dialog.confirm({
          title: t('Entregar um segredo cifrado à página {title}?', { title: page.title }),
          message: t(
            'O plugin {plugin} pede o segredo {name} do ambiente {environment}, cifrado como {as} para:\n{recipients}\n\nSó quem tem a chave privada de cada destinatário abre o envelope; a página não vê o valor. Confirme só se reconhece os destinatários.',
            { plugin: page.pluginName, name, environment: known.environment ?? '', as, recipients: lines.join('\n') }
          ),
          confirmLabel: t('Cifrar e entregar')
        })
        if (!confirmed) return { ok: false, code: 'CANCELLED', message: t('A pessoa não confirmou o envio do segredo.') }
      } finally {
        asking.current = false
      }
      const sealed = await window.vvpost.pluginPageSecrets({ ...base, op: 'seal', name, as, recipients })
      return sealed.ok ? { ok: true, value: sealed.value } : { ok: false, code: 'SECRETS_ERROR', message: sealed.message }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
    // context() lê o ambiente pelo ref: trocar o ambiente não recria a página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, page, session, dialog.confirm, props.file])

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
    <>
      {dialog.element}
      <iframe
      ref={frame}
      title={t('Página {title} do plugin {plugin}', { title: page.title, plugin: page.pluginName })}
      src="./plugin-page.html"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="min-h-0 w-full flex-1 border-0 bg-surface"
      />
    </>
  )
}
