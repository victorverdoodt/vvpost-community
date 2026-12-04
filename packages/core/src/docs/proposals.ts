// Sem node:*: o lint e o sync passam as páginas e o que já leram do catálogo e do código.
import type { DriftItem } from './architecture'
import { headerList } from './page-header'
import { headerPages } from './page-list'

/**
 * Mudança proposta antes do código. Uma proposta é uma página com `type: proposal` e o que ela vai mudar no `affects:`:
 *
 *   ---
 *   type: proposal
 *   id: prop-rastreio
 *   status: aceita              proposta → aceita → feita (ou rejeitada)
 *   affects: connector:correio, route:GET /pedidos/{id}/rastreio, table:rastreios, config:CORREIO_TOKEN
 *   requisitos: req-rastreio
 *   ---
 *
 * Enquanto está aberta (proposta ou aceita), o que o `affects:` cita ainda pode não existir: não é referência quebrada
 * (`doc-affects-missing`), é o que falta fazer (`doc-proposal-pending`, informativo). Quando tudo existe e os
 * requisitos dela têm prova, o lint sugere `status: feita` (`doc-proposal-done`). O `sync --code` diz, em cada
 * pendência que uma proposta aceita previu, qual proposta é: a página dela explica o porquê.
 */

export interface Proposal {
  id: string
  file: string
  status: 'open' | 'accepted' | 'done' | 'rejected'
  /** O status como está escrito. */
  statusText?: string
  affects: string[]
  requirements: string[]
  /** As linhas do cabeçalho, para os achados. */
  lines: { status?: number; affects?: number; start: number }
}

const TYPES = new Set(['proposta', 'proposal', 'rfc'])
const STATUS: Record<string, Proposal['status']> = {
  proposta: 'open',
  proposed: 'open',
  rascunho: 'open',
  draft: 'open',
  aceita: 'accepted',
  accepted: 'accepted',
  aprovada: 'accepted',
  approved: 'accepted',
  'em andamento': 'accepted',
  'in progress': 'accepted',
  feita: 'done',
  done: 'done',
  implementada: 'done',
  implemented: 'done',
  rejeitada: 'rejected',
  rejected: 'rejected',
  descartada: 'rejected'
}

const statusOf = (text: string | undefined): Proposal['status'] => {
  const s = (text ?? '').trim().toLowerCase()
  return STATUS[s] ?? STATUS[s.split(/[\s(,;]/)[0]!] ?? 'open'
}

/** A página é uma proposta aberta (proposta ou aceita): o `affects:` dela fala do que ainda vai existir. */
export function isOpenProposal(fields: Record<string, string>): boolean {
  if (!TYPES.has((fields.type ?? '').trim().toLowerCase())) return false
  const s = statusOf(fields.status)
  return s === 'open' || s === 'accepted'
}

export function proposalsOf(pages: readonly { file: string; text: string }[]): Proposal[] {
  return headerPages(pages).flatMap((p) => {
    const f = p.header.fields
    if (!TYPES.has((f.type ?? '').trim().toLowerCase())) return []
    return [
      {
        id: f.id ?? p.file,
        file: p.file,
        status: statusOf(f.status),
        ...(f.status && { statusText: f.status }),
        affects: headerList(f.affects),
        requirements: headerList(f.requirements),
        lines: {
          ...(p.header.lines['status'] !== undefined && { status: p.header.lines['status'] }),
          ...(p.header.lines['affects'] !== undefined && { affects: p.header.lines['affects'] }),
          start: p.header.start
        }
      }
    ]
  })
}

/** Normaliza um caminho como as rotas do código: parâmetro vira {} e tudo em minúsculas. */
const routePath = (path: string) => {
  const p = path
    .split('?')[0]!
    .replace(/\$\{[^}]*\}|\{[^}]*\}|<[^>]*>|:[A-Za-z_]\w*\??/g, '{}')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
  return p.startsWith('/') ? p || '/' : `/${p}`
}

/** A chave de um item do `affects:` ou de uma pendência: `route GET /pedidos/{}/rastreio`, `table rastreios`. */
export function affectsKey(kind: string, name: string): string {
  const k = kind.trim().toLowerCase()
  if (k === 'route' || k === 'rota' || k === 'call' || k === 'chamada') {
    const n = name.trim()
    const at = n.indexOf(' ')
    const method = at > 0 ? n.slice(0, at).toUpperCase() : '*'
    return `${k === 'rota' ? 'route' : k === 'chamada' ? 'call' : k} ${method} ${routePath(at > 0 ? n.slice(at + 1) : n)}`
  }
  return `${k} ${name.trim()}`
}

const itemKey = (item: string) => {
  const at = item.indexOf(':')
  return at > 0 ? affectsKey(item.slice(0, at), item.slice(at + 1)) : null
}

/** A proposta aceita (ou ainda proposta) que previu este item do código, quando alguma previu. */
export function proposalFor(kind: string, name: string, proposals: readonly Proposal[]): Proposal | undefined {
  const key = affectsKey(kind, name)
  const any = key.replace(/^(route|call) \S+ /, '$1 * ')
  return proposals.find((p) => (p.status === 'open' || p.status === 'accepted') && p.affects.some((a) => { const k = itemKey(a); return k === key || k === any }))
}

/** Uma rota está no catálogo (`GET /x/{}`) ou não. */
export type RouteCheck = (method: string, path: string) => boolean

/**
 * As propostas abertas: o que o `affects:` cita e ainda não existe (doc-proposal-pending), e a aceita em que tudo já
 * existe e os requisitos têm prova (doc-proposal-done). `exists` diz se um item existe: true, false ou undefined
 * (não dá para conferir, conta como feito).
 */
export function proposalsDrift(
  pages: readonly { file: string; text: string }[],
  exists: (item: string) => boolean | undefined,
  proven: (requirement: string) => boolean = () => true
): DriftItem[] {
  const items: DriftItem[] = []
  for (const p of proposalsOf(pages)) {
    if (p.status !== 'open' && p.status !== 'accepted') continue
    const missing = p.affects.filter((a) => exists(a) === false)
    const unproven = p.requirements.filter((r) => !proven(r))
    if (missing.length || unproven.length) {
      items.push({
        code: 'doc-proposal-pending',
        message: `a proposta ${p.id} ainda não está no projeto: ${[...missing, ...unproven.map((r) => `${r} sem prova`)].join(', ')}`,
        hint: 'É a lista do que falta. Quando o código chegar, o sync --code aponta esta proposta em cada pendência que ela previu.',
        file: p.file,
        line: p.lines.affects ?? p.lines.start,
        label: p.id
      })
    } else if (p.status === 'accepted' && (p.affects.length || p.requirements.length)) {
      items.push({
        code: 'doc-proposal-done',
        message: `tudo o que a proposta ${p.id} previu já existe${p.requirements.length ? ' e os requisitos dela têm prova' : ''}`,
        hint: 'Mude para status: done. A página fica como registro; o que era decisão vira ADR.',
        file: p.file,
        line: p.lines.status ?? p.lines.start,
        label: p.id
      })
    }
  }
  return items
}
