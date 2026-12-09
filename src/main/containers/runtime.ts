import { createHash } from 'node:crypto'
import { request } from 'node:http'
import { posix, win32 } from 'node:path'
import { t } from '../i18n'

/**
 * Acha o runtime de contêineres da máquina para vvpost.containers: qualquer coisa que fale a API do Docker (Docker
 * Desktop, Docker Engine, Rancher Desktop no modo dockerd, Colima, OrbStack ou o DOCKER_HOST) e o `docker` com o
 * `compose`. Quando não acha, diz por quê: nada instalado, instalado e parado, ou o Rancher Desktop no modo containerd
 * (sem a API do Docker). Tudo o que toca a máquina entra por `RuntimeProbe`, para os testes trocarem.
 */

export interface RuntimeProbe {
  platform: NodeJS.Platform
  env: NodeJS.ProcessEnv
  home: string
  exists(path: string): Promise<boolean>
  readText(path: string): Promise<string | null>
  /** GET num endpoint da API do Docker; null quando não responde. */
  get(host: string, path: string): Promise<{ status: number; body: string } | null>
  /** Roda um programa e devolve a saída; null quando ele não roda ou sai com erro. */
  run(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<string | null>
}

export interface RuntimeInfo {
  /** Docker Desktop, Rancher Desktop, Colima, OrbStack ou Docker Engine. */
  name: string
  /** O endpoint (unix://, npipe:// ou tcp://), como o DOCKER_HOST. */
  host: string
  /** De onde veio: DOCKER_HOST, o contexto ativo do docker ou o lugar padrão. */
  source: 'DOCKER_HOST' | 'context' | 'default'
  version: string
  os: string
  arch: string
  cpus?: number
  memoryBytes?: number
}

export interface InstalledApp {
  name: 'Docker Desktop' | 'Rancher Desktop'
  /** Só no Rancher Desktop: o motor escolhido nas preferências. */
  engine?: 'moby' | 'containerd'
}

export type RuntimeProblemCode = 'no-runtime' | 'stopped' | 'containerd' | 'no-cli' | 'no-compose'

export interface RuntimeReport {
  runtime: RuntimeInfo | null
  /** O docker achado e a versão do compose (null sem o plugin compose). */
  cli: { path: string; compose: string | null } | null
  installed: InstalledApp[]
  problem: { code: RuntimeProblemCode; message: string; hint?: string } | null
}

/** Os caminhos do sistema que está sendo sondado (não o deste processo: os testes sondam um Windows de mentira no Linux). */
const pathOf = (platform: NodeJS.Platform) => (platform === 'win32' ? win32 : posix)

/** O nome do contexto vira a pasta do meta.json pelo sha256, como o docker grava. */
const contextDir = (name: string) => createHash('sha256').update(name).digest('hex')

async function contextHost(probe: RuntimeProbe): Promise<string | null> {
  const { join } = pathOf(probe.platform)
  const dockerConfig = probe.env['DOCKER_CONFIG'] || join(probe.home, '.docker')
  let current: string | null = probe.env['DOCKER_CONTEXT'] || null
  if (!current) {
    const text = await probe.readText(join(dockerConfig, 'config.json'))
    try {
      current = text ? ((JSON.parse(text) as { currentContext?: unknown }).currentContext as string | undefined) ?? null : null
    } catch {
      current = null
    }
  }
  if (!current || typeof current !== 'string' || current === 'default') return null
  const meta = await probe.readText(join(dockerConfig, 'contexts', 'meta', contextDir(current), 'meta.json'))
  if (!meta) return null
  try {
    const host = (JSON.parse(meta) as { Endpoints?: { docker?: { Host?: unknown } } }).Endpoints?.docker?.Host
    return typeof host === 'string' && host ? host : null
  } catch {
    return null
  }
}

/** Os lugares padrão de cada runtime, na ordem em que valem. */
export function defaultHosts(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv): string[] {
  const { join } = pathOf(platform)
  if (platform === 'win32') return ['npipe:////./pipe/docker_engine', 'npipe:////./pipe/dockerDesktopLinuxEngine']
  const unix = (p: string) => `unix://${p}`
  if (platform === 'darwin') {
    return [
      unix('/var/run/docker.sock'),
      unix(join(home, '.docker', 'run', 'docker.sock')),
      unix(join(home, '.rd', 'docker.sock')),
      unix(join(home, '.orbstack', 'run', 'docker.sock')),
      unix(join(home, '.colima', 'default', 'docker.sock'))
    ]
  }
  return [
    unix('/var/run/docker.sock'),
    unix(join(home, '.docker', 'desktop', 'docker.sock')),
    unix(join(home, '.rd', 'docker.sock')),
    ...(env['XDG_RUNTIME_DIR'] ? [unix(join(env['XDG_RUNTIME_DIR'], 'docker.sock'))] : [])
  ]
}

function runtimeName(host: string, info: { OperatingSystem?: unknown; Name?: unknown }): string {
  const os = String(info.OperatingSystem ?? '')
  const name = String(info.Name ?? '')
  if (/docker desktop/i.test(os)) return 'Docker Desktop' // i18n-ignore: nome do produto
  if (/rancher/i.test(os) || /rancher/i.test(name) || host.includes('/.rd/')) return 'Rancher Desktop' // i18n-ignore: nome do produto
  if (/orbstack/i.test(os) || host.includes('/.orbstack/')) return 'OrbStack' // i18n-ignore: nome do produto
  if (/colima/i.test(name) || host.includes('/.colima/')) return 'Colima' // i18n-ignore: nome do produto
  return 'Docker Engine' // i18n-ignore: nome do produto
}

async function probeHost(probe: RuntimeProbe, host: string, source: RuntimeInfo['source']): Promise<RuntimeInfo | null> {
  const ping = await probe.get(host, '/_ping')
  if (!ping || ping.status !== 200) return null
  const parse = (r: { body: string } | null): Record<string, unknown> => {
    try {
      return r ? (JSON.parse(r.body) as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  const [version, info] = [parse(await probe.get(host, '/version')), parse(await probe.get(host, '/info'))]
  return {
    name: runtimeName(host, info),
    host,
    source,
    version: String(version['Version'] ?? ''),
    os: String(info['OperatingSystem'] ?? version['Os'] ?? ''),
    arch: String(version['Arch'] ?? info['Architecture'] ?? ''),
    ...(typeof info['NCPU'] === 'number' && { cpus: info['NCPU'] }),
    ...(typeof info['MemTotal'] === 'number' && { memoryBytes: info['MemTotal'] })
  }
}

/** Os apps instalados (para dizer "abra o Docker Desktop" em vez de "instale"), e o motor do Rancher Desktop. */
async function installedApps(probe: RuntimeProbe): Promise<InstalledApp[]> {
  const { platform, home, env } = probe
  const { join } = pathOf(platform)
  const local = env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local')
  const roaming = env['APPDATA'] ?? join(home, 'AppData', 'Roaming')
  const programs = env['ProgramFiles'] ?? 'C:\\Program Files'
  const docker =
    platform === 'win32'
      ? [join(programs, 'Docker', 'Docker', 'Docker Desktop.exe')]
      : platform === 'darwin'
        ? ['/Applications/Docker.app', join(home, 'Applications', 'Docker.app')]
        : ['/opt/docker-desktop']
  const rancher =
    platform === 'win32'
      ? [join(local, 'Programs', 'Rancher Desktop', 'Rancher Desktop.exe'), join(programs, 'Rancher Desktop', 'Rancher Desktop.exe')]
      : platform === 'darwin'
        ? ['/Applications/Rancher Desktop.app', join(home, 'Applications', 'Rancher Desktop.app')]
        : ['/opt/rancher-desktop', '/usr/bin/rancher-desktop']
  const settings =
    platform === 'win32'
      ? [join(roaming, 'rancher-desktop', 'settings.json'), join(local, 'rancher-desktop', 'settings.json')]
      : platform === 'darwin'
        ? [join(home, 'Library', 'Preferences', 'rancher-desktop', 'settings.json'), join(home, 'Library', 'Application Support', 'rancher-desktop', 'settings.json')]
        : [join(env['XDG_CONFIG_HOME'] ?? join(home, '.config'), 'rancher-desktop', 'settings.json')]
  const any = async (paths: string[]) => (await Promise.all(paths.map((p) => probe.exists(p)))).some(Boolean)
  const out: InstalledApp[] = []
  if (await any(docker)) out.push({ name: 'Docker Desktop' })
  if (await any(rancher)) {
    let engine: InstalledApp['engine']
    for (const file of settings) {
      const text = await probe.readText(file)
      if (!text) continue
      try {
        const name = (JSON.parse(text) as { containerEngine?: { name?: unknown } }).containerEngine?.name
        if (name === 'moby' || name === 'containerd') engine = name
      } catch {
        /* preferências ilegíveis: o motor fica desconhecido */
      }
      break
    }
    out.push({ name: 'Rancher Desktop', ...(engine && { engine }) })
  }
  return out
}

/** Onde o `docker` costuma estar: o PATH (que o app aberto pelo Finder não tem inteiro) e as pastas de cada runtime. */
export function cliCandidates(platform: NodeJS.Platform, home: string, env: NodeJS.ProcessEnv): string[] {
  const { join, delimiter } = pathOf(platform)
  const exe = platform === 'win32' ? 'docker.exe' : 'docker'
  const path = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean)
  const extra =
    platform === 'win32'
      ? [
          join(env['ProgramFiles'] ?? 'C:\\Program Files', 'Docker', 'Docker', 'resources', 'bin'),
          join(home, '.rd', 'bin'),
          join(env['LOCALAPPDATA'] ?? join(home, 'AppData', 'Local'), 'Programs', 'Rancher Desktop', 'resources', 'resources', 'win32', 'bin')
        ]
      : platform === 'darwin'
        ? ['/usr/local/bin', '/opt/homebrew/bin', '/Applications/Docker.app/Contents/Resources/bin', join(home, '.rd', 'bin'), join(home, '.orbstack', 'bin')]
        : ['/usr/bin', '/usr/local/bin', join(home, '.rd', 'bin'), join(home, 'bin')]
  return [...new Set([...path, ...extra])].map((dir) => join(dir, exe))
}

/** O ambiente com que o `docker` fala com o runtime achado (o DOCKER_HOST dele, sem o contexto). */
export function dockerEnv(env: NodeJS.ProcessEnv, host: string): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env, DOCKER_HOST: host }
  delete out['DOCKER_CONTEXT']
  return out
}

export async function detectRuntime(probe: RuntimeProbe): Promise<RuntimeReport> {
  const candidates: { host: string; source: RuntimeInfo['source'] }[] = []
  const fromEnv = probe.env['DOCKER_HOST']
  if (fromEnv) candidates.push({ host: fromEnv, source: 'DOCKER_HOST' })
  const fromContext = fromEnv ? null : await contextHost(probe)
  if (fromContext) candidates.push({ host: fromContext, source: 'context' })
  for (const host of defaultHosts(probe.platform, probe.home, probe.env)) {
    if (!candidates.some((c) => c.host === host)) candidates.push({ host, source: 'default' })
  }
  let runtime: RuntimeInfo | null = null
  for (const c of candidates) {
    runtime = await probeHost(probe, c.host, c.source)
    if (runtime) break
  }
  const installed = await installedApps(probe)
  if (!runtime) {
    const rancher = installed.find((a) => a.name === 'Rancher Desktop')
    if (rancher?.engine === 'containerd') {
      return {
        runtime,
        cli: null,
        installed,
        problem: {
          code: 'containerd',
          message: t('O Rancher Desktop está no modo containerd, que não tem a API do Docker.'),
          hint: t('Troque para dockerd (moby) em Preferences → Container Engine, ou rode: rdctl set --container-engine.name=moby')
        }
      }
    }
    if (installed.length) {
      return {
        runtime,
        cli: null,
        installed,
        problem: {
          code: 'stopped',
          message: t('{apps} está instalado, mas não respondeu.', { apps: installed.map((a) => a.name).join(t(' e ')) }),
          hint: t('Abra o app, espere o motor ficar pronto e verifique de novo.')
        }
      }
    }
    return { runtime, cli: null, installed, problem: { code: 'no-runtime', message: t('Nenhum runtime de contêineres com a API do Docker nesta máquina.') } }
  }
  const env = dockerEnv(probe.env, runtime.host)
  for (const path of cliCandidates(probe.platform, probe.home, probe.env)) {
    if (!(await probe.exists(path))) continue
    if ((await probe.run(path, ['version', '--format', '{{.Client.Version}}'], env)) === null) continue
    const compose = (await probe.run(path, ['compose', 'version', '--short'], env))?.trim() || null
    if (!compose) {
      return {
        runtime,
        cli: { path, compose: null },
        installed,
        problem: { code: 'no-compose', message: t('O docker desta máquina não tem o compose.'), hint: t('Instale o plugin docker compose (o Docker Desktop e o Rancher Desktop já trazem).') }
      }
    }
    return { runtime, cli: { path, compose }, installed, problem: null }
  }
  return {
    runtime,
    cli: null,
    installed,
    problem: { code: 'no-cli', message: t('O {name} respondeu, mas o programa docker não foi achado.', { name: runtime.name }), hint: t('Ponha o docker no PATH e verifique de novo.') }
  }
}

/** Um GET na API do Docker por socket unix, named pipe ou tcp (sem TLS), com teto de tempo. */
export function dockerGet(host: string, path: string, timeoutMs = 2000): Promise<{ status: number; body: string } | null> {
  let target: { socketPath: string } | { host: string; port: number }
  if (host.startsWith('unix://')) target = { socketPath: host.slice('unix://'.length) }
  else if (host.startsWith('npipe://')) target = { socketPath: host.slice('npipe://'.length).replace(/\//g, '\\') }
  else if (host.startsWith('tcp://')) {
    const u = new URL(host.replace(/^tcp:/, 'http:'))
    target = { host: u.hostname, port: Number(u.port || 2375) }
  } else return Promise.resolve(null)
  return new Promise((resolve) => {
    const req = request({ ...target, path, method: 'GET', timeout: timeoutMs, headers: { host: 'docker' } }, (res) => {
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (c: Buffer) => {
        size += c.length
        if (size <= 1024 * 1024) chunks.push(c)
      })
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
      res.on('error', () => resolve(null))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
    req.end()
  })
}
