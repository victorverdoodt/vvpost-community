// Sem node:*: o sync pelo diff, o lint e o app leem os fatos do mesmo jeito, do texto dos arquivos.
import { BUILTIN_FACT_SOURCES } from './facts'


/**
 * Os fatos de um backend que a documentação cita, lidos do texto do código sem rodar nada. O sync pelo diff compara os
 * fatos de cada arquivo antes e depois da mudança (o que entrou, o que saiu, o que mudou de nome) e procura quem os
 * cita nas páginas e nos diagramas.
 *
 * Cada tipo de fato vem de uma fonte (FactSource). O núcleo não lê código: aqui ficam só as dependências dos
 * manifestos e o schema guardado do banco; as rotas e chamadas HTTP, tabelas e migrations, filas, jobs, configuração,
 * permissões, integrações e agendamento vêm dos extratores dos plugins oficiais por linguagem (packages/extractors,
 * registrados com registerFactSource). O sync não conhece os tipos: só compara o que as fontes devolvem.
 */

/** dependency vem daqui; os outros tipos (route, call, table, queue, job, config, permission...) das fontes registradas. */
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
  /** Do contrato, para o objeto que só o contrato tem: onde o código o declara. */
  source?: { file: string; line?: number }[]
  /** Para o objeto que só o contrato tem: a linha dele no contrato. O file/line acima é o do código (o source); a página nunca cita o contrato. */
  contract?: { file: string; line: number }
}

/**
 * O que a leitura pede às fontes: os tipos (`kinds`, quando a leitura é só de alguns) e a configuração do projeto que
 * um extrator usa (`access`: os marcadores de facts.access; `messages`: os tipos de mensagem cujo esquema se quer).
 */
export interface FactConfig {
  kinds?: readonly string[]
  access?: readonly unknown[]
  messages?: readonly string[]
}

/** Uma fonte de fatos: diz quais arquivos lê e os fatos de um deles, pelo caminho (relativo à raiz) e pelo texto. */
export interface FactSource {
  id: string
  kinds: readonly FactKind[]
  /** Os arquivos que interessam (os outros nem são lidos). */
  matches(file: string): boolean
  facts(file: string, text: string, config?: FactConfig): BackendFact[]
  /**
   * Os fatos só saem quando a leitura pede um dos tipos dela (`route-access`, `message-schema`): o que depende da
   * configuração do projeto e não entra na leitura de todos os fatos.
   */
  onDemand?: true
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
  extract?(files: { path: string; text: string }[], config?: FactConfig): Promise<BackendFact[]>
}

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length

const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|[^/]+\.csproj|pom\.xml|go\.mod|build\.gradle(\.kts)?|pyproject\.toml)$/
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
  return [DEPENDENCY_FACTS, ...BUILTIN_FACT_SOURCES, ...registered]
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
  // `view: "issues"` é um trecho de JSON ou YAML, não citação: a citação é colada (`table:pedidos`).
  if (/^\s/.test(token.slice(at + 1))) return null
  const name = token.slice(at + 1).trim()
  return name && kinds.includes(kind) && !/\s/.test(name) ? { kind, name } : null
}

/** Os fatos de um arquivo, por todas as fontes que o leem. */
export function factsInText(file: string, text: string, sources: readonly FactSource[] = factSources(), config?: FactConfig): BackendFact[] {
  if (!text || text.includes('\0')) return []
  return sources.filter((s) => s.matches(file) && (!s.onDemand || !!config?.kinds?.some((k) => s.kinds.includes(k)))).flatMap((s) => s.facts(file, text, config))
}

/**
 * Os fatos de arquivos já lidos, por todas as fontes, inclusive os extratores com código dos plugins (que rodam no
 * processo deles, uma chamada por fonte): o sync pelo diff compara o antes e o depois com os mesmos extratores da
 * leitura do repositório. O que o extrator devolve fora do lote ou de outro tipo fica de fora.
 */
export async function factsInFiles(files: readonly { path: string; text: string }[], sources: readonly FactSource[] = factSources(), config?: FactConfig): Promise<BackendFact[]> {
  // route-mount é interno (a leitura do repositório soma os prefixos com ele): o diff de arquivos soltos não o compara.
  return (await factsWithMounts(files, sources, config)).filter((f) => f.kind !== 'route-mount')
}

/** O mesmo, com as montagens de roteador (route-mount): o sync pelo diff soma os prefixos como a leitura do repositório. */
export async function factsWithMounts(files: readonly { path: string; text: string }[], sources: readonly FactSource[] = factSources(), config?: FactConfig): Promise<BackendFact[]> {
  const ok = files.filter((f) => f.text && !f.text.includes('\0'))
  const out: BackendFact[] = ok.flatMap((f) => factsInText(f.path, f.text, sources.filter((s) => !s.extract), config))
  for (const s of sources) {
    if (!s.extract || (s.onDemand && !config?.kinds?.some((k) => s.kinds.includes(k)))) continue
    const batch = ok.filter((f) => s.matches(f.path))
    if (!batch.length) continue
    const paths = new Set(batch.map((f) => f.path))
    let found: BackendFact[] = []
    try {
      found = await s.extract(batch, config)
    } catch {
      found = []
    }
    for (const f of Array.isArray(found) ? found : []) if (f && typeof f.name === 'string' && f.name && s.kinds.includes(f.kind) && paths.has(f.file)) out.push({ ...f, line: Number.isInteger(f.line) && f.line > 0 ? f.line : 1 })
  }
  return out
}

/** Os tipos que só saem quando pedidos (FactSource.onDemand), inclusive nos extratores de plugin: vão em config.kinds. */
export const ON_DEMAND_KINDS: ReadonlySet<string> = new Set(['route-access', 'message-schema'])

/** A fonte entra na leitura: a sob demanda só quando a leitura pede um tipo dela; as outras, sem filtro ou com um tipo pedido. */
export function wanted(source: FactSource, kinds: readonly string[] | undefined): boolean {
  if (!kinds) return !source.onDemand
  return source.kinds.some((k) => kinds.includes(k))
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
  // Duas fontes do mesmo tipo (a embutida e a de um plugin ou do projeto): vale a citação de qualquer uma. Antes valia
  // só a primeira, e a de um extrator de plugin (só o nome) não aceitava a migration citada pelo arquivo (`0003_x.sql`).
  const found: RegExp[] = []
  for (const s of sources) {
    if (!s.kinds.includes(fact.kind)) continue
    const re = s.citation?.(fact)
    if (re && !found.some((f) => f.source === re.source && f.flags === re.flags)) found.push(re)
  }
  if (found.length === 1) return found[0]!
  if (found.length) {
    // As flags que mudam o casamento (i, u, s, m) valem para todas; g e y ficam com quem chama (o rename põe o g).
    const flags = [...new Set(found.flatMap((f) => [...f.flags].filter((c) => 'iusm'.includes(c))))].join('')
    return new RegExp(found.map((f) => `(?:${f.source})`).join('|'), flags)
  }
  return new RegExp(`(?<![\\w.-])${esc(fact.name)}(?![\\w-])`)
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
