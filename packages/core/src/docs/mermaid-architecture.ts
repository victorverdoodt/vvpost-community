/**
 * Diagrama de arquitetura do Mermaid (architecture-beta) como modelo editável, para o editor visual:
 * serviços, junções, grupos (com `in` para o grupo de fora) e ligações com o lado de cada ponta
 * (`a:R --> L:b`). Como no fluxograma, cada gesto vira texto e só as linhas tocadas mudam; `align`,
 * comentários, `title` e o resto ficam como estão.
 *
 * O Mermaid só aceita `in X` depois da linha do grupo X e a ligação depois das duas pontas: cada
 * edição confere essa ordem e, quando precisa, desce a linha que ficou antes da hora.
 */

export type ArchSide = 'L' | 'R' | 'T' | 'B'
export const ARCH_SIDES: readonly ArchSide[] = ['T', 'R', 'B', 'L']

/** Ícones que o Mermaid desenha sem pacote de ícones. */
export const ARCH_ICONS = ['server', 'database', 'disk', 'cloud', 'internet'] as const

export interface ArchNode {
  id: string
  label: string
  kind: 'service' | 'junction'
  /** Ícone como escrito, sem os parênteses (`database`, `logos:aws-s3`). */
  icon?: string
  /** Grupo do `in`. */
  group?: string
}
export interface ArchGroup {
  id: string
  label: string
  icon?: string
  /** Grupo de fora (o `in` do grupo). */
  parent?: string
}
export interface ArchEdge {
  index: number
  from: string
  to: string
  fromSide: ArchSide
  toSide: ArchSide
  /** `{group}`: a ponta sai da borda do grupo do serviço, não do serviço. */
  fromGroup: boolean
  toGroup: boolean
  /** Seta na ponta de cá (`<`) e na de lá (`>`). */
  tail: boolean
  head: boolean
  label?: string
}
export interface ArchModel {
  nodes: ArchNode[]
  groups: ArchGroup[]
  edges: ArchEdge[]
  /** Linhas (1-based) que o modelo não entendeu: ficam no código, fora do visual. */
  opaque: number[]
}

export type ArchEdit =
  | { type: 'add-service'; label: string; icon?: string; group?: string }
  | { type: 'add-junction'; group?: string }
  /** Título do serviço ou do grupo. */
  | { type: 'rename'; id: string; label: string }
  /** Ícone do serviço ou do grupo; vazio tira. */
  | { type: 'set-icon'; id: string; icon: string }
  /** Exclui o serviço ou a junção, com as ligações e o lugar dele nos `align`. */
  | { type: 'remove-node'; id: string }
  /** Ponta num grupo vira um serviço dele com `{group}`. */
  | {
      type: 'add-edge'
      from: string
      to: string
      fromSide?: ArchSide
      toSide?: ArchSide
      label?: string
    }
  | { type: 'remove-edge'; index: number }
  | { type: 'edge-label'; index: number; label: string }
  | { type: 'edge-arrows'; index: number; tail: boolean; head: boolean }
  | {
      type: 'reconnect-edge'
      index: number
      from: string
      to: string
      fromSide?: ArchSide
      toSide?: ArchSide
    }
  /** Grupo novo no nível de cima, já com os serviços dados dentro dele. */
  | { type: 'add-group'; label: string; icon?: string; nodes?: string[] }
  /** Desfaz o grupo: o que estava nele passa para o grupo de fora. */
  | { type: 'remove-group'; id: string }
  /** Põe o serviço, a junção ou o grupo em outro grupo (ou em nenhum, com null). */
  | { type: 'move-to-group'; id: string; group: string | null }

const ID = String.raw`[\w](?:[-\w]*\w)?`
const ICON = String.raw`\(([\w:-]+)\)`
const TITLE = String.raw`\[("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^[\]\r\n]+)\]`
const DECL = new RegExp(
  String.raw`^(\s*)(group|service)\s+(${ID})\s*(?:${ICON}|("(?:[^"\\]|\\.)*"))?\s*(?:${TITLE})?\s*(?:in\s+(${ID}))?\s*(%%.*)?$`
)
const JUNCTION = new RegExp(String.raw`^(\s*)junction\s+(${ID})\s*(?:in\s+(${ID}))?\s*(%%.*)?$`)
const EDGE = new RegExp(
  String.raw`^(\s*)(${ID})\s*(\{group\})?\s*:\s*([LRTB])\s*(<)?\s*(?:--|-\s*${TITLE}\s*-)\s*(>)?\s*([LRTB])\s*:\s*(${ID})\s*(\{group\})?\s*(%%.*)?$`
)
const ALIGN = new RegExp(String.raw`^(\s*)align\s+(row|column)\s+(.*?)\s*$`)
const KNOWN = /^\s*(%%|title\b|accTitle\b|accDescr\b|---)/
const HEADER = /^architecture-beta\s*$/

interface Decl {
  line: number
  id: string
  kind: 'group' | 'service' | 'junction'
  parent?: string
}
interface EdgeLine {
  line: number
  edge: Omit<ArchEdge, 'index'>
}
interface Doc {
  lines: string[]
  header: number
  model: ArchModel
  decls: Decl[]
  edgeLines: EdgeLine[]
}

const unquote = (title: string) =>
  /^(["']).*\1$/.test(title)
    ? title
        .slice(1, -1)
        .replace(/\\(.)/g, '$1')
    : title.trim()

function parseDoc(code: string): Doc | null {
  const lines = code.split('\n')
  let header = 0
  while (header < lines.length && (!lines[header]!.trim() || lines[header]!.trim().startsWith('%%'))) header++
  if (!HEADER.test(lines[header]?.trim() ?? '')) return null
  const nodes: ArchNode[] = []
  const groups: ArchGroup[] = []
  const decls: Decl[] = []
  const edgeLines: EdgeLine[] = []
  const opaque: number[] = []
  for (let n = header + 1; n < lines.length; n++) {
    const raw = lines[n]!
    if (!raw.trim()) continue
    const decl = DECL.exec(raw)
    if (decl) {
      const [, , kind, id, icon, iconText, title, parent] = decl
      const label = title !== undefined ? unquote(title) : iconText !== undefined ? unquote(iconText) : id!
      if (kind === 'group')
        groups.push({
          id: id!,
          label,
          ...(icon && { icon }),
          ...(parent && { parent })
        })
      else
        nodes.push({
          id: id!,
          label,
          kind: 'service',
          ...(icon && { icon }),
          ...(parent && { group: parent })
        })
      decls.push({
        line: n,
        id: id!,
        kind: kind as 'group' | 'service',
        ...(parent && { parent })
      })
      continue
    }
    const junction = JUNCTION.exec(raw)
    if (junction) {
      nodes.push({
        id: junction[2]!,
        label: junction[2]!,
        kind: 'junction',
        ...(junction[3] && { group: junction[3] })
      })
      decls.push({
        line: n,
        id: junction[2]!,
        kind: 'junction',
        ...(junction[3] && { parent: junction[3] })
      })
      continue
    }
    const edge = EDGE.exec(raw)
    if (edge) {
      const [, , from, fromGroup, fromSide, tail, title, head, toSide, to, toGroup] = edge
      edgeLines.push({
        line: n,
        edge: {
          from: from!,
          to: to!,
          fromSide: fromSide as ArchSide,
          toSide: toSide as ArchSide,
          fromGroup: !!fromGroup,
          toGroup: !!toGroup,
          tail: !!tail,
          head: !!head,
          ...(title !== undefined && { label: unquote(title) })
        }
      })
      continue
    }
    if (ALIGN.test(raw) || KNOWN.test(raw)) continue
    opaque.push(n + 1)
  }
  return {
    lines,
    header,
    decls,
    edgeLines,
    model: {
      nodes,
      groups,
      edges: edgeLines.map((e, index) => ({ index, ...e.edge })),
      opaque
    }
  }
}

/** O diagrama de arquitetura como serviços, grupos e ligações, ou null quando o código não é um. */
export function parseArchitecture(code: string): ArchModel | null {
  return parseDoc(code)?.model ?? null
}

const lead = (line: string) => /^\s*/.exec(line)![0]
/** Título entre colchetes: sem colchete nem quebra de linha (o Mermaid não aceita). */
const title = (label: string) => label.replace(/[\r\n]+/g, ' ').replace(/[[\]]/g, '').trim()
const tail = (line: string) => /\s*%%.*$/.exec(line)?.[0] ?? ''

function declText(d: { kind: 'group' | 'service'; id: string; icon?: string; label?: string; parent?: string }): string {
  return `${d.kind} ${d.id}${d.icon ? `(${d.icon})` : ''}${d.label !== undefined && d.label !== d.id ? `[${title(d.label)}]` : ''}${d.parent ? ` in ${d.parent}` : ''}`
}

function edgeText(e: Omit<ArchEdge, 'index'>): string {
  const label = e.label ? `-[${title(e.label)}]-` : '--'
  return `${e.from}${e.fromGroup ? '{group}' : ''}:${e.fromSide} ${e.tail ? '<' : ''}${label}${e.head ? '>' : ''} ${e.toSide}:${e.to}${e.toGroup ? '{group}' : ''}`
}

/** Recuo das linhas de conteúdo (o da primeira, ou dois espaços). */
function indentOf(doc: Doc): string {
  const sample = doc.lines.slice(doc.header + 1).find((l) => l.trim())
  return sample ? lead(sample) : '  '
}

/** Lugar de uma declaração nova: depois da última declaração (ou do cabeçalho). */
function declSlot(doc: Doc): number {
  return (doc.decls.length ? Math.max(...doc.decls.map((d) => d.line)) : doc.header) + 1
}
/** Lugar de uma ligação nova: depois do último conteúdo do diagrama. */
function endSlot(doc: Doc): number {
  let at = doc.header
  for (let n = doc.header + 1; n < doc.lines.length; n++) if (doc.lines[n]!.trim()) at = n
  return at + 1
}

/**
 * Ordem que o Mermaid exige: o grupo antes do que está nele, as duas pontas antes da ligação.
 * Desce a linha que ficou antes da hora para logo depois da que ela precisa.
 */
function ensureOrder(code: string): string {
  for (let round = 0; round < 64; round++) {
    const doc = parseDoc(code)
    if (!doc) return code
    const lineOf = new Map(doc.decls.map((d) => [d.id, d.line]))
    let move: { from: number; after: number } | null = null
    for (const d of doc.decls) {
      const at = d.parent ? lineOf.get(d.parent) : undefined
      if (at !== undefined && at > d.line) {
        move = { from: d.line, after: at }
        break
      }
    }
    if (!move)
      for (const e of doc.edgeLines) {
        const need = Math.max(lineOf.get(e.edge.from) ?? -1, lineOf.get(e.edge.to) ?? -1)
        if (need > e.line) {
          move = { from: e.line, after: need }
          break
        }
      }
    if (!move) return code
    const lines = [...doc.lines]
    const [text] = lines.splice(move.from, 1)
    lines.splice(move.after, 0, text!)
    code = lines.join('\n')
  }
  return code
}

function uniqueId(model: ArchModel, label: string, fallback: string): string {
  const base =
    label
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((w, i) => (i ? w[0]!.toUpperCase() + w.slice(1) : w.toLowerCase()))
      .join('')
      .slice(0, 24) || fallback
  const taken = new Set([...model.nodes.map((n) => n.id), ...model.groups.map((g) => g.id)])
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}${n}`
  return id
}

/** Reescreve o `in` da declaração (serviço, junção ou grupo), mantendo ícone, título e comentário. */
function setParent(lines: string[], line: number, parent: string | undefined) {
  const raw = lines[line]!
  const decl = DECL.exec(raw)
  if (decl) {
    const [, indent, kind, id, icon, iconText, label] = decl
    const keep = label !== undefined ? `[${label}]` : ''
    lines[line] = `${indent}${kind} ${id}${icon ? `(${icon})` : iconText ?? ''}${keep}${parent ? ` in ${parent}` : ''}${tail(raw)}`
    return
  }
  const junction = JUNCTION.exec(raw)
  if (junction) lines[line] = `${junction[1]}junction ${junction[2]}${parent ? ` in ${parent}` : ''}${tail(raw)}`
}

/** Grupo de cada id, para conferir ciclos e o `{group}` das ligações. */
const parentMap = (model: ArchModel) =>
  new Map<string, string | undefined>([...model.nodes.map((n) => [n.id, n.group] as const), ...model.groups.map((g) => [g.id, g.parent] as const)])

/** Tira o `{group}` das ligações em que ele não vale mais (ponta sem grupo, ou as duas no mesmo). */
function fixGroupFlags(code: string): string {
  const doc = parseDoc(code)
  if (!doc) return code
  const parent = parentMap(doc.model)
  let changed = false
  for (const { line, edge } of doc.edgeLines) {
    const a = parent.get(edge.from)
    const b = parent.get(edge.to)
    const same = !!a && a === b
    const fromGroup = edge.fromGroup && !!a && !same
    const toGroup = edge.toGroup && !!b && !same
    if (fromGroup !== edge.fromGroup || toGroup !== edge.toGroup) {
      doc.lines[line] = `${lead(doc.lines[line]!)}${edgeText({ ...edge, fromGroup, toGroup })}${tail(doc.lines[line]!)}`
      changed = true
    }
  }
  return changed ? doc.lines.join('\n') : code
}

const OPPOSITE: Record<ArchSide, ArchSide> = { L: 'R', R: 'L', T: 'B', B: 'T' }

/** Aplica uma edição do visual ao código; código que não é architecture-beta volta igual. */
export function editArchitecture(code: string, edit: ArchEdit): { code: string; id?: string } {
  const doc = parseDoc(code)
  if (!doc) return { code }
  const { model, lines } = doc
  const node = (id: string) => model.nodes.find((n) => n.id === id)
  const group = (id: string) => model.groups.find((g) => g.id === id)
  const declOf = (id: string) => doc.decls.find((d) => d.id === id)
  const finish = (text: string, id?: string) => {
    const out = ensureOrder(fixGroupFlags(text))
    return { code: out, ...(id && { id }) }
  }
  switch (edit.type) {
    case 'add-service': {
      const id = uniqueId(model, edit.label, 'servico')
      const parent = edit.group && group(edit.group) ? edit.group : undefined
      lines.splice(
        declSlot(doc),
        0,
        `${indentOf(doc)}${declText({
          kind: 'service',
          id,
          icon: edit.icon ?? 'server',
          label: edit.label,
          ...(parent && { parent })
        })}`
      )
      return finish(lines.join('\n'), id)
    }
    case 'add-junction': {
      const id = uniqueId(model, 'juncao', 'juncao')
      const parent = edit.group && group(edit.group) ? edit.group : undefined
      lines.splice(declSlot(doc), 0, `${indentOf(doc)}junction ${id}${parent ? ` in ${parent}` : ''}`)
      return finish(lines.join('\n'), id)
    }
    case 'rename':
    case 'set-icon': {
      const d = declOf(edit.id)
      if (!d || d.kind === 'junction') return { code }
      const current = d.kind === 'group' ? group(d.id)! : node(d.id)!
      const icon = edit.type === 'set-icon' ? edit.icon.replace(/[()\s]/g, '') : current.icon
      const label = edit.type === 'rename' ? title(edit.label) || d.id : current.label
      lines[d.line] = `${lead(lines[d.line]!)}${declText({
        kind: d.kind,
        id: d.id,
        ...(icon && { icon }),
        label,
        ...(d.parent && { parent: d.parent })
      })}${tail(lines[d.line]!)}`
      return { code: lines.join('\n') }
    }
    case 'remove-node': {
      const d = declOf(edit.id)
      if (!d || d.kind === 'group') return { code }
      const gone = new Set<number>([d.line])
      for (const e of doc.edgeLines) if (e.edge.from === d.id || e.edge.to === d.id) gone.add(e.line)
      lines.forEach((l, i) => {
        const align = ALIGN.exec(l)
        if (!align) return
        const members = align[3]!.split(/\s+/).filter(Boolean)
        if (!members.includes(d.id)) return
        const rest = members.filter((m) => m !== d.id)
        if (rest.length < 2) gone.add(i)
        else lines[i] = `${align[1]}align ${align[2]} ${rest.join(' ')}`
      })
      return { code: lines.filter((_, i) => !gone.has(i)).join('\n') }
    }
    case 'add-edge':
    case 'reconnect-edge': {
      const old = edit.type === 'reconnect-edge' ? doc.edgeLines[edit.index] : undefined
      if (edit.type === 'reconnect-edge' && !old) return { code }
      // Ponta num grupo: um serviço do grupo com {group} (o de dentro mais direto).
      const end = (id: string): { id: string; group: boolean } | null => {
        if (node(id)) return { id, group: false }
        if (!group(id)) return null
        const inside = (g: string): string | undefined =>
          model.nodes.find((n) => n.group === g && n.kind === 'service')?.id ??
          model.groups
            .filter((c) => c.parent === g)
            .map((c) => inside(c.id))
            .find(Boolean)
        const member = inside(id)
        return member ? { id: member, group: true } : null
      }
      const from = end(edit.from)
      const to = end(edit.to)
      if (!from || !to || from.id === to.id) return { code }
      const fromSide = edit.fromSide ?? old?.edge.fromSide ?? 'R'
      const toSide = edit.toSide ?? old?.edge.toSide ?? OPPOSITE[fromSide]
      const text = edgeText({
        from: from.id,
        to: to.id,
        fromSide,
        toSide,
        // Religar sem trocar a ponta mantém o {group} dela.
        fromGroup: from.group || (!!old && old.edge.from === from.id && old.edge.fromGroup),
        toGroup: to.group || (!!old && old.edge.to === to.id && old.edge.toGroup),
        tail: old?.edge.tail ?? false,
        head: old?.edge.head ?? false,
        ...(old ? old.edge.label !== undefined && { label: old.edge.label } : edit.type === 'add-edge' && edit.label && { label: edit.label })
      })
      if (old) lines[old.line] = `${lead(lines[old.line]!)}${text}${tail(lines[old.line]!)}`
      else lines.splice(endSlot(doc), 0, `${indentOf(doc)}${text}`)
      return finish(lines.join('\n'))
    }
    case 'remove-edge': {
      const e = doc.edgeLines[edit.index]
      if (!e) return { code }
      lines.splice(e.line, 1)
      return { code: lines.join('\n') }
    }
    case 'edge-label':
    case 'edge-arrows': {
      const e = doc.edgeLines[edit.index]
      if (!e) return { code }
      const next =
        edit.type === 'edge-label'
          ? (() => {
              const { label: _old, ...rest } = e.edge
              const label = title(edit.label)
              return label ? { ...rest, label } : rest
            })()
          : { ...e.edge, tail: edit.tail, head: edit.head }
      lines[e.line] = `${lead(lines[e.line]!)}${edgeText(next)}${tail(lines[e.line]!)}`
      return { code: lines.join('\n') }
    }
    case 'add-group': {
      const id = uniqueId(model, edit.label, 'grupo')
      // O grupo novo vai antes da primeira declaração, para valer em qualquer `in` de baixo.
      const first = doc.decls.length ? Math.min(...doc.decls.map((d) => d.line)) : doc.header + 1
      lines.splice(
        first,
        0,
        `${indentOf(doc)}${declText({
          kind: 'group',
          id,
          icon: edit.icon ?? 'cloud',
          label: edit.label
        })}`
      )
      let out = lines.join('\n')
      for (const member of edit.nodes ?? []) out = editArchitecture(out, { type: 'move-to-group', id: member, group: id }).code
      return finish(out, id)
    }
    case 'remove-group': {
      const d = declOf(edit.id)
      if (!d || d.kind !== 'group') return { code }
      for (const m of doc.decls) if (m.parent === d.id) setParent(lines, m.line, d.parent)
      lines.splice(d.line, 1)
      return finish(lines.join('\n'))
    }
    case 'move-to-group': {
      const d = declOf(edit.id)
      if (!d) return { code }
      const target = edit.group ?? undefined
      if (target === d.parent) return { code }
      if (target) {
        if (!group(target)) return { code }
        // Grupo dentro dele mesmo (ou de um de dentro dele): recusado.
        const parent = parentMap(model)
        for (let at: string | undefined = target; at; at = parent.get(at)) if (at === d.id) return { code }
      }
      setParent(lines, d.line, target)
      return finish(lines.join('\n'))
    }
  }
}
