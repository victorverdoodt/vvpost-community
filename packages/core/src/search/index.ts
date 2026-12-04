import { readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { findFiles, type LoadedWorkspace } from '../connectors/workspace'
import { parseTranslation } from '../docs/languages'
import { bm25Index, bm25Score, termsOf, type Terms } from './bm25'
import { citationGraph, personalizedRank } from './graph'
import { fold, tokens } from './tokens'
import { catalogUnits, factUnits, pageUnits, pathKey, routeKey, type Unit, type UnitKind } from './units'

export { tokens, fold } from './tokens'
export { pageUnits, catalogUnits, factUnits, type Unit, type UnitKind } from './units'
export type { Indexed as IndexedUnit }

/**
 * Busca local na documentação e no catálogo, sem modelo nem API: BM25F sobre as seções das páginas e os objetos do
 * catálogo, e o PageRank do grafo de citações para o que está perto do que achou. O índice fica na memória do
 * processo e se refaz por arquivo: uma página que mudou (tamanho ou data) é relida, as outras não; o catálogo, quando
 * o workspace é recarregado. Assim a busca nunca devolve o texto de antes de uma escrita, venha ela do app, do MCP,
 * do sync ou de um editor.
 */

export interface SearchHit {
  id: string
  kind: UnitKind
  title: string
  file: string
  line?: number
  score: number
  snippet: string
  /** Substituído: o id do sucessor (ou a URL); vazio quando a página só diz que saiu. */
  supersededBy?: string
  /** Entrou por ser o sucessor de um resultado substituído. */
  successorOf?: string
}

export interface SearchResult {
  hits: SearchHit[]
  /** Perto dos resultados no grafo de citações (o schema do endpoint achado, a página que o cita). */
  related: { id: string; kind: UnitKind; title: string }[]
  /** Quantas unidades tinham algum termo da pergunta. */
  matched: number
  units: number
}

export interface SearchOptions {
  limit?: number
  related?: number
  kinds?: UnitKind[]
  /** Também as substituídas na ordem normal (sem isso descem e vêm com o sucessor). */
  includeSuperseded?: boolean
}

interface Indexed extends Unit {
  terms: Terms
}

interface PageEntry {
  sig: string
  units: Indexed[]
}

const pages = new Map<string, Map<string, PageEntry>>()
const catalogs = new WeakMap<LoadedWorkspace, Indexed[]>()
const catalogBySig = new Map<string, { sig: string; units: Indexed[] }>()

const index = (u: Unit): Indexed => ({ ...u, terms: termsOf(u.fields) })

/** As páginas Markdown do workspace (sem as traduções e o que é exportado), relidas só quando mudaram. */
async function pageIndex(dir: string): Promise<Indexed[]> {
  const cache = pages.get(dir) ?? new Map<string, PageEntry>()
  pages.set(dir, cache)
  const files = (await findFiles(dir, '.md').catch(() => [] as string[]))
    .map((p) => relative(dir, p).split(sep).join('/'))
    .filter((f) => !f.startsWith('docs/export/') && !parseTranslation(f))
  const seen = new Set(files)
  for (const f of [...cache.keys()]) if (!seen.has(f)) cache.delete(f)
  const out: Indexed[] = []
  await Promise.all(
    files.map(async (file) => {
      const st = await stat(join(dir, file)).catch(() => null)
      if (!st || st.size > 2 * 1024 * 1024) return
      const sig = `${st.size}:${st.mtimeMs}`
      let entry = cache.get(file)
      if (entry?.sig !== sig) {
        const text = await readFile(join(dir, file), 'utf8').catch(() => '')
        entry = { sig, units: pageUnits(file, text).map(index) }
        cache.set(file, entry)
      }
    })
  )
  for (const file of files) out.push(...(cache.get(file)?.units ?? []))
  return out
}

/**
 * O catálogo indexado: refeito quando um arquivo dele mudou (tamanho ou data) ou entrou ou saiu. Cada chamada do MCP
 * recarrega o workspace, e sem isso cada busca tokenizaria o catálogo inteiro de novo.
 */
async function catalogIndex(dir: string, ws: LoadedWorkspace, flows: Parameters<typeof catalogUnits>[1]): Promise<Indexed[]> {
  const known = catalogs.get(ws)
  if (known) return known
  const files = [...new Set([...ws.connectorFiles.values(), ...(ws.flowSources?.values() ?? []), ...[...(ws.schemas?.values() ?? [])].map((s) => s.file), ...(flows ?? []).map((f) => f.file)])]
    .filter((f) => !f.startsWith('project:') && !f.startsWith('..'))
    .sort()
  const sig = (
    await Promise.all(
      files.map(async (f) => {
        const st = await stat(join(dir, f)).catch(() => null)
        return `${f}:${st?.size ?? '-'}:${st?.mtimeMs ?? '-'}`
      })
    )
  ).join('|')
  const cached = catalogBySig.get(dir)
  const units = cached?.sig === sig ? cached.units : catalogUnits(ws, flows).map(index)
  catalogBySig.set(dir, { sig, units })
  catalogs.set(ws, units)
  return units
}

/** Os tipos de fato do código que entram na busca (as rotas já entram pelos endpoints; os pacotes são ruído). */
const FACT_KINDS = new Set(['table', 'view', 'column', 'migration', 'config', 'queue', 'job', 'permission', 'database'])
const factCache = new Map<string, { facts: unknown; units: Indexed[] }>()

/**
 * Os fatos do código do repositório do workspace, pelo mesmo leitor do `{{> facts}}` e do validate (com cache por
 * arquivo): unidades refeitas só quando a lista de fatos muda.
 */
async function factIndex(ws: LoadedWorkspace): Promise<Indexed[]> {
  const { workspaceFacts, KIND_TITLE } = await import('../docs/facts/docs')
  const read = await workspaceFacts(ws).catch(() => null)
  if (!read) return []
  const facts = read.facts.filter((f) => FACT_KINDS.has(f.kind))
  const sig = facts.map((f) => `${f.kind}:${f.name}:${f.file}:${f.line}:${f.detail ?? ''}`).join('|')
  const cached = factCache.get(read.root)
  if (cached?.facts === sig) return cached.units
  const units = factUnits(facts, KIND_TITLE).map(index)
  factCache.set(read.root, { facts: sig, units })
  return units
}

/** Todas as unidades do workspace, com o que substitui o quê já resolvido. `code: false` deixa os fatos do código de fora. */
export async function workspaceUnits(dir: string, ws: LoadedWorkspace, flows: Parameters<typeof catalogUnits>[1] = [], options: { code?: boolean } = {}): Promise<Indexed[]> {
  const units = [...(await pageIndex(dir)), ...(await catalogIndex(dir, ws, flows)), ...(options.code === false ? [] : await factIndex(ws))]
  // `substitui:` no cabeçalho de uma página marca a outra como substituída por ela.
  const byKey = new Map<string, Indexed>()
  for (const u of units) for (const k of u.keys) if (!byKey.has(k)) byKey.set(k, u)
  const marked = new Map<string, string>()
  for (const u of units) for (const k of u.supersedes ?? []) {
    const old = byKey.get(k)
    if (old && old.id !== u.id) marked.set(old.id, u.id)
  }
  return marked.size ? units.map((u) => (marked.has(u.id) ? { ...u, supersededBy: marked.get(u.id)! } : u)) : units
}

/** O trecho da unidade com mais termos da pergunta, numa linha. */
function snippetOf(u: Unit, query: Set<string>): string {
  const lines = u.text.split('\n').map((l) => l.trim()).filter((l) => l && !/^(```|\|?\s*-{3,})/.test(l))
  let best = ''
  let bestHits = 0
  for (const line of lines) {
    const hits = new Set(tokens(line).filter((t) => query.has(t))).size
    if (hits > bestHits) [best, bestHits] = [line, hits]
  }
  const line = (best || lines[0] || '').replace(/\s+/g, ' ')
  if (line.length <= 180) return line
  // Corta em volta do primeiro termo achado.
  const folded = fold(line)
  const at = Math.min(...[...query].map((t) => folded.indexOf(t)).filter((i) => i >= 0), line.length)
  const from = Math.max(0, Math.min(at - 50, line.length - 180))
  return `${from ? '…' : ''}${line.slice(from, from + 180).trim()}…`
}

export function searchUnits(units: Indexed[], query: string, options: SearchOptions = {}): SearchResult {
  const limit = options.limit ?? 8
  const pool = options.kinds?.length ? units.filter((u) => options.kinds!.includes(u.kind)) : units
  const q = [...new Set(tokens(query))]
  const qs = new Set(q)
  const idx = bm25Index(pool.map((u) => u.terms))
  // O nome exato (um schema, um conector, uma rota, um caminho) vale mais que qualquer texto que o cite.
  const raw = query.trim()
  const exact = new Set([raw, `name:${raw}`, `connector:${raw}`, `schema:${raw}`, `endpoint:${raw}`, `flow:${raw}`])
  const route = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)$/i.exec(raw)
  if (route) exact.add(routeKey(route[1]!, route[2]!))
  else if (raw.startsWith('/')) exact.add(pathKey(raw))
  const scored: { u: Indexed; score: number }[] = []
  for (const u of pool) {
    let score = bm25Score(idx, u.terms, q)
    if (u.keys.some((k) => exact.has(k)) || exact.has(u.id)) score += 10
    if (score <= 0) continue
    if (u.supersededBy !== undefined && !options.includeSuperseded) score *= 0.5
    scored.push({ u, score })
  }
  scored.sort((a, b) => b.score - a.score)
  // Proximidade: entre os primeiros, os que trazem dois termos seguidos da pergunta (como "somente leitura") sobem.
  if (q.length > 1) {
    const pairs = new Set(q.slice(1).map((t, i) => `${q[i]} ${t}`))
    for (const s of scored.slice(0, 50)) {
      const seq = tokens(`${s.u.fields.title}\n${s.u.text}`)
      let near = 0
      for (let i = 1; i < seq.length; i++) if (pairs.has(`${seq[i - 1]} ${seq[i]}`)) near++
      s.score += Math.min(near, 3) * 0.75
    }
    scored.sort((a, b) => b.score - a.score)
  }
  const byId = new Map(units.map((u) => [u.id, u]))
  const hits: SearchHit[] = []
  const hitOf = (u: Indexed, score: number, extra: Partial<SearchHit> = {}): SearchHit => ({
    id: u.id,
    kind: u.kind,
    title: u.title,
    file: u.file,
    ...(u.line && { line: u.line }),
    score: Math.round(score * 100) / 100,
    snippet: snippetOf(u, qs),
    ...(u.supersededBy !== undefined && { supersededBy: u.supersededBy }),
    ...extra
  })
  for (const { u, score } of scored) {
    if (hits.length >= limit) break
    if (hits.some((h) => h.id === u.id)) continue
    hits.push(hitOf(u, score))
    // Um resultado substituído vem com o sucessor logo depois, para nunca valer sozinho como o atual.
    const next = u.supersededBy ? byId.get(u.supersededBy) : undefined
    if (next && !hits.some((h) => h.id === next.id)) hits.push(hitOf(next, scored.find((s) => s.u === next)?.score ?? 0, { successorOf: u.id }))
  }
  // O mapa: o PageRank a partir dos resultados mostra o que está ligado a eles e não tinha os termos.
  const wanted = options.related ?? 5
  const related: SearchResult['related'] = []
  if (wanted > 0 && hits.length) {
    const g = citationGraph(units)
    const pos = new Map(g.ids.map((id, i) => [id, i]))
    const seeds = new Map<number, number>()
    for (const h of hits) if (pos.has(h.id)) seeds.set(pos.get(h.id)!, Math.max(h.score, 0.01))
    const rank = personalizedRank(g, seeds)
    const shown = new Set(hits.map((h) => h.id))
    // Quem é citado por quase tudo (o schema de erro comum) não diz nada destes resultados: o peso cai com o grau.
    const near = (i: number) => rank[i]! / Math.sqrt(g.edges.get(i)?.size ?? 1)
    const order = [...rank.keys()].filter((i) => rank[i]! > 0 && !shown.has(g.ids[i]!) && !seeds.has(i)).sort((a, b) => near(b) - near(a))
    for (const i of order.slice(0, wanted)) {
      const u = units[i]!
      related.push({ id: u.id, kind: u.kind, title: u.title })
    }
  }
  return { hits, related, matched: scored.length, units: pool.length }
}

/** As unidades que um id do mapa aponta: o id de uma unidade, uma página inteira, uma rota (`GET /x`) ou um caminho. */
function resolveFocus(units: Indexed[], ref: string): number[] {
  const r = ref.trim()
  const route = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)$/i.exec(r)
  const keys = new Set([r, `page:${r}`, `name:${r}`, `connector:${r}`, `endpoint:${r}`, `schema:${r}`, `flow:${r}`, route ? routeKey(route[1]!, route[2]!) : r.startsWith('/') ? pathKey(r) : r])
  const out: number[] = []
  units.forEach((u, i) => {
    if (keys.has(u.id) || u.keys.some((k) => keys.has(k)) || (u.kind === 'section' && u.file === r)) out.push(i)
  })
  return out
}

/**
 * O mapa em volta de alguns objetos (os que a mudança toca, os que a conversa cita): as unidades mais perto deles no
 * grafo de citações, pelo PageRank personalizado, até `budget` caracteres. Como o mapa do repositório do aider, mas
 * sobre a documentação e o catálogo.
 */
export function mapUnits(units: Indexed[], focus: string[], budget = 3000): { focus: string[]; unknown: string[]; map: { id: string; title: string }[]; more: number } {
  const g = citationGraph(units)
  const seeds = new Map<number, number>()
  const unknown: string[] = []
  for (const f of focus) {
    const found = resolveFocus(units, f)
    if (!found.length) unknown.push(f)
    for (const i of found) seeds.set(i, (seeds.get(i) ?? 0) + 1 / found.length)
  }
  if (!seeds.size) return { focus: [], unknown, map: [], more: 0 }
  const rank = personalizedRank(g, seeds)
  const near = (i: number) => rank[i]! / Math.sqrt(g.edges.get(i)?.size ?? 1)
  const order = [...rank.keys()].filter((i) => rank[i]! > 0 && !seeds.has(i)).sort((a, b) => near(b) - near(a))
  const map: { id: string; title: string }[] = []
  let used = 0
  for (const i of order) {
    const u = units[i]!
    const cost = u.id.length + u.title.length + 20
    if (used + cost > budget) break
    used += cost
    map.push({ id: u.id, title: u.title })
  }
  return { focus: [...seeds.keys()].map((i) => units[i]!.id), unknown, map, more: order.length - map.length }
}

/** A busca no workspace: as páginas do disco (relidas as que mudaram) e o catálogo carregado. */
export async function searchWorkspace(
  dir: string,
  ws: LoadedWorkspace,
  query: string,
  options: SearchOptions & { flows?: Parameters<typeof catalogUnits>[1] } = {}
): Promise<SearchResult> {
  return searchUnits(await workspaceUnits(dir, ws, options.flows), query, options)
}
