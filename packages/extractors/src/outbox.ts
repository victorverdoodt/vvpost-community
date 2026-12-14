import type { BackendFact } from '../../core/src/docs/backend-facts'
import { lineOf } from '../../core/src/docs/facts/shared'

/**
 * O outbox em tabela (transactional outbox): o código grava o evento numa tabela na mesma transação do dado, e um
 * worker lê a tabela e despacha para o barramento. Nenhuma das duas pontas aparece como publicação ou fila: a gravação
 * é um `Add`/`save`/`INSERT` e o worker é um `Where`/`find`/`SELECT`. Aqui as duas viram o canal do outbox:
 *
 * - quem grava publica no outbox (`publish` com o nome da tabela, do DbSet ou do repositório, e a tecnologia `outbox`),
 *   com o tipo do evento gravado (`nameof(X)`, `typeof(X).Name`, `Type = "pedido.criado"`, `new X(...)` no argumento,
 *   a coluna `type` do `INSERT`) como mensagem publicada nele;
 * - o worker que lê a tabela e publica alguma coisa consome o outbox (`queue` com o nome da tabela, consumida pela
 *   classe dele).
 *
 * Os nomes das duas pontas nem sempre são iguais (`OutboxMessages` no `Add` e `Set<OutboxMessage>()` no worker,
 * `outboxRepository`): o modelo dos canais (core/docs/facts/channels.ts) junta os nomes com `outbox` que um contém o outro.
 */

const NOT_EVENT = /^(Outbox\w*|\w*Outbox|Uri|Url|Guid|DateTime|DateTimeOffset|Date|Dictionary|List|Object|String|JsonSerializerOptions|Timestamp|Instant|UUID|Map|HashMap|Array|Buffer|Error|Exception)$/

/** O texto do argumento da chamada que abre em `open` (o índice do `(`), com os parênteses equilibrados; até 1.500 caracteres. */
function argsAt(text: string, open: number): string {
  let depth = 0
  const end = Math.min(text.length, open + 1500)
  for (let i = open; i < end; i++) {
    const c = text[i]
    if (c === '(') depth++
    else if (c === ')' && --depth === 0) return text.slice(open + 1, i)
  }
  return text.slice(open + 1, end)
}

/** O tipo do evento gravado no outbox, pelo que o argumento diz. */
export function outboxEventType(args: string): string | undefined {
  const nameOf = /\bnameof\(\s*(?:[\w.]+\.)?([A-Z]\w*)\s*\)/.exec(args) ?? /\btypeof\(\s*(?:[\w.]+\.)?([A-Z]\w*)\s*\)\s*\.\s*(?:Name|FullName|AssemblyQualifiedName)\b/.exec(args)
  if (nameOf) return nameOf[1]
  const field = /\b(?:[eE]vent_?[tT]ype|[tT]ipo_?[eE]vento|[tT]ipo[A-Z]?\w*|[tT]ype|[mM]essage_?[tT]ype|[eE]vento|[eE]vent_?[nN]ame|[tT]opic|[tT]opico)\s*[:=]\s*(?:"|'|`)([\w.:/-]+)(?:"|'|`)/.exec(args)
  if (field) return field[1]
  for (const m of args.matchAll(/\bnew\s+([A-Z]\w*)\s*(?:<[^>()]*>)?\s*[({]/g)) if (!NOT_EVENT.test(m[1]!)) return m[1]
  // Python e o construtor do registro sem `new`: `OutboxMessage(PedidoCriado(...))`, `OutboxEvent("pedido", "PedidoCriado", ...)`.
  for (const m of args.matchAll(/(?:^|[\s,(])([A-Z][a-z]\w*)\s*\(/g)) if (!NOT_EVENT.test(m[1]!) && /[a-z][A-Z]/.test(m[1]!)) return m[1]
  for (const m of args.matchAll(/(?:"|')([A-Z][a-z]+(?:[A-Z][a-z0-9]*)+|[a-z][a-z0-9]*(?:[._:][a-z0-9]+)+)(?:"|')/g)) return m[1]
  return undefined
}

/**
 * O argumento é só a variável (`_outbox.Add(evento)`, `outbox.save(msg)`): o tipo vem da declaração dela antes, no
 * mesmo trecho (`var evento = new PedidoCriado(...)`; `var msg = new OutboxMessage(nameof(PedidoPago), ...)`).
 */
function declaredType(text: string, index: number, args: string): string | undefined {
  const name = /^\s*(?:@|\$)?([A-Za-z_]\w*)\s*(?:,|$)/.exec(args)?.[1]
  if (!name) return undefined
  const before = text.slice(Math.max(0, index - 2000), index)
  const decl = [...before.matchAll(new RegExp(String.raw`\b${name}\s*(?::\s*[\w<>.]+\s*)?=\s*(?:new\s+|await\s+)?([A-Z]\w*)\s*(?:<[^>()]*>)?\s*([({])`, 'g'))].at(-1)
  if (!decl) return undefined
  if (!NOT_EVENT.test(decl[1]!)) return decl[1]
  const open = Math.max(0, index - 2000) + (decl.index ?? 0) + decl[0].length - 1
  return decl[2] === '(' ? outboxEventType(argsAt(text, open)) : outboxEventType(text.slice(open, open + 800).split(/}\s*;|\n\s*\n/)[0]!)
}

export interface OutboxWrite {
  outbox: string
  type?: string
  index: number
}

// A gravação no outbox, com o `(` da chamada no fim do trecho casado.
const WRITES: readonly { re: RegExp; name: (m: RegExpExecArray) => string }[] = [
  // EF Core: `db.OutboxMessages.Add(`, `_context.Outbox.AddAsync(`, `db.Set<OutboxMessage>().AddRange(`.
  { re: /\.\s*(\w*Outbox\w*)\s*\.\s*(?:Add|AddAsync|AddRange|AddRangeAsync|Attach)\s*\(/g, name: (m) => m[1]! },
  { re: /\bSet\s*<\s*(\w*Outbox\w*)\s*>\s*\(\s*\)\s*\.\s*(?:Add|AddAsync|AddRange|AddRangeAsync)\s*\(/g, name: (m) => m[1]! },
  // Repositório e ORM: `outboxRepository.save(`, `_outbox.Insert(`, `prisma.outbox.create(`, `OutboxMessage.objects.create(`.
  {
    re: /\b(_?\w*[oO]utbox\w*)\s*(?:\.\s*objects)?\s*\.\s*(?:save|saveAll|saveAndFlush|persist|add|insert|insertOne|insertMany|create|createMany|Add|AddAsync|Insert|InsertAsync|Save|SaveAsync|Store|StoreAsync|Enqueue|EnqueueAsync|Append|AppendAsync)\s*\(/g,
    name: (m) => m[1]!
  },
  // SQLAlchemy e o add da unidade de trabalho: `session.add(OutboxMessage(`.
  { re: /\.\s*(?:add|Add|persist)\s*\(\s*(?:new\s+)?(\w*Outbox\w*)\s*\(/g, name: (m) => m[1]! }
]

/** As gravações no outbox de um arquivo de código. */
export function outboxWrites(text: string): OutboxWrite[] {
  if (!/outbox/i.test(text)) return []
  const out: OutboxWrite[] = []
  for (const w of WRITES) {
    for (const m of text.matchAll(w.re)) {
      const outbox = w.name(m as RegExpExecArray).replace(/^_+/, '')
      if (/^(I?Outbox\w*(Service|Publisher|Dispatcher|Processor|Relay|Worker|Job|Options))$/.test(outbox)) continue
      const args = argsAt(text, (m.index ?? 0) + m[0].length - 1)
      out.push({ outbox, type: outboxEventType(args) ?? declaredType(text, m.index ?? 0, args), index: m.index ?? 0 })
    }
  }
  // SQL: `INSERT INTO outbox_messages (id, type, payload) VALUES (@id, 'pedido.criado', @p)`, também em pedaços
  // concatenados (`"INSERT INTO [x].[OutboxMessages] " + "([Id], [Type]) VALUES " + ...`).
  for (const m of text.matchAll(/\bINSERT\s+INTO\s+[`"[]?(?:\w+[`"\]]?\.[`"[]?)?(\w*outbox\w*)[`"\]]?/gi)) {
    const rest = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 600).replace(/["'`]\s*\+\s*@?["'`]/g, ' ')
    const sql = /^\s*\(([^)]*)\)\s*VALUES\s*\(([^)]*)\)/i.exec(rest)
    const cols = sql ? sql[1]!.split(',').map((c) => c.trim().replace(/[`"[\]]/g, '')) : []
    const vals = sql ? sql[2]!.split(',').map((v) => v.trim()) : []
    const at = cols.findIndex((c) => /^(event_?type|type|tipo(_evento)?|message_?type|event_?name)$/i.test(c))
    const literal = at >= 0 ? /^'([^']+)'$/.exec(vals[at] ?? '')?.[1] : undefined
    out.push({ outbox: m[1]!, ...(literal && { type: literal }), index: m.index ?? 0 })
  }
  return out.sort((a, b) => a.index - b.index)
}

// A leitura do outbox pelo worker que despacha.
const READS: readonly { re: RegExp; name: (m: RegExpExecArray) => string }[] = [
  { re: /\.\s*(\w*Outbox\w*)\s*\.\s*(?:Where|OrderBy|OrderByDescending|AsQueryable|AsNoTracking|Take|FirstOrDefaultAsync|ToListAsync|ToList|FromSql\w*)\b/g, name: (m) => m[1]! },
  { re: /\bSet\s*<\s*(\w*Outbox\w*)\s*>\s*\(\s*\)\s*\.\s*(?:Where|OrderBy|AsQueryable|Take|FirstOrDefaultAsync|ToListAsync|FromSql\w*)\b/g, name: (m) => m[1]! },
  { re: /\b(_?\w*[oO]utbox\w*)\s*(?:\.\s*objects)?\s*\.\s*(?:find\w*|get\w*|fetch\w*|list\w*|filter|select\w*|query\w*|Find\w*|Get\w*|Fetch\w*|List\w*|Query\w*|Dequeue\w*|dequeue\w*|claim\w*|Claim\w*|lock\w*|Lock\w*|poll\w*|Poll\w*)\s*\(/g, name: (m) => m[1]! },
  { re: /\bquery\s*\(\s*(\w*Outbox\w*)\s*\)/g, name: (m) => m[1]! },
  { re: /\bFROM\s+[`"[]?(?:\w+[`"\]]?\.[`"[]?)?(\w*outbox\w*)\b/gi, name: (m) => m[1]! }
]

/** Quem despacha: publica, envia ou produz em algum lugar (o barramento, a fila, o tópico, o webhook). */
const DISPATCHES = /\.\s*(?:Publish|Send|Produce|Dispatch|Emit|publish|send|produce|dispatch|emit|basic_publish|sendToQueue|send_message|convertAndSend|Enfileirar|Publicar|Enviar)\w*\s*(?:<[^>()]*>)?\s*\(/

export interface OutboxRelay {
  outbox: string
  /** A classe (ou a função) que lê e despacha. */
  by: string
  index: number
}

/** O worker que lê o outbox e despacha: o arquivo tem a leitura e uma publicação. */
export function outboxRelays(file: string, text: string): OutboxRelay[] {
  if (!/outbox/i.test(text) || !DISPATCHES.test(text)) return []
  const out: OutboxRelay[] = []
  const base = file.split('/').pop()!.replace(/\.\w+$/, '')
  for (const r of READS) {
    for (const m of text.matchAll(r.re)) {
      const before = text.slice(0, m.index ?? 0)
      const cls = [...before.matchAll(/\b(?:class|object|struct)\s+([A-Z]\w*)/g)].at(-1)?.[1]
      const fn = [...before.matchAll(/\b(?:def|function|func)\s+(\w+)/g)].at(-1)?.[1]
      out.push({ outbox: r.name(m as RegExpExecArray).replace(/^_+/, ''), by: cls ?? fn ?? base, index: m.index ?? 0 })
    }
  }
  return out
}

/** O fato da gravação e o do evento gravado, como o messaging devolve os outros produtores. */
export function outboxWriteFacts(file: string, text: string): BackendFact[] {
  return outboxWrites(text).flatMap((w) => {
    const line = lineOf(text, w.index)
    return [
      { kind: 'publish', name: w.outbox, file, line, detail: w.type ? `outbox, mensagem ${w.type}` : 'outbox' },
      ...(w.type ? [{ kind: 'message', name: w.type, file, line, detail: `publicada em ${w.outbox}` }] : [])
    ]
  })
}
