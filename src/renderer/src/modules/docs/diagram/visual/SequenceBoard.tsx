import { useCallback, useMemo, useRef, useState, type DragEvent } from 'react'
import { GripVertical, Plus, Trash2, Ungroup, User } from 'lucide-react'
import { editSequence, parseSequence, SEQ_ARROWS, SEQ_BLOCK_KINDS, SEQ_BRANCH, type SeqEdit } from '@vvpost/core/docs/mermaid-sequence'
import { Button, controlClass, cx, usePromptDialog } from '../../../../design-system'
import { InlineText, VisualBar } from './VisualBar'
import { BlockFrame, blockTitle, sequenceRows, type Row } from './SequenceBlocks'
import { t } from '../../../../i18n'

const PARTICIPANT = 'application/x-vvpost-seq-participant'
const LINK = 'application/x-vvpost-seq-link'
const MESSAGE = 'application/x-vvpost-seq-message'
const COLUMN = 150

type Selection =
  | { kind: 'participant'; id: string }
  /** Mensagem escolhida; com Shift, `to` estende até outra (para envolver as duas num bloco). */
  | { kind: 'message'; index: number; to?: number }
  | { kind: 'block'; index: number }
  | { kind: 'branch'; index: number; branch: number }
  | null

/**
 * Diagrama de sequência como quadro: colunas dos participantes e uma linha por mensagem. Arrastar a
 * coluna reordena, arrastar o ponto de uma coluna até outra cria a mensagem, arrastar a mensagem
 * muda a ordem, e Delete exclui o que está escolhido. Tudo vira edição no código (editSequence).
 */
export default function SequenceBoard(props: { code: string; onChange(code: string): void; onReveal(text: string): void }) {
  const dialog = usePromptDialog()
  const model = useMemo(() => parseSequence(props.code), [props.code])
  const [selection, setSelection] = useState<Selection>(null)
  const [over, setOver] = useState<string | null>(null)
  const latest = useRef(props)
  latest.current = props

  const apply = useCallback((edit: SeqEdit) => {
    const r = editSequence(latest.current.code, edit)
    if (r.code !== latest.current.code) latest.current.onChange(r.code)
    return r
  }, [])

  if (!model) return null
  const { participants, messages, blocks } = model
  const { rows, height } = sequenceRows(model)
  const col = new Map(participants.map((p, i) => [p.id, i]))
  const width = Math.max(1, participants.length) * COLUMN
  const participant = selection?.kind === 'participant' ? participants.find((p) => p.id === selection.id) : undefined
  const message = selection?.kind === 'message' ? messages[selection.index] : undefined
  const range =
    message && selection?.kind === 'message'
      ? [Math.min(message.index, selection.to ?? message.index), Math.max(message.index, selection.to ?? message.index)]
      : undefined
  const block = selection?.kind === 'block' || selection?.kind === 'branch' ? blocks[selection.index] : undefined
  const branch = selection?.kind === 'branch' && block ? block.branches[selection.branch] : undefined

  const removeSelected = () => {
    if (participant) apply({ type: 'remove-participant', id: participant.id })
    else if (message) apply({ type: 'remove-message', index: message.index })
    else if (block) apply({ type: 'unwrap-block', index: block.index })
    setSelection(null)
  }

  const dropOnParticipant = (e: DragEvent, id: string) => {
    setOver(null)
    const moving = e.dataTransfer.getData(PARTICIPANT)
    const from = e.dataTransfer.getData(LINK)
    if (moving && moving !== id) {
      e.preventDefault()
      apply({ type: 'move-participant', id: moving, to: col.get(id)! })
    } else if (from) {
      e.preventDefault()
      apply({ type: 'add-message', from, to: id, text: t('mensagem') })
      setSelection({ kind: 'message', index: messages.length })
    }
  }
  const allow = (e: DragEvent, ...types: string[]) => {
    if (types.some((t) => e.dataTransfer.types.includes(t))) e.preventDefault()
  }

  const addParticipant = async () => {
    const label = await dialog.prompt({
      title: t('Novo participante'),
      label: t('Nome'),
      initial: t('Serviço')
    })
    if (label) apply({ type: 'add-participant', label })
  }

  return (
    <div
      className="flex h-full min-h-0 flex-col outline-none"
      data-testid="diagram-visual"
      data-kind="sequence"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.key === 'Delete' || e.key === 'Backspace') && selection && e.target === e.currentTarget) removeSelected()
      }}
    >
      <VisualBar>
        {participant ? (
          <>
            <span className="font-mono text-muted">{participant.id}</span>
            <InlineText label={t('Nome do participante')} value={participant.label} onCommit={(label) => apply({ type: 'rename-participant', id: participant.id, label })} />
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={removeSelected}>
              {t('Excluir participante')}
            </Button>
          </>
        ) : message ? (
          <>
            <select aria-label={t('De')} className={controlClass} value={message.from} onChange={(e) => apply({ type: 'edit-message', index: message.index, from: e.target.value })}>
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <select aria-label={t('Seta')} className={`font-mono ${controlClass}`} value={message.arrow} onChange={(e) => apply({ type: 'edit-message', index: message.index, arrow: e.target.value })}>
              {SEQ_ARROWS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <select aria-label={t('Para')} className={controlClass} value={message.to} onChange={(e) => apply({ type: 'edit-message', index: message.index, to: e.target.value })}>
              {participants.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <InlineText label={t('Texto da mensagem')} value={message.text} onCommit={(text) => apply({ type: 'edit-message', index: message.index, text })} />
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={removeSelected}>
              {t('Excluir mensagem')}
            </Button>
            <select
              aria-label={t('Envolver em bloco')}
              title={t('Shift+clique em outra mensagem escolhe o trecho')}
              className={controlClass}
              value=""
              onChange={(e) => {
                const kind = e.target.value as (typeof SEQ_BLOCK_KINDS)[number]
                if (!kind || !range) return
                apply({
                  type: 'wrap-block',
                  kind,
                  label: kind === 'alt' ? t('sucesso') : '',
                  from: range[0]!,
                  to: range[1]!
                })
                setSelection({
                  kind: 'block',
                  index: blocks.filter((b) => b.line < messages[range[0]!]!.line).length
                })
              }}
            >
              <option value="">
                {range && range[0] !== range[1]
                  ? t('Envolver {n} mensagens em…', { n: range[1]! - range[0]! + 1, plural: 'Envolver {n} mensagens em…' })
                  : t('Envolver em bloco…')}
              </option>
              {SEQ_BLOCK_KINDS.map((k) => (
                <option key={k} value={k}>
                  {blockTitle(k)}
                </option>
              ))}
            </select>
          </>
        ) : block ? (
          <>
            {block.kind === 'rect' ? (
              <span className="font-mono text-muted">{block.kind}</span>
            ) : (
              <select
                aria-label={t('Tipo do bloco')}
                className={controlClass}
                value={block.kind}
                onChange={(e) =>
                  apply({
                    type: 'edit-block',
                    index: block.index,
                    kind: e.target.value as (typeof SEQ_BLOCK_KINDS)[number]
                  })
                }
              >
                {SEQ_BLOCK_KINDS.filter((k) => !block.branches.length || SEQ_BRANCH[k]).map((k) => (
                  <option key={k} value={k}>
                    {blockTitle(k)}
                  </option>
                ))}
              </select>
            )}
            {branch ? (
              <InlineText
                label={t('Texto do ramo')}
                value={branch.label}
                onCommit={(label) =>
                  apply({
                    type: 'edit-branch',
                    index: block.index,
                    branch: selection?.kind === 'branch' ? selection.branch : 0,
                    label
                  })
                }
              />
            ) : (
              <InlineText label={t('Texto do bloco')} value={block.label} onCommit={(label) => apply({ type: 'edit-block', index: block.index, label })} />
            )}
            {SEQ_BRANCH[block.kind] && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Plus size={12} aria-hidden />}
                onClick={() =>
                  apply({
                    type: 'add-branch',
                    index: block.index,
                    label: t('senão')
                  })
                }
              >
                {t('Ramo')}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<Ungroup size={12} aria-hidden />}
              title={t('Tira o bloco e deixa as mensagens dele')}
              onClick={removeSelected}
            >
              {t('Desfazer bloco')}
            </Button>
          </>
        ) : (
          <>
            <Button size="sm" icon={<Plus size={12} aria-hidden />} onClick={() => void addParticipant()}>
              {t('Participante')}
            </Button>
            <span className="text-muted">{t('Arraste o ponto de uma coluna até outra para criar a mensagem; arraste colunas e mensagens para reordenar.')}</span>
          </>
        )}
      </VisualBar>
      <div className="min-h-0 flex-1 overflow-auto p-3" onClick={(e) => e.target === e.currentTarget && setSelection(null)}>
        <div className="relative" style={{ width }}>
          <div className="flex">
            {participants.map((p) => (
              <div
                key={p.id}
                data-testid={`visual-participant-${p.id}`}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(PARTICIPANT, p.id)
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragOver={(e) => {
                  allow(e, PARTICIPANT, LINK)
                  setOver(p.id)
                }}
                onDragLeave={() => setOver((o) => (o === p.id ? null : o))}
                onDrop={(e) => dropOnParticipant(e, p.id)}
                onClick={() => {
                  setSelection({ kind: 'participant', id: p.id })
                  props.onReveal(p.id)
                }}
                onDoubleClick={async () => {
                  const label = await dialog.prompt({
                    title: t('Renomear {id}', { id: p.id }),
                    label: t('Nome'),
                    initial: p.label
                  })
                  if (label) apply({ type: 'rename-participant', id: p.id, label })
                }}
                className="px-2"
                style={{ width: COLUMN }}
              >
                <div
                  className={cx(
                    'flex cursor-grab items-center gap-1 rounded border bg-panel px-2 py-1.5 text-xs',
                    selection?.kind === 'participant' && selection.id === p.id ? 'border-accent' : over === p.id ? 'border-accent/60' : 'border-border'
                  )}
                >
                  {p.kind === 'actor' && <User size={12} aria-hidden className="shrink-0 text-muted" />}
                  <span className="min-w-0 flex-1 truncate font-medium">{p.label}</span>
                  <span
                    draggable
                    role="button"
                    tabIndex={-1}
                    aria-label={t('Criar mensagem saindo de {nome}', {
                      nome: p.label
                    })}
                    title={t('Arraste até outra coluna para criar uma mensagem')}
                    data-testid={`visual-link-${p.id}`}
                    onDragStart={(e) => {
                      e.stopPropagation()
                      e.dataTransfer.setData(LINK, p.id)
                      e.dataTransfer.effectAllowed = 'link'
                    }}
                    className="h-3 w-3 shrink-0 cursor-crosshair rounded-full border-2 border-accent bg-panel"
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="relative mt-1" style={{ height: height + 16 }}>
            {participants.map((p, i) => (
              <div key={p.id} aria-hidden className="absolute top-0 bottom-0 border-l border-dashed border-border" style={{ left: i * COLUMN + COLUMN / 2 }} />
            ))}
            {rows
              .filter((r): r is Extract<Row, { type: 'block' }> => r.type === 'block')
              .map((r) => (
                <BlockFrame
                  key={`b${r.block.index}`}
                  row={r}
                  selected={block?.index === r.block.index ? (selection?.kind === 'branch' ? selection.branch : -1) : null}
                  onSelect={(b) => {
                    setSelection(b === -1 ? { kind: 'block', index: r.block.index } : { kind: 'branch', index: r.block.index, branch: b })
                    props.onReveal(r.block.kind)
                  }}
                  onDropMessage={(index, b) => {
                    apply({
                      type: 'move-into-block',
                      index,
                      block: r.block.index,
                      ...(b >= 0 && { branch: b })
                    })
                    setSelection(null)
                  }}
                  accepts={(e) => e.dataTransfer.types.includes(MESSAGE)}
                  readMessage={(e) => e.dataTransfer.getData(MESSAGE)}
                />
              ))}
            {rows
              .flatMap((r) => (r.type === 'message' ? [r] : []))
              .map(({ message: m, top }) => {
                const a = col.get(m.from)!
                const b = col.get(m.to)!
                const left = Math.min(a, b) * COLUMN + COLUMN / 2
                const span = Math.abs(a - b) * COLUMN
                const reply = m.arrow.startsWith('--') || m.arrow.startsWith('<<--')
                const head = m.arrow.includes('x') ? '✕' : m.arrow.includes(')') ? '›' : m.arrow.endsWith('>>') ? '▶' : '›'
                const selected = !!range && m.index >= range[0]! && m.index <= range[1]!
                return (
                  <div
                    key={m.index}
                    data-testid={`visual-message-${m.index}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(MESSAGE, String(m.index))
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onDragOver={(e) => allow(e, MESSAGE)}
                    onDrop={(e) => {
                      const from = e.dataTransfer.getData(MESSAGE)
                      if (from === '') return
                      e.preventDefault()
                      apply({
                        type: 'move-message',
                        index: Number(from),
                        to: m.index
                      })
                      setSelection({ kind: 'message', index: m.index })
                    }}
                    onClick={(e) => {
                      if (e.shiftKey && selection?.kind === 'message')
                        setSelection({
                          kind: 'message',
                          index: selection.index,
                          to: m.index
                        })
                      else setSelection({ kind: 'message', index: m.index })
                      props.onReveal(`${m.from}${m.arrow}`)
                    }}
                    onDoubleClick={async () => {
                      const text = await dialog.prompt({
                        title: `${m.from} → ${m.to}`,
                        label: t('Texto da mensagem'),
                        initial: m.text
                      })
                      if (text) apply({ type: 'edit-message', index: m.index, text })
                    }}
                    className={cx('group absolute inset-x-0 h-10 cursor-grab rounded', selected ? 'bg-accent/10' : 'hover:bg-border/30')}
                    style={{ top }}
                  >
                    <GripVertical size={12} aria-hidden className="absolute top-3 left-0 text-muted opacity-0 group-hover:opacity-100" />
                    {a === b ? (
                      <div className="absolute top-2 h-5 w-10 rounded-r border border-l-0 border-fg/60" style={{ left }} />
                    ) : (
                      <div
                        className={cx('absolute top-6 border-t', reply ? 'border-dashed' : '', selected ? 'border-accent' : 'border-fg/60')}
                        style={{ left, width: span }}
                      >
                        <span
                          aria-hidden
                          className={cx('absolute -top-2.5 text-[10px]', selected ? 'text-accent' : 'text-fg/70')}
                          style={a < b ? { right: -4 } : { left: -4, transform: 'scaleX(-1)' }}
                        >
                          {head}
                        </span>
                      </div>
                    )}
                    <span
                      className="absolute top-1 truncate text-center text-[11px]"
                      style={{
                        left: a === b ? left + 44 : left,
                        width: a === b ? COLUMN : Math.max(span, COLUMN / 2)
                      }}
                    >
                      {m.text}
                    </span>
                  </div>
                )
              })}
          </div>
        </div>
      </div>
      {dialog.element}
    </div>
  )
}
