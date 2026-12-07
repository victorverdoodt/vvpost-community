import { chainAfterCall, statementAt } from './statements'

/**
 * ASP.NET API Versioning (Asp.Versioning, antes Microsoft.AspNetCore.Mvc.Versioning): a rota com o segmento
 * `v{version:apiVersion}` atende cada versão que a ação declara, e o caminho que o cliente chama tem a versão concreta
 * (`/api/v1/pedidos`, como o Swagger com `SubstituteApiVersionInUrl`). Sem isso o segmento virava `v{}` e o catálogo
 * (`/api/v1/...`) e o código pareciam APIs diferentes, com tudo em dobro.
 *
 * De onde vem a versão de uma rota, da mais próxima para a mais geral:
 * - Minimal API: `.MapToApiVersion(2.0)` na cadeia da rota; `.HasApiVersion(...)` ou `.WithApiVersionSet(conjunto)` na
 *   rota; o mesmo no grupo (`MapGroup(...).HasApiVersion(1.0)` / `.WithApiVersionSet(versoes)`, herdado pelos subgrupos).
 * - Controller: `[MapToApiVersion("2.0")]` ou `[ApiVersion("2.0")]` na ação; `[ApiVersion("1.0")]` na classe.
 * - Sem nada disso: as versões declaradas no arquivo; sem nenhuma, o `DefaultApiVersion` do arquivo. Sem ele, a rota
 *   sai com o padrão da biblioteca (1.0) e leva o caminho com a marca `API_VERSION_MARK` (`apiVersionPath`): a leitura do
 *   repositório troca a marca pelo `DefaultApiVersion` configurado em outro arquivo (o fato interno `route-mount` com
 *   `apiVersionDefault`, como o prefixo das montagens; facts/read.ts, mountRoutes).
 *
 * Versão por query string ou header (`QueryStringApiVersionReader`, `HeaderApiVersionReader`) não muda o caminho: o
 * mesmo caminho em duas versões continua uma rota só.
 */

const VERSION_PARAM = /\{\w+:apiVersion\}/i

/** No lugar da versão, quando ela depende do `DefaultApiVersion` de outro arquivo (minúsculas: o caminho é normalizado). */
export const API_VERSION_MARK = 'vvpost-api-version-default'

/** O padrão da biblioteca (Asp.Versioning: 1.0) no lugar da marca, enquanto o repositório não diz outro. */
export const defaultVersion = (path: string): string => path.split(API_VERSION_MARK).join('1')

/** O segmento da versão no caminho: `v{version:apiVersion}` → `v1`, uma entrada por versão (sem repetir). Caminho sem o segmento fica como está. */
export function expandApiVersion(path: string, versions: readonly string[]): string[] {
  if (!VERSION_PARAM.test(path) || !versions.length) return [path]
  return [...new Set(versions)].map((v) => path.replace(new RegExp(VERSION_PARAM.source, 'gi'), v))
}

/** Os argumentos separados por vírgula fora de parênteses e textos. */
function splitArgs(args: string): string[] {
  const out: string[] = []
  let depth = 0
  let quote = false
  let start = 0
  for (let i = 0; i < args.length; i++) {
    const c = args[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === '"') quote = false
    } else if (c === '"') quote = true
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && depth === 0) {
      out.push(args.slice(start, i).trim())
      start = i + 1
    }
  }
  out.push(args.slice(start).trim())
  return out.filter(Boolean)
}

/**
 * Como a versão aparece no caminho, dos argumentos de `ApiVersion(...)`, `HasApiVersion(...)` ou `MapToApiVersion(...)`:
 * `"1.0"`, `1.0`, `1, 0` e `new ApiVersion(1, 0)` → `1`; `"2.1"` → `2.1`; `"2.0-beta"` ou `2, 0, "beta"` → `2-beta`;
 * a versão por data (`"2024-01-15"`) fica como está. Uma variável ou constante (sem o valor no texto) dá null.
 */
export function versionLabel(args: string): string | null {
  let a = args.trim()
  const inner = /^new\s+(?:[\w.]+\.)?ApiVersion\s*\(([\s\S]*)\)$/.exec(a)
  if (inner) a = inner[1]!.trim()
  // `Deprecated = true` (propriedade do atributo) não é versão; `status: "rc"` (argumento nomeado) é.
  const parts = splitArgs(a)
    .filter((p) => !/^\w+\s*=(?!=)/.test(p))
    .map((p) => p.replace(/^\w+\s*:\s*/, ''))
  const first = parts.shift()
  if (!first) return null
  let major: string
  let minor: string | undefined
  let status: string | undefined
  const text = /^"([^"]*)"$/.exec(first)?.[1]
  if (text !== undefined) {
    if (/^\d{4}-\d{2}-\d{2}(?:[.-][\w.-]+)?$/.test(text)) return text.toLowerCase()
    const m = /^(\d+)(?:\.(\d+))?(?:-([\w.-]+))?$/.exec(text)
    if (!m) return null
    ;[major, minor, status] = [m[1]!, m[2], m[3]]
  } else {
    const m = /^(\d+)(?:\.(\d+))?[dDfFmM]?$/.exec(first)
    if (!m) return null
    ;[major, minor] = [m[1]!, m[2]]
    if (parts[0] && /^\d+$/.test(parts[0])) minor = parts.shift()
    const s = parts[0] ? /^"([^"]+)"$/.exec(parts[0])?.[1] : undefined
    if (s) status = s
  }
  return `${Number(major)}${minor && Number(minor) ? `.${Number(minor)}` : ''}${status ? `-${status.toLowerCase()}` : ''}`
}

/** Os rótulos das chamadas `re` (que termina no `(`) no trecho, com os parênteses equilibrados. */
function labelsOf(fragment: string, re: RegExp): string[] {
  const out: string[] = []
  for (const m of fragment.matchAll(re)) {
    const open = (m.index ?? 0) + m[0].length - 1
    const rest = chainAfterCall(fragment.slice(open), 0)
    const args = fragment.slice(open + 1, fragment.length - rest.length - 1)
    const label = versionLabel(args)
    if (label && !out.includes(label)) out.push(label)
  }
  return out
}

const HAS = /\bHas(?:Deprecated)?ApiVersion\s*\(/g
const MAP_TO = /\bMapToApiVersion(?:Attribute)?\s*\(/g
// O atributo `[ApiVersion("1.0")]`, não o `new ApiVersion(1, 0)` nem o `[MapToApiVersion]`.
const ATTRIBUTE = /(?<![\w.]|new\s{1,20})ApiVersion(?:Attribute)?\s*\(/g

/** As versões das rotas ASP.NET de um arquivo: o que a rota Minimal API da linha atende e o que vale para o resto. */
export function csharpApiVersions(text: string): {
  /** A rota Minimal API (`x.MapGet(...)`) na linha (contada de 1). */
  minimal(line: number): string[]
  /** A ação de controller, com o bloco de atributos dela e o da classe. */
  mvc(actionAttributes: string, classAttributes: string): string[]
  /** O `DefaultApiVersion` que o arquivo configura (`options.DefaultApiVersion = new ApiVersion(2, 0)`). */
  configured?: string
} {
  const found = /\bDefaultApiVersion\s*=\s*(new\s+(?:[\w.]+\.)?ApiVersion\s*\([^)]*\)|ApiVersion\.Default\b)/.exec(text)
  const configured = found ? (/^ApiVersion\.Default$/.test(found[1]!) ? '1' : versionLabel(found[1]!) ?? undefined) : undefined
  // Sem versão declarada nem configurada aqui: a marca, que a leitura do repositório troca (ou 1, o padrão da biblioteca).
  const implicit = [configured ?? API_VERSION_MARK]
  if (!/ApiVersion/.test(text)) return { minimal: () => implicit, mvc: () => implicit, ...(configured && { configured }) }
  const declared = [...new Set([...labelsOf(text, HAS), ...labelsOf(text, ATTRIBUTE)])]
  const fallback = declared.length ? declared : implicit
  // Os conjuntos: `var versoes = app.NewApiVersionSet().HasApiVersion(1.0)...Build();`
  const sets = new Map<string, string[]>()
  for (const m of text.matchAll(/\b(\w+)\s*=\s*[\w.]+\s*\.\s*NewApiVersionSet\s*\(/g)) sets.set(m[1]!, labelsOf(statementAt(text, m.index ?? 0), HAS))
  // O que uma cadeia declara: HasApiVersion e o conjunto que ela usa (pelo nome ou escrito ali).
  const own = (chain: string) => [...new Set([...labelsOf(chain, HAS), ...[...chain.matchAll(/\bWithApiVersionSet\s*\(\s*(\w+)\s*\)/g)].flatMap((m) => sets.get(m[1]!) ?? [])])]
  const groups = new Map<string, string[]>()
  for (const m of text.matchAll(/\b(\w+)\s*=\s*(\w+)\s*\.\s*MapGroup\s*\(/g)) {
    const stmt = statementAt(text, m.index ?? 0)
    const versions = own(chainAfterCall(stmt, stmt.indexOf('(', stmt.indexOf('MapGroup'))))
    groups.set(m[1]!, versions.length ? versions : (groups.get(m[2]!) ?? []))
  }
  const starts = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1)
  return {
    minimal(line) {
      const from = starts[line - 1] ?? 0
      const call = /\b(\w+)\s*\.\s*Map(?:Get|Post|Put|Patch|Delete|Methods)\s*\(/.exec(text.slice(from, starts[line] ?? text.length))
      if (!call) return fallback
      const stmt = statementAt(text, from + (call.index ?? 0))
      const chain = chainAfterCall(stmt, stmt.indexOf('('))
      const mapped = labelsOf(chain, MAP_TO)
      if (mapped.length) return mapped
      const versions = own(chain)
      if (versions.length) return versions
      const group = groups.get(call[1]!)
      return group?.length ? group : fallback
    },
    mvc(action, cls) {
      const mapped = [...new Set([...labelsOf(action, MAP_TO), ...labelsOf(action, ATTRIBUTE)])]
      if (mapped.length) return mapped
      const versions = labelsOf(cls, ATTRIBUTE)
      return versions.length ? versions : fallback
    },
    ...(configured && { configured })
  }
}
