import { describe, expect, it } from 'vitest'
import { editState, endId, parseState, startId } from '../packages/core/src/docs/mermaid-state'

const BASE = [
  'stateDiagram-v2',
  '  direction LR',
  '  [*] --> Pendente',
  '  Pendente --> Pago : pagou',
  '  state "Em entrega" as Entrega',
  '  Pago --> Entrega',
  '  state Entrega {',
  '    [*] --> Saiu',
  '    Saiu --> [*]',
  '  }',
  '  Entrega --> [*]',
  '  note right of Pago : nota',
  '  state se <<choice>>',
  '  classDef ruim fill:#f00'
].join('\n')

const lines = (code: string) => code.split('\n')

describe('diagrama de estados como modelo do editor visual', () => {
  it('lê estados, início e fim por escopo, compostos, escolha e transições', () => {
    const m = parseState(BASE)!
    expect(m.direction).toBe('LR')
    expect(m.nodes.map((n) => [n.id, n.label, n.kind, n.group ?? null])).toEqual([
      ['[*]', '[*]', 'start', null],
      ['Pendente', 'Pendente', 'state', null],
      ['Pago', 'Pago', 'state', null],
      ['Entrega', 'Em entrega', 'state', null],
      [startId('Entrega'), startId('Entrega'), 'start', 'Entrega'],
      ['Saiu', 'Saiu', 'state', 'Entrega'],
      [endId('Entrega'), endId('Entrega'), 'end', 'Entrega'],
      [endId(), endId(), 'end', null],
      ['se', 'se', 'choice', null]
    ])
    expect(m.groups).toEqual([{ id: 'Entrega', label: 'Em entrega' }])
    expect(m.edges.map((e) => [e.from, e.to, e.label ?? null])).toEqual([
      ['[*]', 'Pendente', null],
      ['Pendente', 'Pago', 'pagou'],
      ['Pago', 'Entrega', null],
      [startId('Entrega'), 'Saiu', null],
      ['Saiu', endId('Entrega'), null],
      ['Entrega', endId(), null]
    ])
    expect(m.opaque).toEqual([])
    expect(parseState('flowchart LR\n a-->b')).toBeNull()
    // Descrição e nota de várias linhas.
    const desc = parseState('stateDiagram\n  A : esperando\n  note left of A\n    várias\n    linhas\n  end note\n  A --> B')!
    expect(desc.nodes.map((n) => [n.id, n.label])).toEqual([
      ['A', 'esperando'],
      ['B', 'B']
    ])
    expect(desc.opaque).toEqual([])
  })

  it('estado novo entra depois do último conteúdo de cima, antes do classDef', () => {
    const r = editState(BASE, { type: 'add-state', label: 'Aguardando pagamento' })
    expect(r.id).toBe('AguardandoPagamento')
    expect(lines(r.code).slice(-3)).toEqual(['  state se <<choice>>', '  state "Aguardando pagamento" as AguardandoPagamento', '  classDef ruim fill:#f00'])
    expect(lines(editState(BASE, { type: 'add-state', label: 'Fila', kind: 'fork' }).code)).toContain('  state Fila <<fork>>')
  })

  it('renomear usa a declaração, a descrição ou cria a declaração no escopo do estado', () => {
    expect(lines(editState(BASE, { type: 'rename-state', id: 'Entrega', label: 'Saiu "agora"' }).code)[4]).toBe(`  state "Saiu 'agora'" as Entrega`)
    expect(editState('stateDiagram-v2\n  A : velho\n  A --> B', { type: 'rename-state', id: 'A', label: 'novo' }).code).toBe('stateDiagram-v2\n  A : novo\n  A --> B')
    const inside = editState(BASE, { type: 'rename-state', id: 'Saiu', label: 'Saiu para entrega' }).code
    expect(lines(inside).slice(7, 11)).toEqual(['    [*] --> Saiu', '    Saiu --> [*]', '    state "Saiu para entrega" as Saiu', '  }'])
    expect(parseState(inside)!.nodes.find((n) => n.id === 'Saiu')!.group).toBe('Entrega')
  })

  it('tipo do estado: escolha, fork, join e de volta', () => {
    expect(lines(editState(BASE, { type: 'set-kind', id: 'se', kind: 'state' }).code)).toContain('  state se')
    expect(lines(editState(BASE, { type: 'set-kind', id: 'Pago', kind: 'join' }).code)).toContain('  state Pago <<join>>')
    expect(lines(editState(BASE, { type: 'set-kind', id: 'Entrega', kind: 'choice' }).code)[4]).toBe('  state "Em entrega" as Entrega <<choice>>')
  })

  it('remover leva transições, declaração e nota de uma linha; composto não sai por aqui', () => {
    const code = editState(BASE, { type: 'remove-state', id: 'Pago' }).code
    expect(code).not.toMatch(/Pago/)
    expect(editState(BASE, { type: 'remove-state', id: 'Entrega' }).code).toBe(BASE)
    // Tirar o fim tira as transições até ele.
    expect(editState(BASE, { type: 'remove-state', id: endId() }).code).not.toContain('Entrega --> [*]')
  })

  it('transições: nova (com início e fim no escopo), texto, religar e remover', () => {
    expect(lines(editState(BASE, { type: 'add-transition', from: 'Pendente', to: endId(), label: 'desistiu' }).code)).toContain('  Pendente --> [*] : desistiu')
    const scoped = editState(BASE, { type: 'add-transition', from: 'Saiu', to: endId('Entrega') }).code
    expect(lines(scoped).slice(7, 11)).toEqual(['    [*] --> Saiu', '    Saiu --> [*]', '    Saiu --> [*]', '  }'])
    // Início que ainda não existe é criado pela transição.
    expect(editState('stateDiagram-v2\n  A', { type: 'add-transition', from: startId(), to: 'A' }).code).toBe('stateDiagram-v2\n  A\n  [*] --> A')
    // Do fim ou para o início não vale.
    expect(editState(BASE, { type: 'add-transition', from: endId(), to: 'Pago' }).code).toBe(BASE)
    expect(lines(editState(BASE, { type: 'transition-label', index: 1, label: 'pix' }).code)[3]).toBe('  Pendente --> Pago : pix')
    expect(lines(editState(BASE, { type: 'transition-label', index: 1, label: '' }).code)[3]).toBe('  Pendente --> Pago')
    expect(lines(editState(BASE, { type: 'reconnect-transition', index: 1, from: 'Pendente', to: 'se' }).code)[3]).toBe('  Pendente --> se : pagou')
    expect(parseState(editState(BASE, { type: 'remove-transition', index: 1 }).code)!.edges).toHaveLength(5)
  })

  it('direção troca a linha de cima ou entra logo depois do cabeçalho', () => {
    expect(lines(editState(BASE, { type: 'direction', direction: 'TB' }).code)[1]).toBe('  direction TB')
    expect(editState('stateDiagram-v2\n  A --> B', { type: 'direction', direction: 'LR' }).code).toBe('stateDiagram-v2\n  direction LR\n  A --> B')
  })

  it('estado novo depois de um composto no fim fica fora dele', () => {
    const code = 'stateDiagram-v2\n  [*] --> A\n  state C {\n    [*] --> B\n  }'
    const r = editState(code, { type: 'add-state', label: 'Novo' })
    expect(lines(r.code)).toEqual(['stateDiagram-v2', '  [*] --> A', '  state C {', '    [*] --> B', '  }', '  Novo'])
    expect(parseState(r.code)!.nodes.find((n) => n.id === 'Novo')!.group).toBeUndefined()
    // Com o composto dado, nasce dentro dele.
    const inside = editState(code, { type: 'add-state', label: 'Dentro', group: 'C' }).code
    expect(lines(inside).slice(3, 6)).toEqual(['    [*] --> B', '    Dentro', '  }'])
  })
})

describe('estados compostos editados pelo visual', () => {
  const FLOW = [
    'stateDiagram-v2',
    '  [*] --> Pendente',
    '  Pendente --> Pago : pagou',
    '  state Entrega {',
    '    [*] --> Saiu',
    '    Saiu --> [*]',
    '  }',
    '  Pago --> Entrega'
  ].join('\n')
  const groupOf = (code: string, id: string) => parseState(code)!.nodes.find((n) => n.id === id)?.group ?? null

  it('composto novo envolve os estados dados, com a transição entre eles dentro e o início de fora ligado depois do bloco', () => {
    const r = editState(FLOW, { type: 'add-composite', label: 'Pagamento', states: ['Pendente', 'Pago'] })
    expect(r.id).toBe('Pagamento')
    expect(lines(r.code)).toEqual([
      'stateDiagram-v2',
      '  state Entrega {',
      '    [*] --> Saiu',
      '    Saiu --> [*]',
      '  }',
      '  state Pagamento {',
      '    Pendente',
      '    Pago',
      '    Pendente --> Pago : pagou',
      '  }',
      '  [*] --> Pendente',
      '  Pago --> Entrega'
    ])
    expect(groupOf(r.code, 'Pendente')).toBe('Pagamento')
    expect(groupOf(r.code, 'Pago')).toBe('Pagamento')
    expect(parseState(r.code)!.groups.map((g) => g.id)).toEqual(['Entrega', 'Pagamento'])
    // Vazio e com título que não é id.
    expect(lines(editState(FLOW, { type: 'add-composite', label: 'Em análise' }).code).slice(-2)).toEqual(['  state "Em análise" as EmAnalise {', '  }'])
  })

  it('mover um estado para dentro e para fora leva as linhas que o citam', () => {
    const into = editState(FLOW, { type: 'move-to-composite', id: 'Pago', group: 'Entrega' }).code
    expect(groupOf(into, 'Pago')).toBe('Entrega')
    expect(lines(into).slice(3, 7)).toEqual(['    [*] --> Saiu', '    Saiu --> [*]', '    Pago', '  }'])
    // As transições com estados de fora vão para depois do bloco: o estado continua morando nele.
    expect(lines(into).slice(-2)).toEqual(['  Pendente --> Pago : pagou', '  Pago --> Entrega'])
    const out = editState(into, { type: 'move-to-composite', id: 'Pago', group: null }).code
    expect(groupOf(out, 'Pago')).toBeNull()
    expect(parseState(out)!.edges).toHaveLength(parseState(FLOW)!.edges.length)
    // Sair do composto tira a transição com o início e o fim dele.
    const saiu = editState(FLOW, { type: 'move-to-composite', id: 'Saiu', group: null }).code
    expect(groupOf(saiu, 'Saiu')).toBeNull()
    expect(saiu).not.toMatch(/\[\*\] --> Saiu|Saiu --> \[\*\]/)
    // Composto e início/fim não se movem; destino que não existe não muda nada.
    expect(editState(FLOW, { type: 'move-to-composite', id: 'Entrega', group: null }).code).toBe(FLOW)
    expect(editState(FLOW, { type: 'move-to-composite', id: 'Pago', group: 'Nada' }).code).toBe(FLOW)
  })

  it('renomear o composto troca a linha do bloco', () => {
    const r = editState(FLOW, { type: 'rename-composite', id: 'Entrega', label: 'Em entrega' }).code
    expect(lines(r)[3]).toBe('  state "Em entrega" as Entrega {')
    expect(parseState(r)!.groups[0]!.label).toBe('Em entrega')
    expect(lines(editState(r, { type: 'rename-composite', id: 'Entrega', label: 'Entrega' }).code)[3]).toBe('  state Entrega {')
  })

  it('desfazer o composto sobe os estados de dentro, tira o início e o fim dele e não perde estado', () => {
    const r = editState(FLOW, { type: 'remove-composite', id: 'Entrega' }).code
    expect(lines(r)).toEqual(['stateDiagram-v2', '  [*] --> Pendente', '  Pendente --> Pago : pagou', '  Saiu', '  Pago --> Entrega'])
    expect(parseState(r)!.groups).toEqual([])
    // Composto de dentro de outro sobe para o de fora, com o recuo de lá.
    const nested = 'stateDiagram-v2\n  state A {\n    state B {\n      x --> y\n    }\n  }'
    expect(editState(nested, { type: 'remove-composite', id: 'B' }).code).toBe('stateDiagram-v2\n  state A {\n    x --> y\n  }')
    expect(groupOf(editState(nested, { type: 'remove-composite', id: 'B' }).code, 'x')).toBe('A')
  })
})
