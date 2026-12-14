// Página de impressão do PDF fora da janela do app (export_docs do MCP, `vvpost docs --pdf`):
// o mesmo marked + DOMPurify + Mermaid da tela, sem React e sem a ponte do preload. O processo
// de impressão (src/main/docs/print-worker.ts) chama window.vvpostPrintHtml(markdown).
import { markdownToPrintHtml, renderMermaid } from './design-system/content/Markdown'
import type { PdfPagesRequest, PdfPagesResult } from '@shared/pdf-pages'
import type { DesignMarkup } from '@vvpost/core/docs/design-markdown'

declare global {
  interface Window {
    /** Com markup: o documento com design (Página paginada e PDF pelo design do modelo). */
    vvpostPrintHtml(markdown: string, mermaidInit?: string, markup?: DesignMarkup): Promise<string>
    /** Os diagramas do "Enviar para…" fora do app (vvpost docs export): SVG no tema claro; o que falhar fica de fora. */
    vvpostRenderDiagrams(list: { id: string; source: string }[]): Promise<{ id: string; svg: string }[]>
    /** Páginas do PDF exportado como imagem, texto ou HTML (export_docs { pages }), pelo pdf.js. */
    vvpostPdfPages(base64: string, request: PdfPagesRequest): Promise<PdfPagesResult>
  }
}

// Sem preload aqui: os ícones de plugins não entram, só o pacote vv do próprio app.
const w = window as unknown as { vvpost?: unknown }
w.vvpost ??= { diagramCatalog: async () => ({ ok: false }) }

window.vvpostPrintHtml = (markdown, mermaidInit, markup) => markdownToPrintHtml(markdown, mermaidInit, markup)
window.vvpostRenderDiagrams = async (list) => {
  const out: { id: string; svg: string }[] = []
  for (const d of list) {
    const r = await renderMermaid(/^\s*%%\{init/.test(d.source) ? d.source : `%%{init: {"theme": "default"}}%%\n${d.source}`)
    if ('svg' in r) out.push({ id: d.id, svg: r.svg })
  }
  return out
}
// Só quando a IA pede as páginas: o pdf.js não pesa na impressão.
window.vvpostPdfPages = async (base64, request) => (await import('./print-pages')).renderPdfPages(base64, request)
document.title = 'ready'
