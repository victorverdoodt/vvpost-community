// Sem node:*: o sync pelo diff, o lint e o app leem os fatos do mesmo jeito, do texto dos arquivos.
import { httpInText } from './code-http'
import { BUILTIN_FACT_SOURCES } from './facts'


/**
 * Os fatos de um backend que a documentação cita, lidos do texto do código sem rodar nada. O sync pelo diff compara os
 * fatos de cada arquivo antes e depois da mudança (o que entrou, o que saiu, o que mudou de nome) e procura quem os
 * cita nas páginas e nos diagramas.
 *
 * Cada tipo de fato vem de uma fonte (FactSource): aqui ficam as rotas e chamadas HTTP (code-http) e as dependências
 * dos manifestos; as de tabelas e migrations, filas, jobs, configuração e permissões entram pelas fontes de fatos dos
 * plugins (registerFactSource), com ids estáveis. O sync não conhece os tipos: só compara o que as fontes devolvem.
 */

/** route, call e dependency vêm daqui; os outros tipos (table, queue, job, config, permission...) das fontes registradas. */
export type FactKind = string

export interface BackendFact {
  kind: FactKind
  /** Id estável do fato na fonte (o mesmo entre versões do código); sem ele, kind + name. */
  id?: string
  /** O nome como a documentação o cita: a tabela, o tópico, a variável, o pacote, `GET /pedidos/{}`. */
  name: string
  file: string
  line: number
  /** Um detalhe que não é o nome: a expressão cron, a versão do pacote. */
  detail?: string
  /** Só para desenvolvimento (devDependencies, testImplementation): o pacote novo não pede página. */
  dev?: true
  /** Do contrato do backend (vvpost.backend.json): a linha sobre o objeto. */
  summary?: string
  /** Do contrato, ou do detalhe pelo tipo (integration, schedule): o que é do tipo. */
  attributes?: Record<string, unknown>
  /** Quem disse: o contrato (declared, extracted) ou só o código (sem o campo). */
  origin?: 'extracted' | 'declared'
  /** O contrato diz que veio do código (origin: extracted), e o código não tem mais. */
  stale?: true
  /** As ligações com outros objetos (`rel` e a citação do outro lado: `table:outbox`, `queue:pedidos`). */
  links?: { rel: string; to: string }[]
}

/** Uma fonte de fatos: diz quais arquivos lê e os fatos de um deles, pelo caminho (relativo à raiz) e pelo texto. */
export interface FactSource {
  id: string
  kinds: readonly FactKind[]
  /** Os arquivos que interessam (os outros nem são lidos). */
  matches(file: string): boolean
  facts(file: string, text: string): BackendFact[]
  /** Tipos em que um fato que saiu e um que entrou no mesmo arquivo são o mesmo com outro nome. */
  renameable?: readonly FactKind[]
  /** Como a documentação cita o fato, quando não é a palavra inteira (a rota com qualquer nome de parâmetro). */
  citation?(fact: Pick<BackendFact, 'kind' | 'name'>): RegExp | undefined
  /**
   * Os tipos novos que a fonte traz (um plugin com o outbox em tabela), com o título e o JSON Schema dos attributes:
   * citáveis, conferidos e contados como os do contrato, sem mexer no núcleo.
   */
  kindSchemas?: Readonly<Record<FactKind, { title?: string; attributes?: Record<string, unknown> }>>
  /**
   * O extrator com código de um plugin: roda no processo dele, em lotes de arquivos (caminho relativo à raiz e texto).
   * A fonte com extract devolve [] em facts (o sync pelo diff e o texto de um arquivo só não esperam pelo plugin); a
   * leitura do repositório chama extract.
   */
  extract?(files: { path: string; text: string }[]): Promise<BackendFact[]>
}

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length

const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|[^/]+\.csproj|pom\.xml|go\.mod|build\.gradle(\.kts)?|pyproject\.toml)$/
const CODE = /\.(cs|ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|rb|php|proto)$/i

/** As rotas que o código declara e as chamadas HTTP que ele faz para fora (as mesmas do lint code-route-*). */
export const HTTP_FACTS: FactSource = {
  id: 'http',
  kinds: ['route', 'call'],
  matches: (file) => CODE.test(file),
  facts(file, text) {
    const http = httpInText(file, text)
    return dedupe([
      ...http.routes.map((r) => ({ kind: 'route', name: `${r.method} ${r.path}`, file, line: r.line })),
      ...http.calls.map((c) => ({ kind: 'call', name: `${c.method} ${c.path}`, file, line: c.line }))
    ])
  },
  renameable: ['route'],
  citation: (f) => routeCitation(f.name)
}

/** Os pacotes dos manifestos (package.json, requirements, csproj, pom, go.mod, Gradle, pyproject), com a versão. */
export const DEPENDENCY_FACTS: FactSource = {
  id: 'dependencies',
  kinds: ['dependency'],
  matches: (file) => MANIFEST.test(file),
  facts: (file, text) => dependencies(file, text)
}

const registered: FactSource[] = []

/** Uma fonte a mais (de um plugin): vale para o sync pelo diff de todo workspace deste processo. */
export function registerFactSource(source: FactSource): () => void {
  registered.push(source)
  return () => {
    const i = registered.indexOf(source)
    if (i >= 0) registered.splice(i, 1)
  }
}

export function factSources(): FactSource[] {
  return [HTTP_FACTS, DEPENDENCY_FACTS, ...BUILTIN_FACT_SOURCES, ...registered]
}

/** Os tipos de fato de todas as fontes (route, call, dependency, table, config...). */
export function factKinds(sources: readonly FactSource[] = factSources()): string[] {
  return [...new Set(sources.flatMap((s) => s.kinds))].sort()
}

/**
 * A citação explícita de um fato numa página, em código inline: `<tipo>:<nome>` (`table:fila`, `config:Smtp:Host`,
 * `permission:equipe.gerir`), quando o tipo é de uma fonte. É a forma que o validate confere contra o código.
 */
export function parseFactCitation(token: string, kinds: readonly string[] = factKinds()): { kind: string; name: string } | null {
  const at = token.indexOf(':')
  if (at <= 0) return null
  const kind = token.slice(0, at)
  const name = token.slice(at + 1).trim()
  return name && kinds.includes(kind) && !/\s/.test(name) ? { kind, name } : null
}

/** Os fatos de um arquivo, por todas as fontes que o leem. */
export function factsInText(file: string, text: string, sources: readonly FactSource[] = factSources()): BackendFact[] {
  if (!text || text.includes('\0')) return []
  return sources.filter((s) => s.matches(file)).flatMap((s) => s.facts(file, text))
}

function dependencies(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  const push = (name: string, index: number, detail?: string, dev = false) =>
    out.push({ kind: 'dependency', name, file, line: lineAt(text, index), ...(detail && { detail }), ...(dev && { dev: true as const }) })
  if (file.endsWith('package.json')) {
    let json: Record<string, unknown>
    try {
      json = JSON.parse(text) as Record<string, unknown>
    } catch {
      return []
    }
    for (const field of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [name, version] of Object.entries((json[field] ?? {}) as Record<string, unknown>)) push(name, Math.max(0, text.indexOf(`"${name}"`)), String(version), field === 'devDependencies')
    }
    return out
  }
  const scan = (re: RegExp, detail?: (m: RegExpExecArray) => string | undefined, dev?: (m: RegExpExecArray) => boolean) => {
    for (const m of text.matchAll(re)) push(m[1]!, m.index ?? 0, detail?.(m as RegExpExecArray), dev?.(m as RegExpExecArray) ?? false)
  }
  if (/requirements[^/]*\.txt$/.test(file)) scan(/^\s*([A-Za-z0-9][A-Za-z0-9_.-]*)(?:\[[^\]]*\])?\s*([=<>~!]=?\s*[^\s;#]+)?/gm, (m) => m[2]?.trim())
  else if (file.endsWith('.csproj')) scan(/<PackageReference\s+Include="([^"]+)"(?:\s+Version="([^"]+)")?/g, (m) => m[2])
  else if (file.endsWith('pom.xml')) scan(/<dependency>\s*<groupId>[^<]+<\/groupId>\s*<artifactId>([^<]+)<\/artifactId>(?:\s*<version>([^<]+)<\/version>)?/g, (m) => m[2])
  else if (file.endsWith('go.mod')) scan(/^\s*(?:require\s+)?([\w.-]+\.[\w.-]+\/[\w./-]+)\s+(v[\w.+-]+)/gm, (m) => m[2])
  else if (/build\.gradle(\.kts)?$/.test(file))
    scan(/\b(?:implementation|api|compileOnly|runtimeOnly|testImplementation)\s*\(?\s*['"]([\w.-]+:[\w.-]+)(?::([\w.+-]+))?['"]/g, (m) => m[2], (m) => m[0].startsWith('testImplementation'))
  else if (file.endsWith('pyproject.toml')) scan(/^\s*"([A-Za-z0-9][A-Za-z0-9_.-]*)(?:\[[^\]]*\])?\s*([=<>~!]=?[^"]*)?",?\s*$/gm, (m) => m[2]?.trim())
  return dedupe(out)
}

function dedupe(list: BackendFact[]): BackendFact[] {
  const seen = new Set<string>()
  return list.filter((f) => {
    const k = `${f.kind}\u0000${f.name}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export type FactChangeKind = 'added' | 'removed' | 'renamed' | 'changed'

export interface FactChange {
  kind: FactKind
  change: FactChangeKind
  name: string
  /** Num renamed, o nome de antes. */
  from?: string
  file: string
  line?: number
  /** Num changed, o detalhe de antes e o de agora (versão do pacote, expressão cron). */
  detail?: { before?: string; after?: string }
  /** Num added, o fato é só de desenvolvimento (BackendFact.dev). */
  dev?: true
}


/**
 * O que mudou entre os fatos de antes e os de depois (de um arquivo ou do repositório). Um fato só se move de arquivo
 * sem mudar: aparece no depois em outro arquivo e não conta. No mesmo arquivo e tipo, um que saiu e um que entrou
 * (exatamente um de cada) é um rename; numa rota, só quando o método é o mesmo.
 */
export function compareFacts(before: readonly BackendFact[], after: readonly BackendFact[], sources: readonly FactSource[] = factSources()): FactChange[] {
  const renameable = new Set(sources.flatMap((s) => s.renameable ?? []))
  const key = (f: BackendFact) => `${f.kind}\u0000${f.id ?? f.name}`
  // Duas fontes que leem o mesmo fato (a embutida e a de um plugin) contam uma vez só.
  const once = (list: readonly BackendFact[]) => {
    const seen = new Set<string>()
    return list.filter((f) => {
      const k = `${key(f)}\u0000${f.file}`
      return !seen.has(k) && !!seen.add(k)
    })
  }
  before = once(before)
  after = once(after)
  const beforeKeys = new Map(before.map((f) => [key(f), f]))
  const afterKeys = new Map(after.map((f) => [key(f), f]))
  const removed = before.filter((f) => !afterKeys.has(key(f)))
  const added = after.filter((f) => !beforeKeys.has(key(f)))
  const out: FactChange[] = []
  const used = new Set<BackendFact>()
  const groups = new Map<string, { removed: BackendFact[]; added: BackendFact[] }>()
  for (const f of removed) groupOf(groups, f).removed.push(f)
  for (const f of added) groupOf(groups, f).added.push(f)
  for (const [, grp] of groups) {
    if (grp.removed.length === 1 && grp.added.length === 1 && renameable.has(grp.removed[0]!.kind)) {
      const [a, b] = [grp.removed[0]!, grp.added[0]!]
      out.push({ kind: b.kind, change: 'renamed', name: b.name, from: a.name, file: b.file, line: b.line })
      used.add(a).add(b)
    }
  }
  for (const f of removed) if (!used.has(f)) out.push({ kind: f.kind, change: 'removed', name: f.name, file: f.file, line: f.line })
  for (const f of added) if (!used.has(f)) out.push({ kind: f.kind, change: 'added', name: f.name, file: f.file, line: f.line, ...(f.dev && { dev: true as const }) })
  for (const f of after) {
    const b = beforeKeys.get(key(f))
    // Mesmo id estável, outro nome: a fonte já sabe que é o mesmo fato.
    if (b && b.name !== f.name) out.push({ kind: f.kind, change: 'renamed', name: f.name, from: b.name, file: f.file, line: f.line })
    else if (b && b.detail !== f.detail && (b.detail || f.detail)) out.push({ kind: f.kind, change: 'changed', name: f.name, file: f.file, line: f.line, detail: { ...(b.detail && { before: b.detail }), ...(f.detail && { after: f.detail }) } })
  }
  return out
}

function groupOf(groups: Map<string, { removed: BackendFact[]; added: BackendFact[] }>, f: BackendFact) {
  // A rota renomeada guarda o método: GET /a → GET /b é rename, GET /a → POST /a não.
  const k = `${f.kind}\u0000${f.file}${f.kind === 'route' || f.kind === 'call' ? `\u0000${f.name.split(' ')[0]}` : ''}`
  let grp = groups.get(k)
  if (!grp) groups.set(k, (grp = { removed: [], added: [] }))
  return grp
}

/** Como achar a citação de um fato num texto da documentação: o da fonte, ou a palavra inteira. */
export function citationPattern(fact: Pick<BackendFact, 'kind' | 'name'>, sources: readonly FactSource[] = factSources()): RegExp {
  for (const s of sources) {
    if (!s.kinds.includes(fact.kind)) continue
    const re = s.citation?.(fact)
    if (re) return re
  }
  return new RegExp(`(?<![\\w.-])${esc(fact.name)}(?![\\w-])`)
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A rota casa com qualquer nome de parâmetro: `/pedidos/{}` acha `/pedidos/{id}` e `/pedidos/:id`. */
function routeCitation(name: string): RegExp {
  const path = name.includes(' ') ? name.slice(name.indexOf(' ') + 1) : name
  const parts = path.split('{}').map(esc)
  return new RegExp(`(?<![\\w/{}:-])${parts.join('(?:\\{[^}/\\s]*\\}|:[A-Za-z_]\\w*|<[^>/\\s]*>)')}(?![\\w/-])`, 'i')
}
