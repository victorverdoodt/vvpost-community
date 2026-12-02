/**
 * Arruma as relações de um diagrama C4 já desenhado pelo Mermaid (o lado puro está em c4-geometry.ts):
 * as linhas passam por trás das caixas e contornam as que não são delas, cada rótulo vai para um
 * trecho livre da própria linha e ganha uma plaquinha de fundo, para nenhuma linha cruzar o texto.
 * No tema escuro, o cinza fixo do C4 (#444) some no fundo: linhas e rótulos ficam claros.
 */
import { routeRelations, LABEL_PAD, type Box, type Pt, type RelInput } from './c4-geometry'

const SVG_NS = 'http://www.w3.org/2000/svg'
const C4_GRAY = '#444444'

/** Cores do tema escuro para o que o C4 pinta de #444 (só o padrão; UpdateRelStyle fica como está). */
// i18n-ignore-next-line: cores do SVG, não é texto de interface
const DARK = { line: '#8b95a5', text: '#c3cad6', boundary: '#5d6575', boundaryText: '#9aa3b2' }

/** Matriz do elemento até o sistema do SVG, pelos transforms dos ancestrais (sem depender do viewport). */
function toRoot(el: Element, svg: SVGSVGElement): DOMMatrix {
  let m = new DOMMatrix()
  for (let n: Element | null = el; n && n !== svg; n = n.parentElement) {
    const t = (n as SVGGraphicsElement).transform?.baseVal.consolidate()
    if (t) m = DOMMatrix.fromMatrix(t.matrix).multiply(m)
  }
  return m
}

function boxOf(el: SVGGraphicsElement, svg: SVGSVGElement): Box {
  const b = el.getBBox()
  const m = toRoot(el, svg)
  const pts = [
    new DOMPoint(b.x, b.y),
    new DOMPoint(b.x + b.width, b.y),
    new DOMPoint(b.x, b.y + b.height),
    new DOMPoint(b.x + b.width, b.y + b.height)
  ].map((p) => p.matrixTransform(m))
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}

/** Pontas de uma linha do C4: <line> ou <path d="M x,y Q cx,cy x,y">. */
function endsOf(el: Element): { from: Pt; to: Pt } | null {
  if (el.tagName === 'line') {
    const n = (a: string) => Number(el.getAttribute(a))
    return { from: { x: n('x1'), y: n('y1') }, to: { x: n('x2'), y: n('y2') } }
  }
  const nums = (el.getAttribute('d') ?? '').match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi)?.map(Number) ?? []
  if (nums.length < 4) return null
  return { from: { x: nums[0]!, y: nums[1]! }, to: { x: nums[nums.length - 2]!, y: nums[nums.length - 1]! } }
}

/** A caixa cuja borda está nesse ponto (a mais próxima, até 12 px), ou -1. */
function boxAt(p: Pt, boxes: Box[]): number {
  let best = -1
  let bestDist = 12
  boxes.forEach((b, i) => {
    const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.w))
    const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.h))
    const d = Math.hypot(dx, dy)
    if (d <= bestDist) {
      best = i
      bestDist = d
    }
  })
  return best
}

const isLine = (el: Element) => el.tagName === 'line' || (el.tagName === 'path' && el.hasAttribute('marker-end'))

/** Arruma o SVG de um diagrama C4 no lugar. Precisa estar no documento (mede textos e caixas). */
export function untangleC4(svg: SVGSVGElement, theme: 'dark' | 'light'): void {
  if (svg.getAttribute('aria-roledescription') !== 'c4') return
  const shapes = [...svg.querySelectorAll<SVGGElement>('g.c4-shape')]
  const boxes = shapes.map((s) => boxOf(s, svg))
  // Títulos das fronteiras (o retângulo tracejado): rótulo não fica em cima deles.
  const boundaries = [...svg.children].filter(
    (g) => g.tagName === 'g' && g.querySelector(':scope > rect[stroke-dasharray]')
  ) as SVGGElement[]
  const titles = boundaries.flatMap((g) => [...g.querySelectorAll<SVGTextElement>(':scope > text')].map((t) => boxOf(t, svg)))

  const groups = [...svg.children].filter((g) => g.tagName === 'g' && [...g.children].some(isLine)) as SVGGElement[]
  const rels: { line: Element; texts: SVGTextElement[]; input: RelInput }[] = []
  for (const group of groups) {
    let current: (typeof rels)[number] | null = null
    for (const el of [...group.children]) {
      if (isLine(el)) {
        const ends = endsOf(el)
        current = ends
          ? { line: el, texts: [], input: { ...ends, source: boxAt(ends.from, boxes), target: boxAt(ends.to, boxes), label: null } }
          : null
        if (current) rels.push(current)
      } else if (el.tagName === 'text' && current) current.texts.push(el as SVGTextElement)
    }
  }
  if (!rels.length) return

  const labelBoxes = rels.map((r) => (r.texts.length ? union(r.texts.map((t) => boxOf(t, svg))) : null))
  rels.forEach((r, i) => {
    const lb = labelBoxes[i]
    r.input.label = lb ? { w: lb.w, h: lb.h } : null
  })
  const routes = routeRelations(boxes, rels.map((r) => r.input), titles)

  // Linhas numa camada por baixo das caixas; rótulos continuam por cima de tudo.
  const lines = document.createElementNS(SVG_NS, 'g')
  lines.setAttribute('class', 'vv-c4-lines')
  const firstContent = [...svg.children].find((el) => el.tagName === 'g' && el.querySelector('.c4-shape, rect[stroke-dasharray]'))
  svg.insertBefore(lines, firstContent ?? groups[0]!)

  const plateFill = theme === 'dark' ? '#171b23' : '#ffffff'
  rels.forEach((rel, i) => {
    const route = routes[i]!
    const path = document.createElementNS(SVG_NS, 'path')
    for (const { name, value } of [...rel.line.attributes]) {
      if (!['x1', 'y1', 'x2', 'y2', 'd'].includes(name)) path.setAttribute(name, value)
    }
    const f = (n: number) => Math.round(n * 10) / 10
    path.setAttribute('d', `M${f(route.from.x)},${f(route.from.y)} Q${f(route.ctrl.x)},${f(route.ctrl.y)} ${f(route.to.x)},${f(route.to.y)}`)
    path.setAttribute('fill', 'none')
    if (theme === 'dark' && path.getAttribute('stroke') === C4_GRAY) path.setAttribute('stroke', DARK.line)
    lines.append(path)
    rel.line.remove()

    const lb = labelBoxes[i]
    if (!lb || !route.label) return
    const dx = route.label.x - (lb.x + lb.w / 2)
    const dy = route.label.y - (lb.y + lb.h / 2)
    for (const text of rel.texts) {
      text.setAttribute('x', String(f(Number(text.getAttribute('x')) + dx)))
      text.setAttribute('y', String(f(Number(text.getAttribute('y')) + dy)))
      if (theme === 'dark' && text.getAttribute('fill') === C4_GRAY) text.setAttribute('fill', DARK.text)
    }
    const plate = document.createElementNS(SVG_NS, 'rect')
    plate.setAttribute('class', 'vv-c4-plate')
    plate.setAttribute('x', String(f(lb.x + dx - LABEL_PAD)))
    plate.setAttribute('y', String(f(lb.y + dy - LABEL_PAD)))
    plate.setAttribute('width', String(f(lb.w + LABEL_PAD * 2)))
    plate.setAttribute('height', String(f(lb.h + LABEL_PAD * 2)))
    plate.setAttribute('rx', '3')
    plate.setAttribute('style', `fill: ${plateFill}; opacity: 0.92`)
    rel.texts[0]!.before(plate)
  })

  if (theme === 'dark') {
    for (const g of boundaries) {
      for (const el of g.querySelectorAll(':scope > rect, :scope > text')) {
        if (el.getAttribute('stroke') === C4_GRAY) el.setAttribute('stroke', DARK.boundary)
        if (el.getAttribute('fill') === C4_GRAY) el.setAttribute('fill', DARK.boundaryText)
      }
    }
  }
  fitViewBox(svg)
}

/** Curva que saiu da moldura (contornando a caixa da borda) cabe de novo no viewBox. */
function fitViewBox(svg: SVGSVGElement): void {
  const vb = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number)
  if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n))) return
  const [x, y, w, h] = vb as [number, number, number, number]
  const all = svg.getBBox()
  const margin = 10
  const nx = Math.min(x, all.x - margin)
  const ny = Math.min(y, all.y - margin)
  const nw = Math.max(x + w, all.x + all.width + margin) - nx
  const nh = Math.max(y + h, all.y + all.height + margin) - ny
  if (nx === x && ny === y && nw === w && nh === h) return
  svg.setAttribute('viewBox', `${nx} ${ny} ${nw} ${nh}`)
  const style = svg.getAttribute('style') ?? ''
  if (/max-width:\s*[\d.]+px/.test(style)) svg.setAttribute('style', style.replace(/max-width:\s*[\d.]+px/, `max-width: ${nw}px`))
}
