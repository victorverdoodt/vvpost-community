/**
 * Diagrama de sequência Mermaid como modelo editável: participantes em colunas e mensagens em
 * linhas, para o editor visual arrastar (reordenar, ligar duas colunas) e devolver como texto. Só a
 * linha tocada muda; notas e o resto ficam como estão. Os blocos (loop, alt, opt, par, critical,
 * break, rect) entram no modelo com os ramos (else, and, option) e dá para envolver, renomear e desfazer.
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
  /** Bloco mais de dentro em volta da mensagem. */
  block?: number
}
export type SeqBlockKind = 'loop' | 'alt' | 'opt' | 'par' | 'critical' | 'break' | 'rect'
/** Blocos que o visual cria; `rect` (fundo colorido) só se lê e se desfaz. */
export const SEQ_BLOCK_KINDS = ['loop', 'alt', 'opt', 'par', 'critical', 'break'] as const
/** Palavra do ramo de cada bloco que tem ramos. */
export const SEQ_BRANCH: Partial<Record<SeqBlockKind, string>> = {
  alt: 'else',
  par: 'and',
  critical: 'option'
}
export interface SeqBranch {
  line: number
  label: string
}
export interface SeqBlock {
  index: number
  kind: SeqBlockKind
  label: string
  /** Linhas (0-based) do cabeçalho e do `end`. */
  line: number
  end: number
  depth: number
  parent?: number
  branches: SeqBranch[]
}
export interface SequenceModel {
  participants: SeqParticipant[]
  messages: SeqMessage[]
  blocks: SeqBlock[]
}

export type SeqEdit =
  | { type: 'add-participant'; label: string; kind?: SeqParticipant['kind'] }
  | { type: 'rename-participant'; id: string; label: string }
  | { type: 'move-participant'; id: string; to: number }
  | { type: 'remove-participant'; id: string }
  | {
      type: 'add-message'
      from: string
      to: string
      text: string
      arrow?: string
      after?: number
    }
  | {
      type: 'edit-message'
      index: number
      text?: string
      arrow?: string
      from?: string
      to?: string
    }
  | { type: 'move-message'; index: number; to: number }
  | { type: 'remove-message'; index: number }
  /** Envolve as mensagens de `from` até `to` num bloco (o trecho cresce para não cortar outro bloco ao meio). */
  | {
      type: 'wrap-block'
      kind: (typeof SEQ_BLOCK_KINDS)[number]
      label: string
      from: number
      to?: number
    }
  | {
      type: 'edit-block'
      index: number
      kind?: (typeof SEQ_BLOCK_KINDS)[number]
      label?: string
    }
  | { type: 'add-branch'; index: number; label: string }
  | { type: 'edit-branch'; index: number; branch: number; label: string }
  /** Tira o cabeçalho, os ramos e o `end`; as mensagens ficam. */
  | { type: 'unwrap-block'; index: number }
  /** Leva a mensagem para o começo do bloco (ou do ramo dado). */
  | { type: 'move-into-block'; index: number; block: number; branch?: number }

/** Setas do sequenceDiagram, das mais longas para as mais curtas. */
export const SEQ_ARROWS = ['<<-->>', '<<->>', '-->>', '->>', '--x', '-x', '--)', '-)', '-->', '->'] as const
const ARROW = SEQ_ARROWS.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
const MESSAGE = new RegExp(`^(\\s*)([^\\s:;+-][^:;]*?)\\s*(${ARROW})([+-]?)\\s*([^:;]+?)\\s*:\\s*(.*)$`)
const DECLARE = /^(\s*)(?:create\s+)?(participant|actor)\s+([^\s@]+)(?:@\{[^}]*\})?(?:\s+as\s+(.+?))?\s*$/
const OPEN = /^\s*(loop|alt|opt|par|critical|break|rect|box)\b\s*(.*?)\s*$/
const CLOSE = /^\s*end\s*$/
const BRANCH = /^\s*(else|and|option)\b\s*(.*?)\s*$/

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
  const blocks: SeqBlock[] = []
  // Pilha dos blocos abertos; `box` (grupo de participantes) entra como null: conta o `end`, não é bloco.
  const stack: (SeqBlock | null)[] = []
  const inner = () => stack.findLast((b) => b) ?? undefined
  for (let n = header + 1; n < lines.length; n++) {
    const text = lines[n]!
    if (CLOSE.test(text)) {
      const b = stack.pop()
      if (b) b.end = n
      continue
    }
    const open = OPEN.exec(text)
    if (open) {
      if (open[1] === 'box') stack.push(null)
      else {
        const parent = inner()
        const b: SeqBlock = {
          index: blocks.length,
          kind: open[1] as SeqBlockKind,
          label: open[2]!,
          line: n,
          end: lines.length,
          depth: stack.filter(Boolean).length,
          branches: [],
          ...(parent && { parent: parent.index })
        }
        blocks.push(b)
        stack.push(b)
      }
      continue
    }
    const branch = BRANCH.exec(text)
    const owner = inner()
    if (branch && owner && SEQ_BRANCH[owner.kind] === branch[1]) {
      owner.branches.push({ line: n, label: branch[2]! })
      continue
    }
    const d = DECLARE.exec(text)
    if (d) {
      if (!participants.has(d[3]!))
        participants.set(d[3]!, {
          id: d[3]!,
          label: (d[4] ?? d[3])!,
          kind: d[2] as SeqParticipant['kind'],
          line: n
        })
      continue
    }
    const m = MESSAGE.exec(text)
    if (m) {
      const [from, to] = [m[2]!.trim(), m[5]!.trim()]
      for (const id of [from, to]) if (!participants.has(id)) participants.set(id, { id, label: id, kind: 'participant' })
      const b = inner()
      messages.push({
        index: messages.length,
        line: n,
        from,
        to,
        arrow: m[3]!,
        text: m[6]!.trim(),
        depth: stack.filter(Boolean).length,
        ...(b && { block: b.index })
      })
    }
  }
  return {
    lines,
    header,
    model: { participants: [...participants.values()], messages, blocks }
  }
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
    case 'wrap-block': {
      const a = messages[edit.from]
      const z = messages[edit.to ?? edit.from]
      if (!a || !z) return { code }
      let [start, stop] = [Math.min(a.line, z.line), Math.max(a.line, z.line)]
      // Um bloco cortado ao meio pelo trecho (cabeçalho, ramo ou end de fora) entra inteiro.
      for (let grew = true; grew;) {
        grew = false
        for (const b of doc.model.blocks) {
          const marks = [b.line, ...b.branches.map((x) => x.line), b.end]
          const inside = marks.filter((l) => l >= start && l <= stop).length
          if (inside > 0 && inside < marks.length) {
            ;[start, stop, grew] = [Math.min(start, b.line), Math.max(stop, b.end), true]
          }
        }
      }
      if (stop >= doc.lines.length) return { code }
      const own = lead(doc.lines[start]!)
      for (let n = start; n <= stop; n++) if (doc.lines[n]!.trim()) doc.lines[n] = `  ${doc.lines[n]}`
      doc.lines.splice(stop + 1, 0, `${own}end`)
      doc.lines.splice(start, 0, `${own}${edit.kind}${blockText(edit.label)}`)
      return { code: doc.lines.join('\n') }
    }
    case 'edit-block': {
      const b = doc.model.blocks[edit.index]
      if (!b || (edit.kind && (b.kind === 'rect' || (b.branches.length && !SEQ_BRANCH[edit.kind])))) return { code }
      const kind = edit.kind ?? b.kind
      const own = lead(doc.lines[b.line]!)
      doc.lines[b.line] = `${own}${kind}${blockText(edit.label ?? b.label)}`
      for (const x of b.branches) doc.lines[x.line] = `${lead(doc.lines[x.line]!)}${SEQ_BRANCH[kind]}${blockText(x.label)}`
      return { code: doc.lines.join('\n') }
    }
    case 'add-branch': {
      const b = doc.model.blocks[edit.index]
      const word = b && SEQ_BRANCH[b.kind]
      if (!b || !word || b.end >= doc.lines.length) return { code }
      doc.lines.splice(b.end, 0, `${lead(doc.lines[b.line]!)}${word}${blockText(edit.label)}`)
      return { code: doc.lines.join('\n') }
    }
    case 'edit-branch': {
      const b = doc.model.blocks[edit.index]
      const x = b?.branches[edit.branch]
      if (!b || !x) return { code }
      doc.lines[x.line] = `${lead(doc.lines[x.line]!)}${SEQ_BRANCH[b.kind]}${blockText(edit.label)}`
      return { code: doc.lines.join('\n') }
    }
    case 'unwrap-block': {
      const b = doc.model.blocks[edit.index]
      if (!b || b.end >= doc.lines.length) return { code }
      const own = lead(doc.lines[b.line]!).length
      const first = doc.lines.slice(b.line + 1, b.end).find((l) => l.trim())
      const shift = first ? Math.max(0, lead(first).length - own) : 0
      for (let n = b.line + 1; n < b.end; n++) doc.lines[n] = doc.lines[n]!.slice(Math.min(shift, lead(doc.lines[n]!).length))
      const gone = new Set([b.line, b.end, ...b.branches.map((x) => x.line)])
      return { code: doc.lines.filter((_, n) => !gone.has(n)).join('\n') }
    }
    case 'move-into-block': {
      const m = messages[edit.index]
      const b = doc.model.blocks[edit.block]
      if (!m || !b) return { code }
      const head = edit.branch !== undefined ? b.branches[edit.branch]?.line : b.line
      if (head === undefined) return { code }
      const [line] = doc.lines.splice(m.line, 1)
      const at = head < m.line ? head + 1 : head
      doc.lines.splice(at, 0, `${lead(doc.lines[b.line > m.line ? b.line - 1 : b.line]!)}  ${line!.trim()}`)
      return { code: doc.lines.join('\n') }
    }
  }
}

const lead = (line: string) => /^\s*/.exec(line)![0]
/** Texto do cabeçalho do bloco numa linha só (vazio: só a palavra). */
const blockText = (label: string) => {
  const clean = label.replace(/[\r\n]+/g, ' ').trim()
  return clean ? ` ${clean}` : ''
}
