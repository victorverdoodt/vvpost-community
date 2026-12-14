import { widgetTitle } from '@vvpost/core/docs/widgets'
import { t } from '../../i18n'
import { appColorScheme, pageTheme } from './app-theme'

/** A altura que o bloco pode pedir: nem some, nem empurra a página inteira para baixo. */
export const WIDGET_MIN_HEIGHT = 48
export const WIDGET_MAX_HEIGHT = 1600
const WIDGET_START_HEIGHT = 160

export const clampWidgetHeight = (h: unknown): number | null =>
  typeof h === 'number' && Number.isFinite(h) ? Math.round(Math.min(WIDGET_MAX_HEIGHT, Math.max(WIDGET_MIN_HEIGHT, h))) : null

/**
 * Troca cada bloco ```widget já em HTML (pre > code.language-widget) por um iframe `docs-widget.html`: sandbox só com
 * allow-scripts (origem opaca, sem o app, o preload, o Node, cookies ou storage) e CSP sem rede. O HTML do bloco vai por
 * postMessage quando a página-host avisa que está pronta; de volta, só a altura. Devolve a limpeza (os ouvintes).
 */
export function mountWidgets(root: HTMLElement): () => void {
  const frames = new Map<Window, { frame: HTMLIFrameElement; html: string }>()
  let n = 0
  for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-widget')) {
    const pre = code.parentElement!
    const html = code.textContent ?? ''
    const title = widgetTitle(html) ?? t('Bloco interativo {n}', { n: ++n })
    const figure = document.createElement('figure')
    figure.className = 'widget-block'
    if (pre.dataset.line) figure.dataset.line = pre.dataset.line
    const frame = document.createElement('iframe')
    frame.title = title
    frame.src = './docs-widget.html'
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.referrerPolicy = 'no-referrer'
    frame.loading = 'lazy'
    frame.style.height = `${WIDGET_START_HEIGHT}px`
    figure.append(frame)
    pre.replaceWith(figure)
    // O contentWindow só existe com o iframe no documento.
    if (frame.contentWindow) frames.set(frame.contentWindow, { frame, html })
  }
  if (!frames.size) return () => {}
  const onMessage = (e: MessageEvent) => {
    const entry = frames.get(e.source as Window)
    if (!entry) return
    const { frame, html } = entry
    const data = e.data as { type?: string; height?: unknown } | null
    if (data?.type === 'vvpost-widget-ready') {
      frame.contentWindow?.postMessage({ type: 'vvpost-widget-html', html, theme: pageTheme(), colorScheme: appColorScheme() }, '*')
    } else if (data?.type === 'vvpost-widget-size') {
      const h = clampWidgetHeight(data.height)
      if (h !== null) frame.style.height = `${h}px`
    }
  }
  window.addEventListener('message', onMessage)
  return () => window.removeEventListener('message', onMessage)
}
