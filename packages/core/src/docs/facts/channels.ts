import type { DriftItem } from '../architecture'
import type { BackendFact, FactSource } from '../backend-facts'
import { CODE, lineOf, withoutComments, C_LIKE } from './shared'

/**
 * Os canais de mensagem do backend: a fila ou o tópico com quem publica nele (`publish`), quem o consome (`queue`), as
 * mensagens que passam por ele (`message`) e o recurso da IaC que o cria (`infra` com o nome na nuvem). Daqui saem o
 * `{{> eventos}}`, o lint de fila sem par (code-queue-unpaired, code-publish-unconsumed) e o AsyncAPI do
 * `vvpost docs asyncapi`.
 */

type Fact = Pick<BackendFact, 'kind' | 'name' | 'file' | 'line' | 'detail'> & { id?: string }

export interface ChannelSide {
  file: string
  line: number
  /** A classe consumidora, ou a tecnologia de quem publica (Kafka, SQS, fila). */
  by?: string
}

export interface MessageChannel {
  name: string
  producers: ChannelSide[]
  consumers: ChannelSide[]
  /** Os tipos de mensagem que passam pelo canal. */
  messages: string[]
  /** Os recursos da IaC que criam o canal (o endereço, `aws_sqs_queue.pedidos`). */
  infra: ChannelSide[]
}

export interface MessagingModel {
  channels: MessageChannel[]
  /** Eventos de domínio (levantados e tratados no processo), fora dos canais. */
  domainEvents: { name: string; handlers: string[]; file: string; line: number }[]
  webhooks: { name: string; file: string; line: number }[]
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** O nome da IaC casa com o do código: igual, ou um contém o outro (`pedidos` e `pedidos-queue`), com 4 letras ou mais. */
function sameChannel(a: string, b: string): boolean {
  const [x, y] = [norm(a), norm(b)]
  if (!x || !y) return false
  if (x === y) return true
  const [short, long] = x.length < y.length ? [x, y] : [y, x]
  return short.length >= 4 && long.includes(short)
}

const consumerOf = (f: Fact): string | undefined => /consumida por (\w+)/.exec(f.detail ?? '')?.[1]

/** O modelo dos canais a partir dos fatos do repositório (os de todas as fontes, como o workspaceFacts devolve). */
export function messagingModel(facts: readonly Fact[]): MessagingModel {
  const channels = new Map<string, MessageChannel>()
  const channel = (name: string): MessageChannel => {
    let c = channels.get(name)
    if (!c) channels.set(name, (c = { name, producers: [], consumers: [], messages: [], infra: [] }))
    return c
  }
  const byConsumer = new Map<string, string>()
  for (const f of facts) {
    if (f.kind !== 'queue') continue
    const by = consumerOf(f) ?? f.id
    channel(f.name).consumers.push({ file: f.file, line: f.line, ...(by && { by }) })
    if (by) byConsumer.set(by, f.name)
  }
  // Quem publica pela constante da classe consumidora (`Enfileirar(TrabalhoEmail.Nome, ...)`) publica na fila dela.
  const resolve = (dest: string) => byConsumer.get(dest) ?? dest
  for (const f of facts) {
    if (f.kind !== 'publish') continue
    const c = channel(resolve(f.name))
    const tech = f.detail?.split(',')[0]?.trim()
    c.producers.push({ file: f.file, line: f.line, ...(tech && { by: tech }) })
    const type = /mensagem (\w+)/.exec(f.detail ?? '')?.[1]
    if (type && !c.messages.includes(type)) c.messages.push(type)
  }
  const domain = new Map<string, MessagingModel['domainEvents'][number]>()
  for (const f of facts) {
    if (f.kind !== 'message') continue
    const published = /publicada em (\S+)/.exec(f.detail ?? '')?.[1]
    const consumer = consumerOf(f)
    const target = published ? resolve(published) : consumer ? (byConsumer.get(consumer) ?? (channels.has(f.name) ? f.name : undefined)) : undefined
    if (target && channels.has(target)) {
      const c = channels.get(target)!
      if (!c.messages.includes(f.name)) c.messages.push(f.name)
      continue
    }
    if (/evento de domínio/.test(f.detail ?? '')) {
      const handler = /tratado por (\w+)/.exec(f.detail ?? '')?.[1]
      const e = domain.get(f.name) ?? { name: f.name, handlers: [], file: f.file, line: f.line }
      if (handler && !e.handlers.includes(handler)) e.handlers.push(handler)
      domain.set(f.name, e)
    }
  }
  for (const f of facts) {
    if (f.kind !== 'infra' || !f.detail?.includes(' · ')) continue
    const physical = f.detail.slice(f.detail.indexOf(' · ') + 3)
    const local = f.name.slice(f.name.indexOf('.') + 1)
    const hit = [...channels.values()].find((c) => sameChannel(c.name, physical) || sameChannel(c.name, local))
    ;(hit ?? channel(physical)).infra.push({ file: f.file, line: f.line, by: f.name })
  }
  const webhooks = facts.filter((f) => f.kind === 'webhook').map((f) => ({ name: f.name, file: f.file, line: f.line }))
  return {
    channels: [...channels.values()].sort((a, b) => a.name.localeCompare(b.name)),
    domainEvents: [...domain.values()].sort((a, b) => a.name.localeCompare(b.name)),
    webhooks: webhooks.sort((a, b) => a.name.localeCompare(b.name))
  }
}

/**
 * Os canais sem par: consumidor sem quem publique (code-queue-unpaired), fila da IaC que nenhum código usa
 * (code-queue-unpaired) e publicação sem consumidor nem recurso da IaC (code-publish-unconsumed, que pode ser outro
 * serviço). Só acusa o lado que o código mostra: sem nenhum produtor lido, a fila sem produtor não é achado.
 */
export function channelsDrift(facts: readonly Fact[], fromRoot: (file: string) => string): DriftItem[] {
  const model = messagingModel(facts)
  const anyProducer = facts.some((f) => f.kind === 'publish')
  const anyConsumer = facts.some((f) => f.kind === 'queue')
  const out: DriftItem[] = []
  for (const c of model.channels) {
    const at = c.consumers[0] ?? c.producers[0] ?? c.infra[0]!
    if (c.consumers.length && !c.producers.length && anyProducer) {
      out.push({
        code: 'code-queue-unpaired',
        message: `a fila ${c.name} tem consumidor (${c.consumers.map((x) => x.by ?? x.file).join(', ')}), mas nenhum código do repositório publica nela`,
        hint: `Se outro serviço publica, diga na página que explica a fila (\`queue:${c.name}\`); se o produtor é um padrão do projeto, declare-o em facts.patterns do vvpost.docs.json com o tipo publish.`,
        file: fromRoot(at.file),
        line: at.line,
        label: c.name
      })
    } else if (!c.consumers.length && !c.producers.length && c.infra.length && (anyProducer || anyConsumer)) {
      out.push({
        code: 'code-queue-unpaired',
        message: `a IaC cria a fila ${c.name} (${c.infra.map((x) => x.by).join(', ')}), mas nenhum código publica nela nem a consome`,
        hint: 'Tire o recurso que ninguém usa, ou declare o produtor e o consumidor do projeto em facts.patterns do vvpost.docs.json.',
        file: fromRoot(at.file),
        line: at.line,
        label: c.name
      })
    } else if (c.producers.length && !c.consumers.length && !c.infra.length && anyConsumer) {
      out.push({
        code: 'code-publish-unconsumed',
        message: `o código publica em ${c.name}, mas nenhum consumidor do repositório nem recurso da IaC declara esse canal`,
        hint: `Se outro serviço consome, cite \`publish:${c.name}\` na página que explica a integração; senão, confira o nome do canal.`,
        file: fromRoot(at.file),
        line: at.line,
        label: c.name
      })
    }
  }
  return out
}

const cell = (s: string) => s.replace(/\|/g, '\\|')
const where = (s: ChannelSide) => `\`${cell(s.file)}:${s.line}\``

/** O que o `{{> eventos [canais|mensagens|eventos|webhooks]}}` mostra; sem argumento, tudo. */
export const EVENT_SECTIONS = ['canais', 'mensagens', 'eventos', 'webhooks'] as const

/**
 * `{{> eventos}}`: os canais com quem publica, quem consome, as mensagens e a IaC; os campos de cada mensagem (quando a
 * declaração do tipo está no repositório); os eventos de domínio e os webhooks emitidos. '' quando não há nada.
 */
export function renderEventsMarkdown(model: MessagingModel, schemas: ReadonlyMap<string, MessageSchema>, section?: string): string {
  const want = (s: string) => !section || section === s
  const parts: string[] = []
  if (want('canais') && model.channels.length) {
    parts.push(
      [
        '| Canal | Mensagens | Publica | Consome | IaC |',
        '| --- | --- | --- | --- | --- |',
        ...model.channels.map((c) =>
          [
            `\`${cell(c.name)}\``,
            c.messages.map((m) => `\`${cell(m)}\``).join(', '),
            c.producers.map((p) => `${p.by ? `${cell(p.by)}, ` : ''}${where(p)}`).join('<br>') || '—',
            c.consumers.map((p) => `${p.by ? `\`${cell(p.by)}\` ` : ''}${where(p)}`).join('<br>') || '—',
            c.infra.map((p) => `\`${cell(p.by ?? '')}\``).join(', ') || '—'
          ].join(' | ')
        ).map((row) => `| ${row} |`)
      ].join('\n')
    )
  }
  const messages = [...new Set(model.channels.flatMap((c) => c.messages))].sort()
  if (want('mensagens') && messages.length) {
    parts.push(
      [
        '| Mensagem | Campos | Declarada em |',
        '| --- | --- | --- |',
        ...messages.map((m) => {
          const s = schemas.get(m)
          return `| \`${cell(m)}\` | ${s ? s.fields.map((f) => `\`${cell(f.name)}\`${f.type ? ` ${cell(f.type)}` : ''}${f.optional ? '?' : ''}`).join(', ') : '—'} | ${s ? `\`${cell(s.file)}:${s.line}\`` : '—'} |`
        })
      ].join('\n')
    )
  }
  if (want('eventos') && model.domainEvents.length) {
    parts.push(['| Evento de domínio | Tratado por | Onde |', '| --- | --- | --- |', ...model.domainEvents.map((e) => `| \`${cell(e.name)}\` | ${e.handlers.map((h) => `\`${h}\``).join(', ') || '—'} | ${where(e)} |`)].join('\n'))
  }
  if (want('webhooks') && model.webhooks.length) {
    parts.push(['| Webhook emitido | Onde |', '| --- | --- |', ...model.webhooks.map((w) => `| \`${cell(w.name)}\` | ${where(w)} |`)].join('\n'))
  }
  return parts.join('\n\n')
}

export interface MessageField {
  name: string
  type?: string
  optional?: boolean
}

export interface MessageSchema {
  name: string
  file: string
  line: number
  fields: MessageField[]
}

const CS_PROP = /\bpublic\s+(?:required\s+)?([\w<>?,[\]. ]+?)\s+(\w+)\s*\{\s*(?:get|init)/g
const TS_PROP = /^\s*(?:readonly\s+|public\s+)?(\w+)(\?)?\s*:\s*([^;,\n]+?)\s*[;,]?\s*$/gm
const PY_PROP = /^\s+(\w+)\s*:\s*([^=\n]+?)\s*(?:=.*)?$/gm

/** O corpo entre chaves (ou parênteses) a partir da posição do abre, com o aninhamento. */
function block(text: string, open: number): string {
  const [o, c] = text[open] === '(' ? ['(', ')'] : ['{', '}']
  let depth = 0
  for (let i = open; i < text.length && i < open + 20000; i++) {
    if (text[i] === o) depth++
    else if (text[i] === c && --depth === 0) return text.slice(open + 1, i)
  }
  return ''
}

/** Os parâmetros de um record posicional (`record X(Guid Id, string? Nome)`, `record X(String id, int n)`). */
function positional(params: string): MessageField[] {
  const out: MessageField[] = []
  let depth = 0
  let cur = ''
  for (const ch of `${params},`) {
    if (ch === '<' || ch === '(' || ch === '[') depth++
    if (ch === '>' || ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      const m = /(?:\[[^\]]*\]\s*)*([\w<>?,[\]. ]+?)\s+(\w+)\s*(?:=.*)?$/.exec(cur.trim())
      if (m) out.push({ name: m[2]!, type: m[1]!.replace(/\?$/, ''), ...(m[1]!.endsWith('?') && { optional: true }) })
      cur = ''
    } else cur += ch
  }
  return out
}

/** A declaração de um tipo de mensagem num arquivo: record, classe, interface ou tipo com os campos. */
export function messageSchemaInText(file: string, raw: string, name: string): MessageSchema | undefined {
  if (!raw.includes(name)) return undefined
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const re = new RegExp(String.raw`\b(?:record(?:\s+class|\s+struct)?|class|struct|interface|type)\s+${name}\b(?:\s*<[^>]*>)?`, 'g')
  for (const m of text.matchAll(re)) {
    const after = (m.index ?? 0) + m[0].length
    const rest = text.slice(after, after + 2000)
    const line = lineOf(text, m.index ?? 0)
    if (/^\s*\(/.test(rest) && !/\.py$/i.test(file)) {
      return { name, file, line, fields: positional(block(text, after + rest.indexOf('('))) }
    }
    if (/\.py$/i.test(file)) {
      const body = /^[^\n]*:\s*\n((?:[ \t]+[^\n]*\n?)*)/.exec(rest)?.[1] ?? ''
      return { name, file, line, fields: [...body.matchAll(PY_PROP)].filter((p) => !/^(def|class|return)$/.test(p[1]!)).map((p) => ({ name: p[1]!, type: p[2]!.trim() })) }
    }
    const open = rest.search(/[{=]/)
    if (open < 0) continue
    const brace = rest.indexOf('{', open)
    if (brace < 0) continue
    const body = block(text, after + brace)
    if (/\.(cs|vb|fs)$/i.test(file)) return { name, file, line, fields: [...body.matchAll(CS_PROP)].map((p) => ({ name: p[2]!, type: p[1]!.trim().replace(/\?$/, ''), ...(p[1]!.trim().endsWith('?') && { optional: true }) })) }
    if (/\.(java|kt)$/i.test(file)) return { name, file, line, fields: [...body.matchAll(/\b(?:private|protected|public)\s+(?:final\s+)?([\w<>?,[\]. ]+?)\s+(\w+)\s*[;=]/g)].map((p) => ({ name: p[2]!, type: p[1]!.trim() })) }
    // TypeScript: só o primeiro nível (os métodos e os objetos de dentro ficam de fora).
    const top = body.replace(/\{[^{}]*\}/g, '{}')
    return { name, file, line, fields: [...top.matchAll(TS_PROP)].filter((p) => !p[3]!.includes('=>')).map((p) => ({ name: p[1]!, type: p[3]!.trim(), ...(p[2] && { optional: true }) })) }
  }
  return undefined
}

/** A fonte que acha a declaração dos tipos de mensagem pedidos (lida pelo mesmo leitor dos fatos, com cache por arquivo). */
export function messageSchemaSource(names: readonly string[]): FactSource {
  const sorted = [...new Set(names)].sort()
  return {
    id: `message-schemas:${sorted.join(',')}`,
    kinds: ['message-schema'],
    matches: (file) => CODE.test(file),
    facts(file, text) {
      const out: BackendFact[] = []
      for (const name of sorted) {
        const s = messageSchemaInText(file, text, name)
        if (s) out.push({ kind: 'message-schema', name, file, line: s.line, detail: JSON.stringify(s.fields) })
      }
      return out
    }
  }
}

/** Os esquemas lidos (fatos message-schema) por nome. */
export function schemasFromFacts(facts: readonly BackendFact[]): Map<string, MessageSchema> {
  const out = new Map<string, MessageSchema>()
  for (const f of facts) {
    if (f.kind !== 'message-schema' || out.has(f.name)) continue
    try {
      out.set(f.name, { name: f.name, file: f.file, line: f.line, fields: JSON.parse(f.detail ?? '[]') as MessageField[] })
    } catch {
      /* detalhe estragado: sem campos */
    }
  }
  return out
}

/** O tipo de um campo (C#, TypeScript, Java, Python) como JSON Schema. */
function jsonType(type = ''): Record<string, unknown> {
  const t = type.replace(/\s/g, '').replace(/\?$/, '')
  const list = /^(?:List|IList|IEnumerable|IReadOnlyList|ICollection|Array|Set|HashSet)<(.+)>$|^(.+)\[\]$|^list\[(.+)\]$/i.exec(t)
  if (list) return { type: 'array', items: jsonType(list[1] ?? list[2] ?? list[3]) }
  const map = /^(?:Dictionary|IDictionary|IReadOnlyDictionary|Map|Record|dict)[<[]\s*\w+\s*,\s*(.+)[>\]]$/.exec(t)
  if (map) return { type: 'object', additionalProperties: jsonType(map[1]) }
  if (/^(string|String|str|char|Guid|UUID|uuid)$/.test(t)) return { type: 'string', ...(/Guid|UUID|uuid/.test(t) && { format: 'uuid' }) }
  if (/^(DateTime|DateTimeOffset|Date|Instant|LocalDateTime|OffsetDateTime|datetime)$/.test(t)) return { type: 'string', format: 'date-time' }
  if (/^(DateOnly|LocalDate|date)$/.test(t)) return { type: 'string', format: 'date' }
  if (/^(int|long|short|byte|Int32|Int64|Integer|Long|bigint)$/.test(t)) return { type: 'integer' }
  if (/^(decimal|double|float|number|Double|Float|BigDecimal|Decimal)$/.test(t)) return { type: 'number' }
  if (/^(bool|boolean|Boolean)$/.test(t)) return { type: 'boolean' }
  return {}
}

/**
 * O AsyncAPI 3.0 dos canais lidos do código: cada canal com o endereço e as mensagens, uma operação `send` quando o
 * repositório publica nele e uma `receive` quando consome, e o payload de cada mensagem pelos campos da declaração.
 * `x-vvpost-source` aponta para o arquivo e a linha de cada lado.
 */
export function buildAsyncApi(model: MessagingModel, schemas: ReadonlyMap<string, MessageSchema>, info: { title: string; version?: string }): Record<string, unknown> {
  const id = (s: string) => s.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'canal'
  const channels: Record<string, unknown> = {}
  const operations: Record<string, unknown> = {}
  const messages: Record<string, unknown> = {}
  const componentSchemas: Record<string, unknown> = {}
  for (const c of model.channels) {
    if (!c.producers.length && !c.consumers.length) continue
    const key = id(c.name)
    const refs = Object.fromEntries(c.messages.map((m) => [m, { $ref: `#/components/messages/${m}` }]))
    channels[key] = { address: c.name, ...(c.messages.length && { messages: refs }) }
    const msgRefs = () => c.messages.map((m) => ({ $ref: `#/channels/${key}/messages/${m}` }))
    if (c.producers.length) operations[`publicar-${key}`] = { action: 'send', channel: { $ref: `#/channels/${key}` }, ...(c.messages.length && { messages: msgRefs() }), 'x-vvpost-source': c.producers.map((p) => `${p.file}:${p.line}`) }
    if (c.consumers.length)
      operations[`consumir-${key}`] = { action: 'receive', channel: { $ref: `#/channels/${key}` }, ...(c.messages.length && { messages: msgRefs() }), 'x-vvpost-source': c.consumers.map((p) => `${p.file}:${p.line}`), ...(c.consumers[0]!.by && { summary: `Consumida por ${c.consumers.map((x) => x.by).join(', ')}` }) }
    for (const m of c.messages) {
      const s = schemas.get(m)
      messages[m] = { name: m, ...(s && { payload: { $ref: `#/components/schemas/${m}` } }) }
      if (s) {
        componentSchemas[m] = {
          type: 'object',
          properties: Object.fromEntries(s.fields.map((f) => [f.name, jsonType(f.type)])),
          ...(s.fields.some((f) => !f.optional) && { required: s.fields.filter((f) => !f.optional).map((f) => f.name) }),
          'x-vvpost-source': `${s.file}:${s.line}`
        }
      }
    }
  }
  return {
    asyncapi: '3.0.0',
    info: { title: info.title, version: info.version ?? '1.0.0', description: 'Gerado pelo VVPost dos fatos do código (vvpost docs asyncapi).' },
    channels,
    operations,
    components: { messages, ...(Object.keys(componentSchemas).length && { schemas: componentSchemas }) }
  }
}
