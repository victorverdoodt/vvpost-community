// Puro (sem DOM), para os testes de unidade. O SVG do Mermaid vira um arquivo que abre sozinho.

export type DiagramFormat = 'svg' | 'png'

export interface ExportOptions {
  format: DiagramFormat
  /** Cor de fundo (#rrggbb) ou null para transparente. */
  background: string | null
  /** Escala do PNG (1 = tamanho natural do diagrama). */
  scale: number
}

/** Maior lado do PNG, para um diagrama enorme em escala 3 não estourar o canvas. */
export const PNG_MAX_SIDE = 8000

const HEX = /^#[0-9a-f]{6}$/i

/** Tamanho natural (o max-width que o Mermaid põe, senão o viewBox) e o viewBox do SVG. */
export function svgGeometry(svg: string): { width: number; height: number; box: [number, number, number, number] } | null {
  const open = /<svg\b[^>]*>/i.exec(svg)?.[0]
  if (!open) return null
  const box = (/viewBox="([^"]+)"/i.exec(open)?.[1] ?? '').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || box.some((n) => !Number.isFinite(n)) || !(box[2]! > 0) || !(box[3]! > 0)) return null
  const max = Number(/max-width:\s*([\d.]+)px/i.exec(open)?.[1])
  const width = max > 0 ? max : box[2]!
  return { width, height: (box[3]! * width) / box[2]!, box: box as [number, number, number, number] }
}

/**
 * SVG como arquivo: largura e altura fixas (no app ele é width="100%" com max-width, e sozinho
 * esticaria até a janela), o xmlns, e o fundo pedido num retângulo por baixo de tudo.
 */
export function standaloneSvg(svg: string, background: string | null): string {
  const geo = svgGeometry(svg)
  const open = /<svg\b[^>]*>/i.exec(svg)?.[0]
  if (!geo || !open) return svg
  const w = Math.round(geo.width)
  const h = Math.round(geo.height)
  let root = open
    .replace(/\swidth="[^"]*"/i, '')
    .replace(/\sheight="[^"]*"/i, '')
    .replace(/max-width:\s*[\d.]+px;?\s*/i, '')
    .replace(/\sstyle="\s*"/i, '')
  if (!/\sxmlns="/.test(root)) root = root.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  root = root.replace(/^<svg\b/i, `<svg width="${w}" height="${h}"`)
  const [x, y, bw, bh] = geo.box
  const fill = background && HEX.test(background) ? `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" fill="${background}"/>` : ''
  // Tags vazias do HTML que o Mermaid deixa nos rótulos (<br>): no arquivo .svg (XML) precisam fechar.
  const body = svg
    .slice(open.length)
    .replace(/<(br|hr|img|wbr)\b([^>]*?)\s*\/?>/gi, '<$1$2/>')
    .replace(/&nbsp;/g, '&#160;')
  return `${root}${fill}${body}`
}

/** Tamanho do PNG em pixels: o natural na escala pedida, sem passar de PNG_MAX_SIDE. */
export function pngSize(svg: string, scale: number): { width: number; height: number } | null {
  const geo = svgGeometry(svg)
  if (!geo) return null
  const fit = Math.min(scale, PNG_MAX_SIDE / geo.width, PNG_MAX_SIDE / geo.height)
  return { width: Math.max(1, Math.round(geo.width * fit)), height: Math.max(1, Math.round(geo.height * fit)) }
}

/** Nome do arquivo pelo rótulo do diagrama ("docs/arquitetura.md, linha 7" → arquitetura-linha-7.svg). */
export function exportFileName(label: string, format: DiagramFormat): string {
  const base = (label.split('/').pop() ?? label)
    .replace(/\.(md|mmd)\b/gi, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 80)
  return `${base || 'diagrama'}.${format}`
}
