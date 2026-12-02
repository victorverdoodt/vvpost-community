import { describe, expect, it } from 'vitest'
import { addInk, INK_MARK, joinInk, simplify, splitInk, strokePath, type Stroke } from '../src/renderer/src/design-system/content/ink'

const line: Stroke = { c: '#e5484d', w: 2, p: [0, 0, 10, 10] }

describe('camada de desenho no código', () => {
  it('vai para uma linha de comentário no fim e volta igual', () => {
    const code = joinInk('flowchart LR\n  a --> b\n', [line])
    expect(code).toBe(`flowchart LR\n  a --> b\n${INK_MARK}[{"c":"#e5484d","w":2,"p":[0,0,10,10]}]`)
    expect(splitInk(code)).toEqual({ code: 'flowchart LR\n  a --> b', strokes: [line] })
  })

  it('troca a camada que já existe e some sem traços', () => {
    const once = joinInk('graph TD\n  a', [line])
    const twice = joinInk(once, [line, { ...line, c: '#3e8ef7', h: 1 }])
    expect(twice.split(INK_MARK).length).toBe(2)
    expect(splitInk(twice).strokes).toHaveLength(2)
    expect(joinInk(twice, [])).toBe('graph TD\n  a')
  })

  it('não usa o prefixo das anotações do lint de arquitetura', () => {
    expect(INK_MARK.startsWith('%% vvpost:')).toBe(false)
  })

  it('ignora linha quebrada e traço inválido', () => {
    expect(splitInk(`graph TD\n${INK_MARK}[{`).strokes).toEqual([])
    const bad = `graph TD\n${INK_MARK}${JSON.stringify([line, { c: 'red" onload="x', w: 2, p: [0, 0] }, { c: '#000000', w: 2, p: [1] }])}`
    expect(splitInk(bad).strokes).toEqual([line])
  })
})

describe('simplify', () => {
  it('tira pontos alinhados e arredonda', () => {
    expect(simplify([0, 0, 5, 5.1, 10, 10, 10.2, 20])).toEqual([0, 0, 10, 10, 10, 20])
  })
  it('um ponto vira um pinguinho', () => {
    expect(strokePath([3, 4])).toBe('M3 4h0.01')
  })
})

describe('addInk', () => {
  const svg = '<svg id="x" width="100%" style="max-width: 100px;" viewBox="0 0 100 50"><g/></svg>'
  it('põe os traços por cima de tudo', () => {
    const out = addInk(svg, [line])
    expect(out).toContain('<g/><g class="vv-desenho" fill="none" stroke-linecap="round" stroke-linejoin="round"><path data-i="0" d="M0 0L10 10" stroke="#e5484d" stroke-width="2"/></g></svg>')
  })
  it('aumenta o viewBox quando o traço passa da borda', () => {
    const out = addInk(svg, [{ c: '#e5484d', w: 2, p: [90, 40, 150, 40] }])
    expect(out).toContain('viewBox="0 0 153 50"')
    expect(out).toContain('max-width: 153px')
  })
  it('sem traços, o SVG fica igual', () => {
    expect(addInk(svg, [])).toBe(svg)
  })
})
