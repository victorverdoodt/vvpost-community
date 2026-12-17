import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginPageContainers } from '@vvpost/schemas'
import { Relay, parsePairing, parseQuickTunnel, relaySecrets, RELAY_KIT, RELAY_PLUGIN, type RelayDeps } from '../src/main/containers/relay'
import type { RuntimeReport } from '../src/main/containers/runtime'
import type { ContainerKits, ContainerStatus } from '../src/main/containers/setup'

const SPEC: PluginPageContainers = {
  project: 'vvbuilder-local',
  compose: 'setup/compose.yml',
  images: ['ghcr.io/victorverdoodt/vvbuilder-worker:v0.32.0'],
  port: { variable: 'VVBUILDER_PORT', default: 8090 },
  kits: { base: 'ghcr.io/victorverdoodt/vvbuilder-worker:v0.32.0' }
}

const REPORT: RuntimeReport = {
  runtime: { name: 'Docker Desktop', host: 'npipe:////./pipe/docker_engine', source: 'default', version: '28.0.0', os: 'Docker Desktop', arch: 'x86_64' },
  cli: { path: 'docker', compose: '2.30.0' },
  installed: [],
  problem: null
}

let dir: string
let pluginDir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vvpost-relay-'))
  pluginDir = join(dir, 'plugin')
  await mkdir(join(pluginDir, 'hub'), { recursive: true })
  await writeFile(join(pluginDir, 'hub', 'Dockerfile'), 'FROM python:3.12-slim\n')
  await writeFile(join(pluginDir, 'hub', 'hub.py'), 'print(1)\n')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

interface Fake {
  calls: { args: string[]; env: NodeJS.ProcessEnv }[]
  ups: number
  chosen: string[]
  built: string[]
  connected: string[]
}

interface FakeHub {
  pedido: { codigo: string; expira_em_s: number } | null
  liberado: number
  auth: string[]
}

function fakeDeps(overrides: Partial<RelayDeps> = {}, opts: { running?: boolean; devtunnel?: boolean } = {}): { deps: RelayDeps; fake: Fake; hub: FakeHub } {
  const fake: Fake = { calls: [], ups: 0, chosen: [], built: opts.running ? [RELAY_KIT] : [], connected: [] }
  const hub: FakeHub = { pedido: null, liberado: 0, auth: [] }
  if (opts.running) fake.chosen = [RELAY_KIT]
  const containers = new Set<string>()
  const kits = (): ContainerKits => ({ base: SPEC.kits!.base, source: null, available: [], chosen: [...fake.chosen], image: null, built: [...fake.built], problems: [] })
  const status = (): ContainerStatus => ({
    project: 'vvbuilder-local',
    configured: true,
    port: 8090,
    url: 'http://127.0.0.1:8090',
    services: fake.ups || opts.running ? [{ name: 'worker', state: 'running' } as ContainerStatus['services'][number]] : [],
    op: null,
    login: null,
    kitImage: null
  })
  const deps: RelayDeps = {
    userDataDir: dir,
    env: {},
    detect: async () => REPORT,
    setup: {
      name: () => 'vvbuilder-local',
      status: async () => status(),
      up: async () => {
        fake.ups++
        fake.built = [...fake.chosen]
        return status()
      },
      settle: async () => null,
      kits: async () => kits(),
      kitsChoose: async (_spec, ids) => {
        fake.chosen = ids
        return kits()
      }
    },
    page: async () => ({ spec: SPEC, compose: async () => 'name: vvbuilder-local\n', kits: [{ pluginId: RELAY_PLUGIN, pluginName: 'Relay', root: pluginDir }] }),
    connect: async (url) => {
      fake.connected.push(url)
      return { created: true, baseUrl: url }
    },
    exec: async (_file, args, env) => {
      fake.calls.push({ args, env })
      if (args[0] === 'network') return { code: 0, stdout: 'vvbuilder-local_default\n' }
      if (args[0] === 'image') return { code: 1, stdout: '' }
      if (args[0] === 'inspect') return containers.has(args[args.length - 1]!) ? { code: 0, stdout: 'true x' } : { code: 1, stdout: '' }
      if (args[0] === 'run') {
        containers.add(args[args.indexOf('--name') + 1]!)
        return { code: 0, stdout: 'abc\n' }
      }
      if (args[0] === 'port' && containers.has(args[1]!)) return { code: 0, stdout: args[2] === '8082/tcp' ? '127.0.0.1:8191\n' : '127.0.0.1:8190\n' }
      return { code: 0, stdout: '' }
    },
    portFree: async () => true,
    get: async (port, path, options) => {
      if (path === '/admin/pareamento') {
        if (port !== 8191) return null
        const auth = options?.headers?.['authorization'] ?? ''
        hub.auth.push(auth)
        const { admin } = await relaySecrets(dir)
        if (auth !== `Bearer ${admin}`) return { status: 401, body: '' }
        if (options?.method === 'POST') {
          const corpo = JSON.parse(options.body ?? '{}') as { codigo?: string; aprovar?: boolean }
          if (!hub.pedido || corpo.codigo !== hub.pedido.codigo) return { status: 409, body: '{}' }
          hub.pedido = null
          if (corpo.aprovar) hub.liberado = 1800
        }
        return { status: 200, body: JSON.stringify({ pedido: hub.pedido, liberado_por_s: hub.liberado }) }
      }
      if (path === '/mcp') return { status: 401, body: '' }
      if (path === '/quicktunnel') return { status: 200, body: JSON.stringify({ hostname: 'blue-cat-1.trycloudflare.com' }) }
      return null
    },
    devtunnel: async () => (opts.devtunnel ? { url: 'https://vvpost-relay-abc-8190.brs.devtunnels.ms/', persistent: true, close: async () => undefined } : null),
    sleep: async () => undefined,
    ...overrides
  }
  return { deps, fake, hub }
}

describe('relay', () => {
  it('lê o pedido de pareamento do hub e o quick tunnel só do trycloudflare', () => {
    expect(parsePairing('{"pedido":{"codigo":"K7-42","expira_em_s":299.6},"liberado_por_s":0}')).toEqual({ pairing: { code: 'K7-42', expiresInS: 300 }, unlockedForS: 0 })
    expect(parsePairing('{"pedido":null,"liberado_por_s":1800}')).toEqual({ pairing: null, unlockedForS: 1800 })
    expect(parsePairing('{"pedido":{"codigo":"<b>oi</b>"}}')!.pairing).toBeNull()
    expect(parsePairing('nada')).toBeNull()
    expect(parseQuickTunnel('{"hostname":"Blue-Cat-1.trycloudflare.com"}')).toBe('blue-cat-1.trycloudflare.com')
    expect(parseQuickTunnel('{"hostname":"evil.example.com"}')).toBeNull()
    expect(parseQuickTunnel('{"hostname":""}')).toBeNull()
  })

  it('guarda os dois tokens uma vez, só para a pessoa (0600), tira a senha antiga e leva a pasta gpt-relay para relay', async () => {
    const legacy = join(dir, 'gpt-relay', 'secrets.json')
    const file = join(dir, 'relay', 'secrets.json')
    await mkdir(join(dir, 'gpt-relay'), { recursive: true })
    const old = 'a'.repeat(48)
    await writeFile(legacy, JSON.stringify({ passphrase: 'abcd-efgh-jkmn', token: old }))
    const a = await relaySecrets(dir)
    const b = await relaySecrets(dir)
    expect(b).toEqual(a)
    expect(a.token).toBe(old)
    expect(a.admin).toMatch(/^[a-f0-9]{48}$/)
    expect(a.admin).not.toBe(a.token)
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(a)
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it('sobe tudo e cai no Cloudflare sem devtunnel com login', async () => {
    const { deps, fake } = fakeDeps()
    const relay = new Relay(deps)
    const state = await relay.up()
    expect(state.error).toBeUndefined()
    expect(state.status).toBe('ready')
    expect(fake.chosen).toContain(RELAY_KIT)
    expect(fake.ups).toBe(1)
    expect(fake.connected).toEqual(['http://127.0.0.1:8090'])
    const { token, admin } = await relaySecrets(dir)
    expect(state.tunnel).toBe('cloudflare')
    expect(state.url).toBe(`https://blue-cat-1.trycloudflare.com/${token}/mcp`)
    expect(state.pairing).toBeNull()
    expect(state.hubLocal).toBe(`http://127.0.0.1:8190/${token}/mcp`)
    const hub = fake.calls.find((c) => c.args[0] === 'run' && c.args.includes('vvbuilder-local-relay-hub'))!
    // O hub entra na rede do Compose com o nome que o relay procura; saem para a máquina (só 127.0.0.1) a porta pública
    // (a do túnel) e a de administração (a do VVPost, fora do túnel).
    expect(hub.args).toEqual(expect.arrayContaining(['--network', 'vvbuilder-local_default', '--network-alias', 'astra-hub', '-p', '127.0.0.1:8190:8081', '-p', '127.0.0.1:8191:8082', '-e', 'RELAY_ADMIN_PORT=8082']))
    // Os segredos vão pelo ambiente, nunca na linha de comando nem no log.
    expect(hub.args.join(' ')).not.toContain(token)
    expect(hub.args.join(' ')).not.toContain(admin)
    expect(hub.args).not.toContain('RELAY_PASSPHRASE')
    expect(hub.env['RELAY_MCP_TOKEN']).toBe(token)
    expect(hub.env['RELAY_ADMIN_TOKEN']).toBe(admin)
    expect(state.lines.join('\n')).not.toContain(token)
    const tunnel = fake.calls.find((c) => c.args[0] === 'run' && c.args.includes('vvbuilder-local-relay-tunnel'))!
    expect(tunnel.args).toEqual(expect.arrayContaining(['cloudflare/cloudflared:latest', 'tunnel', '--url', 'http://astra-hub:8081']))
  })

  it('usa o Dev Tunnels quando ele tem login, e não sobe de novo o VVBuilder que já está no ar com o kit', async () => {
    const { deps, fake } = fakeDeps({}, { running: true, devtunnel: true })
    const state = await new Relay(deps).up()
    expect(state.status).toBe('ready')
    expect(fake.ups).toBe(0)
    const { token } = await relaySecrets(dir)
    expect(state.tunnel).toBe('devtunnel')
    expect(state.persistent).toBe(true)
    expect(state.url).toBe(`https://vvpost-relay-abc-8190.brs.devtunnels.ms/${token}/mcp`)
    expect(fake.calls.some((c) => c.args.includes('cloudflare/cloudflared:latest'))).toBe(false)
  })

  it('--relay=devtunnel sem login explica em vez de cair no Cloudflare', async () => {
    const { deps } = fakeDeps()
    const state = await new Relay(deps).up({ tunnel: 'devtunnel' })
    expect(state.status).toBe('error')
    expect(state.error).toMatch(/devtunnel/)
  })

  it('para no runtime ausente e no plugin do relay que falta', async () => {
    const noRuntime = fakeDeps({ detect: async () => ({ runtime: null, cli: null, installed: [], problem: { code: 'no-runtime', message: 'Nenhum Docker.', hint: 'Instale o Rancher Desktop.' } }) })
    const a = await new Relay(noRuntime.deps).up()
    expect(a.status).toBe('error')
    expect(a.error).toBe('Nenhum Docker. Instale o Rancher Desktop.')
    const noPlugin = fakeDeps({ page: async () => ({ spec: SPEC, compose: async () => '', kits: [] }) })
    const b = await new Relay(noPlugin.deps).up()
    expect(b.status).toBe('error')
    expect(b.error).toContain(RELAY_PLUGIN)
  })

  it('mostra o pedido do chat e aprova ou recusa pelo código, com o token de administração', async () => {
    const { deps, hub } = fakeDeps()
    const relay = new Relay(deps)
    await relay.up()
    expect(await relay.poll()).toBeNull()
    hub.pedido = { codigo: 'K7-42', expira_em_s: 290 }
    expect(await relay.poll()).toEqual({ code: 'K7-42', expiresInS: 290 })
    expect((await relay.status()).pairing).toEqual({ code: 'K7-42', expiresInS: 290 })
    await expect(relay.decide('ZZ-00', true)).rejects.toThrow(/não está mais esperando/)
    const state = await relay.decide('K7-42', true)
    expect(state.pairing).toBeNull()
    expect(state.unlockedForS).toBe(1800)
    const { admin } = await relaySecrets(dir)
    expect(hub.auth.every((a) => a === `Bearer ${admin}`)).toBe(true)
    hub.pedido = { codigo: 'P7-56', expira_em_s: 200 }
    await relay.decide('P7-56', false)
    expect(hub.pedido).toBeNull()
    expect((await relay.status()).unlockedForS).toBe(1800)
  })

  it('depois de reabrir o VVPost, acha o hub que segue no ar pelo docker port', async () => {
    const first = fakeDeps()
    await new Relay(first.deps).up()
    // Outro Relay (o VVPost reaberto), com o mesmo docker: sem Subir, o pedido aparece e a aprovação vale.
    const relay = new Relay(first.deps)
    expect(await relay.poll()).toBeNull()
    first.hub.pedido = { codigo: 'C3-77', expira_em_s: 100 }
    expect(await relay.pairing()).toEqual({ code: 'C3-77', expiresInS: 100 })
    expect((await relay.decide('C3-77', true)).unlockedForS).toBe(1800)
  })

  it('down remove o túnel e o hub', async () => {
    const { deps, fake } = fakeDeps()
    const relay = new Relay(deps)
    await relay.up()
    fake.calls = []
    const state = await relay.down(SPEC)
    expect(state.status).toBe('off')
    expect(fake.calls.filter((c) => c.args[0] === 'rm').map((c) => c.args[2])).toEqual(['vvbuilder-local-relay-tunnel', 'vvbuilder-local-relay-hub'])
  })
})
