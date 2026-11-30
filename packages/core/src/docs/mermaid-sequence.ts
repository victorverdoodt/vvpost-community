/**
 * Diagrama de sequência Mermaid como modelo editável: participantes em colunas e mensagens em
 * linhas, para o editor visual arrastar (reordenar, ligar duas colunas) e devolver como texto. Só a
 * linha tocada muda; blocos (loop, alt, opt...), notas e o resto ficam como estão.
 */
import { message as safeText } from './diagrams'

export interface SeqParticipant {
  id: string
  label: string
  kind: 'participant' | 'actor'
  /** Linha (0-based) da declaração; sem ela o participante aparece só pelas mensagens. */
  line?: number
}
export interface SeqMessage {
  index: number
  line: number
  from: string
  to: string
  arrow: string
  text: string
  /** Quantos blocos (loop, alt...) estão em volta da mensagem. */
  depth: number
}
export interface SequenceModel {
  participants: SeqParticipant[]
  messages: SeqMessage[]
}

export type SeqEdit =
  | { type: 'add-participant'; label: string; kind?: SeqParticipant['kind'] }
  | { type: 'rename-participant'; id: string; label: string }
  | { type: 'move-participant'; id: string; to: number }
  | { type: 'remove-participant'; id: string }
  | { type: 'add-message'; from: string; to: string; text: string; arrow?: string; after?: number }
  | { type: 'edit-message'; index: number; text?: string; arrow?: string; from?: string; to?: string }
  | { type: 'move-message'; index: number; to: number }
  | { type: 'remove-message'; index: number }

/** Setas do sequenceDiagram, das mais longas para as mais curtas. */
export const SEQ_ARROWS = ['<<-->>', '<<->>', '-->>', '->>', '--x', '-x', '--)', '-)', '-->', '->'] as const
const ARROW = SEQ_ARROWS.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
const MESSAGE = new RegExp(`^(\\s*)([^\\s:;+-][^:;]*?)\\s*(${ARROW})([+-]?)\\s*([^:;]+?)\\s*:\\s*(.*)$`)
const DECLARE = /^(\s*)(?:create\s+)?(participant|actor)\s+([^\s@]+)(?:@\{[^}]*\})?(?:\s+as\s+(.+?))?\s*$/
const OPEN = /^\s*(loop|alt|opt|par|critical|break|rect|box)\b/
const CLOSE = /^\s*end\s*$/

interface Doc {
  lines: string[]
  header: number
  model: SequenceModel
}

function parseDoc(code: string): Doc | null {
  const lines = code.split('\n')
  let header = 0
  while (header < lines.length && (!lines[header]!.trim() || lines[header]!.trim().startsWith('%%'))) header++
  if (!/^sequenceDiagram\b/.test(lines[header]?.trim() ?? '')) return null
  const participants = new Map<string, SeqParticipant>()
  const messages: SeqMessage[] = []
  let depth = 0
  for (let n = header + 1; n < lines.length; n++) {
    const text = lines[n]!
    if (CLOSE.test(text)) {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (OPEN.test(text)) {
      depth++
      continue
    }
    const d = DECLARE.exec(text)
    if (d) {
      if (!participants.has(d[3]!)) participants.set(d[3]!, { id: d[3]!, label: (d[4] ?? d[3])!, kind: d[2] as SeqParticipant['kind'], line: n })
      continue
    }
    const m = MESSAGE.exec(text)
    if (m) {
      const [from, to] = [m[2]!.trim(), m[5]!.trim()]
      for (const id of [from, to]) if (!participants.has(id)) participants.set(id, { id, label: id, kind: 'participant' })
      messages.push({ index: messages.length, line: n, from, to, arrow: m[3]!, text: m[6]!.trim(), depth })
    }
  }
  return { lines, header, model: { participants: [...participants.values()], messages } }
}

/** O diagrama de sequência como colunas e mensagens, ou null quando o código não é um. */
export function parseSequence(code: string): SequenceModel | null {
  return parseDoc(code)?.model ?? null
}

const indentOf = (doc: Doc) => /^\s*/.exec(doc.lines.slice(doc.header + 1).find((l) => l.trim()) ?? '  ')![0] || '  '

function uniqueId(model: SequenceModel, label: string): string {
  const base =
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '')
      .slice(0, 16) || 'P'
  let id = base
  for (let n = 2; model.participants.some((p) => p.id === id); n++) id = `${base}${n}`
  return id
}

const declaration = (indent: string, p: SeqParticipant) => `${indent}${p.kind} ${p.id}${p.label !== p.id ? ` as ${safeText(p.label)}` : ''}`

/**
 * Reordenar participantes: as declarações passam a ficar juntas, logo depois do cabeçalho (e do
 * autonumber), na nova ordem; os participantes que só apareciam nas mensagens ganham declaração.
 */
function writeOrder(doc: Doc, order: SeqParticipant[]) {
  const indent = indentOf(doc)
  const declared = new Set(order.filter((p) => p.line !== undefined).map((p) => p.line!))
  const keep = doc.lines.filter((_, n) => !declared.has(n))
  let at = doc.header + 1
  while (at < keep.length && /^\s*(autonumber|title|accTitle|accDescr|%%)/.test(keep[at]!)) at++
  keep.splice(at, 0, ...order.map((p) => (p.line !== undefined ? doc.lines[p.line]! : declaration(indent, p))))
  doc.lines = keep
}

/** Aplica uma edição do visual ao código; código que não é sequência volta igual. */
export function editSequence(code: string, edit: SeqEdit): { code: string; id?: string } {
  const doc = parseDoc(code)
  if (!doc) return { code }
  const { participants, messages } = doc.model
  const indent = indentOf(doc)
  switch (edit.type) {
    case 'add-participant': {
      const id = uniqueId(doc.model, edit.label)
      writeOrder(doc, [...participants, { id, label: edit.label, kind: edit.kind ?? 'participant' }])
      return { code: doc.lines.join('\n'), id }
    }
    case 'rename-participant': {
      const p = participants.find((x) => x.id === edit.id)
      if (!p) return { code }
      const next = { ...p, label: edit.label.trim() || p.id }
      if (p.line !== undefined) {
        const own = /^\s*/.exec(doc.lines[p.line]!)![0]
        doc.lines[p.line] = declaration(own, next)
      } else {
        writeOrder(doc, participants.map((x) => (x.id === p.id ? next : x)))
      }
      return { code: doc.lines.join('\n') }
    }
    case 'move-participant': {
      const from = participants.findIndex((p) => p.id === edit.id)
      if (from < 0) return { code }
      const order = [...participants]
      const [p] = order.splice(from, 1)
      order.splice(Math.max(0, Math.min(edit.to, order.length)), 0, p!)
      writeOrder(doc, order)
      return { code: doc.lines.join('\n') }
    }
    case 'remove-participant': {
      const id = edit.id
      const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const mentions = new RegExp(`^\\s*(?:(?:Note|note)\\s+(?:over|left of|right of)\\s+([^:]*)|(?:activate|deactivate|destroy)\\s+${esc}\\s*$)`)
      const gone = new Set<number>()
      const p = participants.find((x) => x.id === id)
      if (p?.line !== undefined) gone.add(p.line)
      for (const m of messages) if (m.from === id || m.to === id) gone.add(m.line)
      doc.lines.forEach((l, n) => {
        const hit = mentions.exec(l)
        if (hit && (hit[1] === undefined || hit[1].split(',').some((x) => x.trim() === id))) gone.add(n)
      })
      return { code: doc.lines.filter((_, n) => !gone.has(n)).join('\n') }
    }
    case 'add-message': {
      if (!edit.from || !edit.to) return { code }
      const after = edit.after !== undefined ? messages[edit.after] : messages.at(-1)
      const own = after ? /^\s*/.exec(doc.lines[after.line]!)![0] : indent
      const line = `${own}${edit.from}${edit.arrow ?? '->>'}${edit.to}: ${safeText(edit.text)}`
      const at = after ? after.line + 1 : doc.lines.length
      doc.lines.splice(at, 0, line)
      return { code: doc.lines.join('\n') }
    }
    case 'edit-message': {
      const m = messages[edit.index]
      if (!m) return { code }
      const parts = MESSAGE.exec(doc.lines[m.line]!)!
      const from = edit.from ?? m.from
      const to = edit.to ?? m.to
      const text = edit.text !== undefined ? safeText(edit.text) : parts[6]!.trim()
      doc.lines[m.line] = `${parts[1]}${from}${edit.arrow ?? m.arrow}${parts[4]}${to}: ${text}`
      return { code: doc.lines.join('\n') }
    }
    case 'move-message': {
      const m = messages[edit.index]
      const target = messages[edit.to]
      if (!m || !target || m === target) return { code }
      const [line] = doc.lines.splice(m.line, 1)
      // Indo para baixo, entra depois da mensagem alvo; para cima, antes dela (com o recuo dela).
      const own = /^\s*/.exec(doc.lines[target.line > m.line ? target.line - 1 : target.line]!)![0]
      const at = target.line > m.line ? target.line : target.line
      doc.lines.splice(at, 0, line!.replace(/^\s*/, own))
      return { code: doc.lines.join('\n') }
    }
    case 'remove-message': {
      const m = messages[edit.index]
      if (!m) return { code }
      doc.lines.splice(m.line, 1)
      return { code: doc.lines.join('\n') }
    }
  }
}
