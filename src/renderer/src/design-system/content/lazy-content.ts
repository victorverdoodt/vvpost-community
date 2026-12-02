// Puro (sem DOM), para os testes de unidade. O lado do DOM está em lazy-diagrams.ts.

/** SVGs de diagrama guardados por fonte; o resto é desenhado de novo quando volta. */
export const DIAGRAM_CACHE_LIMIT = 120

/** Cache com limite, do mais antigo para o mais novo; get renova o lugar. */
export class LruCache<K, V> {
  private readonly map = new Map<K, V>()
  constructor(private readonly limit: number) {}
  get(key: K): V | undefined {
    const value = this.map.get(key)
    if (value === undefined) return undefined
    this.map.delete(key)
    this.map.set(key, value)
    return value
  }
  set(key: K, value: V): void {
    this.map.delete(key)
    this.map.set(key, value)
    while (this.map.size > this.limit) this.map.delete(this.map.keys().next().value as K)
  }
  delete(key: K): void {
    this.map.delete(key)
  }
  clear(): void {
    this.map.clear()
  }
  get size(): number {
    return this.map.size
  }
}

/**
 * Envolve cada tabela de primeiro nível do HTML num `div.md-table` com um `div.md-table-scroll` dentro:
 * o content-visibility (que poupa o estilo e o layout das tabelas fora da tela) não vale numa caixa
 * display: table, e a rolagem lateral da tabela larga fica na caixa de dentro. Na mesma caixa, o
 * Chromium recortava a tabela no pedaço pintado ao abrir e rolar para o lado não mostrava o resto.
 */
export function wrapTables(html: string): string {
  let depth = 0
  return html.replace(/<table\b[^>]*>|<\/table\s*>/gi, (tag) => {
    if (tag[1] === '/') {
      depth = Math.max(0, depth - 1)
      // i18n-ignore-next-line: HTML/código gerado, não é texto de interface
      return depth === 0 ? `${tag}</div></div>` : tag
    }
    depth++
    // i18n-ignore-next-line: HTML/código gerado, não é texto de interface
    return depth === 1 ? `<div class="md-table"><div class="md-table-scroll">${tag}` : tag
  })
}

/*
 * Altura reservada para o que chega depois (diagramas e imagens): o lugar já nasce com a altura que o
 * conteúdo vai ter, ou perto dela, e a rolagem não pula quando ele aparece. A altura certa vem do
 * desenho anterior do mesmo conteúdo (memorizada por fonte); sem ela, uma estimativa pelo texto.
 */

/** Tamanho natural de um SVG do Mermaid: o viewBox e, quando houver, o max-width do style. */
export interface SvgBox {
  width: number
  height: number
}

/** O tamanho que o SVG declara (viewBox; o max-width do Mermaid limita a largura). */
export function svgBox(svg: string): SvgBox | null {
  const open = /<svg\b[^>]*>/i.exec(svg)?.[0]
  if (!open) return null
  const [, , w = 0, h = 0] = (/viewBox="([^"]+)"/i.exec(open)?.[1] ?? '').trim().split(/[\s,]+/).map(Number)
  if (!(w > 0) || !(h > 0)) return null
  const max = Number(/max-width:\s*([\d.]+)px/i.exec(open)?.[1])
  return max > 0 ? { width: max, height: (h * max) / w } : { width: w, height: h }
}

/** Altura do SVG numa caixa desta largura (max-width: 100%, height: auto). */
export function svgHeightAt(box: SvgBox, width: number): number {
  const shown = width > 0 ? Math.min(width, box.width) : box.width
  return (shown * box.height) / box.width
}

/** Altura medida de um conteúdo já mostrado, na largura em que foi medido, e o tamanho natural dele. */
export interface MeasuredSize {
  width: number
  height: number
  box?: SvgBox
}

/**
 * Altura prevista para mostrar de novo um conteúdo nesta largura: a medida, se a largura é a mesma;
 * com outra largura, o SVG reescalado mais o que ficou em volta dele (botão, margem).
 */
export function predictHeight(size: MeasuredSize, width: number): number {
  if (Math.abs(size.width - width) < 1 || !size.box) return size.height
  const around = Math.max(0, size.height - svgHeightAt(size.box, size.width))
  return svgHeightAt(size.box, width) + around
}

const MIN_DIAGRAM_PX = 40
const MAX_DIAGRAM_PX = 1200

/**
 * Estimativa da altura de um diagrama Mermaid ainda nunca desenhado, pelo texto: o número de passos,
 * o sentido e a largura da coluna (um fluxo da esquerda para a direita maior que a coluna encolhe
 * junto). Não acerta o pixel; põe o lugar na ordem de grandeza certa (o lugar fixo de 8rem fazia a
 * página crescer ou encolher centenas de pixels a cada diagrama desenhado). Medidas do Mermaid 11.
 */
export function estimateDiagramHeight(source: string, width: number): number {
  const lines = source
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('%%'))
  const head = (lines[0] ?? '').toLowerCase()
  const body = lines.slice(1)
  let px: number
  if (head.startsWith('sequencediagram')) {
    // Caixas dos participantes em cima e embaixo, e uma faixa por mensagem, nota ou bloco.
    const steps = body.filter((l) => /->>|-->>|-\)|--\)|-x|--x|->|-->|^note\b|^(loop|alt|else|opt|par|and|rect|critical|break)\b/i.test(l)).length
    px = 220 + 50 * steps
  } else if (/^(flowchart|graph)\b/.test(head)) {
    const edges = body.filter((l) => /--|==|-\.|~~~/.test(l)).length || body.length
    if (/\b(lr|rl)\b/.test(head)) {
      // Uma faixa de ~70px de altura, ~180px por nó de largura: encolhe para caber na coluna.
      const natural = 180 * (edges + 1)
      px = 70 * (width > 0 ? Math.min(1, width / natural) : 1)
    } else {
      px = 60 + 88 * edges
    }
  } else if (/^(classdiagram|erdiagram|c4\w*|statediagram|architecture)/.test(head)) {
    px = 90 + 34 * body.length
  } else {
    px = 80 + 28 * body.length
  }
  return Math.round(Math.min(MAX_DIAGRAM_PX, Math.max(MIN_DIAGRAM_PX, px)))
}

/** Altura reservada a uma tabela fora da tela pelo número de linhas (cada uma ~1,75rem no CSS). */
export function tableReserve(rows: number): string {
  // i18n-ignore-next-line: valor de CSS, não é texto de interface
  return `calc(${Math.max(1, rows)} * 1.75rem + 2px)`
}
