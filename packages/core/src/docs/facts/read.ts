import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { SCHEMA_SNAPSHOT } from './where'
import { factSources, factsInText, ON_DEMAND_KINDS, wanted, type BackendFact, type FactConfig, type FactSource } from '../backend-facts'

/** Os fatos do repositório inteiro, por `<tipo>:<nome>`. */
export interface RepoFacts {
  facts: BackendFact[]
  /** `kind:name` → o fato (o primeiro, na ordem dos arquivos). */
  byName: Map<string, BackendFact>
  /** Arquivos lidos. */
  files: number
  /** Tipos que só o projeto declarou (`facts.patterns` do vvpost.docs.json), citáveis como os embutidos. */
  kinds?: string[]
  /** Padrão ou exclusão do projeto que não deu para usar. */
  issues?: string[]
  /** O contrato do backend fundido aqui (facts/contract.ts): os arquivos e os achados. */
  contract?: { files: string[]; drift: import('./contract').ContractDrift[] }
  /** O nome de cada tipo declarado (kinds do contrato, kindSchemas de um plugin), para as tabelas. */
  titles?: Record<string, string>
}

const SKIP = new Set(['bin', 'obj', 'node_modules', 'dist', 'build', 'out', 'gen', 'generated', '__pycache__', 'coverage', 'vendor', 'target'])
const TEST = /(^|[/\\])(test|tests|__tests__|spec|e2e)([/\\]|$)|[._](test|spec)\.[a-z]+$|Tests?\.cs$/i
// Um monorepo grande (o GitLab tem 33 mil arquivos de código) cabe; acima disso, os primeiros em ordem alfabética.
const MAX_FILES = 40000
const MAX_BYTES = 512 * 1024
/** O esquema inteiro do banco num arquivo só (o structure.sql do GitLab tem 3 MB): lido mesmo grande. */
const SCHEMA_FILE = /(^|\/)(structure\.sql|schema\.rb|schema\.prisma|[\w.-]+\.graphqls?)$/i
const MAX_SCHEMA_BYTES = 16 * 1024 * 1024

/** Os arquivos do repositório pelo git (rastreados e novos, sem os ignorados), ou null fora de um repositório. */
export function gitFiles(base: string): Promise<string[] | null> {
  return new Promise((ok) => {
    execFile('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: base, maxBuffer: 256 * 1024 * 1024 }, (err, out) =>
      ok(err ? null : [...new Set(out.split('\0').filter(Boolean))])
    )
  })
}

export const factKey = (f: Pick<BackendFact, 'kind' | 'name'>): string => `${f.kind}:${f.name}`

const joinPath = (...parts: string[]) => `/${parts.map((p) => p.replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')}`

/**
 * As rotas declaradas num roteador que outro arquivo monta (a função Go que recebe o grupo, o APIRouter do FastAPI): o
 * extrator dá o caminho relativo (`attributes.routeScope`) e os fatos `route-mount` dizem onde cada roteador entra, com
 * o prefixo e o roteador pai. Aqui os prefixos se somam pela cadeia de montagens (um roteador montado em dois lugares
 * dá as duas rotas), e as montagens saem da lista. Sem montagem achada, a rota fica com o caminho relativo.
 */
export function mountRoutes(hits: ({ facts: BackendFact[] } | null)[]): ({ facts: BackendFact[] } | null)[] {
  const mounts = new Map<string, { parent?: string; prefix: string }[]>()
  // O valor padrão dos prefixos de configuração (`api_prefix: str = "/api"`): só quando o nome tem um valor só no repositório.
  const refs = new Map<string, Set<string>>()
  for (const hit of hits)
    for (const f of hit?.facts ?? []) {
      const a = f.attributes ?? {}
      if (f.kind === 'route-mount' && !a['routeScope'] && typeof a['prefixRef'] === 'string') {
        refs.set(a['prefixRef'], (refs.get(a['prefixRef']) ?? new Set()).add(String(a['prefix'] ?? '')))
      }
    }
  for (const hit of hits)
    for (const f of hit?.facts ?? []) {
      if (f.kind !== 'route-mount') continue
      const a = f.attributes ?? {}
      const scope = String(a['routeScope'] ?? '')
      if (!scope) continue
      const list = mounts.get(scope) ?? []
      const ref = typeof a['prefixRef'] === 'string' ? refs.get(a['prefixRef']) : undefined
      const prefix = String(a['prefix'] ?? '') || (ref?.size === 1 ? [...ref][0]! : '')
      const m = { ...(typeof a['parent'] === 'string' && { parent: a['parent'] }), prefix }
      if (!list.some((x) => x.parent === m.parent && x.prefix === m.prefix)) list.push(m)
      mounts.set(scope, list)
    }
  // ASP.NET API Versioning: o DefaultApiVersion configurado num arquivo (`options.DefaultApiVersion = new ApiVersion(2, 0)`)
  // vale para as rotas `v{version:apiVersion}` sem versão declarada dos outros (`apiVersionPath`, com a marca no lugar da
  // versão). Só quando o repositório configura uma versão só; senão, fica o padrão da biblioteca (1.0) que a rota já tem.
  const defaults = new Set<string>()
  for (const hit of hits) for (const f of hit?.facts ?? []) if (f.kind === 'route-mount' && typeof f.attributes?.['apiVersionDefault'] === 'string') defaults.add(f.attributes['apiVersionDefault'])
  const apiVersion = defaults.size === 1 ? [...defaults][0]! : undefined
  if (!mounts.size && !hits.some((h) => h?.facts.some((f) => f.kind === 'route-mount' || f.attributes?.['routeScope'] || f.attributes?.['apiVersionPath']))) return hits
  const memo = new Map<string, string[]>()
  const prefixes = (scope: string, seen: Set<string> = new Set()): string[] => {
    if (memo.has(scope)) return memo.get(scope)!
    if (seen.has(scope)) return ['']
    seen.add(scope)
    const list = mounts.get(scope)
    const out = list?.length ? [...new Set(list.flatMap((m) => (m.parent ? prefixes(m.parent, seen) : ['']).map((p) => joinPath(p, m.prefix))))] : ['']
    seen.delete(scope)
    memo.set(scope, out)
    return out
  }
  return hits.map((hit) => {
    if (!hit) return hit
    const facts: BackendFact[] = []
    for (const raw of hit.facts) {
      if (raw.kind === 'route-mount') continue
      const f = withApiVersion(raw, apiVersion)
      const scope = f.attributes?.['routeScope']
      if (typeof scope !== 'string' || !scope) {
        facts.push(f)
        continue
      }
      const { routeScope: _scope, ...attributes } = f.attributes!
      const at = f.name.indexOf(' ')
      const method = f.name.slice(0, at)
      const path = f.name.slice(at + 1)
      for (const p of prefixes(scope)) {
        // O prefixo da montagem também pode ter parâmetro (`router.Group("/:slug/extra")`): o mesmo {} das rotas.
        const full = joinPath(p, path)
          .replace(/\$\{[^}]*\}|\{[^}]*\}|<[^>]*>|:[A-Za-z_]\w*\??/g, '{}')
          .toLowerCase()
        facts.push({ ...f, name: `${method} ${full}`, ...(Object.keys(attributes).length ? { attributes } : { attributes: undefined }) })
      }
    }
    return { facts: facts.map((f) => (f.attributes === undefined ? (({ attributes: _a, ...rest }) => rest)(f) : f)) }
  })
}

const API_VERSION_MARK = 'vvpost-api-version-default'

/** A rota com a versão padrão do repositório no lugar da marca (packages/extractors/src/api-versioning.ts), sem o atributo. */
function withApiVersion(f: BackendFact, version: string | undefined): BackendFact {
  const path = f.attributes?.['apiVersionPath']
  if (typeof path !== 'string') return f
  const { apiVersionPath: _path, ...attributes } = f.attributes!
  const name = version ? `${f.name.slice(0, f.name.indexOf(' '))} ${path.split(API_VERSION_MARK).join(version.toLowerCase())}` : f.name
  return { ...f, name, attributes: Object.keys(attributes).length ? attributes : undefined }
}

/** Cache por arquivo (mtime e tamanho): o editor monta a documentação a cada tecla. */
const cache = new Map<string, { mtime: number; size: number; facts: BackendFact[] }>()

/**
 * Os fatos de todas as fontes no código de `root`, sem os testes e sem as pastas de `skipDirs` (o workspace do VVPost).
 * Um fato repetido (a mesma chave lida em dois arquivos) fica com o primeiro arquivo, em ordem alfabética.
 */
export async function readBackendFacts(
  root: string,
  options: { skipDirs?: readonly string[]; sources?: readonly FactSource[]; kinds?: readonly string[]; config?: Omit<FactConfig, 'kinds'> } = {}
): Promise<RepoFacts> {
  const sources = (options.sources ?? factSources()).filter((s) => wanted(s, options.kinds))
  // O que a leitura pede vai às fontes (o extrator de plugin recebe no ctx.config) e entra na chave do cache.
  // Quando a leitura pede um tipo sob demanda (route-access, message-schema), os tipos pedidos vão às fontes: o
  // extrator de plugin roda só as fontes deles. Sem tipo sob demanda, os tipos só filtram o resultado.
  const demanded = !!options.kinds?.some((k) => ON_DEMAND_KINDS.has(k))
  const config: FactConfig | undefined = demanded || options.config ? { ...options.config, ...(demanded && { kinds: options.kinds }) } : undefined
  const variant = config ? JSON.stringify(config) : ''
  const skip = (options.skipDirs ?? []).map((d) => resolve(d))
  const base = resolve(root)
  const paths: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 14 || paths.length >= MAX_FILES) return
    const entries = (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      if ((e.name.startsWith('.') && e.name !== '.env.example') || SKIP.has(e.name)) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) {
        if (!skip.includes(resolve(p))) await walk(p, depth + 1)
        continue
      }
      const rel = relative(base, p).split(sep).join('/')
      if (!TEST.test(rel) && sources.some((s) => s.matches(rel))) paths.push(p)
      if (paths.length >= MAX_FILES) return
    }
  }
  // No repositório git, a lista vem do git (milissegundos num repositório de 100 mil arquivos, contra segundos
  // andando pelas pastas) e já sem o que o .gitignore tira; fora dele, a caminhada.
  const listed = await gitFiles(base)
  if (listed) {
    const skipRel = skip.map((d) => relative(base, d).split(sep).join('/')).filter((d) => d && !d.startsWith('..'))
    for (const rel of listed.sort()) {
      if (paths.length >= MAX_FILES) break
      const parts = rel.split('/')
      if (parts.slice(0, -1).some((d) => (d.startsWith('.') && d !== '.') || SKIP.has(d)) || (parts.at(-1)!.startsWith('.') && parts.at(-1) !== '.env.example')) continue
      if (skipRel.some((d) => rel === d || rel.startsWith(`${d}/`))) continue
      if (!TEST.test(rel) && sources.some((s) => s.matches(rel))) paths.push(join(base, rel))
    }
  } else await walk(base, 0)
  const syncSources = sources.filter((s) => !s.extract)
  const asyncSources = sources.filter((s) => s.extract)
  const sourceKey = `${syncSources.map((s) => s.id).join(',')}\0${variant}`
  // Lidos em lotes: um por vez, os 33 mil arquivos do GitLab levavam o tempo de 33 mil idas ao disco.
  const hits: ({ facts: BackendFact[] } | null)[] = new Array(paths.length).fill(null)
  for (let i = 0; i < paths.length; i += 64) {
    // Os arquivos do lote que um extrator de plugin ainda não leu (o cache é por fonte, arquivo e data).
    const pending = new Map<FactSource, { path: string; rel: string; text: string; info: { mtimeMs: number; size: number } }[]>()
    await Promise.all(
      paths.slice(i, i + 64).map(async (path, j) => {
        const rel = relative(base, path).split(sep).join('/')
        const info = await stat(path).catch(() => null)
        if (!info || info.size > (SCHEMA_FILE.test(rel) ? MAX_SCHEMA_BYTES : MAX_BYTES)) return
        const key = `${sourceKey}\0${path}`
        let hit = cache.get(key)
        const fresh = (h: { mtime: number; size: number } | undefined) => !!h && h.mtime === info.mtimeMs && h.size === info.size
        const wanting = asyncSources.filter((s) => s.matches(rel) && !fresh(cache.get(`${s.id}\0${variant}\0${path}`)))
        let text: string | null = null
        const read = async () => (text ??= await readFile(path, 'utf8').catch(() => ''))
        if (!fresh(hit)) {
          let list: BackendFact[] = []
          try {
            list = syncSources.length ? factsInText(rel, await read(), syncSources, config) : []
          } catch {
            list = []
          }
          hit = { mtime: info.mtimeMs, size: info.size, facts: list }
          cache.set(key, hit)
        }
        if (wanting.length) {
          // O texto antes da lista: com a espera no meio, dois arquivos do lote criavam a lista duas vezes.
          const body = await read()
          for (const s of wanting) {
            const list = pending.get(s) ?? []
            list.push({ path, rel, text: body, info })
            pending.set(s, list)
          }
        }
        const extra = asyncSources.filter((s) => s.matches(rel)).map((s) => `${s.id}\0${variant}\0${path}`)
        hits[i + j] = { facts: [...hit!.facts, ...extra.flatMap((k) => (wanting.some((s) => `${s.id}\0${variant}\0${path}` === k) ? [] : (cache.get(k)?.facts ?? [])))] }
      })
    )
    // Uma chamada por extrator e lote: o que volta é conferido (tipo do extrator, arquivo do lote) e guardado por arquivo.
    for (const [source, files] of pending) {
      let found: BackendFact[] = []
      try {
        found = await source.extract!(
          files.map((f) => ({ path: f.rel, text: f.text })),
          config
        )
      } catch {
        found = []
      }
      const byFile = new Map<string, BackendFact[]>(files.map((f) => [f.rel, []]))
      for (const f of Array.isArray(found) ? found : []) {
        if (!f || typeof f.name !== 'string' || !f.name || !source.kinds.includes(f.kind) || !byFile.has(f.file)) continue
        byFile.get(f.file)!.push({ ...f, line: Number.isInteger(f.line) && f.line > 0 ? f.line : 1 })
      }
      for (const f of files) {
        const list = byFile.get(f.rel)!
        cache.set(`${source.id}\0${variant}\0${f.path}`, { mtime: f.info.mtimeMs, size: f.info.size, facts: list })
        const at = paths.indexOf(f.path, i)
        if (at >= 0 && hits[at]) hits[at] = { facts: [...hits[at]!.facts, ...list] }
      }
    }
  }
  const facts: BackendFact[] = []
  const byName = new Map<string, BackendFact>()
  for (const hit of mountRoutes(hits)) {
    if (!hit) continue
    for (const f of hit.facts) {
      if (options.kinds && !options.kinds.includes(f.kind)) continue
      const k = factKey(f)
      const seen = byName.get(k)
      // A mesma tabela no código e no snapshot do banco: vale o código (o snapshot vem antes pela ordem dos caminhos).
      if (seen && SCHEMA_SNAPSHOT.test(seen.file) && !SCHEMA_SNAPSHOT.test(f.file)) {
        facts[facts.indexOf(seen)] = f
        byName.set(k, f)
        continue
      }
      if (seen) continue
      byName.set(k, f)
      facts.push(f)
    }
  }
  return { facts, byName, files: paths.length }
}
