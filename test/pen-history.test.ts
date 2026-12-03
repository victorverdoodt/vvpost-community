import { describe, expect, it } from 'vitest'
import type { Stroke } from '../src/renderer/src/design-system/content/ink'
import { emptyInkHistory, panelAction, penAction, recordInk, redoInk, undoInk } from '../src/renderer/src/modules/docs/diagram/pen-history'

const a: Stroke = { c: '#e5484d', w: 2, p: [0, 0, 10, 10] }
const b: Stroke = { c: '#3e8ef7', w: 2, p: [5, 5, 20, 20] }
const key = (key: string, mods: { ctrl?: boolean; meta?: boolean; shift?: boolean; alt?: boolean } = {}) => ({
  key,
  ctrlKey: !!mods.ctrl,
  metaKey: !!mods.meta,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt
})

describe('desfazer e refazer da caneta', () => {
  it('desfaz e refaz traços na ordem', () => {
    let h = recordInk(emptyInkHistory, [])
    h = recordInk(h, [a])
    const u1 = undoInk(h, [a, b])!
    expect(u1.strokes).toEqual([a])
    const u2 = undoInk(u1.history, u1.strokes)!
    expect(u2.strokes).toEqual([])
    const r1 = redoInk(u2.history, u2.strokes)!
    expect(r1.strokes).toEqual([a])
    const r2 = redoInk(r1.history, r1.strokes)!
    expect(r2.strokes).toEqual([a, b])
    expect(redoInk(r2.history, r2.strokes)).toBeNull()
  })

  it('desfaz o limpar de uma vez', () => {
    const h = recordInk(emptyInkHistory, [a, b])
    expect(undoInk(h, [])!.strokes).toEqual([a, b])
  })

  it('sem passo guardado, tira o último traço que veio do arquivo; sem traço, não faz nada', () => {
    expect(undoInk(emptyInkHistory, [a, b])!.strokes).toEqual([a])
    expect(undoInk(emptyInkHistory, [])).toBeNull()
  })

  it('um traço novo esquece o que dava para refazer', () => {
    const u = undoInk(recordInk(emptyInkHistory, []), [a])!
    expect(u.history.future).toHaveLength(1)
    expect(recordInk(u.history, []).future).toEqual([])
  })
})

describe('atalhos da caneta e dos painéis', () => {
  it('Ctrl+Z desfaz, Ctrl+Shift+Z e Ctrl+Y refazem, Delete limpa, Esc desliga', () => {
    expect(penAction(key('z', { ctrl: true }), false)).toBe('undo')
    expect(penAction(key('Z', { ctrl: true, shift: true }), false)).toBe('redo')
    expect(penAction(key('y', { ctrl: true }), false)).toBe('redo')
    expect(penAction(key('Delete'), false)).toBe('clear')
    expect(penAction(key('Backspace'), false)).toBe('clear')
    expect(penAction(key('Escape'), false)).toBe('off')
    expect(penAction(key('z'), false)).toBeNull()
    expect(penAction(key('z', { ctrl: true, alt: true }), false)).toBeNull()
  })

  it('no macOS é Cmd', () => {
    expect(penAction(key('z', { meta: true }), true)).toBe('undo')
    expect(penAction(key('z', { ctrl: true }), true)).toBeNull()
  })

  it('Ctrl+B esconde a paleta e Ctrl+J o código', () => {
    expect(panelAction(key('b', { ctrl: true }), false)).toBe('palette')
    expect(panelAction(key('j', { ctrl: true }), false)).toBe('code')
    expect(panelAction(key('b'), false)).toBeNull()
  })
})
