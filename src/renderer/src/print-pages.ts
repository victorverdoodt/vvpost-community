// Páginas do PDF exportado para a IA conferir (export_docs { pages }): o pdf.js desenha cada página
// num canvas no tamanho dela × dpi / 72 e lê o texto com a posição. Roda na página de impressão
// (print.html), chamada pelo processo de impressão (src/main/docs/print-worker.ts).
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  expandPages,
  pageHtml,
  pageText,
  pageWithHeading,
  parsePageRanges,
  sectionPages,
  textLines,
  type OutlineEntry,
  type PdfPage,
  type PdfPagesRequest,
  type PdfPagesResult,
  type TextItem,
  type TextLine
} from '@shared/pdf-pages'

type PdfDoc = Awaited<ReturnType<typeof import('pdfjs-dist').getDocument>['promise']>
type PdfPageProxy = Awaited<ReturnType<PdfDoc['getPage']>>

export async function renderPdfPages(base64: string, request: PdfPagesRequest): Promise<PdfPagesResult> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const task = pdfjs.getDocument({ data, enableXfa: false, useWasm: false, useSystemFonts: true })
  try {
    const doc = await task.promise
    const numPages = doc.numPages
    let pages: number[]
    let section: PdfPagesResult['section']
    let missing: number[] = []
    const ranges = parsePageRanges(request.pages)
    if (ranges) ({ pages, missing } = expandPages(ranges, numPages))
    else {
      const outline = await readOutline(doc)
      section = sectionPages(outline, numPages, request.pages) ?? undefined
      if (!section) {
        // Sem sumário que bata: o título como linha do texto de alguma página.
        const all: TextLine[][] = []
        for (let n = 1; n <= numPages; n++) all.push(await linesOf(await doc.getPage(n)))
        const page = pageWithHeading(all, request.pages)
        if (page) section = { title: request.pages, from: page, to: page }
      }
      // As mensagens vão para a IA na resposta do MCP (export_docs), como o resto dela: sem tradução.
      if (!section) return { numPages, pages: [], error: `nenhuma seção "${request.pages}" no PDF`, outline: outline.map((e) => e.title).slice(0, 80) } // i18n-ignore
      pages = Array.from({ length: section.to - section.from + 1 }, (_, i) => section!.from + i)
    }
    if (!pages.length) return { numPages, pages: [], error: `o PDF tem ${numPages} página(s); nenhuma das pedidas existe` } // i18n-ignore
    const out: PdfPage[] = []
    for (const n of pages.slice(0, request.max)) out.push(await renderPage(await doc.getPage(n), n, request))
    const omitted = [...missing, ...pages.slice(request.max)]
    return { numPages, pages: out, ...(section && { section }), ...(omitted.length && { omitted }) }
  } finally {
    await task.destroy()
  }
}

async function renderPage(page: PdfPageProxy, n: number, request: PdfPagesRequest): Promise<PdfPage> {
  const base = page.getViewport({ scale: 1 })
  const out: PdfPage = { page: n, widthPt: Math.round(base.width * 10) / 10, heightPt: Math.round(base.height * 10) / 10 }
  if (request.as.includes('png')) {
    const viewport = page.getViewport({ scale: request.dpi / 72 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
    out.png = canvas.toDataURL('image/png').slice('data:image/png;base64,'.length)
    out.widthPx = canvas.width
    out.heightPx = canvas.height
  }
  if (request.as.includes('text') || request.as.includes('html')) {
    const lines = await linesOf(page)
    if (request.as.includes('text')) out.text = pageText(lines)
    if (request.as.includes('html')) out.html = pageHtml(n, base.width, base.height, lines)
  }
  page.cleanup()
  return out
}

async function linesOf(page: PdfPageProxy): Promise<TextLine[]> {
  const base = page.getViewport({ scale: 1 })
  const content = await page.getTextContent()
  const items: TextItem[] = []
  for (const item of content.items) {
    if (!('str' in item)) continue
    const [, , c, d, e, f] = item.transform as number[]
    // Coordenadas do PDF a partir da origem do viewBox (o canto de baixo da página, quase sempre 0).
    items.push({ str: item.str, x: e! - base.viewBox[0]!, y: f! - base.viewBox[1]!, size: Math.hypot(c!, d!) || item.height, width: item.width })
  }
  return textLines(items, base.height)
}

/** O sumário do PDF (os títulos que o Chromium grava ao imprimir), achatado e com a página de cada título. */
async function readOutline(doc: PdfDoc): Promise<OutlineEntry[]> {
  const out: OutlineEntry[] = []
  const walk = async (items: Awaited<ReturnType<PdfDoc['getOutline']>>, depth: number): Promise<void> => {
    for (const item of items ?? []) {
      try {
        const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest
        const ref = dest?.[0]
        if (ref) {
          const index = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as Parameters<PdfDoc['getPageIndex']>[0])
          const page = await doc.getPage(index + 1)
          const height = page.getViewport({ scale: 1 }).height
          const top = typeof dest[3] === 'number' ? (dest[3] as number) : null
          out.push({ title: item.title, page: index + 1, depth, ...(top !== null && { atTop: top >= height * 0.85 }) })
        }
      } catch {
        // Destino que não abre: o título fica de fora.
      }
      await walk(item.items, depth + 1)
    }
  }
  await walk(await doc.getOutline(), 0)
  return out
}
