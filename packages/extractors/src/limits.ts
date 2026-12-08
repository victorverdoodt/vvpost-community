import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, lineOf, withoutComments } from '../../core/src/docs/facts/shared'
import { statementAt } from './statements'

/**
 * Cache e limites. Dois fatos citáveis:
 *
 * - `cache`: a chave de cache que o código grava, com o parâmetro trocado por `{}` (`cache:cep:{}`), a tecnologia e o
 *   tempo de vida (`IMemoryCache`, `IDistributedCache`, `HybridCache`, Redis, cache-manager, Django), as políticas do
 *   OutputCache e os caches do Spring (`@Cacheable("produtos")`).
 * - `rate-limit`: a política de limite (`AddRateLimiter` com `AddPolicy`/`AddFixedWindowLimiter`, express-rate-limit,
 *   o ThrottlerModule do NestJS, o Limiter do slowapi, o `@RateLimiter` do Resilience4j), com o tipo, as requisições e
 *   a janela. A constante que dá nome à política (`public const string Limite = "cep"`) vira o id do fato, para a rota
 *   que exige `.RequireRateLimiting(Limite)` achar a política (extractors/src/access.ts lê o que cada rota exige).
 */

const UNITS: Record<string, string> = { Milliseconds: 'ms', Seconds: 's', Minutes: 'min', Hours: 'h', Days: 'd' }

/** As durações escritas no trecho (`TimeSpan.FromDays(7)`, `timedelta(minutes=5)`, `ttl: 60000`), legíveis. */
function durations(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/TimeSpan\.From(Milliseconds|Seconds|Minutes|Hours|Days)\(\s*([\d.]+)\s*\)/g)) out.push(`${m[2]} ${UNITS[m[1]!]}`)
  for (const m of text.matchAll(/timedelta\(\s*(seconds|minutes|hours|days)\s*=\s*([\d.]+)/g)) out.push(`${m[2]} ${UNITS[`${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)}`]}`)
  return [...new Set(out)]
}

/** A chave com os parâmetros trocados por `{}`: `$"cep:{cep}"`, `` `user:${id}` ``, `f"user:{id}"`, `"user:" + id`. */
function cacheKey(raw: string): string | undefined {
  const m = /^(?:\$|f)?(["'`])((?:[^"'`\\]|\\.)*)\1(\s*\+[\s\S]*)?$/.exec(raw.trim())
  if (!m) return undefined
  const key = (m[2]!.replace(/\$?\{[^}]*\}/g, '{}') + (m[3] ? '{}' : '')).trim()
  return key && key.length <= 120 ? key : undefined
}

/** O corpo da chamada que abre no parêntese em `open` (sem os parênteses). */
function callBody(text: string, open: number): string {
  let depth = 0
  for (let i = open; i < text.length && i < open + 20000; i++) {
    if (text[i] === '(') depth++
    else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i)
  }
  return ''
}

/** As requisições e a janela de um limite: `PermitLimit = 30`, `cfg.GetValue("Limites:X", 30)`, `Window = TimeSpan.FromMinutes(1)`. */
function limitOf(text: string): string {
  const permit = /\b(?:PermitLimit|TokenLimit)\s*=\s*(?:(\d+)|[\w.]*GetValue(?:<\w+>)?\(\s*"([^"]+)"\s*,\s*(\d+)\s*\))/.exec(text)
  const count = permit ? (permit[1] ?? `${permit[3]} (${permit[2]})`) : /\b(?:max|limit|points)\s*:\s*(\d+)/.exec(text)?.[1]
  const window = /\b(?:Window|ReplenishmentPeriod)\s*=\s*TimeSpan\.From(\w+)\(\s*([\d.]+)\s*\)/.exec(text)
  const ms = /\b(?:windowMs|ttl|duration)\s*:\s*([\d_ *]+)/.exec(text)?.[1]
  const per = window ? `${window[2]} ${UNITS[window[1]!]}` : ms ? msText(ms) : undefined
  return [count && `${count} req`, per && `por ${per}`].filter(Boolean).join(' ')
}

function msText(expr: string): string | undefined {
  const parts = expr.replace(/_/g, '').split('*').map((s) => Number(s.trim()))
  if (parts.some((n) => !Number.isFinite(n))) return undefined
  const ms = parts.reduce((a, b) => a * b, 1)
  return ms % 3_600_000 === 0 ? `${ms / 3_600_000} h` : ms % 60_000 === 0 ? `${ms / 60_000} min` : ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`
}

const LIMITER = /\bAdd(FixedWindow|SlidingWindow|TokenBucket|Concurrency)Limiter\(\s*(?:policyName\s*:\s*)?(?:"([^"]+)"|((?:\w+\.)*\w+))/g
const KIND_PT: Record<string, string> = { FixedWindow: 'janela fixa', SlidingWindow: 'janela deslizante', TokenBucket: 'balde de fichas', Concurrency: 'concorrência' }

function rateLimits(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  const add = (name: string | undefined, index: number, detail: string, id?: string, kind = 'rate-limit') => {
    if (!name || out.some((f) => f.name === name)) return
    out.push({ kind, name, file, line: lineOf(text, index), ...(detail && { detail }), ...(id && { id }) })
  }
  // A política declarada por uma constante de outra classe (`AddPolicy(CepEndpoints.Limite, ...)`): o nome de verdade
  // está na constante, noutro arquivo. Fica como referência interna (rate-limit-ref), que o {{> limits}} junta à política.
  const declare = (literal: string | undefined, constant: string | undefined, index: number, detail: string) =>
    literal ? add(literal, index, detail) : constant?.includes('.') ? add(constant, index, detail, undefined, 'rate-limit-ref') : add(constant, index, detail)
  // ASP.NET: o AddRateLimiter com as políticas dentro.
  for (const m of text.matchAll(/\bAddRateLimiter\(/g)) {
    const start = (m.index ?? 0) + m[0].length - 1
    const body = callBody(text, start)
    for (const p of body.matchAll(/\bAddPolicy(?:<[^>]*>)?\(\s*(?:"([^"]+)"|((?:\w+\.)*\w+))\s*,/g)) {
      const stmt = statementAt(body, p.index ?? 0)
      const kind = /Get(FixedWindow|SlidingWindow|TokenBucket|Concurrency)Limiter/.exec(stmt)?.[1]
      declare(p[1], p[2], start + (p.index ?? 0), [kind ? KIND_PT[kind] : 'política', limitOf(stmt)].filter(Boolean).join(' · '))
    }
    for (const p of body.matchAll(LIMITER)) declare(p[2], p[3], start + (p.index ?? 0), [KIND_PT[p[1]!], limitOf(statementAt(body, p.index ?? 0))].filter(Boolean).join(' · '))
  }
  // A constante que dá nome à política, no arquivo que monta a partição ou exige o limite: o id `Classe.Constante`.
  if (/RateLimitPartition|RequireRateLimiting|EnableRateLimiting/.test(text)) {
    const kind = /Get(FixedWindow|SlidingWindow|TokenBucket|Concurrency)Limiter/.exec(text)?.[1]
    const partition = /RateLimitPartition\.Get\w+Limiter\(/.exec(text)
    const detail = [kind ? KIND_PT[kind] : 'política', partition ? limitOf(statementAt(text, partition.index ?? 0)) : ''].filter(Boolean).join(' · ')
    for (const c of text.matchAll(/\bconst\s+string\s+(\w+)\s*=\s*"([^"]+)"/g)) {
      if (!new RegExp(`(?:RequireRateLimiting|EnableRateLimiting)\\(\\s*(?:\\w+\\.)?${c[1]}\\s*\\)`).test(text) && !/Limit|Limite/.test(c[1]!)) continue
      let cls: string | undefined
      for (const k of text.slice(0, c.index ?? 0).matchAll(/\bclass\s+(\w+)/g)) cls = k[1]
      add(c[2], c.index ?? 0, detail, cls ? `${cls}.${c[1]}` : c[1])
    }
  }
  // express-rate-limit: const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 5 })
  for (const m of text.matchAll(/\b(?:const|let|var)\s+(\w+)\s*=\s*(?:rateLimit|RateLimit|slowDown)\(\s*\{/g)) add(m[1], m.index ?? 0, ['express-rate-limit', limitOf(statementAt(text, m.index ?? 0))].filter(Boolean).join(' · '))
  // NestJS: ThrottlerModule.forRoot([{ name: 'curto', ttl: 1000, limit: 3 }])
  for (const m of text.matchAll(/ThrottlerModule\.forRoot(?:Async)?\(/g)) {
    const body = callBody(text, (m.index ?? 0) + m[0].length - 1)
    const entries = [...body.matchAll(/\{[^{}]*\}/g)]
    for (const e of entries) add(/\bname\s*:\s*['"]([^'"]+)['"]/.exec(e[0])?.[1] ?? 'default', m.index ?? 0, ['Throttler', limitOf(e[0])].filter(Boolean).join(' · '))
  }
  // slowapi e Django: Limiter(default_limits=["200/day"]), @limiter.limit("5/minute"), @ratelimit(rate='5/m')
  for (const m of text.matchAll(/\bLimiter\([^)]*default_limits\s*=\s*\[\s*['"]([^'"]+)['"]/g)) add('default', m.index ?? 0, `slowapi · ${m[1]}`)
  for (const m of text.matchAll(/@\w+\.limit\(\s*['"]([^'"]+)['"]/g)) add(m[1], m.index ?? 0, 'slowapi')
  for (const m of text.matchAll(/@ratelimit\([^)]*rate\s*=\s*['"]([^'"]+)['"]/g)) add(m[1], m.index ?? 0, 'django-ratelimit')
  // Resilience4j: @RateLimiter(name = "pagamento")
  for (const m of text.matchAll(/@RateLimiter\(\s*name\s*=\s*"([^"]+)"/g)) add(m[1], m.index ?? 0, 'Resilience4j')
  return out
}

/** Quem guarda: o tipo do cache no arquivo (o campo injetado, o import). */
function cacheTech(text: string): string {
  if (/\bHybridCache\b/.test(text)) return 'HybridCache'
  if (/\bIFusionCache\b/.test(text)) return 'FusionCache'
  if (/\bIDistributedCache\b/.test(text)) return 'IDistributedCache'
  if (/\bIMemoryCache\b/.test(text)) return 'IMemoryCache'
  if (/ioredis|['"]redis['"]|\bredis\b|Redis/.test(text)) return 'Redis'
  if (/cache-manager|CACHE_MANAGER/.test(text)) return 'cache-manager'
  if (/django\.core\.cache/.test(text)) return 'Django cache'
  return 'cache'
}

function caches(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  const add = (name: string | undefined, index: number, detail: string) => {
    if (!name || out.some((f) => f.name === name)) return
    out.push({ kind: 'cache', name, file, line: lineOf(text, index), detail })
  }
  // A gravação pela variável do cache: cache.Set($"cep:{cep}", x, TimeSpan.FromDays(7)), redis.setex(`u:${id}`, 60, v).
  const tech = cacheTech(text)
  const write = /\b(\w*(?:[cC]ache|[rR]edis)\w*)\s*\.\s*(Set|SetAsync|SetString|SetStringAsync|GetOrCreate|GetOrCreateAsync|GetOrSetAsync|set|setex|setEx|wrap|get_or_set|set_many)\s*(?:<[^>(]*>)?\(\s*((?:\$|f)?(["'`])(?:[^"'`\\\n]|\\.)*\4(?:\s*\+\s*[\w.]+)?)/g
  for (const m of text.matchAll(write)) {
    const key = cacheKey(m[3]!)
    if (!key) continue
    const stmt = statementAt(text, m.index ?? 0)
    const ttl = durations(stmt)
    const seconds = m[2] === 'setex' || m[2] === 'setEx' ? /,\s*(\d+)\s*,/.exec(stmt)?.[1] : (/['"]EX['"]\s*,\s*(\d+)/.exec(stmt)?.[1] ?? /\btimeout\s*=\s*([\d*\s]+)/.exec(stmt)?.[1]?.trim())
    const life = ttl.length ? ttl.join(' ou ') : seconds ? `${seconds} s` : ''
    add(key, m.index ?? 0, [tech, life].filter(Boolean).join(' · '))
  }
  // OutputCache: o.AddPolicy("Curta", b => b.Expire(TimeSpan.FromSeconds(30)))
  for (const m of text.matchAll(/\bAddOutputCache\(/g)) {
    const start = (m.index ?? 0) + m[0].length - 1
    const body = callBody(text, start)
    for (const p of body.matchAll(/\bAdd(?:Base)?Policy\(\s*(?:"([^"]+)"\s*,)?/g)) {
      const stmt = statementAt(body, p.index ?? 0)
      add(p[1] ?? 'padrão', start + (p.index ?? 0), ['OutputCache', durations(stmt).join(' ou ')].filter(Boolean).join(' · '))
    }
  }
  // Spring: @Cacheable("produtos"), @Cacheable(value = "x"), @Cacheable(cacheNames = {"a", "b"})
  for (const m of text.matchAll(/@Cacheable\(\s*(?:(?:value|cacheNames)\s*=\s*)?\{?\s*((?:"[^"]+"\s*,?\s*)+)/g)) {
    for (const n of m[1]!.matchAll(/"([^"]+)"/g)) add(n[1], m.index ?? 0, 'Spring Cache')
  }
  // NestJS: @CacheKey('produtos') com @CacheTTL(60)
  for (const m of text.matchAll(/@CacheKey\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    const ttl = /@CacheTTL\(\s*(\d+)\s*\)/.exec(text.slice(Math.max(0, (m.index ?? 0) - 200), (m.index ?? 0) + 200))?.[1]
    add(m[1], m.index ?? 0, ['NestJS cache', ttl && `${ttl}`].filter(Boolean).join(' · '))
  }
  return out
}

export const limitsSource: FactSource = {
  id: 'limits',
  kinds: ['cache', 'rate-limit', 'rate-limit-ref'],
  matches: (file) => CODE.test(file),
  facts(file, raw) {
    if (!/[cC]ache|[rR]edis|[lL]imit|Throttl/.test(raw)) return []
    const text = C_LIKE.test(file) ? withoutComments(raw) : raw
    return [...caches(file, text), ...rateLimits(file, text)]
  },
  renameable: ['cache', 'rate-limit'],
  citation: (f) => citeByName(f.kind, f.name)
}

/**
 * O limite e o cache que um trecho de rota pede (a cadeia da Minimal API, os atributos, os decoradores, os argumentos
 * do Express): extractors/src/access.ts guarda os nomes na rota (`limits`, `caches`), e o {{> limits}} liga a política
 * às rotas.
 */
export function routeLimitsIn(text: string): { limits: string[]; caches: string[] } {
  const limits = new Set<string>()
  const caches = new Set<string>()
  if (!/[lL]imit|Throttl|[cC]ache/.test(text)) return { limits: [], caches: [] }
  for (const m of text.matchAll(/(?:\.RequireRateLimiting|\[EnableRateLimiting)\(\s*(?:"([^"]+)"|((?:\w+\.)*\w+))\s*\)/g)) limits.add(m[1] ?? m[2]!)
  for (const m of text.matchAll(/@Throttle\(\s*\{\s*(\w+)\s*:/g)) limits.add(m[1]!)
  for (const m of text.matchAll(/@\w+\.limit\(\s*['"]([^'"]+)['"]/g)) limits.add(m[1]!)
  for (const m of text.matchAll(/@ratelimit\([^)]*rate\s*=\s*['"]([^'"]+)['"]/g)) limits.add(m[1]!)
  for (const m of text.matchAll(/@RateLimiter\(\s*name\s*=\s*"([^"]+)"/g)) limits.add(m[1]!)
  // Express: o middleware de limite entre os argumentos (`router.post('/login', loginLimiter, entrar)`).
  for (const m of text.matchAll(/[(,]\s*(\w*(?:[lL]imiter|RateLimit|rateLimit)\w*)\s*(?=[,)])/g)) limits.add(m[1]!)
  for (const m of text.matchAll(/\.CacheOutput\(\s*(?:"([^"]+)"|(\w+\s*=>[^)]*(?:\([^)]*\)[^)]*)*))?\s*\)/g)) caches.add(m[1] ?? (m[2] ? `inline · ${durations(m[2]).join(' ou ') || 'política na rota'}` : 'padrão'))
  for (const m of text.matchAll(/\[(OutputCache|ResponseCache)(?:\(([^\]]*)\))?\]/g)) {
    const args = m[2] ?? ''
    const policy = /PolicyName\s*=\s*"([^"]+)"/.exec(args)?.[1]
    const duration = /Duration\s*=\s*(\d+)/.exec(args)?.[1]
    caches.add(policy ?? `${m[1]}${duration ? ` · ${duration} s` : ''}`)
  }
  for (const m of text.matchAll(/@cache_page\(\s*([\d\s*]+)/g)) caches.add(`cache_page · ${m[1]!.trim()} s`)
  return { limits: [...limits], caches: [...caches] }
}
