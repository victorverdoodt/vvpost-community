import { randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { access, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { McpRelayState, McpRelayTunnel } from '@shared/ipc'
import { t } from '../i18n'
import { dockerEnv, type RuntimeReport } from './runtime'
import { execFile, portFree, type Exec } from './setup'

/**
 * O modo relay do MCP: o próprio servidor MCP do VVPost (o completo, o mesmo da barra de status) publicado por um
 * túnel, para um chat na nuvem (ChatGPT, Claude ou outro cliente MCP) usar este VVPost. Um passo só para o botão
 * "Ativar túnel" da tela do MCP e para o `--relay` na abertura:
 *
 * - liga um ouvinte HTTP próprio do MCP em 127.0.0.1:8190, com o segredo no caminho (/<token>/mcp) e o pareamento
 *   (src/main/mcp/pairing.ts): travado, só unlock e vvbuilder_pipeline_status respondem;
 * - publica esse ouvinte pelo Dev Tunnels, o túnel do VVPost (src/main/webhooks/tunnel.ts), quando o devtunnel está
 *   instalado e com login: um túnel persistente só do relay, com a mesma URL a cada abertura (a porta faz parte dela);
 * - senão, por um Cloudflare quick tunnel (o contêiner cloudflare/cloudflared, sem conta): a URL muda quando o contêiner
 *   do túnel é recriado, e a tela do MCP sempre mostra a atual.
 *
 * Não depende do VVBuilder no ar: as ferramentas vvbuilder_* são as do plugin vvpost-vvbuilder, como no MCP local.
 * O token do caminho fica em <userData>/relay/secrets.json (o mesmo de antes: o endereço do conector não muda).
 */

export const RELAY_PORT = 8190
export const CLOUDFLARED_IMAGE = 'cloudflare/cloudflared:latest'
/** O contêiner do Cloudflare quick tunnel (um só por máquina). */
export const RELAY_TUNNEL_CONTAINER = 'vvpost-relay-tunnel'
const METRICS_PORT = 20241
const PORT_TRIES = 20
const MAX_LINES = 200

export type RelayTunnelKind = McpRelayTunnel
/** O estado que a tela do MCP mostra (src/shared/ipc.ts). */
export type RelayState = McpRelayState
export type RelayPairing = NonNullable<McpRelayState['pairing']>

export interface OpenedTunnel {
  url: string
  persistent: boolean
  close(): Promise<void>
  exited?: Promise<unknown>
}

/** O pareamento do MCP do relay (src/main/mcp/pairing.ts, McpPairing), no que o relay usa dele. */
export interface RelayPairingState {
  snapshot(): { pairing: RelayPairing | null; unlockedForS: number }
  decide(code: string, approve: boolean): boolean
  lock(): void
  onChange(listener: () => void): () => void
}

/** O ouvinte do MCP do relay (services: startAppMcp com relay). */
export interface RelayListener {
  close(): Promise<void>
}

export interface RelayDeps {
  userDataDir: string
  /** O pareamento do MCP do relay: o unlock cria o pedido, a tela aprova. */
  pairing: RelayPairingState
  /** Liga o MCP do relay em 127.0.0.1:port, com o token no caminho e os hosts do túnel aceitos (trustHost). */
  listen: (options: { port: number; token: string; sessionTrace: (line: string) => void; trustHost: (host: string) => boolean }) => Promise<RelayListener>
  /** O runtime de contêineres: só o Cloudflare usa (sem devtunnel com login). */
  detect: () => Promise<RuntimeReport>
  exec?: Exec
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  portFree?: (port: number) => Promise<boolean>
  /** GET em http://127.0.0.1:<port><path> (as métricas do cloudflared); null quando ninguém responde. */
  get?: (port: number, path: string) => Promise<{ status: number; body: string } | null>
  /** Abre o Dev Tunnel persistente do relay; null quando o devtunnel não está instalado ou não tem login. */
  devtunnel?: (port: number, log: (line: string) => void) => Promise<OpenedTunnel | null>
  sleep?: (ms: number) => Promise<void>
  onChange?: (state: RelayState) => void
  /** A pessoa aprovou o acesso do chat: a campainha acorda o agente que esperava (qualquer resposta acorda). */
  onApproved?: () => void
}

export interface RelaySecrets {
  /** Vai no caminho do endereço do conector (/<token>/mcp). */
  token: string
}

const TOKEN = /^[A-Za-z0-9_-]{24,128}$/

/**
 * A pasta do relay em <userData>: relay/. A de antes do nome sem "gpt" (gpt-relay/) passa para cá na primeira leitura,
 * para o token do conector e o túnel persistente não mudarem.
 */
export async function relayDir(userDataDir: string): Promise<string> {
  const dir = join(userDataDir, 'relay')
  const legacy = join(userDataDir, 'gpt-relay')
  const exists = (path: string) => access(path).then(() => true, () => false)
  if (!(await exists(dir)) && (await exists(legacy))) await rename(legacy, dir).catch(() => undefined)
  return dir
}

export async function relaySecrets(userDataDir: string): Promise<RelaySecrets> {
  const dir = await relayDir(userDataDir)
  const file = join(dir, 'secrets.json')
  let saved: Record<string, unknown> = {}
  try {
    saved = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
  } catch {
    saved = {}
  }
  const token = typeof saved['token'] === 'string' && TOKEN.test(saved['token']) ? saved['token'] : randomBytes(24).toString('hex')
  // Um secrets.json antigo também tinha a senha do unlock e o token de administração do hub: saem na regravação.
  if (token !== saved['token'] || Object.keys(saved).some((k) => k !== 'token')) {
    await mkdir(dir, { recursive: true })
    await writeFile(file, `${JSON.stringify({ token }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    // O mode do writeFile só vale para o arquivo novo: um secrets.json que já existia fica só para a pessoa também.
    await chmod(file, 0o600).catch(() => undefined)
  }
  return { token }
}

/** Trocar endereço: um token novo no secrets.json (o endereço antigo do conector deixa de valer). */
export async function rotateRelaySecrets(userDataDir: string): Promise<RelaySecrets> {
  const dir = await relayDir(userDataDir)
  const file = join(dir, 'secrets.json')
  const token = randomBytes(24).toString('hex')
  await mkdir(dir, { recursive: true })
  await writeFile(file, `${JSON.stringify({ token }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await chmod(file, 0o600).catch(() => undefined)
  return { token }
}

/** As opções do relay que valem entre aberturas (<userData>/relay/options.json). */
export interface RelayOptions {
  /** Ligar o túnel ao abrir o VVPost (como o --relay), para a campainha valer depois de reiniciar a máquina. */
  autoStart: boolean
  /** O túnel escolhido na tela do MCP: auto (o Dev Tunnels com login, senão o Cloudflare), devtunnel ou cloudflare. */
  tunnel: RelayTunnelKind
}

const TUNNELS: readonly RelayTunnelKind[] = ['auto', 'devtunnel', 'cloudflare']
export const isRelayTunnel = (v: unknown): v is RelayTunnelKind => TUNNELS.includes(v as RelayTunnelKind)

export async function readRelayOptions(userDataDir: string): Promise<RelayOptions> {
  try {
    const saved = JSON.parse(await readFile(join(await relayDir(userDataDir), 'options.json'), 'utf8')) as Partial<RelayOptions>
    return { autoStart: saved.autoStart === true, tunnel: isRelayTunnel(saved.tunnel) ? saved.tunnel : 'auto' }
  } catch {
    return { autoStart: false, tunnel: 'auto' }
  }
}

export async function writeRelayOptions(userDataDir: string, patch: Partial<RelayOptions>): Promise<RelayOptions> {
  const next = { ...(await readRelayOptions(userDataDir)), ...patch }
  const dir = await relayDir(userDataDir)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'options.json'), `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return next
}

async function readState(userDataDir: string): Promise<{ tunnelId?: string }> {
  try {
    return JSON.parse(await readFile(join(await relayDir(userDataDir), 'state.json'), 'utf8')) as { tunnelId?: string }
  } catch {
    return {}
  }
}

/** O túnel persistente do relay: um id próprio, lembrado em <userData>/relay/state.json (nunca no workspace). */
export async function relayTunnelId(userDataDir: string): Promise<string> {
  const { TUNNEL_ID } = await import('../webhooks/tunnel')
  const state = await readState(userDataDir)
  if (state.tunnelId && TUNNEL_ID.test(state.tunnelId)) return state.tunnelId
  const tunnelId = `vvpost-relay-${randomBytes(6).toString('hex')}`
  const dir = await relayDir(userDataDir)
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'state.json'), `${JSON.stringify({ ...state, tunnelId }, null, 2)}\n`, 'utf8')
  return tunnelId
}

/** O Dev Tunnel do VVPost para o ouvinte do relay, quando o devtunnel desta máquina já tem login. */
export async function openRelayDevtunnel(userDataDir: string, env: NodeJS.ProcessEnv, port: number, log: (line: string) => void): Promise<OpenedTunnel | null> {
  const dt = await import('../webhooks/tunnel')
  const cmd = await dt.findDevtunnel({ env, userDataDir })
  if (!cmd) return null
  const account = await dt.devtunnelAccount(cmd, env)
  if (!account.loggedIn) return null
  const tunnelId = await relayTunnelId(userDataDir)
  await dt.ensurePersistentTunnel(cmd, tunnelId, port, env)
  const tunnel = await dt.hostTunnel(cmd, { port, env, tunnelId, onLine: log })
  return { url: tunnel.url, persistent: tunnel.persistent, close: () => tunnel.close(), exited: tunnel.exited }
}

const httpGet = (port: number, path: string): Promise<{ status: number; body: string } | null> =>
  new Promise((resolve) => {
    const req = request({ host: '127.0.0.1', port, path, method: 'GET', timeout: 3000 }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (body = (body + c).slice(0, 4096)))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
    req.end()
  })

export function parseQuickTunnel(body: string): string | null {
  try {
    const host = (JSON.parse(body) as { hostname?: unknown }).hostname
    return typeof host === 'string' && /^[a-z0-9-]+\.trycloudflare\.com$/i.test(host) ? host.toLowerCase() : null
  } catch {
    return null
  }
}

/** O endereço do conector: a raiz do túnel, o token e /mcp. */
const connectorUrl = (root: string, token: string) => `${root.replace(/\/+$/, '')}/${token}/mcp`

export class Relay {
  private state: RelayState
  private running: Promise<RelayState> | null = null
  private devtunnel: OpenedTunnel | null = null
  private listener: RelayListener | null = null
  private metricsPort: number | null = null
  private refreshed = 0
  /** Os hosts do túnel aberto agora: o ouvinte aceita esses no Host e no Origin, além dos locais. */
  private readonly trusted = new Set<string>()
  private readonly exec: Exec
  private readonly env: NodeJS.ProcessEnv
  private readonly platform: NodeJS.Platform
  private readonly free: (port: number) => Promise<boolean>
  private readonly get: (port: number, path: string) => Promise<{ status: number; body: string } | null>
  private readonly sleep: (ms: number) => Promise<void>
  private hidden: string[] = []
  /** Cada ativação e cada desligar contam: a ativação que o Desligar alcançou no meio para e fecha o que abriu. */
  private generation = 0
  private readonly unsubscribe: () => void

  constructor(private readonly deps: RelayDeps) {
    this.exec = deps.exec ?? execFile
    this.env = deps.env ?? process.env
    this.platform = deps.platform ?? process.platform
    this.free = deps.portFree ?? portFree
    this.get = deps.get ?? httpGet
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.state = { status: 'off', step: '', lines: [], url: null, tunnel: null, persistent: false, port: null, pairing: null, unlockedForS: 0, secretsFile: join(deps.userDataDir, 'relay', 'secrets.json') }
    // Pedido novo, decisão ou trava: quem acompanha (o aviso do sistema, a tela) fica sabendo na hora.
    this.unsubscribe = deps.pairing.onChange(() => this.set({}))
  }

  private set(patch: Partial<RelayState>) {
    this.state = { ...this.state, ...patch }
    this.deps.onChange?.(this.snapshot())
  }

  private snapshot(): RelayState {
    const pairing = this.deps.pairing.snapshot()
    return { ...this.state, lines: [...this.state.lines], pairing: pairing.pairing, unlockedForS: pairing.unlockedForS }
  }

  private log = (raw: string) => {
    // eslint-disable-next-line no-control-regex
    let line = raw.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').trimEnd()
    if (!line.trim()) return
    for (const s of this.hidden) if (s) line = line.split(s).join('***')
    this.state.lines.push(line.slice(0, 400))
    if (this.state.lines.length > MAX_LINES) this.state.lines.splice(0, this.state.lines.length - MAX_LINES)
  }

  private step(step: string) {
    this.log(`» ${step}`)
    this.set({ step })
  }

  /** O modo relay ligado (ou ligando): a barra de status mostra MCP (Relay). */
  active(): boolean {
    return this.state.status === 'running' || this.state.status === 'ready'
  }

  /** O túnel no ar (o endereço pronto): a campainha só toca assim, senão o agente acorda e não alcança o VVPost. */
  ready(): boolean {
    return this.state.status === 'ready'
  }

  /** O estado agora; com o Cloudflare, relê a URL do túnel (o contêiner pode ter sido recriado e ganhado outra). */
  async status(): Promise<RelayState> {
    if (this.state.status === 'ready' && this.state.tunnel === 'cloudflare' && this.metricsPort && Date.now() - this.refreshed > 10_000) {
      this.refreshed = Date.now()
      const r = await this.get(this.metricsPort, '/quicktunnel')
      const host = r && r.status === 200 ? parseQuickTunnel(r.body) : null
      const token = (await relaySecrets(this.deps.userDataDir)).token
      if (host) {
        this.trustOnly(host)
        this.set({ url: connectorUrl(`https://${host}`, token) })
      } else this.set({ status: 'error', error: t('O túnel do Cloudflare não responde. Clique em Ativar túnel de novo.') })
    }
    return this.snapshot()
  }

  /** O pedido de acesso do chat esperando a pessoa; null quando não há pedido. */
  async pairing(): Promise<RelayPairing | null> {
    return this.deps.pairing.snapshot().pairing
  }

  /** O pedido esperando (o aviso do sistema lê a cada poucos segundos). */
  async poll(): Promise<RelayPairing | null> {
    return this.deps.pairing.snapshot().pairing
  }

  /** Aprova ou recusa o pedido com este código (a tela do MCP, o aviso no chat do VVBuilder). */
  async decide(code: string, approve: boolean): Promise<RelayState> {
    if (!this.deps.pairing.decide(code, approve)) throw new Error(t('Esse pedido do chat não está mais esperando (expirou ou já foi respondido).'))
    this.log(approve ? t('Acesso do chat aprovado (código {code}): liberado até 30 minutos sem uso.', { code }) : t('Acesso do chat recusado (código {code}).', { code }))
    if (approve) this.deps.onApproved?.()
    this.set({})
    return this.snapshot()
  }

  /** Começa (ou devolve a que já está em andamento) e responde logo; done() espera o fim. */
  start(options: { tunnel?: RelayTunnelKind } = {}): RelayState {
    if (!this.running) {
      this.running = this.run(options.tunnel ?? 'auto').finally(() => {
        this.running = null
      })
    }
    return this.snapshot()
  }

  done(): Promise<RelayState> {
    return this.running ?? Promise.resolve(this.snapshot())
  }

  async up(options: { tunnel?: RelayTunnelKind } = {}): Promise<RelayState> {
    this.start(options)
    return this.done()
  }

  private async run(kind: RelayTunnelKind): Promise<RelayState> {
    const gen = ++this.generation
    this.state.lines = []
    this.set({ status: 'running', error: undefined, step: '' })
    try {
      await this.work(kind, gen)
      if (gen !== this.generation) return await this.abandoned()
      this.step(t('pronto'))
      this.set({ status: 'ready' })
    } catch (err) {
      if (gen !== this.generation) return await this.abandoned()
      const message = (err as Error).message
      this.log(message)
      // Sem túnel, o ouvinte fica sem uso: fecha junto (o próximo Ativar túnel liga de novo).
      await this.closeLocal()
      this.set({ status: 'error', error: message, url: null, tunnel: null, persistent: false, port: null })
    }
    return this.snapshot()
  }

  private async work(kind: RelayTunnelKind, gen: number) {
    const { token } = await relaySecrets(this.deps.userDataDir)
    this.hidden = [token]

    this.step(t('ligar o MCP do relay'))
    const port = this.state.port && this.listener ? this.state.port : await this.listen(token)
    this.set({ port })

    this.step(t('publicar o túnel'))
    await this.tunnel(kind, port, token, gen)
  }

  /** Liga o ouvinte em 127.0.0.1:8190 (a porta faz parte da URL do Dev Tunnel persistente: só muda se estiver ocupada). */
  private async listen(token: string): Promise<number> {
    let port = RELAY_PORT
    if (!(await this.free(port))) {
      // O hub em Docker de antes (o plugin vvpost-vvbuilder-relay) segue no ar com restart: sai, e a porta volta.
      await this.removeLegacy().catch(() => undefined)
      if (!(await this.free(port))) {
        port = await this.choosePort(RELAY_PORT + 1)
        this.log(t('A porta {from} está ocupada: o relay usa a {port} (com o Dev Tunnels, o endereço do conector muda).', { from: RELAY_PORT, port }))
      }
    }
    this.listener = await this.deps.listen({ port, token, sessionTrace: this.log, trustHost: (host) => this.trusted.has(host) })
    this.log(t('MCP do relay em 127.0.0.1:{port} (o caminho leva o token).', { port }))
    return port
  }

  /** O workspace mudou de pasta: o ouvinte religa na mesma porta, e o túnel segue. */
  async relisten(): Promise<void> {
    const port = this.state.port
    if (!this.listener || !port) return
    const { token } = await relaySecrets(this.deps.userDataDir)
    await this.listener.close().catch(() => undefined)
    this.listener = null
    this.listener = await this.deps.listen({ port, token, sessionTrace: this.log, trustHost: (host) => this.trusted.has(host) })
  }

  private trustOnly(host: string) {
    this.trusted.clear()
    this.trusted.add(host.toLowerCase())
  }

  private async choosePort(first: number): Promise<number> {
    for (let port = first; port < first + PORT_TRIES; port++) if (await this.free(port)) return port
    throw new Error(t('As portas {from} a {to} estão ocupadas.', { from: first, to: first + PORT_TRIES - 1 }))
  }

  private async docker(): Promise<{ cli: string; env: NodeJS.ProcessEnv; report: RuntimeReport }> {
    const report = await this.deps.detect()
    if (report.problem || !report.runtime || !report.cli) {
      const message = report.problem?.message ?? t('Nenhum runtime de contêineres com a API do Docker nesta máquina.')
      throw new Error(report.problem?.hint ? `${message} ${report.problem.hint}` : message)
    }
    return { cli: report.cli.path, env: dockerEnv(this.env, report.runtime.host), report }
  }

  private async inspect(cli: string, env: NodeJS.ProcessEnv, name: string, format: string): Promise<string | null> {
    const out = await this.exec(cli, ['inspect', '--type', 'container', '--format', format, name], env)
    return out.code === 0 ? out.stdout.trim() : null
  }

  /** Os contêineres do relay de antes (o hub e o túnel do plugin vvpost-vvbuilder-relay, com o rótulo vvpost.relay). */
  private async removeLegacy(found?: { cli: string; env: NodeJS.ProcessEnv }): Promise<void> {
    const { cli, env } = found ?? (await this.docker())
    const out = await this.exec(cli, ['ps', '-a', '--filter', 'label=vvpost.relay', '--format', '{{.Names}}'], env)
    if (out.code !== 0) return
    for (const name of out.stdout.split(/\r?\n/).map((s) => s.trim())) {
      if (name && name !== RELAY_TUNNEL_CONTAINER) await this.exec(cli, ['rm', '-f', name], env, this.log)
    }
  }

  /** O contêiner do Cloudflare (com o Dev Tunnels, ou ao desligar): sem Docker, não há o que tirar. */
  private async removeCloudflare(): Promise<void> {
    const report = await this.deps.detect().catch(() => null)
    if (!report?.runtime || !report.cli) return
    const env = dockerEnv(this.env, report.runtime.host)
    if ((await this.inspect(report.cli.path, env, RELAY_TUNNEL_CONTAINER, '{{.Id}}')) !== null) await this.exec(report.cli.path, ['rm', '-f', RELAY_TUNNEL_CONTAINER], env, this.log)
  }

  private async tunnel(kind: RelayTunnelKind, port: number, token: string, gen: number) {
    if (kind !== 'cloudflare') {
      await this.devtunnel?.close().catch(() => undefined)
      this.devtunnel = null
      const open = this.deps.devtunnel ?? ((p, log) => openRelayDevtunnel(this.deps.userDataDir, this.env, p, log))
      let opened: OpenedTunnel | null = null
      try {
        opened = await open(port, this.log)
      } catch (err) {
        if (kind === 'devtunnel') throw err
        this.log(t('O Dev Tunnels não abriu ({message}); vai o Cloudflare.', { message: (err as Error).message }))
      }
      if (opened) {
        this.devtunnel = opened
        this.trustOnly(new URL(opened.url).hostname)
        // O Cloudflare de uma ativação anterior apontaria para o mesmo ouvinte por outro endereço: sai.
        await this.removeCloudflare().catch(() => undefined)
        this.metricsPort = null
        this.set({ tunnel: 'devtunnel', persistent: opened.persistent, url: connectorUrl(opened.url, token) })
        void opened.exited?.then(() => {
          if (this.devtunnel !== opened) return
          this.devtunnel = null
          this.set({ status: 'error', url: null, error: t('O Dev Tunnel do relay caiu. Clique em Ativar túnel de novo.') })
        })
        return
      }
      if (kind === 'devtunnel') throw new Error(t('O devtunnel não está instalado ou não tem login nesta máquina: abra o túnel uma vez no painel Webhooks (Expor na internet) ou rode "devtunnel user login -g -d".'))
      this.log(t('Sem devtunnel com login nesta máquina: o túnel vai pelo Cloudflare (quick tunnel, sem conta).'))
    }
    await this.cloudflare(port, token, gen)
  }

  /**
   * O Cloudflare quick tunnel num contêiner, apontando para o ouvinte desta máquina: no Docker Engine do Linux, pela rede
   * do host (127.0.0.1); no Docker Desktop, Rancher Desktop e afins, pelo host.docker.internal. O Host que chega ao
   * ouvinte é o local (--http-host-header), e o do túnel também fica aceito.
   */
  private async cloudflare(port: number, token: string, gen: number) {
    const { cli, env, report } = await this.docker()
    await this.removeLegacy({ cli, env }).catch(() => undefined)
    const hostNet = this.platform === 'linux' && report.runtime!.name === 'Docker Engine'
    const target = hostNet ? `http://127.0.0.1:${port}` : `http://host.docker.internal:${port}`
    const name = RELAY_TUNNEL_CONTAINER
    const current = await this.inspect(cli, env, name, '{{.State.Running}} {{index .Config.Labels "vvpost.relay.target"}} {{index .Config.Labels "vvpost.relay.metrics"}}')
    const [running, was, metricsLabel] = (current ?? '').split(' ')
    let metrics = running === 'true' && was === target && /^\d+$/.test(metricsLabel ?? '') ? Number(metricsLabel) : null
    if (metrics) this.log(t('O túnel do Cloudflare já está no ar.'))
    else {
      if (current !== null) await this.exec(cli, ['rm', '-f', name], env, this.log)
      metrics = await this.choosePort(METRICS_PORT)
      const network = hostNet
        ? ['--network', 'host']
        : ['--add-host', 'host.docker.internal:host-gateway', '-p', `127.0.0.1:${metrics}:${METRICS_PORT}`]
      const run = await this.exec(
        cli,
        [
          'run', '-d', '--name', name, '--restart', 'unless-stopped', ...network,
          '--label', 'vvpost.relay=tunnel', '--label', `vvpost.relay.target=${target}`, '--label', `vvpost.relay.metrics=${metrics}`,
          CLOUDFLARED_IMAGE, 'tunnel', '--no-autoupdate',
          '--metrics', hostNet ? `127.0.0.1:${metrics}` : `0.0.0.0:${METRICS_PORT}`,
          '--http-host-header', `127.0.0.1:${port}`,
          '--url', target
        ],
        env,
        this.log
      )
      if (run.code !== 0) throw new Error(t('docker run do cloudflared falhou (código {code}).', { code: run.code }))
    }
    this.metricsPort = metrics
    for (let i = 0; i < 120 && gen === this.generation; i++) {
      const r = await this.get(metrics, '/quicktunnel')
      const host = r && r.status === 200 ? parseQuickTunnel(r.body) : null
      if (host) {
        this.refreshed = Date.now()
        this.trustOnly(host)
        this.set({ tunnel: 'cloudflare', persistent: false, url: connectorUrl(`https://${host}`, token) })
        return
      }
      await this.sleep(1000)
    }
    throw new Error(t('O Cloudflare não deu o endereço do túnel em 2 minutos (docker logs {name}).', { name }))
  }

  /** A ativação que o Desligar alcançou no meio: fecha o que ela abriu depois do Desligar. */
  private async abandoned(): Promise<RelayState> {
    await this.closeLocal()
    await this.removeCloudflare().catch(() => undefined)
    return this.snapshot()
  }

  /** O ouvinte e o Dev Tunnel (processos desta sessão); o contêiner do Cloudflare fica. */
  private async closeLocal(): Promise<void> {
    await this.devtunnel?.close().catch(() => undefined)
    this.devtunnel = null
    await this.listener?.close().catch(() => undefined)
    this.listener = null
    this.trusted.clear()
  }

  /** Desliga o túnel: fecha o túnel e o ouvinte, tira o contêiner do Cloudflare e trava o pareamento de novo. */
  async down(): Promise<RelayState> {
    this.generation++
    await this.closeLocal()
    this.metricsPort = null
    if (this.state.tunnel !== 'devtunnel') await this.removeCloudflare().catch(() => undefined)
    this.deps.pairing.lock()
    this.set({ status: 'off', step: '', url: null, tunnel: null, persistent: false, port: null, error: undefined })
    return this.snapshot()
  }

  /** Revogar uma chave: o acesso liberado agora trava junto. */
  async lockNow(): Promise<RelayState> {
    this.deps.pairing.lock()
    this.set({})
    return this.snapshot()
  }

  /**
   * Trocar endereço: token novo no caminho, o pareamento trava e o ouvinte (se ligado) religa com o token novo, no
   * mesmo túnel. Quem tinha o endereço antigo (e as chaves, que quem chama revoga junto) fica de fora.
   */
  async rotate(): Promise<RelayState> {
    const old = (await relaySecrets(this.deps.userDataDir)).token
    const { token } = await rotateRelaySecrets(this.deps.userDataDir)
    this.hidden = [token, old]
    this.deps.pairing.lock()
    if (this.listener && this.state.port) {
      await this.listener.close().catch(() => undefined)
      this.listener = null
      this.listener = await this.deps.listen({ port: this.state.port, token, sessionTrace: this.log, trustHost: (host) => this.trusted.has(host) })
    }
    const url = this.state.url ? this.state.url.split(`/${old}/`).join(`/${token}/`) : null
    this.log(t('Endereço do conector trocado: o anterior deixou de valer.'))
    this.set({ url })
    return this.snapshot()
  }

  /** Ao fechar o VVPost: o ouvinte e o Dev Tunnel (um processo filho) fecham junto; o contêiner do Cloudflare fica. */
  async close(): Promise<void> {
    this.unsubscribe()
    await this.closeLocal()
  }
}
