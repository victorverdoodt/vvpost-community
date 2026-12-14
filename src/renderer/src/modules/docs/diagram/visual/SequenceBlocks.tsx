import { useState, type DragEvent } from 'react'
import { SEQ_BRANCH, type SeqBlock, type SeqBlockKind, type SeqMessage, type SequenceModel } from '@vvpost/core/docs/mermaid-sequence'
import { cx } from '../../../../design-system'
import { t } from '../../../../i18n'

const MESSAGE_H = 40
const HEAD_H = 22
const END_H = 10
const INSET = 8

export type Row =
  | { type: 'message'; message: SeqMessage; top: number }
  | {
      type: 'block'
      block: SeqBlock
      top: number
      bottom: number
      branches: number[]
    }

/** Nome de cada tipo de bloco na barra (a palavra do Mermaid fica no código). */
export const blockTitle = (kind: SeqBlockKind): string =>
  ({
    loop: t('loop: repetição'),
    alt: t('alt: alternativas'),
    opt: t('opt: opcional'),
    par: t('par: em paralelo'),
    critical: t('critical: região crítica'),
    break: t('break: interrompe'),
    rect: 'rect'
  })[kind]

/**
 * O quadro em linhas, na ordem do código: cada mensagem é uma linha, e cada bloco ocupa uma linha
 * de cabeçalho, uma por ramo e uma fina no `end`. Devolve onde cada coisa fica e a altura total.
 */
export function sequenceRows(model: SequenceModel): {
  rows: Row[]
  height: number
} {
  type Mark = { line: number; h: number; at(y: number): void }
  const rows: Row[] = []
  const marks: Mark[] = []
  for (const message of model.messages)
    marks.push({
      line: message.line,
      h: MESSAGE_H,
      at: (top) => rows.push({ type: 'message', message, top })
    })
  for (const block of model.blocks) {
    const row: Extract<Row, { type: 'block' }> = {
      type: 'block',
      block,
      top: 0,
      bottom: 0,
      branches: []
    }
    rows.push(row)
    marks.push({ line: block.line, h: HEAD_H, at: (y) => (row.top = y) })
    block.branches.forEach((b) => marks.push({ line: b.line, h: HEAD_H, at: (y) => row.branches.push(y) }))
    marks.push({
      line: block.end,
      h: END_H,
      at: (y) => (row.bottom = y + END_H)
    })
  }
  let y = 0
  for (const m of marks.sort((a, b) => a.line - b.line)) {
    m.at(y)
    y += m.h
  }
  return { rows, height: y }
}

/**
 * Moldura de um bloco (loop, alt...) em volta das linhas dele: o cabeçalho e cada ramo escolhem o
 * bloco e recebem a mensagem arrastada (ela vai para o começo do bloco ou do ramo).
 */
export function BlockFrame(props: {
  row: Extract<Row, { type: 'block' }>
  /** null: não escolhido; -1: o bloco; n: o ramo n. */
  selected: number | null
  onSelect(branch: number): void
  onDropMessage(index: number, branch: number): void
  accepts(e: DragEvent): boolean
  readMessage(e: DragEvent): string
}) {
  const { block, top, bottom, branches } = props.row
  const [over, setOver] = useState<number | null>(null)
  const inset = block.depth * INSET + 2
  const target = (branch: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!props.accepts(e)) return
      e.preventDefault()
      setOver(branch)
    },
    onDragLeave: () => setOver((o) => (o === branch ? null : o)),
    onDrop: (e: DragEvent) => {
      setOver(null)
      const index = props.readMessage(e)
      if (index === '') return
      e.preventDefault()
      props.onDropMessage(Number(index), branch)
    },
    onClick: () => props.onSelect(branch)
  })
  const label = (kind: string, text: string) => (
    <>
      <span className="font-mono font-semibold">{kind}</span>
      {text && <span className="truncate">{block.kind === 'rect' ? text : `[${text}]`}</span>}
    </>
  )
  return (
    <div
      data-testid={`visual-block-${block.index}`}
      className={cx('pointer-events-none absolute rounded border', props.selected !== null ? 'border-accent' : 'border-fg/30')}
      style={{
        top,
        height: Math.max(bottom - top, HEAD_H),
        left: inset,
        right: inset
      }}
    >
      <div
        role="button"
        tabIndex={-1}
        aria-label={t('Bloco {tipo} {texto}', {
          tipo: block.kind,
          texto: block.label
        })}
        {...target(-1)}
        className={cx(
          'pointer-events-auto flex h-[22px] max-w-[60%] cursor-pointer items-center gap-1 rounded-br border-r border-b px-1.5 text-[11px]',
          props.selected === -1 || over === -1 ? 'border-accent bg-accent/15' : 'border-fg/30 bg-panel'
        )}
      >
        {label(block.kind, block.label)}
      </div>
      {branches.map((y, b) => (
        <div
          key={b}
          role="button"
          tabIndex={-1}
          data-testid={`visual-branch-${block.index}-${b}`}
          {...target(b)}
          className={cx(
            'pointer-events-auto absolute inset-x-0 flex h-[22px] cursor-pointer items-center gap-1 border-t border-dashed px-1.5 text-[11px]',
            props.selected === b || over === b ? 'border-accent bg-accent/15' : 'border-fg/30'
          )}
          style={{ top: y - top }}
        >
          {label(SEQ_BRANCH[block.kind] ?? '', block.branches[b]?.label ?? '')}
        </div>
      ))}
    </div>
  )
}
