import type { LoadedWorkspace } from '../connectors/workspace'
import { sendHeadless } from '../connectors/headless'
import type { AuthEngine } from '../connectors/auth'
import type { HttpDispatcher } from '../http/dispatcher'
import { headerRecord } from '../flows/plugin-node'
import { createRequestGuard, type RequestPolicy } from '../policy/request-policy'
import { isHttpMethod, type PluginHttpRequest, type PluginHttpResult } from './protocol'
import type { PluginPageEntry } from './manager'
import { t } from '../i18n'

/**
 * Limites de uma página de plugin aberta (um guard por página, somando vvpost.request e o ctx.http do vvpost.call):
 * uma tela em laço não vira teste de carga contra a API do conector.
 */
export const PAGE_POLICY_DEFAULTS = {
  rate: { requests: 120, perMs: 60_000 },
  maxConcurrent: 6,
  maxTimeoutMs: 120_000
} as const satisfies Partial<RequestPolicy>

export interface PageSendContext {
  workspace: LoadedWorkspace
  auth: AuthEngine
  http: Pick<HttpDispatcher, 'send' | 'cancel'>
}

/** Chave de extra que vale "{{": o texto da página vai como está, sem virar {{VARIAVEL}} do ambiente. */
const OPEN = '$page:open'

/**
 * O que a página escreve nunca é interpolado: um `{{TOKEN}}` na URL, num header ou no corpo vai literal para a API,
 * para a página não pedir um segredo do ambiente e ler o eco dele na resposta. Só a baseUrl, os headers e a auth do
 * conector passam pelas variáveis.
 */
const literal = (text: string): string => text.split('{{').join(`{{${OPEN}}}`)

const denied = (message: string): PluginHttpResult => ({ ok: false, error: { code: 'POLICY_DENIED', message } })

/**
 * O envio de uma página: só pelo conector que o manifesto dela declara, só com URL relativa (a baseUrl e a auth são as
 * do conector, no ambiente escolhido) e com os limites de PAGE_POLICY_DEFAULTS. A página nunca vê a credencial: recebe
 * a resposta, como um nó de plugin.
 */
export function createPageSender(page: Pick<PluginPageEntry, 'pluginId' | 'id' | 'connector'>, idPrefix: string) {
  const guard = createRequestGuard({ actor: t('a página {pageId} do plugin {pluginId}', { pageId: page.id, pluginId: page.pluginId }), ...PAGE_POLICY_DEFAULTS })
  let sent = 0
  return async (request: PluginHttpRequest, environmentId: string | undefined, ctx: PageSendContext, signal: AbortSignal): Promise<PluginHttpResult> => {
    if (!page.connector) return denied(t('a página {pageId} não declara um conector (connector no manifesto)', { pageId: page.id }))
    if (!isHttpMethod(request.method)) return { ok: false, error: { code: 'INVALID_REQUEST', message: t('método HTTP inválido: {method}', { method: request.method }) } }
    if (!request.url.startsWith('/') || request.url.startsWith('//')) {
      return denied(t('a página só manda URL relativa ao conector {connector} (começando com /)', { connector: page.connector }))
    }
    if (!ctx.workspace.connectors.has(page.connector)) {
      return { ok: false, error: { code: 'CONNECTOR_MISSING', message: t('o workspace não tem o conector {connector}, que a página {pageId} usa', { connector: page.connector, pageId: page.id }) } }
    }
    const id = `${idPrefix}:${sent++}`
    const onAbort = () => ctx.http.cancel(id)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      const result = await sendHeadless(
        {
          id,
          method: request.method,
          url: literal(request.url),
          headers: request.headers.map((h) => ({ name: h.name, value: literal(h.value) })),
          ...(request.body !== undefined && { body: literal(request.body) }),
          ...(request.timeoutMs && { timeoutMs: request.timeoutMs }),
          connectorId: page.connector,
          ...(environmentId && { environmentId })
        },
        { workspace: ctx.workspace, auth: ctx.auth, http: ctx.http, signal, guard },
        { extra: { [OPEN]: '{{' } }
      )
      if (!result.ok) return { ok: false, error: result.error }
      const r = result.response
      return {
        ok: true,
        response: { status: r.status, statusText: r.statusText, headers: headerRecord(r.headers), body: r.body, truncated: r.truncated, durationMs: r.timings.totalMs }
      }
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
  }
}

/**
 * O pedido que o HTML da página mandou (vvpost.request), conferido no host: método, URL em texto, headers como lista
 * ou objeto, corpo em texto ou objeto (vira JSON). Volta o motivo quando não serve.
 */
export function normalizePageRequest(raw: unknown): PluginHttpRequest | string {
  if (!raw || typeof raw !== 'object') return t('vvpost.request espera { method, url, headers, body }')
  const r = raw as Record<string, unknown>
  if (typeof r['url'] !== 'string' || !r['url'].trim()) return t('vvpost.request: url é obrigatória')
  const method = String(r['method'] ?? 'GET').toUpperCase()
  const headers: { name: string; value: string }[] = []
  const h = r['headers']
  if (Array.isArray(h)) {
    for (const x of h) if (x && typeof x === 'object' && 'name' in x) headers.push({ name: String(x.name), value: String((x as { value?: unknown }).value ?? '') })
  } else if (h && typeof h === 'object') {
    for (const [name, value] of Object.entries(h)) if (value !== undefined && value !== null) headers.push({ name, value: String(value) })
  }
  let body: string | undefined
  if (r['body'] !== undefined && r['body'] !== null) {
    if (typeof r['body'] === 'string') body = r['body']
    else {
      body = JSON.stringify(r['body'])
      if (!headers.some((x) => x.name.toLowerCase() === 'content-type')) headers.push({ name: 'content-type', value: 'application/json' })
    }
  }
  const timeoutMs = typeof r['timeoutMs'] === 'number' && r['timeoutMs'] > 0 ? Math.floor(r['timeoutMs']) : undefined
  return { method, url: r['url'], headers, ...(body !== undefined && { body }), ...(timeoutMs && { timeoutMs }) }
}

const EXPLORER_MAX_ITEMS = 200
const TONES = new Set(['success', 'warning', 'danger', 'muted', 'running'])
/** Um caminho ou URL como veio (sem juntar espaços nem cortar no meio): longo demais ou com controle, fica de fora. */
const exact = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  // eslint-disable-next-line no-control-regex
  return s && s.length <= max && !/[\u0000-\u001f]/.test(s) ? s : undefined
}

const text = (v: unknown, max: number): string | undefined => {
  if (typeof v === 'number' && Number.isFinite(v)) v = String(v)
  if (typeof v !== 'string') return undefined
  const s = v.replace(/\s+/g, ' ').trim()
  return s ? s.slice(0, max) : undefined
}

/**
 * O que pages[id].call com method "explorer" devolve, conferido antes de ir à tela: `{ items }` ou a lista direto, dois
 * níveis, até 200 itens no total, só texto (rótulo, detalhe, badge e route curtos; tone de uma lista fixa). Item sem id
 * ou sem rótulo sai; id repetido no mesmo nível também.
 */
export function normalizeExplorerItems(raw: unknown): import('../types').PluginExplorerItem[] {
  let budget = EXPLORER_MAX_ITEMS
  const list = (value: unknown, depth: number): import('../types').PluginExplorerItem[] => {
    const arr = Array.isArray(value) ? value : []
    const seen = new Set<string>()
    const out: import('../types').PluginExplorerItem[] = []
    for (const v of arr) {
      if (budget <= 0) break
      if (!v || typeof v !== 'object') continue
      const o = v as Record<string, unknown>
      const id = text(o['id'], 128)
      const label = text(o['label'], 120)
      if (!id || !label || seen.has(id)) continue
      seen.add(id)
      budget--
      const detail = text(o['detail'], 200)
      const badge = text(o['badge'], 12)
      const route = text(o['route'], 500)
      const tone = typeof o['tone'] === 'string' && TONES.has(o['tone']) ? (o['tone'] as import('../types').PluginTone) : undefined
      const items = depth < 1 && Array.isArray(o['items']) ? list(o['items'], depth + 1) : []
      const action = normalizeAction(o['action'])
      out.push({ id, label, ...(detail && { detail }), ...(badge && { badge }), ...(tone && { tone }), ...(route && { route }), ...(action && { action }), ...(items.length && { items }) })
    }
    return out
  }
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { items?: unknown }).items : raw
  return list(root, 0)
}

const tone = (v: unknown) => (typeof v === 'string' && TONES.has(v) ? (v as import('../types').PluginTone) : undefined)
/** Nome de method que o host aceita repassar ao processo do plugin (ação de item, chat). */
export const PLUGIN_METHOD = /^[a-z][A-Za-z0-9_.-]{0,63}$/

function normalizeAction(raw: unknown): { label: string; method: string; params?: unknown } | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const o = raw as Record<string, unknown>
  const label = text(o['label'], 40)
  const method = typeof o['method'] === 'string' && PLUGIN_METHOD.test(o['method']) ? o['method'] : undefined
  if (!label || !method) return undefined
  return { label, method, ...(o['params'] !== undefined && { params: o['params'] }) }
}

/**
 * A revisão que uma resposta de plugin pode pedir: o VVPost baixa a branch proposta (o mesmo bundle em partes do
 * receive) para uma ref escondida e abre o painel Git com os commits e o diff contra `base`, com as ações do plugin.
 */
export interface PluginReviewDirective {
  url: string
  title?: string
  detail?: string
  /** A branch local para comparar (padrão: a principal do workspace). */
  base?: string
  /** Volta ao plugin em review.action (ex.: o id do job); uma revisão nova com a mesma key troca a anterior. */
  key?: string
  actions?: import('../types').PluginChatAction[]
  /** O plugin aceita notas presas a uma linha do diff, que vão em params.notes de review.action. */
  notes?: boolean
  /** O Git do projeto do workspace (git do vvpost.project.json) em que a prévia abre, em vez do da raiz. */
  project?: string
  /** A pasta (absoluta) do repositório do job: com ela, a prévia abre no Git dela, nunca no workspace aberto. */
  path?: string
  /** O remoto gravado com o job: a pasta de path tem de ter este remoto entre os dela. */
  remote?: string
}

/** O pedido de Git que uma resposta de plugin pode trazer: sync (mandar os commits novos), receive (trazer uma branch) e review (abrir uma revisão). */
export interface PluginRepoDirective {
  /** project: o Git do projeto do workspace (git do vvpost.project.json), em vez do da raiz. */
  /** onlyNew: sem o since na história da branch local, não manda nada (o serviço tem commits que ela não tem). */
  sync?: { url: string; ref?: string; since?: string; project?: string; onlyNew?: true }
  /** path e remote: o repositório do job (contrato do relay, seção 5), no lugar de project e do workspace aberto. */
  /** merge: true junta a branch trazida na atual do mesmo Git logo depois (Trazer para o projeto num clique só). */
  receive?: { url: string; branch: string; project?: string; path?: string; remote?: string; merge?: true }
  review?: PluginReviewDirective
}

const REVIEW_MAX_ACTIONS = 6

/** Uma ação de conversa ou de revisão, só com os campos conhecidos: confirm é a frase do segundo clique (até 80). */
function chatAction(id: string, label: string, a: Record<string, unknown>): import('../types').PluginChatAction {
  const needs = a['text'] === 'required' || a['text'] === 'optional' ? (a['text'] as 'required' | 'optional') : undefined
  const confirm = a['confirm'] === true ? `${label}?` : text(a['confirm'], 80)
  return { id, label, ...(a['primary'] === true && { primary: true }), ...(needs && { text: needs }), ...(confirm && { confirm }) }
}

function normalizeReview(raw: unknown): PluginReviewDirective | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const o = raw as Record<string, unknown>
  const url = text(o['url'], 500)
  if (!url) return undefined
  const title = text(o['title'], 160)
  const detail = text(o['detail'], 300)
  const base = text(o['base'], 200)
  const key = text(o['key'], 200)
  const project = text(o['project'], 100)
  const path = exact(o['path'], 1000)
  const remote = exact(o['remote'], 500)
  const actions: import('../types').PluginChatAction[] = []
  const seen = new Set<string>()
  for (const v of Array.isArray(o['actions']) ? (o['actions'] as unknown[]) : []) {
    if (actions.length >= REVIEW_MAX_ACTIONS) break
    if (!v || typeof v !== 'object') continue
    const a = v as Record<string, unknown>
    const id = text(a['id'], 64)
    const label = text(a['label'], 40)
    if (!id || !label || seen.has(id)) continue
    seen.add(id)
    actions.push(chatAction(id, label, a))
  }
  return {
    url,
    ...(title && { title }),
    ...(detail && { detail }),
    ...(base && { base }),
    ...(key && { key }),
    ...(actions.length && { actions }),
    ...(o['notes'] === true && { notes: true }),
    ...(project && { project }),
    ...(path && { path }),
    ...(remote && { remote })
  }
}

export const REVIEW_MAX_NOTES = 50

/**
 * As notas na linha do diff que vão ao plugin em review.action: até 50, só de arquivos da revisão, linha inteira a partir
 * de 1, texto até 2.000 (com as quebras de linha) e o trecho da linha até 400, sem repetidas.
 */
export function normalizeReviewNotes(raw: unknown, paths: readonly string[]): import('../types').PluginReviewNote[] {
  const known = new Set(paths)
  const out: import('../types').PluginReviewNote[] = []
  const seen = new Set<string>()
  for (const v of Array.isArray(raw) ? (raw as unknown[]) : []) {
    if (out.length >= REVIEW_MAX_NOTES) break
    if (!v || typeof v !== 'object') continue
    const n = v as Record<string, unknown>
    const path = typeof n['path'] === 'string' ? n['path'] : ''
    const line = n['line']
    const body = typeof n['text'] === 'string' ? n['text'].replace(/\r\n?/g, '\n').trim().slice(0, 2000) : ''
    if (!known.has(path) || typeof line !== 'number' || !Number.isInteger(line) || line < 1 || !body) continue
    const side = n['side'] === 'base' ? 'base' : 'head'
    const key = `${path}\0${side}\0${line}\0${body}`
    if (seen.has(key)) continue
    seen.add(key)
    const excerpt = text(n['excerpt'], 400)
    out.push({ path, line, side, text: body, ...(excerpt && { excerpt }) })
  }
  return out
}
export function repoDirective(raw: unknown): PluginRepoDirective {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const o = raw as Record<string, unknown>
  const out: PluginRepoDirective = {}
  const sync = o['sync'] as Record<string, unknown> | undefined
  const url = sync && text(sync['url'], 500)
  if (url) {
    const ref = text(sync!['ref'], 200)
    const since = text(sync!['since'], 64)
    const project = text(sync!['project'], 100)
    out.sync = { url, ...(ref && { ref }), ...(since && { since }), ...(project && { project }), ...(sync!['onlyNew'] === true && { onlyNew: true as const }) }
  }
  const receive = o['receive'] as Record<string, unknown> | undefined
  const rurl = receive && text(receive['url'], 500)
  const branch = receive && text(receive['branch'], 200)
  const rproject = receive && text(receive['project'], 100)
  const rpath = receive && exact(receive['path'], 1000)
  const rremote = receive && exact(receive['remote'], 500)
  if (rurl && branch) out.receive = { url: rurl, branch, ...(rproject && { project: rproject }), ...(rpath && { path: rpath }), ...(rremote && { remote: rremote }), ...(receive!['merge'] === true && { merge: true as const }) }
  const review = normalizeReview(o['review'])
  if (review) out.review = review
  return out
}

const CHAT_MAX_THREADS = 100
const CHAT_MAX_MESSAGES = 500

/** O que method "chat.threads" devolve: `{ threads }` ou a lista, só texto, até 100. */
export function normalizeChatThreads(raw: unknown): import('../types').PluginChatThread[] {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { threads?: unknown }).threads : raw
  const seen = new Set<string>()
  const out: import('../types').PluginChatThread[] = []
  for (const v of Array.isArray(root) ? root : []) {
    if (out.length >= CHAT_MAX_THREADS) break
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = text(o['id'], 128)
    const title = text(o['title'], 160)
    if (!id || !title || seen.has(id)) continue
    seen.add(id)
    const detail = text(o['detail'], 200)
    const badge = text(o['badge'], 16)
    const tn = tone(o['tone'])
    out.push({ id, title, ...(detail && { detail }), ...(badge && { badge }), ...(tn && { tone: tn }), ...(o['waiting'] === true && { waiting: true }) })
  }
  return out
}

/**
 * O pedido novo que a resposta de "chat.threads" pode oferecer (`create`): a caixa do balão vazio e o botão "Novo
 * pedido", que mandam method "chat.create". Sem `create`, o balão não oferece pedir nada.
 */
/** Anexos na caixa do chat: até 10 por mensagem e 25 MB cada (padrão 5 e 10 MB). */
export const CHAT_ATTACH_MAX = 10
export const CHAT_ATTACH_MAX_BYTES = 25 * 1024 * 1024

/** O que a caixa aceita anexar: true vale o padrão; { accept?, max?, maxBytes? } com os tetos. */
export function normalizeAttachSpec(raw: unknown): import('../types').PluginChatAttachSpec | undefined {
  if (raw !== true && (!raw || typeof raw !== 'object' || Array.isArray(raw))) return undefined
  const o = raw === true ? {} : (raw as Record<string, unknown>)
  const num = (v: unknown, def: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.min(Math.floor(v), max) : def)
  const accept = text(o['accept'], 200)
  return { ...(accept && { accept }), max: num(o['max'], 5, CHAT_ATTACH_MAX), maxBytes: num(o['maxBytes'], 10 * 1024 * 1024, CHAT_ATTACH_MAX_BYTES) }
}

/**
 * Os anexos que a tela manda em chat.send e chat.create ({ name, type, data em base64 }): só o nome do arquivo, até
 * CHAT_ATTACH_MAX e CHAT_ATTACH_MAX_BYTES cada (o teto que a página pediu é da tela; este é o do app). Vão ao plugin
 * com o size. Levanta Error (no idioma do app) no que não entra.
 */
export function chatAttachments(raw: unknown): { name: string; type: string; size: number; data: string }[] {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) throw new Error(t('Anexos inválidos.'))
  if (raw.length > CHAT_ATTACH_MAX) throw new Error(t('Até {n} anexos por mensagem.', { n: CHAT_ATTACH_MAX }))
  return raw.map((v) => {
    const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
    const name = typeof o['name'] === 'string' ? (o['name'].split(/[\\/]/).pop() ?? '').trim().slice(0, 120) : ''
    const data = typeof o['data'] === 'string' ? o['data'] : ''
    if (!name || !data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) throw new Error(t('Anexo inválido: {name}', { name: name || '?' }))
    const size = (data.length / 4) * 3 - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0)
    if (size > CHAT_ATTACH_MAX_BYTES) throw new Error(t('{name} passa de {mb} MB.', { name, mb: CHAT_ATTACH_MAX_BYTES / (1024 * 1024) }))
    const type = typeof o['type'] === 'string' ? o['type'].slice(0, 100) : ''
    return { name, type, size, data }
  })
}

export function normalizeChatCreate(raw: unknown): import('../types').PluginChatCreate | undefined {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { create?: unknown }).create : undefined
  if (root === true) return {}
  if (!root || typeof root !== 'object' || Array.isArray(root)) return undefined
  const o = root as Record<string, unknown>
  const placeholder = text(o['placeholder'], 160)
  const detail = text(o['detail'], 200)
  const seen = new Set<string>()
  const actions: NonNullable<import('../types').PluginChatCreate['actions']> = []
  for (const v of Array.isArray(o['actions']) ? (o['actions'] as unknown[]) : []) {
    if (actions.length >= 3) break
    if (!v || typeof v !== 'object') continue
    const a = v as Record<string, unknown>
    const id = text(a['id'], 64)
    const label = text(a['label'], 40)
    if (!id || !label || seen.has(id)) continue
    seen.add(id)
    actions.push({ id, label, ...(a['primary'] === true && { primary: true }) })
  }
  const options = normalizeChatOptions(o['options'])
  const attachments = normalizeAttachSpec(o['attachments'])
  return {
    ...(placeholder && { placeholder }),
    ...(detail && { detail }),
    ...(actions.length && { actions }),
    ...(options.length && { options }),
    ...(attachments && { attachments })
  }
}

const OPTIONS_MAX = 8
const OPTION_CHOICES_MAX = 40

/** Os seletores do chat (`options`): até 8, cada um com até 160 escolhas só de texto (40 por valor de `when`); o valor tem que ser uma delas. */
export function normalizeChatOptions(raw: unknown): import('../types').PluginChatOption[] {
  const out: import('../types').PluginChatOption[] = []
  const seen = new Set<string>()
  for (const v of Array.isArray(raw) ? raw : []) {
    if (out.length >= OPTIONS_MAX) break
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = text(o['id'], 40)
    const label = text(o['label'], 40)
    if (!id || !label || seen.has(id)) continue
    const choices: import('../types').PluginChatOption['choices'] = []
    for (const c of Array.isArray(o['choices']) ? (o['choices'] as unknown[]).slice(0, OPTION_CHOICES_MAX * 4) : []) {
      if (choices.length >= OPTION_CHOICES_MAX * 4) break
      if (!c || typeof c !== 'object') continue
      const cc = c as Record<string, unknown>
      const value = typeof cc['value'] === 'string' ? cc['value'].slice(0, 80) : undefined
      const clabel = text(cc['label'], 60)
      if (value === undefined || !clabel) continue
      const w = cc['when'] && typeof cc['when'] === 'object' && !Array.isArray(cc['when']) ? (cc['when'] as Record<string, unknown>) : null
      const when = w ? Object.fromEntries(Object.entries(w).filter(([k, x]) => typeof x === 'string' && k.length <= 40).slice(0, 4).map(([k, x]) => [k, (x as string).slice(0, 80)])) : null
      choices.push({ value, label: clabel, ...(when && Object.keys(when).length && { when }) })
    }
    if (!choices.length) continue
    const value = typeof o['value'] === 'string' && choices.some((c) => c.value === o['value']) ? o['value'] : choices[0]!.value
    seen.add(id)
    out.push({ id, label, value, choices })
  }
  return out
}


/** O texto para copiar: até 2.000 caracteres, sem caractere de controle além da quebra de linha. */
const copyText = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim()
  return s ? s.slice(0, 2000) : undefined
}

/**
 * O que uma resposta de plugin pede à tela além do que o host faz sozinho (ação, chat, menu): a mensagem (até 300) e o
 * tom dela, o texto para copiar (`copy`, como a linha do terminal: fica num bloco com Copiar, não num aviso que some) e a
 * conversa do chat que a tela abre (`chat`, como "job:12" depois de um pedido). Ao `menu`, `draft` é o pedido sugerido: o
 * balão abre com ele na caixa de pedido novo, para a pessoa editar antes de mandar (chat.create com o mesmo alvo).
 */
export function normalizeOutcome(raw: unknown): Pick<import('../types').PluginNativeOutcome, 'message' | 'tone' | 'copy' | 'chat' | 'draft'> {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const message = typeof o['message'] === 'string' && o['message'].trim() ? o['message'].slice(0, 300) : undefined
  const tn = tone(o['tone'])
  const c = o['copy']
  const cText = typeof c === 'string' ? copyText(c) : c && typeof c === 'object' ? copyText((c as Record<string, unknown>)['text']) : undefined
  const cLabel = c && typeof c === 'object' ? text((c as Record<string, unknown>)['label'], 60) : undefined
  const chat = text(o['chat'], 128)
  const draft = typeof o['draft'] === 'string' && o['draft'].trim() ? o['draft'].slice(0, 20_000) : undefined
  return { ...(message && { message }), ...(tn && { tone: tn }), ...(cText && { copy: { ...(cLabel && { label: cLabel }), text: cText } }), ...(chat && { chat }), ...(draft && { draft }) }
}

const SETUP_MAX_STEPS = 8

/**
 * O `setup` que chat.threads pode devolver ao lado de `threads`: os passos para a integração funcionar (até 8, só texto).
 * A ação abre uma página do plugin em Documentos (`doc`), a página do plugin numa rota (`route`) ou a importação de
 * contrato (`import`) ou o seletor da pasta de trabalho (`workspace`); a primeira que vier vale.
 */
export function normalizeChatSetup(raw: unknown): import('../types').PluginChatSetupStep[] {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { setup?: unknown }).setup : undefined
  const seen = new Set<string>()
  const out: import('../types').PluginChatSetupStep[] = []
  for (const v of Array.isArray(root) ? root : []) {
    if (out.length >= SETUP_MAX_STEPS) break
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = text(o['id'], 64)
    const label = text(o['label'], 80)
    if (!id || !label || seen.has(id)) continue
    seen.add(id)
    const detail = text(o['detail'], 200)
    const a = o['action'] && typeof o['action'] === 'object' ? (o['action'] as Record<string, unknown>) : null
    const alabel = a && text(a['label'], 40)
    const doc = a && text(a['doc'], 128)
    const route = a && text(a['route'], 500)
    const action =
      alabel &&
      (doc
        ? { label: alabel, doc }
        : route
          ? { label: alabel, route }
          : a!['import'] === true
            ? { label: alabel, import: true as const }
            : a!['workspace'] === true
              ? { label: alabel, workspace: true as const }
              : a!['relay'] === true
                ? { label: alabel, relay: true as const }
                : undefined)
    out.push({ id, label, done: o['done'] === true, ...(detail && { detail }), ...(action && { action }) })
  }
  return out
}

/** O passo do conector, que o app confere antes de chamar o plugin: sem ele, nenhuma requisição sai. */
export function connectorSetupStep(connector: string, present: boolean): import('../types').PluginChatSetupStep {
  return present
    ? { id: 'connector', label: t('Conector {connector} no workspace', { connector }), done: true }
    : {
        id: 'connector',
        label: t('Conector {connector} no workspace', { connector }),
        done: false,
        detail: t('Importe o contrato do serviço com o id {connector}, ou abra um workspace que já o tenha.', { connector }),
        action: { label: t('Importar o contrato'), import: true }
      }
}

const STEP_STATES = new Set(['done', 'current', 'failed', 'todo'])
const CHAT_MAX_STEPS = 12

/** O que method "chat.thread" devolve, conferido: mensagens (até 500, texto até 20 KB), ações e a caixa de escrever. */
const EMOJI_ONLY = /^(?:\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*){1,3}$/u

/**
 * A reação de uma mensagem: de um a três emojis e nada mais ("👍", "✅", "👀"). A central (e quem fala o contrato do chat)
 * usa a mesma regra para transformar uma resposta que é só emoji numa reação, sem mensagem nova.
 */
export function chatReaction(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const v = raw.trim()
  return v.length <= 24 && EMOJI_ONLY.test(v) ? v : null
}

export function normalizeChatView(raw: unknown): import('../types').PluginChatView {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
  const messages: import('../types').PluginChatMessage[] = []
  const all = Array.isArray(o['messages']) ? (o['messages'] as unknown[]) : []
  for (const v of all.slice(-CHAT_MAX_MESSAGES)) {
    if (!v || typeof v !== 'object') continue
    const m = v as Record<string, unknown>
    const id = typeof m['id'] === 'number' ? String(m['id']) : text(m['id'], 128)
    const from = text(m['from'], 60)
    const body = typeof m['text'] === 'string' ? m['text'].slice(0, 20_000) : undefined
    if (!id || !from || body === undefined) continue
    const to = text(m['to'], 60)
    const kind = text(m['kind'], 24)
    const at = text(m['at'], 40)
    const replyTo = typeof m['replyTo'] === 'number' ? String(m['replyTo']) : text(m['replyTo'], 128)
    const quote = text(m['quote'], 200)
    const attachments = (Array.isArray(m['attachments']) ? (m['attachments'] as unknown[]) : [])
      .slice(0, 20)
      .map((a) => (a && typeof a === 'object' ? (a as Record<string, unknown>) : {}))
      .map((a) => ({ name: text(a['name'], 120), size: typeof a['size'] === 'number' && a['size'] >= 0 ? a['size'] : undefined, action: text(a['action'], 128) }))
      .filter((a): a is { name: string; size: number | undefined; action: string | undefined } => !!a.name)
      .map((a) => ({ name: a.name, ...(a.size !== undefined && { size: a.size }), ...(a.action && { action: a.action }) }))
    const reactions = (Array.isArray(m['reactions']) ? (m['reactions'] as unknown[]) : [])
      .slice(0, 12)
      .map((r) => (r && typeof r === 'object' ? (r as Record<string, unknown>) : {}))
      .map((r) => ({ emoji: chatReaction(r['emoji']), from: text(r['from'], 60) }))
      .filter((r): r is { emoji: string; from: string } => !!r.emoji && !!r.from)
    messages.push({
      id,
      from,
      text: body,
      ...(m['me'] === true && { me: true }),
      ...(to && { to }),
      ...(kind && { kind }),
      ...(at && { at }),
      ...(attachments.length && { attachments }),
      ...(m['open'] === true && { open: true }),
      ...(replyTo && { replyTo }),
      ...(quote && { quote }),
      ...(reactions.length && { reactions })
    })
  }
  const actions: import('../types').PluginChatAction[] = []
  for (const v of Array.isArray(o['actions']) ? (o['actions'] as unknown[]).slice(0, 20) : []) {
    if (!v || typeof v !== 'object') continue
    const a = v as Record<string, unknown>
    const id = text(a['id'], 64)
    const label = text(a['label'], 40)
    if (!id || !label) continue
    actions.push(chatAction(id, label, a))
  }
  const c = o['compose']
  let compose: import('../types').PluginChatView['compose']
  if (c && typeof c === 'object') {
    const cc = c as Record<string, unknown>
    const placeholder = text(cc['placeholder'], 160)
    const to = (Array.isArray(cc['to']) ? (cc['to'] as unknown[]).slice(0, 12) : [])
      .map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>) : {}))
      .map((x) => ({ value: text(x['value'], 60), label: text(x['label'], 60) }))
      .filter((x): x is { value: string; label: string } => !!x.value && !!x.label)
    const attachments = normalizeAttachSpec(cc['attachments'])
    compose = { ...(cc['defer'] === true && { defer: true }), ...(placeholder && { placeholder }), ...(to.length && { to }), ...(attachments && { attachments }) }
  }
  const steps: import('../types').PluginChatStep[] = []
  for (const v of Array.isArray(o['steps']) ? (o['steps'] as unknown[]).slice(0, CHAT_MAX_STEPS) : []) {
    if (!v || typeof v !== 'object') continue
    const st = v as Record<string, unknown>
    const label = text(st['label'], 24)
    if (!label || typeof st['state'] !== 'string' || !STEP_STATES.has(st['state'])) continue
    const since = text(st['since'], 40)
    steps.push({ label, state: st['state'] as import('../types').PluginChatStep['state'], ...(since && Date.parse(since) > 0 && { since }) })
  }
  const title = text(o['title'], 160) ?? ''
  const detail = text(o['detail'], 200)
  const route = text(o['route'], 500)
  const live = chatLive(o['live'])
  const options = normalizeChatOptions(o['options'])
  return { title, ...(detail && { detail }), ...(route && { route }), messages, actions, ...(compose && { compose }), ...(steps.length && { steps }), ...(live && { live }), ...(options.length && { options }) }
}

/** O agora da conversa (PluginChatView.live): texto curto, data válida e até 30 arquivos com caminho de verdade. */
function chatLive(v: unknown): import('../types').PluginChatLive | undefined {
  if (!v || typeof v !== 'object') return undefined
  const l = v as Record<string, unknown>
  const body = text(l['text'], 200)
  if (!body) return undefined
  const at = text(l['at'], 40)
  const files = (Array.isArray(l['files']) ? (l['files'] as unknown[]) : [])
    .map((f) => text(f, 200))
    .filter((f): f is string => !!f && !/[\u0000-\u001f]/.test(f))
  const unique = [...new Set(files)].slice(0, 30)
  return { text: body, ...(at && Date.parse(at) > 0 && { at }), ...(unique.length && { files: unique }) }
}

const DOCS_MAX_PAGES = 100
const DOCS_MAX_BYTES = 200 * 1024

/** O que method "docs" devolve: `{ pages }`, até 100 páginas de Markdown com 200 KB cada. */
export function normalizeDocPages(raw: unknown): import('../types').PluginDocPage[] {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { pages?: unknown }).pages : raw
  const seen = new Set<string>()
  const out: import('../types').PluginDocPage[] = []
  for (const v of Array.isArray(root) ? root : []) {
    if (out.length >= DOCS_MAX_PAGES) break
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = text(o['id'], 128)
    const title = text(o['title'], 160)
    if (!id || !title || seen.has(id) || typeof o['markdown'] !== 'string') continue
    seen.add(id)
    const group = text(o['group'], 80)
    out.push({ id, title, ...(group && { group }), markdown: o['markdown'].slice(0, DOCS_MAX_BYTES) })
  }
  return out
}

/** O que method "status" devolve: um texto curto para a barra de status, com tom e dica. */
export function normalizeStatus(raw: unknown): { text: string; tone?: import('../types').PluginTone; title?: string } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const o = raw as Record<string, unknown>
  const s = text(o['text'], 48)
  if (!s) return null
  const tn = tone(o['tone'])
  const title = text(o['title'], 300)
  return { text: s, ...(tn && { tone: tn }), ...(title && { title }) }
}

const HISTORY_MAX_RUNS = 20
const HISTORY_MAX_REPORT = 5 * 1024 * 1024
const HISTORY_MAX_ITEMS = 50

/** O que a página devolve em ref.chat e ref.route: curto, sem quebra de linha. */
const ref = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : text(v, max))

/**
 * O que method "history.runs" devolve, conferido: `{ runs }` ou a lista, até 20 execuções, cada uma com id, a referência
 * (rótulo e, se quiser, a conversa do chat ou a rota da página) e o relatório do `vvpost run --json` (version 1, com
 * startedAt e as listas scenarios e flows, até 5 MB). O que não confere fica de fora, sem derrubar o resto.
 */
export function normalizeHistoryRuns(raw: unknown): import('../types').PluginHistoryRun[] {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { runs?: unknown }).runs : raw
  const seen = new Set<string>()
  const out: import('../types').PluginHistoryRun[] = []
  for (const v of Array.isArray(root) ? root : []) {
    if (out.length >= HISTORY_MAX_RUNS) break
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = ref(o['id'], 128)
    const r = o['ref'] && typeof o['ref'] === 'object' ? (o['ref'] as Record<string, unknown>) : {}
    const label = text(r['label'], 60)
    const report = o['report']
    if (!id || !label || seen.has(id) || !report || typeof report !== 'object' || Array.isArray(report)) continue
    const rep = report as Record<string, unknown>
    if ((rep['version'] !== undefined && rep['version'] !== 1) || typeof rep['startedAt'] !== 'number' || !Array.isArray(rep['scenarios']) || !Array.isArray(rep['flows'])) continue
    let size = 0
    try {
      size = JSON.stringify(rep).length
    } catch {
      continue
    }
    if (size > HISTORY_MAX_REPORT) continue
    seen.add(id)
    const at = typeof o['at'] === 'number' && Number.isFinite(o['at']) && o['at'] > 0 ? o['at'] : typeof o['at'] === 'string' && Date.parse(o['at']) > 0 ? Date.parse(o['at']) : undefined
    const title = text(o['title'], 200)
    const detail = text(r['detail'], 200)
    const chat = ref(r['chat'], 128)
    const route = ref(r['route'], 500)
    out.push({
      id,
      ...(at && { at }),
      ...(title && { title }),
      ref: { label, ...(detail && { detail }), ...(chat && { chat }), ...(route && { route }) },
      report: rep
    })
  }
  return out
}

/** O que method "history.endpoint" devolve: `{ items }` ou a lista, até 50, só texto. */
export function normalizeEndpointHistory(raw: unknown): import('../types').PluginEndpointHistoryItem[] {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { items?: unknown }).items : raw
  const seen = new Set<string>()
  const out: import('../types').PluginEndpointHistoryItem[] = []
  for (const v of Array.isArray(root) ? root : []) {
    if (out.length >= HISTORY_MAX_ITEMS) break
    if (!v || typeof v !== 'object') continue
    const o = v as Record<string, unknown>
    const id = ref(o['id'], 128)
    const title = text(o['title'], 160)
    if (!id || !title || seen.has(id)) continue
    seen.add(id)
    const detail = text(o['detail'], 200)
    const state = text(o['state'], 32)
    const tn = tone(o['tone'])
    const at = ref(o['at'], 40)
    const chat = ref(o['chat'], 128)
    const route = ref(o['route'], 500)
    out.push({ id, title, ...(detail && { detail }), ...(state && { state }), ...(tn && { tone: tn }), ...(at && { at }), ...(chat && { chat }), ...(route && { route }) })
  }
  return out
}
