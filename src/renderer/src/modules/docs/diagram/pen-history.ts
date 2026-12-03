import type { Stroke } from '../../../design-system/content/ink'
import { matchesShortcut, type KeyLike } from '../../../design-system/navigation/shortcuts'

/**
 * Desfazer e refazer da caneta: cada mudança no desenho (traço, borracha, limpar) guarda os traços
 * de antes. Ctrl+Z volta um passo; sem passo guardado (traços que vieram do arquivo), tira o último
 * traço. Refazer volta o que o desfazer tirou, até o próximo traço novo.
 */
export interface InkHistory {
  past: Stroke[][]
  future: Stroke[][]
}

export const emptyInkHistory: InkHistory = { past: [], future: [] }
const LIMIT = 100

/** Guarda os traços de antes de uma mudança; um traço novo esquece o que dava para refazer. */
export function recordInk(h: InkHistory, before: Stroke[]): InkHistory {
  return { past: [...h.past, before].slice(-LIMIT), future: [] }
}

export function undoInk(h: InkHistory, now: Stroke[]): { history: InkHistory; strokes: Stroke[] } | null {
  const previous = h.past.at(-1)
  if (previous) return { history: { past: h.past.slice(0, -1), future: [...h.future, now] }, strokes: previous }
  if (!now.length) return null
  return { history: { past: [], future: [...h.future, now] }, strokes: now.slice(0, -1) }
}

export function redoInk(h: InkHistory, now: Stroke[]): { history: InkHistory; strokes: Stroke[] } | null {
  const next = h.future.at(-1)
  if (!next) return null
  return { history: { past: [...h.past, now], future: h.future.slice(0, -1) }, strokes: next }
}

/** Atalhos da caneta, só com ela ligada. `Mod` é Ctrl (Cmd no macOS). */
export const PenShortcut = {
  undo: 'Mod+Z',
  redo: 'Mod+Shift+Z',
  redoAlt: 'Mod+Y',
  clear: 'Delete',
  off: 'Escape'
} as const

export type PenAction = 'undo' | 'redo' | 'clear' | 'off'

export function penAction(e: KeyLike, mac?: boolean): PenAction | null {
  if (matchesShortcut(e, PenShortcut.undo, mac)) return 'undo'
  if (matchesShortcut(e, PenShortcut.redo, mac) || matchesShortcut(e, PenShortcut.redoAlt, mac)) return 'redo'
  if (matchesShortcut(e, PenShortcut.clear, mac) || matchesShortcut(e, 'Backspace', mac)) return 'clear'
  if (matchesShortcut(e, PenShortcut.off, mac)) return 'off'
  return null
}

/** Painéis do editor que dá para esconder, para sobrar espaço para a prévia e a caneta. */
export const PanelShortcut = { palette: 'Mod+B', code: 'Mod+J' } as const

export function panelAction(e: KeyLike, mac?: boolean): 'palette' | 'code' | null {
  if (matchesShortcut(e, PanelShortcut.palette, mac)) return 'palette'
  if (matchesShortcut(e, PanelShortcut.code, mac)) return 'code'
  return null
}
