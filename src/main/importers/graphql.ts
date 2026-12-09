import type { Connector, Endpoint } from '@vvpost/schemas'
import type { ImportSourceResult } from './bundle'
import { slug, UniqueIds } from './postman'
import { t } from '../i18n'

/**
 * Importador de schema GraphQL em SDL (`schema.graphql`, `*.graphqls`, `*.gql`) para o catálogo. Cada campo de
 * `Query` e `Mutation` (com os `extend type`, e os tipos raiz que o `schema { ... }` nomear) vira um endpoint do adapter
 * do plugin GraphQL (`plugin: { adapter: 'graphql' }`), chamado `query produtos` ou `mutation criarPedido`, como o
 * extrator nomeia a operação no código: a operação com uma variável por argumento, a seleção dos campos escalares do
 * retorno e as variáveis de exemplo dos argumentos obrigatórios. `Subscription` fica de fora com aviso (o adapter fala
 * GraphQL sobre HTTP).
 */

const CONNECTOR_SCHEMA = 'https://vvpost.dev/schemas/v1/connector.json'

/** O arquivo é um schema GraphQL em SDL (pela extensão, ou por um `type Query` no texto). */
export function isGraphqlText(file: string, data: unknown): data is { $text: string } {
  if (typeof data !== 'object' || data === null || typeof (data as { $text?: unknown }).$text !== 'string') return false
  return /\.(graphqls?|gql)$/i.test(file) || /(^|\n)\s*(extend\s+)?(type\s+(Query|Mutation)\b|schema\s*\{)/.test((data as { $text: string }).$text)
}

interface TypeRef {
  name: string
  list: boolean
  /** O texto do tipo como o SDL escreve, ex.: [ID!]! */
  literal: string
  required: boolean
}

interface Arg {
  name: string
  type: TypeRef
  default?: string
}

interface Field {
  name: string
  args: Arg[]
  type: TypeRef
  description?: string
}

interface TypeDef {
  kind: 'type' | 'interface' | 'input' | 'enum' | 'union' | 'scalar'
  fields: Field[]
  values: string[]
}

const SCALARS: Record<string, unknown> = { String: 'texto', ID: '1', Int: 0, Float: 0, Boolean: false }

function tokenize(text: string): { v: string; desc?: string }[] {
  const out: { v: string; desc?: string }[] = []
  let desc: string | undefined
  const re = /#[^\n]*|("""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*")|(\.\.\.|[A-Za-z_][\w]*|-?\d[\w.+-]*|\S)/g
  for (const m of text.matchAll(re)) {
    if (m[1] !== undefined) {
      desc = (m[1].startsWith('"""') ? m[1].slice(3, -3) : JSON.parse(m[1]) as string).replace(/\s+/g, ' ').trim()
      continue
    }
    if (m[2] === undefined) continue
    out.push({ v: m[2], ...(desc && { desc }) })
    desc = undefined
  }
  return out
}

function parseSdl(text: string): { types: Map<string, TypeDef>; roots: Record<'query' | 'mutation' | 'subscription', string> } {
  const tokens = tokenize(text)
  const types = new Map<string, TypeDef>()
  const roots = { query: 'Query', mutation: 'Mutation', subscription: 'Subscription' }
  let i = 0
  const peek = () => tokens[i]?.v
  const next = () => tokens[i++]?.v ?? ''
  const typeDef = (name: string, kind: TypeDef['kind']): TypeDef => {
    let d = types.get(name)
    if (!d) types.set(name, (d = { kind, fields: [], values: [] }))
    return d
  }
  /** Pula uma diretiva (`@deprecated(reason: "...")`) ou um valor (lista, objeto) com os parênteses e chaves. */
  const skipBalanced = (open: string, close: string) => {
    let depth = 0
    do {
      const v = next()
      if (v === open) depth++
      else if (v === close) depth--
    } while (i < tokens.length && depth > 0)
  }
  const skipDirectives = () => {
    while (peek() === '@') {
      next()
      next()
      if (peek() === '(') skipBalanced('(', ')')
    }
  }
  const parseType = (): TypeRef => {
    let literal = ''
    let list = false
    let name = ''
    if (peek() === '[') {
      list = true
      next()
      const inner = parseType()
      name = inner.name
      literal = `[${inner.literal}]`
      next() // ]
    } else {
      name = next()
      literal = name
    }
    let required = false
    if (peek() === '!') {
      next()
      required = true
      literal += '!'
    }
    return { name, list, literal, required }
  }
  const parseValue = (): string => {
    const start = i
    if (peek() === '[') skipBalanced('[', ']')
    else if (peek() === '{') skipBalanced('{', '}')
    else next()
    return tokens.slice(start, i).map((x) => x.v).join(' ')
  }
  const parseArgs = (): Arg[] => {
    const args: Arg[] = []
    next() // (
    while (i < tokens.length && peek() !== ')') {
      const name = next()
      next() // :
      const type = parseType()
      let def: string | undefined
      if (peek() === '=') {
        next()
        def = parseValue()
      }
      skipDirectives()
      if (peek() === ',') next()
      args.push({ name, type, ...(def !== undefined && { default: def }) })
    }
    next() // )
    return args
  }
  const parseFields = (def: TypeDef, input: boolean) => {
    next() // {
    while (i < tokens.length && peek() !== '}') {
      const desc = tokens[i]?.desc
      const name = next()
      const args = peek() === '(' ? parseArgs() : []
      next() // :
      const type = parseType()
      if (input && peek() === '=') {
        next()
        parseValue()
      }
      skipDirectives()
      if (peek() === ',') next()
      def.fields.push({ name, args, type, ...(desc && { description: desc }) })
    }
    next() // }
  }
  while (i < tokens.length) {
    let v = next()
    if (v === 'extend') v = next()
    if (v === 'schema') {
      skipDirectives()
      next() // {
      while (i < tokens.length && peek() !== '}') {
        const op = next() as keyof typeof roots
        next() // :
        const name = next()
        if (op in roots) roots[op] = name
      }
      next()
    } else if (v === 'type' || v === 'interface' || v === 'input') {
      const def = typeDef(next(), v)
      while (i < tokens.length && peek() !== '{' && !['type', 'interface', 'input', 'enum', 'union', 'scalar', 'schema', 'extend', 'directive'].includes(peek() ?? '')) {
        if (peek() === '@') skipDirectives()
        else next() // implements A & B
      }
      if (peek() === '{') parseFields(def, v === 'input')
    } else if (v === 'enum') {
      const def = typeDef(next(), 'enum')
      skipDirectives()
      if (peek() !== '{') continue
      next()
      while (i < tokens.length && peek() !== '}') {
        def.values.push(next())
        skipDirectives()
      }
      next()
    } else if (v === 'union') {
      typeDef(next(), 'union')
      skipDirectives()
      if (peek() === '=') {
        next()
        while (i < tokens.length && (peek() === '|' || /^[A-Za-z_]/.test(peek() ?? '')) && !['type', 'interface', 'input', 'enum', 'union', 'scalar', 'schema', 'extend', 'directive'].includes(peek() ?? '')) next()
      }
    } else if (v === 'scalar') {
      typeDef(next(), 'scalar')
      skipDirectives()
    } else if (v === 'directive') {
      // directive @nome(args) repeatable on A | B
      next()
      next()
      if (peek() === '(') skipBalanced('(', ')')
      while (i < tokens.length && !['type', 'interface', 'input', 'enum', 'union', 'scalar', 'schema', 'extend', 'directive'].includes(peek() ?? '')) next()
    }
  }
  return { types, roots }
}

/** Valor de exemplo de um tipo de entrada: o escalar pelo nome, o primeiro valor do enum, os campos obrigatórios do input. */
function sampleInput(types: Map<string, TypeDef>, ref: TypeRef, depth = 0): unknown {
  let value: unknown
  const def = types.get(ref.name)
  if (ref.name in SCALARS) value = SCALARS[ref.name]
  else if (def?.kind === 'enum') value = def.values[0] ?? null
  else if (def?.kind === 'input' && depth < 4) {
    value = Object.fromEntries(def.fields.filter((f) => f.type.required).map((f) => [f.name, sampleInput(types, f.type, depth + 1)]))
  } else value = def?.kind === 'input' ? {} : 'texto'
  return ref.list ? [value] : value
}

/** A seleção do retorno: os campos escalares e enums (sem argumentos obrigatórios); sem nenhum, o __typename. */
function selection(types: Map<string, TypeDef>, ref: TypeRef, indent: string): string {
  const def = types.get(ref.name)
  if (!def || (def.kind !== 'type' && def.kind !== 'interface' && def.kind !== 'union')) return ''
  const leaves = def.kind === 'union' ? [] : def.fields.filter((f) => !f.args.some((a) => a.type.required) && (f.type.name in SCALARS || ['enum', 'scalar'].includes(types.get(f.type.name)?.kind ?? '')))
  const names = leaves.length ? leaves.map((f) => f.name) : ['__typename']
  return ` {\n${names.map((n) => `${indent}  ${n}`).join('\n')}\n${indent}}`
}

type Parsed = ReturnType<typeof parseSdl>

/** A consulta de introspecção que o import manda ao servidor (os tipos com campos, argumentos e valores de enum). */
export const INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind name description
      fields(includeDeprecated: true) { name description args { name type { ...Ref } defaultValue } type { ...Ref } }
      inputFields { name type { ...Ref } defaultValue }
      enumValues(includeDeprecated: true) { name }
    }
  }
}
fragment Ref on __Type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } } }
`

interface IntroRef {
  kind?: string
  name?: string | null
  ofType?: IntroRef | null
}

interface IntroInput {
  name?: string
  type?: IntroRef
  defaultValue?: string | null
}

interface IntroType {
  kind?: string
  name?: string
  description?: string | null
  fields?: (IntroInput & { description?: string | null; args?: IntroInput[] })[] | null
  inputFields?: IntroInput[] | null
  enumValues?: { name?: string }[] | null
}

interface IntroSchema {
  queryType?: { name?: string } | null
  mutationType?: { name?: string } | null
  subscriptionType?: { name?: string } | null
  types?: IntroType[]
}

function introSchema(data: unknown): IntroSchema | undefined {
  if (typeof data !== 'object' || data === null) return undefined
  const d = data as { __schema?: unknown; data?: { __schema?: unknown } }
  const s = d.__schema ?? d.data?.__schema
  return typeof s === 'object' && s !== null && Array.isArray((s as IntroSchema).types) ? (s as IntroSchema) : undefined
}

/** O JSON é o resultado de uma introspecção GraphQL (`{ data: { __schema } }` ou `{ __schema }`). */
export function isGraphqlIntrospection(data: unknown): boolean {
  return !!introSchema(data)
}

/** O tipo da introspecção (NON_NULL e LIST aninhados) no formato do SDL. */
function refOf(ref: IntroRef | undefined | null): TypeRef {
  if (!ref) return { name: 'String', list: false, literal: 'String', required: false }
  if (ref.kind === 'NON_NULL') {
    const inner = refOf(ref.ofType)
    return { ...inner, literal: `${inner.literal}!`, required: true }
  }
  if (ref.kind === 'LIST') {
    const inner = refOf(ref.ofType)
    return { name: inner.name, list: true, literal: `[${inner.literal}]`, required: false }
  }
  const name = ref.name ?? 'String'
  return { name, list: false, literal: name, required: false }
}

const INTRO_KINDS: Record<string, TypeDef['kind']> = { OBJECT: 'type', INTERFACE: 'interface', INPUT_OBJECT: 'input', ENUM: 'enum', UNION: 'union', SCALAR: 'scalar' }

function fromIntrospection(schema: IntroSchema): Parsed {
  const types = new Map<string, TypeDef>()
  for (const ty of schema.types ?? []) {
    const kind = INTRO_KINDS[ty.kind ?? '']
    if (!kind || !ty.name || ty.name.startsWith('__')) continue
    const arg = (a: IntroInput): Arg => ({ name: a.name ?? '', type: refOf(a.type), ...(a.defaultValue != null && { default: a.defaultValue }) })
    const fields: Field[] =
      kind === 'input'
        ? (ty.inputFields ?? []).map((f) => ({ name: f.name ?? '', args: [], type: refOf(f.type) }))
        : (ty.fields ?? []).map((f) => ({ name: f.name ?? '', args: (f.args ?? []).map(arg), type: refOf(f.type), ...(f.description && { description: f.description.replace(/\s+/g, ' ').trim() }) }))
    types.set(ty.name, { kind, fields: fields.filter((f) => f.name), values: (ty.enumValues ?? []).flatMap((v) => (v.name ? [v.name] : [])) })
  }
  return {
    types,
    roots: { query: schema.queryType?.name ?? 'Query', mutation: schema.mutationType?.name ?? 'Mutation', subscription: schema.subscriptionType?.name ?? 'Subscription' }
  }
}

/**
 * O resultado de uma introspecção (o JSON salvo, ou o que o servidor respondeu ao `vvpost import <url>`) vira os
 * mesmos endpoints do SDL. Com `url` (a introspecção ao vivo), o conector já sai com a origem do servidor e o caminho.
 */
export function convertGraphqlIntrospection(file: string, data: unknown): ImportSourceResult {
  const schema = introSchema(data)
  const marked = (data as { $url?: unknown }).$url
  const url = typeof marked === 'string' && /^https?:\/\//i.test(marked) ? marked : undefined
  if (!schema) {
    const out = emptyResult()
    out.errors.push({ file, message: t('schema GraphQL ilegível ({message})', { message: t('sem __schema') }) })
    return out
  }
  return buildGraphql(file, fromIntrospection(schema), url)
}

function emptyResult(): ImportSourceResult {
  return { sources: [], connectors: [], environments: [], flows: [], docs: {}, secrets: [], warnings: [], errors: [] }
}

export function convertGraphql(file: string, text: string): ImportSourceResult {
  let parsed: Parsed
  try {
    parsed = parseSdl(text)
  } catch (err) {
    const out = emptyResult()
    out.errors.push({ file, message: t('schema GraphQL ilegível ({message})', { message: (err as Error).message }) })
    return out
  }
  return buildGraphql(file, parsed)
}

function buildGraphql(file: string, parsed: Parsed, url?: string): ImportSourceResult {
  const out = emptyResult()
  const live = url ? new URL(url) : undefined
  const path = live ? live.pathname || '/graphql' : '/graphql'
  const title = live ? live.host : file.replace(/\.(graphqls?|gql|json)$/i, '').replace(/^.*[\\/]/, '')
  out.sources.push({ file, kind: 'graphql', name: t('{title} (GraphQL)', { title }) })
  const { types, roots } = parsed
  const ids = new UniqueIds()
  const endpoints: Endpoint[] = []
  for (const op of ['query', 'mutation'] as const) {
    for (const f of types.get(roots[op])?.fields ?? []) {
      const vars = f.args.map((a) => `$${a.name}: ${a.type.literal}${a.default !== undefined ? ` = ${a.default}` : ''}`)
      const call = f.args.length ? `(${f.args.map((a) => `${a.name}: $${a.name}`).join(', ')})` : ''
      const query = `${op} ${f.name}${vars.length ? `(${vars.join(', ')})` : ''} {\n  ${f.name}${call}${selection(types, f.type, '  ')}\n}\n`
      const variables = Object.fromEntries(f.args.filter((a) => a.type.required && a.default === undefined).map((a) => [a.name, sampleInput(types, a.type)]))
      endpoints.push({
        id: ids.take(slug(`${op}-${f.name}`) || op, '-'),
        name: `${op} ${f.name}`,
        ...(f.description && { description: f.description }),
        method: 'POST',
        path,
        plugin: {
          adapter: 'graphql',
          config: { url: path, query, operationName: f.name, ...(Object.keys(variables).length && { variables }) }
        }
      } as Endpoint)
    }
  }
  const subscriptions = types.get(roots.subscription)?.fields.length ?? 0
  if (subscriptions) {
    out.warnings.push({ source: title, message: t('{count} subscription(s) ficaram de fora: o adapter GraphQL do VVPost fala só query e mutation sobre HTTP.', { count: subscriptions }) })
  }
  if (!endpoints.length) {
    if (!subscriptions) out.warnings.push({ source: title, message: t('o schema não tem campos em Query nem em Mutation.') })
    return out
  }
  out.connectors.push({
    $schema: CONNECTOR_SCHEMA,
    id: slug(title) || 'graphql',
    name: title,
    version: '1.0.0',
    config: { baseUrl: live ? live.origin : '{{GRAPHQL_URL}}' },
    endpoints
  } as Connector)
  if (!live) out.warnings.push({ source: title, message: t('o schema não diz o endereço da API: a URL base ficou {{GRAPHQL_URL}}; defina GRAPHQL_URL no ambiente (o endpoint chama /graphql nela).') })
  return out
}
