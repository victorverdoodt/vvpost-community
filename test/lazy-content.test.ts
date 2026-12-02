import { describe, expect, it } from 'vitest'
import { estimateDiagramHeight, LruCache, predictHeight, svgBox, svgHeightAt, tableReserve, wrapTables } from '../src/renderer/src/design-system/content/lazy-content'

describe('wrapTables', () => {
  it('envolve cada tabela de primeiro nível num div.md-table', () => {
    const html = '<p>a</p><table data-line="2"><tr><td>1</td></tr></table><table><tr><td>2</td></tr></table>'
    expect(wrapTables(html)).toBe(
      '<p>a</p><div class="md-table"><div class="md-table-scroll"><table data-line="2"><tr><td>1</td></tr></table></div></div><div class="md-table"><div class="md-table-scroll"><table><tr><td>2</td></tr></table></div></div>'
    )
  })

  it('não envolve a tabela de dentro de outra (HTML escrito à mão)', () => {
    const html = '<table><tr><td><table><tr><td>x</td></tr></table></td></tr></table>'
    expect(wrapTables(html)).toBe('<div class="md-table"><div class="md-table-scroll"><table><tr><td><table><tr><td>x</td></tr></table></td></tr></table></div></div>')
  })

  it('deixa o HTML sem tabela como está', () => {
    expect(wrapTables('<p>tablet</p><pre><code>&lt;table&gt;</code></pre>')).toBe('<p>tablet</p><pre><code>&lt;table&gt;</code></pre>')
  })
})

describe('LruCache', () => {
  it('descarta o usado há mais tempo quando passa do limite', () => {
    const cache = new LruCache<string, number>(2)
    cache.set('a', 1)
    cache.set('b', 2)
    expect(cache.get('a')).toBe(1)
    cache.set('c', 3)
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(1)
    expect(cache.get('c')).toBe(3)
    expect(cache.size).toBe(2)
  })
})

describe('altura reservada para diagramas e tabelas', () => {
  const svg = '<svg aria-roledescription="flowchart-v2" width="100%" style="max-width: 800px;" viewBox="-8 -8 800 400"><g/></svg>'

  it('lê o tamanho natural do SVG pelo viewBox e pelo max-width do Mermaid', () => {
    expect(svgBox(svg)).toEqual({ width: 800, height: 400 })
    expect(svgBox('<svg viewBox="0 0 300 150"></svg>')).toEqual({ width: 300, height: 150 })
    expect(svgBox('<svg></svg>')).toBeNull()
    expect(svgBox('sem svg')).toBeNull()
  })

  it('reescala a altura para a largura da coluna, sem passar do tamanho natural', () => {
    const box = { width: 800, height: 400 }
    expect(svgHeightAt(box, 400)).toBe(200)
    expect(svgHeightAt(box, 1600)).toBe(400)
  })

  it('prevê a altura medida na mesma largura e reescala com o entorno em outra', () => {
    const seen = { width: 400, height: 220, box: { width: 800, height: 400 } }
    expect(predictHeight(seen, 400)).toBe(220)
    // 200 do SVG + 20 em volta; na coluna de 600 o SVG tem 300.
    expect(predictHeight(seen, 600)).toBe(320)
    expect(predictHeight({ width: 400, height: 90 }, 900)).toBe(90)
  })

  it('estima diagramas nunca desenhados na ordem de grandeza do Mermaid', () => {
    const chain = (dir: string, n: number) => [`flowchart ${dir}`, ...Array.from({ length: n }, (_, i) => `  N${i} --> N${i + 1}`)].join('\n')
    const sequence = (n: number) => ['sequenceDiagram', ...Array.from({ length: n }, () => '  A->>B: oi')].join('\n')
    // Alturas medidas no app (coluna de ~860px): 152, 416 e 680; 423 e 723; 63 e 39.
    expect(estimateDiagramHeight(chain('TD', 1), 860)).toBeCloseTo(152, -1)
    expect(estimateDiagramHeight(chain('TD', 4), 860)).toBeCloseTo(416, -1)
    expect(estimateDiagramHeight(chain('TD', 7), 860)).toBeCloseTo(680, -1)
    expect(estimateDiagramHeight(sequence(4), 860)).toBeCloseTo(423, -1)
    expect(estimateDiagramHeight(sequence(10), 860)).toBeCloseTo(723, -1)
    expect(Math.abs(estimateDiagramHeight(chain('LR', 4), 860) - 63)).toBeLessThan(10)
    expect(Math.abs(estimateDiagramHeight(chain('LR', 7), 860) - 39)).toBeLessThan(10)
    expect(estimateDiagramHeight(chain('TD', 200), 860)).toBe(1200)
    expect(estimateDiagramHeight('pie\n  "a": 1', 860)).toBeGreaterThanOrEqual(40)
  })

  it('reserva a tabela pelo número de linhas', () => {
    expect(tableReserve(10)).toBe('calc(10 * 1.75rem + 2px)')
    expect(tableReserve(0)).toBe('calc(1 * 1.75rem + 2px)')
  })
})
