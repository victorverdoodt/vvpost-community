import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { constants } from 'node:fs'
import { access, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { delimiter, dirname, join } from 'node:path'
import { t } from '../i18n'

/**
 * Dev Tunnels (Microsoft) para o servidor de webhooks: a mesma URL pública que o Visual Studio
 * abre para depurar webhooks, pelo CLI oficial `devtunnel`. O VVPost só roda o executável
 * (spawn direto, sem shell nem PowerShell, que muitas máquinas corporativas bloqueiam); login,
 * cache do token e o relay ficam com o CLI. Funções puras e injetáveis, para os testes rodarem
 * um devtunnel falso.
 */

/** Como rodar o CLI: o executável e os argumentos que vêm antes dos do comando (testes: node + script). */
export interface DevtunnelCommand {
  file: string
  args: readonly string[]
}

/** Caminho do devtunnel escolhido pelo usuário, acima de tudo. */
export const DEVTUNNEL_ENV = 'VVPOST_DEVTUNNEL'

const exeName = (platform: NodeJS.Platform) => (platform === 'win32' ? 'devtunnel.exe' : 'devtunnel')

/** Onde o VVPost guarda o devtunnel que ele mesmo baixou (o mesmo para o app e o CLI). */
export function managedDevtunnelPath(userDataDir: string, platform: NodeJS.Platform = process.platform): string {
  return join(userDataDir, 'bin', exeName(platform))
}

async function executable(file: string, platform: NodeJS.Platform): Promise<boolean> {
  try {
    await access(file, platform === 'win32' ? constants.F_OK : constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** PATH no Windows vem como Path; os nomes de variável lá não diferenciam maiúsculas. */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === name)
  return key === undefined ? undefined : env[key]
}

/**
 * Acha o devtunnel: $VVPOST_DEVTUNNEL, o baixado pelo VVPost, o PATH e, no Windows, a pasta
 * de links do winget (o PATH de um app aberto antes do `winget install` ainda não a tem).
 * Só .exe no Windows: .cmd e .bat precisariam de um shell.
 */
export async function findDevtunnel(options: { env: NodeJS.ProcessEnv; userDataDir?: string; platform?: NodeJS.Platform }): Promise<DevtunnelCommand | null> {
  const platform = options.platform ?? process.platform
  const name = exeName(platform)
  const chosen = options.env[DEVTUNNEL_ENV]?.trim()
  if (chosen) return (await executable(chosen, platform)) ? { file: chosen, args: [] } : null
  const candidates: string[] = []
  if (options.userDataDir) candidates.push(managedDevtunnelPath(options.userDataDir, platform))
  for (const dir of (envValue(options.env, 'PATH') ?? '').split(platform === 'win32' ? ';' : delimiter)) {
    if (dir.trim()) candidates.push(join(dir.trim().replace(/^"|"$/g, ''), name))
  }
  const local = envValue(options.env, 'LOCALAPPDATA')
  if (platform === 'win32' && local) candidates.push(join(local, 'Microsoft', 'WinGet', 'Links', name))
  for (const file of candidates) if (await executable(file, platform)) return { file, args: [] }
  return null
}

export interface DevtunnelResult {
  code: number | null
  /** stdout e stderr juntos, sem as cores do terminal. */
  output: string
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g

/** Roda um comando do devtunnel até o fim, linha a linha para quem quiser acompanhar. */
export function runDevtunnel(
  cmd: DevtunnelCommand,
  args: readonly string[],
  options: { env?: NodeJS.ProcessEnv; timeoutMs?: number; signal?: AbortSignal; onLine?: (line: string) => void } = {}
): Promise<DevtunnelResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd.file, [...cmd.args, ...args], {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: options.env ?? process.env
    })
    let output = ''
    const lines = lineReader((line) => {
      output += `${line}\n`
      options.onLine?.(line)
    })
    child.stdout.on('data', lines)
    child.stderr.on('data', lines)
    const timer = options.timeoutMs ? setTimeout(() => child.kill(), options.timeoutMs) : undefined
    const abort = () => child.kill()
    options.signal?.addEventListener('abort', abort, { once: true })
    child.once('error', (err) => {
      clearTimeout(timer)
      reject(spawnError(err, cmd))
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      lines.flush()
      resolve({ code, output })
    })
  })
}

function spawnError(err: Error, cmd: DevtunnelCommand): Error {
  const code = (err as NodeJS.ErrnoException).code
  return new Error(code === 'ENOENT' ? t('devtunnel não encontrado em {file}', { file: cmd.file }) : t('devtunnel não abriu ({x1})', { x1: code ?? err.message }))
}

function lineReader(onLine: (line: string) => void) {
  let pending = ''
  const read = (chunk: Buffer | string) => {
    pending += String(chunk).replace(ANSI, '')
    const parts = pending.split(/\r?\n|\r/)
    pending = parts.pop() ?? ''
    for (const part of parts) if (part.trim()) onLine(part.trimEnd())
  }
  read.flush = () => {
    if (pending.trim()) onLine(pending.trimEnd())
    pending = ''
  }
  return read
}

export interface DevtunnelAccount {
  loggedIn: boolean
  /** Conta do login ("ana@contoso.com", "ana"), quando o CLI diz. */
  account?: string
  /** Microsoft ou GitHub, quando o CLI diz. */
  provider?: string
}

/** Lê a saída de `devtunnel user show`: "Logged in as ana@contoso.com using Microsoft." ou "Not logged in." */
export function parseUserShow(result: DevtunnelResult): DevtunnelAccount {
  const match = /logged in as\s+(\S+?)(?:\s+using\s+([A-Za-z]+))?\.?\s*$/im.exec(result.output)
  if (!match || /not logged in/i.test(result.output)) return { loggedIn: false }
  return { loggedIn: true, account: match[1]!, ...(match[2] && { provider: match[2] }) }
}

export async function devtunnelAccount(cmd: DevtunnelCommand, env?: NodeJS.ProcessEnv): Promise<DevtunnelAccount> {
  return parseUserShow(await runDevtunnel(cmd, ['user', 'show'], { timeoutMs: 30_000, ...(env && { env }) }))
}

/** O que o login por código pede: abrir a página e digitar o código. */
export interface DeviceCodePrompt {
  url: string
  code: string
}

/** "To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ABCD1234 to authenticate." */
export function parseDeviceCode(line: string): DeviceCodePrompt | null {
  const url = /https:\/\/[^\s"']+/.exec(line)?.[0]?.replace(/[.,;)]+$/, '')
  const code = /\bcode\s+([A-Z0-9][A-Z0-9-]{3,})\b/i.exec(line)?.[1]
  return url && code ? { url, code } : null
}

export type DevtunnelProvider = 'microsoft' | 'github'

/**
 * `devtunnel user login -d` (ou `-g -d`, GitHub): login por código, que não depende de abrir o
 * navegador a partir do processo nem de redirecionamento para localhost, os dois pontos que
 * costumam falhar em máquina corporativa. O código vai para `onPrompt`; o token fica no cofre
 * do sistema, com o CLI.
 */
export async function devtunnelLogin(
  cmd: DevtunnelCommand,
  options: { provider: DevtunnelProvider; onPrompt: (prompt: DeviceCodePrompt) => void; signal?: AbortSignal; env?: NodeJS.ProcessEnv }
): Promise<DevtunnelAccount> {
  let prompted = false
  const result = await runDevtunnel(cmd, ['user', 'login', ...(options.provider === 'github' ? ['-g'] : []), '-d'], {
    timeoutMs: 15 * 60_000,
    ...(options.signal && { signal: options.signal }),
    ...(options.env && { env: options.env }),
    onLine: (line) => {
      const prompt = prompted ? null : parseDeviceCode(line)
      if (prompt) {
        prompted = true
        options.onPrompt(prompt)
      }
    }
  })
  if (options.signal?.aborted) throw new Error(t('login cancelado'))
  if (result.code !== 0) throw new Error(`o login no devtunnel falhou: ${tail(result.output)}`)
  const account = parseUserShow(result)
  return account.loggedIn ? account : devtunnelAccount(cmd, options.env)
}

const tail = (output: string, lines = 4) =>
  output.trim().split('\n').slice(-lines).join(' ').trim() || t('sem saída')

/** Ids de túnel: minúsculas, dígitos e hífen (e o sufixo .<cluster> que o CLI mostra). */
export const TUNNEL_ID = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9](\.[a-z0-9]+)?$/

/** Id de um túnel persistente novo: difícil de adivinhar, porque o acesso é anônimo. */
export function newTunnelId(): string {
  return `vvpost-${randomBytes(6).toString('hex')}`
}

export interface HostLine {
  /** URL pública do porto (https://<id>-<porta>.<região>.devtunnels.ms). */
  url?: string
  /** Página de inspeção do tráfego do Dev Tunnels. */
  inspectUrl?: string
  /** "Ready to accept connections for tunnel: <id>". */
  ready?: string
}

/**
 * Lê uma linha do `devtunnel host`:
 * "Hosting port 4480 at https://abc-4480.brs.devtunnels.ms/ and inspect it at https://abc-4480-inspect.brs.devtunnels.ms/"
 * (o CLI também escreve "Connect via browser: ..." e "Inspect network activity: ..."). Os formatos
 * mudam entre versões, então vale qualquer URL de devtunnels.ms com -<porta> no host.
 */
export function parseHostLine(line: string, port: number): HostLine {
  const out: HostLine = {}
  for (const raw of line.match(/https?:\/+[^\s,;'"]+/g) ?? []) {
    const fixed = raw.replace(/^(https?):\/+/, '$1://').replace(/[.)]+$/, '')
    let host: string
    try {
      host = new URL(fixed).hostname.toLowerCase()
    } catch {
      continue
    }
    if (!/(^|\.)devtunnels\.ms$/.test(host)) continue
    const label = host.split('.')[0]!
    if (label.endsWith(`-${port}-inspect`)) out.inspectUrl ??= `https://${host}`
    else if (label.endsWith(`-${port}`)) out.url ??= `https://${host}`
  }
  const ready = /ready to accept connections for tunnel:?\s*(\S+)/i.exec(line)
  if (ready) out.ready = ready[1]!.replace(/\.$/, '')
  return out
}

export interface RunningTunnel {
  /** Raiz pública, sem barra no fim. */
  url: string
  inspectUrl: string | null
  /** Id do túnel (o persistente, ou o temporário que o CLI criou). */
  tunnelId: string | null
  persistent: boolean
  /** Resolve quando o processo do devtunnel sai (fechado ou caído), com as últimas linhas. */
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }>
  close(): Promise<void>
}

export interface OpenTunnelOptions {
  port: number
  /** Túnel persistente (mesma URL sempre); sem ele, um temporário, apagado ao fechar. */
  tunnelId?: string
  env?: NodeJS.ProcessEnv
  onLine?: (line: string) => void
  /** Tempo até a URL aparecer. */
  timeoutMs?: number
}

const LOGIN_NEEDED = /login|logged in|unauthori[sz]ed|sign in|\b401\b/i

export class DevtunnelLoginRequired extends Error {
  readonly code = 'DEVTUNNEL_LOGIN'
  constructor(detail: string) {
    super(`o devtunnel pede login: ${detail}`)
  }
}

/**
 * Cria (se preciso) o túnel persistente com acesso anônimo e o porto HTTP. Idempotente: o
 * túnel e o porto que já existem ficam como estão.
 */
export async function ensurePersistentTunnel(cmd: DevtunnelCommand, tunnelId: string, port: number, env?: NodeJS.ProcessEnv): Promise<void> {
  if (!TUNNEL_ID.test(tunnelId)) throw new Error(t('id de túnel inválido "{tunnelId}": use minúsculas, dígitos e hífen', { tunnelId }))
  const opts = { timeoutMs: 60_000, ...(env && { env }) }
  let show = await runDevtunnel(cmd, ['show', tunnelId], opts)
  if (show.code !== 0) {
    if (LOGIN_NEEDED.test(show.output) && !/not found/i.test(show.output)) throw new DevtunnelLoginRequired(tail(show.output))
    const created = await runDevtunnel(cmd, ['create', tunnelId, '--allow-anonymous'], opts)
    if (created.code !== 0) throw new Error(t('não deu para criar o túnel {tunnelId}: {x2}', { tunnelId, x2: tail(created.output) }))
    show = { code: 0, output: '' }
  }
  if (new RegExp(`\\b${port}\\b`).test(show.output)) return
  const added = await runDevtunnel(cmd, ['port', 'create', tunnelId, '-p', String(port), '--protocol', 'http'], opts)
  if (added.code === 0 || /already exists|conflict/i.test(added.output)) return
  throw new Error(t('não deu para abrir a porta {port} no túnel {tunnelId}: {x3}', { port, tunnelId, x3: tail(added.output) }))
}

/**
 * Abre o túnel e espera a URL pública. Persistente: `devtunnel host <id>` (depois do
 * ensurePersistentTunnel). Temporário: `devtunnel host -p <porta> --allow-anonymous`. O acesso é
 * anônimo porque quem manda webhook (GitHub, Stripe, um sandbox de pagamento) não faz login na
 * Microsoft; a proteção é a assinatura dos hooks e os limites de disparo do servidor.
 */
export function hostTunnel(cmd: DevtunnelCommand, options: OpenTunnelOptions): Promise<RunningTunnel> {
  const args = options.tunnelId
    ? ['host', options.tunnelId]
    : ['host', '-p', String(options.port), '--allow-anonymous', '--protocol', 'http']
  const child = spawn(cmd.file, [...cmd.args, ...args], {
    shell: false,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: options.env ?? process.env
  })
  const recent: string[] = []
  const found: HostLine = {}
  let settle: ((tunnel: RunningTunnel | Error) => void) | null = null
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null; output: string }>((resolve) => {
    // No Windows, kill() termina o processo sem código de saída: o sinal diz que ele saiu.
    child.once('close', (code, signal) => {
      lines.flush()
      resolve({ code, signal, output: recent.join('\n') })
    })
  })
  const close = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    // SIGINT deixa o CLI apagar o túnel temporário; no Windows, kill() termina o processo.
    child.kill(process.platform === 'win32' ? undefined : 'SIGINT')
    const forced = setTimeout(() => child.kill('SIGKILL'), 3000)
    await exited
    clearTimeout(forced)
  }
  const lines = lineReader((line) => {
    recent.push(line)
    if (recent.length > 40) recent.shift()
    options.onLine?.(line)
    const parsed = parseHostLine(line, options.port)
    found.url ??= parsed.url
    found.inspectUrl ??= parsed.inspectUrl
    found.ready ??= parsed.ready
    // Sem a linha "Ready..." (outra versão do CLI), a URL basta depois de um instante.
    if (settle && found.url && !found.ready && !graceTimer) graceTimer = setTimeout(() => ready(), 3000)
    if (settle && found.url && found.ready) ready()
  })
  let graceTimer: NodeJS.Timeout | undefined
  const ready = () => {
    clearTimeout(graceTimer)
    if (settle && found.url) {
      settle({
        url: found.url,
        inspectUrl: found.inspectUrl ?? null,
        tunnelId: options.tunnelId ?? found.ready ?? null,
        persistent: options.tunnelId !== undefined,
        exited,
        close
      })
    }
  }
  child.stdout.on('data', lines)
  child.stderr.on('data', lines)

  return new Promise<RunningTunnel>((resolve, reject) => {
    const timer = setTimeout(() => {
      settle?.(new Error(t('o devtunnel não mostrou a URL em {x1} s: {x2}', { x1: Math.round((options.timeoutMs ?? 60_000) / 1000), x2: tail(recent.join('\n')) })))
      void close()
    }, options.timeoutMs ?? 60_000)
    settle = (outcome) => {
      settle = null
      clearTimeout(timer)
      if (outcome instanceof Error) reject(outcome)
      else resolve(outcome)
    }
    child.once('error', (err) => settle?.(spawnError(err, cmd)))
    void exited.then(({ code, output }) => {
      if (!settle) return
      const detail = tail(output)
      settle(LOGIN_NEEDED.test(output) ? new DevtunnelLoginRequired(detail) : new Error(t('o devtunnel saiu (código {code}) antes de abrir o túnel: {detail}', { code, detail })))
    })
  })
}

// --- Download do CLI oficial ---

/** Downloads oficiais do CLI (os mesmos do instalador da Microsoft). arm64 no Windows roda o x64. */
export function devtunnelDownloadUrl(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string | null {
  const base = 'https://aka.ms/TunnelsCliDownload/'
  if (platform === 'win32' && (arch === 'x64' || arch === 'arm64')) return `${base}win-x64`
  if (platform === 'linux' && (arch === 'x64' || arch === 'arm64')) return `${base}linux-${arch}`
  if (platform === 'darwin' && (arch === 'x64' || arch === 'arm64')) return `${base}osx-${arch}`
  return null
}

/** O arquivo é um executável da plataforma (PE, ELF ou Mach-O), não uma página de erro. */
export function looksExecutable(bytes: Uint8Array, platform: NodeJS.Platform): boolean {
  const b = Buffer.from(bytes.subarray(0, 4))
  if (platform === 'win32') return b[0] === 0x4d && b[1] === 0x5a
  if (platform === 'linux') return b.equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))
  if (platform === 'darwin') return [0xcffaedfe, 0xfeedfacf, 0xcafebabe, 0xbebafeca].includes(b.readUInt32BE(0))
  return false
}

/**
 * Baixa o devtunnel oficial para <userData>/bin, por HTTPS, sem winget nem PowerShell. `fetch`
 * vem de quem chama: no app, o do Electron (net.fetch), que usa o proxy do sistema.
 */
export async function installDevtunnel(
  userDataDir: string,
  options: { fetch?: typeof fetch; platform?: NodeJS.Platform; arch?: string } = {}
): Promise<DevtunnelCommand> {
  const platform = options.platform ?? process.platform
  const url = devtunnelDownloadUrl(platform, options.arch ?? process.arch)
  if (!url) throw new Error(t('o devtunnel não tem download para {platform}/{x2}', { platform, x2: options.arch ?? process.arch }))
  const response = await (options.fetch ?? fetch)(url, { redirect: 'follow' })
  if (!response.ok) throw new Error(t('o download do devtunnel respondeu {status}', { status: response.status }))
  if (response.url && !response.url.startsWith('https://')) throw new Error(t('o download do devtunnel saiu do HTTPS'))
  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length < 1024 * 1024 || !looksExecutable(bytes, platform)) throw new Error(t('o download do devtunnel não trouxe um executável'))
  const file = managedDevtunnelPath(userDataDir, platform)
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.download`
  await writeFile(tmp, bytes, { mode: 0o755 })
  await rename(tmp, file)
  if (platform !== 'win32') await chmod(file, 0o755)
  return { file, args: [] }
}

// --- Túnel persistente lembrado por workspace ---

const tunnelsFile = (userDataDir: string) => join(userDataDir, 'tunnels.json')

interface TunnelsFile {
  /** Id do túnel persistente de cada workspace (pasta absoluta). */
  workspaces?: Record<string, string>
}

async function readTunnels(userDataDir: string): Promise<TunnelsFile> {
  try {
    const parsed = JSON.parse(await readFile(tunnelsFile(userDataDir), 'utf8')) as TunnelsFile
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * O túnel persistente do workspace, criado (só o id) na primeira vez. Fica em userData, nunca no
 * workspace: o túnel é da conta de quem está na máquina, e o id dá acesso anônimo à porta.
 */
export async function workspaceTunnelId(userDataDir: string, workspaceDir: string, create = true): Promise<string | null> {
  const data = await readTunnels(userDataDir)
  const known = data.workspaces?.[workspaceDir]
  if (known && TUNNEL_ID.test(known)) return known
  if (!create) return null
  const id = newTunnelId()
  const next: TunnelsFile = { ...data, workspaces: { ...data.workspaces, [workspaceDir]: id } }
  await mkdir(userDataDir, { recursive: true })
  const tmp = `${tunnelsFile(userDataDir)}.tmp`
  await writeFile(tmp, JSON.stringify(next, null, 2), { mode: 0o600 })
  await rename(tmp, tunnelsFile(userDataDir))
  return id
}
