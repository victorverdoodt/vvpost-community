import { describe, expect, it } from 'vitest'
import { diagramTheme, exitPoint, overlap, placeLabel, quadAt, routeRelations, type Box, type Pt } from '../src/renderer/src/design-system/content/c4-geometry'

const inside = (p: Pt, b: Box) => p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h
const along = (r: { from: Pt; ctrl: Pt; to: Pt }) => Array.from({ length: 101 }, (_, i) => quadAt(r.from, r.ctrl, r.to, i / 100))

describe('routeRelations', () => {
  // Três caixas na mesma linha, como o C4 do Mermaid põe: A → C passava reto por dentro de B.
  const a = { x: 0, y: 0, w: 200, h: 80 }
  const b = { x: 300, y: 0, w: 200, h: 80 }
  const c = { x: 600, y: 0, w: 200, h: 80 }
  const boxes = [a, b, c]

  it('mantém reta a relação que não tem caixa no caminho', () => {
    const [r] = routeRelations(boxes, [{ from: { x: 200, y: 40 }, to: { x: 300, y: 40 }, source: 0, target: 1, label: null }])
    expect(r!.ctrl).toEqual({ x: 250, y: 40 })
  })

  it('contorna a caixa do meio em vez de atravessá-la', () => {
    const [r] = routeRelations(boxes, [{ from: { x: 200, y: 40 }, to: { x: 600, y: 40 }, source: 0, target: 2, label: null }])
    expect(along(r!).some((p) => inside(p, b))).toBe(false)
    // As pontas continuam na borda da origem e do destino.
    expect(r!.from.x).toBeGreaterThanOrEqual(a.x)
    expect(r!.from.x).toBeLessThanOrEqual(a.x + a.w)
    expect(r!.to.x).toBeGreaterThanOrEqual(c.x)
  })

  it('põe o rótulo num trecho da linha fora das caixas e dos outros rótulos', () => {
    const routes = routeRelations(boxes, [
      { from: { x: 200, y: 40 }, to: { x: 300, y: 40 }, source: 0, target: 1, label: { w: 60, h: 14 } },
      { from: { x: 200, y: 40 }, to: { x: 600, y: 40 }, source: 0, target: 2, label: { w: 60, h: 14 } }
    ])
    const labelBoxes = routes.map((r) => ({ x: r.label!.x - 34, y: r.label!.y - 11, w: 68, h: 22 }))
    for (const lb of labelBoxes) for (const box of boxes) expect(overlap(lb, box)).toBe(0)
    expect(overlap(labelBoxes[0]!, labelBoxes[1]!)).toBe(0)
  })

  it('não deixa duas linhas da mesma origem correrem coladas', () => {
    const routes = routeRelations(boxes, [
      { from: { x: 200, y: 40 }, to: { x: 300, y: 40 }, source: 0, target: 1, label: null },
      { from: { x: 200, y: 40 }, to: { x: 600, y: 40 }, source: 0, target: 2, label: null }
    ])
    const first = along(routes[0]!)
    const close = along(routes[1]!)
      .slice(10, -10)
      .filter((p) => first.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 10))
    expect(close.length).toBeLessThan(10)
  })
})

describe('placeLabel', () => {
  it('fica no meio quando o meio está livre', () => {
    const spot = placeLabel({ from: { x: 0, y: 0 }, ctrl: { x: 100, y: 0 }, to: { x: 200, y: 0 } }, { w: 20, h: 10 }, [], [])
    expect(spot.at).toEqual({ x: 100, y: 0 })
  })

  it('sai de cima de uma caixa que está no meio da linha', () => {
    const box = { x: 80, y: -20, w: 40, h: 40 }
    const spot = placeLabel({ from: { x: 0, y: 0 }, ctrl: { x: 100, y: 0 }, to: { x: 200, y: 0 } }, { w: 20, h: 10 }, [box], [])
    expect(overlap(spot.box, box)).toBe(0)
  })
})

describe('exitPoint', () => {
  it('sai pela borda na direção do ponto', () => {
    const box = { x: 0, y: 0, w: 100, h: 50 }
    expect(exitPoint(box, { x: 300, y: 25 })).toEqual({ x: 100, y: 25 })
    expect(exitPoint(box, { x: 50, y: -100 })).toEqual({ x: 50, y: 0 })
  })
})

describe('diagramTheme', () => {
  it('lê o tema do %%{init}%% e do frontmatter', () => {
    expect(diagramTheme('%%{init: {"theme": "default"}}%%\nC4Context')).toBe('light')
    expect(diagramTheme('---\nconfig:\n  theme: dark\n---\nC4Context')).toBe('dark')
    expect(diagramTheme('C4Context')).toBe('dark')
    expect(diagramTheme('C4Context', 'light')).toBe('light')
  })
})
