import { createHash, randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { access, chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PluginPageContainers } from '@vvpost/schemas'
import { t } from '../i18n'
import { dockerEnv, type RuntimeReport } from './runtime'
import { execFile, portFree, type ContainerSetup, type Exec, type PluginKitSource } from './setup'

/**
 * O relay do VVBuilder num passo só: a mesma rotina para o `--relay` na abertura do VVPost e para o
 * botão "Subir com túnel" da página do VVBuilder (vvpost.containers.relay). Acha o runtime (Docker ou Rancher Desktop),
 * marca o kit do relay (plugin vvpost-vvbuilder-relay) e sobe o VVBuilder, cria o conector, sobe o hub (o MCP que o
 * chat acessa: ChatGPT, Claude ou outro cliente MCP) na rede do Compose com o nome que o relay procura (astra-hub) e
 * publica o hub por um túnel:
 *
 * - Dev Tunnels, o túnel do VVPost (src/main/webhooks/tunnel.ts), quando o devtunnel está instalado e com login: um
 *   túnel persistente só do relay, com a mesma URL a cada abertura;
 * - senão, um Cloudflare quick tunnel (o contêiner cloudflare/cloudflared, sem conta): a URL muda quando o contêiner
 *   do túnel é recriado, e o painel sempre mostra a atual.
 *
 * O túnel aponta para a porta pública do hub, que só serve o MCP (/<token>/mcp); a fila do relay (/relay/*) fica na
 * porta interna, só na rede do Compose. O token do MCP e o da administração ficam em <userData>/relay/secrets.json.
 *
 * O unlock é um pareamento: o chat chama unlock, o hub cria um pedido com um código curto (K7-42) e o VVPost mostra
 * o pedido no chat do VVBuilder (e na aba Instalação) com Aprovar e Recusar. O VVPost fala com o hub pela porta de
 * administração, publicada só em 127.0.0.1 e fora do túnel, com o token de administração.
 */

export const VVBUILDER_PLUGIN = 'vvpost-vvbuilder'
export const RELAY_PLUGIN = 'vvpost-vvbuilder-relay'
export const RELAY_KIT = 'cli-relay'
/** O nome do hub na rede do Compose: o padrão do relay (RELAY_URL vazio procura http://astra-hub:8080). */
export const HUB_ALIAS = 'astra-hub'
export const HUB_PORT = 8190
export const CLOUDFLARED_IMAGE = 'cloudflare/cloudflared:latest'
const HUB_INTERNAL = 8080
const HUB_PUBLIC = 8081
const HUB_ADMIN = 8082
const METRICS_PORT = 20241
const PORT_TRIES = 20
const MAX_LINES = 200

export type RelayTunnelKind = 'auto' | 'devtunnel' | 'cloudflare'

export interface RelayState {
  status: 'off' | 'running' | 'ready' | 'error'
  step: string
  lines: string[]
  /** O endereço para colar no conector do chat (com o token no caminho): null até o túnel abrir. */
  url: string | null
  tunnel: 'devtunnel' | 'cloudflare' | null
  /** Dev Tunnels persistente: a URL não muda entre aberturas. */
  persistent: boolean
  /** O hub nesta máquina (só a porta pública: o MCP). */
  hubLocal: string | null
  /** O pedido de acesso do chat esperando a pessoa (o unlock): o código que o chat mostra e quanto falta para expirar. */
  pairing: RelayPairing | null
  /** Por quanto tempo o hub segue liberado depois da aprovação (0: travado). */
  unlockedForS: number
  /** Onde os tokens ficam. */
  secretsFile: string
  error?: string
}

export interface RelayPairing {
  code: string
  expiresInS: number
}

export interface RelayPage {
  spec: PluginPageContainers
  compose: () => Promise<string>
  kits: PluginKitSource[]
}

export interface OpenedTunnel {
  url: string
  persistent: boolean
  close(): Promise<void>
  exited?: Promise<unknown>
}

export interface RelayDeps {
  userDataDir: string
  detect: () => Promise<RuntimeReport>
  setup: Pick<ContainerSetup, 'name' | 'status' | 'up' | 'settle' | 'kits' | 'kitsChoose'>
  /** A página do VVBuilder com containers (plugin vvpost-vvbuilder); null quando o plugin não está instalado. */
  page: () => Promise<RelayPage | null>
  /** Cria o conector da página para o endereço do VVBuilder (o "Ligar o conector" da aba Instalação). */
  connect: (url: string) => Promise<unknown>
  exec?: Exec
  env?: NodeJS.ProcessEnv
  portFree?: (port: number) => Promise<boolean>
  /** GET (ou POST, com body) em http://127.0.0.1:<port><path>; null quando ninguém responde. */
  get?: (port: number, path: string, options?: HttpOptions) => Promise<{ status: number; body: string } | null>
  /** Abre o Dev Tunnel persistente do relay; null quando o devtunnel não está instalado ou não tem login. */
  devtunnel?: (port: number, log: (line: string) => void) => Promise<OpenedTunnel | null>
  sleep?: (ms: number) => Promise<void>
  onChange?: (state: RelayState) => void
}

export interface HttpOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
}

export interface RelaySecrets {
  /** Vai no caminho do endereço do conector (/<token>/mcp). */
  token: string
  /** Só o VVPost e o hub conhecem: aprova o pareamento pela porta de administração. */
  admin: string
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
  let saved: Partial<RelaySecrets> = {}
  try {
    saved = JSON.parse(await readFile(file, 'utf8')) as Partial<RelaySecrets>
  } catch {
    saved = {}
  }
  const token = typeof saved.token === 'string' && TOKEN.test(saved.token) ? saved.token : randomBytes(24).toString('hex')
  const admin = typeof saved.admin === 'string' && TOKEN.test(saved.admin) ? saved.admin : randomBytes(24).toString('hex')
  // Um secrets.json antigo também tinha a senha do unlock: sai na regravação (o pareamento tomou o lugar dela).
  if (token !== saved.token || admin !== saved.admin || 'passphrase' in saved) {
    await mkdir(dir, { recursive: true })
    await writeFile(file, `${JSON.stringify({ token, admin }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
    // O mode do writeFile só vale para o arquivo novo: um secrets.json que já existia fica só para a pessoa também.
    await chmod(file, 0o600).catch(() => undefined)
  }
  return { token, admin }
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

/** O Dev Tunnel do VVPost para o hub, quando o devtunnel desta máquina já tem login. */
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

const httpGet = (port: number, path: string, options: HttpOptions = {}): Promise<{ status: number; body: string } | null> =>
  new Promise((resolve) => {
    const headers: Record<string, string> = { ...options.headers }
    if (options.body !== undefined) Object.assign(headers, { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(options.body)) })
    const req = request({ host: '127.0.0.1', port, path, method: options.method ?? 'GET', headers, timeout: 3000 }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c: string) => (body = (body + c).slice(0, 4096)))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
    req.end(options.body)
  })

/** O pedido de pareamento como o hub devolve em /admin/pareamento. */
export function parsePairing(body: string): { pairing: RelayPairing | null; unlockedForS: number } | null {
  try {
    const o = JSON.parse(body) as { pedido?: { codigo?: unknown; expira_em_s?: unknown } | null; liberado_por_s?: unknown }
    const code = o.pedido && typeof o.pedido.codigo === 'string' && /^[A-Z0-9]{2}-[0-9]{2}$/.test(o.pedido.codigo) ? o.pedido.codigo : null
    const expires = o.pedido && typeof o.pedido.expira_em_s === 'number' ? Math.max(0, Math.round(o.pedido.expira_em_s)) : 0
    return { pairing: code ? { code, expiresInS: expires } : null, unlockedForS: typeof o.liberado_por_s === 'number' ? Math.max(0, Math.round(o.liberado_por_s)) : 0 }
  } catch {
    return null
  }
}

export function parseQuickTunnel(body: string): string | null {
  try {
    const host = (JSON.parse(body) as { hostname?: unknown }).hostname
    return typeof host === 'string' && /^[a-z0-9-]+\.trycloudflare\.com$/i.test(host) ? host.toLowerCase() : null
  } catch {
    return null
  }
}

export class Relay {
  private state: RelayState
  private running: Promise<RelayState> | null = null
  private devtunnel: OpenedTunnel | null = null
  private metricsPort: number | null = null
  private adminPort: number | null = null
  private adminLooked = 0
  private refreshed = 0
  private readonly exec: Exec
  private readonly env: NodeJS.ProcessEnv
  private readonly free: (port: number) => Promise<boolean>
  private readonly get: (port: number, path: string, options?: HttpOptions) => Promise<{ status: number; body: string } | null>
  private readonly sleep: (ms: number) => Promise<void>
  private hidden: string[] = []

  constructor(private readonly deps: RelayDeps) {
    this.exec = deps.exec ?? execFile
    this.env = deps.env ?? process.env
    this.free = deps.portFree ?? portFree
    this.get = deps.get ?? httpGet
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
    this.state = { status: 'off', step: '', lines: [], url: null, tunnel: null, persistent: false, hubLocal: null, pairing: null, unlockedForS: 0, secretsFile: join(deps.userDataDir, 'relay', 'secrets.json') }
  }

  private set(patch: Partial<RelayState>) {
    this.state = { ...this.state, ...patch }
    this.deps.onChange?.(this.snapshot())
  }

  private snapshot(): RelayState {
    return { ...this.state, lines: [...this.state.lines] }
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

  /** O estado agora; com o Cloudflare, relê a URL do túnel (o contêiner pode ter sido recriado e ganhado outra). */
  async status(): Promise<RelayState> {
    if (this.state.status === 'ready' && this.state.tunnel === 'cloudflare' && this.metricsPort && Date.now() - this.refreshed > 10_000) {
      this.refreshed = Date.now()
      const r = await this.get(this.metricsPort, '/quicktunnel')
      const host = r && r.status === 200 ? parseQuickTunnel(r.body) : null
      const token = (await relaySecrets(this.deps.userDataDir)).token
      if (host) this.set({ url: `https://${host}/${token}/mcp` })
      else this.set({ status: 'error', error: t('O túnel do Cloudflare não responde. Clique em Subir com túnel de novo.') })
    }
    await this.pairing().catch(() => null)
    return this.snapshot()
  }

  /**
   * A porta de administração do hub. Depois de reabrir o VVPost (o hub tem restart unless-stopped e segue no ar), acha
   * pelo docker port do contêiner, no máximo a cada 30 s.
   */
  private async admin(): Promise<number | null> {
    if (this.adminPort) return this.adminPort
    if (Date.now() - this.adminLooked < 30_000) return null
    this.adminLooked = Date.now()
    const page = await this.deps.page().catch(() => null)
    if (!page) return null
    const report = await this.deps.detect().catch(() => null)
    if (!report?.runtime || !report.cli) return null
    const out = await this.exec(report.cli.path, ['port', `${this.deps.setup.name(page.spec)}-relay-hub`, `${HUB_ADMIN}/tcp`], dockerEnv(this.env, report.runtime.host))
    const m = /:(\d+)\s*$/m.exec(out.stdout)
    this.adminPort = out.code === 0 && m ? Number(m[1]) : null
    return this.adminPort
  }

  private async adminCall(path: string, body?: object): Promise<{ status: number; body: string } | null> {
    const port = await this.admin()
    if (!port) return null
    const { admin } = await relaySecrets(this.deps.userDataDir)
    const r = await this.get(port, path, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${admin}` }, ...(body && { body: JSON.stringify(body) }) })
    // Outro hub (recriado com outra porta) ou nenhum: procura de novo na próxima vez.
    if (!r || r.status === 401 || r.status === 404) this.adminPort = null
    return r
  }

  /** O pedido de acesso do chat esperando a pessoa, lido do hub agora; null quando não há pedido ou hub. */
  async pairing(): Promise<RelayPairing | null> {
    const r = await this.adminCall('/admin/pareamento')
    const parsed = r && r.status === 200 ? parsePairing(r.body) : null
    const next = parsed ?? { pairing: null, unlockedForS: 0 }
    if (next.pairing?.code !== this.state.pairing?.code || next.unlockedForS !== this.state.unlockedForS || next.pairing?.expiresInS !== this.state.pairing?.expiresInS) this.set(next)
    return next.pairing
  }

  /** O pedido esperando, só quando este VVPost já achou o hub (o aviso do sistema lê a cada poucos segundos, sem docker). */
  async poll(): Promise<RelayPairing | null> {
    return this.adminPort ? this.pairing() : null
  }

  /** Aprova ou recusa o pedido com este código (o botão do chat do VVBuilder ou da aba Instalação). */
  async decide(code: string, approve: boolean): Promise<RelayState> {
    const r = await this.adminCall('/admin/pareamento', { codigo: code, aprovar: approve })
    if (!r) throw new Error(t('O hub do relay não está no ar nesta máquina.'))
    if (r.status === 409) {
      await this.pairing().catch(() => null)
      throw new Error(t('Esse pedido do chat não está mais esperando (expirou ou já foi respondido).'))
    }
    if (r.status !== 200) throw new Error(t('O hub do relay respondeu {status}.', { status: r.status }))
    const parsed = parsePairing(r.body)
    if (parsed) this.set(parsed)
    this.log(approve ? t('Acesso do chat aprovado (código {code}): liberado até 30 minutos sem uso.', { code }) : t('Acesso do chat recusado (código {code}).', { code }))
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
    this.state.lines = []
    this.set({ status: 'running', error: undefined, step: '' })
    try {
      await this.work(kind)
      this.step(t('pronto'))
      this.set({ status: 'ready' })
    } catch (err) {
      const message = (err as Error).message
      this.log(message)
      this.set({ status: 'error', error: message })
    }
    return this.snapshot()
  }

  private async docker(): Promise<{ cli: string; env: NodeJS.ProcessEnv; report: RuntimeReport }> {
    const report = await this.deps.detect()
    if (report.problem || !report.runtime || !report.cli?.compose) {
      const message = report.problem?.message ?? t('Nenhum runtime de contêineres com a API do Docker nesta máquina.')
      throw new Error(report.problem?.hint ? `${message} ${report.problem.hint}` : message)
    }
    return { cli: report.cli.path, env: dockerEnv(this.env, report.runtime.host), report }
  }

  private async work(kind: RelayTunnelKind) {
    this.step(t('achar o Docker ou o Rancher Desktop'))
    const { cli, env, report } = await this.docker()
    this.log(t('Runtime: {name} {version} ({host})', { name: report.runtime!.name, version: report.runtime!.version, host: report.runtime!.host }))

    this.step(t('conferir os plugins'))
    const page = await this.deps.page()
    if (!page) throw new Error(t('Instale o plugin VVBuilder (vvpost-vvbuilder) em Extensões e Plugins.'))
    const relayKit = page.kits.find((k) => k.pluginId === RELAY_PLUGIN)
    if (!relayKit) throw new Error(t('Instale o plugin Relay para o VVBuilder ({plugin}) em Extensões e Plugins.', { plugin: RELAY_PLUGIN }))
    const { spec } = page
    const secrets = await relaySecrets(this.deps.userDataDir)
    this.hidden = [secrets.token, secrets.admin]

    this.step(t('marcar o kit do relay'))
    let kits = await this.deps.setup.kits(spec, page.kits)
    if (!kits.chosen.includes(RELAY_KIT)) kits = await this.deps.setup.kitsChoose(spec, [...kits.chosen, RELAY_KIT], page.kits)
    if (!kits.chosen.includes(RELAY_KIT)) throw new Error(t('O kit {kit} não apareceu nos kits do VVBuilder: {problems}', { kit: RELAY_KIT, problems: kits.problems.join('; ') || '-' }))

    this.step(t('subir o VVBuilder'))
    let status = await this.deps.setup.status(spec, report)
    const upToDate = status.services.length > 0 && status.services.every((s) => s.state === 'running') && kits.built.includes(RELAY_KIT) && kits.chosen.join(',') === kits.built.join(',')
    if (upToDate) this.log(t('O VVBuilder já está no ar com o kit do relay.'))
    else {
      await this.waitOp(spec)
      await this.deps.setup.up(spec, await page.compose(), page.kits)
      const op = await this.waitOp(spec)
      if (op?.error) throw new Error(op.error)
      status = await this.deps.setup.status(spec, report)
    }
    if (!status.url) throw new Error(t('O VVBuilder subiu sem endereço (porta).'))

    this.step(t('ligar o conector do VVBuilder'))
    const connected = (await this.deps.connect(status.url)) as { created?: boolean; baseUrl?: string | null } | null
    if (!connected) this.log(t('Nenhum workspace aberto: o conector vvbuilder fica para quando você abrir um (Ligar o conector, na aba Instalação).'))
    else this.log(connected.created ? t('Conector criado para {url}.', { url: status.url }) : t('O conector já existe ({url}).', { url: connected.baseUrl ?? '-' }))

    this.step(t('subir o hub do relay'))
    const project = this.deps.setup.name(spec)
    const network = `${project}_default`
    const net = await this.exec(cli, ['network', 'inspect', network, '--format', '{{.Name}}'], env)
    if (net.code !== 0) throw new Error(t('A rede {network} do VVBuilder não existe: suba o VVBuilder primeiro.', { network }))
    const port = await this.hub(cli, env, project, network, join(relayKit.root, 'hub'), secrets)
    this.set({ hubLocal: `http://127.0.0.1:${port}/${secrets.token}/mcp` })

    this.step(t('publicar o túnel'))
    await this.tunnel(kind, cli, env, project, network, port, secrets)
  }

  /** Espera a operação de contêineres em andamento (um Subir pela página, por exemplo) e copia o progresso. */
  private async waitOp(spec: PluginPageContainers) {
    const project = this.deps.setup.name(spec)
    let shown = 0
    for (let i = 0; i < 3600; i++) {
      const op = await this.deps.setup.settle(project, 1000)
      const lines = op?.lines ?? []
      if (lines.length < shown) shown = 0
      for (const line of lines.slice(shown)) this.log(`  ${line}`)
      shown = lines.length
      if (!op?.running) return op
    }
    throw new Error(t('A subida do VVBuilder passou de uma hora.'))
  }

  private async inspect(cli: string, env: NodeJS.ProcessEnv, name: string, format: string): Promise<string | null> {
    const out = await this.exec(cli, ['inspect', '--type', 'container', '--format', format, name], env)
    return out.code === 0 ? out.stdout.trim() : null
  }

  private async choosePort(first: number): Promise<number> {
    for (let port = first; port < first + PORT_TRIES; port++) if (await this.free(port)) return port
    throw new Error(t('As portas {from} a {to} estão ocupadas.', { from: first, to: first + PORT_TRIES - 1 }))
  }

  private async hub(cli: string, env: NodeJS.ProcessEnv, project: string, network: string, dir: string, secrets: RelaySecrets): Promise<number> {
    let files: string
    try {
      files = (await readFile(join(dir, 'Dockerfile'), 'utf8')) + '\0' + (await readFile(join(dir, 'hub.py'), 'utf8'))
    } catch {
      throw new Error(t('O plugin {plugin} instalado não tem o hub (hub/Dockerfile e hub/hub.py): atualize o plugin.', { plugin: RELAY_PLUGIN }))
    }
    const image = `vvpost-relay-hub:${createHash('sha256').update(files.replace(/\r\n/g, '\n')).digest('hex').slice(0, 12)}`
    const key = createHash('sha256').update(`${secrets.token}\n${secrets.admin}`).digest('hex').slice(0, 12)
    const name = `${project}-relay-hub`
    if ((await this.exec(cli, ['image', 'inspect', image, '--format', '{{.Id}}'], env)).code !== 0) {
      this.log(t('Montando a imagem do hub ({image})…', { image }))
      const built = await this.exec(cli, ['build', '-t', image, dir], env, this.log)
      if (built.code !== 0) throw new Error(t('docker build do hub falhou (código {code}).', { code: built.code }))
    }
    const current = await this.inspect(cli, env, name, '{{.State.Running}} {{.Config.Image}} {{index .Config.Labels "vvpost.relay.key"}}')
    let port: number | null = null
    let admin: number | null = null
    const published = async (inside: number) => {
      const out = await this.exec(cli, ['port', name, `${inside}/tcp`], env)
      const m = /:(\d+)\s*$/m.exec(out.stdout)
      return out.code === 0 && m ? Number(m[1]) : null
    }
    if (current === `true ${image} ${key}`) {
      port = await published(HUB_PUBLIC)
      admin = port ? await published(HUB_ADMIN) : null
    }
    if (port && admin) {
      this.log(t('O hub já está no ar na porta {port}.', { port }))
    } else {
      if (current !== null) await this.exec(cli, ['rm', '-f', name], env, this.log)
      port = await this.choosePort(HUB_PORT)
      admin = await this.choosePort(port + 1)
      const run = await this.exec(
        cli,
        [
          'run', '-d', '--name', name, '--restart', 'unless-stopped',
          '--network', network, '--network-alias', HUB_ALIAS,
          '-p', `127.0.0.1:${port}:${HUB_PUBLIC}`, '-p', `127.0.0.1:${admin}:${HUB_ADMIN}`,
          '--label', 'vvpost.relay=hub', '--label', `vvpost.relay.key=${key}`,
          // Os segredos vão pelo ambiente do docker (-e NOME sem valor), nunca na linha de comando.
          '-e', 'RELAY_MCP_TOKEN', '-e', 'RELAY_ADMIN_TOKEN',
          '-e', `RELAY_PORT=${HUB_INTERNAL}`, '-e', `RELAY_PUBLIC_PORT=${HUB_PUBLIC}`, '-e', `RELAY_ADMIN_PORT=${HUB_ADMIN}`,
          image
        ],
        { ...env, RELAY_MCP_TOKEN: secrets.token, RELAY_ADMIN_TOKEN: secrets.admin },
        this.log
      )
      if (run.code !== 0) throw new Error(t('docker run do hub falhou (código {code}).', { code: run.code }))
    }
    this.adminPort = admin
    for (let i = 0; i < 60; i++) {
      const r = await this.get(port, '/mcp')
      if (r && r.status === 401) return port
      await this.sleep(500)
    }
    throw new Error(t('O hub não respondeu em 127.0.0.1:{port}.', { port }))
  }

  private async tunnel(kind: RelayTunnelKind, cli: string, env: NodeJS.ProcessEnv, project: string, network: string, port: number, secrets: RelaySecrets) {
    const name = `${project}-relay-tunnel`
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
        // O Cloudflare de uma subida anterior fica sem uso.
        if ((await this.inspect(cli, env, name, '{{.Id}}')) !== null) await this.exec(cli, ['rm', '-f', name], env)
        this.metricsPort = null
        this.set({ tunnel: 'devtunnel', persistent: opened.persistent, url: `${opened.url.replace(/\/+$/, '')}/${secrets.token}/mcp` })
        void opened.exited?.then(() => {
          if (this.devtunnel !== opened) return
          this.devtunnel = null
          this.set({ status: 'error', url: null, error: t('O Dev Tunnel do relay caiu. Clique em Subir com túnel de novo.') })
        })
        return
      }
      if (kind === 'devtunnel') throw new Error(t('O devtunnel não está instalado ou não tem login nesta máquina: abra o túnel uma vez no painel Webhooks (Expor na internet) ou rode "devtunnel user login -g -d".'))
      this.log(t('Sem devtunnel com login nesta máquina: o túnel vai pelo Cloudflare (quick tunnel, sem conta).'))
    }
    const target = `http://${HUB_ALIAS}:${HUB_PUBLIC}`
    const current = await this.inspect(cli, env, name, `{{.State.Running}} {{index .Config.Labels "vvpost.relay.target"}}`)
    let metrics: number | null = null
    if (current === `true ${target}`) {
      const out = await this.exec(cli, ['port', name, `${METRICS_PORT}/tcp`], env)
      const m = /:(\d+)\s*$/m.exec(out.stdout)
      metrics = out.code === 0 && m ? Number(m[1]) : null
    }
    if (!metrics) {
      if (current !== null) await this.exec(cli, ['rm', '-f', name], env, this.log)
      metrics = await this.choosePort(METRICS_PORT)
      const run = await this.exec(
        cli,
        [
          'run', '-d', '--name', name, '--restart', 'unless-stopped', '--network', network,
          '-p', `127.0.0.1:${metrics}:${METRICS_PORT}`,
          '--label', 'vvpost.relay=tunnel', '--label', `vvpost.relay.target=${target}`,
          CLOUDFLARED_IMAGE, 'tunnel', '--no-autoupdate', '--metrics', `0.0.0.0:${METRICS_PORT}`, '--url', target
        ],
        env,
        this.log
      )
      if (run.code !== 0) throw new Error(t('docker run do cloudflared falhou (código {code}).', { code: run.code }))
    }
    this.metricsPort = metrics
    for (let i = 0; i < 120; i++) {
      const r = await this.get(metrics, '/quicktunnel')
      const host = r && r.status === 200 ? parseQuickTunnel(r.body) : null
      if (host) {
        this.refreshed = Date.now()
        this.set({ tunnel: 'cloudflare', persistent: false, url: `https://${host}/${secrets.token}/mcp` })
        return
      }
      await this.sleep(1000)
    }
    throw new Error(t('O Cloudflare não deu o endereço do túnel em 2 minutos (docker logs {name}).', { name }))
  }

  /** Fecha o túnel e remove o hub (antes do docker compose down, que não remove a rede com o hub ligado nela). */
  async down(spec?: PluginPageContainers): Promise<RelayState> {
    await this.devtunnel?.close().catch(() => undefined)
    this.devtunnel = null
    this.metricsPort = null
    this.adminPort = null
    const page = spec ? null : await this.deps.page().catch(() => null)
    const target = spec ?? page?.spec
    if (target) {
      const report = await this.deps.detect()
      if (report.runtime && report.cli) {
        const env = dockerEnv(this.env, report.runtime.host)
        const project = this.deps.setup.name(target)
        for (const name of [`${project}-relay-tunnel`, `${project}-relay-hub`]) {
          if ((await this.exec(report.cli.path, ['inspect', '--type', 'container', '--format', '{{.Id}}', name], env)).code === 0) {
            await this.exec(report.cli.path, ['rm', '-f', name], env, this.log)
          }
        }
      }
    }
    this.set({ status: 'off', step: '', url: null, tunnel: null, persistent: false, hubLocal: null, pairing: null, unlockedForS: 0, error: undefined })
    return this.snapshot()
  }

  /** Ao fechar o VVPost: o Dev Tunnel é um processo filho e fecha junto; os contêineres ficam. */
  async close(): Promise<void> {
    await this.devtunnel?.close().catch(() => undefined)
    this.devtunnel = null
  }
}
