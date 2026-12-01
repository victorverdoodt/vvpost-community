import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { isManagedFile, textVersion, writtenVersions } from '@vvpost/core/write-ledger'
import { isWatchedPath } from './watch'

/**
 * Fluxos e conectores editados fora do VVPost: no editor, num script ou por um agente que escreveu o JSON em vez de
 * usar o MCP. A edição à mão pula a validação, a revisão de auth e de código e o histórico; quem vê o arquivo mudar
 * (o watcher do app, o servidor MCP a cada chamada) usa isto para separar o que o VVPost gravou do resto e dizer o
 * que ficou inválido.
 */
export interface ExternalEdit {
  /** Relativo à pasta do conteúdo, com "/". */
  file: string
  /** O que o `vvpost validate` reprova neste arquivo agora (vazio: a edição passou, mas não pelo VVPost). */
  problems: string[]
}

/** Quantos arquivos uma rodada confere: um checkout grande não vira centenas de avisos. */
const MAX_FILES = 20
const MAX_PROBLEMS = 3

/**
 * Dos arquivos que mudaram (relativos a `dir`), os fluxos e conectores cujo texto o VVPost não gravou. Ficam de fora
 * os apagados, os que o registro de gravações (write-ledger) conhece, os que voltaram ao último texto conhecido
 * (`known`, um desfazer) e os iguais ao HEAD do Git (checkout, pull, reset). `known` é atualizado com o texto de agora.
 */
export async function externallyEdited(dir: string, files: readonly string[], known: Map<string, string | null> = new Map()): Promise<string[]> {
  const managed = [...new Set(files)].filter(isManagedFile).slice(0, MAX_FILES)
  if (!managed.length) return []
  const versions = writtenVersions()
  const key = (rel: string) => {
    const abs = join(dir, rel)
    return process.platform === 'win32' ? abs.toLowerCase() : abs
  }
  const candidates: string[] = []
  for (const rel of managed) {
    const text = await readFile(join(dir, rel), 'utf8').catch(() => null)
    if (text === null) {
      known.delete(rel)
      continue
    }
    const v = textVersion(text)
    const before = known.get(rel)
    known.set(rel, v)
    if (before === v || versions.get(key(rel))?.includes(v)) continue
    candidates.push(rel)
  }
  if (!candidates.length) return []
  const fromGit = await import('./git').then((git) => git.sameAsHead(dir, candidates)).catch(() => new Set<string>())
  return candidates.filter((f) => !fromGit.has(f))
}

/** O que o `vvpost validate` reprova em cada arquivo (o mesmo que o CI e o MCP acusam). */
export async function problemsIn(dir: string, files: readonly string[]): Promise<ExternalEdit[]> {
  if (!files.length) return []
  const [{ loadWorkspace }, { loadFlows }, { workspaceProblems }] = await Promise.all([
    import('@vvpost/core/connectors/workspace'),
    import('@vvpost/core/flows/workspace'),
    import('./problems')
  ])
  const { problems } = await workspaceProblems(await loadWorkspace(dir), await loadFlows(dir)).catch(() => ({ problems: [] as { file: string; message: string }[] }))
  const norm = (f: string) => f.split(sep).join('/').replace(/^\.\//, '')
  return files.map((file) => ({
    file,
    problems: problems
      .filter((p) => norm(p.file) === file || norm(p.file).endsWith(`/${file}`))
      .slice(0, MAX_PROBLEMS)
      .map((p) => p.message)
  }))
}

/**
 * Para quem não tem watcher (o servidor MCP): a cada `check`, os fluxos e conectores que mudaram desde a última olhada
 * (pela data de modificação) e que o VVPost não gravou. A primeira olhada só guarda o estado: o que já estava diferente
 * antes da sessão não é desta sessão.
 */
export function createExternalEditTracker(dir: string): { check(): Promise<ExternalEdit[]> } {
  const mtimes = new Map<string, number>()
  const known = new Map<string, string | null>()
  let primed = false
  const reported = new Set<string>()
  return {
    async check() {
      const changed: string[] = []
      const seen = new Set<string>()
      for (const rel of await managedFiles(dir)) {
        seen.add(rel)
        const mtime = await stat(join(dir, rel)).then((s) => s.mtimeMs, () => -1)
        if (mtimes.get(rel) === mtime) continue
        mtimes.set(rel, mtime)
        if (!primed) {
          known.set(rel, textVersion(await readFile(join(dir, rel), 'utf8').catch(() => null)))
          continue
        }
        changed.push(rel)
      }
      for (const rel of mtimes.keys()) if (!seen.has(rel)) mtimes.delete(rel)
      primed = true
      const edited = await externallyEdited(dir, changed, known)
      // Uma vez por versão do arquivo: a resposta seguinte não repete o mesmo aviso.
      const fresh = edited.filter((f) => !reported.has(`${f}\0${known.get(f)}`))
      for (const f of fresh) reported.add(`${f}\0${known.get(f)}`)
      return problemsIn(dir, fresh)
    }
  }
}

/** Fluxos e conectores da pasta, relativos a ela; as pastas que o watcher ignora ficam de fora. */
async function managedFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (at: string, depth: number): Promise<void> => {
    if (depth > 8 || out.length > 5000) return
    const entries = await readdir(at, { withFileTypes: true }).catch(() => [])
    for (const e of entries) {
      const abs = join(at, e.name)
      const rel = relative(dir, abs).split(sep).join('/')
      if (e.isDirectory()) {
        if (isWatchedPath(`${rel}/x.json`)) await walk(abs, depth + 1)
      } else if (isManagedFile(e.name) && isWatchedPath(rel)) out.push(rel)
    }
  }
  await walk(dir, 0)
  return out
}
