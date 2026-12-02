import { describe, expect, it } from 'vitest'
import { exportFileName, pngSize, PNG_MAX_SIDE, standaloneSvg, svgGeometry } from '../src/renderer/src/modules/docs/diagram/diagram-export'

const MERMAID = '<svg id="m1" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 300px;" viewBox="-8 -8 600 200"><g><foreignObject><div>a<br>b&nbsp;c</div></foreignObject></g></svg>'

describe('standaloneSvg', () => {
  it('fixa o tamanho natural e tira o max-width do app', () => {
    const out = standaloneSvg(MERMAID, null)
    expect(out.startsWith('<svg width="300" height="100" id="m1" xmlns="http://www.w3.org/2000/svg" viewBox="-8 -8 600 200">')).toBe(true)
    expect(out).not.toContain('100%')
    expect(out).not.toContain('<rect')
  })

  it('pinta o fundo num retângulo do tamanho do viewBox, por baixo de tudo', () => {
    const out = standaloneSvg(MERMAID, '#123456')
    expect(out).toContain('viewBox="-8 -8 600 200"><rect x="-8" y="-8" width="600" height="200" fill="#123456"/><g>')
  })

  it('fecha as tags vazias do HTML dos rótulos (o .svg é XML)', () => {
    expect(standaloneSvg(MERMAID, null)).toContain('a<br/>b&#160;c')
  })

  it('ignora cor que não é #rrggbb', () => {
    expect(standaloneSvg(MERMAID, 'red" onload="x')).not.toContain('<rect')
  })

  it('põe o xmlns quando falta', () => {
    expect(standaloneSvg('<svg viewBox="0 0 10 10"></svg>', null)).toBe('<svg width="10" height="10" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>')
  })
})

describe('pngSize', () => {
  it('escala o tamanho natural e não passa do limite', () => {
    expect(pngSize(MERMAID, 2)).toEqual({ width: 600, height: 200 })
    const huge = '<svg viewBox="0 0 20000 100"></svg>'
    expect(pngSize(huge, 3)!.width).toBe(PNG_MAX_SIDE)
    expect(svgGeometry('<svg></svg>')).toBeNull()
  })
})

describe('exportFileName', () => {
  it('nome do arquivo pelo rótulo do diagrama', () => {
    expect(exportFileName('docs/arquitetura.md, linha 7', 'svg')).toBe('arquitetura-linha-7.svg')
    expect(exportFileName('Diagrama 1 de docs/Visão Geral.md', 'png')).toBe('visao-geral.png')
    expect(exportFileName('', 'png')).toBe('diagrama.png')
  })
})
