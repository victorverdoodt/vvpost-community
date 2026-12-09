import { watch, type FSWatcher } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import type { PluginManifest } from '@vvpost/schemas'
import { readManifest } from '@vvpost/core/plugins/manager'
import { PluginWorker } from '@vvpost/core/plugins/host'
import { missingExports } from '@vvpost/core/plugins/probe'
import type { PluginHttpRequest, PluginHttpResult } from '@vvpost/core/plugins/protocol'
import { buildPlugin, recipeOf } from '@vvpost/core/plugins/source-build'
import { needsNetwork, staticNetworkRules } from '@vvpost/core/sandbox/network-rules'
import type { Io } from './index'
import { DevBrowser, devTheme, type PageCall, type PageRender } from './plugin-dev-render'
import { t } from '../i18n'

/**
 * `vvpost plugin dev <pasta>`: o ciclo de plugin para agentes. A cada gravação na pasta, relê o manifesto, sobe o `main`
 * num processo novo (como o app sobe: isolado, só a pasta do plugin, só a rede declarada), confere que ele exporta o que
 * o manifesto declara, abre cada página num navegador sem janela com a ponte do app e devolve, em uma linha de JSON por
 * rodada, o que cada página desenhou ou o erro, com a captura da tela. Com --once, roda uma vez e sai com 0 ou 1.
 */

export interface DevValues {
  json?: string
  once?: boolean
  capture?: string
  responses?: string
  browser?: string
}

/** Métodos de pages[id].call que o app chama sozinho para desenhar (só leitura): o dev chama os que a página declara. */
const READ_METHODS = [
  ['explorer', 'explorer'],
  ['status', 'status'],
  ['chat', 'chat.threads'],
  ['docs', 'docs']
] as const

type ManifestPage = NonNullable<PluginManifest['contributes']['pages']>[number]

export interface DevPage {
  id: string
  title: string
  file: string
  ok: boolean
  error?: string
  render?: PageRender
  /** O que pages[id].call devolveu para cada método que o app chama ao desenhar (explorer, status...). */
  calls?: Record<string, { ok: boolean; value?: unknown; error?: string; logs?: string }>
}

export interface DevRound {
  event: 'round'
  n: number
  at: string
  /** Os arquivos cuja gravação disparou a rodada (vazio na primeira). */
  changed: string[]
  ok: boolean
  plugin?: { id: string; version: string }
  manifest: { ok: boolean; error?: string }
  build?: { recipe: string; ok: boolean; error?: string }
  load?: { ok: boolean; problems: string[]; exported?: Record<string, string[]>; logs: string[]; ms: number }
  pages: DevPage[]
  /** O que não deixou abrir as páginas (sem playwright-core ou sem navegador); a rodada segue sem a captura. */
  renderSkipped?: string
  ms: number
}

/** Respostas fixas de --responses: "GET /jobs" → { status, headers, body }. */
type Responses = Record<string, { status?: number; headers?: Record<string, string>; body?: unknown }>

const IGNORED = /(^|[\\/])(node_modules|\.git|vvpost-build|\.vvpost-dev)([\\/]|$)/

export function isIgnored(file: string): boolean {
  return IGNORED.test(file) || /(^|[\\/])vvpost-plugin\.sig\.json$/.test(file) || /~$|\.swp$|\.tmp$/.test(file)
}

function answer(responses: Responses, method: string, url: string): PluginHttpResult {
  const path = url.split('?')[0] ?? url
  const found = responses[`${method.toUpperCase()} ${url}`] ?? responses[`${method.toUpperCase()} ${path}`]
  if (!found) {
    return { ok: false, error: { code: 'DEV_NO_RESPONSE', message: t('sem resposta para {request} no --responses', { request: `${method.toUpperCase()} ${url}` }) } }
  }
  const text = typeof found.body === 'string' ? found.body : found.body === undefined ? '' : JSON.stringify(found.body)
  const headers = { ...(typeof found.body === 'object' && found.body !== null && { 'content-type': 'application/json' }), ...found.headers }
  return { ok: true, response: { status: found.status ?? 200, statusText: '', headers, body: text, truncated: false, durationMs: 0 } }
}

interface RoundState {
  n: number
  worker: PluginWorker | null
  built: string | null
}

export interface DevOptions {
  dir: string
  browser: DevBrowser | null
  responses: Responses
  captureDir: string
  changed?: string[]
}

/** Uma rodada: manifesto, build (receita bundle), carga e as páginas. */
export async function devRound(state: RoundState, o: DevOptions): Promise<DevRound> {
  const started = performance.now()
  state.n++
  const round: DevRound = { event: 'round', n: state.n, at: new Date().toISOString(), changed: o.changed ?? [], ok: false, manifest: { ok: false }, pages: [], ms: 0 }
  const done = (): DevRound => {
    round.ok = round.manifest.ok && (round.build?.ok ?? true) && (round.load?.ok ?? true) && round.pages.every((p) => p.ok)
    round.ms = Math.round(performance.now() - started)
    return round
  }
  // O processo da rodada anterior sai: o main relido é o que acabou de ser gravado.
  await state.worker?.terminate(t('o plugin mudou')).catch(() => undefined)
  state.worker = null
  if (state.built) await rm(state.built, { recursive: true, force: true }).catch(() => undefined)
  state.built = null

  const loose = await readManifest(o.dir, { requireMain: false })
  if ('error' in loose) {
    round.manifest = { ok: false, error: loose.error }
    return done()
  }
  const manifest = loose.manifest
  round.plugin = { id: manifest.id, version: manifest.version }
  let runDir = o.dir
  const recipe = await recipeOf(o.dir, manifest)
  if (recipe === 'bundle') {
    const out = join(await mkdtemp(join(tmpdir(), 'vvpost-plugin-dev-')), 'build')
    state.built = resolve(out, '..')
    try {
      await buildPlugin(o.dir, out)
      runDir = out
      round.build = { recipe, ok: true }
    } catch (err) {
      round.manifest = { ok: true }
      round.build = { recipe, ok: false, error: (err as Error).message }
      return done()
    }
  }
  const read = await readManifest(runDir)
  if ('error' in read) {
    round.manifest = { ok: false, error: read.error }
    return done()
  }
  round.manifest = { ok: true }

  const loadStarted = performance.now()
  const logs: string[] = []
  const network = manifest.permissions?.network ?? []
  const worker = new PluginWorker(manifest.id, read.entry, { idleMs: 10 * 60_000, onLog: (level, text) => {
        // O aviso de depreciação do próprio Node (a guarda de rede) não é do plugin.
        if (logs.length < 100 && !/DeprecationWarning|--trace-deprecation/.test(text)) logs.push(`${level}: ${text}`.slice(0, 2_000))
      } }, { dir: runDir, network: staticNetworkRules(network), usesNetwork: needsNetwork(network) })
  state.worker = worker
  let loaded = false
  try {
    const ready = await Promise.race([worker.probe(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error(t('o plugin não carregou em {seconds} s', { seconds: 30 }))), 30_000).unref())])
    const problems = missingExports(manifest, ready)
    loaded = true
    round.load = { ok: problems.length === 0, problems, exported: { nodes: ready.nodes, adapters: ready.adapters, exporters: ready.exporters, publishers: ready.publishers, extractors: ready.extractors, pages: ready.pages }, logs, ms: 0 }
  } catch (err) {
    round.load = { ok: false, problems: [t('o plugin não carregou: {message}', { message: worker.lastError ?? (err as Error).message })], logs, ms: 0 }
  }
  round.load.ms = Math.round(performance.now() - loadStarted)

  const invoke = async (page: ManifestPage, method: string, params: unknown) => {
    if (!loaded) return { ok: false as const, code: 'PLUGIN_UNAVAILABLE', message: t('o plugin não carregou'), logs: '' }
    return worker.invoke({
      kind: 'page',
      name: page.id,
      context: { config: {}, nodes: {}, node: { id: page.id, name: page.title }, timeoutMs: 30_000, method, ...(params !== undefined && { params }), ...(page.connector && { connector: page.connector }) },
      onHttp: async (request: PluginHttpRequest) => answer(o.responses, request.method, request.url)
    })
  }

  const theme = devTheme()
  for (const page of manifest.contributes.pages ?? []) {
    const entry: DevPage = { id: page.id, title: page.title, file: page.file, ok: true }
    round.pages.push(entry)
    for (const [key, method] of READ_METHODS) {
      if (!(key in page)) continue
      const outcome = await invoke(page, method, undefined)
      entry.calls ??= {}
      entry.calls[method] = outcome.ok ? { ok: true, value: outcome.value, ...(outcome.logs && { logs: outcome.logs }) } : { ok: false, error: outcome.message, ...(outcome.logs && { logs: outcome.logs }) }
      if (!outcome.ok) entry.ok = false
    }
    const file = resolve(runDir, page.file)
    if (!file.startsWith(resolve(runDir) + sep)) {
      Object.assign(entry, { ok: false, error: t('o file da página está fora da pasta do plugin') })
      continue
    }
    let html: string
    try {
      if ((await stat(file)).size > 2 * 1024 * 1024) throw new Error(t('o HTML da página passa de 2 MB'))
      html = await readFile(file, 'utf8')
    } catch (err) {
      Object.assign(entry, { ok: false, error: (err as Error).message })
      continue
    }
    if (!o.browser || round.renderSkipped) continue
    const call: PageCall = async (op, payload) => {
      const p = (payload ?? {}) as { method?: unknown; params?: unknown; url?: unknown }
      if (op === 'call') {
        const outcome = await invoke(page, String(p.method ?? ''), p.params ?? undefined)
        return outcome.ok ? { ok: true, value: outcome.value } : { ok: false, error: { code: 'PLUGIN_ERROR', message: outcome.message } }
      }
      if (op === 'request') {
        if (!page.connector) return { ok: false, error: { code: 'POLICY_DENIED', message: t('a página {pageId} não declara um conector (connector no manifesto)', { pageId: page.id }) } }
        const r = answer(o.responses, String(p.method ?? 'GET'), String(p.url ?? ''))
        return r.ok ? { ok: true, value: r.response } : { ok: false, error: r.error }
      }
      return { ok: false, error: { code: 'DEV_UNAVAILABLE', message: t('vvpost.{op} não roda no plugin dev: abra a página no app', { op }) } }
    }
    try {
      await mkdir(o.captureDir, { recursive: true })
      entry.render = await o.browser.render({
        html,
        call,
        screenshot: join(o.captureDir, `${page.id}-${state.n}.png`),
        context: {
          pluginId: manifest.id,
          pageId: page.id,
          connector: page.connector ?? null,
          repo: page.repo?.branches ?? null,
          findings: page.findings ?? [],
          containers: !!page.containers,
          secrets: !!page.secrets?.seal,
          environmentId: null,
          colorScheme: 'dark',
          theme,
          route: null
        }
      })
      if (!entry.render.ok) entry.ok = false
    } catch (err) {
      round.renderSkipped = (err as Error).message
    }
  }
  return done()
}

function human(r: DevRound): string {
  const lines = [`#${r.n} ${r.plugin ? `${r.plugin.id}@${r.plugin.version}` : ''} ${r.ok ? 'ok' : t('falhou')} (${r.ms} ms)${r.changed.length ? ` ← ${r.changed.join(', ')}` : ''}`]
  if (r.manifest.error) lines.push(`  ${t('manifesto')}: ${r.manifest.error}`)
  if (r.build?.error) lines.push(`  build: ${r.build.error}`)
  for (const p of r.load?.problems ?? []) lines.push(`  ${p}`)
  for (const l of r.load?.logs ?? []) lines.push(`  log ${l}`)
  for (const p of r.pages) {
    const render = p.render
    lines.push(`  ${t('página')} ${p.id}: ${p.ok ? 'ok' : t('falhou')}${render ? ` (${t('{n} elementos', { n: render.elements })}, ${render.ms} ms)` : ''}${p.error ? ` ${p.error}` : ''}`)
    for (const e of render?.errors ?? []) lines.push(`    ${e.split('\n')[0]}`)
    for (const [method, c] of Object.entries(p.calls ?? {})) if (!c.ok) lines.push(`    ${method}: ${c.error}`)
    if (render?.screenshot) lines.push(`    ${render.screenshot}`)
  }
  if (r.renderSkipped) lines.push(`  ${t('sem captura')}: ${r.renderSkipped}`)
  return `${lines.join('\n')}\n`
}

export async function pluginDev(io: Io, target: string | undefined, values: DevValues): Promise<number> {
  const dir = resolve(io.cwd, target ?? '.')
  if (!(await stat(dir).catch(() => null))?.isDirectory()) throw new Error(t('pasta do plugin não encontrada: {dir}', { dir }))
  let responses: Responses = {}
  if (values.responses) {
    try {
      responses = JSON.parse(await readFile(resolve(io.cwd, values.responses), 'utf8')) as Responses
    } catch (err) {
      throw new Error(t('--responses: {message}', { message: (err as Error).message }))
    }
  }
  const captureDir = values.capture ? resolve(io.cwd, values.capture) : join(tmpdir(), 'vvpost-plugin-dev', String(process.pid))
  const browser = new DevBrowser([dir, io.appDir, io.cwd], values.browser ?? io.env['VVPOST_PLUGIN_DEV_BROWSER'])
  const state: RoundState = { n: 0, worker: null, built: null }
  const emit = (r: DevRound) => io.stdout(values.json === '-' ? `${JSON.stringify(r)}\n` : human(r))
  const run = (changed?: string[]) => devRound(state, { dir, browser, responses, captureDir, ...(changed && { changed }) })
  const cleanup = async () => {
    await state.worker?.terminate().catch(() => undefined)
    if (state.built) await rm(state.built, { recursive: true, force: true }).catch(() => undefined)
    await browser.close()
  }
  try {
    const first = await run()
    emit(first)
    if (values.once) return first.ok ? 0 : 1
    if (values.json !== '-') io.stderr(`${t('Olhando {dir}: cada gravação roda de novo (Ctrl+C para sair)', { dir })}\n`)
    await new Promise<void>((resolveWatch) => {
      const pending = new Set<string>()
      let timer: NodeJS.Timeout | null = null
      let running: Promise<void> | null = null
      const capture = relative(dir, captureDir)
      const flush = () => {
        timer = null
        if (running) return
        const changed = [...pending].sort()
        pending.clear()
        running = run(changed)
          .then(emit)
          .finally(() => {
            running = null
            if (pending.size) flush()
          })
      }
      let watcher: FSWatcher
      try {
        watcher = watch(dir, { recursive: true }, (_event, file) => {
          const rel = String(file ?? '')
          if (!rel || isIgnored(rel) || (!capture.startsWith('..') && capture && rel.startsWith(capture))) return
          pending.add(rel.split(sep).join('/'))
          if (timer) clearTimeout(timer)
          timer = setTimeout(flush, 150)
        })
      } catch (err) {
        io.stderr(`${(err as Error).message}\n`)
        resolveWatch()
        return
      }
      const stop = () => {
        watcher.close()
        if (timer) clearTimeout(timer)
        void Promise.resolve(running).then(() => resolveWatch())
      }
      if (io.signal?.aborted) stop()
      else io.signal?.addEventListener('abort', stop, { once: true })
    })
    return 0
  } finally {
    await cleanup()
  }
}
