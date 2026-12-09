import type { Connector, Endpoint } from '@vvpost/schemas'
import type { ImportSourceResult } from './bundle'
import { slug, UniqueIds } from './postman'
import { t } from '../i18n'

/**
 * Importador de AsyncAPI 2.x e 3.0 para o catálogo. Os canais dos servidores Kafka viram endpoints do adapter do plugin
 * Kafka (`plugin: { adapter: 'kafka' }`): o canal em que a aplicação publica vira "Produzir", com o exemplo do payload
 * no valor, e o que ela consome vira "Consumir". O conector leva o broker do servidor (kafka://host). Canais de outros protocolos (amqp, mqtt, ws) ficam de fora com aviso: o VVPost ainda não tem adapter para eles.
 */

export type Obj = Record<string, unknown>
const CONNECTOR_SCHEMA = 'https://vvpost.dev/schemas/v1/connector.json'
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

export function isAsyncApi(data: unknown): boolean {
  return isObject(data) && typeof data['asyncapi'] === 'string' && /^[23]\./.test(data['asyncapi'])
}

export interface Operation {
  /** send: a aplicação publica (vira Produzir); receive: consome (vira Consumir). */
  action: 'send' | 'receive'
  address: string
  channelId: string
  messages: Obj[]
  summary?: string
  description?: string
  protocols: string[]
}

/** Um valor de exemplo pelo schema: o example/examples/default de cada campo, ou um valor pelo tipo. */
function sample(schema: unknown, resolve: (v: unknown) => unknown, depth = 0): unknown {
  const s = resolve(schema)
  if (!isObject(s) || depth > 6) return null
  if ('example' in s) return s['example']
  if (Array.isArray(s['examples']) && s['examples'].length) return s['examples'][0]
  if ('default' in s) return s['default']
  if (Array.isArray(s['enum']) && s['enum'].length) return s['enum'][0]
  const type = Array.isArray(s['type']) ? s['type'][0] : s['type']
  if (type === 'object' || isObject(s['properties'])) {
    return Object.fromEntries(Object.entries((s['properties'] ?? {}) as Obj).map(([k, v]) => [k, sample(v, resolve, depth + 1)]))
  }
  if (type === 'array') return [sample(s['items'], resolve, depth + 1)]
  if (type === 'integer' || type === 'number') return 0
  if (type === 'boolean') return false
  if (type === 'string') return s['format'] === 'date-time' ? '2024-01-01T00:00:00Z' : s['format'] === 'uuid' ? '00000000-0000-0000-0000-000000000000' : 'texto'
  return null
}

export interface AsyncApiDocument {
  spec: Obj
  title: string
  info: Obj
  servers: [string, Obj][]
  ops: Operation[]
  /** Resolve um $ref local (#/components/...). */
  resolve: (v: unknown) => unknown
}

/** As operações de uma spec AsyncAPI 2.x ou 3.0 (já conferida por isAsyncApi), com o $ref local resolvido. */
export function parseAsyncApi(data: unknown, file: string): AsyncApiDocument {
  const spec = data as Obj
  const v3 = String(spec['asyncapi']).startsWith('3.')
  const info = isObject(spec['info']) ? spec['info'] : {}
  const title = str(info['title']) ?? file.replace(/\.[^.]+$/, '')
  // $ref local (#/components/...): o resto fica como está.
  const resolve = (v: unknown, seen = 0): unknown => {
    if (!isObject(v) || typeof v['$ref'] !== 'string' || seen > 20) return v
    const ref = v['$ref']
    if (!ref.startsWith('#/')) return v
    let cur: unknown = spec
    for (const part of ref.slice(2).split('/')) cur = isObject(cur) ? cur[part.replace(/~1/g, '/').replace(/~0/g, '~')] : undefined
    return resolve(cur, seen + 1)
  }
  const servers = Object.entries(isObject(spec['servers']) ? spec['servers'] : {}).filter(([, s]) => isObject(s)) as [string, Obj][]
  const protocolOf = new Map(servers.map(([id, s]) => [id, str(s['protocol'])?.toLowerCase() ?? '']))
  const ops: Operation[] = []
  const channels = isObject(spec['channels']) ? spec['channels'] : {}
  const channelProtocols = (ch: Obj): string[] => {
    const list = Array.isArray(ch['servers']) ? ch['servers'].map((s) => (isObject(s) ? String(s['$ref'] ?? '').split('/').pop() : str(s))).filter(Boolean) as string[] : [...protocolOf.keys()]
    return [...new Set(list.map((s) => protocolOf.get(s) ?? ''))]
  }
  // A mensagem resolvida guarda o nome da referência (#/components/messages/PedidoCriado) quando não tem `name`.
  const named = (m: unknown): Obj | undefined => {
    const r = resolve(m)
    if (!isObject(r)) return undefined
    const ref = isObject(m) && typeof m['$ref'] === 'string' ? m['$ref'].split('/').pop() : undefined
    return !str(r['name']) && ref ? { ...r, name: ref } : r
  }
  const messagesOf = (m: unknown): Obj[] => {
    const r = resolve(m)
    if (!isObject(r)) return []
    if (Array.isArray(r['oneOf'])) return r['oneOf'].map(named).filter(isObject)
    const one = named(m)
    return one ? [one] : []
  }
  if (v3) {
    for (const [id, raw] of Object.entries(isObject(spec['operations']) ? spec['operations'] : {})) {
      const op = resolve(raw)
      if (!isObject(op)) continue
      const action = op['action'] === 'send' ? 'send' : op['action'] === 'receive' ? 'receive' : undefined
      const channel = resolve(op['channel'])
      if (!action || !isObject(channel)) continue
      const channelId = isObject(op['channel']) ? String((op['channel'] as Obj)['$ref'] ?? id).split('/').pop()! : id
      const address = str(channel['address']) ?? channelId
      const msgs = Array.isArray(op['messages']) && op['messages'].length ? op['messages'].flatMap(messagesOf) : Object.entries(isObject(channel['messages']) ? channel['messages'] : {}).flatMap(([key, m]) => messagesOf(m).map((x) => (str(x['name']) ? x : { ...x, name: key })))
      ops.push({ action, address, channelId, messages: msgs, ...(str(op['summary']) && { summary: str(op['summary']) }), ...(str(op['description']) && { description: str(op['description']) }), protocols: channelProtocols(channel) })
    }
  } else {
    // 2.x: `subscribe` é o que a aplicação envia (quem assina recebe); `publish`, o que ela recebe.
    for (const [address, raw] of Object.entries(channels)) {
      const ch = resolve(raw)
      if (!isObject(ch)) continue
      for (const [key, action] of [['subscribe', 'send'], ['publish', 'receive']] as const) {
        const op = resolve(ch[key])
        if (!isObject(op)) continue
        ops.push({ action, address, channelId: address, messages: messagesOf(op['message']), ...(str(op['summary']) && { summary: str(op['summary']) }), ...(str(op['description']) && { description: str(op['description']) }), protocols: channelProtocols(ch) })
      }
    }
  }
  return { spec, title, info, servers, ops, resolve }
}

export function convertAsyncApi(file: string, data: unknown): ImportSourceResult {
  const out: ImportSourceResult = { sources: [], connectors: [], environments: [], flows: [], docs: {}, secrets: [], warnings: [], errors: [] }
  if (!isAsyncApi(data)) {
    out.errors.push({ file, message: t('não é uma spec AsyncAPI 2.x nem 3.0') })
    return out
  }
  const { spec, title, info, servers, ops, resolve } = parseAsyncApi(data, file)
  const rootId = slug(title) || 'asyncapi'
  const ids = new UniqueIds()
  const endpoints: Endpoint[] = []
  const skipped = new Set<string>()
  for (const op of ops) {
    if (!op.protocols.some((p) => p.startsWith('kafka'))) {
      skipped.add(`${op.address} (${op.protocols.filter(Boolean).join(', ') || t('sem servidor')})`)
      continue
    }
    const message = op.messages[0]
    const value = message ? sample(message['payload'], resolve) : undefined
    const verb = op.action === 'send' ? t('Produzir') : t('Consumir')
    const name = `${verb} ${op.address}`
    endpoints.push({
      id: ids.take(slug(`${op.action === 'send' ? 'produzir' : 'consumir'}-${op.address}`) || 'canal', '-'),
      name,
      ...((op.description ?? op.summary) && { description: (op.description ?? op.summary)! }),
      method: op.action === 'send' ? 'POST' : 'GET',
      path: `/${op.address.replace(/^\/+/, '')}`,
      plugin: {
        adapter: 'kafka',
        config: { operation: op.action === 'send' ? 'produce' : 'consume', topic: op.address, ...(op.action === 'send' && value !== undefined && value !== null && { value }) }
      }
    } as Endpoint)
  }
  for (const s of skipped) out.warnings.push({ source: title, message: t('canal {channel} ignorado: só o Kafka tem adapter no VVPost por enquanto', { channel: s }) })
  if (!endpoints.length) {
    if (!skipped.size) out.warnings.push({ source: title, message: t('a spec não tem operações.') })
    out.sources.push({ file, kind: 'asyncapi', name: `${title} (AsyncAPI ${String(spec['asyncapi'])})` })
    return out
  }
  const kafka = servers.find(([, s]) => /^kafka/.test(str(s['protocol'])?.toLowerCase() ?? ''))
  const host = kafka ? (str(kafka[1]['host']) ?? str(kafka[1]['url'])?.replace(/^[a-z+]+:\/\//, '')) : undefined
  const connector: Connector = {
    $schema: CONNECTOR_SCHEMA,
    id: rootId,
    name: title,
    version: '1.0.0',
    ...(str(info['description']) && { description: str(info['description'])! }),
    config: { baseUrl: host ? `kafka://${host}` : '{{KAFKA_URL}}' },
    endpoints
  } as Connector
  if (!host) out.warnings.push({ source: title, message: t('a spec não diz o broker do Kafka: a URL base ficou {{KAFKA_URL}}; defina KAFKA_URL no ambiente.') })
  out.connectors.push(connector)
  out.sources.push({ file, kind: 'asyncapi', name: `${title} (AsyncAPI ${String(spec['asyncapi'])})` })
  return out
}
