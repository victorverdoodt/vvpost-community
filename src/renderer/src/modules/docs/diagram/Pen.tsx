import { useEffect, useRef, useState, type RefObject } from 'react'
import { Eraser, Highlighter, Pencil, Redo2, Trash2, Undo2 } from 'lucide-react'
import { cx, formatShortcut, IconButton, isEditableTarget } from '../../../design-system'
import { joinInk, simplify, splitInk, strokePath, type Stroke } from '../../../design-system/content/ink'
import { t } from '../../../i18n'
import { emptyInkHistory, penAction, PenShortcut, recordInk, redoInk, undoInk, type InkHistory } from './pen-history'

/**
 * Caneta do editor de diagramas: com ela ligada, a prévia vira uma camada de desenho por cima do
 * diagrama (como riscar num quadro numa reunião). Cada traço entra no código como a linha da camada
 * (ink.ts): salvar o diagrama salva o desenho. Com a caneta ligada, Ctrl+Z desfaz o último traço,
 * Ctrl+Shift+Z (ou Ctrl+Y) refaz, Delete limpa e Esc desliga; no código, as teclas são do editor.
 */

export type PenTool = 'pen' | 'marker' | 'eraser'
export interface PenState {
  on: boolean
  tool: PenTool
  color: string
  /** Espessura na tela, em pixels. */
  size: number
}

export const PEN_COLORS = ['#e5484d', '#f76b15', '#ffc53d', '#30a46c', '#3e8ef7', '#8e4ec6'] as const
export const PEN_SIZES = [2, 5] as const
export const initialPen: PenState = { on: false, tool: 'pen', color: PEN_COLORS[0], size: PEN_SIZES[0] }

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Desenha na prévia (o SVG dentro de `host`) enquanto a caneta está ligada. */
export function usePenDrawing(host: RefObject<HTMLElement | null>, pen: PenState, code: string, onStrokes: (next: Stroke[]) => void) {
  const latest = useRef({ pen, code, onStrokes })
  latest.current = { pen, code, onStrokes }
  useEffect(() => {
    const el = host.current
    if (!el || !pen.on) return
    let drawing: { svg: SVGSVGElement; path: SVGPathElement; points: number[]; inverse: DOMMatrix; stroke: Omit<Stroke, 'p'> } | null = null

    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      const svg = el.querySelector('svg')
      const ctm = svg?.getScreenCTM()
      if (!svg || !ctm) return
      e.preventDefault()
      // Tira o foco do código: os atalhos da caneta (Ctrl+Z) passam a valer para o desenho.
      el.focus({ preventScroll: true })
      const { pen: p, code: c, onStrokes: set } = latest.current
      if (p.tool === 'eraser') {
        const hit = (e.target as Element).closest?.('g.vv-desenho path[data-i]')
        if (!hit) return
        const i = Number(hit.getAttribute('data-i'))
        set(splitInk(c).strokes.filter((_, j) => j !== i))
        hit.remove()
        return
      }
      const inverse = ctm.inverse()
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse)
      // Espessura pedida na tela, convertida para a escala do SVG (a prévia pode estar reduzida ou com zoom).
      const w = Math.max(0.5, Math.round(p.size * Math.hypot(inverse.a, inverse.b) * 10) / 10)
      const stroke: Omit<Stroke, 'p'> = { c: p.color, w, ...(p.tool === 'marker' && { h: 1 as const }) }
      const path = document.createElementNS(SVG_NS, 'path')
      path.setAttribute('fill', 'none')
      path.setAttribute('stroke', stroke.c)
      path.setAttribute('stroke-width', String(stroke.h ? w * 4 : w))
      path.setAttribute('stroke-linecap', 'round')
      path.setAttribute('stroke-linejoin', 'round')
      if (stroke.h) path.setAttribute('stroke-opacity', '0.35')
      svg.append(path)
      drawing = { svg, path, points: [at.x, at.y], inverse, stroke }
      path.setAttribute('d', strokePath(drawing.points))
      el.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!drawing) return
      const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(drawing.inverse)
      drawing.points.push(at.x, at.y)
      drawing.path.setAttribute('d', strokePath(drawing.points))
    }
    const up = () => {
      if (!drawing) return
      const { points, stroke } = drawing
      drawing = null
      const { code: c, onStrokes: set } = latest.current
      set([...splitInk(c).strokes, { ...stroke, p: simplify(points) }])
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
  }, [host, pen.on])
}

/**
 * Mudanças no desenho com desfazer e refazer, e os atalhos da caneta. Os atalhos só valem com a
 * caneta ligada e o foco fora de um campo de texto (no Monaco, Ctrl+Z continua sendo do código).
 */
export function usePenControls(opts: {
  host: RefObject<HTMLElement | null>
  pen: PenState
  onPen(next: PenState): void
  code: string
  onCode(next: string): void
}) {
  const [history, setHistory] = useState<InkHistory>(emptyInkHistory)
  const latest = useRef({ ...opts, history })
  latest.current = { ...opts, history }

  const strokesNow = () => splitInk(latest.current.code).strokes
  const write = (strokes: Stroke[], next: InkHistory) => {
    latest.current.history = next
    setHistory(next)
    const code = joinInk(latest.current.code, strokes)
    // Duas teclas seguidas antes do próximo render leem o código já mudado.
    latest.current.code = code
    latest.current.onCode(code)
  }
  const controls = {
    commit(strokes: Stroke[]) {
      write(strokes, recordInk(latest.current.history, strokesNow()))
    },
    undo() {
      const r = undoInk(latest.current.history, strokesNow())
      if (r) write(r.strokes, r.history)
    },
    redo() {
      const r = redoInk(latest.current.history, strokesNow())
      if (r) write(r.strokes, r.history)
    },
    clear() {
      if (strokesNow().length) controls.commit([])
    },
    canRedo: history.future.length > 0
  }
  const run = useRef(controls)
  run.current = controls

  const { host, pen } = opts
  useEffect(() => {
    if (!pen.on) return
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isEditableTarget(e.target)) return
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return
      // Editor fechado ou noutra aba: as teclas não são dele.
      const el = host.current
      if (!el?.isConnected || !el.offsetParent) return
      const action = penAction(e)
      if (!action) return
      e.preventDefault()
      if (action === 'off') latest.current.onPen({ ...latest.current.pen, on: false })
      else run.current[action]()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [host, pen.on])

  return controls
}

/** Rótulo com o atalho, para o tooltip: "Desfazer o último traço (Ctrl+Z)". */
const withKeys = (label: string, ...keys: string[]) => `${label} (${keys.map((k) => formatShortcut(k)).join(' / ')})`

/** Botões da caneta na barra da prévia: liga e desliga, ferramenta, cor, espessura, desfazer e limpar. */
export function PenToolbar(props: {
  pen: PenState
  onPen(next: PenState): void
  strokes: number
  onUndo(): void
  onRedo(): void
  canRedo: boolean
  onClear(): void
  disabled?: boolean
}) {
  const { pen, onPen } = props
  const set = (patch: Partial<PenState>) => onPen({ ...pen, ...patch, on: true })
  return (
    <div className="flex items-center gap-0.5" role="toolbar" aria-label={t('Caneta')}>
      <IconButton
        label={pen.on ? t('Desligar a caneta') : t('Desenhar por cima do diagrama')}
        title={pen.on ? withKeys(t('Desligar a caneta'), PenShortcut.off) : t('Desenhar por cima do diagrama')}
        aria-keyshortcuts={pen.on ? 'Escape' : undefined}
        aria-pressed={pen.on} disabled={props.disabled} onClick={() => onPen({ ...pen, on: !pen.on })} active={pen.on}>
        <Pencil size={12} aria-hidden />
      </IconButton>
      {pen.on && (
        <>
          <IconButton label={t('Marca-texto')} aria-pressed={pen.tool === 'marker'} onClick={() => set({ tool: pen.tool === 'marker' ? 'pen' : 'marker' })} active={pen.tool === 'marker'}>
            <Highlighter size={12} aria-hidden />
          </IconButton>
          <IconButton label={t('Borracha: clique num traço para apagar')} aria-pressed={pen.tool === 'eraser'} onClick={() => set({ tool: pen.tool === 'eraser' ? 'pen' : 'eraser' })} active={pen.tool === 'eraser'}>
            <Eraser size={12} aria-hidden />
          </IconButton>
          <span className="mx-1 flex items-center gap-0.5" role="radiogroup" aria-label={t('Cor da caneta')}>
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={pen.color === c}
                aria-label={t('Cor {cor}', { cor: c })}
                onClick={() => set({ color: c, tool: pen.tool === 'eraser' ? 'pen' : pen.tool })}
                className={cx('size-3.5 rounded-full border', pen.color === c ? 'border-fg' : 'border-transparent')}
                style={{ background: c }}
              />
            ))}
          </span>
          {PEN_SIZES.map((s) => (
            <IconButton key={s} label={s === PEN_SIZES[0] ? t('Traço fino') : t('Traço grosso')} aria-pressed={pen.size === s} onClick={() => set({ size: s })} active={pen.size === s}>
              <span className="block rounded-full bg-current" style={{ width: s + 3, height: s + 3 }} aria-hidden />
            </IconButton>
          ))}
          <IconButton
            label={t('Desfazer o último traço')}
            title={withKeys(t('Desfazer o último traço'), PenShortcut.undo)}
            aria-keyshortcuts="Control+Z"
            disabled={!props.strokes}
            onClick={props.onUndo}
          >
            <Undo2 size={12} aria-hidden />
          </IconButton>
          <IconButton
            label={t('Refazer o traço')}
            title={withKeys(t('Refazer o traço'), PenShortcut.redo, PenShortcut.redoAlt)}
            aria-keyshortcuts="Control+Shift+Z Control+Y"
            disabled={!props.canRedo}
            onClick={props.onRedo}
          >
            <Redo2 size={12} aria-hidden />
          </IconButton>
          <IconButton
            label={t('Apagar o desenho')}
            title={withKeys(t('Apagar o desenho'), PenShortcut.clear)}
            aria-keyshortcuts="Delete"
            disabled={!props.strokes}
            onClick={props.onClear}
          >
            <Trash2 size={12} aria-hidden />
          </IconButton>
        </>
      )}
    </div>
  )
}
