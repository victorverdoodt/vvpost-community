import type { DriftItem } from '../architecture'
import type { BackendFact, FactSource } from '../backend-facts'
import { httpInText, normalizePath, same, type CatalogEndpoint } from '../code-http'
import { C_LIKE, citeByName, CODE, DOTNET, lineOf, withoutComments } from './shared'

/**
 * Autenticação e acesso por rota. Dois fatos citáveis: o esquema de autenticação da API (`auth`: Identity, JWT,
 * OIDC, cookie, com o emissor e a validade quando o código diz) e os papéis (`role`). E a leitura de cada rota com o
 * que ela exige (`[Authorize(Policy)]`, `.RequireAuthorization`, `@PreAuthorize`, middleware, `Depends`, e os
 * marcadores do projeto em `facts.access` do vvpost.docs.json), de onde saem o `{{> access}}` (a matriz papel × rota)
 * e o lint de rota sem política (code-route-unprotected, code-route-auth-mismatch).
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

interface CompiledMarker {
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

interface Found {
  requires: Requirement[]
  anonymous?: boolean
  authenticated?: boolean
}

const list = (s: string, quote = '"'): string[] => [...s.matchAll(new RegExp(`${quote}([^${quote}]+)${quote}`, 'g'))].map((m) => m[1]!)

/** O que um trecho de código (a cadeia da rota, os atributos, os decoradores, o middleware) exige. */
function requirementsIn(text: string, markers: readonly CompiledMarker[]): Found {
  const found: Found = { requires: [] }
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

/** A instrução a partir de `from`, até o `;` fora de parênteses, chaves e textos (a cadeia `.MapGet(...).RequireAuthorization()`). */
function statementAt(text: string, from: number): string {
  let depth = 0
  let quote = ''
  for (let i = from; i < text.length && i < from + 6000; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '(' || c === '{' || c === '[') depth++
    else if (c === ')' || c === '}' || c === ']') {
      if (--depth < 0) return text.slice(from, i)
    } else if (c === ';' && depth === 0) return text.slice(from, i)
  }
  return text.slice(from, from + 6000)
}

/** A cadeia depois da chamada da rota (sem os argumentos, onde o handler pode ter de tudo). */
function chainAfterCall(stmt: string, open: number): string {
  let depth = 0
  for (let i = open; i < stmt.length; i++) {
    if (stmt[i] === '(') depth++
    else if (stmt[i] === ')' && --depth === 0) return stmt.slice(i + 1)
  }
  return ''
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

const merge = (a: Found, b: Found): Found => ({
  requires: [...a.requires, ...b.requires.filter((r) => !a.requires.some((x) => x.kind === r.kind && x.names.join() === r.names.join()))],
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
    let full = r.path
    let inherited = false
    const minimal = /\b(\w+)\s*\.\s*Map(?:Get|Post|Put|Patch|Delete|Methods)\s*\(/.exec(lineText)
    if (DOTNET.test(file) && minimal) {
      const at = offset + (minimal.index ?? 0)
      const stmt = statementAt(text, at)
      const group = groups.get(minimal[1]!)
      found = requirementsIn(chainAfterCall(stmt, stmt.indexOf('(')), markers)
      if (group) {
        found = merge(group.found, found)
        full = joinPath(group.prefix, r.path)
        inherited = !!group.inherited
      }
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
      path: r.path,
      full,
      file,
      line: r.line,
      requires: found.requires,
      ...(found.anonymous && { anonymous: true }),
      ...(found.authenticated && { authenticated: true }),
      ...(inherited && { inherited: true })
    })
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
    parts.push(['| Autenticação | Detalhe | Onde |', '| --- | --- | --- |', ...model.schemes.map((s) => `| \`${cell(s.name)}\` | ${cell(s.detail ?? '')} | \`${cell(s.file)}:${s.line}\` |`)].join('\n'))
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

/** As rotas com o que exigem, pelo leitor dos fatos (cache por arquivo): um fato `route-access` por rota, com o JSON no detalhe. */
export function routeAccessSource(markers: readonly AccessMarker[] = []): FactSource {
  const compiled = compileMarkers(markers)
  return {
    id: `route-access:${JSON.stringify(markers)}`,
    kinds: ['route-access'],
    matches: (file) => CODE.test(file),
    facts: (file, text) => routeAccessInText(file, text, compiled).map((r) => ({ kind: 'route-access', name: `${r.method} ${r.full}`, file, line: r.line, detail: JSON.stringify(r) }))
  }
}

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
