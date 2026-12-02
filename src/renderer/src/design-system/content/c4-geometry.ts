// Puro (sem DOM), para os testes de unidade. O lado do DOM está em c4-untangle.ts.
//
// O C4 do Mermaid põe as caixas numa grade e liga cada relação por uma curva quase reta, desenhada
// por cima de tudo: a linha atravessa as caixas que estão no caminho (e o texto delas), e o rótulo
// fica no meio da linha, em cima de outra caixa ou de outro rótulo. Aqui cada relação ganha uma curva
// que contorna as caixas que não são as dela, e o rótulo procura, ao longo da curva, um lugar livre.

export interface Pt {
  x: number
  y: number
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Uma relação: as caixas das pontas (índices em boxes, ou -1) e o tamanho do rótulo. */
export interface RelInput {
  from: Pt
  to: Pt
  source: number
  target: number
  label: { w: number; h: number } | null
}

export interface RelRoute {
  from: Pt
  ctrl: Pt
  to: Pt
  /** Centro do rótulo. */
  label: Pt | null
}

/** Folga em volta das caixas para a linha não raspar a borda. */
const LINE_PAD = 8
/** Folga em volta do rótulo (a plaquinha de fundo). */
export const LABEL_PAD = 4
/** Quanto a curva pode se afastar da reta, em passos. */
const BEND_STEP = 28
const BEND_MAX = 12
const SAMPLES = 48
/** Amostras seguidas perto de outra linha a partir das quais as duas correm juntas. */
const PARALLEL_SAMPLES = 6

export function quadAt(p0: Pt, c: Pt, p1: Pt, t: number): Pt {
  const u = 1 - t
  return { x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y }
}

/** Ponto de controle que faz a curva passar pelo ponto `through` em t = 0,5. */
function ctrlThrough(p0: Pt, through: Pt, p1: Pt): Pt {
  return { x: 2 * through.x - (p0.x + p1.x) / 2, y: 2 * through.y - (p0.y + p1.y) / 2 }
}

function inside(p: Pt, b: Box, pad: number): boolean {
  return p.x > b.x - pad && p.x < b.x + b.w + pad && p.y > b.y - pad && p.y < b.y + b.h + pad
}

function center(b: Box): Pt {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
}

/** Onde a reta do centro da caixa em direção a `toward` sai pela borda dela. */
export function exitPoint(b: Box, toward: Pt): Pt {
  const c = center(b)
  const dx = toward.x - c.x
  const dy = toward.y - c.y
  if (dx === 0 && dy === 0) return c
  const sx = dx === 0 ? Infinity : b.w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Infinity : b.h / 2 / Math.abs(dy)
  const s = Math.min(sx, sy)
  return { x: c.x + dx * s, y: c.y + dy * s }
}

/** Área em comum de duas caixas. */
export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  return w > 0 && h > 0 ? w * h : 0
}

function sample(p0: Pt, c: Pt, p1: Pt): Pt[] {
  return Array.from({ length: SAMPLES + 1 }, (_, i) => quadAt(p0, c, p1, i / SAMPLES))
}

/** Curva com as pontas na borda das caixas de origem e destino, passando por `through`. */
function curveVia(rel: RelInput, boxes: Box[], through: Pt): { from: Pt; ctrl: Pt; to: Pt } {
  const src = boxes[rel.source]
  const dst = boxes[rel.target]
  // A ponta sai da caixa na direção da curva, não na da reta: a seta entra de frente.
  const from = src ? exitPoint(src, through) : rel.from
  const to = dst ? exitPoint(dst, through) : rel.to
  return { from, ctrl: ctrlThrough(from, through, to), to }
}

/**
 * Escolhe as curvas: para cada relação, a que não cruza caixa nenhuma além das pontas e não corre
 * colada a uma curva já escolhida, com a menor curvatura. Sem saída livre, a que cruza menos.
 */
export function routeRelations(boxes: Box[], rels: RelInput[], labelObstacles: Box[] = []): RelRoute[] {
  const placedPoints: Pt[][] = []
  const placedLabels: Box[] = []
  const routes: RelRoute[] = []
  for (const rel of rels) {
    const mid = { x: (rel.from.x + rel.to.x) / 2, y: (rel.from.y + rel.to.y) / 2 }
    const len = Math.hypot(rel.to.x - rel.from.x, rel.to.y - rel.from.y) || 1
    const normal = { x: -(rel.to.y - rel.from.y) / len, y: (rel.to.x - rel.from.x) / len }
    let best: { cost: number; curve: { from: Pt; ctrl: Pt; to: Pt }; pts: Pt[] } | null = null
    for (let step = 0; step <= BEND_MAX * 2; step++) {
      const k = step === 0 ? 0 : (step % 2 ? 1 : -1) * Math.ceil(step / 2)
      const through = { x: mid.x + normal.x * k * BEND_STEP, y: mid.y + normal.y * k * BEND_STEP }
      const curve = curveVia(rel, boxes, through)
      const pts = sample(curve.from, curve.ctrl, curve.to)
      let hits = 0
      boxes.forEach((b, i) => {
        if (i === rel.source || i === rel.target) return
        hits += pts.filter((p) => inside(p, b, LINE_PAD)).length
      })
      // A curva que nasce dentro da própria caixa de origem ou de destino (ponta do lado errado) também conta.
      const ends = [boxes[rel.source], boxes[rel.target]]
      hits += pts.slice(2, -2).filter((p) => ends.some((b) => b && inside(p, b, -1))).length
      // Cruzar outra linha é normal; correr colado a ela (um trecho longo junto) é que confunde.
      let close = 0
      for (const other of placedPoints) {
        const near = pts.slice(4, -4).filter((p) => other.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 10)).length
        if (near > PARALLEL_SAMPLES) close += near
      }
      const cost = hits * 1000 + close * 20 + Math.abs(k)
      if (!best || cost < best.cost) best = { cost, curve, pts }
      if (hits === 0 && close === 0) break
    }
    const { curve, pts } = best!
    placedPoints.push(pts)
    routes.push({ ...curve, label: null })
  }
  // Rótulos depois de todas as linhas: cada um procura o trecho livre da própria curva.
  rels.forEach((rel, i) => {
    if (!rel.label) return
    const r = routes[i]!
    const spot = placeLabel(r, rel.label, [...boxes, ...labelObstacles], placedLabels)
    placedLabels.push(spot.box)
    r.label = spot.at
  })
  return routes
}

const LABEL_TS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8]

/** O ponto da curva onde o rótulo cobre menos caixas e rótulos; empate fica no meio. */
export function placeLabel(
  route: { from: Pt; ctrl: Pt; to: Pt },
  size: { w: number; h: number },
  obstacles: Box[],
  labels: Box[]
): { at: Pt; box: Box } {
  let best: { cost: number; at: Pt; box: Box } | null = null
  const w = size.w + LABEL_PAD * 2
  const h = size.h + LABEL_PAD * 2
  for (const [i, t] of LABEL_TS.entries()) {
    const at = quadAt(route.from, route.ctrl, route.to, t)
    const box = { x: at.x - w / 2, y: at.y - h / 2, w, h }
    const cost =
      obstacles.reduce((s, b) => s + overlap(box, b), 0) + labels.reduce((s, b) => s + overlap(box, b) * 2, 0) + i
    if (!best || cost < best.cost) best = { cost, at, box }
    if (cost === i) break
  }
  return { at: best!.at, box: best!.box }
}

/** Tema que vale para a fonte: o do %%{init}%% ou do frontmatter; sem nenhum, o escuro do app. */
export function diagramTheme(source: string, fallback: 'dark' | 'light' = 'dark'): 'dark' | 'light' {
  const m = /["']?theme["']?\s*:\s*["']?([a-z]+)/i.exec(source)
  if (!m) return fallback
  return m[1]!.toLowerCase() === 'dark' ? 'dark' : 'light'
}
