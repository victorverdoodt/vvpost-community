// Sem node:*: o grafo sai das unidades.
import type { Unit } from './units'

/**
 * O grafo das citações: uma seção que cita um endpoint ({{> endpoint}}, `POST /pedidos` no texto), um endpoint que
 * usa um schema, uma página que liga para outra. As arestas valem nos dois sentidos (quem cita e quem é citado são
 * vizinhos), e o PageRank personalizado a partir de algumas unidades diz o que mais está perto delas, como o mapa do
 * repositório do aider.
 */
export interface Graph {
  ids: string[]
  edges: Map<number, Map<number, number>>
}

export function citationGraph(units: Unit[]): Graph {
  const byKey = new Map<string, number[]>()
  units.forEach((u, i) => {
    for (const k of u.keys) byKey.set(k, [...(byKey.get(k) ?? []), i])
  })
  const edges = new Map<number, Map<number, number>>()
  const link = (a: number, b: number, w: number) => {
    if (a === b) return
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const m = edges.get(x) ?? new Map<number, number>()
      m.set(y, (m.get(y) ?? 0) + w)
      edges.set(x, m)
    }
  }
  units.forEach((u, i) => {
    for (const r of u.refs) {
      const targets = byKey.get(r)
      // Uma chave genérica que muitos têm (um caminho de vários métodos) vale menos para cada um.
      if (targets) for (const t of targets) link(i, t, 1 / targets.length)
    }
  })
  return { ids: units.map((u) => u.id), edges }
}

/** PageRank personalizado: a cada passo, 15% volta para as sementes (pelo peso de cada uma). */
export function personalizedRank(g: Graph, seeds: Map<number, number>, iterations = 20, restart = 0.15): Float64Array {
  const n = g.ids.length
  const total = [...seeds.values()].reduce((a, b) => a + b, 0) || 1
  const p = new Float64Array(n)
  for (const [i, w] of seeds) p[i] = w / total
  let rank = Float64Array.from(p)
  const out = new Float64Array(n)
  for (const [i, m] of g.edges) for (const w of m.values()) out[i]! += w
  for (let it = 0; it < iterations; it++) {
    const next = new Float64Array(n)
    let lost = 0
    for (let i = 0; i < n; i++) {
      const r = rank[i]!
      if (!r) continue
      const m = g.edges.get(i)
      if (!m) {
        lost += r
        continue
      }
      for (const [j, w] of m) next[j]! += ((1 - restart) * r * w) / out[i]!
    }
    // O que não tem vizinho e o recomeço voltam para as sementes.
    for (let i = 0; i < n; i++) next[i]! += (restart + (1 - restart) * lost) * p[i]!
    rank = next
  }
  return rank
}
