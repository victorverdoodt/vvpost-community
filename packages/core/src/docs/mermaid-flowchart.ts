/**
 * Fluxograma Mermaid como modelo editável: o editor visual (arrastar e soltar) lê os nós e as
 * ligações daqui e devolve cada mudança como texto. A edição preserva o código: só a linha tocada é
 * reescrita, e comentários, classDef, style, click e linhas que o modelo não entende ficam como estão.
 */
import { label as quoteLabel } from './diagrams'

export type FlowShape =
  | 'rect'
  | 'round'
  | 'stadium'
  | 'subroutine'
  | 'cylinder'
  | 'circle'
  | 'double-circle'
  | 'diamond'
  | 'hexagon'
  | 'asymmetric'
  | 'parallelogram'
  | 'parallelogram-alt'
  | 'trapezoid'
  | 'trapezoid-alt'

/** Delimitadores de cada forma, do mais longo para o mais curto na hora de ler. */
export const FLOW_SHAPES: Record<FlowShape, readonly [string, string]> = {
  'double-circle': ['(((', ')))'],
  stadium: ['([', '])'],
  subroutine: ['[[', ']]'],
  cylinder: ['[(', ')]'],
  circle: ['((', '))'],
  hexagon: ['{{', '}}'],
  parallelogram: ['[/', '/]'],
  'trapezoid-alt': ['[\\', '/]'],
  trapezoid: ['[/', '\\]'],
  'parallelogram-alt': ['[\\', '\\]'],
  rect: ['[', ']'],
  round: ['(', ')'],
  diamond: ['{', '}'],
  asymmetric: ['>', ']']
}
const SHAPE_ORDER = Object.keys(FLOW_SHAPES) as FlowShape[]

export type FlowDirection = 'TB' | 'TD' | 'BT' | 'LR' | 'RL'
export type EdgeStyle = 'solid' | 'dotted' | 'thick' | 'invisible'

export interface FlowNode {
  id: string
  label: string
  shape: FlowShape
  /** Nó escrito com @{ ... } (forma nova, ícone, imagem): o rótulo edita, a forma fica. */
  object?: boolean
  icon?: string
  /** Subgrafo em que o nó apareceu primeiro. */
  group?: string
}
export interface FlowEdge {
  index: number
  from: string
  to: string
  label?: string
  style: EdgeStyle
  /** Ponta: seta, círculo, x ou nenhuma. */
  head: '>' | 'o' | 'x' | ''
  both: boolean
}
export interface FlowGroup {
  id: string
  label: string
  /** Subgrafo em volta deste, quando ele está dentro de outro. */
  parent?: string
}
export interface FlowchartModel {
  direction: FlowDirection
  nodes: FlowNode[]
  edges: FlowEdge[]
  groups: FlowGroup[]
  /** Linhas (1-based) que o modelo não entendeu: ficam no código, fora do visual. */
  opaque: number[]
}

export type FlowEdit =
  | { type: 'add-node'; label: string; shape?: FlowShape; id?: string }
  | { type: 'rename-node'; id: string; label: string }
  | { type: 'set-shape'; id: string; shape: FlowShape }
  | { type: 'remove-node'; id: string }
  | { type: 'add-edge'; from: string; to: string; label?: string }
  | { type: 'remove-edge'; index: number }
  | { type: 'edge-label'; index: number; label: string }
  | {
      type: 'edge-style'
      index: number
      style: Exclude<EdgeStyle, 'invisible'>
    }
  | { type: 'reconnect-edge'; index: number; from: string; to: string }
  | { type: 'direction'; direction: FlowDirection }
  /** Subgrafo novo no nível de cima, já com os nós dados dentro dele. */
  | { type: 'add-group'; label: string; nodes?: string[] }
  | { type: 'rename-group'; id: string; label: string }
  /** Desfaz o subgrafo: as linhas de dentro ficam, sem o `subgraph`/`end` em volta. */
  | { type: 'remove-group'; id: string }
  /** Põe o nó no subgrafo (ou tira de todos, com null), mexendo só nas linhas que o citam. */
  | { type: 'move-to-group'; id: string; group: string | null }

// ---------------------------------------------------------------------------------------------
// Leitura

type Shape = { kind: 'bracket'; shape: FlowShape; label: string } | { kind: 'object'; props: [string, string][] }
interface NodeRef {
  id: string
  shape?: Shape
  cls?: string
}
interface Link {
  raw: string
  label?: string
  style: EdgeStyle
  head: FlowEdge['head']
  both: boolean
}
interface Chain {
  groups: NodeRef[][]
  links: Link[]
}
interface Line {
  raw: string
  indent: string
  chains?: Chain[]
  dirty?: boolean
  group?: string
}
interface Span {
  open: Line
  close?: Line
  /** Escrito como `subgraph "Título"` (sem id no código). */
  quoted: boolean
  /** Ids citados direto no subgrafo (nós das linhas dele e os subgrafos de dentro). */
  mentions: string[]
}
interface Doc {
  lines: Line[]
  header: number
  direction: FlowDirection
  groups: FlowGroup[]
  opaque: number[]
  spans: Map<string, Span>
  /** Subgrafos na ordem em que fecham (o `end`), que é a ordem em que o Mermaid os monta. */
  closed: string[]
}

const ID = /^[\p{L}\p{N}_]+(?:-(?=[\p{L}\p{N}_])[\p{L}\p{N}_]+)*/u
const KEYWORD_LINE = /^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr|%%|end\b)/
const STYLE_LINE = /^(classDef|class|style|linkStyle|click)\b/
const HEADER = /^(flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?\s*;?\s*$/i

function parseDoc(code: string): Doc | null {
  const lines: Line[] = code.split('\n').map((raw) => ({ raw, indent: /^\s*/.exec(raw)![0] }))
  let i = 0
  // Frontmatter (---\nconfig\n---) antes do cabeçalho.
  if (lines[0]?.raw.trim() === '---') {
    i = lines.findIndex((l, n) => n > 0 && l.raw.trim() === '---') + 1
    if (i === 0) return null
  }
  while (i < lines.length && (!lines[i]!.raw.trim() || lines[i]!.raw.trim().startsWith('%%'))) i++
  const head = HEADER.exec(lines[i]?.raw.trim() ?? '')
  if (!head) return null
  const doc: Doc = {
    lines,
    header: i,
    direction: ((head[2] ?? 'TB').toUpperCase() as FlowDirection) ?? 'TB',
    groups: [],
    opaque: [],
    spans: new Map(),
    closed: []
  }
  const stack: string[] = []
  for (let n = i + 1; n < lines.length; n++) {
    const line = lines[n]!
    const text = line.raw.trim()
    if (!text) continue
    const sub = /^subgraph\s+(.*)$/.exec(text)
    if (sub) {
      const rest = sub[1]!.trim()
      const g = parseGroup(rest, doc.groups.length)
      const parent = stack.at(-1)
      if (parent) {
        g.parent = parent
        doc.spans.get(parent)?.mentions.push(g.id)
      }
      doc.groups.push(g)
      doc.spans.set(g.id, {
        open: line,
        quoted: /^"/.test(rest),
        mentions: []
      })
      stack.push(g.id)
      continue
    }
    if (/^end\s*;?$/.test(text)) {
      const id = stack.pop()
      if (id) {
        doc.spans.get(id)!.close = line
        doc.closed.push(id)
      }
      continue
    }
    if (KEYWORD_LINE.test(text)) continue
    const chains = parseStatements(text)
    if (chains) {
      line.chains = chains
      line.group = stack.at(-1)
      const span = line.group && doc.spans.get(line.group)
      if (span) for (const c of chains) for (const g of c.groups) for (const r of g) span.mentions.push(r.id)
    } else doc.opaque.push(n + 1)
  }
  return doc
}

/**
 * Em que subgrafo cada nó fica, como o Mermaid decide: o primeiro subgrafo a fechar que cita o nó
 * (o de dentro fecha antes do de fora). Menção fora de subgrafo não conta.
 */
function membership(doc: Doc): Map<string, string> {
  const out = new Map<string, string>()
  const groupIds = new Set(doc.groups.map((g) => g.id))
  for (const id of doc.closed) for (const m of doc.spans.get(id)!.mentions) if (!out.has(m) && !groupIds.has(m)) out.set(m, id)
  return out
}

function parseGroup(rest: string, n: number): FlowGroup {
  const quoted = /^"([^"]*)"$/.exec(rest)
  if (quoted) return { id: `grupo${n + 1}`, label: decode(quoted[1]!) }
  const m = /^([\p{L}\p{N}_-]+)\s*\[\s*"?([^"\]]*)"?\s*\]\s*$/u.exec(rest)
  if (m) return { id: m[1]!, label: decode(m[2]!) }
  const id = /^[\p{L}\p{N}_-]+$/u.test(rest) ? rest : `grupo${n + 1}`
  return { id, label: rest }
}

function parseStatements(text: string): Chain[] | null {
  const chains: Chain[] = []
  let p = 0
  const ws = () => {
    while (p < text.length && /\s/.test(text[p]!)) p++
  }
  while (p < text.length) {
    const chain: Chain = { groups: [], links: [] }
    for (;;) {
      const group: NodeRef[] = []
      for (;;) {
        ws()
        const ref = readNode(text, p)
        if (!ref) return null
        group.push(ref.node)
        p = ref.end
        ws()
        if (text[p] === '&') {
          p++
          continue
        }
        break
      }
      chain.groups.push(group)
      const link = readLink(text, p)
      if (!link) break
      chain.links.push(link.link)
      p = link.end
    }
    chains.push(chain)
    ws()
    if (text[p] === ';') {
      p++
      ws()
      continue
    }
    if (p < text.length) return null
  }
  return chains.length ? chains : null
}

function readNode(text: string, start: number): { node: NodeRef; end: number } | null {
  const id = ID.exec(text.slice(start))
  if (!id) return null
  let p = start + id[0].length
  const node: NodeRef = { id: id[0] }
  if (text.startsWith('@{', p)) {
    const close = text.indexOf('}', p)
    if (close < 0) return null
    node.shape = {
      kind: 'object',
      props: parseProps(text.slice(p + 2, close))
    }
    p = close + 1
  } else {
    for (const shape of SHAPE_ORDER) {
      const [open, closeTok] = FLOW_SHAPES[shape]
      if (!text.startsWith(open, p)) continue
      const body = p + open.length
      let label: string
      let end: number
      if (text[body] === '"') {
        const q = text.indexOf('"', body + 1)
        if (q < 0 || !text.startsWith(closeTok, q + 1)) continue
        label = text.slice(body, q + 1)
        end = q + 1
      } else {
        end = text.indexOf(closeTok, body)
        if (end < 0) continue
        label = text.slice(body, end)
        // [/a/] e [/a\] começam igual: a forma é a do primeiro fechamento que aparece.
        const rival = SHAPE_ORDER.find((s) => s !== shape && FLOW_SHAPES[s][0] === open && text.indexOf(FLOW_SHAPES[s][1], body) >= 0 && text.indexOf(FLOW_SHAPES[s][1], body) < end)
        if (rival) continue
      }
      node.shape = { kind: 'bracket', shape, label: label.trim() }
      p = end + closeTok.length
      break
    }
  }
  const cls = /^:::([\w-]+)/.exec(text.slice(p))
  if (cls) {
    node.cls = cls[1]
    p += cls[0].length
  }
  return { node, end: p }
}

function parseProps(body: string): [string, string][] {
  const out: [string, string][] = []
  for (const m of body.matchAll(/([\w-]+)\s*:\s*("(?:[^"\\]|\\.)*"|[^,]+)/g)) out.push([m[1]!, m[2]!.trim()])
  return out
}
const unquote = (v: string) => (v.startsWith('"') ? v.slice(1, -1) : v)
const ENTITIES: Record<string, string> = {
  quot: '"',
  lt: '<',
  gt: '>',
  amp: '&',
  '35': '#',
  '59': ';',
  '123': '{',
  '125': '}'
}
/** Entidades do Mermaid (#quot;, #35;...) de volta para o texto que o visual mostra. */
const decode = (v: string) => v.replace(/#(quot|lt|gt|amp|\d+);/g, (m, e: string) => ENTITIES[e] ?? (/^\d+$/.test(e) ? String.fromCharCode(Number(e)) : m))

const LINK = /^\s*(<)?(-{2,}|={2,}|-\.+-|~{3,})(>|o|x)?(?=[\s\p{L}\p{N}_|"])/u
const LINK_TEXT = /^\s*(<)?(--|==|-\.)\s+([^|]+?)\s+(-{2,}|={2,}|\.-+)(>|o|x)?(?=[\s\p{L}\p{N}_"])/u

function readLink(text: string, start: number): { link: Link; end: number } | null {
  const rest = text.slice(start)
  const withText = LINK_TEXT.exec(rest)
  if (withText) {
    const style: EdgeStyle = withText[2] === '==' ? 'thick' : withText[2] === '-.' ? 'dotted' : 'solid'
    const head = (withText[5] ?? '') as FlowEdge['head']
    return {
      link: {
        raw: withText[0].trim(),
        label: withText[3]!.trim(),
        style,
        head,
        both: !!withText[1]
      },
      end: start + withText[0].length
    }
  }
  const m = LINK.exec(rest)
  if (!m) return null
  let end = start + m[0].length
  const body = m[2]!
  const style: EdgeStyle = body.startsWith('~') ? 'invisible' : body.startsWith('=') ? 'thick' : body.includes('.') ? 'dotted' : 'solid'
  const link: Link = {
    raw: m[0].trim(),
    style,
    head: (m[3] ?? '') as FlowEdge['head'],
    both: !!m[1]
  }
  const pipe = /^\s*\|([^|]*)\|/.exec(text.slice(end))
  if (pipe) {
    link.label = unquote(pipe[1]!.trim())
    link.raw += `|${pipe[1]}|`
    end += pipe[0].length
  }
  return { link, end }
}

// ---------------------------------------------------------------------------------------------
// Modelo

function model(doc: Doc): FlowchartModel {
  const nodes = new Map<string, FlowNode>()
  const edges: FlowEdge[] = []
  const groupIds = new Set(doc.groups.map((g) => g.id))
  const member = membership(doc)
  const see = (ref: NodeRef) => {
    let node = nodes.get(ref.id)
    if (!node) {
      const group = member.get(ref.id)
      node = {
        id: ref.id,
        label: ref.id,
        shape: groupIds.has(ref.id) ? 'subroutine' : 'rect',
        ...(group && { group })
      }
      nodes.set(ref.id, node)
    }
    if (ref.shape?.kind === 'bracket') {
      node.label = decode(ref.shape.label.replace(/^"([^]*)"$/, '$1'))
      node.shape = ref.shape.shape
    } else if (ref.shape?.kind === 'object') {
      const props = new Map(ref.shape.props.map(([k, v]) => [k, unquote(v)]))
      node.object = true
      node.label = decode(props.get('label') ?? node.label)
      const icon = props.get('icon')
      if (icon) node.icon = icon
      const shape = props.get('shape')
      if (shape) node.shape = OBJECT_SHAPES[shape] ?? 'rect'
    }
  }
  for (const line of doc.lines) {
    for (const chain of line.chains ?? []) {
      chain.groups.forEach((g) => g.forEach((r) => see(r)))
      chain.links.forEach((link, k) => {
        for (const a of chain.groups[k]!)
          for (const b of chain.groups[k + 1]!)
            edges.push({
              index: edges.length,
              from: a.id,
              to: b.id,
              ...(link.label !== undefined && { label: link.label }),
              style: link.style,
              head: link.head,
              both: link.both
            })
      })
    }
  }
  return {
    direction: doc.direction,
    nodes: [...nodes.values()],
    edges,
    groups: doc.groups,
    opaque: doc.opaque
  }
}

/** Formas novas (@{ shape: ... }) mais comuns, para o visual escolher um desenho parecido. */
const OBJECT_SHAPES: Record<string, FlowShape> = {
  rect: 'rect',
  rounded: 'round',
  stadium: 'stadium',
  subproc: 'subroutine',
  cyl: 'cylinder',
  db: 'cylinder',
  circle: 'circle',
  diam: 'diamond',
  decision: 'diamond',
  hex: 'hexagon',
  lean_r: 'parallelogram',
  lean_l: 'parallelogram-alt',
  trap_b: 'trapezoid',
  trap_t: 'trapezoid-alt',
  doc: 'rect',
  das: 'cylinder'
}

/** O fluxograma como nós e ligações, ou null quando o código não é um fluxograma. */
export function parseFlowchart(code: string): FlowchartModel | null {
  const doc = parseDoc(code)
  return doc && model(doc)
}

// ---------------------------------------------------------------------------------------------
// Escrita

/** Rótulo na sintaxe do Mermaid: sem aspas quando dá, entre aspas (com entidades) quando precisa. */
function labelText(text: string): string {
  const clean = text.replace(/[\r\n]+/g, ' ').trim()
  return /^[\p{L}\p{N} _.,:?!'-]+$/u.test(clean) ? clean : `"${quoteLabel(clean)}"`
}

function refText(ref: NodeRef): string {
  let out = ref.id
  if (ref.shape?.kind === 'bracket') {
    const [open, close] = FLOW_SHAPES[ref.shape.shape]
    out += `${open}${ref.shape.label}${close}`
  } else if (ref.shape?.kind === 'object') out += `@{ ${ref.shape.props.map(([k, v]) => `${k}: ${v}`).join(', ')} }`
  if (ref.cls) out += `:::${ref.cls}`
  return out
}

function chainText(chain: Chain): string {
  let out = chain.groups[0]!.map(refText).join(' & ')
  chain.links.forEach((l, k) => (out += ` ${l.raw} ${chain.groups[k + 1]!.map(refText).join(' & ')}`))
  return out
}

function linkRaw(style: EdgeStyle, head: FlowEdge['head'], both: boolean, label?: string): string {
  const end = head || ''
  const body = style === 'thick' ? (end ? '==' : '===') : style === 'dotted' ? '-.-' : style === 'invisible' ? '~~~' : end ? '--' : '---'
  const base = `${both ? '<' : ''}${body}${end}`
  return label ? `${base}|${labelText(label)}|` : base
}

function emit(doc: Doc): string {
  return doc.lines
    .flatMap((l) => {
      if (!l.dirty) return [l.raw]
      const chains = (l.chains ?? []).filter((c) => c.groups.length)
      return chains.map((c) => `${l.indent}${chainText(c)}`)
    })
    .join('\n')
}

/** Cada ligação com o lugar onde ela está escrita. */
function edgeSites(doc: Doc): { line: Line; chain: Chain; link: number }[] {
  const out: { line: Line; chain: Chain; link: number }[] = []
  for (const line of doc.lines)
    for (const chain of line.chains ?? [])
      chain.links.forEach((_, k) => {
        for (let n = 0; n < chain.groups[k]!.length * chain.groups[k + 1]!.length; n++) out.push({ line, chain, link: k })
      })
  return out
}

function refsOf(doc: Doc, id: string): { line: Line; ref: NodeRef }[] {
  const out: { line: Line; ref: NodeRef }[] = []
  for (const line of doc.lines) for (const chain of line.chains ?? []) for (const g of chain.groups) for (const ref of g) if (ref.id === id) out.push({ line, ref })
  return out
}

function defining(doc: Doc, id: string) {
  const refs = refsOf(doc, id)
  return refs.find((r) => r.ref.shape) ?? refs[0]
}

/** Quebra a cadeia nos pontos em que um grupo ficou vazio ou uma ligação saiu. */
function splitChain(chain: Chain, drop: Set<number>): Chain[] {
  const out: Chain[] = []
  let cur: Chain = { groups: [], links: [] }
  chain.groups.forEach((g, k) => {
    if (g.length) cur.groups.push(g)
    else if (cur.groups.length) {
      out.push(cur)
      cur = { groups: [], links: [] }
    }
    if (k < chain.links.length) {
      if (!g.length || !chain.groups[k + 1]!.length || drop.has(k)) {
        if (cur.groups.length) out.push(cur)
        cur = { groups: [], links: [] }
      } else cur.links.push(chain.links[k]!)
    }
  })
  if (cur.groups.length) out.push(cur)
  return out
}

/** Depois de tirar ligações, linkStyle aponta para outros índices: renumera e tira as que sumiram. */
function reindexLinkStyles(doc: Doc, removed: number[]) {
  if (!removed.length) return
  const gone = new Set(removed)
  for (const line of doc.lines) {
    const m = /^(\s*linkStyle\s+)([\d,\s]+?)(\s+.*)$/.exec(line.raw)
    if (!m) continue
    const kept = m[2]!
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => !gone.has(n))
      .map((n) => n - removed.filter((r) => r < n).length)
    line.raw = kept.length ? `${m[1]}${kept.join(',')}${m[3]}` : GONE
  }
  doc.lines = doc.lines.filter((l) => l.raw !== GONE)
}
const GONE = '\u0000'

function uniqueId(doc: Doc, base: string): string {
  const taken = new Set(model(doc).nodes.map((n) => n.id).concat(doc.groups.map((g) => g.id)))
  const slug =
    base
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24) || 'no'
  const start = /^\d/.test(slug) ? `n_${slug}` : slug
  let id = start
  for (let n = 2; taken.has(id); n++) id = `${start}${n}`
  return id
}

/** Onde entra uma linha nova: depois da última linha de nós/ligações de fora dos subgrafos. */
function insertAt(doc: Doc): number {
  let at = doc.header
  doc.lines.forEach((l, n) => {
    if (l.chains && !l.group) at = n
  })
  if (at === doc.header) {
    // Sem nada ainda no nível de cima: antes de classDef/style do fim, se houver.
    let n = doc.lines.length
    while (n - 1 > doc.header && (!doc.lines[n - 1]!.raw.trim() || STYLE_LINE.test(doc.lines[n - 1]!.raw.trim()))) n--
    return n
  }
  return at + 1
}

function addLine(doc: Doc, text: string) {
  const sample = doc.lines.find((l) => l.chains && !l.group)?.indent ?? '  '
  const chains = parseStatements(text)
  doc.lines.splice(insertAt(doc), 0, {
    raw: `${sample}${text}`,
    indent: sample,
    ...(chains && { chains })
  })
}

export interface FlowEditResult {
  code: string
  /** Id do nó criado (add-node). */
  id?: string
}

/** Aplica uma edição do visual ao código. Sem mudança (ou código que não é fluxograma), devolve o mesmo código. */
export function editFlowchart(code: string, edit: FlowEdit): FlowEditResult {
  const doc = parseDoc(code)
  if (!doc) return { code }
  switch (edit.type) {
    case 'direction': {
      const line = doc.lines[doc.header]!
      line.raw = line.raw.replace(/^(\s*)(flowchart|graph)\b.*$/i, `$1$2 ${edit.direction}`)
      return { code: emit(doc) }
    }
    case 'add-node': {
      const id = edit.id && !model(doc).nodes.some((n) => n.id === edit.id) ? edit.id : uniqueId(doc, edit.label)
      const [open, close] = FLOW_SHAPES[edit.shape ?? 'rect']
      addLine(doc, `${id}${open}${labelText(edit.label)}${close}`)
      return { code: emit(doc), id }
    }
    case 'rename-node':
    case 'set-shape': {
      const site = defining(doc, edit.id)
      if (!site) return { code }
      const { ref, line } = site
      if (ref.shape?.kind === 'object') {
        const key = edit.type === 'rename-node' ? 'label' : 'shape'
        const value = edit.type === 'rename-node' ? `"${quoteLabel(edit.label)}"` : objectShape(edit.shape)
        const props = ref.shape.props.filter(([k]) => k !== key)
        ref.shape.props = [...props, [key, value]]
      } else {
        const current =
          ref.shape?.kind === 'bracket'
            ? ref.shape
            : {
                kind: 'bracket' as const,
                shape: 'rect' as FlowShape,
                label: labelText(edit.id)
              }
        ref.shape = {
          kind: 'bracket',
          shape: edit.type === 'set-shape' ? edit.shape : current.shape,
          label: edit.type === 'rename-node' ? labelText(edit.label) : current.label
        }
      }
      line.dirty = true
      return { code: emit(doc) }
    }
    case 'remove-node': {
      const before = model(doc).edges
      const removed = before.filter((e) => e.from === edit.id || e.to === edit.id).map((e) => e.index)
      for (const line of doc.lines) {
        if (!line.chains?.some((c) => c.groups.some((g) => g.some((r) => r.id === edit.id)))) continue
        line.chains = line.chains.flatMap((c) =>
          splitChain({ groups: c.groups.map((g) => g.filter((r) => r.id !== edit.id)), links: c.links }, new Set())
        )
        line.dirty = true
      }
      // style/click/class do nó saem junto.
      for (const line of doc.lines) {
        const t = line.raw.trim()
        if (new RegExp(`^(style|click)\\s+${escape(edit.id)}(\\s|$)`).test(t)) line.raw = GONE
        const cls = /^(\s*class\s+)([^\s]+)(\s+.*)$/.exec(line.raw)
        if (cls) {
          const ids = cls[2]!.split(',').filter((x) => x !== edit.id)
          line.raw = ids.length ? `${cls[1]}${ids.join(',')}${cls[3]}` : GONE
        }
      }
      doc.lines = doc.lines.filter((l) => l.raw !== GONE)
      tidy(doc)
      reindexLinkStyles(doc, removed)
      return { code: emit(doc) }
    }
    case 'add-edge': {
      if (!edit.from || !edit.to) return { code }
      addLine(doc, `${edit.from} ${linkRaw('solid', '>', false, edit.label)} ${edit.to}`)
      return { code: emit(doc) }
    }
    case 'add-group': {
      const id = uniqueId(doc, edit.label)
      const indent = doc.lines.find((l) => l.chains && !l.group)?.indent ?? '  '
      const at = insertAt(doc)
      doc.lines.splice(at, 0, { raw: `${indent}subgraph ${id} [${labelText(edit.label)}]`, indent }, { raw: `${indent}end`, indent })
      let code = emit(doc)
      for (const node of edit.nodes ?? [])
        code = editFlowchart(code, {
          type: 'move-to-group',
          id: node,
          group: id
        }).code
      return { code, id }
    }
    case 'rename-group': {
      const span = doc.spans.get(edit.id)
      if (!span) return { code }
      const label = edit.label.replace(/[\r\n]+/g, ' ').trim() || edit.id
      span.open.raw = span.quoted ? `${span.open.indent}subgraph "${quoteLabel(label)}"` : `${span.open.indent}subgraph ${edit.id} [${labelText(label)}]`
      return { code: emit(doc) }
    }
    case 'remove-group': {
      const span = doc.spans.get(edit.id)
      if (!span) return { code }
      const from = doc.lines.indexOf(span.open)
      const to = span.close ? doc.lines.indexOf(span.close) : doc.lines.length
      const shift = groupIndent(doc, span).length - span.open.indent.length
      for (const line of doc.lines.slice(from + 1, to)) {
        const cut = Math.min(shift, line.indent.length)
        line.raw = line.raw.slice(cut)
        line.indent = line.indent.slice(cut)
      }
      if (span.close) doc.lines.splice(to, 1)
      doc.lines.splice(from, 1)
      return { code: emit(doc) }
    }
    case 'move-to-group':
      return { code: moveToGroup(doc, edit.id, edit.group) ?? code }
    case 'remove-edge':
    case 'edge-label':
    case 'edge-style':
    case 'reconnect-edge': {
      const sites = edgeSites(doc)
      const site = sites[edit.index]
      if (!site) return { code }
      const { chain, link: k, line } = site
      const multi = chain.groups[k]!.length * chain.groups[k + 1]!.length > 1
      if (edit.type === 'remove-edge' || edit.type === 'reconnect-edge' || multi) {
        // Ligação de um grupo com &, ou que sai: a cadeia é quebrada e as outras ligações reescritas uma a uma.
        const edges = model(doc).edges
        const siblings = sites.map((s, n) => ({ s, n })).filter(({ s }) => s.chain === chain && s.link === k)
        const link = chain.links[k]!
        const keep = siblings.filter(({ n }) => n !== edit.index).map(({ n }) => edges[n]!)
        const parts = splitChain(chain, new Set([k]))
        const idx = line.chains!.indexOf(chain)
        line.chains!.splice(idx, 1, ...parts)
        const extra: string[] = keep.map((e) => `${e.from} ${link.raw} ${e.to}`)
        const e = edges[edit.index]!
        if (edit.type === 'reconnect-edge') extra.push(`${edit.from} ${link.raw} ${edit.to}`)
        else if (edit.type === 'edge-label') extra.push(`${e.from} ${linkRaw(link.style, link.head, link.both, edit.label)} ${e.to}`)
        else if (edit.type === 'edge-style') extra.push(`${e.from} ${linkRaw(edit.style, link.head || '>', link.both, link.label)} ${e.to}`)
        for (const t of extra) line.chains!.push(...(parseStatements(t) ?? []))
        line.dirty = true
        tidy(doc)
        // Só a remoção muda os índices (as outras reescritas vão para o fim da linha: a ordem pode mudar).
        if (edit.type === 'remove-edge') reindexLinkStyles(doc, [edit.index])
        return { code: emit(doc) }
      }
      const link = chain.links[k]!
      chain.links[k] =
        edit.type === 'edge-label'
          ? {
              ...link,
              label: edit.label,
              raw: linkRaw(link.style, link.head, link.both, edit.label || undefined)
            }
          : {
              ...link,
              style: edit.style,
              raw: linkRaw(edit.style, link.head || '>', link.both, link.label)
            }
      line.dirty = true
      return { code: emit(doc) }
    }
  }
}

/** Recuo das linhas de dentro do subgrafo (o do `subgraph` mais dois espaços, se ainda não há nenhuma). */
function groupIndent(doc: Doc, span: Span): string {
  const from = doc.lines.indexOf(span.open) + 1
  const to = span.close ? doc.lines.indexOf(span.close) : doc.lines.length
  const inner = doc.lines.slice(from, to).find((l) => l.raw.trim())
  return inner && inner.indent.length > span.open.indent.length ? inner.indent : `${span.open.indent}  `
}

/** Linha nova logo antes do `end` do subgrafo. */
function addInside(doc: Doc, group: string, text: string) {
  const span = doc.spans.get(group)!
  const indent = groupIndent(doc, span)
  const chains = parseStatements(text)
  doc.lines.splice(span.close ? doc.lines.indexOf(span.close) : doc.lines.length, 0, { raw: `${indent}${text}`, indent, group, ...(chains && { chains }) })
}

const cites = (chain: Chain, id: string) => chain.groups.some((g) => g.some((r) => r.id === id))

/**
 * Leva o nó para o subgrafo (ou para fora de todos). As cadeias que o citam em outro subgrafo sobem
 * para o nível de cima, inteiras (a forma do nó vai junto); no destino entra uma linha com o id. Quem
 * estava na mesma cadeia e perderia o subgrafo ganha uma linha com o próprio id no subgrafo de antes.
 */
function moveToGroup(doc: Doc, id: string, group: string | null): string | null {
  if (doc.spans.has(id) || (group !== null && !doc.spans.has(group))) return null
  const before = membership(doc)
  if ((before.get(id) ?? null) === group || !model(doc).nodes.some((n) => n.id === id)) return null
  const moved: Chain[] = []
  for (const line of doc.lines) {
    if (!line.group || line.group === group || !line.chains?.some((c) => cites(c, id))) continue
    moved.push(...line.chains.filter((c) => cites(c, id)))
    line.chains = line.chains.filter((c) => !cites(c, id))
    line.dirty = true
  }
  // Uma linha só com o id, sem forma, não precisa subir se o nó aparece em outro lugar.
  const bare = (c: Chain) => c.groups.length === 1 && c.groups[0]!.length === 1 && !c.groups[0]![0]!.shape && !c.groups[0]![0]!.cls
  const elsewhere = refsOf(doc, id).length > 0
  for (const chain of moved) if (!(bare(chain) && elsewhere)) addLine(doc, chainText(chain))
  if (group && !doc.lines.some((l) => l.group === group && l.chains?.some((c) => cites(c, id)))) addInside(doc, group, id)
  const next = parseDoc(emit(doc))!
  const after = membership(next)
  for (const [node, g] of before) if (node !== id && after.get(node) !== g) addInside(next, g, node)
  return emit(next)
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Depois de quebrar uma cadeia, um nó sozinho e sem forma só fica se for a única menção a ele (senão
 * ele sumiria do diagrama); com forma ou classe ele fica sempre, para não perder o rótulo.
 */
function tidy(doc: Doc) {
  for (const line of doc.lines) {
    if (!line.dirty || !line.chains) continue
    line.chains = line.chains.filter((c) => {
      const only = c.groups.length === 1 && c.groups[0]!.length === 1 ? c.groups[0]![0]! : null
      return !only || only.shape || only.cls || refsOf(doc, only.id).length === 1
    })
  }
}

function objectShape(shape: FlowShape): string {
  const entry = Object.entries(OBJECT_SHAPES).find(([, s]) => s === shape)
  return entry ? entry[0] : 'rect'
}
