// Páginas do PDF exportado para a IA conferir sem abrir o navegador (export_docs { pages }):
// a escolha das páginas (números, intervalos ou o título de uma seção) e o texto de cada página
// em linhas, com a posição, para o texto e o HTML da página. Puro: roda na página de impressão
// (src/renderer/src/print.ts, com o pdf.js) e nos testes.

/** Formatos de cada página: a imagem no tamanho da página, o texto em linhas e o HTML com a posição de cada linha. */
export type PdfPageFormat = 'png' | 'text' | 'html'

export interface PdfPagesRequest {
  /** "1-3,7", "5-" (até o fim) ou o título de uma seção do sumário do PDF. */
  pages: string
  as: PdfPageFormat[]
  /** Pontos por polegada da imagem: 72 é o tamanho da página em pontos. */
  dpi: number
  /** Teto de páginas devolvidas; o resto vai em omitted. */
  max: number
}

export interface PdfPage {
  page: number
  /** Tamanho da página em pontos (1/72 pol.), como no PDF. */
  widthPt: number
  heightPt: number
  /** PNG em base64, com widthPx × heightPx = tamanho da página × dpi / 72. */
  png?: string
  widthPx?: number
  heightPx?: number
  text?: string
  html?: string
}

export interface PdfPagesResult {
  numPages: number
  pages: PdfPage[]
  section?: { title: string; from: number; to: number }
  omitted?: number[]
  error?: string
  /** Com a seção não achada: os títulos do sumário do PDF, para a IA escolher. */
  outline?: string[]
}

export interface OutlineEntry {
  title: string
  page: number
  depth: number
  /** O título abre a página (fica no alto dela): a seção anterior acaba na página antes. */
  atTop?: boolean
}

export interface TextLine {
  /** Canto superior esquerdo da linha, em pontos a partir do topo da página. */
  x: number
  top: number
  size: number
  text: string
}

/** Item de texto do pdf.js já em pontos: x e y da linha de base (y a partir de baixo) e a altura da fonte. */
export interface TextItem {
  str: string
  x: number
  y: number
  size: number
  width: number
}

/** Números e intervalos ("1-3, 7", "5-"), ou null quando é o título de uma seção. */
export function parsePageRanges(spec: string): [number, number | null][] | null {
  const parts = spec.split(',').map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return null
  const out: [number, number | null][] = []
  for (const part of parts) {
    const m = /^(\d+)\s*(?:(-)\s*(\d+)?)?$/.exec(part)
    if (!m) return null
    const from = Number(m[1])
    out.push([from, m[2] ? (m[3] ? Number(m[3]) : null) : from])
  }
  return out
}

/** As páginas dos intervalos, na ordem pedida e sem repetir; as que não existem vão em missing. */
export function expandPages(ranges: [number, number | null][], numPages: number): { pages: number[]; missing: number[] } {
  const pages: number[] = []
  const missing: number[] = []
  for (const [from, to] of ranges) {
    const end = to ?? numPages
    const step = end >= from ? 1 : -1
    for (let n = from; step > 0 ? n <= end : n >= end; n += step) {
      if (n < 1 || n > numPages) {
        if (!missing.includes(n)) missing.push(n)
      } else if (!pages.includes(n)) pages.push(n)
    }
  }
  return { pages, missing }
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^[\d.\s]+(?=\p{L})/u, '')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * As páginas de uma seção pelo sumário do PDF: do título até a página do próximo título do mesmo
 * nível ou acima (a página antes dela, quando esse título abre a página). Título exato primeiro,
 * depois o que contém o pedido.
 */
export function sectionPages(outline: OutlineEntry[], numPages: number, query: string): { title: string; from: number; to: number } | null {
  const q = normalize(query)
  if (!q) return null
  let i = outline.findIndex((e) => normalize(e.title) === q)
  if (i < 0) i = outline.findIndex((e) => normalize(e.title).includes(q))
  if (i < 0) return null
  const entry = outline[i]!
  const next = outline.slice(i + 1).find((e) => e.depth <= entry.depth && e.page > entry.page)
  const to = next ? Math.max(entry.page, next.atTop === false ? next.page : next.page - 1) : numPages
  return { title: entry.title, from: entry.page, to: Math.min(to, numPages) }
}

/** Página cujo texto tem uma linha igual ao título (ou que começa por ele): o PDF sem sumário. */
export function pageWithHeading(pagesLines: TextLine[][], query: string): number | null {
  const q = normalize(query)
  if (!q) return null
  for (const exact of [true, false]) {
    for (let i = 0; i < pagesLines.length; i++) {
      if (pagesLines[i]!.some((l) => (exact ? normalize(l.text) === q : normalize(l.text).startsWith(q)))) return i + 1
    }
  }
  return null
}

/**
 * Junta os itens de texto em linhas (mesma linha de base, com tolerância de um terço da fonte),
 * de cima para baixo e da esquerda para a direita, com espaço onde há vão entre os itens.
 */
export function textLines(items: TextItem[], pageHeight: number): TextLine[] {
  const sorted = items.filter((i) => i.str.length > 0).sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { y: number; size: number; items: TextItem[] }[] = []
  for (const item of sorted) {
    const line = lines.find((l) => Math.abs(l.y - item.y) <= Math.max(1, Math.min(l.size, item.size) / 3))
    if (line) {
      line.items.push(item)
      line.size = Math.max(line.size, item.size)
    } else lines.push({ y: item.y, size: item.size, items: [item] })
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((l) => {
      const parts = l.items.sort((a, b) => a.x - b.x)
      let text = ''
      let end = -Infinity
      for (const p of parts) {
        const gap = p.x - end
        if (text && gap > p.size * 0.15 && !/\s$/.test(text) && !/^\s/.test(p.str)) text += ' '
        text += p.str
        end = p.x + p.width
      }
      const x = parts[0]!.x
      return { x: round(x), top: round(pageHeight - l.y - l.size), size: round(l.size), text: text.replace(/\s+/g, ' ').trim() }
    })
    .filter((l) => l.text)
}

const round = (n: number) => Math.round(n * 10) / 10

/** O texto da página, uma linha por linha do PDF. */
export function pageText(lines: TextLine[]): string {
  return lines.map((l) => l.text).join('\n')
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * A página em HTML no tamanho dela, em pontos: cada linha no lugar e no tamanho de fonte do PDF.
 * Mostra o que o texto não mostra: o que ficou no rodapé, o que encostou na margem, o título sozinho no pé da página.
 */
export function pageHtml(page: number, widthPt: number, heightPt: number, lines: TextLine[]): string {
  const body = lines.map((l) => `<p style="left:${l.x}pt;top:${l.top}pt;font-size:${l.size}pt">${escapeHtml(l.text)}</p>`).join('')
  return `<section data-page="${page}" style="position:relative;width:${round(widthPt)}pt;height:${round(heightPt)}pt"><style>section>p{position:absolute;margin:0;white-space:pre}</style>${body}</section>`
}
