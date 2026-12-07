import type { BackendFact, FactSource } from '../backend-facts'
import { registerFactSource } from '../backend-facts'
import type { PluginExtractorEntry } from '../../plugins/manager'
import { fileGlob, patternSource } from './project'
import { citeByName, kindCitation } from './shared'

/**
 * Os extratores de fatos dos plugins (contributes.extractors) como fontes de fatos: os padrões viram fontes como as
 * do `facts.patterns` do projeto, rodando no VVPost; o extrator com código vira uma fonte com `extract`, que a leitura
 * do repositório chama em lotes no processo do plugin. O tipo novo que o extrator traz (kindSchemas) fica citável,
 * conferido e contado como os do contrato.
 */

const MAX_OBJECTS = 20000

/** Os objetos que o extrator devolveu, conferidos: { objects: [{ kind, name, file, line, ... }] } ou a lista. */
function objectsOf(value: unknown): BackendFact[] {
  const list = Array.isArray(value) ? value : value && typeof value === 'object' && Array.isArray((value as { objects?: unknown }).objects) ? (value as { objects: unknown[] }).objects : []
  const out: BackendFact[] = []
  for (const o of list.slice(0, MAX_OBJECTS)) {
    if (!o || typeof o !== 'object') continue
    const r = o as Record<string, unknown>
    if (typeof r['kind'] !== 'string' || typeof r['name'] !== 'string' || typeof r['file'] !== 'string') continue
    const attributes = r['attributes'] && typeof r['attributes'] === 'object' && !Array.isArray(r['attributes']) ? (r['attributes'] as Record<string, unknown>) : undefined
    const links = Array.isArray(r['links'])
      ? (r['links'] as unknown[]).filter((l): l is { rel: string; to: string } => !!l && typeof (l as { rel?: unknown }).rel === 'string' && typeof (l as { to?: unknown }).to === 'string' && /^[a-z][a-z0-9-]*:\S+$/.test((l as { to: string }).to))
      : undefined
    out.push({
      kind: r['kind'],
      name: r['name'].slice(0, 300),
      file: r['file'],
      line: typeof r['line'] === 'number' ? r['line'] : 1,
      ...(typeof r['detail'] === 'string' && r['detail'] && { detail: r['detail'].slice(0, 500) }),
      ...(attributes && { attributes }),
      ...(links?.length && { links: links.map((l) => ({ rel: l.rel, to: l.to })) })
    })
  }
  return out
}

/** As fontes de fatos de um extrator de plugin, e os padrões que não deu para usar. */
export function extractorFactSources(entry: Omit<PluginExtractorEntry, 'invoke'> & { invoke?: PluginExtractorEntry['invoke'] }): { sources: FactSource[]; issues: string[] } {
  const x = entry.extractor
  const files = [x.files].flat().map(fileGlob)
  const matches = (file: string) => files.some((g) => g.test(file))
  const id = `plugin:${entry.pluginId}@${entry.version}:${x.id}`
  const schemas = x.kindSchemas && { kindSchemas: x.kindSchemas }
  const issues: string[] = []
  const sources: FactSource[] = []
  if (x.patterns?.length) {
    x.patterns.forEach((p, i) => {
      if (!x.kinds.includes(p.kind)) {
        issues.push(`${entry.pluginName}: ${x.id}.patterns[${i}]: o tipo ${p.kind} não está em kinds`)
        return
      }
      const s = patternSource({ ...p, files: p.files ?? x.files }, i, `${entry.pluginName}: ${x.id}.patterns`, id)
      if (typeof s === 'string') issues.push(s)
      else sources.push({ ...s, matches: (file) => matches(file) && s.matches(file), ...(i === 0 && schemas) })
    })
    if (!sources.length && schemas) sources.push({ id, kinds: x.kinds, matches: () => false, facts: () => [], ...schemas })
    return { sources, issues }
  }
  if (!entry.invoke) return { sources, issues: [`${entry.pluginName}: o extrator ${x.id} não tem patterns nem código`] }
  const invoke = entry.invoke
  sources.push({
    id,
    kinds: x.kinds,
    matches,
    facts: () => [],
    extract: async (batch, config) => objectsOf(await invoke(batch, undefined, config as Record<string, unknown> | undefined)),
    renameable: x.kinds,
    citation: (f) => kindCitation(f) ?? citeByName(f.kind, f.name),
    ...schemas
  })
  return { sources, issues }
}

let registered: (() => void)[] = []

/**
 * Registra as fontes dos extratores dos plugins ligados no lugar das que estavam (o app chama de novo quando os
 * plugins mudam). Devolve os padrões que não deu para usar.
 */
export function registerPluginExtractors(entries: readonly (Omit<PluginExtractorEntry, 'invoke'> & { invoke?: PluginExtractorEntry['invoke'] })[]): string[] {
  for (const off of registered) off()
  registered = []
  const issues: string[] = []
  for (const e of entries) {
    const built = extractorFactSources(e)
    issues.push(...built.issues)
    for (const s of built.sources) registered.push(registerFactSource(s))
  }
  return issues
}

// ---- Detecção: os extratores oficiais que servem para o repositório ---------------------------------------------

/** Os extratores oficiais (official/<id> do vvpost-plugins), por ecossistema, com os arquivos-marca de cada um. */
export const OFFICIAL_EXTRACTORS: readonly { id: string; title: string; detect: readonly string[] }[] = [
  { id: 'vvpost-extractor-dotnet', title: '.NET', detect: ['*.csproj', '*.sln', '*.slnx', '*.fsproj'] },
  { id: 'vvpost-extractor-node', title: 'Node.js', detect: ['package.json'] },
  { id: 'vvpost-extractor-python', title: 'Python', detect: ['pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'] },
  { id: 'vvpost-extractor-java', title: 'Java', detect: ['pom.xml', 'build.gradle', 'build.gradle.kts'] },
  { id: 'vvpost-extractor-go', title: 'Go', detect: ['go.mod'] },
  { id: 'vvpost-extractor-ruby', title: 'Ruby', detect: ['Gemfile'] },
  { id: 'vvpost-extractor-php', title: 'PHP', detect: ['composer.json'] },
  { id: 'vvpost-extractor-iac', title: 'IaC (Terraform, CloudFormation/SAM, Kubernetes)', detect: ['*.tf', 'template.yaml', 'template.yml', 'serverless.yml', 'Chart.yaml', 'kustomization.yaml'] },
  { id: 'vvpost-extractor-contratos', title: 'Contratos (SQL, Prisma, gRPC, GraphQL, .env.example)', detect: ['*.sql', '*.prisma', '*.proto', '*.graphql', '*.graphqls', '.env.example'] }
]

export interface ExtractorSuggestion {
  id: string
  title: string
  /** O primeiro arquivo do repositório que mostrou o ecossistema. */
  because: string
  command: string
}

/**
 * Os extratores oficiais que servem para o repositório e não estão instalados: pelos arquivos-marca de cada
 * ecossistema e pelo `detect` dos extratores que a pessoa já tem (que conta como instalado).
 */
export function suggestExtractors(files: readonly string[], installed: ReadonlySet<string>): ExtractorSuggestion[] {
  const out: ExtractorSuggestion[] = []
  for (const x of OFFICIAL_EXTRACTORS) {
    if (installed.has(x.id)) continue
    const globs = x.detect.map(fileGlob)
    const hit = files.find((f) => !/(^|\/)(node_modules|bin|obj|vendor|dist)\//.test(f) && globs.some((g) => g.test(f)))
    if (hit) out.push({ id: x.id, title: x.title, because: hit, command: `vvpost plugin install ${x.id}` })
  }
  return out
}
