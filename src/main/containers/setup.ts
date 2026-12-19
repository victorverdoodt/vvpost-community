import { spawn } from 'node:child_process'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'
import type { PluginPageContainers } from '@vvpost/schemas'
import { t } from '../i18n'
import { buildEnv, checkCompose, DOCKER_SOCKET, emitEnv, parseEnv } from './compose'
import { buildCause, hashContext, hashKit, nodeFs, parseChoice, planKits, scanKits, swapImage, withKitConfig, type Kit, type KitChoice, type KitFs } from './kits'
import { dockerEnv, type RuntimeReport } from './runtime'

/**
 * vvpost.containers: sobe, para e remove o Compose de uma página de plugin no runtime que `detectRuntime` achou. Os
 * arquivos ficam em `<userData>/containers/<projeto>/` (compose.yml, copiado do plugin a cada subida, e .env, com os
 * segredos gerados uma vez e só legível pelo usuário). Subir roda em segundo plano: a página acompanha por status(),
 * com as últimas linhas do docker (sem os valores do .env) e o erro, se houver.
 */

export type ContainerOpKind = 'up' | 'stop' | 'down' | 'reset'

export interface ContainerOp {
  kind: ContainerOpKind
  running: boolean
  startedAt: number
  finishedAt?: number
  /** O passo de agora: detectar, conferir, baixar, montar os kits, grupo, subir, parar, remover. */
  step: string
  error?: string
  /** stale-volumes: há volumes de uma instalação anterior, mas o .env com as senhas dela sumiu (reset() recomeça). */
  code?: 'stale-volumes'
  lines: string[]
}

export interface ContainerService {
  name: string
  state: string
  health?: string
  /** A imagem com que o contêiner roda (o Image do compose ps). */
  image?: string
  /** A imagem não é mais uma das do manifesto: o plugin foi atualizado e a pilha segue na versão anterior até subir de novo. */
  outdated?: true
}

/** Uma CLI do login da máquina que a página oferece: achada na home e escolhida no .env. */
export interface ContainerLoginOption {
  id: string
  label: string
  /** A pasta existe na home (o VVPost não lê o conteúdo). */
  found: boolean
  /** Está na variável de agentes do .env. */
  chosen: boolean
}

/** Um kit achado na pasta escolhida ou num plugin instalado (kits/<id>/kit.json), com a escolha da pessoa. */
export interface ContainerKit {
  id: string
  name: string
  version: string
  description: string
  tools: string[]
  chosen: boolean
  /** O plugin que trouxe o kit (contributes.kits); sem ele, o kit é da pasta escolhida. */
  plugin?: { id: string; name: string }
  /** As CLIs de agente que o kit instala (clis do kit.json), pelo id do login da máquina. */
  clis?: string[]
}

/**
 * Os kits que um plugin instalado e ligado traz para a imagem de outro (contributes.kits do plugin, com o id do plugin da
 * página): root é a pasta que contém kits/, dentro da pasta do plugin. Instalar o plugin já foi a confirmação da pessoa:
 * o kit novo entra escolhido, e ela pode tirar depois.
 */
export interface PluginKitSource {
  pluginId: string
  pluginName: string
  root: string
  /** As configurações do plugin (contributes.settings) para o contêiner da imagem dos kits. */
  config?: { mounts: { host: string; container: string }[]; env: Record<string, string> }
}

type KitFound = Kit & { root: string; plugin?: { id: string; name: string } }
type SavedChoice = KitChoice & { image: string | null; built: string[]; seen: string[] }

/** Os kits da imagem base do manifesto (containers.kits): a pasta escolhida, o que ela tem e a imagem montada. */
export interface ContainerKits {
  base: string
  /** A pasta que a pessoa escolheu; null antes da escolha. */
  source: string | null
  available: ContainerKit[]
  /** Os ids escolhidos que estão na pasta (montados na próxima subida). */
  chosen: string[]
  /** A imagem montada na última subida com kits; null sem kits. */
  image: string | null
  /** Os kits montados nessa imagem. */
  built: string[]
  problems: string[]
}

export interface ContainerStatus {
  project: string
  /** O .env já existe (o projeto foi subido alguma vez). */
  configured: boolean
  port: number | null
  url: string | null
  services: ContainerService[]
  op: ContainerOp | null
  /** O login das CLIs da máquina (manifesto com login); null sem ele. */
  login: ContainerLoginOption[] | null
  /** A imagem montada com os kits (manifesto com kits), que conta como uma das do manifesto; null sem ela. */
  kitImage: string | null
}

export interface ExecResult {
  code: number
  stdout: string
}

export type Exec = (file: string, args: string[], env: NodeJS.ProcessEnv, onLine?: (line: string) => void) => Promise<ExecResult>

export interface SetupDeps {
  stateDir: string
  /** Sufixo do projeto Compose numa pasta de dados própria (--user-data-dir); vazio na instalação padrão. */
  suffix?: string
  detect: () => Promise<RuntimeReport>
  exec?: Exec
  portFree?: (port: number) => Promise<boolean>
  env?: NodeJS.ProcessEnv
  /** A home de quem usa o VVPost e o teste de existência de uma pasta, para o login das CLIs. */
  home?: string
  exists?: (path: string) => Promise<boolean>
  /** Para os testes: o disco de onde os kits são lidos. */
  kitFs?: KitFs
}

const MAX_LOGIN_OPTIONS = 10

/** A home como o Docker a lê num caminho de bind: barras normais também no Windows (C:/Users/ana). */
export const dockerHome = (home: string) => home.replace(/\\/g, '/').replace(/\/+$/, '')

const MAX_LINES = 200
const PORT_TRIES = 20

const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g

export const execFile: Exec = (file, args, env, onLine) =>
  new Promise((resolve) => {
    let stdout = ''
    let pending = ''
    const child = spawn(file, args, { env, windowsHide: true })
    const feed = (chunk: Buffer, keep: boolean) => {
      const text = chunk.toString('utf8')
      if (keep) stdout += text
      pending += text
      const parts = pending.split(/\r?\n|\r/)
      pending = parts.pop() ?? ''
      for (const p of parts) onLine?.(p)
    }
    child.stdout.on('data', (c: Buffer) => feed(c, true))
    child.stderr.on('data', (c: Buffer) => feed(c, false))
    child.on('error', (err) => resolve({ code: -1, stdout: err.message }))
    child.on('close', (code) => {
      if (pending) onLine?.(pending)
      resolve({ code: code ?? -1, stdout })
    })
  })

const binds = (port: number, host: string): Promise<boolean> =>
  new Promise((resolve) => {
    const server = createServer()
    server.once('error', () => resolve(false))
    server.listen({ port, host, exclusive: true }, () => server.close(() => resolve(true)))
  })

/** Alguém atende em 127.0.0.1:port (o Docker Desktop no Windows prende só o 127.0.0.1, e o bind em 0.0.0.0 passa). */
const answers = (port: number, timeoutMs = 400): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ port, host: '127.0.0.1' })
    const done = (v: boolean) => {
      socket.destroy()
      resolve(v)
    }
    socket.setTimeout(timeoutMs, () => done(false))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })

/**
 * A porta está livre para o compose publicar em 127.0.0.1. No terceiro aceite da central, a 8090 de outra pilha passou
 * por livre no Windows (o bind em 0.0.0.0 não colide com o 127.0.0.1 do Docker Desktop) e o `up` falhou.
 */
export const portFree = async (port: number): Promise<boolean> =>
  (await binds(port, '127.0.0.1')) && (await binds(port, '0.0.0.0')) && !(await answers(port))

/** Os serviços que rodam uma imagem fora do manifesto atual (o plugin mudou as imagens e a pilha não subiu de novo). */
export function marcarAntigas(services: ContainerService[], images: readonly string[]): ContainerService[] {
  const atuais = new Set(images)
  return services.map((s) => (s.image && !atuais.has(s.image) ? { ...s, outdated: true as const } : s))
}

/** A saída de `docker compose ps --format json`: um JSON por linha (compose novo) ou uma lista (compose antigo). */
export function parsePs(stdout: string): ContainerService[] {
  const text = stdout.trim()
  if (!text) return []
  let rows: unknown[]
  try {
    const v = JSON.parse(text) as unknown
    rows = Array.isArray(v) ? v : [v]
  } catch {
    rows = text
      .split(/\r?\n/)
      .map((l) => {
        try {
          return JSON.parse(l) as unknown
        } catch {
          return null
        }
      })
      .filter(Boolean)
  }
  return rows.map((r) => {
    const o = r as Record<string, unknown>
    const health = String(o['Health'] ?? '')
    const image = String(o['Image'] ?? '')
    return { name: String(o['Service'] ?? o['Name'] ?? ''), state: String(o['State'] ?? ''), ...(health && { health }), ...(image && { image }) }
  })
}

export class ContainerSetup {
  private ops = new Map<string, ContainerOp>()
  private readonly exec: Exec
  private readonly free: (port: number) => Promise<boolean>
  private readonly env: NodeJS.ProcessEnv

  constructor(private readonly deps: SetupDeps) {
    this.exec = deps.exec ?? execFile
    this.free = deps.portFree ?? portFree
    this.env = deps.env ?? process.env
  }

  /**
   * O nome do projeto Compose nesta instalação: o do manifesto, ou com o sufixo de uma pasta de dados própria
   * (--user-data-dir), para a segunda instalação não subir nem derrubar a pilha da primeira.
   */
  name(spec: PluginPageContainers): string {
    return this.deps.suffix ? `${spec.project}-${this.deps.suffix}` : spec.project
  }

  private dir(spec: PluginPageContainers) {
    return join(this.deps.stateDir, this.name(spec))
  }

  private async readEnv(spec: PluginPageContainers): Promise<string | null> {
    return readFile(join(this.dir(spec), '.env'), 'utf8').catch(() => null)
  }

  private async readChoice(spec: PluginPageContainers): Promise<SavedChoice> {
    const raw = await readFile(join(this.dir(spec), 'kits.json'), 'utf8').catch(() => null)
    const choice = parseChoice(raw)
    let image: string | null = null
    let built: string[] = []
    let seen: string[] = []
    try {
      const o = JSON.parse(raw ?? '{}') as Record<string, unknown>
      if (typeof o['image'] === 'string' && /^vvpost-kits\/[a-z0-9._-]+:[a-f0-9]{16}$/.test(o['image'])) image = o['image']
      if (Array.isArray(o['built'])) built = o['built'].map(String)
      if (Array.isArray(o['seen'])) seen = o['seen'].map(String)
    } catch {
      // escolha ilegível: sem kits
    }
    return { ...choice, image, built, seen }
  }

  /**
   * Os kits da pasta escolhida e os dos plugins instalados, com os ids que valem: os escolhidos mais os dos plugins que a
   * pessoa ainda não viu (instalar o plugin escolhe o kit dele). Um id repetido fica com o do plugin.
   */
  private async collectKits(saved: SavedChoice, plugins: PluginKitSource[]): Promise<{ kits: KitFound[]; problems: string[]; ids: string[] }> {
    const fs = this.deps.kitFs ?? nodeFs
    const kits: KitFound[] = []
    const problems: string[] = []
    for (const p of plugins) {
      const scan = await scanKits(p.root, fs)
      for (const k of scan.kits) {
        if (kits.some((x) => x.id === k.id)) problems.push(t('{id}: o plugin {plugin} traz um kit com o id de outro; fica o primeiro.', { id: k.id, plugin: p.pluginName }))
        else kits.push({ ...k, root: scan.root!, plugin: { id: p.pluginId, name: p.pluginName } })
      }
      problems.push(...scan.problems.map((x) => `${p.pluginName}: ${x}`))
    }
    if (saved.source) {
      const scan = await scanKits(saved.source, fs)
      for (const k of scan.kits) {
        if (kits.some((x) => x.id === k.id)) problems.push(t('{id}: a pasta tem um kit com o id do de um plugin; fica o do plugin.', { id: k.id }))
        else kits.push({ ...k, root: scan.root! })
      }
      problems.push(...scan.problems)
    }
    const fresh = kits.filter((k) => k.plugin && !k.manual && k.id !== "build-network" && !saved.seen.includes(k.id)).map((k) => k.id)
    return { kits, problems, ids: [...new Set([...saved.ids, ...fresh])].sort() }
  }

  private async writeChoice(spec: PluginPageContainers, value: SavedChoice) {
    await mkdir(this.dir(spec), { recursive: true })
    await writeFile(join(this.dir(spec), 'kits.json'), JSON.stringify(value, null, 2) + '\n', 'utf8')
  }

  /** Os kits da pasta escolhida e a escolha (manifesto com kits). */
  async kits(spec: PluginPageContainers, plugins: PluginKitSource[] = []): Promise<ContainerKits> {
    const kits = spec.kits
    if (!kits) throw new Error(t('O manifesto não declara kits: a imagem sobe como veio.'))
    const saved = await this.readChoice(spec)
    const found = await this.collectKits(saved, plugins)
    const ids = new Set(found.ids)
    const chosen = found.kits.filter((k) => ids.has(k.id)).map((k) => k.id).sort()
    const missing = saved.ids.filter((id) => !found.kits.some((k) => k.id === id))
    return {
      base: kits.base,
      source: saved.source,
      available: found.kits.map((k) => ({ id: k.id, name: k.name, version: k.version, description: k.description, tools: k.tools, chosen: ids.has(k.id), ...(k.plugin && { plugin: k.plugin }), ...(k.clis && { clis: k.clis }) })),
      chosen,
      image: saved.image,
      built: saved.built,
      problems: [...found.problems, ...missing.map((id) => t('{id} foi escolhido, mas não está mais na pasta nem num plugin instalado.', { id }))]
    }
  }

  /** Grava a pasta dos kits (a pessoa a escolheu num diálogo do VVPost); os ids que não estão nela saem da escolha. */
  async kitsSource(spec: PluginPageContainers, folder: string | null, plugins: PluginKitSource[] = []): Promise<ContainerKits> {
    if (!spec.kits) throw new Error(t('O manifesto não declara kits: a imagem sobe como veio.'))
    if (this.ops.get(this.name(spec))?.running) throw new Error(t('Espere a operação em andamento terminar.'))
    const saved = await this.readChoice(spec)
    const deles = (await this.collectKits({ ...saved, source: null }, plugins)).kits.map((k) => k.id)
    if (!folder) {
      await this.writeChoice(spec, { ...saved, source: null, ids: saved.ids.filter((id) => deles.includes(id)) })
      return this.kits(spec, plugins)
    }
    const scan = await scanKits(folder, this.deps.kitFs ?? nodeFs)
    if (!scan.root) throw new Error(scan.problems.join(' '))
    await this.writeChoice(spec, { ...saved, source: folder, ids: saved.ids.filter((id) => deles.includes(id) || scan.kits.some((k) => k.id === id)) })
    return this.kits(spec, plugins)
  }

  /** Grava os kits escolhidos (só os da pasta); lista vazia volta à imagem como veio. Vale na próxima subida. */
  async kitsChoose(spec: PluginPageContainers, ids: string[], plugins: PluginKitSource[] = []): Promise<ContainerKits> {
    if (!spec.kits) throw new Error(t('O manifesto não declara kits: a imagem sobe como veio.'))
    if (this.ops.get(this.name(spec))?.running) throw new Error(t('Espere a operação em andamento terminar.'))
    const saved = await this.readChoice(spec)
    const wanted = [...new Set(ids.map(String))]
    const found = await this.collectKits(saved, plugins)
    for (const id of wanted) {
      if (found.kits.some((k) => k.id === id)) continue
      if (!saved.source && !found.kits.length) throw new Error(t('Escolha antes a pasta dos kits.'))
      throw new Error(t('{id} não é um kit da pasta {folder}.', { id, folder: saved.source ?? '' }))
    }
    // Os kits dos plugins que estão aqui ficam vistos: o que a pessoa tirou não volta sozinho.
    const seen = [...new Set([...saved.seen, ...found.kits.filter((k) => k.plugin).map((k) => k.id)])].sort()
    await this.writeChoice(spec, { ...saved, ids: wanted.sort(), seen })
    return this.kits(spec, plugins)
  }

  /**
   * Monta a imagem com os kits escolhidos (o que já foi construído com os mesmos arquivos fica) e devolve a etiqueta, ou
   * null sem kits.
   */
  private async buildKits(spec: PluginPageContainers, cli: string, env: NodeJS.ProcessEnv, op: ContainerOp, log: (line: string) => void, plugins: PluginKitSource[]): Promise<{ image: string; plugins: string[] } | null> {
    const kits = spec.kits
    if (!kits) return null
    const saved = await this.readChoice(spec)
    const found = await this.collectKits(saved, plugins)
    const seen = [...new Set([...saved.seen, ...found.kits.filter((k) => k.plugin).map((k) => k.id)])].sort()
    if (!found.ids.length) {
      if (saved.image || seen.join() !== saved.seen.join()) await this.writeChoice(spec, { ...saved, image: null, built: [], seen })
      return null
    }
    const fs = this.deps.kitFs ?? nodeFs
    const chosen = found.kits.filter((k) => found.ids.includes(k.id))
    const missing = found.ids.filter((id) => !chosen.some((k) => k.id === id))
    if (missing.length) throw new Error(t('Os kits {ids} não estão mais na pasta nem num plugin instalado: escolha de novo na aba de instalação.', { ids: missing.join(', ') }))
    const entries = await Promise.all(
      chosen.map(async (kit) => {
        const contextHashes: Record<string, string> = {}
        for (const c of kit.contexts) contextHashes[c.name] = await hashContext(kit.root, kit.id, c, fs)
        return { kit, root: kit.root, hash: await hashKit(kit.root, kit.id, fs), contextHashes }
      })
    )
    const plan = planKits(this.name(spec), kits.base, entries)
    for (const step of plan.steps) {
      const have = await this.exec(cli, ['image', 'inspect', '--format', '{{.Id}}', step.tag], env)
      if (have.code === 0) {
        log(t('{tag} já montada', { tag: step.tag }))
        continue
      }
      op.step = step.context ? t('montar o kit {id} ({context})', { id: step.kit, context: step.context }) : t('montar o kit {id}', { id: step.kit })
      const built: string[] = []
      const out = await this.exec(cli, step.args, { ...env, DOCKER_BUILDKIT: '1' }, (line) => {
        built.push(line)
        if (built.length > 2000) built.splice(0, built.length - 2000)
        log(line)
      })
      if (out.code !== 0) {
        const cause = buildCause(built)
        const message = t('A montagem do kit {id} falhou (código {code}); a imagem sem kits segue disponível ao tirar a escolha.', { id: step.kit, code: out.code })
        throw new Error(cause.length ? `${message} ${t('Causa: {cause}', { cause: cause.join(' · ') })}` : message)
      }
    }
    await this.writeChoice(spec, { ...saved, ids: found.ids, seen, image: plan.image, built: chosen.map((k) => k.id).sort() })
    return { image: plan.image, plugins: [...new Set(chosen.flatMap((k) => (k.plugin ? [k.plugin.id] : [])))] }
  }

  private composeArgs(spec: PluginPageContainers): string[] {
    const dir = this.dir(spec)
    return ['compose', '-p', this.name(spec), '-f', join(dir, 'compose.yml'), '--env-file', join(dir, '.env')]
  }

  async status(spec: PluginPageContainers, report?: RuntimeReport): Promise<ContainerStatus> {
    const envText = await this.readEnv(spec)
    const env = envText ? parseEnv(envText) : new Map<string, string>()
    const portText = spec.port ? env.get(spec.port.variable) : undefined
    const port = portText && /^\d+$/.test(portText) ? Number(portText) : null
    let services: ContainerService[] = []
    const kitImage = spec.kits ? (await this.readChoice(spec)).image : null
    if (envText) {
      const r = report ?? (await this.deps.detect())
      if (r.runtime && r.cli?.compose) {
        const out = await this.exec(r.cli.path, [...this.composeArgs(spec), 'ps', '--all', '--format', 'json'], dockerEnv(this.env, r.runtime.host))
        if (out.code === 0) services = marcarAntigas(parsePs(out.stdout), kitImage ? [...spec.images, kitImage] : spec.images)
      }
    }
    return {
      project: this.name(spec),
      configured: envText !== null,
      port,
      url: port ? `http://127.0.0.1:${port}` : null,
      services,
      op: this.ops.get(this.name(spec)) ?? null,
      login: await this.loginOptions(spec, env),
      kitImage
    }
  }

  private async loginOptions(spec: PluginPageContainers, env: Map<string, string>): Promise<ContainerLoginOption[] | null> {
    const login = spec.login
    if (!login) return null
    const home = this.deps.home
    const exists = this.deps.exists
    const chosen = new Set((env.get(login.agents) ?? '').split(',').map((s) => s.trim()).filter(Boolean))
    const applied = !!env.get(login.home)
    return Promise.all(
      login.options.slice(0, MAX_LOGIN_OPTIONS).map(async (o) => ({
        id: o.id,
        label: o.label,
        found: !!(home && exists && (await exists(join(home, ...o.dir.split('/'))))),
        chosen: applied && chosen.has(o.id)
      }))
    )
  }

  /**
   * Grava no .env as CLIs escolhidas (só as que o manifesto oferece e que existem na home) e a home como o Docker a lê;
   * lista vazia desliga. Vale na próxima subida. Sem .env ainda, ele nasce aqui, com os segredos.
   */
  async login(spec: PluginPageContainers, ids: string[]): Promise<ContainerStatus> {
    const login = spec.login
    if (!login) throw new Error(t('O manifesto não declara login: as CLIs da máquina ficam de fora.'))
    if (this.ops.get(this.name(spec))?.running) throw new Error(t('Espere a operação em andamento terminar.'))
    const home = this.deps.home
    if (!home) throw new Error(t('A home desta máquina não foi encontrada.'))
    const options = await this.loginOptions(spec, new Map())
    const wanted = [...new Set(ids.map(String))]
    for (const id of wanted) {
      const o = options?.find((x) => x.id === id)
      if (!o) throw new Error(t('{id} não é uma CLI que a página oferece.', { id }))
      if (!o.found) throw new Error(t('Não há login de {label} nesta máquina: entre uma vez no terminal e tente de novo.', { label: o.label }))
    }
    const dir = this.dir(spec)
    await mkdir(dir, { recursive: true })
    // Só o login: os segredos nascem no primeiro up, que antes confere se há volumes de outra instalação.
    const env = parseEnv((await this.readEnv(spec)) ?? '')
    if (wanted.length) {
      env.set(login.home, dockerHome(home))
      env.set(login.agents, wanted.join(','))
    } else {
      env.delete(login.home)
      env.delete(login.agents)
    }
    await writeFile(join(dir, '.env'), emitEnv(env), { encoding: 'utf8', mode: 0o600 })
    return this.status(spec)
  }

  /**
   * Começa a subir em segundo plano e devolve o estado; a página acompanha por status(). afterUp roda depois que a pilha
   * subiu, ainda dentro da operação (o passo "ligar o conector" do app): o que ele devolve vai para o log, e uma falha dele
   * fica no log sem desfazer a subida.
   */
  async up(spec: PluginPageContainers, compose: string, plugins: PluginKitSource[] = [], afterUp?: (status: ContainerStatus) => Promise<string | null>, beforeStart?: () => Promise<void>): Promise<ContainerStatus> {
    this.start(spec, 'up', async (op, log, hide) => {
      await this.runUp(spec, compose, op, log, hide, plugins, beforeStart)
      if (!afterUp) return
      op.step = t('ligar o conector')
      try {
        const line = await afterUp(await this.status(spec))
        if (line) log(line)
      } catch (err) {
        log(t('O conector não foi ligado: {message}', { message: (err as Error).message }))
      }
      op.step = t('pronto')
    })
    return this.status(spec)
  }

  async stop(spec: PluginPageContainers): Promise<ContainerStatus> {
    this.start(spec, 'stop', (op, log) => this.runCompose(spec, ['stop'], t('parar'), op, log))
    return this.status(spec)
  }

  /** Remove os contêineres e a rede; os volumes (o banco, os repositórios) ficam. */
  async down(spec: PluginPageContainers): Promise<ContainerStatus> {
    this.start(spec, 'down', (op, log) => this.runCompose(spec, ['down', '--remove-orphans'], t('remover'), op, log))
    return this.status(spec)
  }

  /** Recomeça do zero: remove os contêineres, a rede e os volumes do projeto (o banco e os repositórios) e o .env. */
  async reset(spec: PluginPageContainers): Promise<ContainerStatus> {
    this.start(spec, 'reset', async (op, log) => {
      const { cli, env } = await this.ready()
      op.step = t('apagar os dados')
      if ((await this.readEnv(spec)) !== null) {
        const out = await this.exec(cli, [...this.composeArgs(spec), 'down', '--volumes', '--remove-orphans'], env, log)
        if (out.code !== 0) throw new Error(t('docker compose {args} falhou (código {code}).', { args: 'down', code: out.code }))
      }
      for (const volume of await this.volumes(spec, cli, env)) {
        const out = await this.exec(cli, ['volume', 'rm', volume], env, log)
        if (out.code !== 0) throw new Error(t('O volume {volume} não foi removido (está em uso?).', { volume }))
      }
      await rm(join(this.dir(spec), '.env'), { force: true })
    })
    return this.status(spec)
  }

  /** Os volumes que o Compose criou para o projeto (pela etiqueta, com ou sem o .env). */
  private async volumes(spec: PluginPageContainers, cli: string, env: NodeJS.ProcessEnv): Promise<string[]> {
    const out = await this.exec(cli, ['volume', 'ls', '-q', '--filter', `label=com.docker.compose.project=${this.name(spec)}`], env)
    return out.code === 0 ? out.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) : []
  }

  /** Para os testes: espera a operação em andamento terminar. */
  async settle(project: string, timeoutMs = 5000): Promise<ContainerOp | null> {
    for (let i = 0; i < timeoutMs / 10; i++) {
      const op = this.ops.get(project)
      if (!op?.running) return op ?? null
      await new Promise((r) => setTimeout(r, 10))
    }
    return this.ops.get(project) ?? null
  }

  private start(spec: PluginPageContainers, kind: ContainerOpKind, task: (op: ContainerOp, log: (line: string) => void, hide: (envText: string) => void) => Promise<void>) {
    const current = this.ops.get(this.name(spec))
    if (current?.running) throw new Error(t('O projeto {project} já está em andamento ({step}).', { project: this.name(spec), step: current.step }))
    const op: ContainerOp = { kind, running: true, startedAt: Date.now(), step: t('detectar'), lines: [] }
    this.ops.set(this.name(spec), op)
    const secrets = new Set<string>()
    const log = (raw: string) => {
      let line = raw.replace(ANSI, '').trimEnd()
      if (!line.trim()) return
      for (const s of secrets) if (s) line = line.split(s).join('***')
      op.lines.push(line.slice(0, 400))
      if (op.lines.length > MAX_LINES) op.lines.splice(0, op.lines.length - MAX_LINES)
    }
    const hide = (envText: string) => {
      const env = parseEnv(envText)
      for (const name of spec.secrets ?? []) secrets.add(env.get(name) ?? '')
    }
    void (async () => {
      try {
        const envText = await this.readEnv(spec)
        if (envText) hide(envText)
        await task(op, log, hide)
      } catch (err) {
        op.error = (err as Error).message
        const code = (err as { code?: unknown }).code
        if (code === 'stale-volumes') op.code = code
        log(op.error)
      } finally {
        op.running = false
        op.finishedAt = Date.now()
      }
    })()
  }

  private async ready(): Promise<{ cli: string; env: NodeJS.ProcessEnv }> {
    const report = await this.deps.detect()
    if (report.problem || !report.runtime || !report.cli?.compose) throw new Error(report.problem?.message ?? t('Nenhum runtime de contêineres com a API do Docker nesta máquina.'))
    return { cli: report.cli.path, env: dockerEnv(this.env, report.runtime.host) }
  }

  private async runCompose(spec: PluginPageContainers, args: string[], step: string, op: ContainerOp, log: (line: string) => void) {
    const { cli, env } = await this.ready()
    if ((await this.readEnv(spec)) === null) throw new Error(t('O projeto {project} ainda não foi subido.', { project: this.name(spec) }))
    op.step = step
    const out = await this.exec(cli, [...this.composeArgs(spec), ...args], env, log)
    if (out.code !== 0) throw new Error(t('docker compose {args} falhou (código {code}).', { args: args[0] ?? '', code: out.code }))
  }

  private async choosePort(spec: PluginPageContainers, current: number | null, running: boolean): Promise<number | undefined> {
    if (!spec.port) return undefined
    if (current && running) return current
    const first = current ?? spec.port.default
    for (let port = first; port < first + PORT_TRIES && port <= 65535; port++) if (await this.free(port)) return port
    throw new Error(t('As portas {from} a {to} estão ocupadas.', { from: first, to: first + PORT_TRIES - 1 }))
  }

  private async runUp(spec: PluginPageContainers, compose: string, op: ContainerOp, log: (line: string) => void, hide: (envText: string) => void, plugins: PluginKitSource[] = [], beforeStart?: () => Promise<void>) {
    const { cli, env } = await this.ready()
    op.step = t('conferir')
    const check = checkCompose(compose, spec)
    if (check.errors.length) throw new Error(t('O Compose do plugin foi recusado: {errors}', { errors: check.errors.join('; ') }))
    const dir = this.dir(spec)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'compose.yml'), compose, 'utf8')
    const existing = await this.readEnv(spec)
    const saved = parseEnv(existing ?? '')
    if (spec.secrets?.length && spec.secrets.every((name) => !saved.get(name))) {
      // Sem os segredos no .env (nem o arquivo, ou só o login escolhido antes de subir), as senhas novas não abrem o
      // banco que ficou no volume de outra instalação: melhor parar aqui do que subir quebrado.
      const left = await this.volumes(spec, cli, env)
      if (left.length) {
        throw Object.assign(new Error(t('Há dados de uma instalação anterior ({volumes}), mas as senhas dela não estão mais aqui. Apague os dados antigos para começar do zero, ou ponha de volta o .env em {dir}.', { volumes: left.join(', '), dir })), { code: 'stale-volumes' })
      }
    }
    const before = await this.status(spec)
    const running = before.services.some((s) => s.state === 'running')
    const port = await this.choosePort(spec, before.port, running)
    // O .env existe antes do pull: o compose lê as variáveis (os ${VAR:?} de segredo) até para baixar.
    let envText = buildEnv((await this.readEnv(spec)) ?? '', spec, { ...(port !== undefined && { port }) }).text
    hide(envText)
    await writeFile(join(dir, '.env'), envText, { encoding: 'utf8', mode: 0o600 })
    op.step = t('baixar as imagens')
    const pull = await this.exec(cli, [...this.composeArgs(spec), 'pull'], env, log)
    if (pull.code !== 0) throw new Error(t('Não foi possível baixar as imagens (código {code}).', { code: pull.code }))
    // Os kits sobre a base baixada: a cópia do Compose passa a usar a imagem montada, que não está em registro nenhum
    // (por isso o pull vem antes, com o arquivo como o plugin o mandou).
    const kitImage = await this.buildKits(spec, cli, env, op, log, plugins)
    if (kitImage && spec.kits) {
      // As configurações dos plugins com kit escolhido (a ROM e a BIOS do kit de PS1, por exemplo) entram no contêiner.
      const config = plugins.filter((p) => kitImage.plugins.includes(p.pluginId) && p.config).map((p) => p.config!)
      await writeFile(join(dir, 'compose.yml'), withKitConfig(swapImage(compose, spec.kits.base, kitImage.image), kitImage.image, config), 'utf8')
    }
    if (spec.socketGroup) {
      op.step = t('ler o grupo do socket')
      const out = await this.exec(cli, ['run', '--rm', '--entrypoint', 'stat', '-v', `${DOCKER_SOCKET}:/vvpost.sock`, spec.socketGroup.image, '-c', '%g', '/vvpost.sock'], env, log)
      const gid = out.stdout.trim()
      if (out.code === 0 && /^\d+$/.test(gid)) {
        envText = buildEnv(envText, spec, { socketGroup: gid }).text
        await writeFile(join(dir, '.env'), envText, { encoding: 'utf8', mode: 0o600 })
      } else log(t('O grupo do socket não foi lido; fica o padrão do Compose.'))
    }
    op.step = t('subir')
    await beforeStart?.()
    const up = await this.exec(cli, [...this.composeArgs(spec), 'up', '-d', '--remove-orphans'], env, log)
    if (up.code !== 0) throw new Error(t('docker compose up falhou (código {code}).', { code: up.code }))
    op.step = t('pronto')
  }
}
