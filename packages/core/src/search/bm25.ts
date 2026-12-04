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
/**
 * Quanto o tamanho do campo pesa, por campo. O corpo pesa menos que o título: uma seção longa que explica o assunto
 * não deve perder para um endpoint curto que só cita a palavra (com 0.75 no corpo, como no título, a seção longa perdia).
 */
export const FIELD_B: Record<Field, number> = { title: 0.75, ids: 0.75, body: 0.6 }

/** Os termos de uma unidade, por campo: termo → frequência, e o tamanho do campo. */
export interface Terms {
  tf: Record<Field, Map<string, number>>
  len: Record<Field, number>
}

export function termsOf(fields: Record<Field, string>): Terms {
  // Map e não objeto: num manual grande uma seção tem centenas de termos, e o objeto vira dicionário lento.
  const tf = { title: new Map(), ids: new Map(), body: new Map() } as Record<Field, Map<string, number>>
  const len = { title: 0, ids: 0, body: 0 } as Record<Field, number>
  for (const f of Object.keys(fields) as Field[]) {
    const m = tf[f]
    const ts = tokens(fields[f])
    for (const t of ts) m.set(t, (m.get(t) ?? 0) + 1)
    len[f] = ts.length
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
      for (const t of d.tf[f].keys()) seen.add(t)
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
      const raw = doc.tf[f].get(t)
      if (raw) tf += (FIELD_WEIGHTS[f] * raw) / (1 - FIELD_B[f] + (FIELD_B[f] * doc.len[f]) / index.avg[f])
    }
    if (!tf) continue
    const idf = Math.log(1 + (index.n - df + 0.5) / (df + 0.5))
    score += (idf * tf) / (K1 + tf)
  }
  return score
}

/** Um termo da pergunta com as alternativas dele (o próprio termo com peso 1, os sinônimos com peso menor). */
export type QueryTerm = readonly { term: string; weight: number }[]

/**
 * A nota com sinônimos: cada termo da pergunta vale a melhor das alternativas dele, nunca a soma (um texto que tem
 * "fila" e "queue" não vale o dobro de um que tem só uma).
 */
export function bm25ScoreTerms(index: Bm25Index, doc: Terms, query: readonly QueryTerm[]): number {
  let score = 0
  for (const alts of query) {
    let best = 0
    for (const { term, weight } of alts) {
      const s = bm25Score(index, doc, [term]) * weight
      if (s > best) best = s
    }
    score += best
  }
  return score
}
