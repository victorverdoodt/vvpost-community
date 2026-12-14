/**
 * Diagrama de estados Mermaid (stateDiagram-v2) como modelo editável, para o editor visual: estados,
 * transições, início e fim ([*]) e estados compostos como grupos. Como no fluxograma, cada gesto vira
 * texto e só a linha tocada muda; notas, classDef, `--` de concorrência e o resto ficam como estão.
 */

export type StateKind = 'state' | 'choice' | 'fork' | 'join' | 'start' | 'end'
export type StateDirection = 'TB' | 'BT' | 'LR' | 'RL'

export interface StateNode {
  id: string
  label: string
  kind: StateKind
  /** Estado composto em que o estado vive. */
  group?: string
}
export interface StateEdge {
  index: number
  from: string
  to: string
  label?: string
}
export interface StateGroup {
  id: string
  label: string
  parent?: string
}
export interface StateModel {
  direction: StateDirection
  nodes: StateNode[]
  edges: StateEdge[]
  groups: StateGroup[]
  /** Linhas (1-based) que o modelo não entendeu: ficam no código, fora do visual. */
  opaque: number[]
}

export type StateEdit =
  | {
      type: 'add-state'
      label: string
      kind?: Exclude<StateKind, 'start' | 'end'>
      /** Estado composto em que o estado nasce. */
      group?: string
    }
  | { type: 'rename-state'; id: string; label: string }
  | { type: 'set-kind'; id: string; kind: Exclude<StateKind, 'start' | 'end'> }
  | { type: 'remove-state'; id: string }
  | { type: 'add-transition'; from: string; to: string; label?: string }
  | { type: 'remove-transition'; index: number }
  | { type: 'transition-label'; index: number; label: string }
  | { type: 'reconnect-transition'; index: number; from: string; to: string }
  | { type: 'direction'; direction: StateDirection }
  /** Estado composto novo no nível de cima, já com os estados dados dentro dele. */
  | { type: 'add-composite'; label: string; states?: string[] }
  | { type: 'rename-composite'; id: string; label: string }
  /** Desfaz o composto: os estados de dentro sobem um nível e o início e o fim dele saem. */
  | { type: 'remove-composite'; id: string }
  /** Põe o estado num composto (ou no nível de cima, com null), levando as linhas que o citam. */
  | { type: 'move-to-composite'; id: string; group: string | null }

/** Ids do início e do fim ([*]) no visual: um par por estado composto. */
export const startId = (scope?: string) => (scope ? `[*]@${scope}` : '[*]')
export const endId = (scope?: string) => (scope ? `[*]fim@${scope}` : '[*]fim')
const isStar = (id: string) => id.startsWith('[*]')
const scopeOf = (id: string) => (id.includes('@') ? id.slice(id.indexOf('@') + 1) : undefined)

const TOKEN = String.raw`(\[\*\]|[\p{L}\p{N}_]+)(?::::[\p{L}\p{N}_-]+)?`
const TRANSITION = new RegExp(String.raw`^(\s*)${TOKEN}\s*-->\s*${TOKEN}\s*(?::\s*(.*?))?\s*$`, 'u')
const OPEN = /^\s*state\s+(?:"([^"]*)"\s+as\s+)?([\p{L}\p{N}_]+)\s*\{\s*$/u
const ALIAS = /^(\s*)state\s+"([^"]*)"\s+as\s+([\p{L}\p{N}_]+)\s*(<<(choice|fork|join)>>)?\s*$/u
const SPECIAL = /^(\s*)state\s+([\p{L}\p{N}_]+)\s*<<(choice|fork|join)>>\s*$/u
const DECLARE = /^\s*state\s+([\p{L}\p{N}_]+)\s*$/u
const DESCRIBE = /^(\s*)([\p{L}\p{N}_]+)\s*:\s*(.*?)\s*$/u
const BARE = /^\s*([\p{L}\p{N}_]+)\s*$/u
const KNOWN = /^\s*(%%|classDef\b|class\b|style\b|--\s*$|hide\b|scale\b|title\b|accTitle\b|accDescr\b|note\b.*:)/
const HEADER = /^stateDiagram(?:-v2)?\s*$/

interface Transition {
  line: number
  from: string
  to: string
  label?: string
  scope?: string
}
interface Doc {
  lines: string[]
  header: number
  model: StateModel
  transitions: Transition[]
  /** Linha do `state X {` e do `}` de cada composto. */
  spans: Map<string, { open: number; close: number }>
  /** Escopo (composto) de cada linha com conteúdo. */
  scopeAt: (string | undefined)[]
  directionLine?: number
}

function parseDoc(code: string): Doc | null {
  const lines = code.split('\n')
  let header = 0
  while (header < lines.length && (!lines[header]!.trim() || lines[header]!.trim().startsWith('%%'))) header++
  if (!HEADER.test(lines[header]?.trim() ?? '')) return null
  const nodes = new Map<string, StateNode>()
  const groups: StateGroup[] = []
  const transitions: Transition[] = []
  const spans = new Map<string, { open: number; close: number }>()
  const scopeAt: (string | undefined)[] = []
  const opaque: number[] = []
  const stack: string[] = []
  let direction: StateDirection = 'TB'
  let directionLine: number | undefined
  const see = (id: string, scope?: string): StateNode => {
    let n = nodes.get(id)
    if (!n) {
      n = { id, label: id, kind: 'state', ...(scope && { group: scope }) }
      nodes.set(id, n)
    }
    return n
  }
  for (let n = header + 1; n < lines.length; n++) {
    const raw = lines[n]!
    const text = raw.trim()
    const scope = stack.at(-1)
    scopeAt[n] = scope
    if (!text) continue
    const dir = /^direction\s+(TB|TD|BT|LR|RL)\s*$/.exec(text)
    if (dir) {
      if (!scope) {
        direction = (dir[1] === 'TD' ? 'TB' : dir[1]) as StateDirection
        directionLine = n
      }
      continue
    }
    const open = OPEN.exec(raw)
    if (open) {
      const id = open[2]!
      groups.push({
        id,
        label: open[1] ?? nodes.get(id)?.label ?? id,
        ...(scope && { parent: scope })
      })
      spans.set(id, { open: n, close: lines.length })
      stack.push(id)
      continue
    }
    if (text === '}') {
      const id = stack.pop()
      if (id) spans.get(id)!.close = n
      continue
    }
    if (/^note\s/.test(text) && !text.includes(':')) {
      // Nota de várias linhas: fica inteira no código.
      while (n + 1 < lines.length && !/^\s*end\s+note\s*$/.test(lines[n]!)) n++
      continue
    }
    const tr = TRANSITION.exec(raw)
    if (tr) {
      const from = tr[2] === '[*]' ? startId(scope) : tr[2]!
      const to = tr[3] === '[*]' ? endId(scope) : tr[3]!
      transitions.push({
        line: n,
        from,
        to,
        ...(tr[4] && { label: tr[4] }),
        ...(scope && { scope })
      })
      if (isStar(from)) see(from, scope).kind = 'start'
      else see(from, scope)
      if (isStar(to)) see(to, scope).kind = 'end'
      else see(to, scope)
      continue
    }
    const alias = ALIAS.exec(raw)
    if (alias) {
      const node = see(alias[3]!, scope)
      node.label = alias[2]!
      if (alias[5]) node.kind = alias[5] as StateKind
      continue
    }
    const special = SPECIAL.exec(raw)
    if (special) {
      see(special[2]!, scope).kind = special[3] as StateKind
      continue
    }
    const declared = DECLARE.exec(raw)
    if (declared) {
      see(declared[1]!, scope)
      continue
    }
    if (KNOWN.test(raw)) continue
    const describe = DESCRIBE.exec(raw)
    if (describe) {
      const node = see(describe[2]!, scope)
      if (node.label === node.id) node.label = describe[3]!
      continue
    }
    const bare = BARE.exec(raw)
    if (bare) {
      see(bare[1]!, scope)
      continue
    }
    opaque.push(n + 1)
  }
  for (const g of groups) {
    const node = nodes.get(g.id)
    if (node && g.label === g.id) g.label = node.label
  }
  // Composto sem transição para ele mesmo é só o grupo; com transição, também aparece como estado.
  const cited = new Set(transitions.flatMap((t) => [t.from, t.to]))
  for (const g of groups) if (!cited.has(g.id)) nodes.delete(g.id)
  const edges = transitions.map((t, index) => ({
    index,
    from: t.from,
    to: t.to,
    ...(t.label !== undefined && { label: t.label })
  }))
  return {
    lines,
    header,
    transitions,
    spans,
    scopeAt,
    ...(directionLine !== undefined && { directionLine }),
    model: { direction, nodes: [...nodes.values()], edges, groups, opaque }
  }
}

/** O diagrama de estados como estados e transições, ou null quando o código não é um. */
export function parseState(code: string): StateModel | null {
  return parseDoc(code)?.model ?? null
}

const lead = (line: string) => /^\s*/.exec(line)![0]
const quoted = (label: string) =>
  label
    .replace(/[\r\n]+/g, ' ')
    .replace(/"/g, "'")
    .trim()
const token = (id: string) => (isStar(id) ? '[*]' : id)

/** Recuo e lugar de uma linha nova no escopo: no fim do composto, ou depois do último conteúdo de cima. */
function slot(doc: Doc, scope?: string): { at: number; indent: string } {
  if (scope && doc.spans.has(scope)) {
    const span = doc.spans.get(scope)!
    const inner = doc.lines.slice(span.open + 1, span.close).find((l) => l.trim())
    return {
      at: span.close,
      indent: inner ? lead(inner) : `${lead(doc.lines[span.open]!)}  `
    }
  }
  let at = doc.header
  // O `}` de um composto de cima conta como conteúdo de cima: a linha nova vem depois do bloco.
  const closes = new Set([...doc.spans.entries()].filter(([id]) => !doc.model.groups.find((g) => g.id === id)?.parent).map(([, span]) => span.close))
  for (let n = doc.header + 1; n < doc.lines.length; n++) {
    const text = doc.lines[n]!.trim()
    if (text && (!doc.scopeAt[n] || closes.has(n)) && !/^(classDef|class|style)\b/.test(text)) at = n
  }
  const sample = doc.lines.slice(doc.header + 1).find((l, i) => l.trim() && !doc.scopeAt[doc.header + 1 + i])
  return { at: at + 1, indent: sample ? lead(sample) : '  ' }
}

function insert(doc: Doc, scope: string | undefined, text: string) {
  const { at, indent } = slot(doc, scope)
  doc.lines.splice(at, 0, `${indent}${text}`)
}

function uniqueId(model: StateModel, label: string): string {
  const base =
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((w) => w[0]!.toUpperCase() + w.slice(1))
      .join('')
      .slice(0, 24) || 'Estado'
  const start = /^\d/.test(base) ? `S${base}` : base
  const taken = new Set([...model.nodes.map((n) => n.id), ...model.groups.map((g) => g.id)])
  let id = start
  for (let n = 2; taken.has(id); n++) id = `${start}${n}`
  return id
}

/** Linha de transição com os mesmos espaços e o texto novo. */
const transitionText = (indent: string, from: string, to: string, label?: string) =>
  `${indent}${token(from)} --> ${token(to)}${label ? ` : ${label.replace(/[\r\n]+/g, ' ').trim()}` : ''}`

/** Aplica uma edição do visual ao código; código que não é diagrama de estados volta igual. */
export function editState(code: string, edit: StateEdit): { code: string; id?: string } {
  const doc = parseDoc(code)
  if (!doc) return { code }
  const { model, lines } = doc
  const node = (id: string) => model.nodes.find((n) => n.id === id)
  const done = () => ({ code: doc.lines.join('\n') })
  switch (edit.type) {
    case 'direction': {
      if (doc.directionLine !== undefined) lines[doc.directionLine] = `${lead(lines[doc.directionLine]!)}direction ${edit.direction}`
      else lines.splice(doc.header + 1, 0, `${slot(doc).indent}direction ${edit.direction}`)
      return done()
    }
    case 'add-state': {
      const id = uniqueId(model, edit.label)
      const kind = edit.kind ?? 'state'
      const label = quoted(edit.label)
      const scope = edit.group && doc.spans.has(edit.group) ? edit.group : undefined
      insert(doc, scope, kind !== 'state' ? `state ${id} <<${kind}>>` : label === id ? id : `state "${label}" as ${id}`)
      return { ...done(), id }
    }
    case 'rename-state': {
      const n = node(edit.id)
      if (!n || isStar(n.id)) return { code }
      const label = quoted(edit.label) || n.id
      const at = lines.findIndex((l) => {
        const a = ALIAS.exec(l)
        return a?.[3] === n.id
      })
      if (at >= 0) {
        const a = ALIAS.exec(lines[at]!)!
        lines[at] = `${a[1]}state "${label}" as ${n.id}${a[4] ? ` ${a[4]}` : ''}`
        return done()
      }
      const described = lines.findIndex((l, i) => i > doc.header && !TRANSITION.test(l) && !KNOWN.test(l) && DESCRIBE.exec(l)?.[2] === n.id)
      if (described >= 0) {
        lines[described] = `${lead(lines[described]!)}${n.id} : ${label}`
        return done()
      }
      insert(doc, n.group, `state "${label}" as ${n.id}`)
      return done()
    }
    case 'set-kind': {
      const n = node(edit.id)
      if (!n || isStar(n.id) || n.kind === edit.kind) return { code }
      const at = lines.findIndex((l) => SPECIAL.exec(l)?.[2] === n.id || ALIAS.exec(l)?.[3] === n.id)
      if (at >= 0) {
        const special = SPECIAL.exec(lines[at]!)
        if (special) lines[at] = edit.kind === 'state' ? `${special[1]}state ${n.id}` : `${special[1]}state ${n.id} <<${edit.kind}>>`
        else {
          const a = ALIAS.exec(lines[at]!)!
          lines[at] = `${a[1]}state "${a[2]}" as ${n.id}${edit.kind === 'state' ? '' : ` <<${edit.kind}>>`}`
        }
        return done()
      }
      if (edit.kind === 'state') return { code }
      insert(doc, n.group, `state ${n.id} <<${edit.kind}>>`)
      return done()
    }
    case 'remove-state': {
      const n = node(edit.id)
      if (!n || doc.spans.has(n.id)) return { code }
      const gone = new Set<number>()
      for (const t of doc.transitions) if (t.from === n.id || t.to === n.id) gone.add(t.line)
      if (!isStar(n.id))
        lines.forEach((l, i) => {
          if (i <= doc.header) return
          if (ALIAS.exec(l)?.[3] === n.id || SPECIAL.exec(l)?.[2] === n.id || BARE.exec(l)?.[1] === n.id || DECLARE.exec(l)?.[1] === n.id) gone.add(i)
          else if (!TRANSITION.test(l) && !KNOWN.test(l) && DESCRIBE.exec(l)?.[2] === n.id) gone.add(i)
          else if (new RegExp(String.raw`^\s*note\s+(?:left|right)\s+of\s+${n.id}\s*:`).test(l)) gone.add(i)
        })
      doc.lines = lines.filter((_, i) => !gone.has(i))
      return done()
    }
    case 'add-transition': {
      // O início e o fim podem ainda não existir: o primeiro `[*]` do escopo cria o par.
      const star = (id: string): StateNode | undefined =>
        isStar(id)
          ? {
              id,
              label: '[*]',
              kind: id.startsWith('[*]fim') ? 'end' : 'start',
              ...(scopeOf(id) && { group: scopeOf(id)! })
            }
          : undefined
      const from = node(edit.from) ?? star(edit.from)
      const to = node(edit.to) ?? star(edit.to)
      if (!from || !to || from.kind === 'end' || to.kind === 'start') return { code }
      // Início e fim só valem no escopo deles; a transição fica no escopo do estado que não é [*].
      const scope = isStar(from.id) ? scopeOf(from.id) : isStar(to.id) ? scopeOf(to.id) : from.group === to.group ? from.group : undefined
      insert(doc, scope, transitionText('', from.id, to.id, edit.label).trim())
      return done()
    }
    case 'remove-transition': {
      const t = doc.transitions[edit.index]
      if (!t) return { code }
      lines.splice(t.line, 1)
      return done()
    }
    case 'transition-label':
    case 'reconnect-transition': {
      const t = doc.transitions[edit.index]
      if (!t) return { code }
      const from = edit.type === 'reconnect-transition' ? edit.from : t.from
      const to = edit.type === 'reconnect-transition' ? edit.to : t.to
      if (node(from)?.kind === 'end' || node(to)?.kind === 'start') return { code }
      lines[t.line] = transitionText(lead(lines[t.line]!), from, to, edit.type === 'transition-label' ? edit.label : t.label)
      return done()
    }
    case 'add-composite': {
      const id = uniqueId(model, edit.label)
      const label = quoted(edit.label) || id
      const { at, indent } = slot(doc)
      lines.splice(at, 0, `${indent}${label === id ? `state ${id} {` : `state "${label}" as ${id} {`}`, `${indent}}`)
      let out = lines.join('\n')
      for (const state of edit.states ?? []) out = editState(out, { type: 'move-to-composite', id: state, group: id }).code
      return { code: out, id }
    }
    case 'rename-composite': {
      const span = doc.spans.get(edit.id)
      if (!span) return { code }
      const label = quoted(edit.label) || edit.id
      const open = lines[span.open]!
      lines[span.open] = `${lead(open)}${label === edit.id ? `state ${edit.id} {` : `state "${label}" as ${edit.id} {`}`
      // Um `state "x" as Id` à parte também daria o título: segue o novo.
      const alias = lines.findIndex((l) => ALIAS.exec(l)?.[3] === edit.id)
      if (alias >= 0) {
        const a = ALIAS.exec(lines[alias]!)!
        lines[alias] = `${a[1]}state "${label}" as ${edit.id}${a[4] ? ` ${a[4]}` : ''}`
      }
      return done()
    }
    case 'remove-composite': {
      const span = doc.spans.get(edit.id)
      if (!span) return { code }
      const outer = lead(lines[span.open]!)
      const inner = lines.slice(span.open + 1, span.close).find((l, i) => l.trim() && doc.scopeAt[span.open + 1 + i] === edit.id)
      const cut = inner ? Math.max(0, lead(inner).length - outer.length) : 0
      const gone = new Set<number>([span.open, span.close])
      // O início e o fim do composto só valem dentro dele: saem com ele. O estado que só aparecia
      // numa dessas transições fica declarado no lugar dela, para não sumir.
      const keep = new Map<number, string>()
      const stars = doc.transitions.filter((t) => t.scope === edit.id && (isStar(t.from) || isStar(t.to)))
      for (const t of stars) gone.add(t.line)
      for (const t of stars) {
        const other = isStar(t.from) ? t.to : t.from
        if (isStar(other) || [...keep.values()].includes(other)) continue
        const cited = new RegExp(String.raw`(^|[^\p{L}\p{N}_])${other}([^\p{L}\p{N}_]|$)`, 'u')
        if (!lines.some((l, i) => !gone.has(i) && i > doc.header && cited.test(l))) keep.set(t.line, other)
      }
      const out: string[] = []
      lines.forEach((l, i) => {
        if (gone.has(i) && !keep.has(i)) return
        const text = keep.has(i) ? `${lead(l)}${keep.get(i)}` : l
        const within = i > span.open && i < span.close
        out.push(within && cut && lead(text).length >= cut ? text.slice(cut) : text)
      })
      return { code: out.join('\n') }
    }
    case 'move-to-composite': {
      const n = node(edit.id)
      const target = edit.group ?? undefined
      if (!n || isStar(n.id) || doc.spans.has(n.id) || n.group === target) return { code }
      if (target && !doc.spans.has(target)) return { code }
      const groupOf = (id: string) => (isStar(id) ? scopeOf(id) : node(id)?.group)
      // Compostos em volta do destino: o início e o fim deles ainda alcançam o estado.
      const outside = new Set<string>()
      for (let at = target; at; at = model.groups.find((g) => g.id === at)?.parent) outside.add(at)
      if (target) outside.delete(target)
      const moved: { scope: string | undefined; text: string }[] = []
      const gone = new Set<number>()
      for (const t of doc.transitions) {
        if (t.from !== n.id && t.to !== n.id) continue
        gone.add(t.line)
        const other = t.from === n.id ? t.to : t.from
        if (isStar(other)) {
          // O início e o fim de um escopo de fora seguem ligados ao estado (depois do bloco, então o
          // estado continua morando no composto); os de um escopo que ele deixa saem com a transição.
          const scope = scopeOf(other)
          if (!scope || outside.has(scope)) moved.push({ scope, text: transitionText('', t.from, t.to, t.label).trim() })
          continue
        }
        const scope = other === n.id || groupOf(other) === target ? target : undefined
        moved.push({ scope, text: transitionText('', t.from, t.to, t.label).trim() })
      }
      const declared: string[] = []
      lines.forEach((l, i) => {
        if (i <= doc.header || gone.has(i)) return
        const cites =
          ALIAS.exec(l)?.[3] === n.id ||
          SPECIAL.exec(l)?.[2] === n.id ||
          DECLARE.exec(l)?.[1] === n.id ||
          BARE.exec(l)?.[1] === n.id ||
          (!TRANSITION.test(l) && !KNOWN.test(l) && DESCRIBE.exec(l)?.[2] === n.id) ||
          new RegExp(String.raw`^\s*note\s+(?:left|right)\s+of\s+${n.id}\s*:`).test(l)
        if (cites) {
          gone.add(i)
          declared.push(l.trim())
        }
      })
      // A primeira linha que cita o estado decide onde ele mora: a declaração vai antes de tudo.
      if (!declared.some((l) => !/^note\b/.test(l))) declared.unshift(n.id)
      let out = lines.filter((_, i) => !gone.has(i)).join('\n')
      const add = (scope: string | undefined, text: string) => {
        const d = parseDoc(out)!
        insert(d, scope, text)
        out = d.lines.join('\n')
      }
      for (const l of declared) add(target, l)
      for (const m of moved) add(m.scope, m.text)
      return { code: out }
    }
  }
}
