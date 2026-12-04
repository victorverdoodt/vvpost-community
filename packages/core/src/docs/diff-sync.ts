import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { resolveConnector } from '../connectors/resolve'
import { loadWorkspace } from '../connectors/workspace'
import { citationPattern, compareFacts, factSources, factsInText, type BackendFact, type FactChange, type FactSource } from './backend-facts'
import { catalogEndpoints, normalizePath } from './code-http'
import { repoRoot } from './codemap'

/**
 * O sync pelo diff: sem argumentos, o VVPost lê o que mudou no código desde a base (o último sync concluído, ou o HEAD),
 * tira os fatos do backend de cada arquivo antes e depois (as fontes de backend-facts.ts), aplica sozinho o que é
 * mecânico (um fato renomeado nas páginas e nos diagramas que o citam) e devolve só o que sobrou: as citações de um
 * fato que saiu, o fato novo que nenhuma página cita, a rota fora do catálogo. É a mesma lista para o agente (uma
 * chamada, sem argumentos) e para a pessoa sem IA (as pendências da documentação no app e no `vvpost sync`).
 */

const run = promisify(execFile)
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
export const DOCS_BASE_FILE = '.vvpost/docs-base'
const SKIP = /(^|\/)(node_modules|bin|obj|dist|build|out|gen|generated|__pycache__|coverage|vendor|target|\.git)\//
const TEST = /(^|\/)(test|tests|__tests__|spec|e2e)\/|\.(test|spec)\.[a-z]+$|Tests?\.cs$/i
const DOC = /\.(md|mmd)$/i
const MAX_BYTES = 256 * 1024
const MAX_FILES = 400

export interface Citation {
  /** Relativo à raiz do repositório. */
  file: string
  line: number
  text: string
}

export interface Pending {
  kind: string
  change: FactChange['change']
  name: string
  from?: string
  /** Onde está no código (relativo à raiz do repositório). */
  code?: { file: string; line?: number }
  /** O que fazer, em uma frase. */
  action: string
  cites?: Citation[]
}

export interface Applied {
  kind: string
  from: string
  to: string
  files: { file: string; count: number }[]
}

export interface DiffSyncResult {
  base: string
  /** Arquivos de código lidos (os que mudaram desde a base). */
  files: number
  changes: FactChange[]
  applied: Applied[]
  pending: Pending[]
}

export interface DiffSyncOptions {
  /** Commit, tag ou branch a comparar; padrão: a base gravada no último sync concluído, ou o HEAD. */
  base?: string
  /** false: só relata, sem trocar os nomes nas páginas. */
  apply?: boolean
  sources?: readonly FactSource[]
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run('git', args, { cwd, maxBuffer: 32 * 1024 * 1024 })
  return stdout
}

/** A base do sync: a gravada pelo último sync concluído, senão o HEAD (sem commit nenhum, a árvore vazia). */
async function baseOf(root: string, wsDir: string, given?: string): Promise<string> {
  const saved = given ?? (await readFile(join(wsDir, DOCS_BASE_FILE), 'utf8').then((s) => s.trim()).catch(() => ''))
  for (const ref of [saved, 'HEAD'].filter(Boolean)) {
    try {
      return (await git(root, 'rev-parse', '--verify', `${ref}^{commit}`)).trim()
    } catch {
      if (given) throw new Error(`base "${given}" não existe no Git`)
    }
  }
  return EMPTY_TREE
}

/** Marca o sync como concluído: a próxima comparação parte do HEAD de agora. */
export async function markDocsSynced(wsDir: string): Promise<string | null> {
  const root = repoRoot(wsDir)
  let head: string
  try {
    head = (await git(root, 'rev-parse', '--verify', 'HEAD^{commit}')).trim()
  } catch {
    return null
  }
  await mkdir(dirname(join(wsDir, DOCS_BASE_FILE)), { recursive: true })
  await writeFile(join(wsDir, DOCS_BASE_FILE), `${head}\n`)
  return head
}

interface Changed {
  status: string
  path: string
  old?: string
}

async function changedFiles(root: string, base: string): Promise<Changed[]> {
  const out: Changed[] = []
  const diff = await git(root, 'diff', '--name-status', '-M', '-z', base, '--')
  const parts = diff.split('\0').filter(Boolean)
  for (let i = 0; i < parts.length; ) {
    const status = parts[i++]!
    if (status.startsWith('R') || status.startsWith('C')) {
      const old = parts[i++]!
      out.push({ status: status[0]!, path: parts[i++]!, old })
    } else out.push({ status: status[0]!, path: parts[i++]! })
  }
  const untracked = await git(root, 'ls-files', '--others', '--exclude-standard', '-z')
  for (const path of untracked.split('\0').filter(Boolean)) out.push({ status: 'A', path })
  return out
}

/** O sync pelo diff do repositório em que o workspace está. */
export async function diffSync(wsDir: string, options: DiffSyncOptions = {}): Promise<DiffSyncResult> {
  const root = repoRoot(wsDir)
  if (!existsSync(join(root, '.git'))) throw new Error('o sync pelo diff precisa de um repositório Git acima do workspace')
  const sources = options.sources ?? factSources()
  const base = await baseOf(root, wsDir, options.base)
  const wsRel = relative(root, wsDir).split(sep).join('/')
  const inWorkspace = (p: string) => !!wsRel && (p === wsRel || p.startsWith(`${wsRel}/`))
  const wanted = (p: string) => !SKIP.test(`${p}`) && !TEST.test(p) && !inWorkspace(p) && sources.some((s) => s.matches(p))
  const changed = (await changedFiles(root, base)).filter((c) => wanted(c.path) || (c.old !== undefined && wanted(c.old))).slice(0, MAX_FILES)

  const before: BackendFact[] = []
  const after: BackendFact[] = []
  for (const c of changed) {
    const oldPath = c.old ?? c.path
    if (c.status !== 'A' && base !== EMPTY_TREE) {
      const text = await git(root, 'show', `${base}:${oldPath}`).catch(() => '')
      // O antes conta com o caminho novo: um arquivo renomeado com os mesmos fatos não muda nada.
      if (text.length <= MAX_BYTES) before.push(...factsInText(oldPath, text, sources).map((f) => ({ ...f, file: c.path })))
    }
    if (c.status !== 'D') {
      const text = await readFile(join(root, c.path), 'utf8').catch(() => '')
      if (text.length <= MAX_BYTES) after.push(...factsInText(c.path, text, sources))
    }
  }
  const changes = [...compareFacts(before, after, sources), ...(await moduleChanges(root, base, changed))]

  const docs = await docFiles(root, wsDir)
  const applied: Applied[] = []
  if (options.apply !== false) {
    for (const ch of changes) {
      if (ch.change !== 'renamed' || !ch.from) continue
      const done = renameInDocs(docs, ch, sources)
      if (done.length) applied.push({ kind: ch.kind, from: ch.from, to: ch.name, files: done })
    }
    for (const d of docs) if (d.changed) await writeFile(join(root, d.file), d.text)
  }
  const pending = await pendingOf(changes, docs, wsDir, sources, applied)
  return { base, files: changed.length, changes, applied, pending }
}

/** Módulos: a pasta de código que apareceu ou sumiu com a mudança (só a de cima, quando várias são novas). */
async function moduleChanges(root: string, base: string, changed: Changed[]): Promise<FactChange[]> {
  const out: FactChange[] = []
  const existedAtBase = async (dir: string) => base !== EMPTY_TREE && (await git(root, 'cat-file', '-e', `${base}:${dir}`).then(() => true).catch(() => false))
  const seen = new Set<string>()
  for (const c of changed) {
    const dir = dirname(c.path).split(sep).join('/')
    if (dir === '.' || seen.has(dir)) continue
    seen.add(dir)
    if ((c.status === 'A' || c.status === 'R') && !(await existedAtBase(dir))) out.push({ kind: 'module', change: 'added', name: dir, file: c.path })
    if (c.status === 'D' && !existsSync(join(root, dir))) out.push({ kind: 'module', change: 'removed', name: dir, file: c.path })
  }
  // Só a pasta mais de cima de cada módulo novo (src/a e src/a/b: fica src/a).
  return out.filter((m) => !out.some((o) => o !== m && o.change === m.change && m.name.startsWith(`${o.name}/`)))
}

interface DocFile {
  file: string
  text: string
  changed?: boolean
}

/** As páginas e os diagramas do workspace e os arquivos de instrução e o README da raiz. */
async function docFiles(root: string, wsDir: string): Promise<DocFile[]> {
  const out: DocFile[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 6) return
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const p = join(dir, e.name)
      if (e.isDirectory()) await walk(p, depth + 1)
      else if (DOC.test(e.name)) out.push({ file: relative(root, p).split(sep).join('/'), text: await readFile(p, 'utf8') })
    }
  }
  // O workspace na raiz do repositório: só a pasta docs/ dele (o resto é o código).
  await walk(wsDir !== root ? wsDir : join(wsDir, 'docs'), 0)
  for (const name of ['AGENTS.md', 'CLAUDE.md', 'README.md']) {
    const p = join(root, name)
    if (existsSync(p) && !out.some((d) => d.file === name)) out.push({ file: name, text: await readFile(p, 'utf8') })
  }
  return out
}

function citations(docs: DocFile[], fact: Pick<BackendFact, 'kind' | 'name'>, sources: readonly FactSource[]): Citation[] {
  const re = citationPattern(fact, sources)
  const out: Citation[] = []
  for (const d of docs) {
    d.text.split('\n').forEach((line, i) => {
      if (re.test(line)) out.push({ file: d.file, line: i + 1, text: line.trim().slice(0, 160) })
    })
  }
  return out
}

/**
 * O rename mecânico: o nome de antes vira o de agora em toda página e diagrama que o cita. Numa rota, os nomes dos
 * parâmetros da página ficam (/pedidos/{id} → /pedidos/{id}/itens), quando o número de parâmetros é o mesmo.
 */
function renameInDocs(docs: DocFile[], ch: FactChange, sources: readonly FactSource[]): { file: string; count: number }[] {
  const found = citationPattern({ kind: ch.kind, name: ch.from! }, sources)
  const re = new RegExp(found.source, found.flags.includes('g') ? found.flags : `${found.flags}g`)
  const isPath = ch.kind === 'route' || ch.kind === 'call'
  const newPath = isPath ? ch.name.slice(ch.name.indexOf(' ') + 1) : ch.name
  const oldParams = isPath ? ch.from!.split('{}').length - 1 : 0
  if (isPath && newPath.split('{}').length - 1 !== oldParams) return []
  const done: { file: string; count: number }[] = []
  for (const d of docs) {
    let count = 0
    const text = d.text.replace(re, (match) => {
      count++
      if (!isPath) return ch.name
      const params = match.match(/\{[^}/\s]*\}|:[A-Za-z_]\w*|<[^>/\s]*>/g) ?? []
      let i = 0
      return newPath.replace(/\{\}/g, () => params[i++] ?? '{}')
    })
    if (count) {
      d.text = text
      d.changed = true
      done.push({ file: d.file, count })
    }
  }
  return done
}

async function pendingOf(changes: FactChange[], docs: DocFile[], wsDir: string, sources: readonly FactSource[], applied: Applied[]): Promise<Pending[]> {
  const out: Pending[] = []
  let catalog: ReturnType<typeof catalogEndpoints> = []
  try {
    const ws = await loadWorkspace(wsDir)
    catalog = catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), (id) => ws.connectorFiles.get(id))
  } catch {
    // workspace sem catálogo: só as páginas
  }
  const inCatalog = (name: string) => {
    const [method, path] = [name.slice(0, name.indexOf(' ')), name.slice(name.indexOf(' ') + 1)]
    return catalog.find((e) => (method === '*' || e.method.toUpperCase() === method) && e.paths.some((p) => normalizePath(p) === path))
  }
  const code = (c: FactChange) => ({ file: c.file, ...(c.line !== undefined && { line: c.line }) })
  for (const c of changes) {
    const cites = citations(docs, c, sources)
    if (c.change === 'added') {
      if (c.kind === 'route' && !inCatalog(c.name)) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: 'rota nova fora do catálogo: crie o endpoint (edit_project upsertEndpoint, ou sync_openapi se a spec vem do código) e descreva-o numa página' })
      else if (c.kind === 'call' && !inCatalog(c.name)) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: 'chamada nova para fora que nenhum conector descreve: documente a integração (conector com o endpoint chamado)' })
      // Pacote novo de produção pede uma linha que diga para que serve; o de desenvolvimento (teste, build) não.
      else if (!cites.length && c.kind === 'dependency') {
        if (!c.dev) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: `pacote novo e nenhuma página cita: diga para que ele serve (\`dependency:${c.name}\` numa página confere a citação)` })
      } else if (!cites.length) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: 'novo e nenhuma página cita: documente onde ele se encaixa' })
    } else if (c.change === 'removed') {
      const endpoint = (c.kind === 'route' || c.kind === 'call') && inCatalog(c.name)
      if (endpoint) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: `saiu do código e segue no catálogo (${endpoint.connectorId}/${endpoint.endpointId}): tire o endpoint ou marque obsoleto` })
      if (cites.length) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: 'saiu do código e as páginas ainda citam: tire ou troque cada citação', cites })
    } else if (c.change === 'renamed') {
      const old = citations(docs, { kind: c.kind, name: c.from! }, sources)
      const endpoint = c.kind === 'route' && inCatalog(c.from!)
      if (endpoint) out.push({ kind: c.kind, change: c.change, name: c.name, from: c.from, code: code(c), action: `mudou de caminho e o catálogo tem o de antes (${endpoint.connectorId}/${endpoint.endpointId}): corrija o path do endpoint` })
      if (old.length) out.push({ kind: c.kind, change: c.change, name: c.name, from: c.from, code: code(c), action: 'renomeado e as páginas ainda citam o nome de antes', cites: old })
      else if (!applied.some((a) => a.from === c.from && a.to === c.name) && !cites.length) out.push({ kind: c.kind, change: c.change, name: c.name, from: c.from, code: code(c), action: 'renomeado e nenhuma página cita: documente' })
    } else if (c.change === 'changed' && cites.some((x) => c.detail?.before && x.text.includes(c.detail.before))) {
      out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: `mudou (${c.detail?.before ?? ''} → ${c.detail?.after ?? ''}) e as páginas citam o valor de antes`, cites: cites.filter((x) => x.text.includes(c.detail!.before!)) })
    }
  }
  return out
}

/** O resultado em poucas linhas: o que o VVPost fez e o que sobrou, com onde mexer. */
export function diffSyncText(r: DiffSyncResult): string {
  const out: string[] = []
  const short = r.base === EMPTY_TREE ? '(sem commit)' : r.base.slice(0, 7)
  out.push(`Desde ${short}: ${r.files} arquivo(s) de código, ${r.changes.length} fato(s) mudaram.`)
  for (const a of r.applied) out.push(`Trocado: ${a.kind} ${a.from} → ${a.to} em ${a.files.map((f) => `${f.file} (${f.count})`).join(', ')}`)
  if (!r.pending.length) out.push('Nada pendente na documentação.')
  else out.push(`Pendente (${r.pending.length}):`)
  for (const p of r.pending) {
    const where = p.code ? ` [${p.code.file}${p.code.line ? `:${p.code.line}` : ''}]` : ''
    out.push(`- ${p.kind} ${p.from ? `${p.from} → ` : ''}${p.name}${where}: ${p.action}`)
    for (const c of p.cites ?? []) out.push(`    ${c.file}:${c.line}  ${c.text}`)
  }
  return `${out.join('\n')}\n`
}
