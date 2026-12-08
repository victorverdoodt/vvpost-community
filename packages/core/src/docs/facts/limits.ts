import type { BackendFact } from '../backend-facts'
import type { RouteAccess } from './access'
import { codeWhere } from './where'

// O extrator (os fatos cache e rate-limit, e os limites e caches de cada rota no route-access) fica nos plugins
// oficiais: packages/extractors/src/limits.ts. Aqui, as políticas ligadas às rotas e o {{> limits}}.

export interface LimitRow {
  kind: 'cache' | 'rate-limit'
  name: string
  /** A tecnologia, o tipo, as requisições e a janela, o tempo de vida. */
  detail: string
  file?: string
  line?: number
  /** As rotas que pedem a política (`GET /cep/{cep}`). */
  routes: string[]
}

type Fact = Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line'> & { id?: string }

/**
 * As políticas de limite e os caches, com as rotas que os pedem. A política declarada pela constante
 * (`AddPolicy(CepEndpoints.Limite, ...)` no Program.cs) e a constante (`const string Limite = "cep"`, o fato `cep` com
 * o id `CepEndpoints.Limite`) são a mesma: fica o nome do texto, com o detalhe mais completo dos dois.
 */
export function limitsModel(facts: readonly Fact[], routes: readonly RouteAccess[] = []): LimitRow[] {
  const limits = facts.filter((f) => f.kind === 'rate-limit' || f.kind === 'rate-limit-ref')
  const withId = limits.filter((f) => f.id)
  const idOf = (ref: string, file?: string) => {
    const hits = withId.filter((f) => f.id === ref || ref.endsWith(`.${f.id}`) || f.id!.endsWith(`.${ref}`))
    return (hits.find((f) => f.file === file) ?? hits[0])?.name
  }
  const rows = new Map<string, LimitRow>()
  const put = (kind: LimitRow['kind'], f: Fact, name: string) => {
    const k = `${kind}:${name}`
    const row = rows.get(k)
    const detail = f.detail ?? ''
    if (!row) rows.set(k, { kind, name, detail, file: f.file, line: f.line, routes: [] })
    else if (detail.length > row.detail.length) Object.assign(row, { detail, file: f.file, line: f.line })
  }
  for (const f of limits) put('rate-limit', f, f.id ? f.name : (idOf(f.name, f.file) ?? f.name))
  for (const f of facts) if (f.kind === 'cache') put('cache', f, f.name)
  const route = (kind: LimitRow['kind'], name: string, label: string) => {
    const k = `${kind}:${name}`
    const row = rows.get(k) ?? { kind, name, detail: kind === 'cache' && name.startsWith('inline') ? '' : '—', routes: [] }
    if (!row.routes.includes(label)) row.routes.push(label)
    rows.set(k, row)
  }
  for (const r of routes) {
    const label = `${r.method} ${r.full}`
    for (const l of r.limits ?? []) route('rate-limit', idOf(l, r.file) ?? l, label)
    for (const c of r.caches ?? []) route('cache', c, label)
  }
  return [...rows.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name))
}

const cell = (s: string) => s.replace(/\|/g, '\\|')

/**
 * `{{> limits [rate-limit|cache]}}`: as políticas de limite e os caches, cada um com o detalhe, as rotas que o pedem e
 * onde está no código. '' sem nenhum.
 */
export function renderLimitsMarkdown(model: readonly LimitRow[], only?: string): string {
  const parts: string[] = []
  const table = (kind: LimitRow['kind'], title: string, head: string) => {
    const rows = model.filter((r) => r.kind === kind)
    if (!rows.length || (only && only !== kind)) return
    parts.push(
      [
        ...(only ? [] : [`**${title}**`, '']),
        `| ${head} | Detalhe | Rotas | Onde |`,
        '| --- | --- | --- | --- |',
        ...rows.map(
          (r) =>
            `| \`${cell(r.name)}\` | ${cell(r.detail || '—')} | ${r.routes.length ? r.routes.slice(0, 8).map((x) => `\`${cell(x)}\``).join(', ') + (r.routes.length > 8 ? ` e mais ${r.routes.length - 8}` : '') : '—'} | ${(r.file && codeWhere(r.file, r.line ?? 1)) || '—'} |`
        )
      ].join('\n')
    )
  }
  table('rate-limit', 'Limites de requisição', 'Política')
  table('cache', 'Cache', 'Chave ou política')
  return parts.join('\n\n')
}

export const LIMIT_SECTIONS = ['rate-limit', 'cache'] as const
