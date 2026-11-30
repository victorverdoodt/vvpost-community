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
})
