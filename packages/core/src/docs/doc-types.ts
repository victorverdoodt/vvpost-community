// Sem node:*: a montagem, o lint e o editor resolvem o tipo da página do mesmo jeito.
import { pageHeader } from './page-header'

/**
 * Tipos de documento vindos de plugin (contributes.docTypes): uma página com `type: <id>` no cabeçalho herda a
 * página-base do tipo como se tivesse `extends: plugin:<plugin>/<base>`, com as seções que a base exige (`requires:`
 * no cabeçalho dela). O `extends:` escrito na página vale mais que o do tipo. Quando dois plugins ligados trazem o mesmo
 * id, a página escreve `type: <plugin>/<id>`.
 *
 * Os plugins são do app inteiro: quem tem o gerenciador (o app, a CLI, o MCP) registra de onde os tipos vêm
 * (setPluginDocTypes) e quem monta ou confere uma página chama loadDocTypes antes; o extendsOf lê a última lista, sem
 * esperar. Sem registro (os testes do core, o editor no renderer), não há tipo de plugin e a página fica como está.
 */
export interface PluginDocType {
  pluginId: string
  id: string
  title: string
  description?: string
  /** A página-base: `plugin:<id do plugin>/<caminho na pasta de docFiles>`. */
  base: string
  /** O guia de quem escreve a página, no mesmo formato. */
  guide?: string
  /** As regras do lint do tipo (um ruleset em que `$` é a página), no mesmo formato; ver lint/type-rules.ts. */
  rules?: string
  /**
   * O formato da saída do tipo (capa, página, cabeçalho, rodapé, cores e design), um .json no formato do
   * vvpost.docs.json, no mesmo formato de caminho; ver type-output.ts.
   */
  output?: string
  /** Quantas figuras de cada vista a página precisa ter ({{> figura vista=<vista>}}). */
  figures?: { min?: Record<string, number> }
}

type TypeProvider = () => Promise<readonly PluginDocType[]>

let provider: TypeProvider | null = null
let current: readonly PluginDocType[] = []
let loaded: { at: number; promise: Promise<readonly PluginDocType[]> } | null = null
/** Quanto a lista lida vale antes de perguntar de novo (um build ou um lint inteiro usa a mesma). */
const FRESH_MS = 2000

/** Registra de onde vêm os tipos dos plugins ligados. `null` desliga (e esquece os tipos). */
export function setPluginDocTypes(fn: TypeProvider | null): void {
  provider = fn
  loaded = null
  current = []
}

/** Os tipos de página do VVPost (requirement, adr...): a página com um deles não pergunta pelos plugins. */
const BUILTIN = new Set([
  'requirement', 'requisito', 'adr', 'decisao', 'decisão', 'proposal', 'proposta', 'guide', 'guia', 'receita',
  'explanation', 'explicacao', 'explicação', 'concept', 'conceito', 'template', 'modelo', 'runbook', 'reference',
  'tutorial', 'how-to', 'spec', 'gdd', 'frontend'
])

/**
 * Lê os tipos dos plugins ligados (a mesma leitura por 2 s); a leitura que falha deixa a lista vazia. Com `text`, só
 * pergunta quando a página tem um `type:` que não é do VVPost: montar a documentação sem tipo de plugin não sobe o
 * gerenciador de plugins.
 */
export async function loadDocTypes(text?: string): Promise<readonly PluginDocType[]> {
  if (!provider) return (current = [])
  if (text !== undefined) {
    const value = pageHeader(text)?.fields['type']?.trim().toLowerCase()
    if (!value || BUILTIN.has(value)) return current
  }
  const now = Date.now()
  if (!loaded || now - loaded.at > FRESH_MS) {
    const fn = provider
    loaded = { at: now, promise: fn().catch(() => [] as readonly PluginDocType[]) }
  }
  current = await loaded.promise
  return current
}

/** Os tipos da última leitura (loadDocTypes). */
export const docTypesNow = (): readonly PluginDocType[] => current

/**
 * O tipo de plugin que um valor de `type:` nomeia: `<plugin>/<id>`, ou `<id>` quando um só plugin ligado traz esse id.
 * `ambiguous` lista os plugins quando são vários.
 */
export function resolveDocType(value: string, types: readonly PluginDocType[] = current): { type?: PluginDocType; ambiguous?: string[] } {
  const v = value.trim().toLowerCase()
  if (!v) return {}
  const slash = v.indexOf('/')
  if (slash > 0) {
    const type = types.find((t) => t.pluginId === v.slice(0, slash) && t.id === v.slice(slash + 1))
    return type ? { type } : {}
  }
  const found = types.filter((t) => t.id === v)
  if (found.length === 1) return { type: found[0]! }
  return found.length ? { ambiguous: found.map((t) => t.pluginId).sort() } : {}
}

/** O tipo de plugin da página (pelo `type:` do cabeçalho), com a linha do campo. */
export function pageDocType(text: string, types: readonly PluginDocType[] = current): { type: PluginDocType; line: number } | null {
  const h = pageHeader(text)
  const value = h?.fields['type']
  if (!h || !value) return null
  const { type } = resolveDocType(value, types)
  return type ? { type, line: h.lines['type']! } : null
}

/** As vistas citadas por {{> figura vista=<vista> ...}} no texto, com a contagem. */
export function figureViews(text: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const m of text.matchAll(/\{\{>\s*figura\b([^}]*)\}\}/g)) {
    const view = /(?:^|\s)vista=("[^"]*"|'[^']*'|\S+)/.exec(m[1]!)?.[1]?.replace(/^["']|["']$/g, '')
    if (view) out.set(view, (out.get(view) ?? 0) + 1)
  }
  return out
}
