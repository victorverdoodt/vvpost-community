import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { findFiles, type LoadedWorkspace } from '../connectors/workspace'
import { parseTranslation } from '../docs/languages'
import { bm25Index, bm25ScoreTerms, termsOf, type QueryTerm, type Terms } from './bm25'
import { synonymIndex } from './synonyms'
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
  /**
   * A semelhança de cada unidade com a pergunta (id → cosseno), da busca por sentido opcional (um modelo local de
   * embeddings, fora do core). Com ela, a ordem junta as duas listas por RRF; sem ela, é só o BM25.
   */
  similarity?: ReadonlyMap<string, number>
}

/**
 * Como as duas listas se juntam (RRF: cada lista dá peso/(k + posição)). O sentido pesa mais nos fatos e nos objetos
 * do catálogo, que têm nomes do código (a pergunta em português acha `OrderItem`); o texto pesa mais nas seções, onde
 * as palavras da pergunta costumam estar.
 */
export const FUSION = {
  k: 60,
  /** Abaixo disto o vetor não traz a unidade sozinho (o vetor sempre devolve alguém). */
  floor: 0.3,
  /** Quantas unidades a lista do sentido traz. */
  pool: 100,
  /** Pesos por tipo (medida do Porto: a página manda no léxico, o resto no sentido). */
  lexical: { section: 1, fact: 0.5, endpoint: 0.5, schema: 0.5, connector: 0.5, flow: 0.5 } as Record<UnitKind, number>,
  semantic: { section: 0.5, fact: 1, endpoint: 1, schema: 1, connector: 1, flow: 1 } as Record<UnitKind, number>
}

interface Indexed extends Unit {
  terms: Terms
}

interface PageEntry {
  sig: string
  units: Indexed[]
}

const pages = new Map<string, Map<string, PageEntry>>()
const pageLists = new Map<string, { files: string; units: Indexed[] }>()
const catalogs = new WeakMap<LoadedWorkspace, Indexed[]>()
const catalogBySig = new Map<string, { sig: string; units: Indexed[] }>()

const index = (u: Unit): Indexed => ({ ...u, terms: termsOf(u.fields) })

const SKIP_DIRS = new Set(['node_modules', 'out', 'dist', 'build'])

/**
 * As páginas `.md` da pasta, relativas a ela. Num repositório git, pelo git (o GitLab tem 121 mil arquivos: andar
 * pelas pastas levava 2,5 s, o git leva milissegundos), com as mesmas regras da caminhada: sem pastas ocultas, sem
 * node_modules e afins, sem um subprojeto (a pasta com vvpost.project.json) e até 6 níveis.
 */
async function markdownFiles(dir: string): Promise<string[]> {
  const listed = await new Promise<string[] | null>((ok) =>
    execFile('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md', 'vvpost.project.json', '*/vvpost.project.json'], { cwd: dir, maxBuffer: 64 * 1024 * 1024 }, (err, out) =>
      ok(err ? null : out.split('\0').filter(Boolean))
    )
  )
  if (!listed) return (await findFiles(dir, '.md').catch(() => [] as string[])).map((p) => relative(dir, p).split(sep).join('/'))
  const nested = listed.filter((f) => f.endsWith('/vvpost.project.json')).map((f) => f.slice(0, -'vvpost.project.json'.length))
  return [...new Set(listed)]
    .filter((f) => f.endsWith('.md') && !f.startsWith('../'))
    .filter((f) => {
      const dirs = f.split('/').slice(0, -1)
      return dirs.length <= 7 && !dirs.some((d) => d.startsWith('.') || SKIP_DIRS.has(d)) && !nested.some((n) => f.startsWith(n))
    })
    .sort()
}

/** As traduções numa pasta por idioma (`doc-locale/ja-jp/`, `i18n/pt-BR/`, `translations/de/`), como no Docusaurus e no GitLab. */
const LOCALE_DIR = /(^|\/)[\w-]*(locales?|i18n|translations?)\/[a-z]{2}([-_][a-z]{2,4})?\//i

/** As páginas Markdown do workspace (sem as traduções e o que é exportado), relidas só quando mudaram. */
async function pageIndex(dir: string): Promise<Indexed[]> {
  const cache = pages.get(dir) ?? new Map<string, PageEntry>()
  pages.set(dir, cache)
  const files = (await markdownFiles(dir))
    .filter((f) => !f.startsWith('docs/export/') && !parseTranslation(f) && !LOCALE_DIR.test(f))
  const seen = new Set(files)
  let changed = false
  for (const f of [...cache.keys()]) if (!seen.has(f)) changed = cache.delete(f)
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
        changed = true
      }
    })
  )
  // Nada mudou: a mesma lista de antes, para a busca reaproveitar o que montou sobre ela (df, grafo).
  const last = pageLists.get(dir)
  if (last && !changed && last.files === files.join('\n')) return last.units
  for (const file of files) out.push(...(cache.get(file)?.units ?? []))
  pageLists.set(dir, { files: files.join('\n'), units: out })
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
    // Os ambientes também: as variáveis deles entram na busca (env:NOME).
    .concat((await readdir(join(dir, 'environments')).catch(() => [] as string[])).filter((f) => f.endsWith('.env.json') || f.endsWith('.env.obk')).map((f) => `environments/${f}`))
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

/** Os tipos de fato do código que entram na busca (as rotas já entram pelos endpoints; os pacotes são ruído). O objeto do contrato entra de qualquer tipo. */
const FACT_KINDS = new Set(['table', 'view', 'column', 'migration', 'config', 'queue', 'publish', 'message', 'webhook', 'job', 'permission', 'role', 'auth', 'database', 'infra'])
const factCache = new Map<string, { facts: unknown; units: Indexed[] }>()
const factFresh = new Map<string, { until: number; units: Indexed[] }>()

/**
 * Os fatos do código do repositório do workspace, pelo mesmo leitor do `{{> facts}}` e do validate (com cache por
 * arquivo): unidades refeitas só quando a lista de fatos muda.
 */
async function factIndex(ws: LoadedWorkspace): Promise<Indexed[]> {
  // Num repositório grande, conferir os 33 mil arquivos de código a cada busca custava 1,5 s: a leitura que demorou
  // vale por alguns segundos (o código muda entre uma busca e outra bem menos que as páginas). Num repositório
  // pequeno, a conferência é de milissegundos e acontece em toda busca.
  const key = ws.root ?? ws.dir
  const fresh = factFresh.get(key)
  if (fresh && Date.now() < fresh.until) return fresh.units
  const started = Date.now()
  const { workspaceFacts, KIND_TITLE } = await import('../docs/facts/docs')
  const read = await workspaceFacts(ws).catch(() => null)
  if (!read) return []
  // Fora dos tipos de sempre, entra o que só o contrato tem (contrato.obk e backend/*.obk): sem o código ao lado,
  // as rotas e os tipos do projeto não chegam por outro caminho.
  const facts = read.facts.filter((f) => FACT_KINDS.has(f.kind) || (f.file.endsWith('.obk') && f.kind !== 'dependency'))
  const sig = facts.map((f) => `${f.kind}:${f.name}:${f.file}:${f.line}:${f.detail ?? ''}`).join('|')
  const cached = factCache.get(read.root)
  const units = cached?.facts === sig ? cached.units : factUnits(facts, KIND_TITLE).map(index)
  factCache.set(read.root, { facts: sig, units })
  const took = Date.now() - started
  if (took > 300) factFresh.set(key, { until: Date.now() + Math.min(took * 10, 30_000), units })
  else factFresh.delete(key)
  return units
}

// A mesma montagem em andamento serve a quem chegar no meio: a busca que chega enquanto o servidor ainda aquece o
// índice espera por ele, em vez de montar outro ao lado.
const running = new Map<string, Promise<Indexed[]>>()
const combined = new Map<string, { parts: Indexed[][]; units: Indexed[] }>()
function shared(key: string, build: () => Promise<Indexed[]>): Promise<Indexed[]> {
  const now = running.get(key)
  if (now) return now
  const p = build().finally(() => running.delete(key))
  running.set(key, p)
  return p
}

/**
 * A variável do ambiente que o código também lê (`config:X` e `env:X`) é uma coisa só: o fato do código ganha a
 * descrição e os ambientes da variável, e a variável sai. Duas unidades com o mesmo nome dividiam a nota, e a variável
 * (com título mais curto) passava na frente de outra chave que respondia a pergunta.
 */
function mergeEnv(units: Indexed[]): Indexed[] {
  const config = new Map<string, number>()
  units.forEach((u, i) => { if (u.kind === 'fact' && u.id.startsWith('config:')) config.set(u.id.slice('config:'.length), i) })
  if (!config.size) return units
  const out = [...units]
  const drop = new Set<number>()
  units.forEach((u, i) => {
    if (u.kind !== 'fact' || !u.id.startsWith('env:')) return
    const at = config.get(u.id.slice('env:'.length))
    if (at === undefined) return
    const f = out[at]!
    const extra = u.text.split(' · ').slice(1).join(' · ')
    out[at] = index({
      ...f,
      fields: { ...f.fields, body: [f.fields.body, u.fields.body].filter(Boolean).join(' ') },
      text: extra ? `${f.text} · ${extra}` : f.text,
      keys: [...new Set([...f.keys, ...u.keys])]
    })
    drop.add(i)
  })
  return drop.size ? out.filter((_, i) => !drop.has(i)) : units
}

/** Todas as unidades do workspace, com o que substitui o quê já resolvido. `code: false` deixa os fatos do código de fora. */
export async function workspaceUnits(dir: string, ws: LoadedWorkspace, flows: Parameters<typeof catalogUnits>[1] = [], options: { code?: boolean } = {}): Promise<Indexed[]> {
  const parts = [await shared(`pages:${dir}`, () => pageIndex(dir)), await catalogIndex(dir, ws, flows), options.code === false ? [] : await shared(`facts:${ws.root ?? ws.dir}`, () => factIndex(ws))]
  // As mesmas partes: a mesma lista, e a busca reaproveita o índice que montou sobre ela.
  const memoKey = `${dir}\0${options.code === false ? 0 : 1}`
  const last = combined.get(memoKey)
  if (last && last.parts.every((p, i) => p === parts[i])) return last.units
  const units = mergeEnv(parts.flat())
  // `substitui:` no cabeçalho de uma página marca a outra como substituída por ela.
  const byKey = new Map<string, Indexed>()
  for (const u of units) for (const k of u.keys) if (!byKey.has(k)) byKey.set(k, u)
  const marked = new Map<string, string>()
  for (const u of units) for (const k of u.supersedes ?? []) {
    const old = byKey.get(k)
    if (old && old.id !== u.id) marked.set(old.id, u.id)
  }
  const out = marked.size ? units.map((u) => (marked.has(u.id) ? { ...u, supersededBy: marked.get(u.id)! } : u)) : units
  combined.set(memoKey, { parts, units: out })
  return out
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

const SYNONYM_WEIGHT = 0.7
const MAX_PER_FACT_KIND = 2

interface Prepared {
  idx: ReturnType<typeof bm25Index>
  postings: Map<string, number[]>
  keyed: Map<string, number[]>
  byId: Map<string, Indexed>
  byKinds: Map<string, { pool: Indexed[]; idx: ReturnType<typeof bm25Index> }>
  graph?: ReturnType<typeof citationGraph>
  pos?: Map<string, number>
}
// O que a busca monta sobre uma lista de unidades (df, lista invertida, grafo), guardado enquanto a lista for a mesma.
const prep = new WeakMap<Indexed[], Prepared>()
function prepared(units: Indexed[]): Prepared {
  let p = prep.get(units)
  if (p) return p
  const postings = new Map<string, number[]>()
  const keyed = new Map<string, number[]>()
  const add = (m: Map<string, number[]>, k: string, i: number) => {
    const l = m.get(k)
    if (!l) m.set(k, [i])
    else if (l.at(-1) !== i) l.push(i)
  }
  units.forEach((u, i) => {
    for (const f of Object.values(u.terms.tf)) for (const t of f.keys()) add(postings, t, i)
    for (const k of [u.id, ...u.keys]) add(keyed, k, i)
  })
  p = { idx: bm25Index(units.map((u) => u.terms)), postings, keyed, byId: new Map(units.map((u) => [u.id, u])), byKinds: new Map() }
  prep.set(units, p)
  return p
}

export function searchUnits(units: Indexed[], query: string, options: SearchOptions = {}): SearchResult {
  const limit = options.limit ?? 8
  const p = prepared(units)
  const kindsKey = options.kinds?.length ? [...options.kinds].sort().join(',') : ''
  let pool = units
  let idx = p.idx
  if (kindsKey) {
    let k = p.byKinds.get(kindsKey)
    if (!k) {
      const list = units.filter((u) => options.kinds!.includes(u.kind))
      k = { pool: list, idx: bm25Index(list.map((u) => u.terms)) }
      p.byKinds.set(kindsKey, k)
    }
    ;({ pool, idx } = k)
  }
  const q = [...new Set(tokens(query))]
  const qs = new Set(q)
  // Cada termo com os sinônimos e a tradução dele (peso 0,7): "fila" acha "queue", "comentário" acha "note".
  const syn = synonymIndex(tokens)
  const expanded: QueryTerm[] = q.map((t) => [{ term: t, weight: 1 }, ...(syn.get(t) ?? []).filter((o) => !qs.has(o)).map((o) => ({ term: o, weight: SYNONYM_WEIGHT }))])
  // O nome exato (um schema, um conector, uma rota, um caminho) vale mais que qualquer texto que o cite.
  const raw = query.trim()
  const exact = new Set([raw, `name:${raw}`, `connector:${raw}`, `schema:${raw}`, `endpoint:${raw}`, `flow:${raw}`])
  const route = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/\S*)$/i.exec(raw)
  if (route) exact.add(routeKey(route[1]!, route[2]!))
  else if (raw.startsWith('/')) exact.add(pathKey(raw))
  const scored: { u: Indexed; score: number }[] = []
  // Só quem tem algum termo da pergunta (pela lista invertida) ou um nome exato dela é avaliado: num índice de 45
  // mil unidades, avaliar todas custava quase um segundo por busca.
  const candidates = new Set<number>()
  for (const alts of expanded) for (const { term } of alts) for (const i of p.postings.get(term) ?? []) candidates.add(i)
  for (const k of exact) for (const i of p.keyed.get(k) ?? []) candidates.add(i)
  const allowed = kindsKey ? new Set(options.kinds) : null
  // Na ordem das unidades, como antes: o empate se resolve igual.
  for (const i of [...candidates].sort((a, b) => a - b)) {
    const u = units[i]!
    if (allowed && !allowed.has(u.kind)) continue
    let score = bm25ScoreTerms(idx, u.terms, expanded)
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
  if (options.similarity?.size) fuse(scored, pool, options.similarity, allowed, exact, options.includeSuperseded)
  const byId = p.byId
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
  // Fatos do mesmo tipo vêm no máximo dois entre os primeiros (o resto depois dos outros resultados): num backend com
  // 100 chaves de configuração, elas tomavam a lista inteira e a página que explica o assunto sumia.
  const perKind = new Map<string, number>()
  const later: { u: Indexed; score: number }[] = []
  const take = (u: Indexed, score: number) => {
    if (hits.some((h) => h.id === u.id)) return
    hits.push(hitOf(u, score))
    // Um resultado substituído vem com o sucessor logo depois, para nunca valer sozinho como o atual.
    const next = u.supersededBy ? byId.get(u.supersededBy) : undefined
    if (next && !hits.some((h) => h.id === next.id)) hits.push(hitOf(next, scored.find((s) => s.u === next)?.score ?? 0, { successorOf: u.id }))
  }
  for (const s of scored) {
    if (hits.length >= limit) break
    const group = s.u.kind === 'fact' && !kindsKey && !s.u.keys.some((k) => exact.has(k)) ? s.u.id.slice(0, s.u.id.indexOf(':')) : ''
    if (group) {
      const n = perKind.get(group) ?? 0
      if (n >= MAX_PER_FACT_KIND) {
        later.push(s)
        continue
      }
      perKind.set(group, n + 1)
    }
    take(s.u, s.score)
  }
  for (const s of later) {
    if (hits.length >= limit) break
    take(s.u, s.score)
  }
  // O mapa: o PageRank a partir dos resultados mostra o que está ligado a eles e não tinha os termos.
  const wanted = options.related ?? 5
  const related: SearchResult['related'] = []
  if (wanted > 0 && hits.length) {
    p.graph ??= citationGraph(units)
    const g = p.graph
    p.pos ??= new Map(g.ids.map((id, i) => [id, i]))
    const pos = p.pos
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

/** Junta a lista do BM25 (já ordenada) com a do sentido por RRF, no lugar; o nome exato continua primeiro. */
function fuse(scored: { u: Indexed; score: number }[], pool: Indexed[], similarity: ReadonlyMap<string, number>, allowed: Set<UnitKind> | null, exact: Set<string>, keepSuperseded = false): void {
  const lexRank = new Map(scored.map((s, i) => [s.u.id, i]))
  const vec = pool
    .filter((u) => (!allowed || allowed.has(u.kind)) && (similarity.get(u.id) ?? 0) >= FUSION.floor)
    .sort((a, b) => similarity.get(b.id)! - similarity.get(a.id)!)
    .slice(0, FUSION.pool)
  const vecRank = new Map(vec.map((u, i) => [u.id, i]))
  for (const u of vec) if (!lexRank.has(u.id)) scored.push({ u, score: 0 })
  for (const s of scored) {
    const l = lexRank.get(s.u.id)
    const v = vecRank.get(s.u.id)
    let f = (l === undefined ? 0 : FUSION.lexical[s.u.kind] / (FUSION.k + l + 1)) + (v === undefined ? 0 : FUSION.semantic[s.u.kind] / (FUSION.k + v + 1))
    if (s.u.keys.some((k) => exact.has(k)) || exact.has(s.u.id)) f += 1
    if (s.u.supersededBy !== undefined && !keepSuperseded) f *= 0.5
    s.score = f * 100
  }
  scored.sort((a, b) => b.score - a.score)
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
