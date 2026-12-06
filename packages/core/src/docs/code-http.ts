import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import type { DriftItem } from './architecture'
import { frameworkRoutes } from './code-http-frameworks'

/**
 * O código no grafo: as rotas HTTP que o código do repositório declara e as chamadas HTTP que ele
 * faz para fora, lidas do texto, sem rodar nada. Com elas, o lint diz onde o catálogo e o código
 * divergiram: rota nova que ninguém documentou (`code-route-undocumented`), endpoint documentado
 * que o código não tem mais (`code-route-missing`) e chamada para fora que nenhum conector
 * descreve (`code-call-undocumented`).
 *
 * Os padrões cobrem o comum: Express, Fastify, Koa e Hono (`app.get('/x')`), tabelas de rota
 * (`['GET', '/x']` ou `['GET', /^\/x$/]`), ASP.NET Minimal API (`MapGet("/x")`) e atributos
 * (`[HttpGet("x")]`), Spring (`@GetMapping("/x")`), FastAPI e Flask (`@app.get("/x")`,
 * `@app.route("/x", methods=["POST"])`), Go (`HandleFunc("GET /x")`). Chamadas: `fetch`, `axios`,
 * `got`, `HttpClient` (`GetAsync`, `PostAsJsonAsync`), `requests`, `http.Get`.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'

export interface CodeRoute {
  method: HttpMethod | '*'
  /** O caminho como o código escreve, com os parâmetros trocados por {}. */
  path: string
  file: string
  line: number
}

export interface CodeHttp {
  routes: CodeRoute[]
  calls: CodeRoute[]
  files: number
}

const SKIP = new Set(['bin', 'obj', 'node_modules', 'dist', 'build', 'out', 'gen', 'generated', '__pycache__', 'coverage', 'vendor', 'target'])
const CODE = /\.(cs|ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|rb|php|proto)$/i
const TEST = /(^|[/\\])(test|tests|__tests__|spec|e2e)([/\\]|$)|\.(test|spec)\.[a-z]+$|Tests?\.cs$/i
const MAX_FILES = 4000
const MAX_BYTES = 256 * 1024
const METHODS = 'get|post|put|patch|delete|head|options'

const ROUTE_PATTERNS: { re: RegExp; method: (m: RegExpExecArray) => string; path: (m: RegExpExecArray) => string; skip?: (m: RegExpExecArray) => boolean }[] = [
  // Express, Fastify, Koa, Hono, Gin e afins: app.get('/x', ...), router.post(`/x`), fastify.delete("/x"), r.GET("/x", h).
  // `api.GET('/x')` em maiúsculas é o cliente do openapi-fetch chamando a API, não uma rota: vai para CALL_PATTERNS.
  { re: new RegExp(`\\b(app|router|server|api|fastify|routes?|r|hono|v\\d|m|e|g|group|mux)\\.(${METHODS})\\(\\s*(['"\`])(/[^'"\`]*)\\3`, 'gi'), method: (m) => m[2]!, path: (m) => m[4]!, skip: (m) => m[1] === 'api' && m[2] === m[2]!.toUpperCase() },
  // Tabela de rotas: ['GET', '/x'] ou ['GET', /^\/x$/]
  { re: /\[\s*['"](GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)['"]\s*,\s*(?:(['"`])(\/[^'"`]*)\2|\/(\^?\\\/(?:[^/\n]|\\\/)*?)\/[gimsuy]*\s*[,\]])/g, method: (m) => m[1]!, path: (m) => m[3] ?? regexPath(m[4]!) },
  // ASP.NET Minimal API: MapGet("/x"), MapPost("x")
  { re: /\bMap(Get|Post|Put|Patch|Delete)\s*\(\s*@?"([^"]*)"/g, method: (m) => m[1]!, path: (m) => m[2]! },
  // ASP.NET MVC ([HttpGet("x")] com o [Route] do controller): mvcRoutes, que precisa da classe.
  // Spring, NestJS, Rails, rota pelo arquivo e gRPC: code-http-frameworks.ts (precisam do prefixo da classe ou do arquivo).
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
    .replace(/\((?!\?:)[^()]*\)/g, '{}')
    .replace(/\\\//g, '/')
    .replace(/\\(.)/g, '$1')
}

/** Caminho comparável: parâmetros como {}, sem barra no fim, sem query, minúsculas. */
export function normalizePath(path: string): string {
  const p = path
    .split('?')[0]!
    .replace(/\$\{[^}]*\}|\{[^}]*\}|<[^>]*>|:[A-Za-z_]\w*\??/g, '{}')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
  return p.startsWith('/') ? p || '/' : `/${p}`
}

/** O caminho de uma URL de chamada: tira a base (`${BASE}`, `{base}`, http://host) e fica do primeiro / em diante. */
function callPath(url: string): string | null {
  let rest = url.trim()
  rest = rest.replace(/^https?:\/\/[^/]+/, '')
  rest = rest.replace(/^(\$\{[^}]*\}|\{[^}]*\})+/, '')
  if (!rest.startsWith('/')) return null
  return rest.length > 1 ? rest : null
}

async function listCode(root: string, skipDirs: readonly string[]): Promise<string[]> {
  const out: string[] = []
  const skip = skipDirs.map((d) => resolve(d))
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 12 || out.length >= MAX_FILES) return
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || SKIP.has(e.name)) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (!skip.includes(resolve(p))) await walk(p, depth + 1)
      } else if (CODE.test(e.name) && !TEST.test(relative(root, p))) out.push(p)
      if (out.length >= MAX_FILES) return
    }
  }
  await walk(root, 0)
  return out
}

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length

/** As rotas e as chamadas HTTP do código em `root` (sem os testes e sem as pastas em skipDirs). */
export async function readCodeHttp(root: string, skipDirs: readonly string[] = []): Promise<CodeHttp> {
  const files = await listCode(root, skipDirs)
  const routes: CodeRoute[] = []
  const calls: CodeRoute[] = []
  for (const path of files) {
    if ((await stat(path).then((s) => s.size).catch(() => Infinity)) > MAX_BYTES) continue
    const text = await readFile(path, 'utf8').catch(() => '')
    if (!text || text.includes('\0')) continue
    const found = httpInText(relative(root, path).split(sep).join('/'), text)
    routes.push(...found.routes)
    calls.push(...found.calls)
  }
  return { routes: dedupe(routes), calls: dedupe(calls), files: files.length }
}

/** As rotas e as chamadas HTTP de um arquivo de código já lido (o sync pelo diff compara o antes e o depois). */
export function httpInText(file: string, text: string): { routes: CodeRoute[]; calls: CodeRoute[] } {
  const routes: CodeRoute[] = []
  const calls: CodeRoute[] = []
  if (/\.cs$/i.test(file)) routes.push(...mvcRoutes(file, text))
  for (const r of frameworkRoutes(file, text)) routes.push({ method: r.method as HttpMethod, path: normalizePath(r.path), file, line: r.line })
  for (const p of ROUTE_PATTERNS) {
    for (const m of text.matchAll(p.re)) {
      if (p.skip?.(m as RegExpExecArray)) continue
      const raw = p.path(m as RegExpExecArray)
      routes.push({ method: p.method(m as RegExpExecArray).toUpperCase() as HttpMethod, path: normalizePath(raw), file, line: lineAt(text, m.index ?? 0) })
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
  return { routes, calls }
}

/**
 * ASP.NET MVC: `[HttpGet("x")]`, `[HttpGet]` (com ou sem `[Route("x")]` na ação), prefixados pelo `[Route]` do
 * controller (`[controller]` vira o nome da classe sem "Controller", `[action]` o do método). Template que começa
 * com `/` ou `~/` ignora o prefixo.
 */
function mvcRoutes(file: string, text: string): CodeRoute[] {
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
    const route = /\[(?:Route|RoutePrefix)\(\s*@?"([^"]*)"/.exec(attrs(line).block)?.[1] ?? ''
    return { at: m.index ?? 0, prefix: route.replace(/\[controller\]/gi, m[1]!.replace(/Controller$/, '')) }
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
    out.push({ method: m[1]!.toUpperCase() as HttpMethod, path: normalizePath(template.replace(/\[action\]/gi, method)), file, line })
  }
  return out
}

function dedupe(list: CodeRoute[]): CodeRoute[] {
  const seen = new Set<string>()
  return list.filter((r) => {
    const k = `${r.method} ${r.path}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export interface CatalogEndpoint {
  connectorId: string
  endpointId: string
  method: string
  /** basePath + path do endpoint, como o catálogo escreve. */
  paths: string[]
  /** O arquivo do conector, para o achado apontar. */
  file: string
  /** O requiresAuth do endpoint, quando o catálogo declara. */
  requiresAuth?: boolean
}

export const same = (a: { method: string; path: string }, b: { method: string; paths: string[] }) =>
  (a.method === '*' || a.method === b.method.toUpperCase()) && b.paths.some((p) => normalizePath(p) === a.path)

/**
 * Onde o catálogo e o código divergiram. Um conector "é deste código" quando ao menos metade dos
 * endpoints dele tem rota no código: só esses entram no `code-route-missing`, e as rotas sem
 * endpoint só são acusadas se houver ao menos um conector deste código (o catálogo que só descreve
 * APIs de terceiros não acusa as rotas da aplicação).
 */
/** Os conectores que são a API deste código: ao menos metade dos endpoints tem rota nele. */
export function ownConnectors(http: CodeHttp, catalog: readonly CatalogEndpoint[]): Set<string> {
  const byConnector = new Map<string, CatalogEndpoint[]>()
  for (const e of catalog) byConnector.set(e.connectorId, [...(byConnector.get(e.connectorId) ?? []), e])
  return new Set(
    [...byConnector.entries()].filter(([, eps]) => eps.filter((e) => http.routes.some((r) => same(r, e))).length * 2 >= eps.length && eps.length > 0).map(([id]) => id)
  )
}

export function codeDrift(http: CodeHttp, catalog: readonly CatalogEndpoint[]): DriftItem[] {
  const items: DriftItem[] = []
  const own = ownConnectors(http, catalog)
  if (!own.size) return items
  for (const r of http.routes) {
    if (catalog.some((e) => same(r, e))) continue
    items.push({
      code: 'code-route-undocumented',
      message: `o código declara ${r.method} ${r.path}, que nenhum endpoint do catálogo descreve`,
      hint: `Documente a rota: edit_project upsertEndpoint no conector ${[...own][0]} (ou sync_openapi, se o conector segue uma spec gerada pelo código).`,
      file: r.file,
      line: r.line,
      label: `${r.method} ${r.path}`
    })
  }
  for (const e of catalog) {
    if (!own.has(e.connectorId) || http.routes.some((r) => same(r, e))) continue
    items.push({
      code: 'code-route-missing',
      message: `o endpoint ${e.connectorId}/${e.endpointId} (${e.method.toUpperCase()} ${e.paths[0]}) não tem rota no código`,
      hint: 'Se a rota saiu do código, tire o endpoint (edit_project deleteEndpoint) ou marque obsoleto; se mudou de caminho, corrija o path.',
      file: e.file,
      label: `${e.connectorId}/${e.endpointId}`,
      connectorId: e.connectorId
    })
  }
  const providers = catalog.filter((e) => !own.has(e.connectorId))
  for (const c of http.calls) {
    if (http.routes.some((r) => r.path === c.path)) continue
    if (providers.some((e) => same(c, e)) || catalog.some((e) => same(c, e))) continue
    items.push({
      code: 'code-call-undocumented',
      message: `o código chama ${c.method} ${c.path}, que nenhum conector descreve`,
      hint: 'Uma integração nova pede um conector (edit_project upsertConnector) com o endpoint que o código chama.',
      file: c.file,
      line: c.line,
      label: `${c.method} ${c.path}`
    })
  }
  return items
}

/** Os endpoints do catálogo com os caminhos que o código escreve (o da URL base, o basePath e o do endpoint). */
export function catalogEndpoints(
  connectors: ReadonlyMap<string, { id: string; endpoints?: readonly { id: string; method: string; path: string; requiresAuth?: boolean }[] }>,
  resolve: (id: string) => { baseUrl?: string; basePath?: string },
  fileOf: (id: string) => string | undefined
): CatalogEndpoint[] {
  return [...connectors.values()].flatMap((c) => {
    let base = ''
    try {
      const r = resolve(c.id)
      const url = /^[a-z]+:\/\/[^/]+(\/[^?#]*)?/i.exec(r.baseUrl ?? '')?.[1] ?? ''
      base = `${url.replace(/\/$/, '')}${(r.basePath ?? '').replace(/\/$/, '')}`
    } catch {
      // Herança quebrada: o validate acusa; aqui vale o caminho do endpoint.
    }
    return (c.endpoints ?? []).map((e) => ({ connectorId: c.id, endpointId: e.id, method: e.method, paths: [e.path, `${base}${e.path}`], file: fileOf(c.id) ?? '', ...(e.requiresAuth !== undefined && { requiresAuth: e.requiresAuth }) }))
  })
}

const ENV_READ = /process\.env\.([A-Z][A-Z0-9_]*)|process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]|os\.environ(?:\.get\(|\[)['"]([A-Z][A-Z0-9_]*)['"]|os\.getenv\(['"]([A-Z][A-Z0-9_]*)['"]|GetEnvironmentVariable\(\s*"([A-Z][A-Z0-9_]*)"|os\.Getenv\("([A-Z][A-Z0-9_]*)"\)/g
const CREDENTIAL_ENV = /(KEY|TOKEN|SECRET|PASSWORD|SENHA)$/

export interface DependencyEnv {
  connectorId: string
  /** A variável de ambiente de onde o código lê o endereço da dependência. */
  url: string
  /** As variáveis de credencial lidas no mesmo arquivo (o mock não confere, mas o código pode exigir). */
  credentials: string[]
}

/**
 * De onde o código lê o endereço de cada dependência: a variável de ambiente lida numa linha que
 * traz o host da baseUrl do conector, ou com o nome da variável da baseUrl ({{TRANSNORTE_URL}}), ou
 * <CONECTOR>_URL. Serve para subir a API apontando as dependências para o mock.
 */
export async function dependencyEnv(root: string, skipDirs: readonly string[], deps: readonly { connectorId: string; baseUrl?: string }[]): Promise<DependencyEnv[]> {
  const files = await listCode(root, skipDirs)
  const found = new Map<string, DependencyEnv>()
  const hostOf = (u?: string) => {
    try {
      return u && !u.includes('{{') ? new URL(u).host : undefined
    } catch {
      return undefined
    }
  }
  for (const file of files) {
    const text = await readFile(file, 'utf8').catch(() => '')
    if (!text.includes('env') && !text.includes('Environment')) continue
    const reads: { name: string; line: string }[] = []
    for (const line of text.split('\n')) {
      for (const m of line.matchAll(ENV_READ)) {
        const name = m.slice(1).find(Boolean)
        if (name) reads.push({ name, line })
      }
    }
    for (const d of deps) {
      if (found.has(d.connectorId)) continue
      const host = hostOf(d.baseUrl)
      const templateVar = /^\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/.exec(d.baseUrl ?? '')?.[1]
      const conventional = `${d.connectorId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_URL`
      const hit = reads.find((r) => (host && r.line.includes(host)) || r.name === templateVar || r.name === conventional)
      if (hit) found.set(d.connectorId, { connectorId: d.connectorId, url: hit.name, credentials: [...new Set(reads.map((r) => r.name).filter((n) => n !== hit.name && CREDENTIAL_ENV.test(n)))] })
    }
  }
  return [...found.values()]
}
