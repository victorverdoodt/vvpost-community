import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Cloud, Database, Globe, Group, HardDrive, LayoutGrid, Server, Trash2, Ungroup, type LucideIcon } from 'lucide-react'
import type { EdgeStyle, FlowDirection, FlowNode, FlowShape } from '@vvpost/core/docs/mermaid-flowchart'
import { canvasKind, type ArchSide, type CanvasEdit, type CanvasKind, type NodeLook } from './canvas-kinds'
import { layoutFlowchart } from '@vvpost/core/docs/mermaid-layout'
import { Button, controlClass, cx, usePromptDialog } from '../../../../design-system'
import { HandleBoundsGuard } from '../../../flow-studio/HandleBoundsGuard'
import { InlineText, SHAPE_MIME, VisualBar } from './VisualBar'
import { centerOf, GROUP_PREFIX, groupAt, GroupBoxView, groupNodes, groupRects, membersOf, type GroupRect } from './FlowGroups'
import { t } from '../../../../i18n'
import { canvasAriaLabels } from '../../../../design-system/layout/canvasLabels'

const styles = (): {
  style: Exclude<EdgeStyle, 'invisible'>
  title: string
}[] => [
  { style: 'solid', title: t('Contínua') },
  { style: 'dotted', title: t('Tracejada') },
  { style: 'thick', title: t('Grossa') }
]
const arrows = (): { value: string; title: string }[] => [
  { value: '-', title: t('Sem seta') },
  { value: '->', title: t('Seta no fim') },
  { value: '<-', title: t('Seta no começo') },
  { value: '<->', title: t('Setas nas duas pontas') }
]
const directions = (): { value: FlowDirection; title: string }[] => [
  { value: 'TB', title: t('De cima para baixo') },
  { value: 'LR', title: t('Da esquerda para a direita') },
  { value: 'BT', title: t('De baixo para cima') },
  { value: 'RL', title: t('Da direita para a esquerda') }
]

/** Recortes das formas que não são retângulos (o canvas aproxima o desenho do Mermaid). */
const CLIP: Partial<Record<FlowShape, string>> = {
  diamond: 'polygon(50% 0, 100% 50%, 50% 100%, 0 50%)',
  hexagon: 'polygon(12% 0, 88% 0, 100% 50%, 88% 100%, 12% 100%, 0 50%)',
  parallelogram: 'polygon(12% 0, 100% 0, 88% 100%, 0 100%)',
  'parallelogram-alt': 'polygon(0 0, 88% 0, 100% 100%, 12% 100%)',
  trapezoid: 'polygon(12% 0, 88% 0, 100% 100%, 0 100%)',
  'trapezoid-alt': 'polygon(0 0, 100% 0, 88% 100%, 12% 100%)',
  asymmetric: 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 14% 50%)'
}
const ROUND: Partial<Record<FlowShape, string>> = {
  rect: 'rounded-sm',
  round: 'rounded-xl',
  stadium: 'rounded-full',
  subroutine: 'rounded-sm border-x-4 border-double',
  cylinder: 'rounded-[50%/16px]',
  circle: 'rounded-full',
  'double-circle': 'rounded-full outline outline-2 outline-offset-2 outline-border'
}

export function ShapeSwatch({ shape, className }: { shape: FlowShape; className?: string }) {
  const clip = CLIP[shape]
  return (
    <span
      aria-hidden
      className={cx('inline-block h-3 w-5 shrink-0 border border-fg/60 bg-accent/20', clip ? 'border-0 bg-accent/60' : ROUND[shape], className)}
      style={clip ? { clipPath: clip } : undefined}
    />
  )
}

type MermaidNodeData = {
  node: FlowNode
  look?: NodeLook
  source: Position
  target: Position
  /** Alças nos quatro lados, cada uma com o lado como id (architecture-beta). */
  sides?: boolean
}

/** Ícones do architecture-beta que o canvas desenha. */
const ARCH_ICON: Record<string, LucideIcon> = { server: Server, database: Database, disk: HardDrive, cloud: Cloud, internet: Globe }
const SIDE_POSITION: Record<ArchSide, Position> = { T: Position.Top, R: Position.Right, B: Position.Bottom, L: Position.Left }

/** Alças do nó: entrada e saída pela direção do diagrama, ou uma em cada lado (que liga e recebe). */
function Handles({ data, children }: { data: MermaidNodeData; children: ReactNode }) {
  if (!data.sides)
    return (
      <>
        <Handle type="target" position={data.target} />
        {children}
        <Handle type="source" position={data.source} />
      </>
    )
  return (
    <>
      {children}
      {(Object.keys(SIDE_POSITION) as ArchSide[]).map((side) => (
        <Handle key={side} id={side} type="source" position={SIDE_POSITION[side]} />
      ))}
    </>
  )
}
type MermaidNode = Node<MermaidNodeData, 'mermaid'>

function MermaidNodeView({ data, selected }: NodeProps<MermaidNode>) {
  const { node, look } = data
  if (look)
    return (
      <div
        data-testid={`visual-node-${node.id}`}
        title={look === 'bar' ? node.label : undefined}
        className={cx('relative', selected && 'drop-shadow-[0_0_4px_var(--color-accent)]')}
      >
        <Handles data={data}>
        {look === 'junction' ? (
          <div className={cx('h-4 w-4 rounded-full border-2', selected ? 'border-accent bg-accent/40' : 'border-fg/80 bg-panel')} />
        ) : look === 'bar' ? (
          <div className={cx('h-2 w-28 rounded-sm', selected ? 'bg-accent' : 'bg-fg/80')} />
        ) : (
          <div className={cx('flex h-6 w-6 items-center justify-center rounded-full', look === 'ring' ? 'border-2 border-fg/80' : 'bg-fg/80')}>
            {look === 'ring' && <div className="h-3 w-3 rounded-full bg-fg/80" />}
          </div>
        )}
        </Handles>
      </div>
    )
  const clip = CLIP[node.shape]
  const round = node.shape === 'circle' || node.shape === 'double-circle'
  const box: CSSProperties = clip ? { clipPath: clip } : {}
  if (data.sides) {
    // Serviço do architecture-beta: ícone em cima, título embaixo (como o Mermaid desenha).
    const Icon = ARCH_ICON[node.icon ?? ''] ?? Server
    return (
      <div data-testid={`visual-node-${node.id}`} className={cx('relative', selected && 'drop-shadow-[0_0_4px_var(--color-accent)]')}>
        <Handles data={data}>
          <div
            className={cx('flex w-32 flex-col items-center gap-1 rounded-md border bg-panel px-2 py-2 text-center text-xs text-fg', selected ? 'border-accent' : 'border-border')}
            title={node.icon}
          >
            <Icon size={20} aria-hidden className="text-muted" />
            <span className="line-clamp-2 break-words">{node.label}</span>
          </div>
        </Handles>
      </div>
    )
  }
  return (
    <div data-testid={`visual-node-${node.id}`} className={cx('relative', selected && 'drop-shadow-[0_0_4px_var(--color-accent)]')}>
      <Handles data={data}>
      <div
        className={cx(
          'flex items-center justify-center px-3 py-2 text-center text-xs text-fg',
          round ? 'h-20 w-20' : 'min-h-14 w-40',
          clip ? 'bg-accent/25 px-6' : cx('border bg-panel', selected ? 'border-accent' : 'border-border', ROUND[node.shape])
        )}
        style={box}
      >
        <span className="line-clamp-3 break-words">{node.icon ? `◆ ${node.label}` : node.label}</span>
      </div>
      </Handles>
    </div>
  )
}
const nodeTypes = { mermaid: MermaidNodeView, grupo: GroupBoxView }

const SIDES: Record<FlowDirection, [Position, Position]> = {
  TB: [Position.Top, Position.Bottom],
  TD: [Position.Top, Position.Bottom],
  BT: [Position.Bottom, Position.Top],
  LR: [Position.Left, Position.Right],
  RL: [Position.Right, Position.Left]
}

const kindOf = canvasKind
/** Palavra da linha do grupo no código, para o editor mostrar onde ele está. */
const GROUP_KEYWORD: Record<CanvasKind['kind'], string> = { flowchart: 'subgraph', state: 'state', architecture: 'group' }
const isSide = (id: string | null | undefined): id is ArchSide => id === 'T' || id === 'R' || id === 'B' || id === 'L'
const OPPOSITE: Record<ArchSide, ArchSide> = { T: 'B', B: 'T', L: 'R', R: 'L' }
const NEW_GROUP = '\u0000novo'
/** Início e fim aparecem como [*] na barra, sem o escopo que o visual põe no id. */
const star = (id: string) => (id.startsWith('[*]') ? '[*]' : id)

type Selection = { kind: 'node'; id: string } | { kind: 'edge'; index: number } | { kind: 'group'; id: string } | null

/**
 * Fluxograma em canvas (React Flow): arrastar uma forma da barra cria o nó, puxar de uma alça a
 * outro nó cria a ligação, arrastar a ponta de uma ligação religa, Delete exclui e duplo clique
 * renomeia. Cada gesto vira uma edição no código (editFlowchart), e o código digitado volta para o
 * canvas: as duas vistas são o mesmo texto. As posições arrastadas valem para a sessão; o desenho
 * final é o do Mermaid.
 */
export default function FlowchartCanvas(props: FlowchartCanvasProps) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}

interface FlowchartCanvasProps {
  /** Que diagrama o canvas edita; sem ele, fluxograma. */
  kind?: CanvasKind['kind']
  code: string
  onChange(code: string): void
  /** Nó escolhido no canvas: o editor de código mostra onde ele está. */
  onReveal(id: string): void
}

function Canvas(props: FlowchartCanvasProps) {
  const flow = useReactFlow()
  const dialog = usePromptDialog()
  const kind = kindOf(props.kind)
  const model = useMemo(() => kind.parse(props.code), [kind, props.code])
  const shapes = kind.shapes
  const shapeKey = model ? `${model.direction}|${model.nodes.map((n) => n.id).join(',')}|${model.edges.map((e) => `${e.from}>${e.to}`).join(',')}` : ''
  const auto = useMemo(() => (model ? layoutFlowchart(model) : new Map<string, { x: number; y: number }>()), [shapeKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const manual = useRef(new Map<string, { x: number; y: number }>())
  const [selection, setSelection] = useState<Selection>(null)
  const [nodes, setNodes] = useState<MermaidNode[]>([])
  // Quadros dos subgrafos congelados enquanto um nó é arrastado: soltar fora do quadro tira o nó dele.
  const frozen = useRef<GroupRect[] | null>(null)
  const startedIn = useRef<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const latest = useRef(props)
  latest.current = props
  const surface = useRef<HTMLDivElement>(null)
  const focusSurface = () => {
    if (!surface.current?.contains(document.activeElement)) surface.current?.focus()
  }

  const apply = useCallback((edit: CanvasEdit) => {
    const r = kindOf(latest.current.kind).edit(latest.current.code, edit)
    if (r.code !== latest.current.code) latest.current.onChange(r.code)
    return r
  }, [])

  useEffect(() => {
    if (!model) return
    const [target, source] = SIDES[model.direction]
    // Mantém a medida que o React Flow já fez do nó: um objeto novo sem `measured` some até ser
    // medido de novo, e as ligações dele piscavam (escondidas) a cada clique que muda a seleção.
    setNodes((prev) => {
      const before = new Map(prev.map((p) => [p.id, p]))
      const boxes = new Set(model.groups.map((g) => g.id))
      // Estado composto citado numa transição é o quadro dele, não um nó à parte.
      return model.nodes
        .filter((n) => !boxes.has(n.id))
        .map((n) => ({
          ...(before.get(n.id)?.measured && {
            measured: before.get(n.id)!.measured
          }),
          id: n.id,
          type: 'mermaid',
          position: manual.current.get(n.id) ?? auto.get(n.id) ?? { x: 0, y: 0 },
          selected: selection?.kind === 'node' && selection.id === n.id,
          data: {
            node: n,
            ...(kind.look(n) && { look: kind.look(n) }),
            ...(kind.sides && { sides: true }),
            source,
            target
          }
        }))
    })
  }, [model, auto, selection, kind])

  const boxIds = useMemo(() => new Set(model?.groups.map((g) => g.id)), [model])
  const edges = useMemo<Edge[]>(
    () =>
      (model?.edges ?? []).map((e) => ({
        id: `e${e.index}`,
        source: boxIds.has(e.from) ? `${GROUP_PREFIX}${e.from}` : e.from,
        target: boxIds.has(e.to) ? `${GROUP_PREFIX}${e.to}` : e.to,
        ...(e.sides && { sourceHandle: e.sides.from, targetHandle: e.sides.to }),
        ...(e.tail && { markerStart: { type: MarkerType.ArrowClosed } }),
        ...(e.label && { label: e.label }),
        reconnectable: true,
        selected: selection?.kind === 'edge' && selection.index === e.index,
        ...(e.head && {
          markerEnd: {
            type: e.head === '>' ? MarkerType.ArrowClosed : MarkerType.Arrow
          }
        }),
        style: {
          strokeWidth: e.style === 'thick' ? 3 : 1.5,
          ...(e.style === 'dotted' && { strokeDasharray: '5 4' }),
          ...(e.style === 'invisible' && { opacity: 0.25 })
        },
        data: { index: e.index }
      })),
    [model, selection, boxIds]
  )

  const rects = useMemo(() => (model ? groupRects(model, nodes) : []), [model, nodes])
  const shown = useMemo<Node[]>(
    () => [
      ...groupNodes(
        frozen.current ?? rects,
        selection?.kind === 'group' ? selection.id : null,
        hover,
        model ? SIDES[model.direction] : [Position.Top, Position.Bottom]
      ),
      ...nodes
    ],
    [rects, nodes, selection, hover, model]
  )
  const current = useRef({ model, rects })
  current.current = { model, rects }

  const onNodesChange = useCallback((changes: NodeChange<Node>[]) => {
    const mine: NodeChange<MermaidNode>[] = []
    for (const c of changes) {
      if (c.type === 'remove' || c.type === 'select') continue
      if (!('id' in c) || !c.id.startsWith(GROUP_PREFIX)) {
        mine.push(c as NodeChange<MermaidNode>)
        continue
      }
      // Arrastar o quadro leva junto os nós de dentro (o quadro é sempre a volta deles).
      const { model: m, rects: r } = current.current
      const rect = r.find((x) => `${GROUP_PREFIX}${x.id}` === c.id)
      if (c.type !== 'position' || !c.position || !m || !rect) continue
      const dx = c.position.x - rect.x
      const dy = c.position.y - rect.y
      if (!dx && !dy) continue
      const members = new Set(membersOf(m, rect.id))
      setNodes((ns) =>
        ns.map((n) => {
          if (!members.has(n.id)) return n
          const position = { x: n.position.x + dx, y: n.position.y + dy }
          manual.current.set(n.id, position)
          return { ...n, position }
        })
      )
    }
    for (const c of mine) if (c.type === 'position' && c.position) manual.current.set(c.id, c.position)
    if (mine.length) setNodes((ns) => applyNodeChanges(mine, ns))
  }, [])

  const isGroup = (id: string) => id.startsWith(GROUP_PREFIX)
  const groupOf = (id: string) => id.slice(GROUP_PREFIX.length)

  const remove = useCallback(
    (sel: { nodes: string[]; edges: number[] }) => {
      const gone = new Set(sel.nodes)
      const edgesFirst = sel.edges
        .filter((i) => {
          const e = model?.edges[i]
          return e && !gone.has(e.from) && !gone.has(e.to)
        })
        .sort((a, b) => b - a)
      let code = latest.current.code
      for (const index of edgesFirst) code = kind.edit(code, { type: 'remove-edge', index }).code
      for (const id of sel.nodes) {
        code = kind.edit(code, { type: 'remove-node', id }).code
        manual.current.delete(id)
      }
      if (code !== latest.current.code) latest.current.onChange(code)
      setSelection(null)
    },
    [model, kind]
  )

  const renameGroup = async (id: string) => {
    const group = model?.groups.find((g) => g.id === id)
    if (!group) return
    const words = kind.groupWords()
    const label = await dialog.prompt({
      title: words.renameTitle.replace('{id}', id),
      label: words.title,
      initial: group.label
    })
    if (label) apply({ type: 'rename-group', id, label })
  }
  const newGroup = async (nodes?: string[]) => {
    const words = kind.groupWords()
    const label = await dialog.prompt({
      title: words.newTitle,
      label: words.title,
      initial: words.initial
    })
    if (!label) return
    const r = apply({ type: 'add-group', label, ...(nodes && { nodes }) })
    if (r.id) setSelection(nodes?.length ? { kind: 'node', id: nodes[0]! } : { kind: 'group', id: r.id })
  }

  const rename = async (id: string) => {
    const node = model?.nodes.find((n) => n.id === id)
    if (!node) return
    const label = await dialog.prompt({
      title: t('Renomear {id}', { id }),
      label: t('Texto do nó'),
      initial: node.label
    })
    if (label) apply({ type: 'rename-node', id, label })
  }
  const relabel = async (index: number) => {
    const edge = model?.edges[index]
    if (!edge) return
    const label = await dialog.prompt({ title: t('Texto da ligação {de} → {para}', { de: edge.from, para: edge.to }), label: t('Texto (vazio tira)'), initial: edge.label ?? '' })
    if (label !== null) apply({ type: 'edge-label', index, label })
  }

  const onDragOver = (e: DragEvent) => {
    // Blocos da paleta seguem para a seção (entram no código); aqui só as formas da barra.
    if (e.dataTransfer.types.includes(SHAPE_MIME)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
    }
  }
  const onDrop = (e: DragEvent) => {
    const shape = e.dataTransfer.getData(SHAPE_MIME) as FlowShape
    if (shape) {
      e.preventDefault()
      const title = shapes().find((s) => s.shape === shape)?.title ?? t('Novo nó')
      const at = flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      // Soltar dentro de um quadro cria o nó já no grupo dele: uma edição só no código.
      const inside = kind.groupsEditable ? groupAt(rects, at) : null
      const code = latest.current.code
      let r = kind.edit(code, { type: 'add-node', label: title, shape })
      if (r.id && inside) r = { ...kind.edit(r.code, { type: 'move-to-group', id: r.id, group: inside }), id: r.id }
      if (r.code !== code) latest.current.onChange(r.code)
      if (r.id) {
        manual.current.set(r.id, { x: at.x - 80, y: at.y - 28 })
        setSelection({ kind: 'node', id: r.id })
      }
    }
  }

  if (!model) return null
  const node = selection?.kind === 'node' ? model.nodes.find((n) => n.id === selection.id) : undefined
  const edge = selection?.kind === 'edge' ? model.edges[selection.index] : undefined
  const group = selection?.kind === 'group' ? model.groups.find((g) => g.id === selection.id) : undefined
  const look = node && kind.look(node)
  const words = kind.groupWords()
  const groupSelect = (target: { id: string; group?: string }) =>
    kind.groupsEditable && (
      <select
        aria-label={words.of}
        className={controlClass}
        value={target.group ?? ''}
        onChange={(e) => {
          if (e.target.value === NEW_GROUP) void newGroup([target.id])
          else
            apply({
              type: 'move-to-group',
              id: target.id,
              group: e.target.value || null
            })
        }}
      >
        <option value="">{words.none}</option>
        {model.groups
          .filter((g) => g.id !== target.id)
          .map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        <option value={NEW_GROUP}>{words.newOption}</option>
      </select>
    )

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="diagram-visual" data-kind={kind.kind}>
      <VisualBar>
        {node && look === 'junction' ? (
          <>
            <span className="font-mono text-muted">{node.id}</span>
            <span className="text-muted">{t('Junção')}</span>
            {groupSelect(node)}
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={() => remove({ nodes: [node.id], edges: [] })}>
              {t('Excluir a junção')}
            </Button>
          </>
        ) : node && (look === 'dot' || look === 'ring') ? (
          <>
            <span className="text-muted">{look === 'dot' ? t('Início ([*])') : t('Fim ([*])')}</span>
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={() => remove({ nodes: [node.id], edges: [] })}>
              {look === 'dot' ? t('Excluir o início') : t('Excluir o fim')}
            </Button>
          </>
        ) : node ? (
          <>
            <span className="font-mono text-muted">{node.id}</span>
            <InlineText label={t('Texto do nó')} value={node.label} onCommit={(label) => apply({ type: 'rename-node', id: node.id, label })} />
            {!node.object && (kind.shapeChoices ?? shapes)().some((s) => s.shape === node.shape) && (
              <select
                aria-label={t('Forma do nó')}
                className={controlClass}
                value={node.shape}
                onChange={(e) =>
                  apply({
                    type: 'set-shape',
                    id: node.id,
                    shape: e.target.value as FlowShape
                  })
                }
              >
                {(kind.shapeChoices ?? shapes)().map((s) => (
                  <option key={s.shape} value={s.shape}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
            {kind.ends && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  title={t('Transição do início ([*]) até este estado')}
                  onClick={() =>
                    apply({
                      type: 'add-edge',
                      from: kind.ends!(node).start,
                      to: node.id
                    })
                  }
                >
                  {t('Ligar ao início')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  title={t('Transição deste estado até o fim ([*])')}
                  onClick={() =>
                    apply({
                      type: 'add-edge',
                      from: node.id,
                      to: kind.ends!(node).end
                    })
                  }
                >
                  {t('Ligar ao fim')}
                </Button>
              </>
            )}
            {groupSelect(node)}
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={() => remove({ nodes: [node.id], edges: [] })}>
              {t('Excluir nó')}
            </Button>
          </>
        ) : group ? (
          <>
            <span className="font-mono text-muted">{group.id}</span>
            <InlineText label={words.title} value={group.label} onCommit={(label) => apply({ type: 'rename-group', id: group.id, label })} />
            {/* Grupo dentro de grupo: no architecture-beta é o `in` da linha do grupo. */}
            {kind.kind === 'architecture' && groupSelect({ id: group.id, ...(group.parent && { group: group.parent }) })}
            <Button
              size="sm"
              variant="ghost"
              icon={<Ungroup size={12} aria-hidden />}
              title={words.undoHint}
              onClick={() => {
                apply({ type: 'remove-group', id: group.id })
                setSelection(null)
              }}
            >
              {words.undo}
            </Button>
          </>
        ) : edge ? (
          <>
            <span className="font-mono text-muted">
              {star(edge.from)} → {star(edge.to)}
            </span>
            <InlineText label={t('Texto da ligação')} value={edge.label ?? ''} onCommit={(label) => apply({ type: 'edge-label', index: edge.index, label })} />
            {kind.edgeArrows && (
              <select
                aria-label={t('Setas da ligação')}
                className={controlClass}
                value={`${edge.tail ? '<' : ''}-${edge.head ? '>' : ''}`}
                onChange={(e) =>
                  apply({
                    type: 'edge-arrows',
                    index: edge.index,
                    tail: e.target.value.startsWith('<'),
                    head: e.target.value.endsWith('>')
                  })
                }
              >
                {arrows().map((a) => (
                  <option key={a.value} value={a.value}>
                    {a.title}
                  </option>
                ))}
              </select>
            )}
            {kind.edgeStyles && (
              <select
                aria-label={t('Estilo da ligação')}
                className={controlClass}
                value={edge.style === 'invisible' ? 'solid' : edge.style}
                onChange={(e) =>
                  apply({
                    type: 'edge-style',
                    index: edge.index,
                    style: e.target.value as 'solid'
                  })
                }
              >
                {styles().map((s) => (
                  <option key={s.style} value={s.style}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={() => remove({ nodes: [], edges: [edge.index] })}>
              {t('Excluir ligação')}
            </Button>
          </>
        ) : (
          <>
            <span className="text-muted">{t('Arraste uma forma:')}</span>
            <ul className="flex flex-wrap gap-1" aria-label={t('Formas')}>
              {shapes().slice(0, 7).map((s) => (
                <li key={s.shape}>
                  <button
                    type="button"
                    draggable
                    title={t('{forma}: arraste para o canvas (ou clique)', { forma: s.title })}
                    aria-label={t('Forma {forma}', { forma: s.title })}
                    onDragStart={(e) => {
                      e.dataTransfer.setData(SHAPE_MIME, s.shape)
                      e.dataTransfer.effectAllowed = 'copy'
                    }}
                    onClick={() => {
                      const r = apply({ type: 'add-node', label: s.title, shape: s.shape })
                      if (r.id) setSelection({ kind: 'node', id: r.id })
                    }}
                    className="flex cursor-grab items-center gap-1 rounded border border-border px-1.5 py-0.5 hover:bg-border/50"
                  >
                    <ShapeSwatch shape={s.shape} />
                    <span>{s.title}</span>
                  </button>
                </li>
              ))}
            </ul>
            {kind.groupsEditable && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Group size={12} aria-hidden />}
                title={words.createHint}
                onClick={() => void newGroup()}
              >
                {words.one}
              </Button>
            )}
            {kind.kind === 'architecture' && (
              <span className="text-muted">{t('Puxe a ligação do lado do serviço de onde ela sai até o lado em que chega.')}</span>
            )}
            <span className="flex-1" />
            {kind.directional && (
            <select
              aria-label={kind.kind === 'state' ? t('Direção do diagrama') : t('Direção do fluxograma')}
              className={controlClass}
              value={model.direction === 'TD' ? 'TB' : model.direction}
              onChange={(e) => {
                // Outra direção: as posições arrastadas não valem mais, o canvas volta ao automático.
                manual.current.clear()
                apply({
                  type: 'direction',
                  direction: e.target.value as FlowDirection
                })
              }}
            >
              {directions().map((d) => (
                <option key={d.value} value={d.value}>
                  {d.title}
                </option>
              ))}
            </select>
            )}
            <Button
              size="sm"
              variant="ghost"
              icon={<LayoutGrid size={12} aria-hidden />}
              title={t('Volta às posições automáticas')}
              onClick={() => {
                manual.current.clear()
                setNodes((ns) =>
                  ns.map((n) => ({
                    ...n,
                    position: auto.get(n.id) ?? n.position
                  }))
                )
                void flow.fitView({ maxZoom: 1 })
              }}
            >
              {t('Reorganizar')}
            </Button>
          </>
        )}
      </VisualBar>
      {model.opaque.length > 0 && (
        <p className="shrink-0 border-b border-border bg-warning/10 px-2 py-1 text-xs text-warning">
          {t('A linha {linhas} fica só no código (o visual não entende essa sintaxe e não mexe nela).', {
            n: model.opaque.length,
            linhas: model.opaque.join(', '),
            plural: 'As linhas {linhas} ficam só no código (o visual não entende essa sintaxe e não mexe nela).'
          })}
        </p>
      )}
      <div
        ref={surface}
        tabIndex={-1}
        className="min-h-0 flex-1 outline-none"
        onDragOver={onDragOver}
        onDrop={onDrop}
        onKeyDown={(e) => {
          // Delete/Backspace no canvas exclui o que está escolhido (o código desfaz com Ctrl+Z).
          if (e.key !== 'Delete' && e.key !== 'Backspace') return
          if ((e.target as HTMLElement).closest('input, textarea, select, [contenteditable="true"]')) return
          if (selection?.kind === 'group') {
            apply({ type: 'remove-group', id: selection.id })
            setSelection(null)
          } else if (selection?.kind === 'node') remove({ nodes: [selection.id], edges: [] })
          else if (selection?.kind === 'edge') remove({ nodes: [], edges: [selection.index] })
          else return
          e.preventDefault()
        }}
      >
        <ReactFlow
          nodes={shown}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          connectionMode={kind.sides ? ConnectionMode.Loose : ConnectionMode.Strict}
          onConnect={(c: Connection) =>
            c.source &&
            c.target &&
            apply({
              type: 'add-edge',
              from: c.source,
              to: c.target,
              ...(kind.sides && isSide(c.sourceHandle) && isSide(c.targetHandle) && { sides: { from: c.sourceHandle, to: c.targetHandle } })
            })
          }
          // Soltar a ligação em cima do nó (não só na alça) também liga.
          onConnectEnd={(event, state) => {
            if (state.isValid || !state.fromNode) return
            const point = 'changedTouches' in event ? event.changedTouches[0]! : event
            const over = document.elementFromPoint(point.clientX, point.clientY)?.closest('.react-flow__node')?.getAttribute('data-id')
            if (!over || over === state.fromNode.id) return
            const back = state.fromHandle?.type === 'target'
            const side = kind.sides && isSide(state.fromHandle?.id) ? state.fromHandle.id : undefined
            apply({
              type: 'add-edge',
              from: back ? over : state.fromNode.id,
              to: back ? state.fromNode.id : over,
              // Solta no meio do nó: chega pelo lado oposto ao de onde saiu.
              ...(side && { sides: { from: side, to: OPPOSITE[side] } })
            })
          }}
          connectionRadius={32}
          onReconnect={(old, c) => {
            const index = (old.data as { index: number }).index
            if (c.source && c.target)
              apply({
                type: 'reconnect-edge',
                index,
                from: c.source,
                to: c.target,
                ...(kind.sides && isSide(c.sourceHandle) && isSide(c.targetHandle) && { sides: { from: c.sourceHandle, to: c.targetHandle } })
              })
          }}
          onNodeClick={(_, n) => {
            focusSurface()
            setSelection(isGroup(n.id) ? { kind: 'group', id: groupOf(n.id) } : { kind: 'node', id: n.id })
            props.onReveal(isGroup(n.id) ? `${GROUP_KEYWORD[kind.kind]} ${groupOf(n.id)}` : n.id)
          }}
          onNodeDragStart={(_, n) => {
            if (isGroup(n.id) || !kind.groupsEditable) return
            frozen.current = rects
            startedIn.current = groupAt(rects, centerOf(n))
          }}
          onNodeDrag={(_, n) => {
            if (frozen.current) setHover(groupAt(frozen.current, centerOf(n)))
          }}
          onNodeDragStop={(_, n) => {
            const rectsAtStart = frozen.current
            frozen.current = null
            setHover(null)
            if (!rectsAtStart || isGroup(n.id)) return
            // Só conta quem cruzou a borda de um quadro: arrastar dentro do mesmo lugar não muda nada,
            // mesmo onde um quadro cobre um nó que não é dele.
            const target = groupAt(rectsAtStart, centerOf(n))
            const before = model.nodes.find((x) => x.id === n.id)?.group ?? null
            if (target !== startedIn.current && target !== before) apply({ type: 'move-to-group', id: n.id, group: target })
          }}
          onEdgeClick={(_, e) => {
            focusSurface()
            setSelection({
              kind: 'edge',
              index: (e.data as { index: number }).index
            })
          }}
          onNodeDoubleClick={(_, n) => void (isGroup(n.id) ? renameGroup(groupOf(n.id)) : rename(n.id))}
          onEdgeDoubleClick={(_, e) => void relabel((e.data as { index: number }).index)}
          onPaneClick={() => setSelection(null)}
          deleteKeyCode={null}
          elevateNodesOnSelect={false}
          colorMode="dark"
          ariaLabelConfig={canvasAriaLabels()}
          fitView
          fitViewOptions={{ maxZoom: 1 }}
          proOptions={{ hideAttribution: true }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
          <HandleBoundsGuard />
        </ReactFlow>
      </div>
      {dialog.element}
    </div>
  )
}
