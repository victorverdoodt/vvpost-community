import { Handle, type Node, type NodeProps, type Position } from '@xyflow/react'
import type { FlowchartModel } from '@vvpost/core/docs/mermaid-flowchart'
import { cx } from '../../../../design-system'

/** Prefixo do id dos quadros de subgrafo no canvas (um nó do Mermaid nunca começa assim). */
export const GROUP_PREFIX = 'subgrafo:'
const PAD = 16
const TITLE = 22

export interface GroupRect {
  id: string
  label: string
  x: number
  y: number
  width: number
  height: number
  depth: number
}

type Box = { x: number; y: number; width: number; height: number }
type Sized = {
  id: string
  position: { x: number; y: number }
  measured?: { width?: number; height?: number }
}

const size = (n: Sized) => ({
  width: n.measured?.width ?? 160,
  height: n.measured?.height ?? 56
})

/**
 * Quadro de cada subgrafo, em volta dos nós dele e dos subgrafos de dentro, do mais fundo para o de
 * fora. Subgrafo vazio fica numa fileira abaixo do desenho, para dar onde soltar o primeiro nó.
 */
export function groupRects(model: Pick<FlowchartModel, 'groups' | 'nodes'>, nodes: Sized[]): GroupRect[] {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const depth = new Map<string, number>()
  const parent = new Map(model.groups.map((g) => [g.id, g.parent]))
  const depthOf = (id: string): number => {
    if (!depth.has(id)) depth.set(id, parent.get(id) ? depthOf(parent.get(id)!) + 1 : 0)
    return depth.get(id)!
  }
  const boxes = new Map<string, Box>()
  const order = [...model.groups].sort((a, b) => depthOf(b.id) - depthOf(a.id))
  for (const g of order) {
    const inside: Box[] = []
    for (const n of model.nodes) {
      const at = n.group === g.id ? byId.get(n.id) : undefined
      if (at) inside.push({ ...at.position, ...size(at) })
    }
    for (const c of model.groups) if (c.parent === g.id && boxes.has(c.id)) inside.push(boxes.get(c.id)!)
    if (!inside.length) continue
    const x = Math.min(...inside.map((b) => b.x)) - PAD
    const y = Math.min(...inside.map((b) => b.y)) - PAD - TITLE
    boxes.set(g.id, {
      x,
      y,
      width: Math.max(...inside.map((b) => b.x + b.width)) - x + PAD,
      height: Math.max(...inside.map((b) => b.y + b.height)) - y + PAD
    })
  }
  const all = [...boxes.values(), ...nodes.map((n) => ({ ...n.position, ...size(n) }))]
  let left = all.length ? Math.min(...all.map((b) => b.x)) : 0
  const bottom = all.length ? Math.max(...all.map((b) => b.y + b.height)) + 40 : 0
  for (const g of model.groups)
    if (!boxes.has(g.id)) {
      boxes.set(g.id, { x: left, y: bottom, width: 200, height: 96 })
      left += 224
    }
  return model.groups.map((g) => ({
    id: g.id,
    label: g.label,
    depth: depthOf(g.id),
    ...boxes.get(g.id)!
  }))
}

/** O subgrafo mais de dentro que contém o ponto, ou null. */
export function groupAt(rects: GroupRect[], point: { x: number; y: number }): string | null {
  const hit = rects.filter((r) => point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height)
  return hit.sort((a, b) => b.depth - a.depth || a.width * a.height - b.width * b.height)[0]?.id ?? null
}

/** Centro do nó no canvas, para saber em que subgrafo ele caiu. */
export const centerOf = (n: Sized) => ({
  x: n.position.x + size(n).width / 2,
  y: n.position.y + size(n).height / 2
})

export type GroupBoxData = {
  group: string
  label: string
  hover: boolean
  target: Position
  source: Position
}
export type GroupBoxNode = Node<GroupBoxData, 'grupo'>

/** Quadro do subgrafo: título em cima, fundo leve; selecionar mostra o que dá para fazer com ele. */
export function GroupBoxView({ data, selected, width, height }: NodeProps<GroupBoxNode>) {
  return (
    <div
      data-testid={`visual-group-${data.group}`}
      className={cx('rounded-md border border-dashed', selected || data.hover ? 'border-accent bg-accent/10' : 'border-border bg-panel/40')}
      style={{ width, height }}
    >
      {/* Alças escondidas: a transição para um estado composto chega no quadro dele. */}
      <Handle type="target" position={data.target} isConnectable={false} className="opacity-0" />
      <div className="truncate px-2 pt-0.5 text-[11px] font-medium text-muted">{data.label}</div>
      <Handle type="source" position={data.source} isConnectable={false} className="opacity-0" />
    </div>
  )
}

/** Os quadros como nós do React Flow, atrás dos nós do fluxograma. */
export function groupNodes(rects: GroupRect[], selected: string | null, hover: string | null, [target, source]: [Position, Position]): GroupBoxNode[] {
  return rects.map((r) => ({
    id: `${GROUP_PREFIX}${r.id}`,
    type: 'grupo',
    position: { x: r.x, y: r.y },
    width: r.width,
    height: r.height,
    zIndex: -1 + r.depth / 100,
    selectable: true,
    draggable: true,
    connectable: false,
    selected: selected === r.id,
    data: {
      group: r.id,
      label: r.label,
      hover: hover === r.id,
      target,
      source
    }
  }))
}

/** Ids dos nós dentro do subgrafo, contando os subgrafos de dentro dele. */
export function membersOf(model: Pick<FlowchartModel, 'groups' | 'nodes'>, group: string): string[] {
  const inside = new Set([group])
  let grew = true
  while (grew) {
    grew = false
    for (const g of model.groups)
      if (g.parent && inside.has(g.parent) && !inside.has(g.id)) {
        inside.add(g.id)
        grew = true
      }
  }
  return model.nodes.filter((n) => n.group && inside.has(n.group)).map((n) => n.id)
}
