import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { t } from '../i18n'

/**
 * Ferramentas de plugin (contributes.tools): um programa externo que o código do plugin roda por ctx.tools.run. A imagem
 * sai do Dockerfile do plugin, montada nesta máquina na primeira vez (a tag leva o hash da pasta, então mudar o
 * Dockerfile monta outra). Cada execução roda sem rede, com a pasta do workspace só leitura em /work, uma pasta vazia
 * em /out e um teto de tempo; o que o comando grava em /out volta ao plugin, com teto.
 */

export const TOOL_DEFAULT_TIMEOUT_MS = 120_000
export const TOOL_MAX_ARGS = 64
export const TOOL_MAX_ARG_BYTES = 4096
export const TOOL_MAX_OUT_FILES = 64
export const TOOL_MAX_OUT_BYTES = 32 * 1024 * 1024
/** stdout e stderr guardados de cada execução (o fim, que é onde está o erro). */
export const TOOL_MAX_LOG_BYTES = 64 * 1024
/** Arquivos da pasta do Dockerfile lidos para a tag (o contexto do build). */
const MAX_CONTEXT_FILES = 500
const MAX_CONTEXT_BYTES = 64 * 1024 * 1024

export interface PluginToolDecl {
  id: string
  dockerfile: string
  description?: string
  timeoutMs?: number
}

/** O que o plugin pede: o processo manda isto ao host (protocolo `tool`). */
export interface PluginToolRequest {
  tool: string
  args: string[]
  timeoutMs?: number
  /** Arquivos de entrada que o plugin manda (nome → texto), montados só leitura em /in: ex. o texto ainda não salvo. */
  input?: Record<string, string>
}

export const TOOL_MAX_INPUT_FILES = 16
export const TOOL_MAX_INPUT_BYTES = 4 * 1024 * 1024
const INPUT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/

export interface PluginToolFile {
  path: string
  /** Conteúdo em base64. */
  data: string
  bytes: number
}

export type PluginToolResult =
  | { ok: true; result: { code: number; stdout: string; stderr: string; files: PluginToolFile[]; truncated: boolean; durationMs: number } }
  | { ok: false; error: { code: string; message: string } }

export interface ToolExecResult {
  code: number
  stdout: string
  stderr: string
}

/** Roda um programa (o docker), com o fim do stdout e do stderr; `signal` mata o processo. */
export type ToolExec = (file: string, args: string[], signal: AbortSignal) => Promise<ToolExecResult>

export const spawnExec: ToolExec = (file, args, signal) =>
  new Promise((resolvePromise, reject) => {
    const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    const out: Buffer[] = []
    const err: Buffer[] = []
    const keep = (list: Buffer[], chunk: Buffer) => {
      list.push(chunk)
      let size = list.reduce((n, b) => n + b.length, 0)
      while (size > TOOL_MAX_LOG_BYTES && list.length > 1) size -= list.shift()!.length
    }
    child.stdout.on('data', (c: Buffer) => keep(out, c))
    child.stderr.on('data', (c: Buffer) => keep(err, c))
    const abort = () => child.kill('SIGKILL')
    signal.addEventListener('abort', abort, { once: true })
    child.on('error', (e) => {
      signal.removeEventListener('abort', abort)
      reject(e)
    })
    child.on('close', (code) => {
      signal.removeEventListener('abort', abort)
      const tail = (list: Buffer[]) => Buffer.concat(list).subarray(-TOOL_MAX_LOG_BYTES).toString('utf8')
      resolvePromise({ code: code ?? -1, stdout: tail(out), stderr: tail(err) })
    })
  })

export interface ToolRunnerOptions {
  /** O programa do Docker (padrão: docker, ou VVPOST_DOCKER). */
  docker?: string
  exec?: ToolExec
  /** Onde nasce a pasta /out de cada execução (padrão: a temporária do sistema). */
  scratchDir?: string
}

export interface ToolRunInput {
  pluginId: string
  pluginDir: string
  tool: PluginToolDecl
  request: PluginToolRequest
  /** A pasta montada só leitura em /work. Sem ela, a execução é recusada. */
  workspaceDir?: string
  signal: AbortSignal
}

const fail = (code: string, message: string): PluginToolResult => ({ ok: false, error: { code, message } })

/** Confere os argumentos que vêm do plugin: lista de textos, sem NUL, com teto de quantidade e tamanho. */
export function checkToolArgs(args: unknown): string | null {
  if (!Array.isArray(args)) return t('ctx.tools.run espera uma lista de argumentos (textos)')
  if (args.length > TOOL_MAX_ARGS) return t('no máximo {max} argumentos', { max: TOOL_MAX_ARGS })
  for (const a of args) {
    if (typeof a !== 'string') return t('todo argumento é texto')
    if (a.includes('\0')) return t('argumento com caractere nulo')
    if (Buffer.byteLength(a) > TOOL_MAX_ARG_BYTES) return t('argumento maior que {max} bytes', { max: TOOL_MAX_ARG_BYTES })
  }
  return null
}

/** Confere os arquivos de entrada: nomes simples (sem pasta), texto, com teto de quantidade e de bytes. */
export function checkToolInput(input: unknown): string | null {
  if (input === undefined) return null
  if (!input || typeof input !== 'object' || Array.isArray(input)) return t('input é um objeto nome → texto')
  const entries = Object.entries(input as Record<string, unknown>)
  if (entries.length > TOOL_MAX_INPUT_FILES) return t('no máximo {max} arquivos de entrada', { max: TOOL_MAX_INPUT_FILES })
  let total = 0
  for (const [name, text] of entries) {
    if (!INPUT_NAME.test(name) || name.includes('..')) return t('nome de arquivo de entrada inválido: {name}', { name })
    if (typeof text !== 'string') return t('o arquivo de entrada {name} não é texto', { name })
    total += Buffer.byteLength(text)
  }
  if (total > TOOL_MAX_INPUT_BYTES) return t('os arquivos de entrada passam de 4 MB')
  return null
}

/** A pasta do Dockerfile, que precisa ficar dentro da pasta do plugin (o caminho real). */
export async function toolContext(pluginDir: string, dockerfile: string): Promise<{ dir: string; file: string } | null> {
  const root = await realpath(pluginDir).catch(() => null)
  const file = root && (await realpath(resolve(root, dockerfile)).catch(() => null))
  if (!root || !file || !file.startsWith(root + sep)) return null
  return { dir: dirname(file), file }
}

/** Hash do contexto do build (nomes e conteúdos), para a tag da imagem. */
export async function hashToolContext(dir: string): Promise<string> {
  const hash = createHash('sha256')
  let files = 0
  let bytes = 0
  const walk = async (d: string): Promise<void> => {
    const entries = (await readdir(d, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      const full = join(d, e.name)
      if (e.isDirectory()) {
        await walk(full)
        continue
      }
      if (!e.isFile()) continue
      if (++files > MAX_CONTEXT_FILES) throw new Error(t('o contexto da ferramenta passa de {max} arquivos', { max: MAX_CONTEXT_FILES }))
      const data = await readFile(full)
      bytes += data.length
      if (bytes > MAX_CONTEXT_BYTES) throw new Error(t('o contexto da ferramenta passa de 64 MB'))
      hash.update(relative(dir, full).split(sep).join('/')).update('\0').update(data).update('\0')
    }
  }
  await walk(dir)
  return hash.digest('hex').slice(0, 16)
}

export const toolImageTag = (pluginId: string, toolId: string, hash: string) => `vvpost-tool-${pluginId}-${toolId}:${hash}`

/** Os arquivos que o comando gravou em /out, com teto de quantidade e de bytes. */
async function collectOut(dir: string): Promise<{ files: PluginToolFile[]; truncated: boolean }> {
  const files: PluginToolFile[] = []
  let total = 0
  let truncated = false
  const walk = async (d: string): Promise<void> => {
    const entries = (await readdir(d, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      const full = join(d, e.name)
      if (e.isDirectory()) {
        await walk(full)
        continue
      }
      if (!e.isFile()) continue
      const size = (await stat(full)).size
      if (files.length >= TOOL_MAX_OUT_FILES || total + size > TOOL_MAX_OUT_BYTES) {
        truncated = true
        continue
      }
      total += size
      files.push({ path: relative(dir, full).split(sep).join('/'), data: (await readFile(full)).toString('base64'), bytes: size })
    }
  }
  await walk(dir)
  return { files, truncated }
}

/** Os argumentos do docker run: sem rede, raiz só leitura, sem privilégios, /work só leitura e /out gravável. */
export function dockerRunArgs(image: string, workspaceDir: string, outDir: string, args: string[], inDir?: string): string[] {
  return [
    'run', '--rm', '--network', 'none', '--read-only', '--tmpfs', '/tmp', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges',
    '--pids-limit', '512', '--memory', '4g', '--cpus', '2',
    '--mount', `type=bind,source=${workspaceDir},target=/work,readonly`,
    '--mount', `type=bind,source=${outDir},target=/out`,
    ...(inDir ? ['--mount', `type=bind,source=${inDir},target=/in,readonly`] : []),
    '-w', '/work', image, ...args
  ]
}

export class PluginToolRunner {
  private readonly docker: string
  private readonly exec: ToolExec
  /** Montagens em andamento por tag: duas chamadas ao mesmo tempo esperam a mesma. */
  private readonly builds = new Map<string, Promise<void>>()

  constructor(private readonly options: ToolRunnerOptions = {}) {
    this.docker = options.docker ?? process.env['VVPOST_DOCKER'] ?? 'docker'
    this.exec = options.exec ?? spawnExec
  }

  async run(input: ToolRunInput): Promise<PluginToolResult> {
    const { tool, request, signal } = input
    const bad = checkToolArgs(request.args) ?? checkToolInput(request.input)
    if (bad) return fail('INVALID_ARGS', bad)
    if (!input.workspaceDir) return fail('NO_WORKSPACE', t('a ferramenta {tool} precisa de um workspace aberto (a pasta vai só leitura em /work)', { tool: tool.id }))
    const context = await toolContext(input.pluginDir, tool.dockerfile)
    if (!context) return fail('TOOL_UNAVAILABLE', t('o Dockerfile {file} da ferramenta {tool} não está na pasta do plugin', { file: tool.dockerfile, tool: tool.id }))
    const started = Date.now()
    let image: string
    try {
      const week = input.pluginId === 'vvpost-security' && tool.id === 'osv' ? String(Math.floor(Date.now()/604800000)) : undefined
      const hash = await hashToolContext(context.dir)
      image = toolImageTag(input.pluginId, tool.id, week ? hash+'-'+week : hash)
      await this.ensureImage(image, context, signal, week)
    } catch (err) {
      return fail('TOOL_BUILD_FAILED', (err as Error).message)
    }
    if (signal.aborted) return fail('ABORTED', t('chamada cancelada'))
    const limit = Math.min(request.timeoutMs ?? tool.timeoutMs ?? TOOL_DEFAULT_TIMEOUT_MS, tool.timeoutMs ?? TOOL_DEFAULT_TIMEOUT_MS)
    const timer = new AbortController()
    const timeout = setTimeout(() => timer.abort(), limit)
    const onAbort = () => timer.abort()
    signal.addEventListener('abort', onAbort, { once: true })
    const outDir = await mkdtemp(join(this.options.scratchDir ?? tmpdir(), 'vvpost-tool-'))
    const inDir = request.input && Object.keys(request.input).length ? await mkdtemp(join(this.options.scratchDir ?? tmpdir(), 'vvpost-tool-in-')) : undefined
    try {
      if (inDir) {
        for (const [name, text] of Object.entries(request.input!)) await writeFile(join(inDir, name), text)
        await chmod(inDir, 0o755)
      }
      // O usuário da imagem pode não ser o desta máquina: /out é uma pasta nova e só desta execução.
      await chmod(outDir, 0o777)
      const workspace = await realpath(input.workspaceDir)
      const res = await this.exec(this.docker, dockerRunArgs(image, workspace, outDir, request.args, inDir), timer.signal)
      if (timer.signal.aborted) return signal.aborted ? fail('ABORTED', t('chamada cancelada')) : fail('TIMEOUT', t('a ferramenta {tool} passou de {ms} ms', { tool: tool.id, ms: limit }))
      const { files, truncated } = await collectOut(outDir)
      return { ok: true, result: { code: res.code, stdout: res.stdout, stderr: res.stderr, files, truncated, durationMs: Date.now() - started } }
    } catch (err) {
      return fail('TOOL_FAILED', (err as Error).message)
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', onAbort)
      await rm(outDir, { recursive: true, force: true }).catch(() => undefined)
      if (inDir) await rm(inDir, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private ensureImage(image: string, context: { dir: string; file: string }, signal: AbortSignal, week?: string): Promise<void> {
    const running = this.builds.get(image)
    if (running) return running
    const work = (async () => {
      const inspect = await this.exec(this.docker, ['image', 'inspect', '--format', '{{.Id}}', image], signal)
      if (inspect.code === 0) return
      const build = await this.exec(this.docker, ['build', '-t', image, '-f', context.file, ...(week ? ['--build-arg', 'VVPOST_DB_WEEK='+week] : []), context.dir], signal)
      if (build.code !== 0) throw new Error(t('o build da imagem {image} falhou: {log}', { image, log: build.stderr.slice(-2000) || build.stdout.slice(-2000) }))
    })()
    this.builds.set(image, work)
    work.finally(() => this.builds.delete(image)).catch(() => undefined)
    return work
  }
}
