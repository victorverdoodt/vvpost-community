import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, DOTNET, lineOf, withoutComments } from '../../core/src/docs/facts/shared'
import { outboxWriteFacts } from './outbox'

/**
 * Mensageria pelo lado de quem produz: o que o código publica (`publish`, com o destino como nome), o tipo da mensagem
 * (`message`: o que é publicado, consumido ou levantado como evento de domínio) e os webhooks que o sistema dispara
 * (`webhook`, pelo nome do evento). O consumidor continua em facts/queues.ts (`queue`); facts/channels.ts liga os
 * dois lados e a fila da IaC.
 */

/** Um produtor achado: o destino (fila, tópico, exchange ou a classe consumidora pela constante do nome) e o tipo publicado. */
interface Producer {
  re: RegExp
  dest: (m: RegExpExecArray) => string | undefined
  type?: (m: RegExpExecArray) => string | undefined
  tech: string
  files?: RegExp
  when?: readonly string[]
}

// Tipos que aparecem num `new` dentro da publicação e não são a mensagem.
const NOT_MESSAGE = /^(Uri|Url|URL|Dictionary|List|HashSet|Set|Map|Array|Object|TimeSpan|DateTime|DateTimeOffset|Date|Guid|Message|Message\w*Builder|ProducerRecord|Buffer|Promise|Error|Exception|CancellationToken\w*|JsonSerializerOptions|StringContent|MemoryStream|KeyValuePair|Headers?|MessageAttributeValue|PublishRequest|SendMessageRequest|PutEventsRequest\w*|\w*Command|\w*Options|\w*Request)$/

/** O primeiro `new Tipo(` (ou `new Tipo {`) da instrução, a partir de `from`: o tipo da mensagem publicada. */
function newTypeAfter(text: string, from: number): string | undefined {
  const end = text.indexOf(';', from)
  const stmt = text.slice(from, end < 0 ? from + 400 : Math.min(end, from + 400))
  for (const m of stmt.matchAll(/\bnew\s+([A-Z]\w*)\s*(?:<[^>()]*>)?\s*[({]/g)) if (!NOT_MESSAGE.test(m[1]!)) return m[1]
  return undefined
}

/** O último trecho de uma URL de fila (`https://sqs.../123/pedidos` → pedidos) ou o nome como está. */
const lastSegment = (s: string): string => s.replace(/[?#].*$/, '').split(/[/:]/).filter(Boolean).pop() ?? s

/** O destino de um `QueueUrl:`/`TopicArn:` (literal, variável de ambiente, chave de configuração ou identificador). */
const TARGET = String.raw`(?:process\.env\.(\w+)|os\.environ(?:\.get\(|\[)\s*['"](\w+)['"]|['"\`]([^'"\`]+)['"\`]|\w*[cC]onfig\w*\[\s*"([^"]+)"\s*\]|(?:this\.|_)?([A-Za-z]\w*))`
const target = (m: RegExpExecArray, at: number): string | undefined => {
  const raw = m[at] ?? m[at + 1] ?? m[at + 2] ?? m[at + 3] ?? m[at + 4]
  return raw && (m[at + 2] ? lastSegment(raw) : raw)
}

const PRODUCERS: readonly Producer[] = [
  // A constante do nome da classe consumidora: `db.Enfileirar(TrabalhoEmail.Nome, new Email(...))`, `Send(Fila.Nome, x)`.
  {
    re: /\b(\w*(?:Enfileir|Enqueue|Publi|Send|Envi|Produc|Dispatch|Emit|Agend|Schedule)\w*)\s*(?:<[^>()]*>)?\(\s*([A-Z]\w*)\.(?:Nome|Name|Fila|Queue|Topico|Topic|Tipo|Type)\b/g,
    dest: (m) => m[2],
    tech: 'fila'
  },
  // MassTransit, NServiceBus, Rebus: `_publishEndpoint.Publish<PedidoCriado>(...)`, `bus.Publish(new PedidoCriado(...))`.
  {
    re: /\b(?:_?\w*[pP]ublish(?:Endpoint|er)|_?[bB]us|_?\w+Bus|context|_endpoint|endpoint|_session|session)\.(?:Publish|Send)(?:Async)?\s*(?:<\s*([A-Z]\w*)\s*>)?\(\s*(?:new\s+([A-Z]\w*))?/g,
    dest: (m) => m[1] ?? m[2],
    type: (m) => m[1] ?? m[2],
    tech: 'barramento',
    files: DOTNET
  },
  { re: /\bGetSendEndpoint\(\s*new\s+Uri\(\s*\$?"(?:queue|exchange|topic|rabbitmq:\/\/[^"/]*\/)?:?([^"?]+)"/g, dest: (m) => lastSegment(m[1]!), tech: 'MassTransit' },
  // RabbitMQ: o exchange, ou a routing key no exchange padrão.
  { re: /\bBasicPublish(?:Async)?\(\s*(?:exchange:\s*)?"([^"]*)"\s*,\s*(?:routingKey:\s*)?"([^"]*)"/g, dest: (m) => m[1] || m[2], tech: 'RabbitMQ' },
  { re: /\bbasic_publish\(\s*exchange\s*=\s*['"]([^'"]*)['"]\s*,\s*routing_key\s*=\s*['"]([^'"]+)['"]/g, dest: (m) => m[1] || m[2], tech: 'RabbitMQ' },
  { re: /\.publish\(\s*['"]([^'"]*)['"]\s*,\s*['"]([^'"]+)['"]\s*,\s*Buffer\b/g, dest: (m) => m[1] || m[2], tech: 'RabbitMQ' },
  { re: /\.sendToQueue\(\s*['"]([^'"]+)['"]/g, dest: (m) => m[1], tech: 'RabbitMQ' },
  { re: /\b(?:\w*[rR]abbitTemplate|\w*[aA]mqpTemplate|\w*[jJ]msTemplate)\.(?:convertAndSend|send)\(\s*"([^"]+)"/g, dest: (m) => m[1], tech: 'Spring' },
  { re: /\b\w*[sS]treamBridge\.send\(\s*"([^"]+)"/g, dest: (m) => m[1], tech: 'Spring Cloud Stream' },
  // Kafka: Confluent (.NET), kafkajs, Spring, kafka-python e confluent-kafka.
  { re: /\bProduce(?:Async)?\(\s*"([^"]+)"/g, dest: (m) => m[1], tech: 'Kafka', files: DOTNET },
  { re: /\.send\(\s*\{\s*topic\s*:\s*['"]([^'"]+)['"]/g, dest: (m) => m[1], tech: 'Kafka' },
  { re: /\b\w*[kK]afkaTemplate\.send\(\s*"([^"]+)"/g, dest: (m) => m[1], tech: 'Kafka' },
  { re: /\bnew\s+ProducerRecord\s*(?:<[^>]*>)?\(\s*"([^"]+)"/g, dest: (m) => m[1], tech: 'Kafka' },
  { re: /\bproducer\.(?:send|produce)\(\s*['"]([^'"]+)['"]/g, dest: (m) => m[1], tech: 'Kafka' },
  // SQS e SNS: o destino pelo QueueUrl/TopicArn (a URL, a variável de ambiente ou a chave de configuração).
  { re: new RegExp(String.raw`\b(?:SendMessage(?:Batch)?(?:Async|Command)?|send_message(?:_batch)?)\b[\s\S]{0,300}?\b(?:QueueUrl|queue_url)\s*[:=]\s*${TARGET}`, 'g'), dest: (m) => target(m, 1), tech: 'SQS', when: ['QueueUrl', 'queue_url'] },
  { re: new RegExp(String.raw`\b(?:PublishCommand|PublishRequest|PublishAsync|publish)\b[\s\S]{0,300}?\b(?:TopicArn|topic_arn)\s*[:=]\s*${TARGET}`, 'g'), dest: (m) => target(m, 1), tech: 'SNS', when: ['TopicArn', 'topic_arn'] },
  // EventBridge: o DetailType do evento.
  { re: /\b(?:PutEvents\w*|put_events)\b[\s\S]{0,500}?\b(?:DetailType|detailType|detail_type)\s*[:=]\s*['"]([^'"]+)['"]/g, dest: (m) => m[1], tech: 'EventBridge', when: ['DetailType', 'detailType', 'detail_type'] },
  // Azure Service Bus, Google Pub/Sub, Celery e o publish genérico (Redis, NATS).
  { re: /\b[cC]reateSender\(\s*['"]([^'"]+)['"]/g, dest: (m) => m[1], tech: 'Azure Service Bus' },
  { re: /\.topic\(\s*['"]([^'"]+)['"]\s*\)\s*\.publish/g, dest: (m) => m[1], tech: 'Pub/Sub' },
  { re: /\bsend_task\(\s*['"]([^'"]+)['"]/g, dest: (m) => m[1], tech: 'Celery' },
  // DotNetCore.CAP (outbox do próprio CAP): `_capBus.PublishAsync("pedido.criado", new PedidoCriado(...))`.
  { re: /\b_?\w*(?:[cC]ap\w*|[pP]ublisher|[bB]us)\.Publish(?:Async)?\s*(?:<[^>()]*>)?\(\s*(?:name:\s*)?"([^"]+)"/g, dest: (m) => m[1], tech: 'CAP', files: DOTNET, when: ['ICapPublisher'] },
  { re: /\b(?:redis|nc|js|pubsub|publisher|_?redis\w*|_?nats\w*)\.[pP]ublish(?:Async)?\(\s*['"]([\w.:*>-]+)['"]/g, dest: (m) => m[1], tech: 'pub/sub' }
]

/** Eventos de domínio: levantados (`AddDomainEvent(new X(...))`, `publishEvent(new X(...))`, `mediator.Publish(new X())`). */
const DOMAIN_RAISE = /\b(?:AddDomainEvent|RaiseDomainEvent|AddEvent|RegisterEvent|Raise|publishEvent|_?mediator\.Publish|_?[mM]ediator\.Publish|DomainEvents\.Raise)\s*\(\s*new\s+([A-Z]\w*)/g
/** O consumidor de uma mensagem pelo tipo: `class X : IConsumer<PedidoCriado>`, `INotificationHandler<T>` (evento de domínio). */
const TYPED_HANDLER = /\bclass\s+(\w+)[^{;]{0,300}?\b(IConsumer|IHandleMessages|IMessageHandler|IIntegrationEventHandler|IEventHandler|INotificationHandler|IDomainEventHandler)\s*<\s*([A-Z]\w*)\s*>/g
/** Spring: `@EventListener void on(PedidoCriado e)`. */
const SPRING_LISTENER = /@(?:Transactional)?EventListener\b[^\n]*\n\s*(?:public\s+|protected\s+|private\s+)?(?:\w+\s+)*?void\s+\w+\s*\(\s*(?:final\s+)?([A-Z]\w*)\s+\w+\s*\)/g

/** Webhooks emitidos: o nome do evento (`EnviarWebhook("pedido.criado", ...)`, `webhooks.send('pedido.pago', x)`). */
const WEBHOOKS: readonly RegExp[] = [
  /\b\w*(?:Disparar|Enviar|Emitir|Notificar|Send|Dispatch|Trigger|Emit|Publish|Fire|Deliver|Enqueue)\w*Webhooks?\w*\s*(?:<[^>()]*>)?\(\s*(?:[^,;()]{0,80},\s*)?['"]([a-z][\w-]*(?:[.:/_][\w-]+)+)['"]/g,
  /\bwebhooks?\w*\.(?:send|dispatch|trigger|emit|publish|enqueue|deliver|notify|post|fire|enviar|disparar)\w*\(\s*(?:[^,;()]{0,80},\s*)?['"]([a-z][\w-]*(?:[.:/_][\w-]+)+)['"]/gi,
  /\bnew\s+\w*Webhook\w*\s*\(\s*['"]([a-z][\w-]*(?:[.:/_][\w-]+)+)['"]/g
]

function push(out: BackendFact[], seen: Set<string>, fact: BackendFact): void {
  const k = `${fact.kind}\u0000${fact.name}`
  if (seen.has(k)) return
  seen.add(k)
  out.push(fact)
}

export const messagingSource: FactSource = {
  id: 'messaging',
  kinds: ['publish', 'message', 'webhook'],
  matches: (file) => CODE.test(file),
  facts(file, raw) {
    if (!/[oO]utbox|[pP]ubli|[sS]end|[pP]roduc|[eE]nfileir|[eE]nqueue|[wW]ebhook|[eE]vent|[cC]onsumer|[hH]andler|_task|[dD]ispatch|[eE]mit/.test(raw)) return []
    const text = C_LIKE.test(file) ? withoutComments(raw) : raw
    const out: BackendFact[] = []
    const seen = new Set<string>()
    for (const p of PRODUCERS) {
      if (p.files && !p.files.test(file)) continue
      if (p.when && !p.when.some((w) => text.includes(w))) continue
      for (const m of text.matchAll(p.re)) {
        const dest = p.dest(m as RegExpExecArray)?.trim()
        if (!dest || /[\s{}$]/.test(dest)) continue
        const at = (m.index ?? 0) + m[0].length
        const type = p.type?.(m as RegExpExecArray) ?? (DOTNET.test(file) || /\.(java|kt|ts|js|php)$/i.test(file) ? newTypeAfter(text, at) : undefined)
        const line = lineOf(text, m.index ?? 0)
        push(out, seen, { kind: 'publish', name: dest, file, line, detail: type ? `${p.tech}, mensagem ${type}` : p.tech })
        if (type) push(out, seen, { kind: 'message', name: type, file, line, detail: `publicada em ${dest}` })
      }
    }
    // Outbox em tabela: a gravação do evento publica no outbox (o worker que despacha é o consumidor, em queues.ts).
    for (const f of outboxWriteFacts(file, text)) push(out, seen, f)
    // BullMQ e Nest: a fila criada no arquivo (`new Queue('emails')`, `@InjectQueue('emails')`) com um `.add(` é publicada.
    for (const m of text.matchAll(/(?:\bnew\s+Queue|@InjectQueue)\(\s*['"]([^'"]+)['"]/g)) {
      if (/\.add(?:Bulk)?\(/.test(text)) push(out, seen, { kind: 'publish', name: m[1]!, file, line: lineOf(text, m.index ?? 0), detail: 'BullMQ' })
    }
    for (const m of text.matchAll(DOMAIN_RAISE)) {
      if (!NOT_MESSAGE.test(m[1]!)) push(out, seen, { kind: 'message', name: m[1]!, file, line: lineOf(text, m.index ?? 0), detail: 'evento de domínio' })
    }
    for (const m of text.matchAll(TYPED_HANDLER)) {
      const domain = /Notification|Domain/.test(m[2]!)
      push(out, seen, { kind: 'message', name: m[3]!, file, line: lineOf(text, m.index ?? 0), detail: domain ? `evento de domínio, tratado por ${m[1]}` : `consumida por ${m[1]}` })
    }
    for (const m of text.matchAll(SPRING_LISTENER)) push(out, seen, { kind: 'message', name: m[1]!, file, line: lineOf(text, m.index ?? 0), detail: 'evento de domínio' })
    if (/webhook/i.test(text)) {
      for (const re of WEBHOOKS) for (const m of text.matchAll(re)) push(out, seen, { kind: 'webhook', name: m[1]!, file, line: lineOf(text, m.index ?? 0), detail: 'emitido' })
    }
    return out
  },
  renameable: ['publish', 'message', 'webhook'],
  citation: (f) => citeByName(f.kind, f.name)
}
