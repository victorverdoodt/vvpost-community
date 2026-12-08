import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { normalizePath, type CodeRoute, type HttpMethod } from '../../core/src/docs/code-http'
import { routeCitation } from '../../core/src/docs/facts/shared'
import { API_VERSION_MARK, csharpApiVersions, defaultVersion, expandApiVersion } from './api-versioning'
import { frameworkRoutes, scopedRoutes, type RouteMount } from './http-frameworks'

/**
 * As rotas HTTP que o código declara e as chamadas HTTP que ele faz para fora, lidas do texto, sem rodar nada: os fatos
 * `route` e `call`. Com eles, o lint diz onde o catálogo e o código divergiram (code-route-undocumented,
 * code-route-missing, code-call-undocumented).
 *
 * Os padrões cobrem o comum: Express, Fastify, Koa e Hono (`app.get('/x')`), tabelas de rota
 * (`['GET', '/x']` ou `['GET', /^\/x$/]`), ASP.NET Minimal API (`MapGet("/x")`) e atributos
 * (`[HttpGet("x")]`), Spring (`@GetMapping("/x")`), FastAPI e Flask (`@app.get("/x")`,
 * `@app.route("/x", methods=["POST"])`), Go (`HandleFunc("GET /x")`). Chamadas: `fetch`, `axios`,
 * `got`, `HttpClient` (`GetAsync`, `PostAsJsonAsync`), `requests`, `http.Get`.
 */

const CODE = /\.(cs|ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|rb|php|proto)$/i
const METHODS = 'get|post|put|patch|delete|head|options'

const ROUTE_PATTERNS: { re: RegExp; method: (m: RegExpExecArray) => string; path: (m: RegExpExecArray) => string; skip?: (m: RegExpExecArray) => boolean }[] = [
  // Express, Fastify, Koa, Hono, Gin e afins: app.get('/x', ...), router.post(`/x`), fastify.delete("/x"), r.GET("/x", h).
  // `api.GET('/x')` em maiúsculas é o cliente do openapi-fetch chamando a API, não uma rota: vai para CALL_PATTERNS.
  { re: new RegExp(`\\b(app|router|server|api|fastify|routes?|r|hono|v\\d|m|e|g|group|mux)\\.(${METHODS})\\(\\s*(['"\`])(/[^'"\`]*)\\3`, 'gi'), method: (m) => m[2]!, path: (m) => m[4]!, skip: (m) => m[1] === 'api' && m[2] === m[2]!.toUpperCase() },
  // Tabela de rotas: ['GET', '/x'] ou ['GET', /^\/x$/]
  // O corpo da regex aceita classe com barra (`([^/]+)`, como o agente escreve o parâmetro) e barra escapada.
  { re: /\[\s*['"](GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)['"]\s*,\s*(?:(['"`])(\/[^'"`]*)\2|\/(\^?\\\/(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\n\\[])*?)\/[gimsuy]*\s*[,\]])/g, method: (m) => m[1]!, path: (m) => m[3] ?? regexPath(m[4]!) },
  // ASP.NET Minimal API: MapGet("/x"), MapPost("x")
  { re: /\bMap(Get|Post|Put|Patch|Delete)\s*\(\s*@?"([^"]*)"/g, method: (m) => m[1]!, path: (m) => m[2]! },
  // ASP.NET MVC ([HttpGet("x")] com o [Route] do controller): mvcRoutes, que precisa da classe.
  // Spring (@GetMapping com o @RequestMapping da classe), NestJS, Rails, Next/Medusa, gRPC e grupos: http-frameworks.ts.
  // FastAPI, Flask (2+), Starlette: @app.get("/x"), @router.post("/x")
  { re: new RegExp(`@\\w+\\.(${METHODS})\\(\\s*(['"])(/[^'"]*)\\2`, 'g'), method: (m) => m[1]!, path: (m) => m[3]! },
  // Flask: @app.route("/x", methods=["POST"]) (sem methods, GET)
  { re: /@\w+\.route\(\s*(['"])(\/[^'"]*)\1(?:[^)]*methods\s*=\s*\[\s*['"](\w+)['"])?/g, method: (m) => m[3] ?? 'GET', path: (m) => m[2]! },
  // Go 1.22: mux.HandleFunc("GET /x", ...)
  { re: /\bHandle(?:Func)?\(\s*"(GET|POST|PUT|PATCH|DELETE) (\/[^"]*)"/g, method: (m) => m[1]!, path: (m) => m[2]! }
]

const CALL_PATTERNS: { re: RegExp; method: (m: RegExpExecArray) => string; url: (m: RegExpExecArray) => string }[] = [
  // fetch(`${base}/x`, { method: 'POST' }) e fetch(url + '/x'): o método vem do objeto de opções da mesma linha ou das seguintes.
  { re: /\bfetch\(\s*(?:(['"`])([^'"`]*)\1|([^,)]*?['"`]([^'"`]*)['"`]))/g, method: () => '*', url: (m) => m[2] ?? m[4] ?? '' },
  // axios.get('/x'), got.post(`${base}/x`), http.get, client.put
  // openapi-fetch: api.GET('/pacientes/{id}', { params }), client.POST('/x')
  { re: /\b(?:api|client|\w+Client)\.(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\(\s*(['"`])([^'"`]*)\2/g, method: (m) => m[1]!, url: (m) => m[3]! },
  { re: new RegExp(`\\b(?:axios|got|http|https|client|api|ky|superagent)\\.(${METHODS})\\(\\s*(['"\`])([^'"\`]*)\\2`, 'g'), method: (m) => m[1]!, url: (m) => m[3]! },
  // HttpClient: GetAsync("x"), PostAsJsonAsync($"{base}/x")
  { re: /\.(Get|Post|Put|Patch|Delete)(?:FromJson|AsJson)?Async\s*(?:<[^>]*>)?\(\s*\$?@?"([^"]*)"/g, method: (m) => m[1]!, url: (m) => m[2]! },
  // requests.get("..."), httpx.post(f"{base}/x")
  { re: new RegExp(`\\b(?:requests|httpx|session)\\.(${METHODS})\\(\\s*f?(['"])([^'"]*)\\2`, 'g'), method: (m) => m[1]!, url: (m) => m[3]! }
]

/** /^\/pedidos\/([\w-]+)\/cancelamento$/ → /pedidos/{}/cancelamento */
function regexPath(source: string): string {
  return source
    .replace(/^\^/, '')
    .replace(/\$$/, '')
    .replace(/\(\?<(\w+)>(?:\\.|\[(?:\\.|[^\]])*\]|[^()])*\)/g, '{$1}')
    .replace(/\((?!\?)(?:\\.|\[(?:\\.|[^\]])*\]|[^()])*\)/g, '{}')
    .replace(/\\\//g, '/')
    .replace(/\\(.)/g, '$1')
}


/** O caminho de uma URL de chamada: tira a base (`${BASE}`, `{base}`, http://host) e fica do primeiro / em diante. */
function callPath(url: string): string | null {
  let rest = url.trim()
  rest = rest.replace(/^https?:\/\/[^/]+/, '')
  rest = rest.replace(/^(\$\{[^}]*\}|\{[^}]*\})+/, '')
  if (!rest.startsWith('/')) return null
  return rest.length > 1 ? rest : null
}

/** A rota lida do código; `prefixed` quando o caminho já tem o prefixo do grupo ou da classe (http-frameworks.ts). */
export interface HttpRoute extends CodeRoute {
  prefixed?: boolean
  /** Relativa ao roteador que outro arquivo monta (http-frameworks.ts, RouteMount): a leitura do repositório soma o prefixo. */
  scope?: string
}


const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length

/** As rotas e as chamadas HTTP de um arquivo de código já lido (o sync pelo diff compara o antes e o depois). */
export function httpInText(file: string, text: string): { routes: HttpRoute[]; calls: CodeRoute[]; mounts: RouteMount[]; apiVersionDefault?: string } {
  const routes: HttpRoute[] = []
  const calls: CodeRoute[] = []
  // ASP.NET API Versioning: `v{version:apiVersion}` vira a versão concreta, uma rota por versão (api-versioning.ts).
  const versions = /\.cs$/i.test(file) ? csharpApiVersions(text) : null
  const paths = (raw: string, line: number) => (versions ? expandApiVersion(raw, versions.minimal(line)) : [raw])
  if (versions) routes.push(...mvcRoutes(file, text, versions.mvc))
  // A rota que o framework prefixou (grupo, classe, roteador montado) vale mais que a mesma linha lida sem o prefixo.
  const prefixed = new Set<number>()
  const scoped = scopedRoutes(file, text)
  for (const r of scoped.routes) {
    routes.push({ method: r.method as HttpMethod, path: normalizePath(r.path), file, line: r.line, prefixed: true, ...(r.scope && { scope: r.scope }) })
    prefixed.add(r.line)
  }
  const scopedLines = new Set(prefixed)
  for (const r of frameworkRoutes(file, text)) {
    if (scopedLines.has(r.line)) continue
    for (const path of paths(r.path, r.line)) routes.push({ method: r.method as HttpMethod, path: normalizePath(path), file, line: r.line, prefixed: true })
    prefixed.add(r.line)
  }
  for (const p of ROUTE_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      if (p.skip?.(m as RegExpExecArray)) continue
      const line = lineAt(text, m.index ?? 0)
      if (prefixed.has(line)) continue
      const method = p.method(m as RegExpExecArray).toUpperCase() as HttpMethod
      for (const path of paths(p.path(m as RegExpExecArray), line)) routes.push({ method, path: normalizePath(path), file, line })
    }
  }
  for (const p of CALL_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      const at = callPath(p.url(m as RegExpExecArray))
      if (!at) continue
      let method = p.method(m as RegExpExecArray).toUpperCase()
      if (method === '*') {
        const near = /method\s*:\s*['"](\w+)['"]/i.exec(text.slice(m.index ?? 0, (m.index ?? 0) + 300))
        method = near ? near[1]!.toUpperCase() : 'GET'
      }
      calls.push({ method: method as HttpMethod, path: normalizePath(at), file, line: lineAt(text, m.index ?? 0) })
    }
  }
  return { routes, calls, mounts: scoped.mounts, ...(versions?.configured && { apiVersionDefault: versions.configured }) }
}

/**
 * ASP.NET MVC: `[HttpGet("x")]`, `[HttpGet]` (com ou sem `[Route("x")]` na ação), prefixados pelo `[Route]` do
 * controller (`[controller]` vira o nome da classe sem "Controller", `[action]` o do método). Template que começa
 * com `/` ou `~/` ignora o prefixo. O segmento `v{version:apiVersion}` sai com cada versão da ação (api-versioning.ts).
 */
function mvcRoutes(file: string, text: string, versionsOf: (action: string, cls: string) => string[]): CodeRoute[] {
  const out: CodeRoute[] = []
  const lines = text.split('\n')
  const attrs = (index: number) => {
    let a = index
    while (a > 0 && /^\s*\[/.test(lines[a - 1]!)) a--
    let b = index
    while (b + 1 < lines.length && /^\s*\[/.test(lines[b + 1]!)) b++
    return { block: lines.slice(a, b + 1).join('\n'), after: b + 1 }
  }
  const classes = [...text.matchAll(/^[^\n]*\bclass\s+(\w+)/gm)].map((m) => {
    const line = lineAt(text, m.index ?? 0) - 1
    const block = attrs(line).block
    const route = /\[(?:Route|RoutePrefix)\(\s*@?"([^"]*)"/.exec(block)?.[1] ?? ''
    return { at: m.index ?? 0, prefix: route.replace(/\[controller\]/gi, m[1]!.replace(/Controller$/, '')), block }
  })
  for (const m of text.matchAll(/\[Http(Get|Post|Put|Patch|Delete)\b(?:\s*\(\s*(?:(?:template\s*:\s*)?@?"([^"]*)")?[^)]*\))?(?=\s*[,\]])/g)) {
    const line = lineAt(text, m.index ?? 0)
    const { block, after } = attrs(line - 1)
    let template = m[2] ?? /[[,]\s*Route\(\s*@?"([^"]*)"/.exec(block)?.[1] ?? ''
    const cls = classes.filter((c) => c.at < (m.index ?? 0)).pop()
    const method = /\b(\w+)\s*(?:<[^>]*>)?\s*\(/.exec(lines.slice(after, after + 3).join(' '))?.[1] ?? ''
    // Sem template e sem [Route] na classe (o AppService do ABP, a rota por convenção): o caminho não está no código.
    if (!template && !cls?.prefix) continue
    if (/^~?\//.test(template)) template = template.replace(/^~/, '')
    else template = [cls?.prefix ?? '', template].filter(Boolean).join('/')
    template = template.replace(/\[action\]/gi, method)
    for (const path of expandApiVersion(template, versionsOf(block, cls?.block ?? ''))) out.push({ method: m[1]!.toUpperCase() as HttpMethod, path: normalizePath(path), file, line })
  }
  return out
}

/** As rotas que o código declara e as chamadas HTTP que ele faz para fora (as mesmas do lint code-route-*). */
export const httpSource: FactSource = {
  id: 'http',
  // route-mount: onde um roteador é montado (o prefixo das rotas com scope); a leitura do repositório soma e tira.
  kinds: ['route', 'call', 'route-mount'],
  matches: (file) => CODE.test(file),
  facts(file, text) {
    const http = httpInText(file, text)
    const seen = new Set<string>()
    const out: BackendFact[] = [
      ...http.routes.map((r) => {
        const attributes = { ...(r.scope && { routeScope: r.scope }), ...(r.path.includes(API_VERSION_MARK) && { apiVersionPath: r.path }) }
        return { kind: 'route', name: `${r.method} ${defaultVersion(r.path)}`, file, line: r.line, ...(Object.keys(attributes).length && { attributes }) }
      }),
      // O DefaultApiVersion configurado neste arquivo vale para as rotas sem versão dos outros (read.ts, mountRoutes).
      ...(http.apiVersionDefault ? [{ kind: 'route-mount', name: `api-version-default ${http.apiVersionDefault}`, file, line: 1, attributes: { apiVersionDefault: http.apiVersionDefault } }] : []),
      ...http.mounts.map((m) => ({ kind: 'route-mount', name: `${m.scope} ${m.parent ?? ''} ${m.prefix} ${m.prefixRef ?? ''}`.trim(), file, line: m.line, attributes: { routeScope: m.scope, ...(m.parent && { parent: m.parent }), prefix: m.prefix, ...(m.prefixRef && { prefixRef: m.prefixRef }) } })),
      ...http.calls.map((c) => ({ kind: 'call', name: `${c.method} ${c.path}`, file, line: c.line }))
    ]
    // A mesma rota relativa em dois roteadores montados (GET / de /articles e de /tags) são duas rotas.
    const id = (f: BackendFact) => `${f.kind} ${f.name} ${String(f.attributes?.['routeScope'] ?? '')}`
    return out.filter((f) => !seen.has(id(f)) && !!seen.add(id(f)))
  },
  renameable: ['route'],
  citation: (f) => (f.kind === 'route' || f.kind === 'call' ? routeCitation(f.name) : undefined)
}
