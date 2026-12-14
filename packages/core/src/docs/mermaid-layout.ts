/**
 * Posições iniciais do fluxograma no editor visual: camadas pela ligação mais longa (como o dagre
 * do Mermaid), ordem em cada camada pelo baricentro dos vizinhos e a direção do diagrama (TB, LR...).
 * É só o ponto de partida do canvas; o desenho final continua sendo o do Mermaid.
 */
import type { FlowchartModel } from './mermaid-flowchart'

export interface LayoutBox {
  width: number
  height: number
  gapX: number
  gapY: number
}
const BOX: LayoutBox = { width: 160, height: 56, gapX: 48, gapY: 72 }

export function layoutFlowchart(model: Pick<FlowchartModel, 'direction' | 'nodes' | 'edges'>, box: LayoutBox = BOX): Map<string, { x: number; y: number }> {
  const ids = model.nodes.map((n) => n.id)
  const out = new Map<string, string[]>(ids.map((id) => [id, []]))
  const inc = new Map<string, string[]>(ids.map((id) => [id, []]))
  // Ligações que fecham ciclo (achadas numa busca em profundidade) não contam para as camadas.
  const state = new Map<string, 1 | 2>()
  const forward: [string, string][] = []
  const adj = new Map<string, string[]>(ids.map((id) => [id, []]))
  for (const e of model.edges) if (adj.has(e.from) && adj.has(e.to) && e.from !== e.to) adj.get(e.from)!.push(e.to)
  const visit = (id: string) => {
    state.set(id, 1)
    for (const to of adj.get(id)!) {
      if (state.get(to) === 1) continue
      forward.push([id, to])
      if (!state.has(to)) visit(to)
    }
    state.set(id, 2)
  }
  for (const id of ids) if (!state.has(id)) visit(id)
  for (const [a, b] of forward) {
    out.get(a)!.push(b)
    inc.get(b)!.push(a)
  }

  // Camada = maior caminho desde uma origem (ordem topológica de Kahn).
  const rank = new Map<string, number>(ids.map((id) => [id, 0]))
  const pending = new Map(ids.map((id) => [id, inc.get(id)!.length]))
  const queue = ids.filter((id) => pending.get(id) === 0)
  while (queue.length) {
    const id = queue.shift()!
    for (const to of out.get(id)!) {
      rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1))
      pending.set(to, pending.get(to)! - 1)
      if (pending.get(to) === 0) queue.push(to)
    }
  }
  const layers: string[][] = []
  for (const id of ids) (layers[rank.get(id)!] ??= []).push(id)

  // Ordem dentro da camada: algumas varreduras de baricentro, de cima para baixo e de volta.
  const pos = new Map<string, number>()
  const index = () => layers.forEach((l) => l.forEach((id, i) => pos.set(id, i)))
  index()
  const sweep = (layer: string[], near: (id: string) => string[]) => {
    const score = new Map(layer.map((id, i) => {
      const n = near(id)
      return [id, n.length ? n.reduce((s, x) => s + pos.get(x)!, 0) / n.length : i] as const
    }))
    layer.sort((a, b) => score.get(a)! - score.get(b)!)
    layer.forEach((id, i) => pos.set(id, i))
  }
  for (let round = 0; round < 4; round++) {
    for (let r = 1; r < layers.length; r++) sweep(layers[r] ?? [], (id) => inc.get(id)!)
    for (let r = layers.length - 2; r >= 0; r--) sweep(layers[r] ?? [], (id) => out.get(id)!)
  }
  // Nós do mesmo subgrafo lado a lado em cada camada, para o quadro dele não cobrir os outros.
  const groupOf = new Map(model.nodes.map((n) => [n.id, n.group]))
  if ([...groupOf.values()].some(Boolean)) {
    const where = (id: string) => {
      const layer = layers[rank.get(id)!]!
      return (pos.get(id)! + 0.5) / layer.length
    }
    const sum = new Map<string, number[]>()
    for (const id of ids) {
      const g = groupOf.get(id)
      if (g) (sum.get(g) ?? sum.set(g, []).get(g)!).push(where(id))
    }
    const score = (id: string) => {
      const g = groupOf.get(id)
      return g ? sum.get(g)!.reduce((s, x) => s + x, 0) / sum.get(g)!.length : where(id)
    }
    // Empate na nota: a chave do grupo junta os membros antes da posição de cada um.
    const key = (id: string) => (groupOf.get(id) ? `g:${groupOf.get(id)}` : `n:${id}`)
    for (const layer of layers) if (layer) layer.sort((a, b) => score(a) - score(b) || key(a).localeCompare(key(b)) || pos.get(a)! - pos.get(b)!)
    index()
  }

  const horizontal = model.direction === 'LR' || model.direction === 'RL'
  const reverse = model.direction === 'BT' || model.direction === 'RL'
  const across = horizontal ? box.height + box.gapX / 2 : box.width + box.gapX
  const along = horizontal ? box.width + box.gapY : box.height + box.gapY
  const widest = Math.max(1, ...layers.map((l) => l?.length ?? 0))
  const result = new Map<string, { x: number; y: number }>()
  layers.forEach((layer, r) => {
    const offset = ((widest - layer.length) * across) / 2
    layer.forEach((id, i) => {
      const a = offset + i * across
      const b = (reverse ? layers.length - 1 - r : r) * along
      result.set(id, horizontal ? { x: b, y: a } : { x: a, y: b })
    })
  })
  return result
}
