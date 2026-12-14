import { describe, expect, it } from 'vitest'
import { editSequence, parseSequence } from '../packages/core/src/docs/mermaid-sequence'

const BASE = ['sequenceDiagram', '  autonumber', '  participant C as Cliente', '  C->>API: POST /pedidos', '  loop até pagar', '    API-->>C: 202', '  end', '  Note over C,API: fim'].join('\n')

describe('sequência Mermaid como modelo do editor visual', () => {
  it('lê participantes (declarados e implícitos) e mensagens com profundidade', () => {
    const m = parseSequence(BASE)!
    expect(m.participants).toEqual([
      { id: 'C', label: 'Cliente', kind: 'participant', line: 2 },
      { id: 'API', label: 'API', kind: 'participant' }
    ])
    expect(m.messages.map((x) => [x.from, x.arrow, x.to, x.text, x.depth])).toEqual([
      ['C', '->>', 'API', 'POST /pedidos', 0],
      ['API', '-->>', 'C', '202', 1]
    ])
    expect(parseSequence('flowchart LR\n a-->b')).toBeNull()
  })

  it('novo participante entra declarado, na ordem atual, depois do autonumber', () => {
    const r = editSequence(BASE, { type: 'add-participant', label: 'Banco de dados' })
    expect(r.id).toBe('Bancodedados')
    expect(r.code.split('\n').slice(0, 6)).toEqual([
      'sequenceDiagram',
      '  autonumber',
      '  participant C as Cliente',
      '  participant API',
      '  participant Bancodedados as Banco de dados',
      '  C->>API: POST /pedidos'
    ])
  })

  it('arrastar a coluna reordena as declarações', () => {
    const code = editSequence(BASE, { type: 'move-participant', id: 'API', to: 0 }).code
    expect(parseSequence(code)!.participants.map((p) => p.id)).toEqual(['API', 'C'])
    expect(code.split('\n').slice(1, 4)).toEqual(['  autonumber', '  participant API', '  participant C as Cliente'])
  })

  it('renomear muda só o "as" da declaração', () => {
    expect(editSequence(BASE, { type: 'rename-participant', id: 'C', label: 'App' }).code.split('\n')[2]).toBe('  participant C as App')
  })

  it('mensagem nova, editada, movida e removida', () => {
    const add = editSequence(BASE, { type: 'add-message', from: 'API', to: 'C', text: 'ok; pronto', after: 0 }).code
    expect(add.split('\n')[4]).toBe('  API->>C: ok#59; pronto')
    const edited = editSequence(BASE, { type: 'edit-message', index: 0, text: 'GET /x', arrow: '-->>' }).code
    expect(edited.split('\n')[3]).toBe('  C-->>API: GET /x')
    const moved = editSequence(BASE, { type: 'move-message', index: 0, to: 1 }).code
    expect(parseSequence(moved)!.messages.map((m) => m.text)).toEqual(['202', 'POST /pedidos'])
    expect(moved.split('\n')[5]).toBe('    C->>API: POST /pedidos')
    const removed = editSequence(BASE, { type: 'remove-message', index: 1 }).code
    expect(parseSequence(removed)!.messages).toHaveLength(1)
  })

  it('remover participante leva as mensagens e notas dele', () => {
    const code = editSequence(BASE, { type: 'remove-participant', id: 'C' }).code
    expect(code).toBe(['sequenceDiagram', '  autonumber', '  loop até pagar', '  end'].join('\n'))
  })

  describe('blocos (loop, alt, opt...)', () => {
    const B = ['sequenceDiagram', '  participant C', '  C->>API: a', '  loop até pagar', '    API-->>C: b', '  end', '  C->>API: c', '  alt ok', '    API-->>C: d', '  else erro', '    API-->>C: e', '  end'].join('\n')

    it('lê os blocos com os ramos e diz em que bloco cada mensagem está', () => {
      const m = parseSequence(B)!
      expect(m.blocks.map((b) => [b.kind, b.label, b.line, b.end, b.depth, b.branches])).toEqual([
        ['loop', 'até pagar', 3, 5, 0, []],
        ['alt', 'ok', 7, 11, 0, [{ line: 9, label: 'erro' }]]
      ])
      expect(m.messages.map((x) => x.block ?? null)).toEqual([null, 0, null, 1, 1])
      // box agrupa participantes: conta o end, mas não é bloco de mensagens.
      expect(parseSequence('sequenceDiagram\n  box Nuvem\n    participant A\n  end\n  A->>B: x')!.blocks).toEqual([])
    })

    it('envolver mensagens num bloco recua o trecho e não corta outro bloco ao meio', () => {
      expect(editSequence(B, { type: 'wrap-block', kind: 'opt', label: 'se der', from: 0, to: 1 }).code.split('\n').slice(2, 8)).toEqual([
        '  opt se der',
        '    C->>API: a',
        '    loop até pagar',
        '      API-->>C: b',
        '    end',
        '  end'
      ])
      // Do primeiro ramo ao segundo do alt: o alt inteiro entra.
      const across = parseSequence(editSequence(B, { type: 'wrap-block', kind: 'loop', label: '', from: 3, to: 4 }).code)!
      expect(across.blocks.map((b) => [b.kind, b.parent ?? null])).toEqual([
        ['loop', null],
        ['loop', null],
        ['alt', 1]
      ])
    })

    it('trocar tipo e texto, ramo novo e desfazer', () => {
      const par = editSequence(B, { type: 'edit-block', index: 1, kind: 'par', label: 'juntos' }).code
      expect(par.split('\n').slice(7, 10)).toEqual(['  par juntos', '    API-->>C: d', '  and erro'])
      // Bloco com ramos não vira um tipo sem ramos.
      expect(editSequence(B, { type: 'edit-block', index: 1, kind: 'loop' }).code).toBe(B)
      expect(editSequence(B, { type: 'add-branch', index: 1, label: 'timeout' }).code.split('\n').slice(10, 13)).toEqual(['    API-->>C: e', '  else timeout', '  end'])
      expect(editSequence(B, { type: 'add-branch', index: 0, label: 'x' }).code).toBe(B)
      expect(editSequence(B, { type: 'edit-branch', index: 1, branch: 0, label: 'falhou' }).code.split('\n')[9]).toBe('  else falhou')
      expect(editSequence(B, { type: 'unwrap-block', index: 1 }).code.split('\n').slice(6)).toEqual(['  C->>API: c', '  API-->>C: d', '  API-->>C: e'])
    })

    it('arrastar a mensagem para o cabeçalho ou para o ramo leva ela para dentro', () => {
      const intoElse = parseSequence(editSequence(B, { type: 'move-into-block', index: 0, block: 1, branch: 0 }).code)!
      expect(intoElse.messages.map((m) => [m.text, m.block ?? null])).toEqual([
        ['b', 0],
        ['c', null],
        ['d', 1],
        ['a', 1],
        ['e', 1]
      ])
      const intoLoop = editSequence(B, { type: 'move-into-block', index: 4, block: 0 }).code
      expect(intoLoop.split('\n').slice(3, 7)).toEqual(['  loop até pagar', '    API-->>C: e', '    API-->>C: b', '  end'])
    })
  })
})
