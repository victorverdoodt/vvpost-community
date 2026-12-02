// export_docs { pages }: a IA confere o PDF exportado página a página, sem abrir o navegador nem
// tirar print da janela. O mesmo processo que imprime desenha as páginas pedidas pelo pdf.js
// (src/renderer/src/print-pages.ts), no tamanho da página do PDF, e elas voltam como imagem do MCP.
import type { PdfPageFormat, PdfPagesRequest, PdfPagesResult } from '@shared/pdf-pages'
import { TOOL_IMAGES, ToolError, type ToolImage } from './tools'

const FORMATS: readonly PdfPageFormat[] = ['png', 'text', 'html']
/** Páginas por chamada: com imagem, poucas (cada uma pesa no contexto); só texto ou HTML, mais. */
const MAX_IMAGE_PAGES = 8
const MAX_TEXT_PAGES = 40
/** As imagens de uma resposta, somadas (base64). */
const MAX_IMAGE_CHARS = 8 * 1024 * 1024
export const DEFAULT_DPI = 96

/** O pedido de páginas dos argumentos, ou undefined sem pages. */
export function pdfViewRequest(args: Record<string, unknown>): PdfPagesRequest | undefined {
  const pages = typeof args['pages'] === 'string' ? args['pages'].trim() : ''
  if (!pages) {
    if (args['as'] !== undefined || args['dpi'] !== undefined) throw new ToolError('as e dpi valem com pages', { code: 'INVALID_ARGS', hint: 'pages: "1-3,7" ou o título de uma seção' })
    return undefined
  }
  if (args['format'] === 'md' || args['format'] === 'site') throw new ToolError('pages confere o PDF: use com format "pdf"', { code: 'INVALID_ARGS' })
  const given = Array.isArray(args['as']) ? (args['as'] as unknown[]) : args['as'] === undefined ? ['png'] : [args['as']]
  const as = FORMATS.filter((f) => given.includes(f))
  if (!as.length || given.some((f) => !FORMATS.includes(f as PdfPageFormat))) throw new ToolError('as: png, text e/ou html', { code: 'INVALID_ARGS' })
  const dpi = typeof args['dpi'] === 'number' ? Math.round(args['dpi']) : DEFAULT_DPI
  return { pages, as, dpi, max: as.includes('png') ? MAX_IMAGE_PAGES : MAX_TEXT_PAGES }
}

/** O resultado das páginas para a resposta: o JSON (tamanho, texto, HTML) e as imagens à parte, na ordem das páginas. */
export function pdfViewPayload(result: PdfPagesResult | undefined): { view: Record<string, unknown>; images: ToolImage[] } {
  if (!result) return { view: { error: 'as páginas não voltaram da impressão' }, images: [] }
  const images: ToolImage[] = []
  const omitted = [...(result.omitted ?? [])]
  let chars = 0
  const pages: Record<string, unknown>[] = []
  for (const p of result.pages) {
    const { png, ...rest } = p
    if (png) {
      if (chars + png.length > MAX_IMAGE_CHARS) {
        omitted.push(p.page)
        continue
      }
      chars += png.length
      images.push({ data: png, mimeType: 'image/png' })
      pages.push({ ...rest, image: images.length })
    } else pages.push(rest)
  }
  const view: Record<string, unknown> = {
    numPages: result.numPages,
    ...(result.section && { section: result.section }),
    pages,
    ...(omitted.length && { omitted, hint: 'peça as páginas que faltaram em outra chamada (pages com os números)' }),
    ...(result.error && { error: result.error }),
    ...(result.outline && { outline: result.outline })
  }
  return { view, images }
}

/** Junta a view e as imagens ao resultado do export_docs. */
export function withPdfView<T extends object>(payload: T, view: PdfPagesResult | undefined): T {
  const { view: json, images } = pdfViewPayload(view)
  return Object.assign({ ...payload, view: json }, images.length ? { [TOOL_IMAGES]: images } : {})
}
