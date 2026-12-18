import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Relay, parseQuickTunnel, readRelayOptions, relaySecrets, RELAY_PORT, RELAY_TUNNEL_CONTAINER, writeRelayOptions, type RelayDeps } from '../src/main/containers/relay'
import type { RuntimeReport } from '../src/main/containers/runtime'
import { McpPairing } from '../src/main/mcp/pairing'

const REPORT: RuntimeReport = {
  runtime: { name: 'Docker Desktop', host: 'npipe:////./pipe/docker_engine', source: 'default', version: '28.0.0', os: 'Docker Desktop', arch: 'x86_64' },
  cli: { path: 'docker', compose: '2.30.0' },
  installed: [],
  problem: null
}

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'vvpost-relay-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

interface Fake {
  calls: { args: string[]; env: NodeJS.ProcessEnv }[]
  listens: { port: number; token: string; trustHost: (host: string) => boolean }[]
  closed: number
  busy: Set<number>
  containers: Map<string, string>
}

function fakeDeps(overrides: Partial<RelayDeps> = {}, opts: { devtunnel?: boolean; legacy?: boolean } = {}): { deps: RelayDeps; fake: Fake; pairing: McpPairing } {
  const fake: Fake = { calls: [], listens: [], closed: 0, busy: new Set(), containers: new Map() }
  if (opts.legacy) {
    // O hub do plugin vvpost-vvbuilder-relay de antes, com restart: segura a porta 8190 até sair.
    fake.containers.set('vvbuilder-local-relay-hub', 'true x')
    fake.containers.set('vvbuilder-local-relay-tunnel', 'true x')
    fake.busy.add(RELAY_PORT)
  }
  const pairing = new McpPairing()
  const deps: RelayDeps = {
    userDataDir: dir,
    env: {},
    platform: 'win32',
    pairing,
    detect: async () => REPORT,
    listen: async (options) => {
      fake.listens.push(options)
      return { close: async () => void fake.closed++ }
    },
    exec: async (_file, args, env) => {
      fake.calls.push({ args, env })
      if (args[0] === 'ps') return { code: 0, stdout: [...fake.containers.keys()].join('\n') + '\n' }
      if (args[0] === 'inspect') {
        const name = args[args.length - 1]!
        return fake.containers.has(name) ? { code: 0, stdout: fake.containers.get(name)! } : { code: 1, stdout: '' }
      }
      if (args[0] === 'rm') {
        fake.containers.delete(args[2]!)
        if (args[2] === 'vvbuilder-local-relay-hub') fake.busy.delete(RELAY_PORT)
        return { code: 0, stdout: '' }
      }
      if (args[0] === 'run') {
        fake.containers.set(args[args.indexOf('--name') + 1]!, 'true running')
        return { code: 0, stdout: 'abc\n' }
      }
      return { code: 0, stdout: '' }
    },
    portFree: async (port) => !fake.busy.has(port),
    get: async (_port, path) => (path === '/quicktunnel' ? { status: 200, body: JSON.stringify({ hostname: 'blue-cat-1.trycloudflare.com' }) } : null),
    devtunnel: async () => (opts.devtunnel ? { url: 'https://vvpost-relay-abc-8190.brs.devtunnels.ms/', persistent: true, close: async () => undefined } : null),
    sleep: async () => undefined,
    ...overrides
  }
  return { deps, fake, pairing }
}

describe('relay (o MCP do VVPost pelo túnel)', () => {
  it('lê o quick tunnel só do trycloudflare', () => {
    expect(parseQuickTunnel('{"hostname":"Blue-Cat-1.trycloudflare.com"}')).toBe('blue-cat-1.trycloudflare.com')
    expect(parseQuickTunnel('{"hostname":"evil.example.com"}')).toBeNull()
    expect(parseQuickTunnel('{"hostname":""}')).toBeNull()
    expect(parseQuickTunnel('nada')).toBeNull()
  })

  it('guarda o token uma vez, só para a pessoa (0600), tira a senha e o token de administração antigos e leva a pasta gpt-relay para relay', async () => {
    const legacy = join(dir, 'gpt-relay', 'secrets.json')
    const file = join(dir, 'relay', 'secrets.json')
    await mkdir(join(dir, 'gpt-relay'), { recursive: true })
    const old = 'a'.repeat(48)
    await writeFile(legacy, JSON.stringify({ passphrase: 'abcd-efgh-jkmn', token: old, admin: 'b'.repeat(48) }))
    const a = await relaySecrets(dir)
    const b = await relaySecrets(dir)
    expect(b).toEqual(a)
    expect(a).toEqual({ token: old })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ token: old })
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  it('liga o MCP em 127.0.0.1:8190 com o token no caminho e cai no Cloudflare sem devtunnel com login (sem VVBuilder, sem plugin)', async () => {
    const { deps, fake } = fakeDeps()
    const relay = new Relay(deps)
    const state = await relay.up()
    expect(state.error).toBeUndefined()
    expect(state.status).toBe('ready')
    expect(relay.active()).toBe(true)
    const { token } = await relaySecrets(dir)
    expect(fake.listens).toHaveLength(1)
    expect(fake.listens[0]).toMatchObject({ port: RELAY_PORT, token })
    expect(state.port).toBe(RELAY_PORT)
    expect(state.tunnel).toBe('cloudflare')
    expect(state.url).toBe(`https://blue-cat-1.trycloudflare.com/${token}/mcp`)
    // O ouvinte aceita o host do túnel, e só ele.
    expect(fake.listens[0]!.trustHost('blue-cat-1.trycloudflare.com')).toBe(true)
    expect(fake.listens[0]!.trustHost('evil.example.com')).toBe(false)
    const run = fake.calls.find((c) => c.args[0] === 'run')!
    // Fora do Docker Engine do Linux: o contêiner chega ao ouvinte pelo host.docker.internal, com o Host local.
    expect(run.args).toEqual(
      expect.arrayContaining(['--name', RELAY_TUNNEL_CONTAINER, '--add-host', 'host.docker.internal:host-gateway', 'cloudflare/cloudflared:latest', '--url', 'http://host.docker.internal:8190', '--http-host-header', '127.0.0.1:8190'])
    )
    expect(run.args.join(' ')).not.toContain(token)
    expect(state.lines.join('\n')).not.toContain(token)
  })

  it('no Docker Engine do Linux, o cloudflared usa a rede do host', async () => {
    const { deps, fake } = fakeDeps({ platform: 'linux', detect: async () => ({ ...REPORT, runtime: { ...REPORT.runtime!, name: 'Docker Engine', host: 'unix:///var/run/docker.sock' } }) })
    expect((await new Relay(deps).up()).status).toBe('ready')
    const run = fake.calls.find((c) => c.args[0] === 'run')!
    expect(run.args).toEqual(expect.arrayContaining(['--network', 'host', '--url', 'http://127.0.0.1:8190']))
    expect(run.args).not.toContain('--add-host')
  })

  it('reaberto, o VVPost reaproveita o cloudflared que ficou no ar (o mesmo endereço); fechar não o tira, outro destino o recria', async () => {
    const { deps, fake } = fakeDeps()
    // O contêiner de uma sessão anterior: rodando, para o mesmo destino, com a porta das métricas no rótulo.
    fake.containers.set(RELAY_TUNNEL_CONTAINER, 'true http://host.docker.internal:8190 20241')
    const relay = new Relay(deps)
    const state = await relay.up()
    expect(state.status).toBe('ready')
    expect(state.url).toMatch(/^https:\/\/blue-cat-1\.trycloudflare\.com\/[^/]+\/mcp$/)
    expect(fake.calls.some((c) => c.args[0] === 'run')).toBe(false)
    await relay.close()
    expect(fake.containers.has(RELAY_TUNNEL_CONTAINER)).toBe(true)

    const other = fakeDeps()
    other.fake.containers.set(RELAY_TUNNEL_CONTAINER, 'true http://127.0.0.1:8190 20241')
    expect((await new Relay(other.deps).up()).status).toBe('ready')
    expect(other.fake.calls.some((c) => c.args[0] === 'rm' && c.args[2] === RELAY_TUNNEL_CONTAINER)).toBe(true)
    expect(other.fake.calls.some((c) => c.args[0] === 'run')).toBe(true)
  })

  it('usa o Dev Tunnels quando ele tem login, sem Docker', async () => {
    const { deps, fake } = fakeDeps({ detect: async () => ({ runtime: null, cli: null, installed: [], problem: { code: 'no-runtime', message: 'Nenhum Docker.' } }) }, { devtunnel: true })
    const state = await new Relay(deps).up()
    expect(state.status).toBe('ready')
    const { token } = await relaySecrets(dir)
    expect(state.tunnel).toBe('devtunnel')
    expect(state.persistent).toBe(true)
    expect(state.url).toBe(`https://vvpost-relay-abc-8190.brs.devtunnels.ms/${token}/mcp`)
    expect(fake.listens[0]!.trustHost('vvpost-relay-abc-8190.brs.devtunnels.ms')).toBe(true)
    expect(fake.calls.some((c) => c.args[0] === 'run')).toBe(false)
  })

  it('--relay=devtunnel sem login explica em vez de cair no Cloudflare, e fecha o ouvinte', async () => {
    const { deps, fake } = fakeDeps()
    const state = await new Relay(deps).up({ tunnel: 'devtunnel' })
    expect(state.status).toBe('error')
    expect(state.error).toMatch(/devtunnel/)
    expect(fake.closed).toBe(1)
    expect(state.port).toBeNull()
  })

  it('sem devtunnel e sem Docker, diz o que falta', async () => {
    const { deps } = fakeDeps({ detect: async () => ({ runtime: null, cli: null, installed: [], problem: { code: 'no-runtime', message: 'Nenhum Docker.', hint: 'Instale o Rancher Desktop.' } }) })
    const state = await new Relay(deps).up()
    expect(state.status).toBe('error')
    expect(state.error).toBe('Nenhum Docker. Instale o Rancher Desktop.')
  })

  it('tira o hub em Docker de antes, que segurava a porta 8190', async () => {
    const { deps, fake } = fakeDeps({}, { legacy: true })
    const state = await new Relay(deps).up()
    expect(state.status).toBe('ready')
    expect(fake.listens[0]!.port).toBe(RELAY_PORT)
    expect(fake.calls.filter((c) => c.args[0] === 'rm').map((c) => c.args[2])).toEqual(expect.arrayContaining(['vvbuilder-local-relay-hub', 'vvbuilder-local-relay-tunnel']))
    expect(fake.containers.has(RELAY_TUNNEL_CONTAINER)).toBe(true)
  })

  it('a porta 8190 ocupada por outro programa: usa a seguinte e avisa', async () => {
    const { deps, fake } = fakeDeps()
    fake.busy.add(RELAY_PORT)
    const state = await new Relay(deps).up()
    expect(state.status).toBe('ready')
    expect(state.port).toBe(RELAY_PORT + 1)
    expect(state.lines.join('\n')).toMatch(/ocupada/)
  })

  it('mostra o pedido do chat e aprova ou recusa pelo código (o pareamento do MCP)', async () => {
    const { deps, pairing } = fakeDeps()
    const relay = new Relay(deps)
    await relay.up()
    expect(await relay.poll()).toBeNull()
    const asked = pairing.request()
    if ('refused' in asked) throw new Error('recusado')
    expect(await relay.poll()).toEqual({ code: asked.code, expiresInS: 300 })
    expect((await relay.status()).pairing?.code).toBe(asked.code)
    await expect(relay.decide('ZZ-00', true)).rejects.toThrow(/não está mais esperando/)
    const state = await relay.decide(asked.code, true)
    expect(state.pairing).toBeNull()
    expect(state.unlockedForS).toBe(1800)
  })

  it('o aviso fica sabendo do pedido novo na hora (onChange)', async () => {
    const seen: (string | null)[] = []
    const { deps, pairing } = fakeDeps({ onChange: (s) => seen.push(s.pairing?.code ?? null) })
    await new Relay(deps).up()
    const asked = pairing.request() as { code: string }
    expect(seen.at(-1)).toBe(asked.code)
  })

  it('down fecha o ouvinte, tira o contêiner do Cloudflare e trava de novo', async () => {
    const { deps, fake, pairing } = fakeDeps()
    const relay = new Relay(deps)
    await relay.up()
    const asked = pairing.request() as { code: string }
    pairing.decide(asked.code, true)
    expect(pairing.unlocked()).toBe(true)
    const state = await relay.down()
    expect(state.status).toBe('off')
    expect(state.url).toBeNull()
    expect(fake.closed).toBe(1)
    expect(fake.containers.has(RELAY_TUNNEL_CONTAINER)).toBe(false)
    expect(pairing.unlocked()).toBe(false)
    expect(state.unlockedForS).toBe(0)
    expect(relay.active()).toBe(false)
  })

  it('relisten religa o ouvinte na mesma porta (outra raiz do workspace), sem mexer no túnel', async () => {
    const { deps, fake } = fakeDeps({}, { devtunnel: true })
    const relay = new Relay(deps)
    await relay.up()
    await relay.relisten()
    expect(fake.listens.map((l) => l.port)).toEqual([RELAY_PORT, RELAY_PORT])
    expect(fake.closed).toBe(1)
    expect(fake.listens[1]!.trustHost('vvpost-relay-abc-8190.brs.devtunnels.ms')).toBe(true)
  })

  it('trocar endereço: token novo no caminho, o ouvinte religa com ele, o acesso trava e o token antigo some dos logs', async () => {
    const { deps, fake, pairing } = fakeDeps({}, { devtunnel: true })
    const relay = new Relay(deps)
    await relay.up()
    const old = (await relaySecrets(dir)).token
    const asked = pairing.request() as { code: string }
    pairing.decide(asked.code, true)
    const state = await relay.rotate()
    const { token } = await relaySecrets(dir)
    expect(token).not.toBe(old)
    expect(state.url).toBe(`https://vvpost-relay-abc-8190.brs.devtunnels.ms/${token}/mcp`)
    expect(fake.listens.map((l) => l.token)).toEqual([old, token])
    expect(fake.listens[1]!.port).toBe(RELAY_PORT)
    expect(pairing.unlocked()).toBe(false)
    expect(state.lines.join('\n')).not.toContain(old)
    expect(state.lines.join('\n')).not.toContain(token)
    if (process.platform !== 'win32') expect((await stat(join(dir, 'relay', 'secrets.json'))).mode & 0o777).toBe(0o600)
  })

  it('trocar endereço com o túnel desligado só troca o token', async () => {
    const { deps, fake } = fakeDeps()
    const old = (await relaySecrets(dir)).token
    const state = await new Relay(deps).rotate()
    expect((await relaySecrets(dir)).token).not.toBe(old)
    expect(state.url).toBeNull()
    expect(fake.listens).toEqual([])
  })

  it('ligar ao abrir fica em relay/options.json, desligado por padrão', async () => {
    expect(await readRelayOptions(dir)).toEqual({ autoStart: false, tunnel: 'auto' })
    expect(await writeRelayOptions(dir, { autoStart: true })).toEqual({ autoStart: true, tunnel: 'auto' })
    expect(await readRelayOptions(dir)).toEqual({ autoStart: true, tunnel: 'auto' })
    expect(JSON.parse(await readFile(join(dir, 'relay', 'options.json'), 'utf8'))).toEqual({ autoStart: true, tunnel: 'auto' })
  })

  it('o túnel escolhido na tela do MCP fica guardado; um valor desconhecido volta ao automático', async () => {
    expect(await writeRelayOptions(dir, { tunnel: 'cloudflare' })).toEqual({ autoStart: false, tunnel: 'cloudflare' })
    expect((await readRelayOptions(dir)).tunnel).toBe('cloudflare')
    await writeFile(join(dir, 'relay', 'options.json'), JSON.stringify({ autoStart: true, tunnel: 'ngrok' }))
    expect(await readRelayOptions(dir)).toEqual({ autoStart: true, tunnel: 'auto' })
  })
})
