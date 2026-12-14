import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, CODE, DOTNET, lineOf, scan } from '../../core/src/docs/facts/shared'
import { outboxRelays } from './outbox'

/** Um consumidor .NET: a classe que implementa ITrabalho, IConsumer, IHandler... e o nome do que ela consome. */
const CONSUMER_CLASS = /\bclass\s+(\w+)[^{;]{0,300}?:\s*[^{;]{0,300}?\bI\w*(?:Trabalho|Consumer|Handler|Worker|Processor)\w*\b[^{]*\{/g
const CONSUMER_NAME = /\b(?:const\s+string|static\s+readonly\s+string|string)\s+(?:Nome|Name|Tipo|Type|Fila|Queue|Topico|Topic)\s*(?:=>|=)\s*"([^"]+)"|\b(?:Nome|Name|Tipo|Type|Fila|Queue|Topico|Topic)\s*=>\s*"([^"]+)"/

const TYPED_CONSUMER = /\b(?:IConsumer|IHandleMessages|IMessageHandler|IIntegrationEventHandler)\s*<\s*([A-Z]\w*)\s*>/

/**
 * Filas e tópicos com quem os consome: consumidores .NET com o nome da fila (`class TrabalhoEmail : ITrabalho` com
 * `Nome = "email"`), RabbitMQ (`QueueDeclare`, `@RabbitListener`, `assertQueue`), Kafka (`@KafkaListener`,
 * `subscribe`), BullMQ (`new Worker('x')`), MassTransit (`ReceiveEndpoint`), Azure Service Bus (`CreateProcessor`),
 * DotNetCore.CAP (`[CapSubscribe("x")]`) e o worker que despacha o outbox em tabela (outbox.ts).
 * O id é a classe consumidora, quando há uma: ela fica quando a fila muda de nome.
 */
export const queuesSource: FactSource = {
  id: 'queues',
  kinds: ['queue'],
  matches: (file) => CODE.test(file),
  facts(file, text): BackendFact[] {
    const out: BackendFact[] = []
    for (const m of DOTNET.test(file) ? text.matchAll(CONSUMER_CLASS) : []) {
      const body = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 3000)
      const name = CONSUMER_NAME.exec(body)
      // Sem a constante do nome, o tipo consumido é o canal (MassTransit, NServiceBus: o exchange tem o nome do tipo).
      const typed = name ? undefined : TYPED_CONSUMER.exec(m[0])
      if (!name && !typed) continue
      out.push({ kind: 'queue', id: m[1]!, name: name ? (name[1] ?? name[2])! : typed![1]!, file, line: lineOf(text, m.index ?? 0), detail: `consumida por ${m[1]}` })
    }
    out.push(
      ...scan(file, text, 'queue', [
        { re: /\bQueueDeclare\(\s*(?:queue:\s*)?"([^"]+)"/g, name: (m) => m[1] },
        { re: /@RabbitListener\(\s*queues\s*=\s*\{?\s*"([^"]+)"/g, name: (m) => m[1] },
        { re: /@KafkaListener\(\s*topics\s*=\s*\{?\s*"([^"]+)"/g, name: (m) => m[1] },
        { re: /\.assertQueue\(\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
        { re: /\.consume\(\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
        { re: /\.subscribe\(\s*\{\s*topics?\s*:\s*\[?\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
        { re: /\bnew\s+(?:Queue|Worker)\(\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
        { re: /\bReceiveEndpoint\(\s*"([^"]+)"/g, name: (m) => m[1] },
        { re: /\bCreateProcessor\(\s*"([^"]+)"/g, name: (m) => m[1] },
        // DotNetCore.CAP: `[CapSubscribe("pedido.criado")]`.
        { re: /\[CapSubscribe\(\s*"([^"]+)"/g, name: (m) => m[1], files: DOTNET }
      ])
    )
    // O worker do outbox em tabela: lê a tabela e despacha (a gravação é o produtor, em messaging.ts).
    for (const r of outboxRelays(file, text)) out.push({ kind: 'queue', id: r.by, name: r.outbox, file, line: lineOf(text, r.index), detail: `consumida por ${r.by}, despacha o outbox` })
    const seen = new Set<string>()
    return out.filter((f) => !seen.has(f.name) && seen.add(f.name))
  },
  renameable: ['queue'],
  citation: (f) => citeByName('queue', f.name)
}
