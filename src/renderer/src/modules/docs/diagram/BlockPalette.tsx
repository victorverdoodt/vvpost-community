import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { DiagramBlock } from '@shared/ipc'
import { renderMermaid } from '../../../design-system/content/Markdown'
import { blockPreviewSource } from './block-preview'
import { t } from '../../../i18n'

/** Como a paleta mostra os blocos: grade com a miniatura de cada um (padrão) ou lista só com o nome. */
export type BlockDisplay = 'grid' | 'list'

const DISPLAY_KEY = 'vvpost.diagram.blocks'
export const savedBlockDisplay = (): BlockDisplay => {
  try {
    return localStorage.getItem(DISPLAY_KEY) === 'list' ? 'list' : 'grid'
  } catch {
    return 'grid'
  }
}
export const rememberBlockDisplay = (display: BlockDisplay): void => {
  try {
    localStorage.setItem(DISPLAY_KEY, display)
  } catch {
    // Sem armazenamento (janela privada, testes): vale só até fechar.
  }
}

/*
 * Miniaturas: uma de cada vez (o Mermaid já enfileira, mas assim a prévia principal não espera a
 * paleta inteira), guardadas pela fonte enquanto o app está aberto. Erro vira null: o bloco mostra o código.
 */
const thumbs = new Map<string, Promise<string | null>>()
let queue: Promise<unknown> = Promise.resolve()
export function blockThumbnail(source: string): Promise<string | null> {
  let hit = thumbs.get(source)
  if (!hit) {
    hit = queue.then(() => renderMermaid(source).then((r) => ('svg' in r ? r.svg : null)))
    queue = hit.catch(() => null)
    thumbs.set(source, hit)
  }
  return hit
}
/** Ícones de plugin mudaram: as miniaturas são desenhadas de novo. */
export function clearBlockThumbnails(): void {
  thumbs.clear()
}

interface PaletteProps {
  groups: [string, DiagramBlock[]][]
  display: BlockDisplay
  icon(id: string): ReactNode
  onInsert(code: string): void
  onDrag(e: DragEvent, code: string): void
}

const tip = (b: DiagramBlock) => `${b.description ? `${b.description}\n` : ''}${b.code}${b.pluginName ? `\n(${b.pluginName})` : ''}`

/** Os blocos da paleta, por grupo, em grade (com miniatura) ou em lista. */
export function BlockPalette({ groups, display, icon, onInsert, onDrag }: PaletteProps) {
  return (
    <>
      {groups.map(([category, items]) => (
        <section key={category} className="mb-3" aria-label={t('Blocos: {category}', { category })}>
          <h3 className="mb-1 font-medium text-muted">{category}</h3>
          <ul className={display === 'grid' ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col gap-0.5'}>
            {items.map((b) => (
              <li key={`${b.pluginId ?? ''}:${b.title}:${b.code}`}>
                {display === 'grid' ? (
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => onDrag(e, b.code)}
                    onClick={() => onInsert(b.code)}
                    title={tip(b)}
                    className="flex w-full cursor-grab flex-col items-stretch gap-1 rounded border border-border-subtle p-1 text-left hover:border-border hover:bg-border/50"
                  >
                    <BlockThumb block={b} />
                    <span className="flex min-w-0 items-center gap-1">
                      {b.icon && icon(b.icon)}
                      <span className="truncate">{b.title}</span>
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => onDrag(e, b.code)}
                    onClick={() => onInsert(b.code)}
                    title={tip(b)}
                    className="flex w-full cursor-grab items-center gap-1.5 rounded px-1.5 py-1 text-left hover:bg-border/50"
                  >
                    {b.icon && icon(b.icon)}
                    <span className="truncate">{b.title}</span>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

/** A miniatura de um bloco: o trecho desenhado num diagrama mínimo, recortado no que foi desenhado. */
function BlockThumb({ block }: { block: DiagramBlock }) {
  const [svg, setSvg] = useState<string | null | undefined>(undefined)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    void blockThumbnail(blockPreviewSource(block.code, block.category)).then((s) => live && setSvg(s))
    return () => {
      live = false
    }
  }, [block.code, block.category])
  useLayoutEffect(() => {
    const el = box.current?.querySelector('svg')
    if (!el) return
    // O Mermaid deixa margem larga (o C4, quase a tela toda): a miniatura mostra só o desenho.
    try {
      const b = el.getBBox()
      if (b.width > 0 && b.height > 0) el.setAttribute('viewBox', `${b.x - 4} ${b.y - 4} ${b.width + 8} ${b.height + 8}`)
    } catch {
      // Sem layout (jsdom): fica o viewBox do Mermaid.
    }
    el.removeAttribute('width')
    el.removeAttribute('height')
    el.style.cssText = 'width:100%;height:100%;max-width:none'
  }, [svg])
  return (
    <div
      ref={box}
      aria-hidden
      className="flex h-14 items-center justify-center overflow-hidden rounded bg-surface/60"
      // O SVG vem do renderMermaid (securityLevel strict, já sanitizado), como na prévia.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    >
      {svg ? undefined : svg === null ? <code className="truncate px-1 text-[10px] text-faint">{block.code.trim()}</code> : null}
    </div>
  )
}
