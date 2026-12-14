import {
  editFlowchart,
  parseFlowchart,
  type FlowchartModel,
  type FlowEdge,
  type FlowEdit,
  type FlowEditResult,
  type FlowNode,
  type FlowShape
} from '@vvpost/core/docs/mermaid-flowchart'
import { editState, endId, parseState, startId, type StateEdit, type StateKind } from '@vvpost/core/docs/mermaid-state'
import { editArchitecture, parseArchitecture, type ArchEdit, type ArchSide } from '@vvpost/core/docs/mermaid-architecture'
import { t } from '../../../../i18n'

/** Desenho especial de um nó no canvas: ponto do início, alvo do fim, barra do fork/join, junção. */
export type NodeLook = 'dot' | 'ring' | 'bar' | 'junction'

export type { ArchSide }
/** Ligação no canvas: a do fluxograma, com o lado de cada ponta e a seta de cá (architecture-beta). */
export interface CanvasEdge extends FlowEdge {
  sides?: { from: ArchSide; to: ArchSide }
  tail?: boolean
}
export interface CanvasModel extends Omit<FlowchartModel, 'edges'> {
  edges: CanvasEdge[]
}
/** Edições do canvas: as do fluxograma, com os lados da ligação, as setas e a junção. */
export type CanvasEdit =
  | FlowEdit
  | { type: 'add-edge'; from: string; to: string; label?: string; sides?: { from: ArchSide; to: ArchSide } }
  | { type: 'reconnect-edge'; index: number; from: string; to: string; sides?: { from: ArchSide; to: ArchSide } }
  | { type: 'edge-arrows'; index: number; tail: boolean; head: boolean }

/** Como o canvas fala dos grupos de cada tipo de diagrama. */
export interface GroupWords {
  /** Nome no botão e no seletor (Subgrafo, Estado composto, Grupo). */
  one: string
  title: string
  newTitle: string
  renameTitle: string
  initial: string
  none: string
  newOption: string
  of: string
  undo: string
  undoHint: string
  createHint: string
}

/**
 * O que muda entre os diagramas que o canvas edita (fluxograma e estados): como ler e escrever o
 * código, as formas da paleta e o que dá para fazer com ligações e grupos.
 */
export interface CanvasKind {
  kind: 'flowchart' | 'state' | 'architecture'
  parse(code: string): CanvasModel | null
  edit(code: string, edit: CanvasEdit): FlowEditResult
  shapes(): { shape: FlowShape; title: string }[]
  /** Formas que o seletor do nó oferece (padrão: todas as de shapes()). */
  shapeChoices?(): { shape: FlowShape; title: string }[]
  /** Ligação com estilo (contínua, tracejada, grossa). */
  edgeStyles: boolean
  /** Setas em cada ponta da ligação (sem seta, numa ou nas duas). */
  edgeArrows?: boolean
  /** Ligação presa a um lado do nó (alças nos quatro lados). */
  sides?: boolean
  /** O diagrama tem direção (o de arquitetura não: cada ligação diz o lado). */
  directional: boolean
  /** Criar, renomear e desfazer grupos, e arrastar nós entre eles. */
  groupsEditable: boolean
  groupWords(): GroupWords
  look(node: FlowNode): NodeLook | undefined
  /** Ids do início e do fim no escopo do nó, para "Ligar ao início/fim" (só estados). */
  ends?(node: FlowNode): { start: string; end: string }
}

export const flowchartShapes = (): { shape: FlowShape; title: string }[] => [
  { shape: 'rect', title: t('Processo') },
  { shape: 'round', title: t('Arredondado') },
  { shape: 'stadium', title: t('Início / fim') },
  { shape: 'diamond', title: t('Decisão') },
  { shape: 'cylinder', title: t('Banco de dados') },
  { shape: 'subroutine', title: t('Subprocesso') },
  { shape: 'parallelogram', title: t('Entrada / saída') },
  { shape: 'hexagon', title: t('Preparação') },
  { shape: 'circle', title: t('Círculo') },
  { shape: 'double-circle', title: t('Círculo duplo') },
  { shape: 'asymmetric', title: t('Bandeira') },
  { shape: 'trapezoid', title: t('Trapézio') },
  { shape: 'trapezoid-alt', title: t('Trapézio invertido') },
  { shape: 'parallelogram-alt', title: t('Entrada / saída (invertido)') }
]

const subgraphWords = (): GroupWords => ({
  one: t('Subgrafo'),
  title: t('Título do subgrafo'),
  newTitle: t('Novo subgrafo'),
  renameTitle: t('Renomear o subgrafo {id}'),
  initial: t('Grupo'),
  none: t('Fora de subgrafo'),
  newOption: t('Novo subgrafo…'),
  of: t('Subgrafo do nó'),
  undo: t('Desfazer subgrafo'),
  undoHint: t('Tira o subgrafo e deixa os nós dele onde estão'),
  createHint: t('Subgrafo novo: arraste nós para dentro do quadro')
})

/** Só as edições que o fluxograma conhece; lados e setas são do architecture-beta. */
const asFlow = (edit: CanvasEdit): FlowEdit | null => {
  if (edit.type === 'edge-arrows') return null
  if (edit.type === 'add-edge') return { type: 'add-edge', from: edit.from, to: edit.to, ...(edit.label && { label: edit.label }) }
  if (edit.type === 'reconnect-edge') return { type: 'reconnect-edge', index: edit.index, from: edit.from, to: edit.to }
  return edit
}

export const FLOWCHART: CanvasKind = {
  kind: 'flowchart',
  parse: parseFlowchart,
  edit(code, edit) {
    const e = asFlow(edit)
    return e ? editFlowchart(code, e) : { code }
  },
  shapes: flowchartShapes,
  edgeStyles: true,
  directional: true,
  groupsEditable: true,
  groupWords: subgraphWords,
  look: () => undefined
}

// Estados no canvas: cada tipo vira uma forma do fluxograma (a do seletor) e um desenho próprio.
const SHAPE_OF: Record<StateKind, FlowShape> = {
  state: 'round',
  choice: 'diamond',
  fork: 'trapezoid',
  join: 'trapezoid-alt',
  start: 'circle',
  end: 'double-circle'
}
const KIND_OF: Partial<Record<FlowShape, Exclude<StateKind, 'start' | 'end'>>> = {
  round: 'state',
  diamond: 'choice',
  trapezoid: 'fork',
  'trapezoid-alt': 'join'
}

function stateEdit(edit: CanvasEdit): StateEdit | null {
  switch (edit.type) {
    case 'add-group':
      return { type: 'add-composite', label: edit.label, ...(edit.nodes && { states: edit.nodes }) }
    case 'rename-group':
      return { type: 'rename-composite', id: edit.id, label: edit.label }
    case 'remove-group':
      return { type: 'remove-composite', id: edit.id }
    case 'move-to-group':
      return { type: 'move-to-composite', id: edit.id, group: edit.group }
    case 'add-node':
      return {
        type: 'add-state',
        label: edit.label,
        kind: KIND_OF[edit.shape ?? 'round'] ?? 'state'
      }
    case 'rename-node':
      return { type: 'rename-state', id: edit.id, label: edit.label }
    case 'set-shape':
      return KIND_OF[edit.shape] ? { type: 'set-kind', id: edit.id, kind: KIND_OF[edit.shape]! } : null
    case 'remove-node':
      return { type: 'remove-state', id: edit.id }
    case 'add-edge':
      return {
        type: 'add-transition',
        from: edit.from,
        to: edit.to,
        ...(edit.label && { label: edit.label })
      }
    case 'remove-edge':
      return { type: 'remove-transition', index: edit.index }
    case 'edge-label':
      return { type: 'transition-label', index: edit.index, label: edit.label }
    case 'reconnect-edge':
      return {
        type: 'reconnect-transition',
        index: edit.index,
        from: edit.from,
        to: edit.to
      }
    case 'direction':
      return {
        type: 'direction',
        direction: edit.direction === 'TD' ? 'TB' : edit.direction
      }
    default:
      return null
  }
}

export const STATE: CanvasKind = {
  kind: 'state',
  parse(code) {
    const m = parseState(code)
    if (!m) return null
    return {
      direction: m.direction,
      nodes: m.nodes.map((n) => ({
        id: n.id,
        label: n.kind === 'start' || n.kind === 'end' ? '' : n.label,
        shape: SHAPE_OF[n.kind],
        ...(n.group && { group: n.group })
      })),
      edges: m.edges.map((e) => ({
        index: e.index,
        from: e.from,
        to: e.to,
        ...(e.label !== undefined && { label: e.label }),
        style: 'solid',
        head: '>',
        both: false
      })),
      groups: m.groups,
      opaque: m.opaque
    }
  },
  edit(code, edit) {
    const e = stateEdit(edit)
    return e ? editState(code, e) : { code }
  },
  shapes: () => [
    { shape: 'round', title: t('Estado') },
    { shape: 'diamond', title: t('Escolha') },
    { shape: 'trapezoid', title: t('Fork') },
    { shape: 'trapezoid-alt', title: t('Join') }
  ],
  edgeStyles: false,
  directional: true,
  groupsEditable: true,
  groupWords: () => ({
    one: t('Estado composto'),
    title: t('Título do estado composto'),
    newTitle: t('Novo estado composto'),
    renameTitle: t('Renomear o estado composto {id}'),
    initial: t('Composto'),
    none: t('Fora de estado composto'),
    newOption: t('Novo estado composto…'),
    of: t('Estado composto do estado'),
    undo: t('Desfazer estado composto'),
    undoHint: t('Tira o bloco do estado composto: os estados de dentro sobem um nível e o início e o fim dele saem'),
    createHint: t('Estado composto novo: arraste estados para dentro do quadro')
  }),
  look: (n) =>
    n.shape === 'circle' ? 'dot' : n.shape === 'double-circle' ? 'ring' : n.shape === 'trapezoid' || n.shape === 'trapezoid-alt' ? 'bar' : undefined,
  ends: (n) => ({ start: startId(n.group), end: endId(n.group) })
}

// Arquitetura no canvas: o ícone de cada serviço vira uma forma (a do seletor) e o desenho mostra o ícone.
const ICON_SHAPE: Record<string, FlowShape> = {
  server: 'rect',
  database: 'cylinder',
  disk: 'subroutine',
  cloud: 'round',
  internet: 'circle'
}
const SHAPE_ICON: Partial<Record<FlowShape, string>> = Object.fromEntries(Object.entries(ICON_SHAPE).map(([icon, shape]) => [shape, icon]))
const JUNCTION: FlowShape = 'double-circle'

const archServices = () => [
  { shape: 'rect' as FlowShape, title: t('Servidor') },
  { shape: 'cylinder' as FlowShape, title: t('Banco de dados') },
  { shape: 'subroutine' as FlowShape, title: t('Disco') },
  { shape: 'round' as FlowShape, title: t('Nuvem') },
  { shape: 'circle' as FlowShape, title: t('Internet') }
]

function archEdit(edit: CanvasEdit): ArchEdit | null {
  switch (edit.type) {
    case 'add-node':
      return edit.shape === JUNCTION ? { type: 'add-junction' } : { type: 'add-service', label: edit.label, icon: SHAPE_ICON[edit.shape ?? 'rect'] ?? 'server' }
    case 'rename-node':
    case 'rename-group':
      return { type: 'rename', id: edit.id, label: edit.label }
    case 'set-shape':
      return SHAPE_ICON[edit.shape] ? { type: 'set-icon', id: edit.id, icon: SHAPE_ICON[edit.shape]! } : null
    case 'remove-node':
      return { type: 'remove-node', id: edit.id }
    case 'add-edge':
      return {
        type: 'add-edge',
        from: edit.from,
        to: edit.to,
        ...('sides' in edit && edit.sides && { fromSide: edit.sides.from, toSide: edit.sides.to }),
        ...(edit.label && { label: edit.label })
      }
    case 'reconnect-edge':
      return {
        type: 'reconnect-edge',
        index: edit.index,
        from: edit.from,
        to: edit.to,
        ...('sides' in edit && edit.sides && { fromSide: edit.sides.from, toSide: edit.sides.to })
      }
    case 'remove-edge':
      return { type: 'remove-edge', index: edit.index }
    case 'edge-label':
      return { type: 'edge-label', index: edit.index, label: edit.label }
    case 'edge-arrows':
      return { type: 'edge-arrows', index: edit.index, tail: edit.tail, head: edit.head }
    case 'add-group':
      return { type: 'add-group', label: edit.label, ...(edit.nodes && { nodes: edit.nodes }) }
    case 'remove-group':
      return { type: 'remove-group', id: edit.id }
    case 'move-to-group':
      return { type: 'move-to-group', id: edit.id, group: edit.group }
    default:
      return null
  }
}

export const ARCHITECTURE: CanvasKind = {
  kind: 'architecture',
  parse(code) {
    const m = parseArchitecture(code)
    if (!m) return null
    return {
      direction: 'LR',
      nodes: m.nodes.map((n) => ({
        id: n.id,
        label: n.kind === 'junction' ? '' : n.label,
        shape: n.kind === 'junction' ? JUNCTION : (ICON_SHAPE[n.icon ?? ''] ?? 'rect'),
        // Ícone de pacote (logos:aws-s3) não tem forma no seletor: fica como está.
        ...(n.icon && !ICON_SHAPE[n.icon] && { object: true }),
        ...(n.icon && { icon: n.icon }),
        ...(n.group && { group: n.group })
      })),
      edges: m.edges.map((e) => ({
        index: e.index,
        from: e.from,
        to: e.to,
        ...(e.label !== undefined && { label: e.label }),
        style: 'solid',
        head: e.head ? '>' : '',
        both: e.head && e.tail,
        tail: e.tail,
        sides: { from: e.fromSide, to: e.toSide }
      })),
      groups: m.groups.map((g) => ({ id: g.id, label: g.label, ...(g.parent && { parent: g.parent }) })),
      opaque: m.opaque
    }
  },
  edit(code, edit) {
    const e = archEdit(edit)
    return e ? editArchitecture(code, e) : { code }
  },
  shapes: () => [...archServices(), { shape: JUNCTION, title: t('Junção') }],
  shapeChoices: archServices,
  edgeStyles: false,
  edgeArrows: true,
  sides: true,
  directional: false,
  groupsEditable: true,
  groupWords: () => ({
    one: t('Grupo'),
    title: t('Título do grupo'),
    newTitle: t('Novo grupo'),
    renameTitle: t('Renomear o grupo {id}'),
    initial: t('Grupo'),
    none: t('Fora de grupo'),
    newOption: t('Novo grupo…'),
    of: t('Grupo do serviço'),
    undo: t('Desfazer grupo'),
    undoHint: t('Tira o grupo: o que estava nele passa para o grupo de fora'),
    createHint: t('Grupo novo: arraste serviços para dentro do quadro')
  }),
  look: (n) => (n.shape === JUNCTION && !n.label ? 'junction' : undefined)
}

export const canvasKind = (kind?: CanvasKind['kind']): CanvasKind => (kind === 'state' ? STATE : kind === 'architecture' ? ARCHITECTURE : FLOWCHART)
