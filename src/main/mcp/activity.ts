import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { enclosingProjectDir } from '@vvpost/core/projects'
import type { McpActivityEvent } from '@shared/ipc'

/**
 * O que o agente está fazendo pelo MCP, ao vivo no app: cada chamada de ferramenta vira duas linhas
 * (início e fim) num arquivo por workspace, fora da pasta do projeto (nada entra no Git). O servidor
 * do app e o `vvpost-mcp` que o cliente de IA inicia por stdio gravam no mesmo arquivo, e o app
 * acompanha esse arquivo: a atividade aparece com o servidor ligado no app ou não.
 *
 * Só o resumo da chamada: nomes e valores curtos dos argumentos e alguns campos da resposta, depois
 * do Secret Sanitizer. Corpos, schemas e textos longos aparecem só pelo nome do campo.
 */

/** Acima disso o arquivo recomeça (fica só a sessão corrente). */
const MAX_BYTES = 256 * 1024
const MAX_VALUE = 60
const MAX_LINE = 160

/** A raiz do workspace: um projeto aponta para a pasta que o contém, como o app abre. */
function workspaceRoot(dir: string): string {
  const abs = resolve(dir)
  const project = enclosingProjectDir(abs)
  const root = project ? dirname(project) : abs
  return process.platform === 'win32' ? root.toLowerCase() : root
}

/** O arquivo de atividade do workspace, o mesmo para o app e para o stdio. */
export function activityFile(workspaceDir: string, base = tmpdir()): string {
  const user = typeof process.getuid === 'function' ? `-${process.getuid()}` : ''
  const id = createHash('sha256').update(workspaceRoot(workspaceDir)).digest('hex').slice(0, 16)
  return join(base, `vvpost-mcp${user}`, `${id}.jsonl`)
}

/**
 * A pasta de presença do workspace: cada `vvpost-mcp` por stdio deixa ali um arquivo com o próprio
 * pid enquanto roda. O app conta os vivos para mostrar o MCP ativo mesmo sem o servidor dele ligado.
 */
export function presenceDir(workspaceDir: string, base = tmpdir()): string {
  return activityFile(workspaceDir, base).replace(/\.jsonl$/, '.clients')
}

/** Marca este processo como servidor ativo do workspace; o arquivo some quando ele termina. */
export function registerPresence(workspaceDir: string, dir = presenceDir(workspaceDir)): () => void {
  const file = join(dir, `${process.pid}.json`)
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(file, `${JSON.stringify({ pid: process.pid, at: new Date().toISOString() })}\n`, { mode: 0o600 })
  } catch {
    // sem pasta temporária gravável: o app só não vê este servidor
    return () => undefined
  }
  const remove = () => {
    try {
      rmSync(file, { force: true })
    } catch {
      // já saiu
    }
  }
  process.once('exit', remove)
  return () => {
    process.off('exit', remove)
    remove()
  }
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM: o processo existe, só não é nosso.
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Quantos `vvpost-mcp` por stdio estão rodando neste workspace (os arquivos de quem morreu saem). */
export function countPresence(workspaceDir: string, dir = presenceDir(workspaceDir)): number {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return 0
  }
  let count = 0
  for (const name of names) {
    const pid = Number(/^(\d+)\.json$/.exec(name)?.[1])
    if (!Number.isInteger(pid) || pid <= 0) continue
    if (pid === process.pid || alive(pid)) count++
    else {
      try {
        rmSync(join(dir, name), { force: true })
      } catch {
        // outro app limpou primeiro
      }
    }
  }
  return count
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

function scalar(value: unknown): string | undefined {
  if (typeof value === 'string') return value.length <= MAX_VALUE && !value.includes('\n') ? JSON.stringify(value) : undefined
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value) && value.length <= 4 && value.every((v) => typeof v === 'string' && v.length <= 40)) return JSON.stringify(value)
  return undefined
}

/** `{ file: "docs/guia.md", edits }`: valores curtos aparecem, o resto só pelo nome. */
/** Argumentos que são segredo (a chave do agente no unlock): aparecem só pelo nome. */
const SECRET_ARGS: ReadonlySet<string> = new Set(['chave', 'key'])

export function summarizeArgs(args: Record<string, unknown>): string {
  const parts = Object.entries(args).map(([key, value]) => {
    const shown = SECRET_ARGS.has(key) ? undefined : scalar(value)
    return shown === undefined ? key : `${key}: ${shown}`
  })
  return parts.length ? clip(`{ ${parts.join(', ')} }`, MAX_LINE) : ''
}

/** Campos que dizem o resultado em poucas palavras, na ordem em que aparecem. */
const RESULT_KEYS = ['written', 'applied', 'saved', 'count', 'total', 'status', 'file', 'path', 'id', 'version', 'ok', 'passed', 'failed']

export function summarizeResult(payload: unknown, error?: string): string {
  if (error) {
    const message = payload && typeof payload === 'object' ? (payload as { error?: unknown }).error : undefined
    return clip(`${error}${typeof message === 'string' ? `: ${message}` : ''}`, MAX_LINE)
  }
  if (!payload || typeof payload !== 'object') return 'ok'
  const record = payload as Record<string, unknown>
  const parts: string[] = []
  for (const key of RESULT_KEYS) {
    const shown = scalar(record[key])
    if (shown !== undefined) parts.push(`${key}: ${shown}`)
    if (parts.length === 3) break
  }
  for (const [key, value] of Object.entries(record)) {
    if (parts.length >= 3) break
    if (Array.isArray(value) && !RESULT_KEYS.includes(key)) parts.push(`${key}: ${value.length}`)
  }
  return parts.length ? clip(parts.join(', '), MAX_LINE) : 'ok'
}

/** Grava a atividade de um servidor. Falha de disco nunca derruba a chamada da ferramenta. */
export function createActivityWriter(workspaceDir: string, file = activityFile(workspaceDir)): (event: McpActivityEvent) => void {
  let ready = false
  return (event) => {
    try {
      if (!ready) {
        mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
        ready = true
      }
      const size = (() => {
        try {
          return statSync(file).size
        } catch {
          return 0
        }
      })()
      const line = `${JSON.stringify(event)}\n`
      if (size > MAX_BYTES) writeFileSync(file, line, { mode: 0o600 })
      else appendFileSync(file, line, { mode: 0o600 })
    } catch {
      // sem pasta temporária gravável: o app só não mostra a atividade
    }
  }
}

export interface ActivityWatcher {
  close(): void
}

/**
 * Acompanha o arquivo de atividade e entrega só as linhas novas, a partir do tamanho que ele tinha
 * ao começar (o que já passou não reaparece). Observa a pasta, porque o arquivo pode ainda não existir
 * ou recomeçar.
 */
export function watchActivity(workspaceDir: string, onEvents: (events: McpActivityEvent[]) => void, file = activityFile(workspaceDir)): ActivityWatcher {
  const sizeOf = () => {
    try {
      return statSync(file).size
    } catch {
      return 0
    }
  }
  let offset = sizeOf()
  let closed = false
  let timer: NodeJS.Timeout | null = null
  const read = () => {
    timer = null
    if (closed) return
    const size = sizeOf()
    if (size < offset) offset = 0
    if (size === offset) return
    let text: string
    try {
      text = readFileSync(file).subarray(offset, size).toString('utf8')
    } catch {
      return
    }
    // Só linhas completas: o resto espera a próxima leitura.
    const end = text.lastIndexOf('\n')
    if (end < 0) return
    offset += Buffer.byteLength(text.slice(0, end + 1))
    const events: McpActivityEvent[] = []
    for (const line of text.slice(0, end).split('\n')) {
      try {
        const event = JSON.parse(line) as McpActivityEvent
        if (event && typeof event.tool === 'string' && typeof event.call === 'string') events.push(event)
      } catch {
        // linha estranha: ignorada
      }
    }
    if (events.length) onEvents(events)
  }
  const schedule = () => {
    timer ??= setTimeout(read, 50)
  }
  let watcher: FSWatcher | null = null
  try {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    watcher = watch(dirname(file), schedule)
    watcher.on('error', () => undefined)
  } catch {
    // sem pasta temporária: a sondagem abaixo ainda lê
  }
  // fs.watch pode perder eventos (rede, alguns antivírus no Windows): uma leitura por segundo cobre.
  const poll = setInterval(schedule, 1000)
  poll.unref?.()
  return {
    close() {
      closed = true
      if (timer) clearTimeout(timer)
      clearInterval(poll)
      watcher?.close()
    }
  }
}
