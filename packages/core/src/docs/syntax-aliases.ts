import { pageHeader } from './page-header'

/**
 * A sintaxe da documentação é em inglês: o nome e os argumentos das diretivas, as chaves do cabeçalho da página e
 * os filtros do {{> pages}}. As formas em português das primeiras versões seguem aceitas como alias (a montagem, a
 * cobertura e o lint leem pelo nome em inglês), e o lint `doc-syntax-deprecated` aponta cada uma com a troca pronta
 * (`vvpost lint --fix`, `fix_diagrams` ou o botão do painel Lint).
 *
 *   {{> eventos canais}}            → {{> events channels}}
 *   {{> acesso}}                    → {{> access}}
 *   {{> c4 conteineres}}            → {{> c4 containers}}
 *   {{> pages tipo=requisito provado=não ordem=-data colunas=titulo,id}}
 *                                   → {{> pages type=requirement proven=no sort=-date columns=title,id}}
 *   tipo: requisito / herda: / afeta: / data: / substitui: / exige:
 *                                   → type: requirement / extends: / affects: / date: / supersedes: / requires:
 *
 * Os valores livres (o status de um ADR, o texto de um título) ficam como o autor escreveu.
 */

/** Diretivas com o nome antigo em português. */
export const DIRECTIVE_ALIASES: Readonly<Record<string, string>> = { eventos: 'events', acesso: 'access' }

/** As seções do {{> events}}. */
const EVENTS_ARGS: Readonly<Record<string, string>> = { canais: 'channels', mensagens: 'messages', eventos: 'events' }

/** O nível do {{> c4}}. */
const C4_ARGS: Readonly<Record<string, string>> = {
  contexto: 'context',
  sistema: 'system',
  conteineres: 'containers',
  contêineres: 'containers',
  conteiner: 'container',
  contêiner: 'container',
  componentes: 'components',
  componente: 'component'
}

/** Chaves do cabeçalho da página. */
export const HEADER_KEY_ALIASES: Readonly<Record<string, string>> = {
  tipo: 'type',
  herda: 'extends',
  'herda de': 'extends',
  afeta: 'affects',
  data: 'date',
  substitui: 'supersedes',
  exige: 'requires',
  requisitos: 'requirements'
}

/** Chaves e opções do {{> pages}} (as do cabeçalho e as que não estão nele). */
const PAGES_KEY_ALIASES: Readonly<Record<string, string>> = {
  ...HEADER_KEY_ALIASES,
  ordem: 'sort',
  colunas: 'columns',
  arquivo: 'file',
  titulo: 'title',
  título: 'title',
  provado: 'proven'
}

/** Valores de `type` com o nome em inglês. */
export const TYPE_VALUE_ALIASES: Readonly<Record<string, string>> = {
  requisito: 'requirement',
  decisao: 'adr',
  decisão: 'adr',
  guia: 'guide',
  receita: 'guide',
  explicacao: 'explanation',
  explicação: 'explanation',
  conceito: 'concept',
  modelo: 'template',
  proposta: 'proposal'
}

const YES_NO: Readonly<Record<string, string>> = { sim: 'yes', não: 'no', nao: 'no' }

export interface CanonicalDirective {
  /** O nome em inglês, em minúsculas. */
  kind: string
  /** O argumento com as palavras da sintaxe em inglês (o resto como estava). */
  arg: string
  /** Cada troca feita, `antes → depois`; vazia quando já estava em inglês. */
  renames: string[]
}

const lower = (s: string) => s.trim().toLowerCase()

/** Troca a primeira palavra do argumento quando ela tem nome em inglês. */
function firstWord(arg: string, map: Readonly<Record<string, string>>, renames: string[]): string {
  const m = /^(\S+)([\s\S]*)$/.exec(arg)
  if (!m) return arg
  const to = map[lower(m[1]!)]
  if (!to) return arg
  renames.push(`${m[1]} → ${to}`)
  return `${to}${m[2]}`
}

/** `tipo=requisito|adr ordem=-data colunas=titulo,id provado=não` com as palavras em inglês. */
function pagesArg(arg: string, renames: string[]): string {
  return arg.replace(/(^|\s)([^\s=!]+)(!?=)("[^"]*"|\S*)/g, (all, space: string, rawKey: string, op: string, value: string) => {
    const key = PAGES_KEY_ALIASES[lower(rawKey)]
    if (key) renames.push(`${rawKey}= → ${key}=`)
    const canonical = key ?? lower(rawKey)
    let out = value
    if (canonical === 'sort' || canonical === 'columns') {
      out = value
        .split(',')
        .map((piece) => {
          const desc = piece.startsWith('-') ? '-' : ''
          const name = piece.slice(desc.length)
          const to = PAGES_KEY_ALIASES[lower(name)]
          if (!to || !name) return piece
          renames.push(`${name} → ${to}`)
          return `${desc}${to}`
        })
        .join(',')
    } else if (canonical === 'type' || canonical === 'proven') {
      const map = canonical === 'type' ? TYPE_VALUE_ALIASES : YES_NO
      out = value
        .split('|')
        .map((v) => {
          const to = map[lower(v)]
          if (!to) return v
          renames.push(`${v} → ${to}`)
          return to
        })
        .join('|')
    }
    return key || out !== value ? `${space}${key ?? rawKey}${op}${out}` : all
  })
}

/** A diretiva com a sintaxe em inglês: o que a montagem, a cobertura e o lint leem. */
export function canonicalDirective(rawKind: string, rawArg = ''): CanonicalDirective {
  const renames: string[] = []
  let kind = lower(rawKind)
  if (DIRECTIVE_ALIASES[kind]) {
    renames.push(`${rawKind} → ${DIRECTIVE_ALIASES[kind]}`)
    kind = DIRECTIVE_ALIASES[kind]!
  }
  let arg = rawArg.trim()
  if (kind === 'events') arg = firstWord(arg, EVENTS_ARGS, renames)
  else if (kind === 'c4') arg = firstWord(arg, C4_ARGS, renames)
  else if (kind === 'pages') arg = pagesArg(arg, renames)
  return { kind, arg, renames }
}

/** Uma linha com sintaxe antiga e a mesma linha em inglês. */
export interface DeprecatedSyntax {
  /** A linha, a partir de 1. */
  line: number
  before: string
  after: string
  renames: string[]
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const DIRECTIVE = /\{\{>(\s*)([A-Za-z0-9-]+)([^}]*)\}\}/g
const HEADER_FIELD = /^(\s*)([A-Za-zÀ-ÿ][\wÀ-ÿ -]*?)(\s*:\s*)(.*?)(\s*)$/

/** Os trechos de código inline da linha, como [início, fim). */
function codeSpans(line: string): [number, number][] {
  return [...line.matchAll(/(`+)[\s\S]*?\1/g)].map((m) => [m.index!, m.index! + m[0].length])
}

/**
 * As linhas da página com a sintaxe antiga (diretiva, argumento ou chave do cabeçalho em português), cada uma já
 * reescrita em inglês. Fora dos blocos de código e do código inline, que são exemplo e não montam nada.
 */
export function deprecatedSyntax(text: string): DeprecatedSyntax[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: DeprecatedSyntax[] = []
  const header = pageHeader(text)
  if (header) {
    for (let i = header.start; i < header.end - 1; i++) {
      const line = lines[i]!
      const m = HEADER_FIELD.exec(line)
      if (!m) continue
      const key = HEADER_KEY_ALIASES[lower(m[2]!)]
      const renames: string[] = []
      if (key) renames.push(`${m[2]}: → ${key}:`)
      let value = m[4]!
      if ((key ?? lower(m[2]!)) === 'type') {
        const to = TYPE_VALUE_ALIASES[lower(value)]
        if (to) {
          renames.push(`${value} → ${to}`)
          value = to
        }
      }
      if (renames.length) out.push({ line: i + 1, before: line, after: `${m[1]}${key ?? m[2]}${m[3]}${value}${m[5]}`, renames })
    }
  }
  let fence: string | null = null
  for (let i = header?.end ?? 0; i < lines.length; i++) {
    const line = lines[i]!
    const f = FENCE.exec(line)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      fence = f[1]!
      continue
    }
    if (!line.includes('{{>')) continue
    const code = codeSpans(line)
    const renames: string[] = []
    const after = line.replace(DIRECTIVE, (all, space: string, kind: string, rest: string, at: number) => {
      if (code.some(([a, b]) => at >= a && at < b)) return all
      const c = canonicalDirective(kind, rest)
      if (!c.renames.length) return all
      renames.push(...c.renames)
      const lead = /^\s*/.exec(rest)![0]
      const trail = /\s*$/.exec(rest)![0]
      return `{{>${space}${c.kind}${c.arg ? `${lead || ' '}${c.arg}` : ''}${trail}}}`
    })
    if (renames.length) out.push({ line: i + 1, before: line, after, renames })
  }
  return out
}
