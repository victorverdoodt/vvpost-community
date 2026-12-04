// Sem node:*: o lint passa as páginas, o catálogo e os fatos já lidos.
import type { DriftItem } from './architecture'
import { extendsPath } from './extends'
import { headerList } from './page-header'
import { headerPages, type HeaderPage } from './page-list'
import { affectsKey, isOpenProposal } from './proposals'

/**
 * Decisões (ADR) e o que uma página diz afetar, pelo cabeçalho:
 *
 *   ---
 *   type: adr
 *   id: adr-5
 *   status: aceita
 *   supersedes: adr-2
 *   affects: connector:frete, table:cotacoes, config:FRETE_TOKEN
 *   ---
 *
 * - `supersedes` aponta para outra página pelo id (ou pelo caminho), e a substituída diz isso no status
 *   (`substituída`/`superseded`): o achado `doc-supersedes` acusa o id que não existe e a substituída que segue
 *   aceita.
 * - `affects` cita o catálogo (`connector:`, `endpoint:<conector>/<endpoint>`, `flow:`) e os fatos do código
 *   (`table:`, `config:`, `queue:`...): o achado `doc-affects-missing` acusa o que não existe mais, para a decisão que
 *   fala de algo que saiu do projeto ser revista. Item sem tipo conhecido fica como texto.
 */

export interface AffectsCatalog {
  connectors: ReadonlySet<string>
  /** `conector/endpoint`. */
  endpoints: ReadonlySet<string>
  flows: ReadonlySet<string>
  /** `MÉTODO /caminho` com os parâmetros como {} e em minúsculas, do catálogo; sem ele, `route:` não é conferido. */
  routes?: ReadonlySet<string>
  /** O fato existe no código; undefined quando o tipo não é de fato. */
  fact: (kind: string, name: string) => boolean | undefined
}

/** Status de quem foi substituída. */
const SUPERSEDED = new Set(['substituída', 'substituida', 'superseded', 'obsoleta', 'deprecated', 'substituído', 'substituido'])

const isSuperseded = (status: string | undefined) => !!status && SUPERSEDED.has(status.trim().toLowerCase().split(/[\s(,;]/)[0]!)

export function decisionsDrift(pages: readonly { file: string; text: string }[], catalog: AffectsCatalog): DriftItem[] {
  const all = headerPages(pages)
  const byId = new Map<string, HeaderPage>()
  for (const p of all) if (p.header.fields.id && !byId.has(p.header.fields.id)) byId.set(p.header.fields.id, p)
  const byFile = new Map(all.map((p) => [p.file, p]))
  const items: DriftItem[] = []
  for (const p of all) {
    const line = (key: string) => p.header.lines[key] ?? p.header.start
    for (const target of headerList(p.header.fields.supersedes)) {
      const old = byId.get(target) ?? byFile.get(extendsPath(target, p.file)) ?? byFile.get(target)
      if (!old) {
        items.push({
          code: 'doc-supersedes-missing',
          message: `a página substitui "${target}", que não existe: nenhuma página tem esse id ou caminho`,
          hint: 'Use o id do cabeçalho da página substituída (id: adr-2) ou o caminho dela.',
          file: p.file,
          line: line('supersedes'),
          label: target
        })
      } else if (!isSuperseded(old.header.fields.status)) {
        const label = p.header.fields.id ?? p.file
        items.push({
          code: 'doc-supersedes',
          message: `${old.header.fields.id ?? old.file} foi substituída por ${label}, mas o status dela ${old.header.fields.status ? `é "${old.header.fields.status}"` : 'não diz'}`,
          hint: `Ponha status: superseded (por ${label}) no cabeçalho de ${old.file}.`,
          file: old.file,
          line: old.header.lines['status'] ?? old.header.start,
          label: old.header.fields.id ?? old.file
        })
      }
    }
    // A proposta aberta fala do que ainda vai existir: o que falta é a lista dela (proposals.ts), não referência quebrada.
    if (isOpenProposal(p.header.fields)) continue
    for (const item of headerList(p.header.fields.affects)) {
      const missing = affectsMissing(item, catalog)
      if (!missing) continue
      items.push({
        code: 'doc-affects-missing',
        message: `a página diz afetar ${item}, ${missing}`,
        hint: 'Se saiu de propósito, reveja a página (uma decisão sobre algo que não existe mais pede outra que a substitua); se mudou de nome, troque no affects:.',
        file: p.file,
        line: line('affects'),
        label: item
      })
    }
  }
  return items
}

/** Por que o item do `affects:` não existe, ou null quando existe ou não é um tipo conferido. */
function affectsMissing(item: string, c: AffectsCatalog): string | null {
  if (affectsExists(item, c) !== false) return null
  const kind = item.slice(0, item.indexOf(':')).trim().toLowerCase()
  if (kind === 'connector' || kind === 'conector') return 'um conector que o catálogo não tem'
  if (kind === 'endpoint') return 'um endpoint que o catálogo não tem'
  if (kind === 'flow' || kind === 'fluxo') return 'um fluxo que o projeto não tem'
  if (kind === 'route' || kind === 'rota') return 'uma rota que nenhum endpoint do catálogo tem'
  return 'que o código não tem mais'
}

/** O item do `affects:` existe (true), não existe (false) ou não dá para conferir (undefined: sem tipo, tipo sem fonte). */
export function affectsExists(item: string, c: AffectsCatalog): boolean | undefined {
  const at = item.indexOf(':')
  if (at <= 0) return undefined
  const kind = item.slice(0, at).trim().toLowerCase()
  const name = item.slice(at + 1).trim()
  if (!name) return undefined
  if (kind === 'connector' || kind === 'conector') return c.connectors.has(name)
  if (kind === 'endpoint') return c.endpoints.has(name)
  if (kind === 'flow' || kind === 'fluxo') return c.flows.has(name)
  if (kind === 'route' || kind === 'rota') {
    if (!c.routes) return undefined
    const key = affectsKey('route', name).slice('route '.length)
    return key.startsWith('* ') ? [...c.routes].some((r) => r.slice(r.indexOf(' ')) === key.slice(1)) : c.routes.has(key)
  }
  return c.fact(kind, name)
}
