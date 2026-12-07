/**
 * Diagrama mais alto que uma página no PDF: um SVG é um bloco só para o Chrome, que não o divide
 * entre páginas. Antes, ele ia inteiro para a página seguinte (a anterior ficava em branco) e o que
 * passava do fim da página era cortado. Aqui o mesmo SVG vira várias "janelas" (o viewBox de cada uma
 * mostra uma faixa da altura), cada uma da altura de uma página no máximo, e o corte entre duas
 * janelas cai no vão entre os blocos do diagrama (nós, grupos, textos), não no meio de um deles.
 */

/** Altura sobre largura de uma janela: a página A4 em retrato, com as margens, dá ~1,4. */
export const SLICE_MAX_RATIO = 1.3

export interface SliceOptions {
  maxRatio?: number
  /** As faixas ocupadas (y de cima e de baixo, nas coordenadas do viewBox), para o corte não passar por elas. */
  blocks?: [number, number][]
}

export function viewBoxOf(svg: string): [number, number, number, number] | null {
  const m = /<svg\b[^>]*\bviewBox="([^"]+)"/.exec(svg)
  const parts = m?.[1]?.trim().split(/[\s,]+/).map(Number)
  if (!parts || parts.length !== 4 || parts.some((n) => !Number.isFinite(n)) || parts[2]! <= 0 || parts[3]! <= 0) return null
  return parts as [number, number, number, number]
}

/** Onde cortar: as alturas (no viewBox) entre as janelas, cada janela no máximo `max` de altura. */
export function slicePoints(top: number, height: number, max: number, blocks: [number, number][] = []): number[] {
  const bottom = top + height
  const cuts: number[] = []
  let start = top
  while (bottom - start > max) {
    const limit = start + max
    // O ponto mais baixo até o limite que não cai dentro de um bloco; sem vão, corta no limite.
    let cut = limit
    for (let guard = 0; guard < blocks.length + 1; guard++) {
      const inside = blocks.find(([a, b]) => a < cut && cut < b)
      if (!inside) break
      cut = inside[0]
    }
    // Um bloco maior que a janela inteira: corta no limite, senão não sai do lugar.
    if (cut <= start + max * 0.25) cut = limit
    cuts.push(cut)
    start = cut
  }
  return cuts
}

/**
 * As janelas do SVG (o próprio SVG se ele cabe numa). Cada uma é o SVG com outro viewBox e sem
 * altura fixa: com a largura da página, a altura sai proporcional à faixa.
 */
export function sliceTallSvg(svg: string, options: SliceOptions = {}): string[] {
  const box = viewBoxOf(svg)
  if (!box) return [svg]
  const [x, y, w, h] = box
  const max = w * (options.maxRatio ?? SLICE_MAX_RATIO)
  if (h <= max) return [svg]
  const cuts = slicePoints(y, h, max, options.blocks)
  const edges = [y, ...cuts, y + h]
  return edges.slice(0, -1).map((top, i) => {
    const band = edges[i + 1]! - top
    return svg.replace(/<svg\b[^>]*>/, (tag) =>
      tag
        .replace(/\sviewBox="[^"]*"/, ` viewBox="${x} ${top} ${w} ${band}"`)
        .replace(/\sheight="[^"]*"/, '')
        .replace(/\spreserveAspectRatio="[^"]*"/, '')
        .replace(/^<svg\b/, `<svg preserveAspectRatio="xMidYMin meet" data-slice="${i + 1}/${edges.length - 1}"`)
    )
  })
}
