import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import {
  Background,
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
import { LayoutGrid, Trash2 } from 'lucide-react'
import { editFlowchart, parseFlowchart, type EdgeStyle, type FlowDirection, type FlowEdit, type FlowNode, type FlowShape } from '@vvpost/core/docs/mermaid-flowchart'
import { layoutFlowchart } from '@vvpost/core/docs/mermaid-layout'
import { Button, controlClass, cx, usePromptDialog } from '../../../../design-system'
import { HandleBoundsGuard } from '../../../flow-studio/HandleBoundsGuard'
import { InlineText, SHAPE_MIME, VisualBar } from './VisualBar'
import { t } from '../../../../i18n'
import { canvasAriaLabels } from '../../../../design-system/layout/canvasLabels'

/** Formas que o visual oferece, com o nome que aparece na paleta e no seletor. */
export const shapes = (): { shape: FlowShape; title: string }[] => [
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
const styles = (): { style: Exclude<EdgeStyle, 'invisible'>; title: string }[] => [
  { style: 'solid', title: t('Contínua') },
  { style: 'dotted', title: t('Tracejada') },
  { style: 'thick', title: t('Grossa') }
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

type MermaidNodeData = { node: FlowNode; group?: string; source: Position; target: Position }
type MermaidNode = Node<MermaidNodeData, 'mermaid'>

function MermaidNodeView({ data, selected }: NodeProps<MermaidNode>) {
  const { node, group } = data
  const clip = CLIP[node.shape]
  const round = node.shape === 'circle' || node.shape === 'double-circle'
  const box: CSSProperties = clip ? { clipPath: clip } : {}
  return (
    <div data-testid={`visual-node-${node.id}`} className={cx('relative', selected && 'drop-shadow-[0_0_4px_var(--color-accent)]')}>
      <Handle type="target" position={data.target} />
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
      {group && <div className="mt-0.5 truncate text-center text-[10px] text-muted">{group}</div>}
      <Handle type="source" position={data.source} />
    </div>
  )
}
const nodeTypes = { mermaid: MermaidNodeView }

const SIDES: Record<FlowDirection, [Position, Position]> = {
  TB: [Position.Top, Position.Bottom],
  TD: [Position.Top, Position.Bottom],
  BT: [Position.Bottom, Position.Top],
  LR: [Position.Left, Position.Right],
  RL: [Position.Right, Position.Left]
}

type Selection = { kind: 'node'; id: string } | { kind: 'edge'; index: number } | null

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
  code: string
  onChange(code: string): void
  /** Nó escolhido no canvas: o editor de código mostra onde ele está. */
  onReveal(id: string): void
}

function Canvas(props: FlowchartCanvasProps) {
  const flow = useReactFlow()
  const dialog = usePromptDialog()
  const model = useMemo(() => parseFlowchart(props.code), [props.code])
  const shapeKey = model ? `${model.direction}|${model.nodes.map((n) => n.id).join(',')}|${model.edges.map((e) => `${e.from}>${e.to}`).join(',')}` : ''
  const auto = useMemo(() => (model ? layoutFlowchart(model) : new Map<string, { x: number; y: number }>()), [shapeKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const manual = useRef(new Map<string, { x: number; y: number }>())
  const [selection, setSelection] = useState<Selection>(null)
  const [nodes, setNodes] = useState<MermaidNode[]>([])
  const latest = useRef(props)
  latest.current = props
  const surface = useRef<HTMLDivElement>(null)
  const focusSurface = () => {
    if (!surface.current?.contains(document.activeElement)) surface.current?.focus()
  }

  const apply = useCallback((edit: FlowEdit) => {
    const r = editFlowchart(latest.current.code, edit)
    if (r.code !== latest.current.code) latest.current.onChange(r.code)
    return r
  }, [])

  useEffect(() => {
    if (!model) return
    const [target, source] = SIDES[model.direction]
    const groups = new Map(model.groups.map((g) => [g.id, g.label]))
    // Mantém a medida que o React Flow já fez do nó: um objeto novo sem `measured` some até ser
    // medido de novo, e as ligações dele piscavam (escondidas) a cada clique que muda a seleção.
    setNodes((prev) => {
      const before = new Map(prev.map((p) => [p.id, p]))
      return model.nodes.map((n) => ({
        ...(before.get(n.id)?.measured && { measured: before.get(n.id)!.measured }),
        id: n.id,
        type: 'mermaid',
        position: manual.current.get(n.id) ?? auto.get(n.id) ?? { x: 0, y: 0 },
        selected: selection?.kind === 'node' && selection.id === n.id,
        data: { node: n, ...(n.group && { group: groups.get(n.group) ?? n.group }), source, target }
      }))
    })
  }, [model, auto, selection])

  const edges = useMemo<Edge[]>(
    () =>
      (model?.edges ?? []).map((e) => ({
        id: `e${e.index}`,
        source: e.from,
        target: e.to,
        ...(e.label && { label: e.label }),
        reconnectable: true,
        selected: selection?.kind === 'edge' && selection.index === e.index,
        ...(e.head && { markerEnd: { type: e.head === '>' ? MarkerType.ArrowClosed : MarkerType.Arrow } }),
        style: {
          strokeWidth: e.style === 'thick' ? 3 : 1.5,
          ...(e.style === 'dotted' && { strokeDasharray: '5 4' }),
          ...(e.style === 'invisible' && { opacity: 0.25 })
        },
        data: { index: e.index }
      })),
    [model, selection]
  )

  const onNodesChange = useCallback((changes: NodeChange<MermaidNode>[]) => {
    const kept = changes.filter((c) => c.type !== 'remove' && c.type !== 'select')
    for (const c of kept) if (c.type === 'position' && c.position) manual.current.set(c.id, c.position)
    setNodes((ns) => applyNodeChanges(kept, ns))
  }, [])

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
      for (const index of edgesFirst) code = editFlowchart(code, { type: 'remove-edge', index }).code
      for (const id of sel.nodes) {
        code = editFlowchart(code, { type: 'remove-node', id }).code
        manual.current.delete(id)
      }
      if (code !== latest.current.code) latest.current.onChange(code)
      setSelection(null)
    },
    [model]
  )

  const rename = async (id: string) => {
    const node = model?.nodes.find((n) => n.id === id)
    if (!node) return
    const label = await dialog.prompt({ title: t('Renomear {id}', { id }), label: t('Texto do nó'), initial: node.label })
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
      const r = apply({ type: 'add-node', label: title, shape })
      if (r.id) {
        manual.current.set(r.id, flow.screenToFlowPosition({ x: e.clientX - 80, y: e.clientY - 28 }))
        setSelection({ kind: 'node', id: r.id })
      }
    }
  }

  if (!model) return null
  const node = selection?.kind === 'node' ? model.nodes.find((n) => n.id === selection.id) : undefined
  const edge = selection?.kind === 'edge' ? model.edges[selection.index] : undefined

  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="diagram-visual" data-kind="flowchart">
      <VisualBar>
        {node ? (
          <>
            <span className="font-mono text-muted">{node.id}</span>
            <InlineText label={t('Texto do nó')} value={node.label} onCommit={(label) => apply({ type: 'rename-node', id: node.id, label })} />
            {!node.object && (
              <select aria-label={t('Forma do nó')} className={controlClass} value={node.shape} onChange={(e) => apply({ type: 'set-shape', id: node.id, shape: e.target.value as FlowShape })}>
                {shapes().map((s) => (
                  <option key={s.shape} value={s.shape}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
            <Button size="sm" variant="ghost" icon={<Trash2 size={12} aria-hidden />} onClick={() => remove({ nodes: [node.id], edges: [] })}>
              {t('Excluir nó')}
            </Button>
          </>
        ) : edge ? (
          <>
            <span className="font-mono text-muted">
              {edge.from} → {edge.to}
            </span>
            <InlineText label={t('Texto da ligação')} value={edge.label ?? ''} onCommit={(label) => apply({ type: 'edge-label', index: edge.index, label })} />
            <select
              aria-label={t('Estilo da ligação')}
              className={controlClass}
              value={edge.style === 'invisible' ? 'solid' : edge.style}
              onChange={(e) => apply({ type: 'edge-style', index: edge.index, style: e.target.value as 'solid' })}
            >
              {styles().map((s) => (
                <option key={s.style} value={s.style}>
                  {s.title}
                </option>
              ))}
            </select>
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
            <span className="flex-1" />
            <select aria-label={t('Direção do fluxograma')} className={controlClass} value={model.direction === 'TD' ? 'TB' : model.direction} onChange={(e) => {
                // Outra direção: as posições arrastadas não valem mais, o canvas volta ao automático.
                manual.current.clear()
                apply({ type: 'direction', direction: e.target.value as FlowDirection })
              }}>
              {directions().map((d) => (
                <option key={d.value} value={d.value}>
                  {d.title}
                </option>
              ))}
            </select>
            <Button
              size="sm"
              variant="ghost"
              icon={<LayoutGrid size={12} aria-hidden />}
              title={t('Volta às posições automáticas')}
              onClick={() => {
                manual.current.clear()
                setNodes((ns) => ns.map((n) => ({ ...n, position: auto.get(n.id) ?? n.position })))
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
          if (selection?.kind === 'node') remove({ nodes: [selection.id], edges: [] })
          else if (selection?.kind === 'edge') remove({ nodes: [], edges: [selection.index] })
          else return
          e.preventDefault()
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onConnect={(c: Connection) => c.source && c.target && apply({ type: 'add-edge', from: c.source, to: c.target })}
          // Soltar a ligação em cima do nó (não só na alça) também liga.
          onConnectEnd={(event, state) => {
            if (state.isValid || !state.fromNode) return
            const point = 'changedTouches' in event ? event.changedTouches[0]! : event
            const over = document.elementFromPoint(point.clientX, point.clientY)?.closest('.react-flow__node')?.getAttribute('data-id')
            if (!over || over === state.fromNode.id) return
            const back = state.fromHandle?.type === 'target'
            apply({ type: 'add-edge', from: back ? over : state.fromNode.id, to: back ? state.fromNode.id : over })
          }}
          connectionRadius={32}
          onReconnect={(old, c) => {
            const index = (old.data as { index: number }).index
            if (c.source && c.target) apply({ type: 'reconnect-edge', index, from: c.source, to: c.target })
          }}
          onNodeClick={(_, n) => {
            focusSurface()
            setSelection({ kind: 'node', id: n.id })
            props.onReveal(n.id)
          }}
          onEdgeClick={(_, e) => {
            focusSurface()
            setSelection({ kind: 'edge', index: (e.data as { index: number }).index })
          }}
          onNodeDoubleClick={(_, n) => void rename(n.id)}
          onEdgeDoubleClick={(_, e) => void relabel((e.data as { index: number }).index)}
          onPaneClick={() => setSelection(null)}
          deleteKeyCode={null}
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
