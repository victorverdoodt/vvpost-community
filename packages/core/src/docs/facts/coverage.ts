import { citationPattern, parseFactCitation, type BackendFact, type FactSource } from '../backend-facts'
import { normalizePath, same, type CatalogEndpoint } from '../code-http'
import { canonicalDirective } from '../syntax-aliases'
import { stateInCatalog } from './domain'

/**
 * Cobertura do backend pela documentação: o inverso do `bench/docs` (quanto da documentação vem do projeto). Para cada
 * fato do código (rota, tabela, fila, job, chave, permissão, recurso de IaC, código de erro...), se alguma página ou o
 * catálogo o cita:
 *
 * - citado: conferido pelo validate. A citação `<tipo>:<nome>` em código inline, o `affects:` do cabeçalho, o
 *   `{{> facts <tipo> [prefixo]}}`, o `{{> schema <banco>[/tabela]}}` (tabelas, visões e colunas do banco), o
 *   `{{> c4 containers}}` (os bancos), o `{{> events}}` (filas, publicações, mensagens e webhooks), o `{{> access}}`
 *   (esquemas, papéis e o que as rotas exigem), o endpoint do catálogo com a rota (rotas e chamadas) e o exemplo de resposta do
 *   catálogo com o código (códigos de erro);
 * - mencionado: o nome aparece no texto (de uma página ou do catálogo) sem citação, e ninguém confere se continua certo;
 * - ausente: nenhuma página e nenhum objeto do catálogo fala dele.
 */

export type FactCoverageState = 'cited' | 'mentioned' | 'missing'

export interface BackendCoverageInput {
  facts: readonly BackendFact[]
  /** As páginas de docs/ (texto cru, com o cabeçalho). */
  pages: readonly { file: string; text: string }[]
  /** Os endpoints do catálogo, para as rotas e as chamadas. */
  endpoints?: readonly CatalogEndpoint[]
  /** O texto do catálogo (os conectores em JSON): descrições e exemplos de resposta. */
  catalogText?: string
  /** Os tipos citáveis (os embutidos e os do projeto). Sem ele, os tipos dos fatos. */
  kinds?: readonly string[]
  /** As fontes, para a forma da citação de cada tipo (a rota com qualquer nome de parâmetro). */
  sources?: readonly FactSource[]
  /** Fatos que uma diretiva monta e as páginas não escrevem (`kind:name`): as permissões da matriz do {{> access}}. */
  cited?: Iterable<string>
}

export interface UncoveredFact {
  name: string
  file: string
  line: number
  state: Exclude<FactCoverageState, 'cited'>
}

export interface KindCoverage {
  kind: string
  total: number
  cited: number
  mentioned: number
  missing: number
  /** Os que não estão citados, os ausentes primeiro. */
  uncovered: UncoveredFact[]
}

export interface BackendCoverage {
  kinds: KindCoverage[]
  total: { total: number; cited: number; mentioned: number; missing: number }
}

const DIRECTIVE = /\{\{>\s*([A-Za-z0-9-]+)\s*([^}]*)\}\}/g
const INLINE = /`([^`\n]+)`/g
const HEADER = /^\s*---\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/
const HTTP_KINDS = new Set(['route', 'call'])
const DB_KINDS = new Set(['table', 'view', 'column'])

/** O que as páginas citam de forma conferida: citações, `affects:` e as diretivas que montam fatos. */
interface Cited {
  facts: Set<string>
  /** `{{> facts <tipo> [prefixo]}}`: tipo → prefixos ('' = todos). */
  lists: Map<string, string[]>
  /** `{{> schema <banco>[/tabela]}}`: banco → tabelas ('' = todas). */
  schemas: Map<string, string[]>
  containers: boolean
}

function citedByPages(pages: BackendCoverageInput['pages'], kinds: readonly string[]): Cited {
  const out: Cited = { facts: new Set(), lists: new Map(), schemas: new Map(), containers: false }
  const add = (token: string) => {
    const c = parseFactCitation(token.trim(), kinds)
    if (c) out.facts.add(`${c.kind}:${c.name}`)
  }
  for (const page of pages) {
    const header = HEADER.exec(page.text)
    // O `affects:` (e o resto do cabeçalho) cita sem crase: `affects: [table:pedidos, config:Smtp:Host]`.
    if (header) for (const token of header[1]!.split(/[\s,[\]'"]+/)) add(token)
    for (const m of page.text.matchAll(INLINE)) add(m[1]!)
    for (const d of page.text.matchAll(DIRECTIVE)) {
      const { kind, arg } = canonicalDirective(d[1]!, d[2]!)
      if (kind === 'facts') {
        const [k, prefix = ''] = arg.split(/\s+/, 2) as [string, string?]
        if (k) out.lists.set(k, [...(out.lists.get(k) ?? []), prefix])
      } else if (kind === 'schema') {
        const at = arg.indexOf('/')
        const db = (at < 0 ? arg : arg.slice(0, at)).trim()
        if (db) out.schemas.set(db, [...(out.schemas.get(db) ?? []), at < 0 ? '' : arg.slice(at + 1).trim()])
      } else if (kind === 'c4' && /^containers?\b/.test(arg)) out.containers = true
      else if (kind === 'events') {
        // O {{> events}} monta os canais (filas, quem publica, mensagens) e os webhooks; com a seção, só a dela.
        const kinds = !arg ? ['queue', 'publish', 'message', 'webhook'] : arg === 'channels' ? ['queue', 'publish'] : arg === 'messages' || arg === 'events' ? ['message'] : arg === 'webhooks' ? ['webhook'] : []
        for (const k of kinds) out.lists.set(k, [...(out.lists.get(k) ?? []), ''])
      } else if (kind === 'jobs') {
        for (const k of ['job', 'schedule']) out.lists.set(k, [...(out.lists.get(k) ?? []), arg])
      } else if (kind === 'integrations') {
        out.lists.set('integration', [...(out.lists.get('integration') ?? []), arg])
      } else if (kind === 'flags' || kind === 'errors' || kind === 'states') {
        const k = kind === 'flags' ? 'flag' : kind === 'errors' ? 'error' : 'state'
        out.lists.set(k, [...(out.lists.get(k) ?? []), arg])
      } else if (kind === 'limits') {
        for (const k of arg ? [arg] : ['rate-limit', 'cache']) out.lists.set(k, [...(out.lists.get(k) ?? []), ''])
      } else if (kind === 'observability') {
        const sections: Record<string, string> = { metrics: 'metric', spans: 'span', logs: 'log-event', alerts: 'alert', dashboards: 'dashboard', slos: 'slo' }
        // `vvcloud` lista só os sinais do VVCloud (alert:vvcloud.*): cobre os alertas com esse prefixo.
        if (arg === 'vvcloud') out.lists.set('alert', [...(out.lists.get('alert') ?? []), 'vvcloud.'])
        else for (const k of arg ? [sections[arg] ?? ''] : Object.values(sections)) if (k) out.lists.set(k, [...(out.lists.get(k) ?? []), ''])
      } else if (kind === 'access' && !arg) {
        // A matriz cita os esquemas de autenticação e os papéis.
        for (const k of ['auth', 'role']) out.lists.set(k, [...(out.lists.get(k) ?? []), ''])
      }
    }
  }
  return out
}

/** A citação no `{{> schema}}`: a tabela inteira cobre as colunas dela. */
function inSchema(fact: BackendFact, schemas: Cited['schemas']): boolean {
  if (!DB_KINDS.has(fact.kind)) return false
  // O fato do banco guardado traz o conector no detalhe; o do código não diz de qual banco é.
  const dbs = fact.detail && schemas.has(fact.detail) ? [fact.detail] : schemas.size === 1 ? [...schemas.keys()] : []
  const table = fact.kind === 'column' ? fact.name.slice(0, fact.name.lastIndexOf('.')) : fact.name
  return dbs.some((db) => schemas.get(db)!.some((t) => t === '' || t === table || t === fact.name))
}

/** O estado de cada fato e a soma por tipo. `limit` corta a lista dos não citados de cada tipo. */
export function backendCoverage(input: BackendCoverageInput, options: { limit?: number } = {}): BackendCoverage {
  const kinds = input.kinds ?? [...new Set(input.facts.map((f) => f.kind))]
  const cited = citedByPages(input.pages, kinds)
  for (const key of input.cited ?? []) cited.facts.add(key)
  const docText = [...input.pages.map((p) => p.text), input.catalogText ?? ''].join('\n')
  const catalog = input.endpoints ?? []
  const routePaths = new Set(input.facts.filter((f) => f.kind === 'route').map((f) => f.name.slice(f.name.indexOf(' ') + 1)))
  const byKind = new Map<string, KindCoverage>()
  for (const fact of input.facts) {
    let state: FactCoverageState
    if (HTTP_KINDS.has(fact.kind)) {
      const space = fact.name.indexOf(' ')
      const route = { method: fact.name.slice(0, space), path: normalizePath(fact.name.slice(space + 1)) }
      // A chamada para a própria API (o front no mesmo repositório) é a rota.
      if (fact.kind === 'call' && routePaths.has(fact.name.slice(space + 1))) continue
      state = catalog.some((e) => same(route, e) || underGroup(route, e)) ? 'cited' : mentions(fact, docText, input.sources) ? 'mentioned' : 'missing'
    } else if (
      cited.facts.has(`${fact.kind}:${fact.name}`) ||
      (cited.lists.get(fact.kind) ?? []).some((prefix) => fact.name.startsWith(prefix)) ||
      inSchema(fact, cited.schemas) ||
      (fact.kind === 'database' && cited.containers) ||
      // O exemplo de resposta do catálogo é o contrato do código de erro: o sync confere o exemplo.
      (fact.kind === 'error' && !!input.catalogText && wordIn(input.catalogText, fact.name)) ||
      // O estado que o catálogo descreve: todos os valores numa resposta (o enum do schema).
      (fact.kind === 'state' && !!input.catalogText && stateInCatalog(fact, input.catalogText)) ||
      // A operação GraphQL que o catálogo tem como endpoint (o import do schema nomeia `query produtos`).
      (fact.kind === 'operation' && !!input.catalogText && input.catalogText.includes(JSON.stringify(fact.name)))
    )
      state = 'cited'
    else state = mentions(fact, docText, input.sources) ? 'mentioned' : 'missing'
    let k = byKind.get(fact.kind)
    if (!k) byKind.set(fact.kind, (k = { kind: fact.kind, total: 0, cited: 0, mentioned: 0, missing: 0, uncovered: [] }))
    k.total++
    k[state]++
    if (state !== 'cited') k.uncovered.push({ name: fact.name, file: fact.file, line: fact.line, state })
  }
  const list = [...byKind.values()].sort((a, b) => b.missing - a.missing || a.kind.localeCompare(b.kind))
  for (const k of list) {
    k.uncovered.sort((a, b) => (a.state === b.state ? a.name.localeCompare(b.name) : a.state === 'missing' ? -1 : 1))
    if (options.limit !== undefined) k.uncovered = k.uncovered.slice(0, options.limit)
  }
  const sum = (key: 'total' | 'cited' | 'mentioned' | 'missing') => list.reduce((n, k) => n + k[key], 0)
  return { kinds: list, total: { total: sum('total'), cited: sum('cited'), mentioned: sum('mentioned'), missing: sum('missing') } }
}

/**
 * A rota lida de um arquivo que só tem o fim do caminho (o prefixo vem de um `MapGroup`, `Router` ou `@RequestMapping` em
 * outro arquivo): casa com o endpoint do catálogo que termina nela, com o mesmo método.
 */
function underGroup(route: { method: string; path: string }, e: CatalogEndpoint): boolean {
  if (route.path === '/' || (route.method !== '*' && route.method.toUpperCase() !== e.method.toUpperCase())) return false
  return e.paths.some((p) => {
    const full = normalizePath(p)
    return full.length > route.path.length && full.endsWith(route.path) && (route.path.startsWith('/') || full[full.length - route.path.length - 1] === '/')
  })
}

const wordIn = (text: string, word: string): boolean => {
  let at = text.indexOf(word)
  while (at >= 0) {
    const before = text[at - 1] ?? ' '
    const after = text[at + word.length] ?? ' '
    if (!/\w/.test(before) && !/\w/.test(after)) return true
    at = text.indexOf(word, at + 1)
  }
  return false
}

/** O nome aparece no texto como a documentação o cita (palavra inteira, a rota com qualquer nome de parâmetro). */
function mentions(fact: BackendFact, text: string, sources?: readonly FactSource[]): boolean {
  // O teste barato antes da expressão: o nome (ou o primeiro trecho fixo da rota) tem de estar no texto.
  const probe = HTTP_KINDS.has(fact.kind) ? (fact.name.slice(fact.name.indexOf(' ') + 1).split('{}')[0] ?? '') : fact.name
  if (probe && !text.toLowerCase().includes(probe.toLowerCase())) return false
  return citationPattern(fact, sources).test(text)
}

/** `0,0%` → a fração citada de um tipo ou do total. */
export const coverageRatio = (c: { total: number; cited: number }): number => (c.total ? c.cited / c.total : 1)
