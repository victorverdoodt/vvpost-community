import { describe, expect, it } from 'vitest'
import { OPENING_MIN_ZOOM, openingViewport } from '../src/renderer/src/modules/flow-studio/opening-viewport'

const size = { width: 1000, height: 600 }

describe('openingViewport (Flow Studio)', () => {
  it('fluxo pequeno fica centrado e não passa de 100%', () => {
    const v = openingViewport({ x: 0, y: 0, width: 300, height: 100 }, size)
    expect(v.zoom).toBe(1)
    expect(v.x).toBe(350)
    expect(v.y).toBe(250)
  })

  it('fluxo médio cabe na tela como no Ajustar à tela', () => {
    // 800 px úteis para 1000 px de fluxo: 80%, acima do mínimo
    const v = openingViewport({ x: 0, y: 0, width: 1000, height: 200 }, size)
    expect(v.zoom).toBeCloseTo(0.8)
    expect(v.x).toBeCloseTo(100)
  })

  it('regressão QA de UI: fluxo largo abre no zoom mínimo de leitura, no começo do fluxo', () => {
    // 20 nós em fila (280 px cada): caber pediria ~14% de zoom.
    const bounds = { x: 40, y: 0, width: 20 * 280, height: 60 }
    const v = openingViewport(bounds, size)
    expect(v.zoom).toBe(OPENING_MIN_ZOOM)
    // a borda esquerda do fluxo fica na margem da tela
    expect(v.x + bounds.x * v.zoom).toBeCloseTo(100)
    // e a altura, que cabe, fica centrada
    expect(v.y + (bounds.height * v.zoom) / 2).toBeCloseTo(300)
  })

  it('fluxo largo e alto abre no canto de cima à esquerda', () => {
    const bounds = { x: -100, y: -50, width: 6000, height: 4000 }
    const v = openingViewport(bounds, size)
    expect(v.zoom).toBe(OPENING_MIN_ZOOM)
    expect(v.x + bounds.x * v.zoom).toBeCloseTo(100)
    expect(v.y + bounds.y * v.zoom).toBeCloseTo(60)
  })
})
