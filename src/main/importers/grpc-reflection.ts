import { connect, constants, type ClientHttp2Session } from 'node:http2'
import type { ImportSourceResult } from './bundle'
import { buildProto, type Message, type Parsed, type Service } from './proto'
import { t } from '../i18n'

/**
 * Import de gRPC pelo server reflection: `vvpost import grpc://host:porta` (ou `grpcs://`) pergunta ao servidor os
 * serviços (`ListServices`) e o arquivo de cada um (`FileContainingSymbol`, com as dependências), lê os
 * `FileDescriptorProto` que ele devolve e monta os mesmos endpoints do import do `.proto`, com o endereço do servidor no
 * conector. Fala o `grpc.reflection.v1` e, se o servidor não o tem, o `v1alpha`. O protobuf é lido à mão: só os campos
 * dos descritores que o catálogo usa.
 */

const TIMEOUT_MS = 15_000
const REFLECTION_SERVICES = ['grpc.reflection.v1.ServerReflection', 'grpc.reflection.v1alpha.ServerReflection']

export const isGrpcUrl = (location: string): boolean => /^grpcs?:\/\/[^/\s]+/i.test(location)

/** O que o import guarda do reflection: o endereço e os descritores (base64), para o conversor. */
export interface GrpcReflectionData {
  $grpcReflection: { url: string; services: string[]; files: string[] }
}

export function isGrpcReflection(data: unknown): data is GrpcReflectionData {
  const r = (data as GrpcReflectionData | null)?.$grpcReflection
  return typeof r === 'object' && r !== null && typeof r.url === 'string' && Array.isArray(r.files) && Array.isArray(r.services)
}

// ---------------------------------------------------------------------------------------------------------------------
// Protobuf (wire format): varint, length-delimited e os tamanhos fixos, o bastante para ler e escrever as mensagens.

type Wire = { field: number; type: number; value: bigint | Uint8Array }

function* readFields(buf: Uint8Array): Generator<Wire> {
  let i = 0
  const varint = (): bigint => {
    let result = 0n
    let shift = 0n
    for (;;) {
      if (i >= buf.length) throw new Error('varint truncado') // i18n-ignore
      const b = buf[i++]!
      result |= BigInt(b & 0x7f) << shift
      if (!(b & 0x80)) return result
      shift += 7n
    }
  }
  while (i < buf.length) {
    const key = Number(varint())
    const field = key >>> 3
    const type = key & 7
    if (type === 0) yield { field, type, value: varint() }
    else if (type === 2) {
      const len = Number(varint())
      if (i + len > buf.length) throw new Error('campo truncado') // i18n-ignore
      yield { field, type, value: buf.subarray(i, i + len) }
      i += len
    } else if (type === 1) i += 8
    else if (type === 5) i += 4
    else throw new Error(`tipo de campo ${type} não suportado`) // i18n-ignore
  }
}

const text = (v: Wire['value']): string => (v instanceof Uint8Array ? new TextDecoder().decode(v) : '')
const bytes = (v: Wire['value']): Uint8Array => (v instanceof Uint8Array ? v : new Uint8Array())
const num = (v: Wire['value']): number => (typeof v === 'bigint' ? Number(v) : 0)

function varintBytes(n: number): number[] {
  const out: number[] = []
  let v = n >>> 0
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80)
    v >>>= 7
  }
  out.push(v)
  return out
}

/** Um campo length-delimited (texto ou bytes). */
export function encodeField(field: number, value: string | Uint8Array): Uint8Array {
  const data = typeof value === 'string' ? new TextEncoder().encode(value) : value
  return Uint8Array.from([...varintBytes((field << 3) | 2), ...varintBytes(data.length), ...data])
}

/** A moldura do gRPC: 1 byte de compressão (0), 4 bytes do tamanho e a mensagem. */
export function grpcFrame(message: Uint8Array): Uint8Array {
  const out = new Uint8Array(5 + message.length)
  new DataView(out.buffer).setUint32(1, message.length)
  out.set(message, 5)
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// Descritores: FileDescriptorProto e o que há dentro dele.

const SCALARS: Record<number, string> = {
  1: 'double',
  2: 'float',
  3: 'int64',
  4: 'uint64',
  5: 'int32',
  6: 'fixed64',
  7: 'fixed32',
  8: 'bool',
  9: 'string',
  12: 'bytes',
  13: 'uint32',
  15: 'sfixed32',
  16: 'sfixed64',
  17: 'sint32',
  18: 'sint64'
}

interface FileDesc {
  name: string
  pkg: string
  dependencies: string[]
}

function readMessage(buf: Uint8Array, scope: string, into: Parsed, maps: Set<string>): void {
  let name = ''
  const fields: { name: string; type: string; repeated: boolean }[] = []
  const nested: Uint8Array[] = []
  const enums: Uint8Array[] = []
  let mapEntry = false
  for (const f of readFields(buf)) {
    if (f.field === 1) name = text(f.value)
    else if (f.field === 2) {
      let fname = ''
      let type = 9
      let typeName = ''
      let repeated = false
      for (const x of readFields(bytes(f.value))) {
        if (x.field === 1) fname = text(x.value)
        else if (x.field === 4) repeated = num(x.value) === 3
        else if (x.field === 5) type = num(x.value)
        else if (x.field === 6) typeName = text(x.value)
      }
      fields.push({ name: fname, type: typeName || SCALARS[type] || 'string', repeated })
    } else if (f.field === 3) nested.push(bytes(f.value))
    else if (f.field === 4) enums.push(bytes(f.value))
    else if (f.field === 7) {
      for (const x of readFields(bytes(f.value))) if (x.field === 7 && num(x.value)) mapEntry = true
    }
  }
  const full = scope ? `${scope}.${name}` : name
  if (mapEntry) maps.add(full)
  for (const e of enums) readEnum(e, full, into)
  for (const n of nested) readMessage(n, full, into, maps)
  const msg: Message = { scope: full, fields: fields.map((f) => ({ name: f.name, type: f.type, repeated: f.repeated, map: false })) }
  into.messages.set(full, msg)
}

function readEnum(buf: Uint8Array, scope: string, into: Parsed): void {
  let name = ''
  const values: string[] = []
  for (const f of readFields(buf)) {
    if (f.field === 1) name = text(f.value)
    else if (f.field === 2) for (const x of readFields(bytes(f.value))) if (x.field === 1) values.push(text(x.value))
  }
  into.enums.set(scope ? `${scope}.${name}` : name, values)
}

function readService(buf: Uint8Array, pkg: string): Service {
  let name = ''
  const rpcs: Service['rpcs'] = []
  for (const f of readFields(buf)) {
    if (f.field === 1) name = text(f.value)
    else if (f.field === 2) {
      const r = { name: '', input: '', output: '', clientStream: false, serverStream: false }
      for (const x of readFields(bytes(f.value))) {
        if (x.field === 1) r.name = text(x.value)
        else if (x.field === 2) r.input = text(x.value)
        else if (x.field === 3) r.output = text(x.value)
        else if (x.field === 5) r.clientStream = !!num(x.value)
        else if (x.field === 6) r.serverStream = !!num(x.value)
      }
      rpcs.push(r)
    }
  }
  return { name, full: pkg ? `${pkg}.${name}` : name, rpcs }
}

function readFile(buf: Uint8Array, into: Parsed, maps: Set<string>, services: Set<string>): FileDesc {
  const desc: FileDesc = { name: '', pkg: '', dependencies: [] }
  const messages: Uint8Array[] = []
  const enums: Uint8Array[] = []
  const svcs: Uint8Array[] = []
  for (const f of readFields(buf)) {
    if (f.field === 1) desc.name = text(f.value)
    else if (f.field === 2) desc.pkg = text(f.value)
    else if (f.field === 3) desc.dependencies.push(text(f.value))
    else if (f.field === 4) messages.push(bytes(f.value))
    else if (f.field === 5) enums.push(bytes(f.value))
    else if (f.field === 6) svcs.push(bytes(f.value))
  }
  for (const m of messages) readMessage(m, desc.pkg, into, maps)
  for (const e of enums) readEnum(e, desc.pkg, into)
  for (const s of svcs) {
    const svc = readService(s, desc.pkg)
    if (services.has(svc.full) && !into.services.some((x) => x.full === svc.full)) into.services.push(svc)
  }
  return desc
}

/** Os descritores viram o mesmo modelo do `.proto` lido: mensagens e enums pelo nome completo, e os serviços listados. */
export function parseDescriptors(files: Uint8Array[], services: string[]): Parsed {
  const parsed: Parsed = { pkg: '', imports: [], messages: new Map(), enums: new Map(), services: [] }
  const maps = new Set<string>()
  const wanted = new Set(services)
  for (const f of files) readFile(f, parsed, maps, wanted)
  // O campo map<K, V> é um repeated da mensagem MapEntry aninhada.
  for (const msg of parsed.messages.values()) {
    for (const field of msg.fields) {
      if (maps.has(field.type.replace(/^\./, ''))) {
        field.map = true
        field.repeated = false
      }
    }
  }
  parsed.services.sort((a, b) => services.indexOf(a.full) - services.indexOf(b.full))
  const pkgs = new Set(parsed.services.map((s) => s.full.split('.').slice(0, -1).join('.')))
  if (pkgs.size === 1) parsed.pkg = [...pkgs][0]!
  return parsed
}

// ---------------------------------------------------------------------------------------------------------------------
// O cliente do reflection (HTTP/2).

function reflectionError(url: string, reason: string): Error {
  return new Error(t('o reflection de {url} falhou: {reason}', { url, reason }))
}

/** Uma conversa no stream do reflection: manda os pedidos conforme as respostas chegam e junta os descritores. */
function converse(session: ClientHttp2Session, service: string, url: string): Promise<{ services: string[]; files: Uint8Array[] }> {
  return new Promise((resolve, reject) => {
    const stream = session.request({
      [constants.HTTP2_HEADER_METHOD]: 'POST',
      [constants.HTTP2_HEADER_PATH]: `/${service}/ServerReflectionInfo`,
      'content-type': 'application/grpc',
      te: 'trailers'
    })
    const files = new Map<string, Uint8Array>()
    const requested = new Set<string>()
    let services: string[] = []
    let pending = 0
    let buffer = new Uint8Array()
    let finished = false
    const finish = (err?: Error) => {
      if (finished) return
      finished = true
      if (err) {
        stream.close()
        reject(err)
      } else {
        stream.end()
        resolve({ services, files: [...files.values()] })
      }
    }
    const send = (field: number, value: string) => {
      pending++
      stream.write(grpcFrame(encodeField(field, value)))
    }
    const askFile = (name: string) => {
      if (requested.has(name) || files.has(name)) return
      requested.add(name)
      send(3, name)
    }
    const onMessage = (msg: Uint8Array) => {
      pending--
      for (const f of readFields(msg)) {
        if (f.field === 6) {
          services = []
          for (const s of readFields(bytes(f.value))) {
            if (s.field !== 1) continue
            for (const x of readFields(bytes(s.value))) if (x.field === 1) services.push(text(x.value))
          }
          services = services.filter((s) => !s.startsWith('grpc.reflection.'))
          for (const s of services) {
            requested.add(`symbol:${s}`)
            send(4, s)
          }
        } else if (f.field === 4) {
          for (const x of readFields(bytes(f.value))) {
            if (x.field !== 1) continue
            const fd = bytes(x.value)
            const scratch: Parsed = { pkg: '', imports: [], messages: new Map(), enums: new Map(), services: [] }
            const desc = readFile(fd, scratch, new Set(), new Set())
            files.set(desc.name, fd)
            for (const dep of desc.dependencies) askFile(dep)
          }
        } else if (f.field === 7) {
          let message = ''
          for (const x of readFields(bytes(f.value))) if (x.field === 2) message = text(x.value)
          // A dependência que o servidor não tem (o google/protobuf de sempre) não impede o import.
          if (!message) message = t('erro sem mensagem')
          if (!services.length) return finish(reflectionError(url, message))
        }
      }
      if (pending === 0) finish()
    }
    stream.on('response', (headers) => {
      const status = headers['grpc-status']
      if (status !== undefined && status !== '0') finish(Object.assign(reflectionError(url, String(headers['grpc-message'] ?? `grpc-status ${status}`)), { grpcStatus: Number(status) }))
    })
    stream.on('data', (chunk: Buffer) => {
      const merged = new Uint8Array(buffer.length + chunk.length)
      merged.set(buffer)
      merged.set(chunk, buffer.length)
      buffer = merged
      while (buffer.length >= 5) {
        const len = new DataView(buffer.buffer, buffer.byteOffset).getUint32(1)
        if (buffer.length < 5 + len) break
        const msg = buffer.slice(5, 5 + len)
        buffer = buffer.slice(5 + len)
        try {
          onMessage(msg)
        } catch (err) {
          return finish(reflectionError(url, (err as Error).message))
        }
      }
    })
    stream.on('trailers', (trailers) => {
      const status = trailers['grpc-status']
      if (status !== undefined && status !== '0') finish(Object.assign(reflectionError(url, String(trailers['grpc-message'] ?? `grpc-status ${status}`)), { grpcStatus: Number(status) }))
    })
    stream.on('end', () => (pending > 0 ? finish(reflectionError(url, t('o servidor fechou o stream antes de responder'))) : finish()))
    stream.on('error', (err) => finish(reflectionError(url, err.message)))
    // ListServices: o campo 7 (list_services) com qualquer texto.
    send(7, '')
  })
}

/** Pergunta ao servidor pelo reflection e devolve o que o conversor precisa. */
export async function fetchGrpcReflection(url: string): Promise<GrpcReflectionData> {
  if (!isGrpcUrl(url)) throw new Error(t('o endereço do gRPC começa com grpc:// ou grpcs://'))
  const target = new URL(url.replace(/^grpc(s?):/i, 'http$1:'))
  const session = connect(target.origin)
  const timer = setTimeout(() => session.destroy(reflectionError(url, t('sem resposta em {seconds} s', { seconds: TIMEOUT_MS / 1000 }))), TIMEOUT_MS)
  try {
    await new Promise<void>((resolve, reject) => {
      session.once('connect', () => resolve())
      session.once('error', reject)
    }).catch((err: Error) => {
      throw reflectionError(url, err.message)
    })
    let last: Error | undefined
    for (const service of REFLECTION_SERVICES) {
      try {
        const r = await converse(session, service, url)
        const address = `${url.split(':')[0]!.toLowerCase()}://${target.host}`
        return { $grpcReflection: { url: address, services: r.services, files: r.files.map((f) => Buffer.from(f).toString('base64')) } }
      } catch (err) {
        last = err as Error
        // UNIMPLEMENTED (12): o servidor só fala a outra versão do reflection.
        if ((err as { grpcStatus?: number }).grpcStatus !== 12) throw err
      }
    }
    throw last ?? reflectionError(url, 'UNIMPLEMENTED')
  } finally {
    clearTimeout(timer)
    session.close()
  }
}

/** Os descritores do reflection viram o conector do adapter gRPC, com o endereço do servidor. */
export function convertGrpcReflection(file: string, data: GrpcReflectionData): ImportSourceResult {
  const r = data.$grpcReflection
  const files = r.files.map((b) => new Uint8Array(Buffer.from(b, 'base64')))
  let parsed: Parsed
  try {
    parsed = parseDescriptors(files, Array.isArray(r.services) ? r.services : [])
  } catch (err) {
    return { sources: [], connectors: [], environments: [], flows: [], docs: {}, secrets: [], warnings: [], errors: [{ file, message: t('o reflection de {url} falhou: {reason}', { url: r.url, reason: (err as Error).message }) }] }
  }
  const host = r.url.replace(/^grpcs?:\/\//i, '')
  return buildProto(file, parsed, { url: r.url, title: parsed.pkg || host })
}
