import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { factSources, factsInText, type BackendFact, type FactSource } from '../backend-facts'

/** Os fatos do repositório inteiro, por `<tipo>:<nome>`. */
export interface RepoFacts {
  facts: BackendFact[]
  /** `kind:name` → o fato (o primeiro, na ordem dos arquivos). */
  byName: Map<string, BackendFact>
  /** Arquivos lidos. */
  files: number
}

const SKIP = new Set(['bin', 'obj', 'node_modules', 'dist', 'build', 'out', 'gen', 'generated', '__pycache__', 'coverage', 'vendor', 'target'])
const TEST = /(^|[/\\])(test|tests|__tests__|spec|e2e)([/\\]|$)|\.(test|spec)\.[a-z]+$|Tests?\.cs$/i
const MAX_FILES = 6000
const MAX_BYTES = 512 * 1024

export const factKey = (f: Pick<BackendFact, 'kind' | 'name'>): string => `${f.kind}:${f.name}`

/** Cache por arquivo (mtime e tamanho): o editor monta a documentação a cada tecla. */
const cache = new Map<string, { mtime: number; size: number; facts: BackendFact[] }>()

/**
 * Os fatos de todas as fontes no código de `root`, sem os testes e sem as pastas de `skipDirs` (o workspace do VVPost).
 * Um fato repetido (a mesma chave lida em dois arquivos) fica com o primeiro arquivo, em ordem alfabética.
 */
export async function readBackendFacts(root: string, options: { skipDirs?: readonly string[]; sources?: readonly FactSource[]; kinds?: readonly string[] } = {}): Promise<RepoFacts> {
  const sources = (options.sources ?? factSources()).filter((s) => !options.kinds || s.kinds.some((k) => options.kinds!.includes(k)))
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
  await walk(base, 0)
  const facts: BackendFact[] = []
  const byName = new Map<string, BackendFact>()
  for (const path of paths) {
    const info = await stat(path).catch(() => null)
    if (!info || info.size > MAX_BYTES) continue
    const rel = relative(base, path).split(sep).join('/')
    const key = `${sources.map((s) => s.id).join(',')}\0${path}`
    let hit = cache.get(key)
    if (!hit || hit.mtime !== info.mtimeMs || hit.size !== info.size) {
      const text = await readFile(path, 'utf8').catch(() => '')
      let list: BackendFact[] = []
      try {
        list = factsInText(rel, text, sources)
      } catch {
        list = []
      }
      hit = { mtime: info.mtimeMs, size: info.size, facts: list }
      cache.set(key, hit)
    }
    for (const f of hit.facts) {
      if (options.kinds && !options.kinds.includes(f.kind)) continue
      const k = factKey(f)
      if (byName.has(k)) continue
      byName.set(k, f)
      facts.push(f)
    }
  }
  return { facts, byName, files: paths.length }
}
