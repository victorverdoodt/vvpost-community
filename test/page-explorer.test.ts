import { describe, expect, it } from 'vitest'
import { normalizeExplorerItems } from '@vvpost/core/plugins/pages'

describe('seção de página de plugin no Explorador (normalizeExplorerItems)', () => {
  it('aceita { items } ou a lista direto, com dois níveis e só os campos conhecidos', () => {
    const items = normalizeExplorerItems({
      items: [
        { id: 'esperam', label: 'Esperam você', badge: 2, tone: 'warning', route: 'execucoes', extra: 'fora', items: [{ id: 'job-7', label: '#7 Paginação', route: 'execucoes/7', items: [{ id: 'neto', label: 'não entra' }] }] },
        { id: 'uso', label: '  Uso   e custo ', tone: 'roxo' }
      ]
    })
    expect(items).toEqual([
      { id: 'esperam', label: 'Esperam você', badge: '2', tone: 'warning', route: 'execucoes', items: [{ id: 'job-7', label: '#7 Paginação', route: 'execucoes/7' }] },
      { id: 'uso', label: 'Uso e custo' }
    ])
    expect(normalizeExplorerItems([{ id: 'a', label: 'A' }])).toEqual([{ id: 'a', label: 'A' }])
  })

  it('tira item sem id, sem rótulo ou com id repetido, e corta textos longos', () => {
    const items = normalizeExplorerItems([{ id: 'a', label: 'A' }, { id: 'a', label: 'de novo' }, { label: 'sem id' }, { id: 'b' }, null, 'texto', { id: 'c', label: 'x'.repeat(500), badge: '1234567890123456' }])
    expect(items.map((i) => i.id)).toEqual(['a', 'c'])
    expect(items[1]!.label).toHaveLength(120)
    expect(items[1]!.badge).toHaveLength(12)
  })

  it('para em 200 itens no total, contando os filhos', () => {
    const grupo = (g: number) => ({ id: `g${g}`, label: `G${g}`, items: Array.from({ length: 60 }, (_, i) => ({ id: `i${i}`, label: `I${i}` })) })
    const items = normalizeExplorerItems({ items: [0, 1, 2, 3].map(grupo) })
    const total = items.reduce((n, i) => n + 1 + (i.items?.length ?? 0), 0)
    expect(total).toBe(200)
  })

  it('resposta que não é lista nem { items } vira seção vazia', () => {
    expect(normalizeExplorerItems('oi')).toEqual([])
    expect(normalizeExplorerItems({ itens: [] })).toEqual([])
    expect(normalizeExplorerItems(undefined)).toEqual([])
  })
})
