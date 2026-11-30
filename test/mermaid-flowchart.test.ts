import { describe, expect, it } from 'vitest'
import { editFlowchart, parseFlowchart } from '../packages/core/src/docs/mermaid-flowchart'

const BASE = ['flowchart LR', '  %% comentário fica', '  api[API] -->|grava| banco[(Banco)]', '  api --> fila>Fila]', '  classDef quente fill:#f00', '  linkStyle 1 stroke:#0f0'].join('\n')

describe('fluxograma Mermaid como modelo do editor visual', () => {
  it('lê direção, nós com forma e rótulo, e ligações com texto', () => {
    const m = parseFlowchart(BASE)!
    expect(m.direction).toBe('LR')
    expect(m.nodes).toEqual([
      { id: 'api', label: 'API', shape: 'rect' },
      { id: 'banco', label: 'Banco', shape: 'cylinder' },
      { id: 'fila', label: 'Fila', shape: 'asymmetric' }
    ])
    expect(m.edges.map((e) => [e.from, e.to, e.label ?? null])).toEqual([
      ['api', 'banco', 'grava'],
      ['api', 'fila', null]
    ])
    expect(m.opaque).toEqual([])
  })

  it('não é fluxograma: null', () => {
    expect(parseFlowchart('sequenceDiagram\n  A->>B: oi')).toBeNull()
  })

  it('lê cadeias, &, texto no meio da seta, aspas, @{ } e subgrafos', () => {
    const m = parseFlowchart(
      [
        'graph TD',
        '  a["Olá (mundo)"] & b{{Hex}} --> c(Redondo) -. talvez .-> d([Estádio])',
        '  subgraph nuvem [Nuvem]',
        '    s@{ icon: "vv:servidor", label: "Serviço", shape: rounded }',
        '  end',
        '  c ==> s'
      ].join('\n')
    )!
    expect(m.direction).toBe('TD')
    expect(m.nodes.find((n) => n.id === 'a')!.label).toBe('Olá (mundo)')
    expect(m.nodes.find((n) => n.id === 'b')!.shape).toBe('hexagon')
    expect(m.nodes.find((n) => n.id === 's')).toMatchObject({ label: 'Serviço', icon: 'vv:servidor', object: true, group: 'nuvem', shape: 'round' })
    expect(m.groups).toEqual([{ id: 'nuvem', label: 'Nuvem' }])
    expect(m.edges.map((e) => `${e.from}>${e.to}:${e.style}:${e.label ?? ''}`)).toEqual([
      'a>c:solid:',
      'b>c:solid:',
      'c>d:dotted:talvez',
      'c>s:thick:'
    ])
  })

  it('linha que não entende fica no código e é apontada', () => {
    const m = parseFlowchart('flowchart LR\n  a --> b\n  isto não é ;; mermaid!!')!
    expect(m.opaque).toEqual([3])
  })

  it('criar nó e ligação entra no fim dos nós, antes de classDef/linkStyle, sem tocar o resto', () => {
    const one = editFlowchart(BASE, { type: 'add-node', label: 'Cache Redis', shape: 'cylinder' })
    expect(one.id).toBe('cache_redis')
    const two = editFlowchart(one.code, { type: 'add-edge', from: 'api', to: 'cache_redis', label: 'lê' })
    expect(two.code).toBe(
      ['flowchart LR', '  %% comentário fica', '  api[API] -->|grava| banco[(Banco)]', '  api --> fila>Fila]', '  cache_redis[(Cache Redis)]', '  api -->|lê| cache_redis', '  classDef quente fill:#f00', '  linkStyle 1 stroke:#0f0'].join('\n')
    )
    expect(editFlowchart(two.code, { type: 'add-node', label: 'Cache Redis' }).id).toBe('cache_redis2')
  })

  it('renomear e trocar a forma reescrevem só a linha do nó', () => {
    const r = editFlowchart(BASE, { type: 'rename-node', id: 'banco', label: 'Postgres "principal"' }).code
    expect(r.split('\n')[2]).toBe('  api[API] -->|grava| banco[("Postgres #quot;principal#quot;")]')
    expect(parseFlowchart(r)!.nodes[1]!.label).toBe('Postgres "principal"')
    const s = editFlowchart(BASE, { type: 'set-shape', id: 'api', shape: 'diamond' }).code
    expect(s.split('\n')[2]).toBe('  api{API} -->|grava| banco[(Banco)]')
    // Nó só mencionado (sem forma) ganha a definição na primeira menção.
    const t = editFlowchart('flowchart LR\n  a --> b', { type: 'rename-node', id: 'b', label: 'Bê' }).code
    expect(t).toBe('flowchart LR\n  a --> b[Bê]')
  })

  it('rótulo e forma de nó @{ } mudam dentro do objeto', () => {
    const code = 'flowchart LR\n  s@{ icon: "vv:servidor", label: "Serviço" }'
    expect(editFlowchart(code, { type: 'rename-node', id: 's', label: 'API' }).code).toBe('flowchart LR\n  s@{ icon: "vv:servidor", label: "API" }')
  })

  it('remover ligação quebra a cadeia sem perder rótulos e renumera o linkStyle', () => {
    const code = editFlowchart(BASE, { type: 'remove-edge', index: 0 }).code
    expect(code).toBe(['flowchart LR', '  %% comentário fica', '  api[API]', '  banco[(Banco)]', '  api --> fila>Fila]', '  classDef quente fill:#f00', '  linkStyle 0 stroke:#0f0'].join('\n'))
    expect(parseFlowchart(code)!.edges).toHaveLength(1)
  })

  it('remover nó leva as ligações, style e click dele; o que sobra continua', () => {
    const code = ['flowchart TD', '  a --> b --> c', '  b --> d', '  style b fill:#fff', '  click b "https://x"', '  class a,b quente'].join('\n')
    const out = editFlowchart(code, { type: 'remove-node', id: 'b' }).code
    expect(out).toBe(['flowchart TD', '  a', '  c', '  d', '  class a quente'].join('\n'))
    const m = parseFlowchart(out)!
    expect(m.nodes.map((n) => n.id)).toEqual(['a', 'c', 'd'])
    expect(m.edges).toEqual([])
  })

  it('texto e estilo da ligação; ligação de grupo com & vira ligações separadas', () => {
    expect(editFlowchart('flowchart LR\n  a --> b', { type: 'edge-label', index: 0, label: 'sim' }).code).toBe('flowchart LR\n  a -->|sim| b')
    expect(editFlowchart('flowchart LR\n  a -->|sim| b', { type: 'edge-label', index: 0, label: '' }).code).toBe('flowchart LR\n  a --> b')
    expect(editFlowchart('flowchart LR\n  a --> b', { type: 'edge-style', index: 0, style: 'dotted' }).code).toBe('flowchart LR\n  a -.-> b')
    expect(editFlowchart('flowchart LR\n  a --> b', { type: 'edge-style', index: 0, style: 'thick' }).code).toBe('flowchart LR\n  a ==> b')
    const grouped = editFlowchart('flowchart LR\n  a & b --> c', { type: 'remove-edge', index: 1 }).code
    expect(parseFlowchart(grouped)!.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['a>c'])
  })

  it('religar uma ponta e mudar a direção', () => {
    const r = editFlowchart('flowchart LR\n  a[A] --> b[B]\n  c[C]', { type: 'reconnect-edge', index: 0, from: 'a', to: 'c' }).code
    expect(parseFlowchart(r)!.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['a>c'])
    expect(parseFlowchart(r)!.nodes.map((n) => n.label)).toEqual(['A', 'B', 'C'])
    expect(editFlowchart('graph TD\n  a --> b', { type: 'direction', direction: 'LR' }).code).toBe('graph LR\n  a --> b')
  })

  it('nó novo num diagrama só com subgrafo entra depois do end', () => {
    const code = 'flowchart LR\n  subgraph g [G]\n    x\n  end'
    expect(editFlowchart(code, { type: 'add-node', label: 'Y' }).code).toBe('flowchart LR\n  subgraph g [G]\n    x\n  end\n  y[Y]')
  })
})

describe('posições iniciais do canvas', () => {
  it('camadas seguem a direção, ciclos não travam e nenhum nó se sobrepõe', async () => {
    const { layoutFlowchart } = await import('../packages/core/src/docs/mermaid-layout')
    const m = parseFlowchart('flowchart LR\n  a --> b --> c\n  a --> c\n  c --> a\n  d')!
    const pos = layoutFlowchart(m)
    expect(pos.get('a')!.x).toBeLessThan(pos.get('b')!.x)
    expect(pos.get('b')!.x).toBeLessThan(pos.get('c')!.x)
    const td = layoutFlowchart({ ...m, direction: 'TD' })
    expect(td.get('a')!.y).toBeLessThan(td.get('c')!.y)
    const bt = layoutFlowchart({ ...m, direction: 'BT' })
    expect(bt.get('a')!.y).toBeGreaterThan(bt.get('c')!.y)
    const seen = new Set([...pos.values()].map((p) => `${p.x},${p.y}`))
    expect(seen.size).toBe(4)
  })
})
