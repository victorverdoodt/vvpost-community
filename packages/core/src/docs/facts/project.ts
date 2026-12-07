// Sem node:*: o sync pelo diff, o lint e o app montam as fontes do projeto do mesmo jeito, a partir do vvpost.docs.json.
import type { BackendFact, FactSource } from '../backend-facts'
import { citeByName, CODE, esc, kindCitation, lineOf } from './shared'
import { compileMarkers, type AccessMarker } from './access'

/** Um padrão caseiro do projeto (`.ExigePaciente(Secao.X)`), declarado em `facts.patterns` do vvpost.docs.json. */
export interface ProjectFactPattern {
  kind: string
  regex: string
  /** O grupo com o nome: número ou nome do grupo. Padrão: 1, ou o casamento inteiro sem grupo. */
  name?: number | string
  /** Texto fixo, com $1 ou $<nome> para os grupos. */
  detail?: string
  /** Os atributos do objeto no contrato do backend, com $1 ou $<nome> em cada texto (`{ "table": "$1" }`). */
  attributes?: Record<string, string>
  /** As ligações com outros objetos, com os grupos na citação (`{ "rel": "table", "to": "table:$2" }`). */
  links?: { rel: string; to: string }[]
  files?: string | string[]
  flags?: string
}

/** Um fato das fontes embutidas que não é do projeto, em `facts.exclude`. */
export interface ProjectFactExclusion {
  kind?: string
  /** Expressão que casa com o nome inteiro. */
  name?: string
  files?: string | string[]
}

export interface ProjectFactsConfig {
  patterns?: ProjectFactPattern[]
  exclude?: ProjectFactExclusion[]
  /** Marcadores de acesso do projeto (`.ExigePaciente(Secao.X)` exige `secao:X`), para o {{> access}} e o lint. */
  access?: AccessMarker[]
  /** Papel → as exigências que ele satisfaz (`permission:equipe.*`, `secao:*`), as colunas da matriz do {{> access}}. */
  roles?: Record<string, string[]>
}

export interface ProjectFactSources {
  /** As fontes com as do projeto no fim e as exclusões aplicadas em todas. */
  sources: FactSource[]
  /** Os tipos que só o projeto declara (`flag`, `secao`), citáveis como os embutidos. */
  kinds: string[]
  /** Padrão ou exclusão que não deu para usar (expressão inválida), com o motivo. */
  issues: string[]
  /** Os marcadores de acesso e os papéis do projeto (facts.access e facts.roles). */
  access?: AccessMarker[]
  roles?: Record<string, string[]>
}

const KIND = /^[a-z][a-z0-9-]{0,39}$/

/**
 * Glob de arquivo relativo à raiz do repositório (`*`, `**`, `?`, `{a,b}`). Sem barra, vale o nome do arquivo em
 * qualquer pasta (`*.cs`).
 */
export function fileGlob(glob: string): RegExp {
  let g = glob.trim().replace(/^\.\//, '')
  if (g.endsWith('/')) g += '**'
  const anywhere = !g.includes('/')
  let re = ''
  for (let i = 0; i < g.length; i++) {
    const c = g[i]!
    if (c === '*' && g[i + 1] === '*') {
      if (g[i + 2] === '/') {
        re += '(?:.*/)?'
        i += 2
      } else {
        re += '.*'
        i++
      }
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else if (c === '{' && g.indexOf('}', i) > i) {
      const end = g.indexOf('}', i)
      re += `(?:${g.slice(i + 1, end).split(',').map((p) => esc(p).replace(/\\\*/g, '[^/]*')).join('|')})`
      i = end
    } else re += esc(c)
  }
  return new RegExp(`^${anywhere ? '(?:.*/)?' : ''}${re}$`, 'i')
}

const globs = (files: string | string[] | undefined): RegExp[] => (files === undefined ? [] : (Array.isArray(files) ? files : [files]).map(fileGlob))

/** Um hash curto e estável do texto (o id da fonte muda quando o padrão muda, e o cache dos arquivos com ele). */
function hash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** O nome do grupo pedido: número, nome, ou o primeiro grupo (o casamento inteiro sem grupo). */
function groupOf(m: RegExpExecArray, name: number | string | undefined): string | undefined {
  if (typeof name === 'number') return m[name]
  if (typeof name === 'string') return /^\d+$/.test(name) ? m[Number(name)] : m.groups?.[name]
  return m.length > 1 ? m[1] : m[0]
}

function detailOf(m: RegExpExecArray, template: string | undefined): string | undefined {
  if (!template) return undefined
  const out = template.replace(/\$(\d+)|\$<(\w+)>/g, (_, n: string | undefined, g: string | undefined) => (n !== undefined ? (m[Number(n)] ?? '') : (m.groups?.[g!] ?? ''))).trim()
  return out || undefined
}

/**
 * A fonte de um padrão (o `facts.patterns` do projeto ou os `patterns` de um extrator de plugin), ou o motivo de não
 * dar para usar. `where` nomeia o padrão no motivo e no id da fonte.
 */
export function patternSource(p: ProjectFactPattern, index: number, where = 'facts.patterns', idPrefix = 'project'): FactSource | string {
  if (!KIND.test(p.kind ?? '')) return `${where}[${index}]: tipo "${p.kind}" inválido (minúsculas, números e hífen)`
  let re: RegExp
  try {
    re = new RegExp(p.regex, `g${(p.flags ?? '').replace(/[^imsu]/g, '')}`)
  } catch (err) {
    return `${where}[${index}]: expressão inválida (${(err as Error).message})`
  }
  const files = globs(p.files)
  const kind = p.kind
  return {
    id: `${idPrefix}:${index}:${hash(JSON.stringify(p))}`,
    kinds: [kind],
    matches: (file) => (files.length ? files.some((g) => g.test(file)) : CODE.test(file)),
    facts(file, text) {
      const out: BackendFact[] = []
      const seen = new Set<string>()
      re.lastIndex = 0
      for (const m of text.matchAll(re)) {
        // Uma expressão que casa com o vazio não avança: um fato vazio não é fato.
        const name = groupOf(m as RegExpExecArray, p.name)?.trim()
        if (!name || seen.has(name)) continue
        seen.add(name)
        const detail = detailOf(m as RegExpExecArray, p.detail)
        const attributes = p.attributes && Object.fromEntries(Object.entries(p.attributes).map(([k, v]) => [k, detailOf(m as RegExpExecArray, v)]).filter(([, v]) => v !== undefined))
        const links = p.links?.map((l) => ({ rel: l.rel, to: detailOf(m as RegExpExecArray, l.to) ?? '' })).filter((l) => /^[a-z][a-z0-9-]*:\S+$/.test(l.to))
        out.push({ kind, name, file, line: lineOf(text, m.index ?? 0), ...(detail && { detail }), ...(attributes && Object.keys(attributes).length && { attributes }), ...(links?.length && { links }) })
      }
      return out
    },
    renameable: [kind],
    citation: (f) => kindCitation(f) ?? citeByName(f.kind, f.name)
  }
}

/**
 * As fontes de fatos de um projeto: as embutidas (e as dos plugins) mais os padrões de `facts.patterns`, todas sem o
 * que `facts.exclude` tira. Sem configuração, as mesmas fontes de antes.
 */
export function projectFactSources(config: ProjectFactsConfig | undefined, base: readonly FactSource[]): ProjectFactSources {
  const issues: string[] = []
  const own: FactSource[] = []
  for (const [i, p] of (config?.patterns ?? []).entries()) {
    const s = patternSource(p, i)
    if (typeof s === 'string') issues.push(s)
    else own.push(s)
  }
  const rules: { kind?: string; name?: RegExp; files: RegExp[] }[] = []
  for (const [i, x] of (config?.exclude ?? []).entries()) {
    try {
      rules.push({ ...(x.kind && { kind: x.kind }), ...(x.name && { name: new RegExp(`^(?:${x.name})$`) }), files: globs(x.files) })
    } catch (err) {
      issues.push(`facts.exclude[${i}]: expressão inválida (${(err as Error).message})`)
    }
  }
  compileMarkers(config?.access, issues)
  const access = { ...(config?.access?.length && { access: config.access }), ...(config?.roles && { roles: config.roles }) }
  const builtinKinds = new Set(base.flatMap((s) => s.kinds))
  const kinds = [...new Set(own.flatMap((s) => s.kinds))].filter((k) => !builtinKinds.has(k))
  const all = [...base, ...own]
  if (!rules.length) return { sources: all, kinds, issues, ...access }
  const excluded = (f: BackendFact) =>
    rules.some((r) => (!r.kind || r.kind === f.kind) && (!r.name || r.name.test(f.name) || (!!f.id && r.name.test(f.id))) && (!r.files.length || r.files.some((g) => g.test(f.file))))
  const tag = hash(JSON.stringify(config?.exclude))
  return {
    sources: all.map((s) => {
      const extract = s.extract
      return {
        ...s,
        id: `${s.id}~${tag}`,
        facts: (file: string, text: string) => s.facts(file, text).filter((f) => !excluded(f)),
        // O extrator de plugin (o núcleo não tem extrator) devolve os fatos por lote: a exclusão vale para eles também.
        ...(extract && { extract: async (...args: Parameters<typeof extract>) => (await extract(...args)).filter((f) => !excluded(f)) })
      }
    }),
    kinds,
    issues,
    ...access
  }
}
