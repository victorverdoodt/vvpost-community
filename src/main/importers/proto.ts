import type { Connector, Endpoint } from '@vvpost/schemas'
import type { ImportSourceResult } from './bundle'
import { slug, UniqueIds } from './postman'
import { t } from '../i18n'

/**
 * Importador de `.proto` (proto3 e proto2) para o catálogo. Cada `rpc` de cada `service` vira um endpoint do adapter do
 * plugin gRPC (`plugin: { adapter: 'grpc' }`), com o caminho que o gRPC chama por HTTP/2 (`POST /<pacote>.<Serviço>/<Método>`,
 * o mesmo das rotas que o extrator lê do `.proto`), a mensagem de exemplo montada pelos campos da requisição (nomes em
 * camelCase, como o mapeamento JSON do proto3) e o próprio `.proto` no campo do adapter, para a chamada não depender do
 * server reflection. Um `.proto` que importa outro arquivo além dos `google/protobuf` vai sem o texto: os tipos vêm do
 * reflection.
 */

const CONNECTOR_SCHEMA = 'https://vvpost.dev/schemas/v1/connector.json'

export interface ImportTextLike {
  $text: string
}

/** O arquivo é um `.proto` (pela extensão, ou pelo `syntax = "proto3"` no começo). */
export function isProtoText(file: string, data: unknown): data is ImportTextLike {
  if (typeof data !== 'object' || data === null || typeof (data as ImportTextLike).$text !== 'string') return false
  const text = (data as ImportTextLike).$text
  return /\.proto$/i.test(file) || /^\s*(\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*syntax\s*=\s*["']proto[23]["']\s*;/.test(text)
}

export interface Field {
  name: string
  type: string
  repeated: boolean
  map: boolean
}

export interface Message {
  fields: Field[]
  scope: string
}

export interface Rpc {
  name: string
  input: string
  output: string
  clientStream: boolean
  serverStream: boolean
  comment?: string
}

export interface Service {
  name: string
  full: string
  rpcs: Rpc[]
  comment?: string
}

export interface Parsed {
  pkg: string
  imports: string[]
  messages: Map<string, Message>
  enums: Map<string, string[]>
  services: Service[]
}

type Token = { v: string; comment?: string }

/** Identificadores (com pontos), números, textos e pontuação; o comentário logo antes de um token vai junto dele. */
function tokenize(text: string): Token[] {
  const out: Token[] = []
  let comment: string[] = []
  const re = /\/\/([^\n]*)|\/\*([\s\S]*?)\*\/|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_.][\w.]*|-?\d[\w.+-]*)|(\S)/g
  for (const m of text.matchAll(re)) {
    if (m[1] !== undefined || m[2] !== undefined) {
      const c = (m[1] ?? m[2]!.replace(/^\s*\*+ ?/gm, '')).trim()
      if (c) comment.push(c)
      continue
    }
    out.push({ v: m[3] ?? m[4] ?? m[5]!, ...(comment.length && { comment: comment.join(' ') }) })
    comment = []
  }
  return out
}

function parseProto(text: string): Parsed {
  const tokens = tokenize(text)
  const out: Parsed = { pkg: '', imports: [], messages: new Map(), enums: new Map(), services: [] }
  let i = 0
  const peek = () => tokens[i]?.v
  const next = () => tokens[i++]?.v ?? ''
  /** Pula até o `;` do comando ou o fim do bloco `{ ... }` que vier antes. */
  const skipStatement = () => {
    let depth = 0
    while (i < tokens.length) {
      const v = next()
      if (v === '{') depth++
      else if (v === '}') {
        if (--depth <= 0) return
      } else if (v === ';' && depth === 0) return
    }
  }
  const skipBlock = () => {
    let depth = 1
    while (i < tokens.length && depth > 0) {
      const v = next()
      if (v === '{') depth++
      else if (v === '}') depth--
    }
  }
  const full = (scope: string, name: string) => (scope ? `${scope}.${name}` : name)
  const parseEnum = (scope: string) => {
    const name = next()
    if (next() !== '{') return
    const values: string[] = []
    while (i < tokens.length && peek() !== '}') {
      const v = next()
      if (v === 'option' || v === 'reserved') {
        skipStatement()
        continue
      }
      if (peek() === '=') values.push(v)
      skipStatement()
    }
    next()
    out.enums.set(full(scope, name), values)
  }
  const parseMessage = (scope: string) => {
    const name = next()
    const here = full(scope, name)
    if (next() !== '{') return
    const msg: Message = { fields: [], scope: here }
    out.messages.set(here, msg)
    const fieldsUntilClose = (into: Message) => {
      while (i < tokens.length && peek() !== '}') {
        const v = next()
        if (v === 'message') parseMessage(here)
        else if (v === 'enum') parseEnum(here)
        else if (v === 'oneof') {
          next()
          if (next() === '{') fieldsUntilClose(into)
          next()
        } else if (v === 'option' || v === 'reserved' || v === 'extensions' || v === 'extend') skipStatement()
        else if (v === ';') continue
        else if (v === 'map' && peek() === '<') {
          while (i < tokens.length && next() !== '>');
          into.fields.push({ name: next(), type: 'map', repeated: false, map: true })
          skipStatement()
        } else {
          let repeated = false
          let type = v
          if (v === 'repeated' || v === 'optional' || v === 'required') {
            repeated = v === 'repeated'
            type = next()
          }
          if (type === 'group') {
            skipStatement()
            continue
          }
          const fieldName = next()
          if (peek() === '=') into.fields.push({ name: fieldName, type, repeated, map: false })
          skipStatement()
        }
      }
    }
    fieldsUntilClose(msg)
    next()
  }
  const parseService = (scope: string) => {
    const comment = tokens[i - 1]?.comment
    const name = next()
    if (next() !== '{') return
    const svc: Service = { name, full: full(scope, name), rpcs: [], ...(comment && { comment }) }
    while (i < tokens.length && peek() !== '}') {
      const at = tokens[i]
      const v = next()
      if (v !== 'rpc') {
        if (v !== ';') skipStatement()
        continue
      }
      const rpcName = next()
      next() // (
      const clientStream = peek() === 'stream' && (next(), true)
      const input = next()
      next() // )
      next() // returns
      next() // (
      const serverStream = peek() === 'stream' && (next(), true)
      const output = next()
      next() // )
      if (peek() === '{') {
        next()
        skipBlock()
      } else if (peek() === ';') next()
      svc.rpcs.push({ name: rpcName, input, output, clientStream, serverStream, ...(at?.comment && { comment: at.comment }) })
    }
    next()
    out.services.push(svc)
  }
  while (i < tokens.length) {
    const v = next()
    if (v === 'package') {
      out.pkg = next()
      skipStatement()
    } else if (v === 'import') {
      let file = next()
      if (file === 'public' || file === 'weak') file = next()
      out.imports.push(file.slice(1, -1))
      skipStatement()
    } else if (v === 'message') parseMessage(out.pkg)
    else if (v === 'enum') parseEnum(out.pkg)
    else if (v === 'service') parseService(out.pkg)
    else if (v !== ';') skipStatement()
  }
  return out
}

const camel = (name: string) => name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

const WELL_KNOWN: Record<string, unknown> = {
  'google.protobuf.Timestamp': '2024-01-01T00:00:00Z',
  'google.protobuf.Duration': '1s',
  'google.protobuf.Empty': {},
  'google.protobuf.Struct': {},
  'google.protobuf.Value': null,
  'google.protobuf.Any': {},
  'google.protobuf.FieldMask': '',
  'google.protobuf.StringValue': 'texto',
  'google.protobuf.BoolValue': false,
  'google.protobuf.Int32Value': 0,
  'google.protobuf.UInt32Value': 0,
  'google.protobuf.Int64Value': '0',
  'google.protobuf.UInt64Value': '0',
  'google.protobuf.FloatValue': 0,
  'google.protobuf.DoubleValue': 0,
  'google.protobuf.BytesValue': ''
}

/** O nome completo de um tipo citado dentro de `scope`, pela regra de escopo do protobuf (do mais interno para fora). */
function resolveType(p: Parsed, scope: string, type: string): string {
  if (type.startsWith('.')) return type.slice(1)
  const parts = scope ? scope.split('.') : []
  for (let n = parts.length; n >= 0; n--) {
    const candidate = [...parts.slice(0, n), type].join('.')
    if (p.messages.has(candidate) || p.enums.has(candidate)) return candidate
  }
  return type
}

/** Um valor de exemplo para o tipo, no mapeamento JSON do proto3 (int64 em texto, bytes em base64, enum pelo nome). */
function sample(p: Parsed, scope: string, type: string, depth: number, seen: Set<string>): unknown {
  switch (type) {
    case 'string':
      return 'texto'
    case 'bool':
      return false
    case 'bytes':
      return ''
    case 'int64':
    case 'uint64':
    case 'sint64':
    case 'fixed64':
    case 'sfixed64':
      return '0'
    case 'int32':
    case 'uint32':
    case 'sint32':
    case 'fixed32':
    case 'sfixed32':
    case 'double':
    case 'float':
      return 0
  }
  const name = resolveType(p, scope, type)
  if (name in WELL_KNOWN) return WELL_KNOWN[name]
  const values = p.enums.get(name)
  if (values) return values[0] ?? 0
  const msg = p.messages.get(name)
  if (!msg || depth > 5 || seen.has(name)) return {}
  const inner = new Set(seen).add(name)
  return Object.fromEntries(
    msg.fields.map((f) => {
      if (f.map) return [camel(f.name), {}]
      const v = sample(p, msg.scope, f.type, depth + 1, inner)
      return [camel(f.name), f.repeated ? [v] : v]
    })
  )
}

export function convertProto(file: string, text: string): ImportSourceResult {
  let parsed: Parsed
  try {
    parsed = parseProto(text)
  } catch (err) {
    const out: ImportSourceResult = { sources: [], connectors: [], environments: [], flows: [], docs: {}, secrets: [], warnings: [], errors: [] }
    out.errors.push({ file, message: t('.proto ilegível ({message})', { message: (err as Error).message }) })
    return out
  }
  return buildProto(file, parsed, { text })
}

/**
 * Os endpoints do adapter gRPC a partir dos serviços já lidos: do texto do `.proto` (com `text`, que vai no endpoint
 * quando não importa outro arquivo) ou do server reflection (com `url`: o conector sai com o endereço do servidor e o
 * adapter acha os tipos pelo mesmo reflection).
 */
export function buildProto(file: string, parsed: Parsed, from: { text: string } | { url: string; title: string }): ImportSourceResult {
  const out: ImportSourceResult = { sources: [], connectors: [], environments: [], flows: [], docs: {}, secrets: [], warnings: [], errors: [] }
  const text = 'text' in from ? from.text : undefined
  const url = 'url' in from ? from.url : undefined
  const base = file.replace(/\.proto$/i, '')
  const title = 'title' in from ? from.title : parsed.pkg || base
  out.sources.push({ file, kind: 'proto', name: t('{title} (gRPC)', { title }) })
  const rpcs = parsed.services.flatMap((s) => s.rpcs.map((r) => ({ s, r })))
  if (!rpcs.length) {
    out.warnings.push({ source: title, message: url ? t('o servidor não tem serviços com rpc no reflection.') : t('o .proto não tem serviços com rpc.') })
    return out
  }
  const foreign = text === undefined ? [] : parsed.imports.filter((f) => !f.startsWith('google/protobuf/'))
  if (foreign.length) {
    out.warnings.push({
      source: title,
      message: t('o .proto importa {files}: os endpoints vão sem o .proto e os tipos vêm do server reflection. Para não depender dele, cole os arquivos no campo .proto do endpoint.', { files: foreign.join(', ') })
    })
  }
  const ids = new UniqueIds()
  const multiple = parsed.services.length > 1
  const endpoints: Endpoint[] = rpcs.map(({ s, r }) => {
    const message = sample(parsed, parsed.pkg, r.input, 0, new Set())
    const kind = r.clientStream && r.serverStream ? t('streaming bidirecional') : r.clientStream ? t('client streaming') : r.serverStream ? t('server streaming') : ''
    const description = [r.comment, kind && t('Chamada com {kind}.', { kind })].filter(Boolean).join(' ')
    return {
      id: ids.take(slug(multiple ? `${s.name}-${r.name}` : r.name) || 'rpc', '-'),
      name: `${s.name}.${r.name}`,
      ...(description && { description }),
      method: 'POST',
      path: `/${s.full}/${r.name}`,
      plugin: {
        adapter: 'grpc',
        config: { service: s.full, method: r.name, message: r.clientStream ? [message] : message, ...(text !== undefined && !foreign.length && { proto: text }) }
      }
    } as Endpoint
  })
  const description = parsed.services.length === 1 ? parsed.services[0]!.comment : undefined
  out.connectors.push({
    $schema: CONNECTOR_SCHEMA,
    id: slug(title) || 'grpc',
    name: title,
    version: '1.0.0',
    ...(description && { description }),
    config: { baseUrl: url ?? '{{GRPC_URL}}' },
    endpoints
  } as Connector)
  if (!url) out.warnings.push({ source: title, message: t('o .proto não diz o endereço do servidor: a URL base ficou {{GRPC_URL}}; defina GRPC_URL (grpc://host:porta ou grpcs://) no ambiente.') })
  return out
}
