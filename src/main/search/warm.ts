// O aquecimento da busca ao abrir o workspace: um processo à parte (o próprio `vvpost search --index`, no executável do
// app como Node) lê páginas,
// catálogo e código e, com a busca por sentido instalada, calcula os vetores que faltam. O modelo nunca carrega no
// processo do app: quando termina, o processo sai e a memória volta. Os vetores ficam no cache em disco, que o MCP do
// cliente de IA (stdio) e o CLI leem: a primeira busca do agente já não espera a indexação.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cpus } from 'node:os'
import { join } from 'node:path'
import type { SearchIndexState } from '@shared/ipc'
import { semanticEnabled } from './semantic'

/** Depois de uma mudança nos arquivos, espera isto parado antes de indexar de novo (salvar em série não dispara vários). */
const REBUILD_AFTER_MS = 15_000

let state: SearchIndexState = { status: 'idle', semantic: false }
let current: { dir: string; child: ChildProcess | null; started: number } | null = null
let again: ReturnType<typeof setTimeout> | null = null
// O processo de indexar não sobrevive ao app (no Linux e no macOS, o filho ficaria órfão até terminar).
process.on('exit', () => current?.child?.kill())

/** O estado do workspace `dir`; abrir outro (ou o primeiro) começa a montar. */
export function searchIndexState(dir: string | null): SearchIndexState {
  if (!dir) return { status: 'idle', semantic: semanticEnabled() }
  if (current?.dir !== dir) start(dir)
  return state
}

export function rebuildSearchIndex(dir: string | null): SearchIndexState {
  if (dir) start(dir)
  return searchIndexState(dir)
}

/** Um arquivo do workspace mudou: com a busca por sentido, indexa de novo o que mudou (o resto vem do cache). */
export function searchFilesChanged(): void {
  if (!current || !semanticEnabled()) return
  const dir = current.dir
  if (again) clearTimeout(again)
  again = setTimeout(() => {
    again = null
    if (current?.dir === dir && !current.child) start(dir)
  }, REBUILD_AFTER_MS)
}

export function stopSearchIndex(): void {
  current?.child?.kill()
}

function start(dir: string): void {
  current?.child?.kill()
  const semantic = semanticEnabled()
  state = { status: 'reading', semantic }
  const run = { dir, child: null as ChildProcess | null, started: Date.now() }
  current = run
  // O cli.js fica em out/main (este módulo pode estar num chunk, em out/main/chunks); metade da CPU, para o app seguir
  // leve enquanto indexa.
  const cli = [join(__dirname, 'cli.js'), join(__dirname, '..', 'cli.js')].find((p) => existsSync(p)) ?? join(__dirname, 'cli.js')
  // O executável do app como Node (ELECTRON_RUN_AS_NODE, como o hook de commit): o utilityProcess derruba o runtime
  // ONNX nativo ao carregar o modelo.
  const child = spawn(process.execPath, [cli, 'search', '--index', '--workspace', dir, '--json', '-'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', VVPOST_SEMANTIC_THREADS: String(Math.max(1, Math.floor(cpus().length / 2))) }
  })
  child.on('error', (err) => {
    if (current === run) state = { status: 'error', semantic, message: err.message }
  })
  run.child = child
  let buffer = ''
  child.stdout?.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    let nl
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl)
      buffer = buffer.slice(nl + 1)
      if (current === run) apply(line, run.started, semantic)
    }
  })
  // A última linha do stderr vira a mensagem do erro (o processo morreu antes de dizer o passo).
  let lastError = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    const lines = chunk.toString('utf8').trim().split('\n')
    lastError = lines[lines.length - 1] ?? lastError
  })
  child.on('exit', (code) => {
    if (current !== run) return
    run.child = null
    if (state.status !== 'ready' && state.status !== 'error') state = { status: 'error', semantic, message: lastError || `exit ${code}` }
  })
}

function apply(line: string, started: number, semantic: boolean): void {
  let p: { phase?: string; done?: number; total?: number; units?: number; message?: string }
  try {
    p = JSON.parse(line) as typeof p
  } catch {
    return
  }
  switch (p.phase) {
    case 'reading':
    case 'model':
      state = { status: p.phase, semantic }
      break
    case 'indexing':
      state = { status: 'indexing', semantic, done: p.done ?? 0, total: p.total ?? 0 }
      break
    case 'ready':
      state = { status: 'ready', semantic, ...(p.units !== undefined && { units: p.units }), ms: Date.now() - started }
      break
    case 'error':
      state = { status: 'error', semantic, ...(p.message && { message: p.message }) }
      break
  }
}
