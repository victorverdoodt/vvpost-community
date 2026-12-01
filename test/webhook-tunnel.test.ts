import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Flow } from '@vvpost/schemas'
import type { WebhookTunnelState } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { interpolate } from '@vvpost/core/connectors/template'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createHttpDispatcher, type HttpDispatcher } from '@vvpost/core/http/dispatcher'
import { runFlowWith } from '@vvpost/core/run'
import type { WebhookSource } from '@vvpost/core/types'
import { main, type Io } from '../src/main/cli'
import { createAppTunnel } from '../src/main/webhooks/app-tunnel'
import { startWebhookServer, type RunningWebhookServer } from '../src/main/webhooks/server'
import {
  devtunnelAccount,
  devtunnelDownloadUrl,
  devtunnelLogin,
  ensurePersistentTunnel,
  findDevtunnel,
  hostTunnel,
  installDevtunnel,
  looksExecutable,
  managedDevtunnelPath,
  newTunnelId,
  parseDeviceCode,
  parseHostLine,
  parseUserShow,
  TUNNEL_ID,
  workspaceTunnelId,
  type DevtunnelCommand
} from '../src/main/webhooks/tunnel'

const FAKE = resolve(__dirname, 'fixtures/devtunnel/fake-devtunnel.mjs')
/** O devtunnel falso pelo node, sem shell: o mesmo caminho do executável real. */
const fake: DevtunnelCommand = { file: process.execPath, args: [FAKE] }

let root = ''
let dir = ''
let stateFile = ''
let env: NodeJS.ProcessEnv = {}
let server: RunningWebhookServer | null = null
let api: Server
let apiOrigin = ''
const received: string[] = []
let http: HttpDispatcher

const fakeState = () => JSON.parse(readFileSync(stateFile, 'utf8')) as { loggedIn: boolean; tunnels: Record<string, { ports: number[]; anonymous: boolean }>; calls: string[] }
const setFake = (data: Partial<ReturnType<typeof fakeState>>) => writeFileSync(stateFile, JSON.stringify({ loggedIn: false, tunnels: {}, calls: [], ...data }))

function send(url: string, headers: Record<string, string> = {}): Promise<number> {
  return new Promise((done, fail) => {
    const req = request(url, { method: 'POST', headers }, (res) => {
      res.resume()
      res.on('end', () => done(res.statusCode ?? 0))
    })
    req.on('error', fail)
    req.end('{}')
  })
}

beforeAll(async () => {
  api = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      received.push(body)
      res.setHeader('content-type', 'application/json')
      res.end('{"id":"ord_1"}')
    })
  })
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r))
  apiOrigin = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
  http = createHttpDispatcher()
})

afterAll(async () => {
  await http.close()
  await new Promise((r) => api.close(r))
})

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vvpost-tunnel-'))
  dir = join(root, 'ws')
  mkdirSync(join(dir, 'environments'), { recursive: true })
  writeFileSync(join(dir, 'environments/dev.env.json'), JSON.stringify({ id: 'dev', name: 'Dev', variables: { API: { type: 'string', value: apiOrigin } } }))
  stateFile = join(root, 'fake-state.json')
  setFake({})
  env = { ...process.env, FAKE_DEVTUNNEL_STATE: stateFile }
  received.length = 0
})

afterEach(async () => {
  await server?.close()
  server = null
  rmSync(root, { recursive: true, force: true })
})

const startServer = () => startWebhookServer(dir, { port: 0, workspace: () => loadWorkspace(dir) }).then((s) => (server = s))

describe('saída do devtunnel', () => {
  it('lê a URL pública, a de inspeção e o id do host, em qualquer versão do texto', () => {
    expect(
      parseHostLine('Hosting port 4480 at https://abc.brs.devtunnels.ms:4480/, https://abc-4480.brs.devtunnels.ms/ and inspect it at https:/abc-4480-inspect.brs.devtunnels.ms/', 4480)
    ).toEqual({ url: 'https://abc-4480.brs.devtunnels.ms', inspectUrl: 'https://abc-4480-inspect.brs.devtunnels.ms' })
    expect(parseHostLine('Connect via browser: https://x1y2-4480.usw2.devtunnels.ms, https://x1y2.usw2.devtunnels.ms:4480', 4480).url).toBe('https://x1y2-4480.usw2.devtunnels.ms')
    expect(parseHostLine('Inspect network activity: https://x1y2-4480-inspect.usw2.devtunnels.ms', 4480)).toEqual({ inspectUrl: 'https://x1y2-4480-inspect.usw2.devtunnels.ms' })
    expect(parseHostLine('Ready to accept connections for tunnel: abc.brs', 4480)).toEqual({ ready: 'abc.brs' })
    // Outro porto e outro domínio não contam.
    expect(parseHostLine('Hosting port 5000 at https://abc-5000.brs.devtunnels.ms/ https://evil-4480.example.com/', 4480)).toEqual({})
  })

  it('login, código do device login e ids de túnel', () => {
    expect(parseUserShow({ code: 0, output: 'Logged in as ana@example.com using Microsoft.\n' })).toEqual({ loggedIn: true, account: 'ana@example.com', provider: 'Microsoft' })
    expect(parseUserShow({ code: 0, output: 'Not logged in.\n' })).toEqual({ loggedIn: false })
    expect(parseDeviceCode('To sign in, use a web browser to open the page https://microsoft.com/devicelogin and enter the code ABCD1234 to authenticate.')).toEqual({
      url: 'https://microsoft.com/devicelogin',
      code: 'ABCD1234'
    })
    expect(parseDeviceCode('Logged in as ana')).toBeNull()
    expect(TUNNEL_ID.test(newTunnelId())).toBe(true)
    expect(TUNNEL_ID.test('meu-tunel.brs')).toBe(true)
    expect(TUNNEL_ID.test('Tem Espaço')).toBe(false)
    expect(TUNNEL_ID.test('--allow-anonymous')).toBe(false)
  })

  it('download oficial por plataforma, e só aceita um executável de verdade', async () => {
    expect(devtunnelDownloadUrl('win32', 'x64')).toBe('https://aka.ms/TunnelsCliDownload/win-x64')
    expect(devtunnelDownloadUrl('win32', 'arm64')).toBe('https://aka.ms/TunnelsCliDownload/win-x64')
    expect(devtunnelDownloadUrl('darwin', 'arm64')).toBe('https://aka.ms/TunnelsCliDownload/osx-arm64')
    expect(devtunnelDownloadUrl('linux', 'ia32')).toBeNull()
    expect(looksExecutable(Buffer.from('MZ\x90\x00'), 'win32')).toBe(true)
    expect(looksExecutable(Buffer.from('<htm'), 'win32')).toBe(false)

    const userData = join(root, 'user-data')
    const elf = Buffer.alloc(2 * 1024 * 1024)
    Buffer.from([0x7f, 0x45, 0x4c, 0x46]).copy(elf)
    const asked: string[] = []
    const ok = (async (url: string) => (asked.push(url), new Response(elf, { status: 200 }))) as typeof fetch
    const cmd = await installDevtunnel(userData, { fetch: ok, platform: 'linux', arch: 'x64' })
    expect(asked).toEqual(['https://aka.ms/TunnelsCliDownload/linux-x64'])
    expect(cmd.file).toBe(managedDevtunnelPath(userData, 'linux'))
    expect(readFileSync(cmd.file).subarray(0, 4)).toEqual(elf.subarray(0, 4))
    const page = (async () => new Response('<html>erro</html>'.padEnd(2 * 1024 * 1024), { status: 200 })) as typeof fetch
    await expect(installDevtunnel(join(root, 'outro'), { fetch: page, platform: 'linux', arch: 'x64' })).rejects.toThrow(/não trouxe um executável/)
  })

  it('acha o devtunnel pela variável, pelo baixado pelo VVPost e pelo PATH', async () => {
    const bin = join(root, 'bin')
    mkdirSync(bin)
    const exe = join(bin, 'devtunnel')
    writeFileSync(exe, '')
    chmodSync(exe, 0o755)
    expect(await findDevtunnel({ env: { PATH: bin }, platform: 'linux' })).toEqual({ file: exe, args: [] })
    expect(await findDevtunnel({ env: { VVPOST_DEVTUNNEL: exe }, platform: 'linux' })).toEqual({ file: exe, args: [] })
    expect(await findDevtunnel({ env: { VVPOST_DEVTUNNEL: join(bin, 'nao-existe') }, platform: 'linux' })).toBeNull()
    expect(await findDevtunnel({ env: { PATH: join(root, 'vazio') }, platform: 'linux' })).toBeNull()
    // No Windows só o .exe vale (um .cmd precisaria de shell), e o PATH pode vir como Path.
    const winBin = join(root, 'win')
    mkdirSync(winBin)
    writeFileSync(join(winBin, 'devtunnel.cmd'), '')
    expect(await findDevtunnel({ env: { Path: winBin }, platform: 'win32' })).toBeNull()
    writeFileSync(join(winBin, 'devtunnel.exe'), '')
    expect(await findDevtunnel({ env: { Path: winBin }, platform: 'win32' })).toEqual({ file: join(winBin, 'devtunnel.exe'), args: [] })
    const userData = join(root, 'ud')
    mkdirSync(join(userData, 'bin'), { recursive: true })
    writeFileSync(managedDevtunnelPath(userData, 'win32'), '')
    expect((await findDevtunnel({ env: { Path: winBin }, userDataDir: userData, platform: 'win32' }))?.file).toBe(managedDevtunnelPath(userData, 'win32'))
  })

  it('o túnel persistente do workspace é lembrado em userData', async () => {
    const userData = join(root, 'ud')
    const first = await workspaceTunnelId(userData, dir)
    expect(first).toMatch(/^vvpost-[0-9a-f]{12}$/)
    expect(await workspaceTunnelId(userData, dir)).toBe(first)
    expect(await workspaceTunnelId(userData, join(root, 'outro'), false)).toBeNull()
  })
})

describe('devtunnel (CLI falso)', () => {
  it('login por código: o código chega antes do fim e a conta depois', async () => {
    expect(await devtunnelAccount(fake, env)).toEqual({ loggedIn: false })
    const prompts: unknown[] = []
    const account = await devtunnelLogin(fake, { provider: 'github', env, onPrompt: (p) => prompts.push(p) })
    expect(prompts).toEqual([{ url: 'https://github.com/login/device', code: 'FAKE-1234' }])
    expect(account).toMatchObject({ loggedIn: true, account: 'ana', provider: 'GitHub' })
    expect(fakeState().calls).toContain('user login -g -d')
  })

  it('sem login, abrir o túnel pede login', async () => {
    await expect(hostTunnel(fake, { port: 4480, env })).rejects.toMatchObject({ code: 'DEVTUNNEL_LOGIN' })
  })

  it('túnel temporário: anônimo, com a URL do porto e fechado com o processo', async () => {
    setFake({ loggedIn: true })
    const lines: string[] = []
    const tunnel = await hostTunnel(fake, { port: 4480, env, onLine: (l) => lines.push(l) })
    expect(tunnel).toMatchObject({ url: 'https://tmpabc-4480.brs.devtunnels.ms', inspectUrl: 'https://tmpabc-4480-inspect.brs.devtunnels.ms', tunnelId: 'tmpabc.brs', persistent: false })
    expect(fakeState().calls).toContain('host -p 4480 --allow-anonymous --protocol http')
    await tunnel.close()
    // Saiu: com código (SIGINT tratado) ou, no Windows, pelo sinal do kill().
    const exit = await tunnel.exited
    expect(exit.code !== null || exit.signal !== null).toBe(true)
    expect(lines.some((l) => l.startsWith('Ready to accept'))).toBe(true)
  })

  it('túnel persistente: cria o túnel e o porto uma vez só, depois só hospeda', async () => {
    setFake({ loggedIn: true })
    await ensurePersistentTunnel(fake, 'vvpost-abc123', 4480, env)
    await ensurePersistentTunnel(fake, 'vvpost-abc123', 4480, env)
    const calls = fakeState().calls
    expect(calls.filter((c) => c.startsWith('create '))).toEqual(['create vvpost-abc123 --allow-anonymous'])
    expect(calls.filter((c) => c.startsWith('port create'))).toEqual(['port create vvpost-abc123 -p 4480 --protocol http'])
    expect(fakeState().tunnels['vvpost-abc123']).toEqual({ ports: [4480], anonymous: true })
    const tunnel = await hostTunnel(fake, { port: 4480, tunnelId: 'vvpost-abc123', env })
    expect(tunnel).toMatchObject({ url: 'https://vvpost-abc123-4480.brs.devtunnels.ms', tunnelId: 'vvpost-abc123', persistent: true })
    await tunnel.close()
    await expect(ensurePersistentTunnel(fake, '--help', 4480, env)).rejects.toThrow(/id de túnel inválido/)
  })

  it('o devtunnel que sai antes da URL vira erro com a saída', async () => {
    setFake({ loggedIn: true })
    await expect(hostTunnel(fake, { port: 4480, env: { ...env, FAKE_DEVTUNNEL_CRASH: '1' } })).rejects.toThrow(/saiu \(código 1\).*relay connection lost/)
  })
})

describe('servidor de webhooks com túnel', () => {
  it('aceita o host do túnel só enquanto ele está aberto, e {{$webhookUrl}} acompanha', async () => {
    const s = await startServer()
    const host = { host: 'abc-4480.brs.devtunnels.ms' }
    expect(await send(`${s.url}/pagamentos`, host)).toBe(403)
    expect(s.inbox.baseUrl()).toBe(s.url)
    const unexpose = s.exposeAt('https://abc-4480.brs.devtunnels.ms/')
    expect(await send(`${s.url}/pagamentos`, host)).toBe(200)
    expect(s.inbox.baseUrl()).toBe('https://abc-4480.brs.devtunnels.ms')
    // Outro host continua de fora, e navegador (Origin) também.
    expect(await send(`${s.url}/pagamentos`, { host: 'evil-4480.brs.devtunnels.ms' })).toBe(403)
    expect(await send(`${s.url}/pagamentos`, { ...host, origin: 'https://evil.example' })).toBe(403)
    unexpose()
    expect(await send(`${s.url}/pagamentos`, host)).toBe(403)
    expect(s.inbox.baseUrl()).toBe(s.url)
  })

  it('{{$webhookUrl}} no fluxo com nó webhook é a URL pública; fora dele, explica', async () => {
    const flow = {
      id: 'flow.cb',
      name: 'Callback',
      nodes: [
        { id: 'order', name: 'Pedido', type: 'request', request: { method: 'POST', url: '{{API}}/orders', body: { callback: '{{$webhookUrl}}/pagamentos/1' } } },
        { id: 'cb', name: 'Retorno', type: 'webhook', webhook: { path: '/pagamentos/1', timeoutMs: 1000 } }
      ],
      edges: [{ from: 'order', to: 'cb' }]
    } as unknown as Flow
    const source: WebhookSource = {
      cursor: () => 1,
      baseUrl: () => 'https://abc-4480.brs.devtunnels.ms',
      wait: async () => ({
        id: 1,
        receivedAt: new Date().toISOString(),
        method: 'POST',
        url: '/pagamentos/1',
        path: '/pagamentos/1',
        query: {},
        headers: [],
        body: '{}',
        sizeBytes: 2,
        truncated: false,
        response: { status: 200, durationMs: 1 }
      })
    }
    const report = await runFlowWith({ runId: 'r', flow, environmentId: 'dev' }, await loadWorkspace(dir), { auth: createAuthEngine(), http, webhooks: async () => source })
    expect(report.results.find((r) => r.nodeId === 'order')?.status).toBe('success')
    expect(JSON.parse(received[0]!)).toEqual({ callback: 'https://abc-4480.brs.devtunnels.ms/pagamentos/1' })
    expect(() => interpolate('{{$webhookUrl}}/x', { values: new Map() })).toThrow(/só tem valor num fluxo com nó webhook/)
  })
})

describe('túnel do app', () => {
  it('pede login, segue sozinho depois do código, abre e fecha com o servidor', async () => {
    const changes: WebhookTunnelState[] = []
    const tunnel = createAppTunnel({
      userDataDir: () => join(root, 'ud'),
      workspaceDir: async () => dir,
      server: () => (server ? Promise.resolve(server) : startServer()),
      env,
      findCommand: async () => fake,
      onChange: (s) => changes.push(s)
    })
    expect((await tunnel.setEnabled({ enabled: true, persistent: true })).status).toBe('needsLogin')
    const after = await tunnel.login('microsoft')
    expect(changes.some((s) => s.status === 'login' && s.login?.code === 'FAKE-1234')).toBe(true)
    expect(after).toMatchObject({ status: 'running', persistent: true, account: 'ana@example.com' })
    expect(after.url).toMatch(/^https:\/\/vvpost-[0-9a-f]{12}-\d+\.brs\.devtunnels\.ms$/)
    expect(after.tunnelId).toBe(await workspaceTunnelId(join(root, 'ud'), dir, false))
    expect(server!.inbox.baseUrl()).toBe(after.url)
    expect(await send(`${server!.url}/x`, { host: new URL(after.url!).hostname })).toBe(200)

    const closed = await tunnel.setEnabled({ enabled: false })
    expect(closed).toMatchObject({ status: 'off', url: null })
    expect(server!.inbox.baseUrl()).toBe(server!.url)
    expect(await send(`${server!.url}/x`, { host: new URL(after.url!).hostname })).toBe(403)
  })

  it('sem o CLI, oferece o download e abre depois dele', async () => {
    let installed = false
    const tunnel = createAppTunnel({
      userDataDir: () => join(root, 'ud'),
      workspaceDir: async () => dir,
      server: () => (server ? Promise.resolve(server) : startServer()),
      env,
      platform: 'linux',
      arch: 'x64',
      findCommand: async () => (installed ? fake : null),
      fetch: (async () => {
        installed = true
        const elf = Buffer.alloc(2 * 1024 * 1024)
        Buffer.from([0x7f, 0x45, 0x4c, 0x46]).copy(elf)
        return new Response(elf)
      }) as typeof fetch
    })
    setFake({ loggedIn: true })
    expect(await tunnel.setEnabled({ enabled: true })).toMatchObject({ status: 'missingCli', canInstall: true })
    expect(await tunnel.install()).toMatchObject({ status: 'running', persistent: false, url: expect.stringMatching(/^https:\/\/tmpabc-\d+\.brs\.devtunnels\.ms$/) })
    await tunnel.close()
  })
})

describe('vvpost webhooks --tunnel', () => {
  // O CLI acha o devtunnel como executável: um script com shebang no lugar dele (não roda no Windows).
  it.skipIf(process.platform === 'win32')('abre o túnel e mostra a URL pública; sem login, fora de um terminal, explica', async () => {
    const bin = join(root, 'bin')
    mkdirSync(bin)
    const exe = join(bin, 'devtunnel')
    copyFileSync(FAKE, exe)
    chmodSync(exe, 0o755)
    const out = { stdout: '', stderr: '' }
    const io = (controller: AbortController): Io => ({
      stdout: (t) => (out.stdout += t),
      stderr: (t) => (out.stderr += t),
      env: { ...env, VVPOST_LOCALE: 'pt-BR', VVPOST_DEVTUNNEL: exe, VVPOST_USER_DATA: join(root, 'ud') },
      cwd: root,
      isTTY: false,
      appDir: join(root, 'app'),
      signal: controller.signal,
      http
    })
    expect(await main(['webhooks', '--workspace', dir, '--port', '0', '--tunnel'], io(new AbortController()))).toBe(2)
    expect(out.stderr).toContain('devtunnel user login -d')

    setFake({ loggedIn: true })
    const controller = new AbortController()
    const code = main(['webhooks', '--workspace', dir, '--port', '0', '--tunnel-id', 'auto'], io(controller))
    const start = Date.now()
    while (!/Túnel persistente/.test(out.stderr) && Date.now() - start < 10_000) await new Promise((r) => setTimeout(r, 20))
    expect(out.stderr).toMatch(/Túnel persistente vvpost-[0-9a-f]{12}: https:\/\/vvpost-[0-9a-f]{12}-\d+\.brs\.devtunnels\.ms → http:\/\/127\.0\.0\.1:\d+/)
    controller.abort()
    expect(await code).toBe(0)
  })
})
