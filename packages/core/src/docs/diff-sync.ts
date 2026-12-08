import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { resolveConnector } from '../connectors/resolve'
import { loadWorkspace } from '../connectors/workspace'
import { documentedNames, nameChanges, type NameFile } from './cited-names'
import { citationPattern, compareFacts, factsInFiles, factsWithMounts, type BackendFact, type FactChange, type FactSource } from './backend-facts'
import { catalogEndpoints, normalizePath } from './code-http'
import { codeGitProblem, codeRoot, repoRoot } from './codemap'
import { workspaceFactSources } from './facts/docs'
import { mountRoutes } from './facts/read'
import { EF_GENERATED, MIGRATIONS_DIR } from './facts/shared'
import { proposalFor, proposalsOf } from './proposals'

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
/** Onde um nome citado pode estar: código de qualquer linguagem, configuração e manifestos. */
const NAMED = /\.(cs|fs|vb|ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|kts|rb|php|scala|rs|swift|ex|exs|c|cc|cpp|h|hpp|sql|json|ya?ml|toml|properties|xml|gradle|csproj|ini|conf)$/i
const MAX_BYTES = 256 * 1024
const MAX_FILES = 400

export interface Citation {
  /** Relativo à raiz do repositório da documentação (o mesmo do código, sem `code.root`). */
  file: string
  line: number
  text: string
}

export interface Pending {
  kind: string
  change: FactChange['change']
  name: string
  from?: string
  /** Onde está no código (relativo à raiz do repositório do código). */
  code?: { file: string; line?: number }
  /** O que fazer, em uma frase. */
  action: string
  cites?: Citation[]
  /** Num fato novo: a linha da página que cita o vizinho do mesmo tipo (a migration de antes, o outro job); o novo entra ao lado. */
  beside?: Citation
  /** A proposta aberta (`type: proposal`) cujo `affects:` previu esta mudança: a página dela explica o porquê. */
  proposal?: { id: string; file: string }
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
  const root = codeRoot(wsDir)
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

/**
 * O sync pelo diff do repositório do código: o que contém o workspace ou, com a documentação num repositório separado,
 * o `code.root` do vvpost.docs.json. As páginas são as do workspace, gravadas no repositório da documentação.
 */
export async function diffSync(wsDir: string, options: DiffSyncOptions = {}): Promise<DiffSyncResult> {
  const root = codeRoot(wsDir)
  const problem = codeGitProblem(wsDir)
  if (problem) throw new Error(problem)
  const docsRoot = repoRoot(wsDir)
  // Os padrões e as exclusões do projeto (facts no vvpost.docs.json) valem para o sync como para o lint.
  const sources = options.sources ?? (await workspaceFactSources(wsDir)).sources
  const base = await baseOf(root, wsDir, options.base)
  const wsRel = relative(root, wsDir).split(sep).join('/')
  const inWorkspace = (p: string) => !!wsRel && (p === wsRel || p.startsWith(`${wsRel}/`))
  const ours = (p: string) => !SKIP.test(`${p}`) && !TEST.test(p) && !inWorkspace(p)
  const wanted = (p: string) => ours(p) && sources.some((s) => s.matches(p))
  const all = await changedFiles(root, base)
  const changed = all.filter((c) => wanted(c.path) || (c.old !== undefined && wanted(c.old))).slice(0, MAX_FILES)

  const beforeFiles: { path: string; text: string }[] = []
  const afterFiles: { path: string; text: string }[] = []
  // O antes conta com o caminho novo: um arquivo renomeado com os mesmos fatos não muda nada.
  const renamedTo = new Map<string, string>()
  for (const c of changed) {
    const oldPath = c.old ?? c.path
    if (c.status !== 'A' && base !== EMPTY_TREE) {
      const text = await git(root, 'show', `${base}:${oldPath}`).catch(() => '')
      if (text.length <= MAX_BYTES) {
        beforeFiles.push({ path: oldPath, text })
        renamedTo.set(oldPath, c.path)
      }
    }
    if (c.status !== 'D') {
      const text = await readFile(join(root, c.path), 'utf8').catch(() => '')
      if (text.length <= MAX_BYTES) afterFiles.push({ path: c.path, text })
    }
  }
  const catalog = await catalogOf(wsDir)
  const { lists: [before, after], base: apiBase } = withoutBase(await mounted(root, [(await factsWithMounts(beforeFiles, sources)).map((f) => ({ ...f, file: renamedTo.get(f.file) ?? f.file })), await factsWithMounts(afterFiles, sources)], sources, ours), catalog)
  const changes = [...compareFacts(before, after, sources), ...(await moduleChanges(root, base, changed))]

  const docs = await docFiles(docsRoot, wsDir, docsRoot !== root)
  const applied: Applied[] = []
  if (options.apply !== false) {
    for (const ch of changes) {
      if (ch.change !== 'renamed' || !ch.from) continue
      const done = renameInDocs(docs, ch, sources)
      if (done.length) applied.push({ kind: ch.kind, from: ch.from, to: ch.name, files: done })
    }
    for (const d of docs) if (d.changed) await writeFile(join(docsRoot, d.file), d.text)
  }
  const pending = pendingOf(changes, docs, catalog, sources, applied, after, apiBase)
  await besideSiblings(root, pending, docs, sources, [...before, ...after])
  // Migration e código gerado têm fonte de fatos própria (ou nenhuma): cada linha deles repete nomes citados.
  const generated = (p: string) => MIGRATIONS_DIR.test(p) || EF_GENERATED.test(p) || /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$|\.(g|generated|designer)\.\w+$|\.min\.\w+$/i.test(p)
  const named = all.filter((c) => ours(c.path) && NAMED.test(c.path) && !generated(c.path)).slice(0, MAX_FILES)
  pending.push(...(await namePending(root, docsRoot, base, wsDir, named, docs, changes, inWorkspace)))
  // O que uma proposta aberta previu diz qual é: a pendência segue (o catálogo e as páginas de referência ainda
  // precisam dela), mas com o porquê.
  const proposals = proposalsOf(docs.filter((d) => /\.md$/i.test(d.file)))
  for (const p of pending) {
    const found = proposals.length ? proposalFor(p.kind, p.name, proposals) : undefined
    if (found) p.proposal = { id: found.id, file: found.file }
  }
  return { base, files: changed.length, changes, applied, pending }
}

/** Arquivos lidos atrás das montagens de roteador (include_router, Group) fora do que mudou. */
const MOUNT_FILES_MAX = 4000

/**
 * A rota de um roteador montado em outro arquivo (o APIRouter do FastAPI, o grupo do Go) sai do extrator relativa ao
 * roteador: as montagens do repositório inteiro somam o prefixo, como na leitura do repositório. Sem isso a rota nova
 * vinha sem o prefixo do include_router (`GET /{}/stats`) e nenhuma citação nem endpoint a achava.
 */
async function mounted(root: string, lists: [BackendFact[], BackendFact[]], sources: readonly FactSource[], ours: (p: string) => boolean): Promise<[BackendFact[], BackendFact[]]> {
  const scoped = lists.some((l) => l.some((f) => typeof f.attributes?.['routeScope'] === 'string' || typeof f.attributes?.['apiVersionPath'] === 'string'))
  const own = lists.map((l) => l.filter((f) => f.kind !== 'route-mount')) as [BackendFact[], BackendFact[]]
  if (!scoped) return own
  // As montagens dos arquivos que mudaram já vieram; as dos outros, do que está no disco (o mesmo para o antes e o depois).
  const mountSources = sources.filter((s) => s.kinds.includes('route-mount'))
  const files = (await git(root, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.py', '*.go', '*.cs').catch(() => '')).split('\0').filter((p) => p && ours(p))
  const read: { path: string; text: string }[] = []
  for (const p of [...new Set(files)].slice(0, MOUNT_FILES_MAX)) {
    const text = await readFile(join(root, p), 'utf8').catch(() => '')
    if (text.length <= MAX_BYTES && /include_router|prefix|Group\(|DefaultApiVersion/.test(text)) read.push({ path: p, text })
  }
  const mounts = (await factsWithMounts(read, mountSources)).filter((f) => f.kind === 'route-mount')
  return own.map((facts) => mountRoutes([{ facts: [...facts, ...mounts] }])[0]!.facts) as [BackendFact[], BackendFact[]]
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

/**
 * As páginas e os diagramas do workspace e os arquivos de instrução e o README da raiz do repositório da documentação
 * (o do código, sem `code.root`), relativos a ela.
 */
async function docFiles(root: string, wsDir: string, separate = false): Promise<DocFile[]> {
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
  // O workspace na raiz do repositório do código: só a pasta docs/ dele (o resto é o código). Num repositório só de
  // documentação, o workspace inteiro.
  await walk(wsDir !== root || separate ? wsDir : join(wsDir, 'docs'), 0)
  for (const name of ['AGENTS.md', 'CLAUDE.md', 'README.md']) {
    const p = join(root, name)
    if (existsSync(p) && !out.some((d) => d.file === name)) out.push({ file: name, text: await readFile(p, 'utf8') })
  }
  return out
}

/** `{{> facts <tipo> [prefixo]}}`: a página que lista os fatos do tipo (com o prefixo do nome) cita cada um deles. */
const FACTS_DIRECTIVE = /\{\{>\s*facts\s+([\w-]+)(?:\s+([^\s}]+))?\s*\}\}/g

function citations(docs: DocFile[], fact: Pick<BackendFact, 'kind' | 'name'>, sources: readonly FactSource[]): Citation[] {
  const re = citationPattern(fact, sources)
  const listed = (line: string) => [...line.matchAll(FACTS_DIRECTIVE)].some((m) => m[1] === fact.kind && (!m[2] || fact.name.startsWith(m[2])))
  const out: Citation[] = []
  for (const d of docs) {
    d.text.split('\n').forEach((line, i) => {
      if (re.test(line) || listed(line)) out.push({ file: d.file, line: i + 1, text: line.trim().slice(0, 160) })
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
  const isPath = ch.kind === 'route' || ch.kind === 'call' || ch.kind === 'path'
  const newPath = isPath ? ch.name.slice(ch.name.indexOf(' ') + 1) : ch.name
  const oldParams = isPath ? ch.from!.split('{}').length - 1 : 0
  if (isPath && newPath.split('{}').length - 1 !== oldParams) return []
  const done: { file: string; count: number }[] = []
  for (const d of docs) {
    let count = 0
    const text = d.text.replace(re, (match) => {
      count++
      // O que vem em volta do nome (`migration:`, `.sql`) fica.
      if (!isPath) return match.includes(ch.from!) ? match.replace(ch.from!, ch.name) : ch.name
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

type Catalog = ReturnType<typeof catalogEndpoints>

async function catalogOf(wsDir: string): Promise<Catalog> {
  try {
    const ws = await loadWorkspace(wsDir)
    return catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), (id) => ws.connectorFiles.get(id))
  } catch {
    // workspace sem catálogo: só as páginas
    return []
  }
}

/**
 * O caminho base da API (`/api` do `include_router(prefix=settings.api_prefix)` ou do grupo do Gin) que o catálogo não
 * repete, porque está na URL base do servidor. Com a montagem somada, a rota sai `GET /api/profiles/{}` e o catálogo tem
 * `/profiles/{username}`: a base é o começo só de partes fixas que, tirado, faz a rota casar com um endpoint. A mais
 * vista entre as rotas lidas sai de todas as rotas com ela que não casam como estão, e o nome fica o do catálogo (o
 * que as páginas citam).
 */
function withoutBase(lists: [BackendFact[], BackendFact[]], catalog: Catalog): { lists: [BackendFact[], BackendFact[]]; base?: string } {
  if (!catalog.length) return { lists }
  const split = (name: string) => [name.slice(0, name.indexOf(' ')), name.slice(name.indexOf(' ') + 1)] as const
  const known = (method: string, path: string) => catalog.some((e) => (method === '*' || e.method.toUpperCase() === method) && e.paths.some((p) => normalizePath(p) === path))
  const seen = new Map<string, number>()
  for (const f of lists.flat()) {
    if (f.kind !== 'route') continue
    const [method, path] = split(f.name)
    if (known(method, path)) continue
    for (const e of catalog) {
      if (method !== '*' && e.method.toUpperCase() !== method) continue
      for (const p of e.paths) {
        const q = normalizePath(p)
        if (q.length < 2 || !path.endsWith(q)) continue
        const base = path.slice(0, path.length - q.length)
        if (/^(\/[^/{}\s]+)+$/.test(base)) seen.set(base, (seen.get(base) ?? 0) + 1)
      }
    }
  }
  const base = [...seen.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]?.[0]
  if (!base) return { lists }
  const strip = (f: BackendFact): BackendFact => {
    if (f.kind !== 'route') return f
    const [method, path] = split(f.name)
    return path.startsWith(`${base}/`) && !known(method, path) ? { ...f, name: `${method} ${path.slice(base.length)}` } : f
  }
  return { lists: [lists[0].map(strip), lists[1].map(strip)], base }
}

/**
 * A rota é citada pelo caminho do catálogo, pelo caminho com a base da API (`/api/profiles/{username}`, como o código
 * escreve) ou pelo embed do endpoint que a descreve (`{{> endpoint conector.endpoint}}`).
 */
function routeCitations(docs: DocFile[], fact: Pick<BackendFact, 'kind' | 'name'>, sources: readonly FactSource[], apiBase: string | undefined, endpoint: { connectorId: string; endpointId: string } | undefined): Citation[] {
  const out = citations(docs, fact, sources)
  if (apiBase) {
    const at = fact.name.indexOf(' ')
    out.push(...citations(docs, { kind: fact.kind, name: `${fact.name.slice(0, at)} ${apiBase}${fact.name.slice(at + 1)}` }, sources))
  }
  if (endpoint) {
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // O id com / ou . em qualquer separação (`conector.filho/endpoint`, `conector/filho.endpoint`): os agentes trocam.
    const id = `${endpoint.connectorId}.${endpoint.endpointId}`.split(/[./]/).map(esc).join('[./]')
    const embed = new RegExp(`\\{\\{>\\s*endpoint\\s+${id}(?![\\w.-])`)
    for (const d of docs) d.text.split('\n').forEach((line, i) => embed.test(line) && out.push({ file: d.file, line: i + 1, text: line.trim().slice(0, 160) }))
  }
  return out
}

function pendingOf(changes: FactChange[], docs: DocFile[], catalog: Catalog, sources: readonly FactSource[], applied: Applied[], after: readonly BackendFact[] = [], apiBase?: string): Pending[] {
  const out: Pending[] = []
  const inCatalog = (name: string) => {
    const [method, path] = [name.slice(0, name.indexOf(' ')), name.slice(name.indexOf(' ') + 1)]
    return catalog.find((e) => (method === '*' || e.method.toUpperCase() === method) && e.paths.some((p) => normalizePath(p) === path))
  }
  const code = (c: FactChange) => ({ file: c.file, ...(c.line !== undefined && { line: c.line }) })
  // Caminho escrito como texto (facts/paths.ts): o que uma rota ou chamada de framework já cobre não se repete; o novo
  // só conta num arquivo que já declara um caminho do catálogo com o mesmo começo (`/pedidos/{}/historico` ao lado de
  // `/pedidos`, na tabela de rotas ou no cliente da integração); a rota de tela (`/fit`) não é endpoint.
  const httpPaths = new Set(changes.filter((c) => c.kind === 'route' || c.kind === 'call').flatMap((c) => [c.name, c.from ?? ''].map((n) => n.slice(n.indexOf(' ') + 1))))
  const first = (path: string) => path.split('/')[1]
  const routeTable = (file: string, path: string) => after.some((f) => f.kind === 'path' && f.file === file && f.name !== path && first(f.name) === first(path) && inCatalog(`* ${f.name}`))
  for (const c of changes) {
    if (c.kind === 'path') {
      if (httpPaths.has(c.name) || (c.from && httpPaths.has(c.from))) continue
      const old = c.from && inCatalog(`* ${c.from}`)
      const gone = c.change === 'removed' && inCatalog(`* ${c.name}`)
      if (c.change === 'added' && !inCatalog(`* ${c.name}`) && routeTable(c.file, c.name)) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: 'caminho novo no código que nenhum endpoint do catálogo tem: crie o endpoint (edit_project upsertEndpoint) e descreva-o numa página' })
      else if (gone) out.push({ kind: c.kind, change: c.change, name: c.name, code: code(c), action: `saiu do código e segue no catálogo (${gone.connectorId}/${gone.endpointId}): tire o endpoint ou marque obsoleto` })
      else if (c.change === 'renamed' && old && !inCatalog(`* ${c.name}`)) out.push({ kind: c.kind, change: c.change, name: c.name, from: c.from, code: code(c), action: `mudou de caminho e o catálogo tem o de antes (${old.connectorId}/${old.endpointId}): corrija o path do endpoint` })
      continue
    }
    const cites = c.kind === 'route' ? routeCitations(docs, c, sources, apiBase, inCatalog(c.name)) : citations(docs, c, sources)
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

/** Arquivos da pasta lidos atrás do vizinho de um fato novo (a migration de antes fica em outro arquivo). */
const SIBLING_FILES_MAX = 40

/**
 * O fato novo que nenhuma página cita ganha a linha em que o vizinho do mesmo tipo é citado (`beside`): a migration
 * 0003 entra ao lado da 0002, o job novo ao lado do que já existe. Sem isso o agente lia a página inteira para achar
 * onde escrever. Os vizinhos saem dos arquivos que mudaram e dos outros arquivos da mesma pasta.
 */
async function besideSiblings(root: string, pending: Pending[], docs: DocFile[], sources: readonly FactSource[], known: readonly BackendFact[]): Promise<void> {
  const folders = new Map<string, BackendFact[]>()
  const inFolder = async (dir: string): Promise<BackendFact[]> => {
    const cached = folders.get(dir)
    if (cached) return cached
    const read: { path: string; text: string }[] = []
    const names = (await readdir(join(root, dir), { withFileTypes: true }).catch(() => [])).filter((e) => e.isFile()).map((e) => e.name).sort()
    for (const name of names.slice(-SIBLING_FILES_MAX)) {
      const file = dir === '.' ? name : `${dir}/${name}`
      if (!sources.some((s) => s.matches(file))) continue
      const text = await readFile(join(root, file), 'utf8').catch(() => '')
      if (text.length <= MAX_BYTES) read.push({ path: file, text })
    }
    const out = await factsInFiles(read, sources)
    folders.set(dir, out)
    return out
  }
  for (const p of pending) {
    if (p.change !== 'added' || p.cites?.length || !p.code || !/novo e nenhuma página cita/.test(p.action)) continue
    const dir = dirname(p.code.file).split(sep).join('/')
    const siblings = [...known, ...(await inFolder(dir))].filter((f) => f.kind === p.kind && f.name !== p.name)
    // O vizinho mais perto: o do mesmo arquivo ou pasta, e o último pelo nome (a migration de número mais alto).
    const near = (f: BackendFact) => (f.file === p.code!.file ? 2 : dirname(f.file).split(sep).join('/') === dir ? 1 : 0)
    siblings.sort((a, b) => near(b) - near(a) || b.name.localeCompare(a.name))
    for (const sibling of siblings) {
      const found = citations(docs, sibling, sources).filter((c) => /\.md$/i.test(c.file) && !/^(AGENTS|CLAUDE|README)\.md$/i.test(c.file))
      if (found.length) {
        p.beside = found[found.length - 1]!
        break
      }
    }
  }
}

/** Os nomes que as páginas e o catálogo citam e que o código renomeou, tirou ou ganhou ao lado (cited-names.ts). */
async function namePending(root: string, docsRoot: string, base: string, wsDir: string, changed: Changed[], docs: DocFile[], facts: FactChange[], inWorkspace: (p: string) => boolean): Promise<Pending[]> {
  if (!changed.length) return []
  const catalog: { file: string; text: string; json: unknown }[] = []
  for (const dir of ['flows', 'connectors', 'schemas']) {
    const walk = async (d: string): Promise<void> => {
      for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
        const p = join(d, e.name)
        if (e.isDirectory()) await walk(p)
        else if (e.name.endsWith('.json')) {
          const text = await readFile(p, 'utf8').catch(() => '')
          try {
            catalog.push({ file: relative(docsRoot, p).split(sep).join('/'), text, json: JSON.parse(text) })
          } catch {
            // JSON quebrado: o validate acusa
          }
        }
      }
    }
    await walk(join(wsDir, dir))
  }
  // As instruções do repositório (AGENTS.md, CLAUDE.md) citam padrões de código (`usePode`), não o sistema; uma
  // decisão (ADR) é registro do que valia na época.
  const documented = documentedNames(docs.filter((d) => !/^(AGENTS|CLAUDE)\.md$/i.test(d.file) && !/(^|\/)(decisoes|decisions|adrs?)\//i.test(d.file)).map((d) => d.text), catalog.map((c) => c.json))
  if (!documented.size) return []
  const files: NameFile[] = []
  for (const c of changed) {
    const before = c.status === 'A' || base === EMPTY_TREE ? '' : await git(root, 'show', `${base}:${c.old ?? c.path}`).catch(() => '')
    const after = c.status === 'D' ? '' : await readFile(join(root, c.path), 'utf8').catch(() => '')
    if (before.length <= MAX_BYTES && after.length <= MAX_BYTES) files.push({ path: c.path, before, after })
  }
  const stillInCode = async (name: string) => {
    const out = await git(root, 'grep', '-l', '-I', '-w', '-F', ...(name.includes('-') ? ['-i'] : []), '--untracked', '-e', name, '--').catch(() => '')
    return out.split('\n').some((p) => p && !SKIP.test(p) && !TEST.test(p) && !inWorkspace(p) && !DOC.test(p) && NAMED.test(p))
  }
  // O que uma fonte de fatos já relatou (a variável renomeada) não se repete aqui.
  const known = new Set(facts.flatMap((f) => [f.name, f.from ?? '']))
  const where = (name: string) => {
    const re = new RegExp(`(?<![\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, name.includes('-') ? 'i' : '')
    const out: Citation[] = []
    // Nas páginas, só o nome em código (`x`); no catálogo, só o nome entre aspas: a palavra solta da prosa não conta.
    const cited = (line: string, json: boolean) => (json ? line.match(/"[^"]*"/g) ?? [] : line.match(/`[^`]+`/g) ?? []).some((piece) => re.test(piece))
    for (const d of docs) d.text.split('\n').forEach((line, i) => cited(line, false) && out.push({ file: d.file, line: i + 1, text: line.trim().slice(0, 160) }))
    for (const d of catalog) d.text.split('\n').forEach((line, i) => cited(line, true) && out.push({ file: d.file, line: i + 1, text: line.trim().slice(0, 160) }))
    return out.slice(0, 8)
  }
  const out: Pending[] = []
  for (const c of await nameChanges(files, documented, stillInCode)) {
    if (known.has(c.name) || (c.from && known.has(c.from))) continue
    const code = { file: c.file, line: c.line }
    if (c.change === 'renamed') out.push({ kind: 'name', change: c.change, name: c.name, from: c.from, code, action: 'o código trocou o nome que a documentação cita: troque nas páginas e no catálogo', cites: where(c.from!) })
    else if (c.change === 'removed') out.push({ kind: 'name', change: c.change, name: c.name, code, action: 'saiu do código e a documentação ainda cita: tire ou troque cada citação', cites: where(c.name) })
    else out.push({ kind: 'name', change: c.change, name: c.name, code, action: `novo ao lado de ${c.beside}, que a documentação cita, e nenhuma página cita este: documente`, cites: where(c.beside!) })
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
    out.push(`- ${p.kind} ${p.from ? `${p.from} → ` : ''}${p.name}${where}: ${p.action}${p.proposal ? ` (previsto na proposta ${p.proposal.id}, ${p.proposal.file})` : ''}`)
    for (const c of p.cites ?? []) out.push(`    ${c.file}:${c.line}  ${c.text}`)
    if (p.beside) out.push(`    ao lado de ${p.beside.file}:${p.beside.line}  ${p.beside.text}`)
  }
  return `${out.join('\n')}\n`
}
