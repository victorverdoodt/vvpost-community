import { createRequire } from 'node:module'
import { join } from 'node:path'
// A ponte das páginas do app (window.vvpost) e os tokens do design system: a página desenha aqui como desenha no app.
import BRIDGE from '../../renderer/public/plugin-page.html?raw'
import TOKENS_CSS from '../../renderer/src/design-system/tokens/tokens.css?raw'
import { t } from '../i18n'

/**
 * O navegador do `vvpost plugin dev`: abre cada página de plugin (contributes.pages) num Chromium sem janela, dentro de
 * um iframe `sandbox="allow-scripts"` com a mesma ponte do app (src/renderer/public/plugin-page.html), e devolve o que
 * ela desenhou: o texto, o número de elementos, o console, os erros sem tratamento, as chamadas a window.vvpost e a
 * captura da tela. O playwright-core não entra no bundle do CLI: vem da pasta do plugin ou da instalação do VVPost.
 */

export interface PageCallRecord {
  op: string
  method?: string
  url?: string
  ok: boolean
  code?: string
  message?: string
  ms: number
}

export interface PageRender {
  ok: boolean
  title: string
  /** O texto visível da página (innerText), cortado em 4000 caracteres. */
  text: string
  elements: number
  console: { level: string; text: string }[]
  /** Exceções sem tratamento e erros do console: o que faz a rodada falhar. */
  errors: string[]
  calls: PageCallRecord[]
  /** Caminho do PNG da tela, com --capture (ou na pasta temporária). */
  screenshot?: string
  ms: number
}

export type PageCall = (op: string, payload: unknown) => Promise<{ ok: true; value: unknown } | { ok: false; error: { code?: string; message: string } }>

export interface RenderOptions {
  html: string
  context: Record<string, unknown>
  call: PageCall
  screenshot?: string
  /** Quanto esperar a página parar de mudar (padrão 10 s). */
  timeoutMs?: number
  width?: number
  height?: number
}

/** O mínimo do playwright-core que o dev usa: assim o tipo não depende do pacote estar instalado. */
interface PwBrowser {
  newContext(o: { viewport: { width: number; height: number }; deviceScaleFactor: number; colorScheme: 'dark' | 'light' }): Promise<PwContext>
  close(): Promise<void>
}
interface PwContext {
  newPage(): Promise<PwPage>
  close(): Promise<void>
}
interface PwFrame {
  parentFrame(): PwFrame | null
  evaluate<R>(fn: () => R): Promise<R>
}
interface PwPage {
  on(event: 'console', fn: (m: { type(): string; text(): string }) => void): void
  on(event: 'pageerror', fn: (e: Error) => void): void
  exposeFunction(name: string, fn: (...args: never[]) => unknown): Promise<void>
  setContent(html: string): Promise<void>
  frames(): PwFrame[]
  screenshot(o: { path: string }): Promise<unknown>
}
interface PwChromium {
  launch(o: { headless: boolean; executablePath?: string; channel?: string }): Promise<PwBrowser>
}

/** O tema escuro do app, como a ponte recebe (surface, fg, accent... e font-sans, radius-card). */
export function devTheme(): Record<string, string> {
  const theme: Record<string, string> = {}
  for (const m of TOKENS_CSS.matchAll(/--(color-[a-z-]+|font-sans|font-mono|radius-control|radius-card):\s*([^;]+);/g)) {
    theme[m[1]!.replace(/^color-/, '')] = m[2]!.trim()
  }
  return theme
}

/** JSON que pode ir dentro de um <script> sem fechar a tag. */
const inline = (value: unknown): string => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, '')

function hostPage(o: { html: string; context: Record<string, unknown>; surface: string }): string {
  // i18n-ignore-next-line: a página que hospeda o iframe, sem texto para pessoas.
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:${o.surface}}iframe{border:0;width:100%;height:100%;display:block}</style></head><body><iframe id="f" sandbox="allow-scripts"></iframe><script>
const f = document.getElementById('f')
const html = ${inline(o.html)}
const context = ${inline(o.context)}
addEventListener('message', async (e) => {
  if (e.source !== f.contentWindow || !e.data) return
  const d = e.data
  if (d.type === 'vvpost-page-ready') {
    f.contentWindow.postMessage({ type: 'vvpost-page-html', html, context }, '*')
    return
  }
  if (d.type !== 'vvpost-page-call') return
  const r = await window.__vvpostDevCall(String(d.op), d.payload === undefined ? null : d.payload)
  f.contentWindow.postMessage(Object.assign({ type: 'vvpost-page-reply', id: d.id }, r), '*')
})
f.srcdoc = ${inline(BRIDGE)}
</script></body></html>`
}

/** Acha o playwright-core: primeiro na pasta do plugin, depois na instalação do VVPost e na pasta atual. */
export function loadPlaywright(dirs: string[]): { chromium: PwChromium } | null {
  const name = 'playwright-core'
  for (const dir of dirs) {
    try {
      return createRequire(join(dir, 'noop.js'))(name) as { chromium: PwChromium }
    } catch {
      // Não está nessa pasta: tenta a próxima.
    }
  }
  return null
}

/** Um Chromium sem janela, aberto uma vez e reaproveitado pelas rodadas do dev. */
export class DevBrowser {
  private browser: Promise<PwBrowser> | null = null
  /** O próximo navegador a tentar: um que abre mas cai ao desenhar (o Chrome da máquina sem sandbox) dá a vez ao seguinte. */
  private next = 0

  constructor(
    private readonly searchDirs: string[],
    private readonly executablePath?: string
  ) {}

  private async launch(): Promise<PwBrowser> {
    const pw = loadPlaywright(this.searchDirs)
    if (!pw) throw new Error(t('sem o playwright-core para abrir as páginas (npm i -D playwright-core na pasta do plugin)'))
    const attempts = this.attempts()
    const errors: string[] = []
    for (; this.next < attempts.length; this.next++) {
      try {
        const browser = await pw.chromium.launch({ headless: true, ...attempts[this.next] })
        this.next++
        return browser
      } catch (err) {
        errors.push((err as Error).message.split('\n')[0] ?? '')
      }
    }
    throw new Error(t('nenhum navegador abriu (use --browser <executável do Chrome ou Chromium>): {reason}', { reason: errors[0] ?? '' }))
  }

  private attempts(): { executablePath?: string; channel?: string }[] {
    return this.executablePath ? [{ executablePath: this.executablePath }] : [{}, { channel: 'chrome' }, { channel: 'msedge' }, { channel: 'chromium' }]
  }

  async render(o: RenderOptions): Promise<PageRender> {
    for (;;) {
      try {
        return await this.renderOnce(o)
      } catch (err) {
        // O navegador abriu mas caiu antes de desenhar: tenta o próximo da lista, se houver.
        const closed = /has been closed|crashed/i.test((err as Error).message)
        if (!closed || this.next >= this.attempts().length) throw err
        await this.close()
      }
    }
  }

  private async renderOnce(o: RenderOptions): Promise<PageRender> {
    const started = performance.now()
    this.browser ??= this.launch()
    let browser: PwBrowser
    try {
      browser = await this.browser
    } catch (err) {
      this.browser = null
      throw err
    }
    const theme = (o.context['theme'] ?? {}) as Record<string, string>
    const context = await browser.newContext({ viewport: { width: o.width ?? 1280, height: o.height ?? 800 }, deviceScaleFactor: 1, colorScheme: 'dark' })
    const out: PageRender = { ok: true, title: '', text: '', elements: 0, console: [], errors: [], calls: [], ms: 0 }
    let inFlight = 0
    let lastActivity = performance.now()
    try {
      const page = await context.newPage()
      page.on('console', (m) => {
        const level = m.type()
        const text = m.text().slice(0, 2_000)
        if (out.console.length < 200) out.console.push({ level, text })
        if (level === 'error') out.errors.push(text)
        lastActivity = performance.now()
      })
      page.on('pageerror', (e) => {
        out.errors.push(String(e.stack ?? e.message).slice(0, 4_000))
        lastActivity = performance.now()
      })
      await page.exposeFunction('__vvpostDevCall', async (op: string, payload: unknown) => {
        inFlight++
        const at = performance.now()
        const p = (payload ?? {}) as { method?: unknown; url?: unknown; op?: unknown }
        const record: PageCallRecord = { op, ok: false, ms: 0 }
        if (op === 'call' && typeof p.method === 'string') record.method = p.method
        if (op === 'request') {
          if (typeof p.method === 'string') record.method = p.method
          if (typeof p.url === 'string') record.url = p.url
        }
        if ((op === 'repo' || op === 'findings' || op === 'containers' || op === 'secrets') && typeof p.op === 'string') record.method = p.op
        try {
          const result = await o.call(op, payload)
          record.ok = result.ok
          if (!result.ok) {
            if (result.error.code) record.code = result.error.code
            record.message = result.error.message
          }
          return result
        } finally {
          record.ms = Math.round(performance.now() - at)
          if (out.calls.length < 200) out.calls.push(record)
          inFlight--
          lastActivity = performance.now()
        }
      })
      await page.setContent(hostPage({ html: o.html, context: o.context, surface: theme['surface'] ?? '#0b0c0f' }))
      const frame = (): PwFrame | undefined => page.frames().find((f) => f.parentFrame() !== null)
      const snapshot = async () => {
        const f = frame()
        if (!f) return null
        return f
          .evaluate(() => {
            // Roda dentro da página: o document do navegador, sem os tipos do DOM no main.
            const doc = (globalThis as unknown as { document: { title: string; body: { innerText: string; querySelectorAll(s: string): { length: number } } | null } }).document
            return { title: doc.title, text: doc.body ? doc.body.innerText : '', elements: doc.body ? doc.body.querySelectorAll('*').length : 0 }
          })
          .catch(() => null)
      }
      // A página está pronta quando parou de mudar (texto e elementos), sem chamada em andamento, por 400 ms.
      const deadline = started + (o.timeoutMs ?? 10_000)
      let previous = ''
      let stableSince = performance.now()
      let last: { title: string; text: string; elements: number } | null = null
      while (performance.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100))
        last = (await snapshot()) ?? last
        const key = last ? `${last.elements}:${last.text}` : ''
        if (key !== previous) {
          previous = key
          stableSince = performance.now()
        }
        const quiet = performance.now() - Math.max(stableSince, lastActivity)
        if (last && inFlight === 0 && quiet >= 400) break
      }
      if (last) {
        out.title = last.title
        out.text = last.text.replace(/\n{3,}/g, '\n\n').trim().slice(0, 4_000)
        out.elements = last.elements
      }
      if (inFlight > 0) out.errors.push(t('a página ainda esperava {n} chamada(s) a window.vvpost depois de {seconds} s', { n: inFlight, seconds: Math.round((o.timeoutMs ?? 10_000) / 1000) }))
      if (o.screenshot) {
        await page.screenshot({ path: o.screenshot })
        out.screenshot = o.screenshot
      }
    } finally {
      await context.close().catch(() => undefined)
    }
    out.ok = out.errors.length === 0
    out.ms = Math.round(performance.now() - started)
    return out
  }

  async close(): Promise<void> {
    const browser = this.browser
    this.browser = null
    if (browser) await (await browser.catch(() => null))?.close().catch(() => undefined)
  }
}
