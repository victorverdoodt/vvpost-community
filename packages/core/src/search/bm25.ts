// Sem node:*: o índice é só dados, e o mesmo índice serve ao app, ao CLI e ao MCP.
import { tokens } from './tokens'

/**
 * BM25F: cada unidade tem campos com peso (o título vale mais que o corpo, os identificadores no meio), e a
 * frequência de um termo é a soma das frequências por campo, cada uma normalizada pelo tamanho do campo. É o ranking
 * do SQLite FTS5 e do Lucene, sem embedding: termo raro e no título sobe, termo comum ou só no corpo longo desce.
 */

export type Field = 'title' | 'ids' | 'body'
export const FIELD_WEIGHTS: Record<Field, number> = { title: 3, ids: 2, body: 1 }
const K1 = 1.2
const B = 0.75

/** Os termos de uma unidade, por campo: termo → frequência, e o tamanho do campo. */
export interface Terms {
  tf: Record<Field, Record<string, number>>
  len: Record<Field, number>
}

export function termsOf(fields: Record<Field, string>): Terms {
  const tf = { title: {}, ids: {}, body: {} } as Record<Field, Record<string, number>>
  const len = { title: 0, ids: 0, body: 0 } as Record<Field, number>
  for (const f of Object.keys(fields) as Field[]) {
    for (const t of tokens(fields[f])) {
      tf[f][t] = (tf[f][t] ?? 0) + 1
      len[f]++
    }
  }
  return { tf, len }
}

export interface Bm25Index {
  n: number
  df: Map<string, number>
  avg: Record<Field, number>
}

export function bm25Index(docs: Terms[]): Bm25Index {
  const df = new Map<string, number>()
  const sum = { title: 0, ids: 0, body: 0 }
  for (const d of docs) {
    const seen = new Set<string>()
    for (const f of Object.keys(d.tf) as Field[]) {
      sum[f] += d.len[f]
      for (const t of Object.keys(d.tf[f])) seen.add(t)
    }
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1)
  }
  const n = Math.max(docs.length, 1)
  return { n: docs.length, df, avg: { title: sum.title / n || 1, ids: sum.ids / n || 1, body: sum.body / n || 1 } }
}

/** A nota de uma unidade para os termos da pergunta (sem repetição). */
export function bm25Score(index: Bm25Index, doc: Terms, query: string[]): number {
  let score = 0
  for (const t of query) {
    const df = index.df.get(t)
    if (!df) continue
    let tf = 0
    for (const f of Object.keys(FIELD_WEIGHTS) as Field[]) {
      const raw = doc.tf[f][t]
      if (raw) tf += (FIELD_WEIGHTS[f] * raw) / (1 - B + (B * doc.len[f]) / index.avg[f])
    }
    if (!tf) continue
    const idf = Math.log(1 + (index.n - df + 0.5) / (df + 0.5))
    score += (idf * tf) / (K1 + tf)
  }
  return score
}
