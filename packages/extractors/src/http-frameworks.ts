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

/** Spring: `@RequestMapping("/owners")` na classe e `@GetMapping`, `@GetMapping("/{id}")`, `@PostMapping(value = {"/x"})` nos métodos. */
export function springRoutes(text: string): FrameworkRoute[] {
  if (!/@(Get|Post|Put|Patch|Delete)Mapping\b/.test(text)) return []
  const classes = classPrefixes(text, /@RequestMapping\(([^)]*)\)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public\s+|final\s+|abstract\s+)*$/g)
  const out: FrameworkRoute[] = []
  for (const m of text.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping\b(?:\(([^)]*)\))?/g)) {
    const cls = classes.filter((c) => c.at < (m.index ?? 0)).pop()
    out.push({ method: m[1]!.toUpperCase(), path: join(cls?.prefix ?? '', firstString(m[2]) ?? ''), line: lineAt(text, m.index ?? 0) })
  }
  return out
}

const REST: [string, string, string][] = [
  ['index', 'GET', ''],
  ['create', 'POST', ''],
  ['show', 'GET', '/:id'],
  ['update', 'PATCH', '/:id'],
  ['destroy', 'DELETE', '/:id']
]

/** Rails: `config/routes.rb` com `get "x"`, `post "x" => "c#a"`, `resources :x` (as cinco ações REST, com only/except) e o prefixo de `namespace`/`scope`. */
export function railsRoutes(text: string): FrameworkRoute[] {
  const out: FrameworkRoute[] = []
  // A pilha de blocos `do ... end`: cada um com o prefixo que acrescenta (vazio quando não é namespace, scope nem resources).
  const stack: string[] = []
  const prefix = () => join(...stack)
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/#.*$/, '').trim()
    if (!line) return
    const opens = /\bdo(\s*\|[^|]*\|)?\s*$/.test(line)
    const verb = /^(get|post|put|patch|delete|match)\s+(?:(['"])([^'"]+)\2|:(\w+))/.exec(line)
    const res = /^(resources?)\s+:(\w+)(.*)$/.exec(line)
    const scope = /^(namespace|scope)\s+(?:(['"])([^'"]*)\2|:(\w+))?(.*)$/.exec(line)
    if (verb) {
      const path = verb[3] ?? verb[4]!
      const method = verb[1] === 'match' ? (/via:\s*\[?\s*:(\w+)/.exec(line)?.[1] ?? '*') : verb[1]!
      out.push({ method: method === '*' ? '*' : method.toUpperCase(), path: join(prefix(), path), line: i + 1 })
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
      // namespace :admin → /admin; scope "/x" → /x; scope module: "x" (sem caminho) não muda a URL.
      const path = scope[1] === 'namespace' ? (scope[4] ?? scope[3] ?? '') : (scope[3] ?? (/path:\s*(['"])([^'"]*)\1/.exec(scope[5] ?? '')?.[2] ?? ''))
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

/** As rotas dos frameworks acima que o arquivo tem. */
export function frameworkRoutes(file: string, text: string): FrameworkRoute[] {
  if (/\.proto$/i.test(file)) return protoRoutes(text)
  if (/(^|\/)config\/routes(\/[\w-]+)?\.rb$/.test(file)) return railsRoutes(text)
  if (/\.(java|kt)$/i.test(file)) return springRoutes(text)
  if (/\.go$/i.test(file)) return goRoutes(text)
  if (/\.cs$/i.test(file)) return mapGroupRoutes(text)
  if (/\.(ts|js|mjs)$/i.test(file)) return [...nestRoutes(text), ...fileRoutes(file, text)]
  return []
}
