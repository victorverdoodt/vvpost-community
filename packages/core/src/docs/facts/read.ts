import { execFile } from 'node:child_process'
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
const SCHEMA_FILE = /(^|\/)(structure\.sql|schema\.rb|schema\.prisma)$/i
const MAX_SCHEMA_BYTES = 16 * 1024 * 1024

/** Os arquivos do repositório pelo git (rastreados e novos, sem os ignorados), ou null fora de um repositório. */
function gitFiles(base: string): Promise<string[] | null> {
  return new Promise((ok) => {
    execFile('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: base, maxBuffer: 256 * 1024 * 1024 }, (err, out) =>
      ok(err ? null : [...new Set(out.split('\0').filter(Boolean))])
    )
  })
}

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
  const sourceKey = sources.map((s) => s.id).join(',')
  // Lidos em lotes: um por vez, os 33 mil arquivos do GitLab levavam o tempo de 33 mil idas ao disco.
  const hits: ({ facts: BackendFact[] } | null)[] = new Array(paths.length).fill(null)
  for (let i = 0; i < paths.length; i += 64) {
    await Promise.all(
      paths.slice(i, i + 64).map(async (path, j) => {
        const rel = relative(base, path).split(sep).join('/')
        const info = await stat(path).catch(() => null)
        if (!info || info.size > (SCHEMA_FILE.test(rel) ? MAX_SCHEMA_BYTES : MAX_BYTES)) return
        const key = `${sourceKey}\0${path}`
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
        hits[i + j] = hit
      })
    )
  }
  const facts: BackendFact[] = []
  const byName = new Map<string, BackendFact>()
  for (const hit of hits) {
    if (!hit) continue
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
