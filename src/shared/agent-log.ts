import type { AiReviewItem } from './ipc'
import type { AgentCall } from './mcp-activity'

/**
 * Um aviso de revisão no log do agente: fica como "pendente" até sair da lista de revisão, e então
 * registra como saiu (aprovado no painel ou resolvido em outro lugar: editor, Catálogo, linha de comando).
 */
export interface ReviewEntry {
  /** Chave da marca e instante da alteração (para a lista do React). */
  id: string
  item: AiReviewItem
  state: 'pending' | 'approved' | 'resolved'
  /** Quando saiu da lista (ISO 8601). */
  closedAt?: string
}

/** Entradas guardadas na sessão; as pendentes nunca saem pelo teto. */
const MAX_REVIEWS = 100

export const reviewEntryId = (i: AiReviewItem): string => `${i.key}@${i.at}`

/** O aviso do app vale para alterações da IA com arquivo; código do Git ou marca antiga fica só no Catálogo. */
export const showsInLog = (i: AiReviewItem): boolean => Boolean(i.file) && !i.unreviewed

/**
 * Junta a lista de revisão lida do disco às entradas da sessão: o que é novo entra como pendente, o
 * que continua pendente atualiza o item (nome, motivo), e o que sumiu da lista é fechado, como
 * aprovado quando o painel aprovou essa chave, ou como resolvido em outro lugar.
 */
export function applyReviewList(
  entries: readonly ReviewEntry[],
  items: readonly AiReviewItem[],
  now: string,
  approvedHere: ReadonlySet<string> = new Set()
): ReviewEntry[] {
  // Por chave: a IA mexer de novo antes da revisão atualiza a entrada pendente em vez de abrir outra.
  const current = new Map(items.filter(showsInLog).map((i) => [i.key, i]))
  const next = entries.map((e): ReviewEntry => {
    if (e.state !== 'pending') return e
    const item = current.get(e.item.key)
    if (item) return { ...e, id: reviewEntryId(item), item }
    return { ...e, state: approvedHere.has(e.item.key) ? 'approved' : 'resolved', closedAt: now }
  })
  const pending = new Set(next.filter((e) => e.state === 'pending').map((e) => e.item.key))
  for (const [key, item] of current) if (!pending.has(key)) next.push({ id: reviewEntryId(item), item, state: 'pending' })
  if (next.length <= MAX_REVIEWS) return next
  // Passou do teto: saem as fechadas mais antigas.
  let drop = next.length - MAX_REVIEWS
  return next.filter((e) => e.state === 'pending' || drop-- <= 0)
}

/**
 * Uma linha do log: uma chamada do agente, um grupo de leituras seguidas da mesma ferramenta (o agente
 * costuma ler várias vezes antes de mexer) ou um aviso de revisão, na ordem em que aconteceram.
 */
export type LogLine =
  | { kind: 'call'; at: string; call: AgentCall }
  | { kind: 'reads'; at: string; tool: string; calls: AgentCall[] }
  | { kind: 'review'; at: string; review: ReviewEntry }

/** Leitura que entra num grupo: terminou sem erro. A em andamento e a com erro ficam à vista sozinhas. */
const groupable = (c: AgentCall) => c.readOnly === true && c.done && !c.error

/** O log da sessão em ordem de tempo: chamadas pelo início, avisos pelo instante da alteração. */
export function agentLog(calls: readonly AgentCall[], reviews: readonly ReviewEntry[]): LogLine[] {
  const ordered: LogLine[] = [
    ...calls.map((call): LogLine => ({ kind: 'call', at: call.at, call })),
    ...reviews.map((review): LogLine => ({ kind: 'review', at: review.item.at, review }))
  ]
  // sort é estável: no mesmo instante, a chamada (que gravou) vem antes do aviso.
  ordered.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const lines: LogLine[] = []
  for (const line of ordered) {
    const last = lines.at(-1)
    if (line.kind === 'call' && groupable(line.call) && last) {
      if (last.kind === 'reads' && last.tool === line.call.tool) {
        last.calls.push(line.call)
        continue
      }
      if (last.kind === 'call' && groupable(last.call) && last.call.tool === line.call.tool) {
        lines[lines.length - 1] = { kind: 'reads', at: last.at, tool: line.call.tool, calls: [last.call, line.call] }
        continue
      }
    }
    lines.push(line)
  }
  return lines
}

/** Os quatro cantos onde o painel se ancora. */
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
export const CORNERS: readonly Corner[] = ['bottom-right', 'bottom-left', 'top-left', 'top-right']

/** O canto mais perto de onde o painel foi solto (centro do painel na janela). */
export function nearestCorner(x: number, y: number, width: number, height: number): Corner {
  const vertical = y < height / 2 ? 'top' : 'bottom'
  const horizontal = x < width / 2 ? 'left' : 'right'
  return `${vertical}-${horizontal}`
}

export const isCorner = (v: unknown): v is Corner => typeof v === 'string' && (CORNERS as readonly string[]).includes(v)
