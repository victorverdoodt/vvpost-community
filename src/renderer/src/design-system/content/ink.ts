// Puro (sem DOM), para os testes de unidade. A caneta do editor de diagramas está em DiagramStudio.
//
// A camada de desenho de um diagrama: os traços feitos com a caneta por cima da prévia. Ela vive no
// próprio código, numa linha de comentário que o Mermaid ignora (`%% vvpost-desenho [...]`), em
// coordenadas do SVG do diagrama: anda junto com o diagrama (bloco do Markdown ou .mmd, Git, PDF,
// imagem exportada) e o renderMermaid desenha os traços por cima em todo lugar.

/** Começo da linha da camada. Não é `%% vvpost:` de propósito: essas são as anotações do lint de arquitetura. */
export const INK_MARK = '%% vvpost-desenho '

export interface Stroke {
  /** Cor, #rrggbb. */
  c: string
  /** Espessura, em unidades do SVG. */
  w: number
  /** Pontos x,y em sequência, arredondados. */
  p: number[]
  /** Marca-texto: traço largo e translúcido. */
  h?: 1
}

const HEX = /^#[0-9a-f]{6}$/i
const MAX_STROKES = 2000

function valid(s: unknown): s is Stroke {
  const v = s as Stroke
  return (
    !!v &&
    typeof v === 'object' &&
    typeof v.c === 'string' &&
    HEX.test(v.c) &&
    typeof v.w === 'number' &&
    v.w > 0 &&
    v.w <= 200 &&
    Array.isArray(v.p) &&
    v.p.length >= 2 &&
    v.p.length % 2 === 0 &&
    v.p.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

/** O código sem a linha da camada e os traços dela (linha estragada: sem traços, e a linha sai). */
export function splitInk(code: string): { code: string; strokes: Stroke[] } {
  const lines = code.split('\n')
  const i = lines.findIndex((l) => l.trimStart().startsWith(INK_MARK))
  if (i < 0) return { code, strokes: [] }
  let strokes: Stroke[] = []
  try {
    const parsed: unknown = JSON.parse(lines[i]!.trimStart().slice(INK_MARK.length))
    if (Array.isArray(parsed)) strokes = parsed.filter(valid).slice(0, MAX_STROKES)
  } catch {
    // Linha editada à mão e quebrada: o diagrama segue sem a camada.
  }
  return { code: lines.filter((_, j) => j !== i).join('\n'), strokes }
}

/** O código com a camada nova no fim (sem traços, sem a linha). */
export function joinInk(code: string, strokes: Stroke[]): string {
  const base = splitInk(code).code.replace(/\s+$/, '')
  if (!strokes.length) return base
  return `${base}\n${INK_MARK}${JSON.stringify(strokes)}`
}

/** Tira pontos quase alinhados (Douglas-Peucker): o traço fica leve no código sem mudar de forma. */
export function simplify(points: number[], tolerance = 0.8): number[] {
  const n = points.length / 2
  if (n <= 2) return points.map(Math.round)
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack: [number, number][] = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    const ax = points[a * 2]!
    const ay = points[a * 2 + 1]!
    const bx = points[b * 2]!
    const by = points[b * 2 + 1]!
    const len = Math.hypot(bx - ax, by - ay) || 1
    let far = -1
    let dist = tolerance
    for (let i = a + 1; i < b; i++) {
      const px = points[i * 2]!
      const py = points[i * 2 + 1]!
      const d = len === 1 && bx === ax && by === ay ? Math.hypot(px - ax, py - ay) : Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len
      if (d > dist) {
        dist = d
        far = i
      }
    }
    if (far >= 0) {
      keep[far] = 1
      stack.push([a, far], [far, b])
    }
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(Math.round(points[i * 2]!), Math.round(points[i * 2 + 1]!))
  return out
}

/** O `d` de um traço: um ponto só vira um pinguinho. */
export function strokePath(p: number[]): string {
  if (p.length === 2) return `M${p[0]} ${p[1]}h0.01`
  let d = `M${p[0]} ${p[1]}`
  for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`
  return d
}

/** Os traços como um grupo de SVG (data-i: o índice, para a borracha achar o traço). */
export function inkGroup(strokes: Stroke[]): string {
  const paths = strokes
    .map(
      (s, i) =>
        `<path data-i="${i}" d="${strokePath(s.p)}" stroke="${s.c}" stroke-width="${s.h ? s.w * 4 : s.w}"${s.h ? ' stroke-opacity="0.35"' : ''}/>`
    )
    .join('')
  // i18n-ignore-next-line: SVG gerado, não é texto de interface
  return `<g class="vv-desenho" fill="none" stroke-linecap="round" stroke-linejoin="round">${paths}</g>`
}

/** O SVG do Mermaid com a camada por cima de tudo e o viewBox aumentado se um traço passou da borda. */
export function addInk(svg: string, strokes: Stroke[]): string {
  if (!strokes.length) return svg
  const end = svg.lastIndexOf('</svg>')
  if (end < 0) return svg
  let out = `${svg.slice(0, end)}${inkGroup(strokes)}${svg.slice(end)}`
  const box = /viewBox="([^"]+)"/.exec(out)
  const vb = box?.[1]!.trim().split(/[\s,]+/).map(Number)
  if (box && vb && vb.length === 4 && vb.every(Number.isFinite)) {
    let [x, y, w, h] = vb as [number, number, number, number]
    let x2 = x + w
    let y2 = y + h
    for (const s of strokes) {
      const r = (s.h ? s.w * 4 : s.w) / 2 + 2
      for (let i = 0; i < s.p.length; i += 2) {
        x = Math.min(x, s.p[i]! - r)
        y = Math.min(y, s.p[i + 1]! - r)
        x2 = Math.max(x2, s.p[i]! + r)
        y2 = Math.max(y2, s.p[i + 1]! + r)
      }
    }
    const nw = x2 - x
    const next = `${x} ${y} ${nw} ${y2 - y}`
    if (next !== vb.join(' ')) {
      out = out.replace(box[0], `viewBox="${next}"`)
      const max = /max-width:\s*([\d.]+)px/.exec(out.slice(0, out.indexOf('>')))
      if (max) out = out.replace(max[0], `max-width: ${(Number(max[1]) * nw) / vb[2]!}px`)
    }
  }
  return out
}
