import { describe, expect, it } from 'vitest'
import { MAP_DETAIL_ENDPOINTS, MAP_PART_ENDPOINTS, projectMap, projectMapParts } from '../packages/core/src/docs/diagrams'
import { docText } from '../packages/core/src/docs/output-text'
import { slicePoints, sliceTallSvg, SLICE_MAX_RATIO, viewBoxOf } from '../packages/core/src/docs/svg-slices'

/**
 * Mapa do projeto num projeto grande (o desconto v2: 37 endpoints). Antes, o mapa trazia todos os
 * endpoints numa coluna mais alta que uma página: no PDF, o título ficava sozinho numa página em
 * branco e o diagrama era cortado. Agora o mapa traz a contagem por conector e os endpoints vão
 * num diagrama por conector, de até 10; e qualquer diagrama alto demais sai em faixas de uma página.
 */

const ep = (n: number, base: string) => Array.from({ length: n }, (_, i) => ({ id: `${base}${i}`, method: ['GET', 'POST', 'PUT', 'DELETE'][i % 4]!, path: `/${base}/{id}/${i}` }))
const grande = {
  connectors: [
    { id: 'auth', name: 'Login JWT (auth)', endpoints: ep(1, 'auth') },
    { id: 'v2', name: 'Desconto V2', extends: 'auth', endpoints: [] },
    { id: 'bko', name: 'Backoffice', extends: 'v2', endpoints: ep(18, 'sucursais') },
    { id: 'chat', name: 'Chatbot', extends: 'v2', endpoints: ep(9, 'orcamentos') },
    { id: 'osb', name: 'Oracle Service Bus', endpoints: ep(9, 'siebel') }
  ],
  flows: [{ id: 'f1', name: 'Ponta a ponta', connectors: ['chat', 'osb'] }]
}

describe('mapa do projeto grande', () => {
  it('o mapa fica com a contagem por conector, a herança e os fluxos, sem os endpoints', () => {
    const map = projectMap(grande)
    expect(map).toContain('c2["Backoffice<br/>18 endpoint(s)"]:::connector')
    expect(map).toContain('c1 -->|herda| c2')
    expect(map).toContain('f0 -.->|usa| c3')
    expect(map).not.toMatch(/^\s+e\d+_\d+\[/m)
  })

  it('os endpoints vão num diagrama por conector, de até 10, cada endpoint uma vez, método e caminho numa linha', () => {
    const parts = projectMapParts(grande)
    expect(parts.map((p) => p.title)).toEqual(['Login JWT (auth)', 'Backoffice (1 de 2)', 'Backoffice (2 de 2)', 'Chatbot', 'Oracle Service Bus'])
    const nodes = parts.flatMap((p) => [...p.diagram.matchAll(/^ {2}e\d+\["([^"]+)"\]/gm)].map((m) => m[1]))
    expect(nodes).toHaveLength(37)
    expect(new Set(nodes).size).toBe(37)
    expect(nodes).toContain('GET#160;/sucursais/#123;id#125;/0')
    for (const p of parts) expect(p.diagram.match(/^ {2}e\d+\[/gm)!.length).toBeLessThanOrEqual(MAP_PART_ENDPOINTS)
    expect(projectMapParts(grande, docText('en'))[1]!.title).toBe('Backoffice (1 of 2)')
  })

  it(`projeto pequeno (até ${MAP_DETAIL_ENDPOINTS} endpoints) segue com os endpoints no mapa e sem partes`, () => {
    const small = { connectors: [{ id: 'a', name: 'A', endpoints: ep(MAP_DETAIL_ENDPOINTS, 'x') }], flows: [] }
    expect(projectMap(small)).toContain('e0_0["GET /x/#123;id#125;/0"]:::endpoint')
    expect(projectMapParts(small)).toEqual([])
  })
})

describe('diagrama mais alto que uma página no PDF', () => {
  const svg = (h: number) => `<svg id="m" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 400px;" viewBox="0 -8 400 ${h}" role="graphics-document"><g/></svg>`

  it('o que cabe numa página fica como está', () => {
    expect(sliceTallSvg(svg(400 * SLICE_MAX_RATIO))).toEqual([svg(400 * SLICE_MAX_RATIO)])
    expect(sliceTallSvg('<svg><g/></svg>')).toEqual(['<svg><g/></svg>'])
  })

  it('o alto vira faixas contíguas que cobrem a altura inteira, cada uma de no máximo uma página', () => {
    const slices = sliceTallSvg(svg(2000))
    const boxes = slices.map((s) => viewBoxOf(s)!)
    expect(slices.length).toBe(4)
    expect(boxes[0]![1]).toBe(-8)
    for (let i = 1; i < boxes.length; i++) expect(boxes[i]![1]).toBe(boxes[i - 1]![1] + boxes[i - 1]![3])
    expect(boxes.at(-1)![1] + boxes.at(-1)![3]).toBe(1992)
    for (const b of boxes) expect(b[3]).toBeLessThanOrEqual(400 * SLICE_MAX_RATIO)
    expect(slices[1]).toContain('data-slice="2/4"')
    expect(slices[1]).toContain('preserveAspectRatio="xMidYMin meet"')
    expect(slices[1]).toContain('<g/></svg>')
  })

  it('o corte cai no vão entre os nós, não no meio de um', () => {
    // Nós de 60 de altura a cada 100: o corte no limite (520) cairia dentro do nó 500-560.
    const blocks: [number, number][] = Array.from({ length: 20 }, (_, i) => [i * 100, i * 100 + 60])
    const cuts = slicePoints(0, 2000, 520, blocks)
    for (const c of cuts) expect(blocks.some(([a, b]) => a < c && c < b)).toBe(false)
    expect(cuts[0]).toBe(500)
    // Um bloco maior que a página inteira não trava: corta no limite.
    expect(slicePoints(0, 2000, 500, [[0, 2000]])).toEqual([500, 1000, 1500])
  })
})
