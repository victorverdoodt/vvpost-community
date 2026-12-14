import {
  editFlowchart,
  parseFlowchart,
  type FlowchartModel,
  type FlowEdit,
  type FlowEditResult,
  type FlowNode,
  type FlowShape
} from '@vvpost/core/docs/mermaid-flowchart'
import { editState, endId, parseState, startId, type StateEdit, type StateKind } from '@vvpost/core/docs/mermaid-state'
import { t } from '../../../../i18n'

/** Desenho especial de um nó no canvas: ponto do início, alvo do fim, barra do fork/join. */
export type NodeLook = 'dot' | 'ring' | 'bar'

/**
 * O que muda entre os diagramas que o canvas edita (fluxograma e estados): como ler e escrever o
 * código, as formas da paleta e o que dá para fazer com ligações e grupos.
 */
export interface CanvasKind {
  kind: 'flowchart' | 'state'
  parse(code: string): FlowchartModel | null
  edit(code: string, edit: FlowEdit): FlowEditResult
  shapes(): { shape: FlowShape; title: string }[]
  /** Ligação com estilo (contínua, tracejada, grossa). */
  edgeStyles: boolean
  /** Criar, renomear e desfazer grupos, e arrastar nós entre eles. */
  groupsEditable: boolean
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

export const FLOWCHART: CanvasKind = {
  kind: 'flowchart',
  parse: parseFlowchart,
  edit: editFlowchart,
  shapes: flowchartShapes,
  edgeStyles: true,
  groupsEditable: true,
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

function stateEdit(edit: FlowEdit): StateEdit | null {
  switch (edit.type) {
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
  groupsEditable: false,
  look: (n) =>
    n.shape === 'circle' ? 'dot' : n.shape === 'double-circle' ? 'ring' : n.shape === 'trapezoid' || n.shape === 'trapezoid-alt' ? 'bar' : undefined,
  ends: (n) => ({ start: startId(n.group), end: endId(n.group) })
}
