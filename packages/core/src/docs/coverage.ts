// Sem node:*: quem chama lê as páginas e o catálogo; aqui só se classifica o texto.

/**
 * Medida interna (benchmark, não aparece no app nem no MCP): quanto da documentação de um workspace vem do projeto e
 * quanto é texto escrito à mão. Cada linha com texto de uma página (fora dos blocos de código, que contam como uma
 * linha escrita cada) é:
 *
 * - citada: tem uma diretiva `{{> ...}}`, uma citação de fato (`table:x`) ou um id do catálogo em código inline;
 * - herdada: veio da página-base (`extends:` no cabeçalho);
 * - escrita: o resto.
 *
 * E cada seção (título de nível 2 ou o texto antes do primeiro) fica num de três estados de confiança: provada por
 * cenário (cita um endpoint com cenário, um cenário ou um fluxo), citada ou herdada (algo nela vem do projeto) ou só
 * escrita à mão. O `{{> req id}}` de um requisito provado prova a seção, e a página do requisito provado é provada
 * inteira (`proven`).
 */

export interface CoverageCatalog {
  /** `conector/endpoint` → tem cenário. */
  endpoints: Map<string, boolean>
  connectors: Set<string>
  flows: Set<string>
  /** `kind:name` dos fatos do código. */
  facts: Set<string>
  /** `MÉTODO /caminho` (parâmetros como {}) → `conector/endpoint`, para a rota citada no texto. */
  routes?: Map<string, string>
  /** Id do requisito → algum cenário ou fluxo o prova (`requirements: [id]`). */
  requirements?: Map<string, boolean>
}

/** `GET /pacientes/{id}/anexos` → `GET /pacientes/{}/anexos`. */
export const routeKey = (method: string, path: string): string =>
  `${method.toUpperCase()} ${path.split('?')[0]!.replace(/\{[^}]*\}|:[A-Za-z_]\w*/g, '{}').replace(/\/$/, '').toLowerCase()}`

export type LineKind = 'cited' | 'inherited' | 'written'
export type SectionTrust = 'proven' | 'cited' | 'written'

export interface PageCoverage {
  file: string
  lines: Record<LineKind, number>
  sections: { title: string; trust: SectionTrust }[]
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const DIRECTIVE = /\{\{>\s*([a-z0-9-]+)\s*([^}]*)\}\}/g
const INLINE = /`([^`\n]+)`/g
const ROUTE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\/\S*$/
const PROVING = new Set(['endpoint', 'request', 'flows', 'reference', 'connector'])

/**
 * A cobertura de uma página já resolvida (o texto com a herança) e, para cada linha, se ela veio da própria página.
 * `own(i)` diz se a linha i (a partir de 0) é da página; sem ele, todas são.
 */
export function pageCoverage(
  file: string,
  text: string,
  catalog: CoverageCatalog,
  own: (i: number) => boolean = () => true,
  options: { proven?: boolean } = {}
): PageCoverage {
  const lines: Record<LineKind, number> = { cited: 0, inherited: 0, written: 0 }
  const sections: PageCoverage['sections'] = []
  let current: { title: string; proven: boolean; cited: boolean; any: boolean } = { title: '(início)', proven: false, cited: false, any: false }
  const close = () => {
    if (current.any) sections.push({ title: current.title, trust: current.proven || options.proven ? 'proven' : current.cited ? 'cited' : 'written' })
  }
  let fence: string | null = null
  const all = text.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < all.length; i++) {
    const line = all[i]!
    const f = FENCE.exec(line)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading && heading[1]!.length <= 2) {
      close()
      current = { title: heading[2]!.trim(), proven: false, cited: false, any: false }
      continue
    }
    if (!line.trim() || heading) continue
    if (f) fence = f[1]!
    current.any = true
    if (!own(i)) {
      lines.inherited++
      current.cited = true
      // A linha herdada ainda prova: o {{> flows}} da base prova a seção como provaria escrito aqui.
      if (!f) current.proven ||= classify(line, catalog).proven
      continue
    }
    const kind = f ? { cited: false, proven: false } : classify(line, catalog)
    lines[kind.cited ? 'cited' : 'written']++
    current.cited ||= kind.cited
    current.proven ||= kind.proven
  }
  close()
  return { file, lines, sections }
}

function classify(line: string, catalog: CoverageCatalog): { cited: boolean; proven: boolean } {
  let cited = false
  let proven = false
  for (const d of line.matchAll(DIRECTIVE)) {
    cited = true
    const kind = d[1]!
    const arg = d[2]!.trim().split(/\s+/)[0] ?? ''
    if (kind === 'endpoint' && catalog.endpoints.get(arg)) proven = true
    else if (kind === 'request' || kind === 'flows') proven = true
    else if (kind === 'req') proven ||= catalog.requirements?.get(arg) === true
    else if (PROVING.has(kind) && kind !== 'endpoint') proven ||= [...catalog.endpoints.entries()].some(([id, s]) => s && (kind === 'reference' || id.startsWith(`${arg}/`)))
  }
  for (const m of line.replace(DIRECTIVE, '').matchAll(INLINE)) {
    const token = m[1]!.trim()
    if (/^[a-z]+:\S+$/.test(token) && catalog.facts.has(token)) cited = true
    else if (catalog.endpoints.has(token)) {
      cited = true
      if (catalog.endpoints.get(token)) proven = true
    } else if (catalog.connectors.has(token)) cited = true
    else if (ROUTE.test(token) && catalog.routes?.has(routeKey(token.split(/\s+/)[0]!, token.split(/\s+/)[1]!))) {
      cited = true
      if (catalog.endpoints.get(catalog.routes.get(routeKey(token.split(/\s+/)[0]!, token.split(/\s+/)[1]!))!)) proven = true
    } else if (catalog.flows.has(token)) {
      cited = true
      proven = true
    }
  }
  return { cited, proven }
}

export interface WorkspaceCoverage {
  pages: PageCoverage[]
  lines: Record<LineKind, number>
  /** Fração das linhas com texto que vêm do projeto (citadas ou herdadas). */
  fromProject: number
  sections: Record<SectionTrust, number>
}

export function sumCoverage(pages: PageCoverage[]): WorkspaceCoverage {
  const lines: Record<LineKind, number> = { cited: 0, inherited: 0, written: 0 }
  const sections: Record<SectionTrust, number> = { proven: 0, cited: 0, written: 0 }
  for (const p of pages) {
    for (const k of Object.keys(lines) as LineKind[]) lines[k] += p.lines[k]
    for (const s of p.sections) sections[s.trust]++
  }
  const total = lines.cited + lines.inherited + lines.written
  return { pages, lines, fromProject: total ? (lines.cited + lines.inherited) / total : 0, sections }
}
