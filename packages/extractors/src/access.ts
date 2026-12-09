import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, DOTNET, lineOf, withoutComments } from '../../core/src/docs/facts/shared'
import { compileMarkers, type AccessMarker, type CompiledMarker, type Requirement, type RouteAccess } from '../../core/src/docs/facts/access'
import { defaultVersion } from './api-versioning'
import { httpInText } from './http'
import { routeLimitsIn } from './limits'
import { chainAfterCall, statementAt } from './statements'

/**
 * Autenticação e acesso por rota, lidos do código: o esquema de autenticação (`auth`), os papéis (`role`) e o que cada
 * rota exige (`route-access`, com os marcadores do projeto em `facts.access`, que chegam pela config do extrator).
 * O modelo, a matriz e o lint ficam no núcleo (packages/core/src/docs/facts/access.ts).
 */

// ---------------------------------------------------------------------------------------------------------------
// Fatos: o esquema de autenticação e os papéis.

/** Um tempo do código em texto curto: `TimeSpan.FromMinutes(15)` → 15 min, `'1h'` → 1h, `timedelta(minutes=5)` → 5 min. */
function duration(text: string): string | undefined {
  const ts = /TimeSpan\.From(Seconds|Minutes|Hours|Days)\(\s*([\d.]+)\s*\)/.exec(text)
  if (ts) return `${ts[2]} ${{ Seconds: 's', Minutes: 'min', Hours: 'h', Days: 'd' }[ts[1] as 'Seconds']}`
  const py = /timedelta\(\s*(seconds|minutes|hours|days)\s*=\s*([\d.]+)/.exec(text)
  if (py) return `${py[2]} ${{ seconds: 's', minutes: 'min', hours: 'h', days: 'd' }[py[1] as 'seconds']}`
  const js = /expiresIn\s*:\s*['"]?(\d+\s*[smhd]?)['"]?/.exec(text)
  return js?.[1]?.replace(/\s/g, '')
}

/** O emissor: um texto fixo ou a chave de configuração que o código lê. */
function issuer(text: string): string | undefined {
  const m = /\b(?:Authority|ValidIssuer|MetadataAddress|issuer|issuerUri|issuer-uri)\s*[=:]\s*(?:"([^"]+)"|'([^']+)'|(?:[\w.]+\.)?\w*[cC]onfig\w*\[\s*"([^"]+)"\s*\]|[\w.]+\.GetValue<string>\(\s*"([^"]+)"\s*\)|process\.env\.(\w+))/.exec(text)
  if (!m) return undefined
  return m[1] ?? m[2] ?? (m[3] ?? m[4] ? `config:${m[3] ?? m[4]}` : `env:${m[5]}`)
}

interface AuthPattern {
  re: RegExp
  name: (m: RegExpExecArray) => string
  label: string
  files?: RegExp
}

const AUTH: readonly AuthPattern[] = [
  { re: /\.AddIdentity(?:Core|ApiEndpoints)?\s*<\s*(\w+)/g, name: () => 'Identity', label: 'ASP.NET Identity', files: DOTNET },
  { re: /\.AddDefaultIdentity\s*<\s*(\w+)/g, name: () => 'Identity', label: 'ASP.NET Identity', files: DOTNET },
  { re: /\.AddBearerToken\(/g, name: () => 'BearerToken', label: 'token de portador do Identity', files: DOTNET },
  { re: /\.AddJwtBearer\(\s*(?:"([^"]+)")?/g, name: (m) => m[1] ?? 'JwtBearer', label: 'JWT', files: DOTNET },
  { re: /\.AddOpenIdConnect\(\s*(?:"([^"]+)")?/g, name: (m) => m[1] ?? 'OpenIdConnect', label: 'OIDC', files: DOTNET },
  { re: /\.AddCookie\(\s*(?:"([^"]+)")?/g, name: (m) => m[1] ?? 'Cookie', label: 'cookie', files: DOTNET },
  { re: /\.AddMicrosoftIdentityWebApi\(/g, name: () => 'MicrosoftIdentityWebApi', label: 'Microsoft Entra ID', files: DOTNET },
  { re: /\.Add(Keycloak\w*)\(/g, name: (m) => m[1]!, label: 'Keycloak', files: DOTNET },
  { re: /\b(?:FallbackPolicy\s*=|SetFallbackPolicy\()/g, name: () => 'FallbackPolicy', label: 'toda rota exige login, menos as anônimas', files: DOTNET },
  { re: /\.oauth2ResourceServer\(/g, name: () => 'OAuth2ResourceServer', label: 'OAuth2 (Spring)' },
  { re: /\.oauth2Login\(/g, name: () => 'OAuth2Login', label: 'OAuth2 login (Spring)' },
  { re: /\.httpBasic\(/g, name: () => 'HttpBasic', label: 'HTTP Basic (Spring)' },
  { re: /\.anyRequest\(\)\s*\.authenticated\(\)/g, name: () => 'FallbackPolicy', label: 'toda rota exige login, menos as liberadas' },
  { re: /\bpassport\.use\(\s*(?:['"]([\w-]+)['"]\s*,\s*)?new\s+(\w+)Strategy\b/g, name: (m) => `passport-${(m[1] ?? m[2]!).toLowerCase()}`, label: 'Passport' },
  { re: /\bJwtModule\.register(?:Async)?\(/g, name: () => 'JwtModule', label: 'JWT (NestJS)' },
  { re: /\bregister\(\s*(?:require\(\s*['"]@fastify\/jwt['"]\s*\)|fastifyJwt|jwt)\s*,/g, name: () => 'fastify-jwt', label: 'JWT (Fastify)' },
  { re: /\bjwt\.sign\(/g, name: () => 'jsonwebtoken', label: 'JWT' },
  { re: /\bNextAuth\(/g, name: () => 'NextAuth', label: 'NextAuth' },
  { re: /\bOAuth2PasswordBearer\(/g, name: () => 'OAuth2PasswordBearer', label: 'OAuth2 (FastAPI)' },
  { re: /['"]rest_framework(?:_simplejwt)?\.authentication\.(\w+)['"]/g, name: (m) => m[1]!, label: 'Django REST framework' },
  { re: /\bdevise\s+:database_authenticatable/g, name: () => 'Devise', label: 'Devise' }
]

const ROLE_PATTERNS: readonly { re: RegExp; names: (m: RegExpExecArray) => string[] }[] = [
  { re: /\[Authorize\([^\]]*?\bRoles\s*=\s*"([^"]+)"/g, names: (m) => m[1]!.split(',') },
  { re: /\b(?:RequireRole|IsInRole)\(\s*((?:"[^"]+"\s*,?\s*)+)\)/g, names: (m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!) },
  { re: /\bhas(?:Any)?Role\(\s*((?:'[^']+'\s*,?\s*)+)\)/g, names: (m) => [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!) },
  { re: /@(?:Secured|RolesAllowed)\(\s*\{?\s*((?:"[^"]+"\s*,?\s*)+)\}?\s*\)/g, names: (m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!.replace(/^ROLE_/, '')) },
  { re: /@Roles\(\s*((?:['"][^'"]+['"]\s*,?\s*)+)\)/g, names: (m) => [...m[1]!.matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]!) },
  { re: /\b(?:has_role|require_role|roles_required|role_required)\(\s*((?:['"][^'"]+['"]\s*,?\s*)+)\)/g, names: (m) => [...m[1]!.matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]!) }
]

/** A política que pede um papel (`AddPolicy("Admin", p => p.RequireRole("Administrador"))`): a matriz liga a política ao papel. */
const POLICY_ROLE = /\.AddPolicy\(\s*"([^"]+)"\s*,\s*\w+\s*=>\s*\w+\s*\.RequireRole\(\s*((?:"[^"]+"\s*,?\s*)+)\)/g

export const accessSource: FactSource = {
  id: 'access',
  kinds: ['auth', 'role'],
  matches: (file) => CODE.test(file),
  facts(file, raw) {
    if (!/[aA]uth|[rR]ole|[sS]ecured|[pP]assport|[jJ]wt|[iI]dentity|[pP]olicy|[cC]ookie|devise/.test(raw)) return []
    const text = C_LIKE.test(file) ? withoutComments(raw) : raw
    const out: BackendFact[] = []
    const seen = new Set<string>()
    const add = (f: BackendFact) => {
      const k = `${f.kind}\u0000${f.name}`
      if (seen.has(k)) return
      seen.add(k)
      out.push(f)
    }
    for (const p of AUTH) {
      if (p.files && !p.files.test(file)) continue
      for (const m of text.matchAll(p.re)) {
        const at = m.index ?? 0
        // As opções vêm logo depois (o lambda de configuração): emissor e validade dali.
        const opts = statementAt(text, at).slice(0, 1500)
        const extra = [issuer(opts) && `emissor ${issuer(opts)}`, duration(opts) && `validade ${duration(opts)}`].filter(Boolean)
        add({ kind: 'auth', name: p.name(m as RegExpExecArray), file, line: lineOf(text, at), detail: [p.label, ...extra].join(', ') })
      }
    }
    const policyRoles = new Map<string, string[]>()
    for (const m of text.matchAll(POLICY_ROLE)) policyRoles.set(m[1]!, [...m[2]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!))
    for (const p of ROLE_PATTERNS) {
      for (const m of text.matchAll(p.re)) {
        for (const name of p.names(m as RegExpExecArray).map((n) => n.trim()).filter(Boolean)) {
          const policies = [...policyRoles].filter(([, roles]) => roles.includes(name)).map(([policy]) => policy)
          add({ kind: 'role', name, file, line: lineOf(text, m.index ?? 0), detail: policies.length ? `papel, pela política ${policies.join(', ')}` : 'papel' })
        }
      }
    }
    return out
  },
  renameable: ['role'],
  citation: (f) => citeByName(f.kind, f.name)
}

interface Found {
  requires: Requirement[]
  anonymous?: boolean
  authenticated?: boolean
  /** As políticas de limite e os caches que o trecho pede (extractors/src/limits.ts). */
  limits?: string[]
  caches?: string[]
}

const list = (s: string, quote = '"'): string[] => [...s.matchAll(new RegExp(`${quote}([^${quote}]+)${quote}`, 'g'))].map((m) => m[1]!)

/** O que um trecho de código (a cadeia da rota, os atributos, os decoradores, o middleware) exige. */
function requirementsIn(text: string, markers: readonly CompiledMarker[]): Found {
  const { limits, caches } = routeLimitsIn(text)
  const found: Found = { requires: [], ...(limits.length && { limits }), ...(caches.length && { caches }) }
  const req = (kind: string, names: string[]) => {
    const clean = names.map((n) => n.trim()).filter(Boolean)
    if (clean.length && !found.requires.some((r) => r.kind === kind && r.names.join() === clean.join())) found.requires.push({ kind, names: clean })
  }
  // ASP.NET
  for (const m of text.matchAll(/\.RequireAuthorization\(\s*([^)]*)\)/g)) {
    const args = m[1]!.trim()
    if (!args) found.authenticated = true
    else if (/=>/.test(args)) {
      const roles = /RequireRole\(([^)]*)\)/.exec(args)
      if (roles) req('role', list(roles[1]!))
      else found.authenticated = true
    } else for (const a of args.split(',')) req('policy', [a.trim().replace(/^"|"$/g, '')])
  }
  if (/\.AllowAnonymous\(\)|\[AllowAnonymous\]/.test(text)) found.anonymous = true
  for (const m of text.matchAll(/\[Authorize(?:\(([^\]]*)\))?\]/g)) {
    const args = m[1] ?? ''
    const rest = args.replace(/Roles\s*=\s*(?:"[^"]*"|[\w.]+)/, '').replace(/AuthenticationSchemes\s*=\s*(?:"[^"]*"|[\w.]+)/, '')
    // Política por texto ou por constante (`[Authorize(PermissionNames.Roles_Delete)]`): a constante vira o nome da permissão no accessModel.
    const policy = /(?:Policy\s*=\s*)?(?:"([^"]+)"|\b((?:\w+\.)*\w+)\b)/.exec(rest.trim())
    const roles = /Roles\s*=\s*(?:"([^"]+)"|((?:\w+\.)*\w+))/.exec(args)
    if (roles) req('role', (roles[1] ?? roles[2]!.split('.').pop()!).split(','))
    if (policy) req('policy', [policy[1] ?? policy[2]!])
    if (!roles && !policy) found.authenticated = true
  }
  // Spring
  for (const m of text.matchAll(/@PreAuthorize\(\s*"([^"]+)"\s*\)/g)) {
    const expr = m[1]!
    for (const r of expr.matchAll(/has(?:Any)?Role\(([^)]*)\)/g)) req('role', list(r[1]!, "'"))
    for (const r of expr.matchAll(/has(?:Any)?Authority\(([^)]*)\)/g)) req('permission', list(r[1]!, "'"))
    if (/isAuthenticated\(\)/.test(expr)) found.authenticated = true
    if (/permitAll\(\)/.test(expr)) found.anonymous = true
  }
  for (const m of text.matchAll(/@(?:Secured|RolesAllowed)\(\s*\{?\s*((?:"[^"]+"\s*,?\s*)+)\}?\s*\)/g)) req('role', list(m[1]!).map((r) => r.replace(/^ROLE_/, '')))
  if (/@PermitAll\b/.test(text)) found.anonymous = true
  // NestJS, Flask, Django, FastAPI e middleware do Express
  for (const m of text.matchAll(/@Roles\(\s*((?:['"][^'"]+['"]\s*,?\s*)+)\)/g)) req('role', list(m[1]!.replace(/"/g, "'"), "'"))
  if (/@Public\(\)|@IsPublic\(\)|@SkipAuth\(\)/.test(text)) found.anonymous = true
  if (/@UseGuards\(|@login_required\b|@jwt_required\b|IsAuthenticated\b/.test(text)) found.authenticated = true
  for (const m of text.matchAll(/@(?:roles_required|roles_accepted|role_required)\(\s*((?:['"][^'"]+['"]\s*,?\s*)+)\)/g)) req('role', list(m[1]!.replace(/"/g, "'"), "'"))
  for (const m of text.matchAll(/@permission_required\(\s*['"]([^'"]+)['"]/g)) req('permission', [m[1]!])
  for (const m of text.matchAll(/\b(?:Depends|Security)\(\s*([\w.]+)(?:\(\s*([^)]*)\))?/g)) {
    const [fn, args] = [m[1]!, m[2] ?? '']
    if (/role/i.test(fn) && args) req('role', list(args.replace(/"/g, "'"), "'"))
    else if (/perm|scope/i.test(fn) && args) req('permission', list(args.replace(/"/g, "'"), "'"))
    else if (/auth|user|token|login|current/i.test(fn)) found.authenticated = true
  }
  for (const m of text.matchAll(/\b(\w*(?:[rR]ole|[pP]ermiss\w*|[pP]erm|[aA]uthorize|[cC]an))\(\s*((?:['"][^'"]+['"]\s*,?\s*)+)\)/g)) {
    if (/^(hasRole|hasAnyRole|RequireRole|IsInRole|has_role|require_role|roles_required|role_required)$/.test(m[1]!)) continue
    req(/role/i.test(m[1]!) ? 'role' : 'permission', list(m[2]!.replace(/"/g, "'"), "'"))
  }
  if (/\b(?:requireAuth|ensureAuth\w*|isAuthenticated|authenticate(?:d|Token|Jwt|User)?|verifyToken|verifyJwt|checkJwt|requireLogin|ensureLoggedIn|authMiddleware|jwtAuth|passport\.authenticate)\b/.test(text)) found.authenticated = true
  // Os marcadores do projeto.
  for (const { re, marker } of markers) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      if (marker.anonymous) found.anonymous = true
      if (marker.authenticated) found.authenticated = true
      if (!marker.requires) continue
      const value = marker.requires.replace(/\$(\d+)|\$<(\w+)>/g, (_, n: string | undefined, g: string | undefined) => (n !== undefined ? (m[Number(n)] ?? '') : (m.groups?.[g!] ?? ''))).trim()
      const at = value.indexOf(':')
      if (at > 0 && value.slice(at + 1)) req(value.slice(0, at), [value.slice(at + 1)])
      else if (value) req('custom', [value])
    }
  }
  return found
}

/** As linhas de anotações (`[...]` ou `@...`) coladas a uma linha, acima e abaixo. */
function annotationBlock(lines: readonly string[], index: number, below = true): string {
  const isAnn = (l: string) => /^\s*(\[|@)/.test(l) || /^\s*$/.test(l)
  let a = index
  while (a > 0 && isAnn(lines[a - 1]!) && index - a < 15) a--
  let b = index
  while (below && b + 1 < lines.length && /^\s*(\[|@)/.test(lines[b + 1]!) && b - index < 15) b++
  return lines.slice(a, b + 1).join('\n')
}

const union = (a?: string[], b?: string[]) => {
  const all = [...new Set([...(a ?? []), ...(b ?? [])])]
  return all.length ? all : undefined
}

const merge = (a: Found, b: Found): Found => ({
  requires: [...a.requires, ...b.requires.filter((r) => !a.requires.some((x) => x.kind === r.kind && x.names.join() === r.names.join()))],
  ...(union(a.limits, b.limits) && { limits: union(a.limits, b.limits) }),
  ...(union(a.caches, b.caches) && { caches: union(a.caches, b.caches) }),
  ...((a.anonymous || b.anonymous) && { anonymous: true }),
  ...((a.authenticated || b.authenticated) && { authenticated: true })
})

const joinPath = (a: string, b: string) => `/${[a, b].map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`

/** O que cada rota de um arquivo exige. As rotas são as mesmas da fonte de rotas (code-http). */
export function routeAccessInText(file: string, raw: string, markers: readonly CompiledMarker[] = []): RouteAccess[] {
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const routes = httpInText(file, raw).routes
  if (!routes.length) return []
  const lines = text.split('\n')
  const out: RouteAccess[] = []
  // ASP.NET Minimal API: os grupos do arquivo, com o prefixo e o que exigem (o do grupo pai incluído).
  const groups = new Map<string, { prefix: string; found: Found; inherited?: boolean }>()
  if (DOTNET.test(file)) {
    const params = new Set([...text.matchAll(/\(\s*this\s+(?:IEndpointRouteBuilder|RouteGroupBuilder|WebApplication|IApplicationBuilder)\s+(\w+)|\bRouteGroupBuilder\s+(\w+)\s*[,)]/g)].map((m) => m[1] ?? m[2]!))
    for (const m of text.matchAll(/\b(?:var|RouteGroupBuilder)\s+(\w+)\s*=\s*(\w+)\s*\.\s*MapGroup\(\s*@?(?:"([^"]*)"|(\w+))\s*\)/g)) {
      const stmt = statementAt(text, m.index ?? 0)
      const parent = groups.get(m[2]!)
      const own = requirementsIn(chainAfterCall(stmt, stmt.indexOf('MapGroup(') + 'MapGroup'.length), markers)
      const fromParam = !parent && params.has(m[2]!) && !/^(app|builder|endpoints|routes)$/.test(m[2]!)
      groups.set(m[1]!, {
        prefix: joinPath(parent?.prefix ?? '', (m[3] ?? (m[4] ? `{${m[4]}}` : '')).replace(/\{(\w+):[^}]*\}/g, '{$1}')),
        found: parent ? merge(parent.found, own) : own,
        ...((parent?.inherited || fromParam) && { inherited: true })
      })
    }
    for (const p of params) if (!groups.has(p) && !/^(app|builder|endpoints|routes)$/.test(p)) groups.set(p, { prefix: '', found: { requires: [] }, inherited: true })
  }
  // Express: `router.use(auth)` vale para as rotas depois dele no arquivo.
  const uses = [...text.matchAll(/\b(?:app|router|server|api|r)\.use\(([^)]*(?:\([^)]*\))?[^)]*)\)/g)].map((m) => ({ at: m.index ?? 0, found: requirementsIn(m[1]!, markers) }))
  const classAt = (index: number) => {
    let last: RegExpExecArray | undefined
    for (const m of text.slice(0, index).matchAll(/^[^\n]*\bclass\s+\w+/gm)) last = m as RegExpExecArray
    if (!last) return ''
    // Só os atributos acima da classe: os de baixo já são do primeiro método (`class X {` seguido de `[HttpGet]`).
    return annotationBlock(lines, lineOf(text, last.index ?? 0) - 1, false)
  }
  for (const r of routes) {
    const lineText = lines[r.line - 1] ?? ''
    const offset = lines.slice(0, r.line - 1).reduce((n, l) => n + l.length + 1, 0)
    let found: Found = { requires: [] }
    let full = defaultVersion(r.path)
    let inherited = false
    const minimal = /\b(\w+)\s*\.\s*Map(?:Get|Post|Put|Patch|Delete|Methods)\s*\(/.exec(lineText)
    if (DOTNET.test(file) && minimal) {
      const at = offset + (minimal.index ?? 0)
      const stmt = statementAt(text, at)
      const group = groups.get(minimal[1]!)
      found = requirementsIn(chainAfterCall(stmt, stmt.indexOf('(')), markers)
      if (group) {
        found = merge(group.found, found)
        // O grupo literal já veio no caminho (mapGroupRoutes); o de parâmetro ou variável, não.
        if (!r.prefixed) full = joinPath(group.prefix, defaultVersion(r.path))
        inherited = !!group.inherited
      }
    } else if (DOTNET.test(file) && /^\s*(?:public\b|(?:public\s+|internal\s+)?(?:(?:abstract|sealed|partial)\s+)*class\s)/.test(lineText)) {
      // ABP: a rota por convenção está na assinatura do método (ou na classe, para os herdados do CrudAppService);
      // os atributos de cima e os da classe valem.
      const own = annotationBlock(lines, r.line - 1, false)
      found = requirementsIn(own, markers)
      if (!found.anonymous && !/\bclass\s/.test(lineText)) found = merge(requirementsIn(classAt(offset), markers), found)
    } else if (/^\s*(\[|@)/.test(lineText)) {
      // Atributo (ASP.NET MVC) ou anotação (Spring, FastAPI, Flask): o bloco da rota, o da classe e a assinatura.
      const own = annotationBlock(lines, r.line - 1)
      const signature = lines.slice(r.line - 1, r.line + 6).join('\n')
      found = merge(requirementsIn(own, markers), requirementsIn(/\.py$/i.test(file) ? signature : '', markers))
      if (!found.anonymous) found = merge(requirementsIn(classAt(offset), markers), found)
    } else {
      // Express, Fastify, Hono: os argumentos entre o caminho e o handler (só a chamada: o JavaScript sem ; não termina a instrução).
      const start = offset + Math.max(0, lineText.search(/\.\w+\(/))
      const stmt = text.slice(start, start + 6000)
      const call = stmt.slice(0, stmt.length - chainAfterCall(stmt, stmt.indexOf('(')).length)
      found = requirementsIn(call.replace(/(?:async\s*)?\([^()]*\)\s*=>[\s\S]*$|function\s*\([\s\S]*$/, ''), markers)
      for (const u of uses) if (u.at < offset) found = merge(u.found, found)
    }
    out.push({
      method: r.method,
      path: defaultVersion(r.path),
      full,
      file,
      line: r.line,
      requires: found.requires,
      ...(found.anonymous && { anonymous: true }),
      ...(found.authenticated && { authenticated: true }),
      ...(inherited && { inherited: true }),
      ...(found.limits && { limits: found.limits }),
      ...(found.caches && { caches: found.caches })
    })
  }
  return out
}


const compiledCache = new Map<string, CompiledMarker[]>()

/**
 * As rotas com o que exigem: um fato `route-access` por rota, com o JSON no detalhe. Sob demanda: só quando a leitura
 * pede o tipo, com os marcadores do projeto (`facts.access`) em `config.access`.
 */
export const routeAccessSource: FactSource = {
  id: 'route-access',
  kinds: ['route-access'],
  onDemand: true,
  matches: (file) => CODE.test(file),
  facts(file, text, config) {
    const markers = (config?.access ?? []) as AccessMarker[]
    const key = JSON.stringify(markers)
    let compiled = compiledCache.get(key)
    if (!compiled) compiledCache.set(key, (compiled = compileMarkers(markers)))
    return routeAccessInText(file, text, compiled).map((r) => ({ kind: 'route-access', name: `${r.method} ${r.full}`, file, line: r.line, detail: JSON.stringify(r) }))
  }
}
