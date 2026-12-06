import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'

/**
 * Sobe a API do próprio repositório (o script start do package.json) numa porta livre, para os
 * cenários rodarem contra o servidor HTTP de verdade: o teste unitário chama o handler direto e não
 * vê header duplicado nem status trocado. Quem pede é o execute_dry_run { startApi: true }; o agente
 * não precisa deixar processo rodando em segundo plano nem escolher porta.
 */

export class LocalApiError extends Error {}

export interface LocalApi {
  baseUrl: string
  command: string
  stop(): Promise<void>
}

const READY_MS = 30_000

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port
      s.close(() => resolve(port))
    })
  })
}

const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const sock = connect({ port, host: '127.0.0.1' })
    sock.once('connect', () => {
      sock.destroy()
      resolve(true)
    })
    sock.once('error', () => resolve(false))
  })

export async function startLocalApi(repo: string, extraEnv: Record<string, string> = {}, readyMs = READY_MS): Promise<LocalApi> {
  const pkg = await readFile(join(repo, 'package.json'), 'utf8').then((t) => JSON.parse(t) as { scripts?: Record<string, string> }).catch(() => null)
  if (!pkg?.scripts?.['start']) {
    throw new LocalApiError('o repositório não tem script start no package.json: suba a API e passe a URL em baseUrl')
  }
  const port = await freePort()
  const command = 'npm start'
  const win = process.platform === 'win32'
  const child = spawn(win ? 'npm.cmd' : 'npm', ['start'], {
    cwd: repo,
    env: { ...process.env, ...extraEnv, PORT: String(port), HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !win,
    shell: win
  })
  let log = ''
  const keep = (b: Buffer) => {
    log = (log + b.toString('utf8')).slice(-2000)
  }
  child.stdout?.on('data', keep)
  child.stderr?.on('data', keep)
  let exited: number | null | undefined
  const done = new Promise<void>((resolve) => child.once('exit', (code) => ((exited = code), resolve())))

  const stop = async () => {
    if (exited !== undefined) return
    try {
      // No Windows o `exit` do npm.cmd chega antes de o node neto morrer, e a pasta do projeto segue presa (EBUSY):
      // espera o taskkill, que só volta depois de derrubar a árvore toda.
      if (win)
        await new Promise<void>((resolve) => {
          const k = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
          k.once('exit', () => resolve())
          k.once('error', () => resolve())
        })
      else process.kill(-child.pid!, 'SIGTERM')
    } catch {
      child.kill('SIGTERM')
    }
    await Promise.race([done, new Promise((r) => setTimeout(r, 3000))])
    if (exited === undefined && !win) {
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        /* já saiu */
      }
    }
  }

  const deadline = Date.now() + readyMs
  while (Date.now() < deadline) {
    if (exited !== undefined) throw new LocalApiError(`a API saiu antes de abrir a porta (código ${exited}). Fim da saída:\n${log.slice(-600)}`)
    if (await listening(port)) return { baseUrl: `http://127.0.0.1:${port}`, command, stop }
    await new Promise((r) => setTimeout(r, 150))
  }
  await stop()
  throw new LocalApiError(`a API não abriu a porta ${port} em ${Math.round(readyMs / 1000)} s (o servidor lê a porta de PORT?). Fim da saída:\n${log.slice(-600)}`)
}
