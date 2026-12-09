/**
 * As rotas dos frameworks que precisam de mais que uma linha: o prefixo da classe (NestJS `@Controller`, Spring
 * `@RequestMapping`), o arquivo de rotas do Rails (`config/routes.rb`, com `namespace`, `scope` e `resources`), a rota
 * pelo caminho do arquivo (Next.js e Medusa: `.../api/x/[id]/route.ts` com `export const GET`) e os serviços gRPC do
 * `.proto` (`rpc Metodo(...)` vira `POST /<pacote>.<Servico>/<Metodo>`, como o gRPC chama por HTTP/2). Achados na
 * etapa 5 do Open Backend: nos backends grandes, essas rotas não apareciam.
 */
export interface FrameworkRoute {
  method: string
  path: string
  line: number
  /**
   * A rota foi declarada num roteador que outro arquivo monta com um prefixo (a função Go que recebe o
   * `*gin.RouterGroup`, o `APIRouter` do FastAPI incluído com `include_router`): o caminho é relativo a esse roteador,
   * e a leitura do repositório soma os prefixos das montagens (`RouteMount`).
   */
  scope?: string
}

/**
 * Onde um roteador é montado: `scope` dentro de `parent` (ou na raiz), com o prefixo. O prefixo que vem de uma
 * configuração (`prefix=settings.api_prefix`) fica em `prefixRef` (`api_prefix`), e o valor padrão dela, declarado em
 * outro arquivo (`api_prefix: str = "/api"`), vem como uma montagem só com `prefixRef` e `prefix`, sem `scope`.
 */
export interface RouteMount {
  scope: string
  parent?: string
  prefix: string
  prefixRef?: string
  line: number
}

const lineAt = (text: string, index: number) => text.slice(0, index).split('\n').length
const join = (...parts: string[]) => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`
/** O primeiro texto entre aspas de uma lista de argumentos: `'x'`, `"x"`, `{"x", "y"}` (o primeiro), `value = "x"`. */
const firstString = (args: string | undefined) => (args ? /(['"`])([^'"`]*)\1/.exec(args)?.[2] : undefined)

/** As classes do arquivo com o prefixo que a anotação da classe dá (o texto entre aspas dela). */
function classPrefixes(text: string, annotation: RegExp): { at: number; prefix: string }[] {
  const out: { at: number; prefix: string }[] = []
  for (const m of text.matchAll(/\bclass\s+\w+/g)) {
    // A anotação da classe vem logo antes: até 400 caracteres, sem outra classe no meio.
    const before = text.slice(Math.max(0, (m.index ?? 0) - 400), m.index)
    const last = [...before.matchAll(annotation)].pop()
    const tail = last ? before.slice((last.index ?? 0) + last[0].length) : ''
    out.push({ at: m.index ?? 0, prefix: last && !/\bclass\s/.test(tail) ? (firstString(last[1]) ?? '') : '' })
  }
  return out
}

/** NestJS: `@Controller('artigos')` na classe e `@Get(':slug')`, `@Post()` nos métodos. */
export function nestRoutes(text: string): FrameworkRoute[] {
  if (!/@Controller\(/.test(text)) return []
  const classes = classPrefixes(text, /@Controller\(([^)]*)\)/g)
  const out: FrameworkRoute[] = []
  for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete|Head|Options|All)\(([^)]*)\)/g)) {
    const cls = classes.filter((c) => c.at < (m.index ?? 0)).pop()
    if (!cls) continue
    out.push({ method: m[1] === 'All' ? '*' : m[1]!.toUpperCase(), path: join(cls.prefix, firstString(m[2]) ?? ''), line: lineAt(text, m.index ?? 0) })
  }
  return out
}

/**
 * Spring: `@RequestMapping("/owners")` na classe e `@GetMapping`, `@GetMapping("/{id}")`, `@PostMapping(value = {"/x"})`
 * nos métodos; no método também `@RequestMapping(path = "/x", method = POST)` (ou `RequestMethod.DELETE`, ou a lista
 * `{GET, POST}`).
 */
export function springRoutes(text: string): FrameworkRoute[] {
  if (!/@(Get|Post|Put|Patch|Delete|Request)Mapping\b/.test(text)) return []
  const classes = classPrefixes(text, /@RequestMapping\(([^)]*)\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+|final\s+|abstract\s+)*$/g)
  const out: FrameworkRoute[] = []
  for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping\b(?:\(([^)]*)\))?/g)) {
    const cls = classes.filter((c) => c.at < (m.index ?? 0)).pop()
    out.push({ method: m[1]!.toUpperCase(), path: join(cls?.prefix ?? '', firstString(m[2]) ?? ''), line: lineAt(text, m.index ?? 0) })
  }
  // @RequestMapping num método: o que vem depois dela até o `{` ou `;` não declara classe.
  for (const m of text.matchAll(/@RequestMapping\(([^)]*)\)/g)) {
    const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 400)
    const decl = after.slice(0, Math.max(0, after.search(/[{;]/)) || after.length)
    if (/\b(class|interface|enum|record)\s/.test(decl)) continue
    const methods = [...(/method\s*=\s*(\{[^}]*\}|[\w.]+)/.exec(m[1]!)?.[1] ?? '').matchAll(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map((x) => x[1]!)
    const cls = classes.filter((c) => c.at < (m.index ?? 0)).pop()
    const path = join(cls?.prefix ?? '', firstString(m[1]) ?? '')
    for (const method of methods.length ? methods : ['*']) out.push({ method, path, line: lineAt(text, m.index ?? 0) })
  }
  return out
}

const REST: [string, string, string][] = [
  ['index', 'GET', ''],
  ['create', 'POST', ''],
  ['show', 'GET', '/:id'],
  // update responde em PATCH e em PUT (o Rails gera as duas).
  ['update', 'PATCH', '/:id'],
  ['update', 'PUT', '/:id'],
  ['destroy', 'DELETE', '/:id']
]

/** Rails: `config/routes.rb` com `get "x"`, `post "x" => "c#a"`, `resources :x` (as cinco ações REST, com only/except) e o prefixo de `namespace`/`scope`. */
export function railsRoutes(text: string): FrameworkRoute[] {
  const out: FrameworkRoute[] = []
  // A pilha de blocos `do ... end`: cada um com o prefixo que acrescenta (vazio quando não é namespace, scope nem resources).
  // `collection do` (e `on: :collection`) tira o `/:id` do recurso de cima: a rota é da coleção, não de um item.
  const stack: string[] = []
  const COLLECTION = '\0collection'
  const prefix = (collection = false) => {
    const parts: string[] = []
    for (const s of collection ? [...stack, COLLECTION] : stack) {
      if (s === COLLECTION) {
        if (parts.length && /\/:id$/.test(parts.at(-1)!)) parts[parts.length - 1] = parts.at(-1)!.replace(/\/:id$/, '')
      } else parts.push(s)
    }
    return join(...parts)
  }
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim()
    if (!line) return
    const opens = /\bdo(\s*\|[^|]*\|)?\s*$/.test(line)
    const verb = /^(get|post|put|patch|delete|match)\s+(?:(['"])([^'"]*)\2|:(\w+))/.exec(line)
    const res = /^(resources?)\s+:(\w+)(.*)$/.exec(line)
    const scope = /^(namespace|scope)\s+(?:(['"])([^'"]*)\2|:(\w+))?(.*)$/.exec(line)
    if (/^collection\s+do\b/.test(line)) {
      stack.push(COLLECTION)
      return
    }
    if (verb) {
      const path = verb[3] ?? verb[4]!
      const method = verb[1] === 'match' ? (/via:\s*\[?\s*:(\w+)/.exec(line)?.[1] ?? '*') : verb[1]!
      out.push({ method: method === '*' ? '*' : method.toUpperCase(), path: join(prefix(/on:\s*:collection\b/.test(line)), path), line: i + 1 })
    } else if (res) {
      const base = join(prefix(), res[2]!)
      const only = /only:\s*(?:\[([^\]]*)\]|:(\w+))/.exec(res[3]!)
      const except = /except:\s*(?:\[([^\]]*)\]|:(\w+))/.exec(res[3]!)
      const list = (m: RegExpExecArray | null) => (m ? (m[1] ?? m[2]!).split(',').map((s) => s.trim().replace(/^:/, '')) : undefined)
      const keep = list(only)
      const drop = list(except) ?? []
      for (const [action, method, tail] of REST) {
        if (res[1] === 'resource' && tail) continue
        if ((keep && !keep.includes(action)) || drop.includes(action)) continue
        out.push({ method, path: `${base}${tail}`, line: i + 1 })
      }
      if (opens) stack.push(`${res[2]}${res[1] === 'resources' ? '/:id' : ''}`)
      return
    } else if (scope && opens) {
      // namespace :admin → /admin; scope "/x" e scope :x → /x; scope module: "x" (sem caminho) não muda a URL.
      const path = scope[1] === 'namespace' ? (scope[4] ?? scope[3] ?? '') : (scope[3] ?? scope[4] ?? (/path:\s*(['"])([^'"]*)\1/.exec(scope[5] ?? '')?.[2] ?? ''))
      stack.push(path)
      return
    }
    if (opens) stack.push('')
    else if (/^end\b/.test(line)) stack.pop()
  })
  return out
}

/** Rota pelo arquivo (Next.js App Router, Medusa): `.../app/x/[id]/route.ts` ou `.../api/x/[id]/route.ts` com os métodos exportados. */
export function fileRoutes(file: string, text: string): FrameworkRoute[] {
  const m = /(?:^|\/)(?:app|api)\/(.*?)\/?route\.(?:ts|js|mjs)$/.exec(file)
  if (!m) return []
  const underApi = /(?:^|\/)src\/api\//.test(file) || !/(?:^|\/)app\//.test(file)
  const dir = (/(?:^|\/)app\//.test(file) && !underApi ? file.slice(file.lastIndexOf('app/') + 4) : file.slice(file.lastIndexOf('api/') + 4)).replace(/\/?route\.\w+$/, '')
  const path = join(
    ...dir
      .split('/')
      // (grupo) do Next não entra na URL; [id] e [...slug] são parâmetros.
      .filter((s) => !/^\(.*\)$/.test(s))
      .map((s) => s.replace(/^\[\.{0,3}(\w+)\]$/, ':$1'))
  )
  const out: FrameworkRoute[] = []
  for (const x of text.matchAll(/^export\s+(?:const|(?:async\s+)?function)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/gm))
    out.push({ method: x[1]!, path, line: lineAt(text, x.index ?? 0) })
  return out
}

/** gRPC: `rpc Metodo(Pedido) returns (Resposta)` dentro de `service X` vira `POST /<pacote>.X/Metodo`. */
export function protoRoutes(text: string): FrameworkRoute[] {
  const pkg = /^\s*package\s+([\w.]+)\s*;/m.exec(text)?.[1]
  const out: FrameworkRoute[] = []
  for (const s of text.matchAll(/\bservice\s+(\w+)\s*\{/g)) {
    const start = (s.index ?? 0) + s[0].length
    let depth = 1
    let end = start
    while (end < text.length && depth > 0) {
      if (text[end] === '{') depth++
      else if (text[end] === '}') depth--
      end++
    }
    const body = text.slice(start, end)
    for (const r of body.matchAll(/\brpc\s+(\w+)\s*\(/g))
      out.push({ method: 'POST', path: `/${pkg ? `${pkg}.` : ''}${s[1]}/${r[1]}`, line: lineAt(text, start + (r.index ?? 0)) })
  }
  return out
}

/**
 * Go com grupos (Gitea/macaron, chi): `m.Group("/repos", func() { m.Get("/x") })` e `r.Route("/x", func(r chi.Router) {...})`
 * prefixam as rotas de dentro; `m.Combo("/x").Get(h).Post(h)` é uma rota por método.
 */
export function goRoutes(text: string): FrameworkRoute[] {
  if (!/\.(Group|Route|Combo)\(\s*"/.test(text)) return []
  const out: FrameworkRoute[] = []
  // A pilha dos grupos abertos: o prefixo e a profundidade de chaves em que o bloco do grupo fecha.
  const stack: { prefix: string; depth: number }[] = []
  let depth = 0
  const prefix = () => join(...stack.map((g) => g.prefix))
  const re = /\b\w+\.(Group|Route)\(\s*"([^"]*)"\s*,\s*func\b[^{]*\{|\b\w+\.Combo\(\s*"([^"]*)"\s*\)((?:\s*\.\s*(?:Get|Post|Put|Patch|Delete|Head|Options)\([^()]*(?:\([^()]*\)[^()]*)*\))+)|\b\w+\.(Get|Post|Put|Patch|Delete|Head|Options|Any)\(\s*"([^"]*)"|[{}]/g
  for (const m of text.matchAll(re)) {
    const at = m.index ?? 0
    if (m[0] === '{') depth++
    else if (m[0] === '}') {
      depth--
      while (stack.length && stack.at(-1)!.depth > depth) stack.pop()
    } else if (m[1]) {
      depth++
      stack.push({ prefix: m[2]!, depth })
    } else if (m[3] !== undefined) {
      for (const v of m[4]!.matchAll(/\.\s*(Get|Post|Put|Patch|Delete|Head|Options)\(/g)) out.push({ method: v[1]!.toUpperCase(), path: join(prefix(), m[3]), line: lineAt(text, at) })
    } else if (m[5]) {
      out.push({ method: m[5] === 'Any' ? '*' : m[5].toUpperCase(), path: join(prefix(), m[6]!), line: lineAt(text, at) })
    }
  }
  return out
}

/** ASP.NET Minimal API com grupos: `var api = app.MapGroup("api/catalog")` e `api.MapGet("/items/{id}")`; grupo de grupo soma os prefixos. */
export function mapGroupRoutes(text: string): FrameworkRoute[] {
  if (!/\.MapGroup\(/.test(text)) return []
  const groups = new Map<string, string>()
  for (const g of text.matchAll(/\b(\w+)\s*=\s*(\w+)\.MapGroup\(\s*@?"([^"]*)"/g)) groups.set(g[1]!, join(groups.get(g[2]!) ?? '', g[3]!))
  const out: FrameworkRoute[] = []
  for (const m of text.matchAll(/\b(\w+)\.Map(Get|Post|Put|Patch|Delete)\s*\(\s*@?"([^"]*)"/g)) {
    const base = groups.get(m[1]!)
    if (base !== undefined) out.push({ method: m[2]!.toUpperCase(), path: join(base, m[3]!), line: lineAt(text, m.index ?? 0) })
  }
  return out
}

const ABP_VERBS: [RegExp, string][] = [
  [/^(GetList|GetAll|Get)/, 'GET'],
  [/^(Put|Update)/, 'PUT'],
  [/^(Delete|Remove)/, 'DELETE'],
  [/^(Create|Add|Insert|Post)/, 'POST'],
  [/^Patch/, 'PATCH']
]
const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase()

/**
 * ABP: o application service vira controller por convenção, sem `[Route]` (`BookAppService : ApplicationService` ou
 * `CrudAppService<...>`). A rota é `/api/app/<serviço>` com o nome da classe sem `AppService` em kebab-case, o verbo
 * pelo começo do método (Get, GetList → GET; Update, Put → PUT; Delete, Remove → DELETE; Create, Add, Insert, Post →
 * POST; Patch → PATCH; o resto POST), o parâmetro `id` como `{id}` e o que sobra do nome (sem o verbo e o `Async`) como
 * o último segmento. O `CrudAppService` traz os cinco métodos herdados na linha da classe. A classe com `[Route]` ou
 * `[RemoteService(false)]` fica de fora (a primeira já sai pelos atributos do MVC).
 */
export function abpRoutes(text: string): FrameworkRoute[] {
  if (!/\bclass\s+\w+AppService\b/.test(text)) return []
  const out: FrameworkRoute[] = []
  for (const c of text.matchAll(/\bclass\s+(\w+?)(?:AppService|ApplicationService)\b(?:<[^>{]*>)?\s*:\s*([^{]*)\{/g)) {
    const bases = c[2]!
    if (!/\b(?:ApplicationService|\w*AppService|IApplicationService|I\w+AppService)\b/.test(bases)) continue
    const at = c.index ?? 0
    const attrs = text.slice(Math.max(0, at - 400), at).split(/[;}]/).pop() ?? ''
    if (/\[\s*(?:Route|RemoteService\s*\(\s*(?:false|IsEnabled\s*=\s*false))/.test(attrs)) continue
    const base = `/api/app/${kebab(c[1]!)}`
    const classLine = lineAt(text, at)
    if (/\b(?:Abstract)?KeyedCrudAppService\b|\bCrudAppService\b/.test(bases)) {
      out.push(
        { method: 'GET', path: `${base}/{id}`, line: classLine },
        { method: 'GET', path: base, line: classLine },
        { method: 'POST', path: base, line: classLine },
        { method: 'PUT', path: `${base}/{id}`, line: classLine },
        { method: 'DELETE', path: `${base}/{id}`, line: classLine }
      )
    }
    const open = at + c[0].length - 1
    const body = text.slice(open, blockEnd(text, open))
    // Os métodos públicos de instância no nível da classe (profundidade 1 do corpo).
    let depth = 0
    for (let i = 0; i < body.length; i++) {
      const ch = body[i]
      if (ch === '{') depth++
      else if (ch === '}') depth--
      else if (depth === 1 && ch === 'p' && /^public\b/.test(body.slice(i, i + 7)) && /\W/.test(body[i - 1] ?? ' ')) {
        const sig = /^public\s+(?!static\b|class\b|const\b|enum\b|interface\b|record\b|struct\b)(?:(?:virtual|override|async|new|sealed)\s+)*[\w<>\[\],.?\s]+?\s+(\w+)\s*\(([^)]*)\)/.exec(body.slice(i, i + 600))
        if (!sig || sig[1] === c[1]! + 'AppService' || sig[1] === c[1]! + 'ApplicationService') continue
        const name = sig[1]!.replace(/Async$/, '')
        const verb = ABP_VERBS.find(([re]) => re.test(name))
        const rest = verb ? name.replace(verb[0], '') : name
        const id = /(?:^|,)\s*(?:\[[^\]]*\]\s*)?[\w.<>?]+\s+id\s*(?:[,=]|$)/.test(sig[2]!.trim())
        const path = [base, id ? '{id}' : '', rest ? kebab(rest) : ''].filter(Boolean).join('/')
        out.push({ method: verb?.[1] ?? 'POST', path, line: lineAt(text, open + i) })
      }
    }
  }
  return out
}

/** O corpo de um bloco `{ ... }` a partir do `{` em `open`: o índice depois do `}` que o fecha. */
function blockEnd(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i + 1
  }
  return text.length
}

// Os tipos de roteador que uma função Go recebe para registrar rotas nele (gin, echo, chi, fiber, gorilla/mux).
const GO_ROUTER_TYPE = /\*?\s*(?:gin\.(?:RouterGroup|IRoutes|IRouter|Engine)|echo\.(?:Group|Echo)|chi\.Router|fiber\.Router|mux\.Router)\b/
const GO_VERBS = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|Any|Get|Post|Put|Patch|Delete|Head|Options'

/**
 * Go (gin, echo, chi, fiber) com o roteador passado entre funções: `v1 := r.Group("/api")`, `x := v1.Group("/users")`
 * somam o prefixo no arquivo; a função que recebe o grupo (`func ArticlesRegister(router *gin.RouterGroup)`) declara
 * rotas relativas a ele (`scope` `go:<pacote>.<Funcao>`), e quem a chama com um grupo (`articles.ArticlesRegister(
 * v1.Group("/articles"))`) a monta com o prefixo (`RouteMount`). Rotas com caminho vazio (`router.POST("", h)`) são a raiz
 * do grupo.
 */
export function goScopedRoutes(text: string): { routes: FrameworkRoute[]; mounts: RouteMount[] } {
  const routes: FrameworkRoute[] = []
  const mounts: RouteMount[] = []
  if (!GO_ROUTER_TYPE.test(text) && !/\.Group\(\s*"/.test(text)) return { routes, mounts }
  const pkg = /^\s*package\s+(\w+)/m.exec(text)?.[1] ?? ''
  // import "github.com/x/y/articles" → articles; import a "github.com/x/y" → a.
  const imports = new Map<string, string>()
  for (const block of text.matchAll(/\bimport\s*(?:\(([^)]*)\)|([^\n]*))/g)) {
    for (const m of (block[1] ?? block[2] ?? '').matchAll(/(?:^|\n)\s*(\w+\s+)?"([^"]+)"/g)) {
      const segs = m[2]!.split('/').filter((s) => !/^v\d+$/.test(s))
      const name = segs.at(-1)!.replace(/[^\w].*$/, '')
      imports.set(m[1]?.trim() || name, name)
    }
  }
  const key = (fn: string) => `go:${pkg}.${fn}`
  for (const f of text.matchAll(/^func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(([^)]*)\)[^{\n]*\{/gm)) {
    const fnName = f[1]!
    const start = (f.index ?? 0) + f[0].length - 1
    const end = blockEnd(text, start)
    const body = text.slice(start, end)
    const offset = start
    // As variáveis que são roteadores: o prefixo acumulado e se vêm do parâmetro (rota relativa ao grupo recebido).
    const vars = new Map<string, { prefix: string; scoped: boolean }>()
    for (const p of f[2]!.split(',')) {
      const m = /^\s*(\w+)\s+(.+)$/.exec(p)
      if (m && GO_ROUTER_TYPE.test(m[2]!)) vars.set(m[1]!, { prefix: '', scoped: true })
    }
    const re = new RegExp(
      `\\b(\\w+)\\s*:?=\\s*(?:(\\w+)\\.Group\\(\\s*"([^"]*)"\\s*\\)|(?:gin|echo|fiber|chi)\\.(?:Default|New|NewRouter)\\(\\))|\\b(\\w+)\\.(${GO_VERBS})\\(\\s*"([^"]*)"|\\b(?:(\\w+)\\.)?([A-Z]\\w*)\\(\\s*(\\w+)(?:\\.Group\\(\\s*"([^"]*)"\\s*\\))?\\s*[,)]`,
      'g'
    )
    for (const m of body.matchAll(re)) {
      const line = lineAt(text, offset + (m.index ?? 0))
      if (m[1]) {
        // v := base.Group("/x") ou r := gin.Default()
        const base = m[2] ? vars.get(m[2]) : undefined
        if (m[2] && !base && !/^(r|router|e|app|engine|g)$/.test(m[2])) continue
        vars.set(m[1], { prefix: m[2] ? join(base?.prefix ?? '', m[3]!) : '', scoped: base?.scoped ?? false })
      } else if (m[4]) {
        const v = vars.get(m[4])
        if (!v) continue
        routes.push({ method: m[5] === 'Any' ? '*' : m[5]!.toUpperCase(), path: join(v.prefix, m[6]!), line, ...(v.scoped && { scope: key(fnName) }) })
      } else if (m[8]) {
        // Função(grupo) ou pacote.Função(base.Group("/x")): monta a função com o prefixo.
        const v = vars.get(m[9]!)
        if (!v && m[10] === undefined) continue
        if (m[7] && !imports.has(m[7])) continue
        mounts.push({
          scope: `go:${m[7] ? imports.get(m[7]) : pkg}.${m[8]}`,
          ...(v?.scoped && { parent: key(fnName) }),
          prefix: join(v?.prefix ?? '', m[10] ?? ''),
          line
        })
      }
    }
  }
  return { routes, mounts }
}

const PY_VERBS = 'get|post|put|patch|delete|head|options'

/** O módulo Python do arquivo: `app/api/routes/users.py` → `app.api.routes.users` (o `__init__.py` é o pacote). */
const pyModule = (file: string) => file.replace(/\.py$/i, '').replace(/\/__init__$/, '').split('/').join('.')

/**
 * FastAPI (e Starlette) com roteadores montados: `router = APIRouter(prefix="/x")` e `@router.get("")` declaram rotas
 * relativas ao roteador (`scope` `py:<módulo>:<variável>`); `pai.include_router(modulo.router, prefix="/y")` o monta
 * dentro de outro roteador ou do app (`RouteMount`). O módulo vem dos imports do arquivo (absolutos e relativos). O
 * prefixo que não é texto (`prefix=settings.api_prefix`) não entra.
 */
export function pyScopedRoutes(file: string, text: string): { routes: FrameworkRoute[]; mounts: RouteMount[] } {
  const routes: FrameworkRoute[] = []
  const mounts: RouteMount[] = []
  // O valor padrão de um prefixo de configuração (`api_prefix: str = "/api"` na classe de settings).
  for (const m of text.matchAll(/^\s*(\w*prefix\w*)\s*(?::\s*\w+\s*)?=\s*(['"])(\/[^'"]*)\2\s*$/gim))
    mounts.push({ scope: '', prefix: m[3]!, prefixRef: m[1]!, line: lineAt(text, m.index ?? 0) })
  if (!/\bAPIRouter\(|\binclude_router\(/.test(text)) return { routes, mounts }
  const mod = pyModule(file)
  const pkgOf = (m: string, isInit: boolean) => (isInit ? m : m.split('.').slice(0, -1).join('.'))
  const here = pkgOf(mod, /\/__init__\.py$/i.test(file))
  const absolute = (from: string) => {
    const dots = /^\.*/.exec(from)![0].length
    if (!dots) return from
    const base = here.split('.').slice(0, here.split('.').length - (dots - 1))
    return [...base, from.slice(dots)].filter(Boolean).join('.')
  }
  // alias → o que ele nomeia: um módulo (`a.b.c`) ou um atributo de módulo (`a.b:router`, quando não sabemos qual).
  const imports = new Map<string, string>()
  for (const m of text.matchAll(/^\s*from\s+([.\w]+)\s+import\s+\(?([^)\n]*(?:\n[^)\n]*)*?)\)?\s*$/gm)) {
    for (const part of m[2]!.split(',')) {
      const x = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part)
      if (x) imports.set(x[2] ?? x[1]!, `${absolute(m[1]!)}.${x[1]}`)
    }
  }
  for (const m of text.matchAll(/^\s*import\s+([\w.]+)(?:\s+as\s+(\w+))?/gm)) imports.set(m[2] ?? m[1]!.split('.')[0]!, m[2] ? m[1]! : m[1]!.split('.')[0]!)
  const routers = new Map<string, string>()
  for (const m of text.matchAll(/^\s*(\w+)\s*(?::\s*\w+\s*)?=\s*APIRouter\(([^)]*)\)/gm)) routers.set(m[1]!, /prefix\s*=\s*(['"])([^'"]*)\1/.exec(m[2]!)?.[2] ?? '')
  const apps = new Set([...text.matchAll(/\b(\w+)\s*(?::\s*\w+\s*)?=\s*(?:FastAPI|Starlette)\(/g)].map((m) => m[1]!))
  const key = (v: string) => `py:${mod}:${v}`
  for (const m of text.matchAll(new RegExp(`@(\\w+)\\.(${PY_VERBS}|api_route)\\(\\s*(['"])([^'"]*)\\3`, 'g'))) {
    const prefix = routers.get(m[1]!)
    if (prefix === undefined) continue
    routes.push({ method: m[2] === 'api_route' ? '*' : m[2]!.toUpperCase(), path: join(prefix, m[4]!), line: lineAt(text, m.index ?? 0), scope: key(m[1]!) })
  }
  for (const m of text.matchAll(/\b(\w+)\.include_router\(\s*([\w.]+)([^)]*)\)/g)) {
    const parent = routers.has(m[1]!) ? key(m[1]!) : apps.has(m[1]!) ? undefined : null
    if (parent === null) continue
    // modulo.router (módulo importado), nome importado (atributo de um módulo) ou variável deste arquivo.
    const [head, ...rest] = m[2]!.split('.')
    let child: string | undefined
    if (rest.length && imports.has(head!)) child = `py:${imports.get(head!)}:${rest.join('.')}`
    else if (!rest.length && imports.has(head!)) {
      const full = imports.get(head!)!
      child = `py:${full.split('.').slice(0, -1).join('.')}:${full.split('.').at(-1)}`
    } else if (!rest.length && routers.has(head!)) child = key(head!)
    if (!child) continue
    const ref = /prefix\s*=\s*(?:\w+\.)+(\w+)/.exec(m[3]!)?.[1]
    mounts.push({ scope: child, ...(parent && { parent }), prefix: /prefix\s*=\s*(['"])([^'"]*)\1/.exec(m[3]!)?.[2] ?? '', ...(ref && { prefixRef: ref }), line: lineAt(text, m.index ?? 0) })
  }
  return { routes, mounts }
}

/** As rotas relativas a um roteador montado em outro arquivo e as montagens: Go e FastAPI. */
export function scopedRoutes(file: string, text: string): { routes: FrameworkRoute[]; mounts: RouteMount[] } {
  if (/\.go$/i.test(file)) return goScopedRoutes(text)
  if (/\.py$/i.test(file)) return pyScopedRoutes(file, text)
  return { routes: [], mounts: [] }
}

/** As rotas dos frameworks acima que o arquivo tem. */
export function frameworkRoutes(file: string, text: string): FrameworkRoute[] {
  if (/\.proto$/i.test(file)) return protoRoutes(text)
  if (/(^|\/)config\/routes(\/[\w-]+)?\.rb$/.test(file)) return railsRoutes(text)
  if (/\.(java|kt)$/i.test(file)) return springRoutes(text)
  if (/\.go$/i.test(file)) return goRoutes(text)
  if (/\.cs$/i.test(file)) return [...mapGroupRoutes(text), ...abpRoutes(text)]
  if (/\.(ts|js|mjs)$/i.test(file)) return [...nestRoutes(text), ...fileRoutes(file, text)]
  return []
}
