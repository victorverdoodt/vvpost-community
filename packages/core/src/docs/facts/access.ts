import type { DriftItem } from '../architecture'
import type { BackendFact } from '../backend-facts'
import { normalizePath, same, type CatalogEndpoint } from '../code-http'
import { codeWhere } from './where'

/**
 * Autenticação e acesso por rota. Dois fatos citáveis: o esquema de autenticação da API (`auth`: Identity, JWT,
 * OIDC, cookie, com o emissor e a validade quando o código diz) e os papéis (`role`). E a leitura de cada rota com o
 * que ela exige (`[Authorize(Policy)]`, `.RequireAuthorization`, `@PreAuthorize`, middleware, `Depends`, e os
 * marcadores do projeto em `facts.access` do vvpost.docs.json), de onde saem o `{{> access}}` (a matriz papel × rota)
 * e o lint de rota sem política (code-route-unprotected, code-route-auth-mismatch).
 */
// O extrator (auth, role e route-access) fica nos plugins oficiais: packages/extractors/src/access.ts.

// ---------------------------------------------------------------------------------------------------------------
// O que cada rota exige.

/** Uma exigência: qualquer um dos nomes satisfaz (`[Authorize(Roles = "A,B")]` é A ou B). */
export interface Requirement {
  kind: 'policy' | 'role' | 'permission' | string
  names: string[]
}

export interface RouteAccess {
  method: string
  /** O caminho como a fonte de rotas lê (o do arquivo); `full` com o prefixo do grupo, quando está no mesmo arquivo. */
  path: string
  full: string
  file: string
  line: number
  requires: Requirement[]
  anonymous?: boolean
  authenticated?: boolean
  /** O grupo vem de outro arquivo (parâmetro do método): o que ele exige não dá para ler daqui. */
  inherited?: boolean
  /** As políticas de limite (`.RequireRateLimiting(x)`, `@Throttle`) e os caches (`.CacheOutput`, `[OutputCache]`) da rota. */
  limits?: string[]
  caches?: string[]
}

/** Um marcador do projeto (`facts.access` no vvpost.docs.json): `.ExigePaciente(Secao.X)` exige `secao:X`. */
export interface AccessMarker {
  regex: string
  /** A exigência, com $1 e $<nome> para os grupos: `secao:$1`, `permission:$1`, `role:Medico`. */
  requires?: string
  authenticated?: boolean
  anonymous?: boolean
  flags?: string
}

export interface CompiledMarker {
  re: RegExp
  marker: AccessMarker
}

export function compileMarkers(markers: readonly AccessMarker[] | undefined, issues: string[] = []): CompiledMarker[] {
  const out: CompiledMarker[] = []
  for (const [i, marker] of (markers ?? []).entries()) {
    try {
      out.push({ re: new RegExp(marker.regex, `g${(marker.flags ?? '').replace(/[^imsu]/g, '')}`), marker })
    } catch (err) {
      issues.push(`facts.access[${i}]: expressão inválida (${(err as Error).message})`)
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------------------------
// A matriz e o lint.

export interface AccessModel {
  routes: RouteAccess[]
  /** Os papéis (fatos `role` e os de `facts.roles`), na ordem da matriz. */
  roles: string[]
  /** Papel → as exigências que ele satisfaz (`permission:pacientes.*`, `secao:*`, `policy:Admin`). */
  grants: Map<string, string[]>
  /** Os papéis declarados em facts.roles: o que não está na lista deles é "não pode", e não "não sei". */
  declared: Set<string>
  /** Toda rota sem marcação exige login (FallbackPolicy, anyRequest().authenticated()). */
  fallback: boolean
  /** Os esquemas de autenticação (fatos `auth`). */
  schemes: { name: string; detail?: string; file: string; line: number }[]
}

export function accessModel(routes: readonly RouteAccess[], facts: readonly (Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line'> & { id?: string })[], roles: Readonly<Record<string, readonly string[]>> = {}): AccessModel {
  const grants = new Map<string, string[]>(Object.entries(roles).map(([r, g]) => [r, [...g]]))
  for (const f of facts) {
    if (f.kind !== 'role') continue
    const g = grants.get(f.name) ?? []
    g.push(`role:${f.name}`)
    for (const p of /pela política (.+)$/.exec(f.detail ?? '')?.[1]?.split(',') ?? []) g.push(`policy:${p.trim()}`)
    grants.set(f.name, g)
  }
  // A permissão citada pela constante (`Permissoes.TimesGerir`) vira o código dela (`times.gerir`), como o fato.
  const byId = new Map(facts.filter((f) => f.kind === 'permission' && f.id).map((f) => [f.id!, f.name]))
  const named = (r: RouteAccess): RouteAccess => ({ ...r, requires: r.requires.map((q) => ({ ...q, names: q.names.map((n) => byId.get(n) ?? byId.get(n.split('.').slice(-2).join('.')) ?? n) })) })
  const schemes = facts.filter((f) => f.kind === 'auth').map((f) => ({ name: f.name, ...(f.detail && { detail: f.detail }), file: f.file, line: f.line }))
  const seen = new Set<string>()
  const unique = routes.map(named).filter((r) => {
    const k = `${r.method} ${r.full} ${r.file}`
    return !seen.has(k) && !!seen.add(k)
  })
  return {
    routes: unique.sort((a, b) => a.full.localeCompare(b.full) || a.method.localeCompare(b.method)),
    roles: [...grants.keys()],
    grants,
    declared: new Set(Object.keys(roles)),
    fallback: schemes.some((s) => s.name === 'FallbackPolicy'),
    schemes
  }
}

const glob = (pattern: string) => new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i')

/** O papel satisfaz a exigência: um dos nomes casa com o que o papel ganha. undefined quando o papel não diz nada desse tipo. */
function grants(model: AccessModel, role: string, req: Requirement): boolean | undefined {
  const g = model.grants.get(role) ?? []
  if (req.kind === 'role') return req.names.some((n) => n.toLowerCase() === role.toLowerCase()) || req.names.some((n) => g.some((x) => glob(x).test(`role:${n}`)))
  const known = g.some((x) => x.toLowerCase().startsWith(`${req.kind.toLowerCase()}:`))
  const hit = req.names.some((n) => g.some((x) => glob(x).test(`${req.kind}:${n}`)))
  if (hit) return true
  return known || model.declared.has(role) || req.kind === 'policy' ? false : undefined
}

const describe = (r: Requirement) => `${r.kind === 'custom' ? '' : `${r.kind}:`}${r.names.join(' ou ')}`

/** O texto de "Exige" de uma rota. */
export function accessLabel(r: RouteAccess, fallback = false): string {
  if (r.anonymous) return 'anônima'
  const parts = r.requires.map(describe)
  if (parts.length) return parts.join(' e ')
  if (r.authenticated || fallback) return 'login'
  return r.inherited ? 'do grupo (outro arquivo)' : 'nada'
}

const cell = (s: string) => s.replace(/\|/g, '\\|')

/**
 * `{{> access [prefixo]}}`: uma linha por rota (o prefixo filtra pelo começo do caminho), com o que ela exige e, quando
 * o projeto tem papéis, uma coluna por papel (✓ pode, — não pode, ? o papel não diz). Antes da tabela, os esquemas de
 * autenticação. '' sem nenhuma rota.
 */
export function renderAccessMarkdown(model: AccessModel, prefix = ''): string {
  const routes = model.routes.filter((r) => !prefix || r.full.startsWith(prefix) || r.path.startsWith(prefix))
  if (!routes.length) return ''
  const roles = model.roles.slice(0, 12)
  const parts: string[] = []
  if (model.schemes.length && !prefix) {
    parts.push(['| Autenticação | Detalhe | Onde |', '| --- | --- | --- |', ...model.schemes.map((s) => `| \`${cell(s.name)}\` | ${cell(s.detail ?? '')} | ${codeWhere(s.file, s.line) ?? '—'} |`)].join('\n'))
  }
  const mark = (r: RouteAccess, role: string) => {
    if (r.anonymous) return '✓'
    if (!r.requires.length) return r.authenticated || model.fallback ? '✓' : r.inherited ? '?' : '✓'
    const each = r.requires.map((q) => grants(model, role, q))
    return each.every((x) => x === true) ? '✓' : each.some((x) => x === false) ? '—' : '?'
  }
  parts.push(
    [
      `| Rota | Exige |${roles.map((r) => ` ${cell(r)} |`).join('')}`,
      `| --- | --- |${roles.map(() => ' :-: |').join('')}`,
      ...routes.map((r) => `| \`${r.method} ${cell(r.full)}\` | ${cell(accessLabel(r, model.fallback))} |${roles.map((role) => ` ${mark(r, role)} |`).join('')}`)
    ].join('\n')
  )
  return parts.join('\n\n')
}

/** Os achados de acesso: rota sem nada que exija login e que o catálogo não marca como pública, e o desacordo com o catálogo. */
export function accessDrift(model: AccessModel, catalog: readonly (CatalogEndpoint & { requiresAuth?: boolean })[], fromRoot: (file: string) => string): DriftItem[] {
  // Uma API sem nenhum esquema de autenticação nem exigência é pública: não há o que acusar.
  if (!model.schemes.length && !model.routes.some((r) => r.requires.length || r.authenticated)) return []
  const out: DriftItem[] = []
  for (const r of model.routes) {
    if (r.inherited) continue
    const path = normalizePath(r.full)
    const endpoint = catalog.find((e) => same({ method: r.method, path }, e) || e.paths.some((p) => normalizePath(p).endsWith(path) && path !== '/' && (r.method === '*' || r.method === e.method.toUpperCase())))
    const protectedInCode = !r.anonymous && (r.requires.length > 0 || !!r.authenticated || model.fallback)
    const label = `${r.method} ${r.full}`
    if (!protectedInCode && !r.anonymous && endpoint?.requiresAuth !== false) {
      out.push({
        code: 'code-route-unprotected',
        message: `a rota ${label} não exige login nem política no código, e o catálogo não diz que ela é pública`,
        hint: endpoint
          ? `Exija a autorização na rota (RequireAuthorization, [Authorize], o marcador do projeto em facts.access) ou marque o endpoint ${endpoint.connectorId}/${endpoint.endpointId} com "requiresAuth": false.`
          : 'Exija a autorização na rota, ou descreva-a no catálogo com "requiresAuth": false se ela é pública de propósito.',
        file: fromRoot(r.file),
        line: r.line,
        label
      })
    } else if (endpoint && endpoint.requiresAuth !== undefined && endpoint.requiresAuth !== protectedInCode) {
      out.push({
        code: 'code-route-auth-mismatch',
        message: endpoint.requiresAuth
          ? `o catálogo diz que ${endpoint.connectorId}/${endpoint.endpointId} exige credencial, mas a rota ${label} é anônima no código`
          : `o catálogo diz que ${endpoint.connectorId}/${endpoint.endpointId} é público, mas a rota ${label} exige ${accessLabel(r, model.fallback)} no código`,
        hint: 'Acerte o requiresAuth do endpoint (o vvpost run confere o 401 sem credencial) ou a autorização da rota.',
        file: fromRoot(r.file),
        line: r.line,
        label
      })
    }
  }
  return out
}

/** As rotas com o que exigem, dos fatos `route-access` dos extratores (o JSON da rota no detalhe). */
export function routesFromFacts(facts: readonly BackendFact[]): RouteAccess[] {
  const out: RouteAccess[] = []
  for (const f of facts) {
    if (f.kind !== 'route-access') continue
    try {
      out.push(JSON.parse(f.detail ?? '') as RouteAccess)
    } catch {
      /* detalhe estragado */
    }
  }
  return out
}
