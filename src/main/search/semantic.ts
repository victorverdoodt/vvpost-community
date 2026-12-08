// A busca por sentido, opcional: um modelo local de embeddings (EmbeddingGemma 300M, quantizado) que roda na CPU pelo
// transformers.js. Nada vem com o VVPost: `vvpost search --install-semantic` baixa o runtime e o modelo para a pasta do
// usuário, com o checksum de cada arquivo conferido. Sem a instalação, a busca é só o BM25, como sempre foi. Nada sai
// da máquina: o modelo roda aqui, sem chave nem rede depois de baixado.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { networkFetch } from '@vvpost/core/net'
import { defaultUserDataDir } from '@vvpost/core/paths'
import type { IndexedUnit } from '@vvpost/core/search'
import { t } from '../i18n'

/** O modelo, numa revisão fixa: os vetores de hoje são os de amanhã. Termos de uso: https://ai.google.dev/gemma/terms */
export const SEMANTIC_MODEL = {
  id: 'onnx-community/embeddinggemma-300m-ONNX',
  revision: '5090578d9565bb06545b4552f76e6bc2c93e4a66',
  dtype: 'q8',
  dims: 768,
  query: 'task: search result | query: ',
  document: (title: string) => `title: ${title.replace(/\s+/g, ' ').slice(0, 200)} | text: `,
  /** Os arquivos com o sha256 de cada um, na revisão fixa: um arquivo diferente para a instalação. */
  files: {
    'config.json': '6e1f06404b7163e0325ed2ea3e6781cde50f4a50b31780a95ad0d30e8404d77b',
    'tokenizer.json': '4dda02faaf32bc91031dc8c88457ac272b00c1016cc679757d1c441b248b9c47',
    'tokenizer_config.json': '3ca953eea6c3c9fcda9cf3df22949ff18b216f7c74bd6459230f3f1013953f3a',
    'special_tokens_map.json': '2f7b0adf4fb469770bb1490e3e35df87b1dc578246c5e7e6fc76ecf33213a397',
    'onnx/model_quantized.onnx': '172efde319fe1542dc41f31be6154910b05b78f7a861c265c4600eec906bd6d8',
    'onnx/model_quantized.onnx_data': '705626e28e4c23c82ade34566b4197d97f534c12275fa406dfb71e9937d388c0'
  } as Record<string, string>
}
const RUNTIME = '@huggingface/transformers@3.8.1'
/** Quanto do texto de cada unidade entra no vetor (o modelo lê até 2048 tokens; a cabeça da seção basta). */
const DOC_CHARS = 1500

export function semanticDir(env: NodeJS.ProcessEnv = process.env): string {
  return env['VVPOST_SEMANTIC_DIR'] ?? join(defaultUserDataDir(env), 'semantic')
}

const modelDir = (dir: string) => join(dir, 'models', SEMANTIC_MODEL.id)

/** Instalada e não desligada (`VVPOST_SEMANTIC=0` desliga sem desinstalar). */
export function semanticEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env['VVPOST_SEMANTIC'] === '0') return false
  return existsSync(join(semanticDir(env), 'installed.json'))
}

async function sha256(file: string): Promise<string> {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(file)) h.update(chunk)
  return h.digest('hex')
}

/** Baixa o runtime (npm, sem os binários de CUDA) e o modelo na revisão fixa, conferindo o checksum de cada arquivo. */
export async function installSemantic(env: NodeJS.ProcessEnv, log: (line: string) => void): Promise<void> {
  const dir = semanticDir(env)
  mkdirSync(dir, { recursive: true })
  if (!existsSync(join(dir, 'package.json'))) writeFileSync(join(dir, 'package.json'), '{"name":"vvpost-semantic","private":true}\n')
  log(`runtime: ${RUNTIME}`)
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
  const r = spawnSync(npm, ['install', RUNTIME, '--no-audit', '--no-fund', '--omit=dev', '--onnxruntime-node-install-cuda=skip'], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.status !== 0) throw new Error(t('npm install {pkg} falhou ({why})', { pkg: RUNTIME, why: String(r.status ?? r.error?.message) }))
  const base = `https://huggingface.co/${SEMANTIC_MODEL.id}/resolve/${SEMANTIC_MODEL.revision}/`
  const hashes: Record<string, string> = {}
  for (const [file, expected] of Object.entries(SEMANTIC_MODEL.files)) {
    const target = join(modelDir(dir), file)
    mkdirSync(dirname(target), { recursive: true })
    if (!existsSync(target) || (expected && (await sha256(target)) !== expected)) {
      log(`modelo: ${file}`)
      const res = await networkFetch(base + file, {})
      if (!res.ok || !res.body) throw new Error(t('download de {file}: HTTP {status}', { file, status: res.status }))
      const tmp = `${target}.part`
      writeFileSync(tmp, Buffer.from(await res.arrayBuffer()))
      renameSync(tmp, target)
    }
    const got = await sha256(target)
    if (expected && got !== expected) {
      rmSync(target, { force: true })
      throw new Error(t('{file}: checksum diferente do fixado ({got})', { file, got }))
    }
    hashes[file] = got
  }
  writeFileSync(join(dir, 'installed.json'), `${JSON.stringify({ model: SEMANTIC_MODEL.id, revision: SEMANTIC_MODEL.revision, dtype: SEMANTIC_MODEL.dtype, runtime: RUNTIME, files: hashes }, null, 2)}\n`)
}

export function uninstallSemantic(env: NodeJS.ProcessEnv): void {
  rmSync(semanticDir(env), { recursive: true, force: true })
}

/** O pedaço do transformers.js que a busca usa (ele não é dependência do VVPost: vem da pasta da instalação). */
interface Transformers {
  env: { allowRemoteModels: boolean; localModelPath: string }
  AutoTokenizer: { from_pretrained(id: string): Promise<(texts: string[], o: object) => Promise<unknown>> }
  AutoModel: { from_pretrained(id: string, o: object): Promise<(inputs: unknown) => Promise<unknown>> }
}

interface Embedder {
  embed(texts: string[]): Promise<Float32Array[]>
}

let loading: Promise<Embedder> | null = null

/** O modelo carregado uma vez por processo (leva alguns segundos), só dos arquivos locais. */
function embedder(env: NodeJS.ProcessEnv): Promise<Embedder> {
  loading ??= (async () => {
    const dir = semanticDir(env)
    const req = createRequire(join(dir, 'package.json'))
    const mod = (await import(pathToFileURL(req.resolve('@huggingface/transformers')).href)) as Transformers & { default?: Transformers }
    // Do CommonJS (o CLI empacotado), o import dinâmico devolve o módulo em default.
    const lib = mod.env ? mod : mod.default!
    lib.env.allowRemoteModels = false
    lib.env.localModelPath = join(dir, 'models')
    const tokenizer = await lib.AutoTokenizer.from_pretrained(SEMANTIC_MODEL.id)
    // VVPOST_SEMANTIC_THREADS limita as threads da CPU (o app indexa em segundo plano com metade delas).
    const threads = Number(env['VVPOST_SEMANTIC_THREADS'])
    const model = await lib.AutoModel.from_pretrained(SEMANTIC_MODEL.id, {
      dtype: SEMANTIC_MODEL.dtype,
      ...(threads > 0 && { session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 } })
    })
    return {
      async embed(texts) {
        const out: Float32Array[] = []
        for (let i = 0; i < texts.length; i += 16) {
          const batch = texts.slice(i, i + 16)
          const inputs = await tokenizer(batch, { padding: true, truncation: true, max_length: 512 })
          const { sentence_embedding } = (await model(inputs)) as { sentence_embedding: { data: Float32Array; dims: number[] } }
          const d = sentence_embedding.dims[1]!
          for (let j = 0; j < batch.length; j++) out.push(sentence_embedding.data.slice(j * d, (j + 1) * d))
        }
        return out
      }
    }
  })()
  loading.then(() => (loaded = true)).catch(() => (loading = null))
  return loading
}

const textOf = (u: IndexedUnit) => `${SEMANTIC_MODEL.document(u.title)}${`${u.fields.ids}\n${u.text}`.slice(0, DOC_CHARS)}`
const keyOf = (text: string) => createHash('sha1').update(SEMANTIC_MODEL.revision).update(text).digest('base64url').slice(0, 22)

/** Os vetores em disco, por texto (o que não mudou não é refeito): `<pasta>/vectors/<workspace>.bin` + `.json`. */
class VectorCache {
  private readonly map = new Map<string, Float32Array>()
  private dirty = false
  private mtime = 0
  constructor(private readonly file: string) {
    this.refresh()
  }
  /** Junta o que outro processo gravou desde a última leitura (o app indexa, o MCP do cliente aproveita). */
  refresh() {
    try {
      const mtime = statSync(`${this.file}.json`).mtimeMs
      if (mtime === this.mtime) return
      const keys = JSON.parse(readFileSync(`${this.file}.json`, 'utf8')) as string[]
      const buf = readFileSync(`${this.file}.bin`)
      if (buf.byteLength !== keys.length * SEMANTIC_MODEL.dims * 4) return
      const all = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4)
      keys.forEach((k, i) => this.map.has(k) || this.map.set(k, all.slice(i * SEMANTIC_MODEL.dims, (i + 1) * SEMANTIC_MODEL.dims)))
      this.mtime = mtime
    } catch {
      // sem cache ainda (ou de outro modelo): segue com o que tem
    }
  }
  get(k: string) {
    return this.map.get(k)
  }
  set(k: string, v: Float32Array) {
    this.map.set(k, v)
    this.dirty = true
  }
  /** Grava só as chaves em uso (o que saiu do workspace sai do cache). */
  save(keep: Set<string>) {
    if (!this.dirty && keep.size === this.map.size) return
    const keys = [...this.map.keys()].filter((k) => keep.has(k))
    const all = new Float32Array(keys.length * SEMANTIC_MODEL.dims)
    keys.forEach((k, i) => all.set(this.map.get(k)!, i * SEMANTIC_MODEL.dims))
    mkdirSync(dirname(this.file), { recursive: true })
    // O .bin antes do .json, e cada um por um nome temporário: quem lê no meio vê o par velho ou tamanhos que não batem.
    writeFileSync(`${this.file}.bin.tmp`, Buffer.from(all.buffer))
    renameSync(`${this.file}.bin.tmp`, `${this.file}.bin`)
    writeFileSync(`${this.file}.json.tmp`, JSON.stringify(keys))
    renameSync(`${this.file}.json.tmp`, `${this.file}.json`)
    this.mtime = statSync(`${this.file}.json`).mtimeMs
    this.dirty = false
  }
}

const caches = new Map<string, VectorCache>()
const indexing = new Map<string, Promise<void>>()

/** Andamento da indexação de um workspace, para quem mostra (a barra do app, o CLI). */
export interface SemanticProgress {
  phase: 'model' | 'indexing' | 'ready'
  /** Unidades com vetor e o total do workspace. */
  done: number
  total: number
}

/** Até quantas unidades sem vetor a busca espera; acima disso responde só pelo BM25 e indexa em segundo plano. */
const WAIT_MAX = 32
let loaded = false

/**
 * O arquivo dos vetores de um workspace. A pasta entra normalizada (no Windows sem maiúsculas), para o app, o MCP do
 * cliente de IA e o CLI caírem no mesmo arquivo e um aproveitar o que o outro já indexou.
 */
function cacheFile(env: NodeJS.ProcessEnv, workspace: string): string {
  const dir = process.platform === 'win32' ? resolve(workspace).toLowerCase() : resolve(workspace)
  return join(semanticDir(env), 'vectors', createHash('sha1').update(dir).digest('hex').slice(0, 16))
}

function cacheFor(file: string): VectorCache {
  let cache = caches.get(file)
  if (!cache) caches.set(file, (cache = new VectorCache(file)))
  else cache.refresh()
  return cache
}

/** A trava de quem indexa um workspace: o pid no `.lock` ao lado dos vetores. Trava de processo morto não vale. */
function lockedByOther(file: string): boolean {
  try {
    const pid = Number(readFileSync(`${file}.lock`, 'utf8'))
    if (!pid || pid === process.pid) return false
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM: o processo existe, só é de outro usuário.
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

function lock(file: string): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.lock`, String(process.pid))
}

function unlock(file: string): void {
  try {
    if (Number(readFileSync(`${file}.lock`, 'utf8')) === process.pid) rmSync(`${file}.lock`, { force: true })
  } catch {
    // já saiu
  }
}

/** Calcula os vetores que faltam, gravando a cada lote (outro processo, ou a próxima abertura, aproveita o que já foi). */
function index(env: NodeJS.ProcessEnv, file: string, cache: VectorCache, texts: string[], keys: string[], onProgress?: (p: SemanticProgress) => void): Promise<void> {
  const run = indexing.get(file) ?? Promise.resolve()
  const next = run.then(async () => {
    const total = keys.length
    const missing = () => [...new Set(keys.map((k, i) => (cache.get(k) ? -1 : i)).filter((i) => i >= 0))]
    // Tudo já em cache: nem carrega o modelo.
    if (!missing().length) return void onProgress?.({ phase: 'ready', done: total, total })
    // Outro processo (o app, o MCP de outro cliente) já indexa este workspace: acompanha pelo cache em disco.
    while (lockedByOther(file)) {
      onProgress?.({ phase: 'indexing', done: total - missing().length, total })
      await new Promise((r) => setTimeout(r, 2000))
      cache.refresh()
    }
    const todo = missing()
    let done = total - todo.length
    if (!todo.length) return void onProgress?.({ phase: 'ready', done, total })
    lock(file)
    try {
      if (!loaded) onProgress?.({ phase: 'model', done, total })
      const e = await embedder(env)
      const keep = new Set(keys)
      // Lotes de 16 (o andamento anda a cada poucos segundos); grava a cada 64, para outro processo aproveitar.
      for (let i = 0; i < todo.length; i += 16) {
        onProgress?.({ phase: 'indexing', done, total })
        const part = todo.slice(i, i + 16)
        const vs = await e.embed(part.map((j) => texts[j]!))
        part.forEach((j, n) => cache.set(keys[j]!, vs[n]!))
        done += part.length
        if ((i / 16) % 4 === 3) cache.save(keep)
      }
      cache.save(keep)
    } finally {
      unlock(file)
    }
    onProgress?.({ phase: 'ready', done: total, total })
  })
  // O erro chega a quem espera `next`; a fila só não pode derrubar o processo com uma rejeição sem dono.
  indexing.set(file, next.catch(() => {}).finally(() => indexing.get(file) === next && indexing.delete(file)))
  return next
}

/**
 * A semelhança de cada unidade com a pergunta (id → cosseno), ou null sem a busca por sentido. Com `wait: false` (o MCP),
 * não segura a resposta: se o modelo ainda carrega ou faltam muitos vetores, indexa em segundo plano e devolve null (a
 * busca sai pelo BM25), com `pending` dizendo quanto falta.
 */
export async function semanticSimilarity(
  env: NodeJS.ProcessEnv,
  workspace: string,
  units: readonly IndexedUnit[],
  query: string,
  options: {
    wait?: boolean
    pending?: (p: SemanticProgress) => void
    /** Indexa fora deste processo (o MCP): a inferência em lote aqui seguraria as respostas. Sem ela, indexa aqui. */
    background?: () => void
  } = {}
): Promise<Map<string, number> | null> {
  if (!semanticEnabled(env) || !query.trim()) return null
  const file = cacheFile(env, workspace)
  const cache = cacheFor(file)
  const texts = units.map(textOf)
  const keys = texts.map(keyOf)
  const missing = new Set(keys.filter((k) => !cache.get(k))).size
  // Sem esperar: com o modelo ainda carregando, muitos vetores faltando ou outro processo indexando (o resto chega em
  // segundos pelo disco), responde pelo BM25.
  if (options.wait === false && (!loaded || missing > WAIT_MAX || (missing > 0 && lockedByOther(file)))) {
    if (lockedByOther(file)) {
      // já indexando lá fora
    } else if (missing > WAIT_MAX && options.background) options.background()
    else if (missing) index(env, file, cache, texts, keys).catch(() => {})
    // O modelo da pergunta carrega aqui mesmo (uma vez, alguns segundos), para a próxima busca.
    embedder(env).catch(() => {})
    options.pending?.({ phase: loaded ? 'indexing' : 'model', done: keys.length - missing, total: keys.length })
    return null
  }
  const [, q] = await Promise.all([missing ? index(env, file, cache, texts, keys) : null, embedder(env).then((e) => e.embed([SEMANTIC_MODEL.query + query]))])
  const qv = q[0]!
  const out = new Map<string, number>()
  units.forEach((u, i) => {
    const v = cache.get(keys[i]!)
    if (!v) return
    let dot = 0
    for (let d = 0; d < v.length; d++) dot += v[d]! * qv[d]!
    if (dot > (out.get(u.id) ?? -1)) out.set(u.id, dot)
  })
  return out
}

/** Indexa (o MCP chama ao conectar; o app, ao abrir o workspace), para a primeira busca não esperar o modelo. */
export function warmSemantic(env: NodeJS.ProcessEnv, workspace: string, units: readonly IndexedUnit[], onProgress?: (p: SemanticProgress) => void): Promise<void> {
  if (!semanticEnabled(env)) return Promise.resolve()
  const file = cacheFile(env, workspace)
  const cache = cacheFor(file)
  const texts = units.map(textOf)
  return index(env, file, cache, texts, texts.map(keyOf), onProgress)
}

/**
 * Roda `vvpost search --index` num processo à parte para o workspace (um por vez por processo): o MCP indexa assim em
 * segundo plano sem segurar as respostas. Null quando não há o cli.js ao lado (os testes, no código-fonte).
 */
const spawned = new Map<string, ChildProcess>()
export function spawnIndexer(env: NodeJS.ProcessEnv, workspace: string): ChildProcess | null {
  const running = spawned.get(workspace)
  if (running && running.exitCode === null) return running
  const cli = [join(__dirname, 'cli.js'), join(__dirname, '..', 'cli.js')].find((p) => existsSync(p))
  if (!cli || !semanticEnabled(env)) return null
  const child = spawn(process.execPath, [cli, 'search', '--index', '--workspace', workspace, '--json', '-'], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
    // O executável do Electron roda o cli.js como Node; no Node, a variável não faz nada.
    env: { ...env, ELECTRON_RUN_AS_NODE: '1', VVPOST_SEMANTIC_THREADS: env['VVPOST_SEMANTIC_THREADS'] ?? String(Math.max(1, Math.floor(cpus().length / 2))) }
  })
  child.on('error', () => {})
  spawned.set(workspace, child)
  return child
}
