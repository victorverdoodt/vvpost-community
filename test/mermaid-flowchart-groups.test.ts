import { describe, expect, it } from 'vitest'
import { editFlowchart, parseFlowchart } from '../packages/core/src/docs/mermaid-flowchart'
import { layoutFlowchart } from '../packages/core/src/docs/mermaid-layout'

const BASE = ['flowchart LR', '  a[Início] --> b', '  subgraph g [Grupo]', '    b --> c[Fim]', '  end', '  style c fill:#fff'].join('\n')
const groups = (code: string) => Object.fromEntries(parseFlowchart(code)!.nodes.map((n) => [n.id, n.group ?? null]))

describe('subgrafos do fluxograma no editor visual', () => {
  it('o nó fica no primeiro subgrafo que fecha citando ele, como no Mermaid', () => {
    expect(groups(BASE)).toEqual({ a: null, b: 'g', c: 'g' })
    // Citado em cima e depois dentro do subgrafo: é do subgrafo.
    expect(groups('flowchart TB\n  x --> y\n  subgraph s\n    y\n  end')).toEqual({ x: null, y: 's' })
    // Aninhado: o de dentro fecha antes, e o subgrafo sabe quem está em volta.
    const nested = 'flowchart TB\n  subgraph o [Fora]\n    subgraph i [Dentro]\n      x\n    end\n    x --> z\n  end'
    expect(groups(nested)).toEqual({ x: 'i', z: 'o' })
    expect(parseFlowchart(nested)!.groups).toEqual([
      { id: 'o', label: 'Fora' },
      { id: 'i', label: 'Dentro', parent: 'o' }
    ])
  })

  it('pôr um nó num subgrafo acrescenta só uma linha com o id dentro dele', () => {
    const code = editFlowchart(BASE, { type: 'move-to-group', id: 'a', group: 'g' }).code
    expect(code).toBe(['flowchart LR', '  a[Início] --> b', '  subgraph g [Grupo]', '    b --> c[Fim]', '    a', '  end', '  style c fill:#fff'].join('\n'))
    expect(groups(code)).toEqual({ a: 'g', b: 'g', c: 'g' })
  })

  it('tirar do subgrafo sobe a cadeia inteira e mantém o vizinho onde estava', () => {
    const code = editFlowchart(BASE, { type: 'move-to-group', id: 'c', group: null }).code
    expect(code).toBe(['flowchart LR', '  a[Início] --> b', '  b --> c[Fim]', '  subgraph g [Grupo]', '    b', '  end', '  style c fill:#fff'].join('\n'))
    expect(groups(code)).toEqual({ a: null, b: 'g', c: null })
  })

  it('subgrafo novo já com o nó, renomear e desfazer', () => {
    const r = editFlowchart(BASE, { type: 'add-group', label: 'Nuvem AWS', nodes: ['a'] })
    expect(r.id).toBe('nuvem_aws')
    expect(r.code).toContain('  subgraph nuvem_aws [Nuvem AWS]\n    a\n  end')
    expect(groups(r.code).a).toBe('nuvem_aws')
    const renamed = editFlowchart(BASE, { type: 'rename-group', id: 'g', label: 'Pagamento "Pix"' }).code
    expect(renamed).toContain('  subgraph g ["Pagamento #quot;Pix#quot;"]')
    expect(parseFlowchart(renamed)!.groups[0]!.label).toBe('Pagamento "Pix"')
    expect(editFlowchart('flowchart LR\n  subgraph "Título"\n    x\n  end', { type: 'rename-group', id: 'grupo1', label: 'Outro' }).code).toBe('flowchart LR\n  subgraph "Outro"\n    x\n  end')
    expect(editFlowchart(BASE, { type: 'remove-group', id: 'g' }).code).toBe(['flowchart LR', '  a[Início] --> b', '  b --> c[Fim]', '  style c fill:#fff'].join('\n'))
  })

  it('mover entre subgrafos aninhados e pedidos sem efeito', () => {
    const nested = 'flowchart TB\n  subgraph o [Fora]\n    subgraph i [Dentro]\n      x --> y\n    end\n    z\n  end'
    const code = editFlowchart(nested, { type: 'move-to-group', id: 'x', group: 'o' }).code
    expect(groups(code)).toEqual({ y: 'i', z: 'o', x: 'o' })
    expect(parseFlowchart(code)!.edges.map((e) => `${e.from}>${e.to}`)).toEqual(['x>y'])
    expect(editFlowchart(BASE, { type: 'move-to-group', id: 'b', group: 'g' }).code).toBe(BASE)
    expect(editFlowchart(BASE, { type: 'move-to-group', id: 'zzz', group: 'g' }).code).toBe(BASE)
    expect(editFlowchart(BASE, { type: 'move-to-group', id: 'a', group: 'nao-existe' }).code).toBe(BASE)
  })

  it('o layout põe os nós do mesmo subgrafo lado a lado em cada camada', () => {
    const code = 'flowchart TB\n  r --> a1 & b1 & a2\n  subgraph A\n    a1\n    a2\n  end'
    const pos = layoutFlowchart(parseFlowchart(code)!)
    const xs = ['a1', 'b1', 'a2'].map((id) => pos.get(id)!.x)
    const [a1, b1, a2] = xs as [number, number, number]
    expect(b1 < Math.min(a1, a2) || b1 > Math.max(a1, a2)).toBe(true)
  })
})
