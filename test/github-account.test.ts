import { createServer, type Server } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { finishDeviceLogin, forgetGitHubAccount, gitHubAccountStatus, gitHubToken, saveGitHubToken, savedGitHubAccount, startDeviceLogin } from '../src/main/workspace/github-account'
import { gitAuthEnv, setGitHubAuth } from '../src/main/workspace/git'

// Um GitHub de mentira: /api/v3/user responde ao token bom; o device flow fica pendente uma vez, pede calma e entrega.
let server: Server
let base = ''
let polls = 0
let denied = false
let refreshes = 0
beforeAll(async () => {
  server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(data))
      }
      if (req.url === '/api/v3/user') return req.headers.authorization === 'Bearer tok-bom' ? json(200, { login: 'victor' }) : json(401, { message: 'Bad credentials' })
      if (req.url === '/login/device/code') {
        expect(new URLSearchParams(body).get('client_id')).toBe('cid-vvpost')
        expect(new URLSearchParams(body).get('scope')).toBe('repo read:org')
        return json(200, { device_code: 'dev-1', user_code: 'ABCD-1234', verification_uri: `${base}/login/device`, expires_in: 900, interval: 1 })
      }
      if (req.url === '/login/oauth/access_token') {
        const q = new URLSearchParams(body)
        if (q.get('grant_type') === 'refresh_token') {
          expect(q.get('client_id')).toBe('cid-vvpost')
          expect(q.get('client_secret')).toBeNull()
          refreshes++
          if (q.get('refresh_token') !== 'ref-1') return json(200, { error: 'bad_refresh_token' })
          return json(200, { access_token: 'tok-novo', expires_in: 28800, refresh_token: 'ref-2', refresh_token_expires_in: 15897600 })
        }
        if (denied) return json(200, { error: 'access_denied' })
        polls++
        if (polls === 1) return json(200, { error: 'authorization_pending' })
        if (polls === 2) return json(200, { error: 'slow_down', interval: 2 })
        return json(200, { access_token: 'tok-bom', token_type: 'bearer', expires_in: 28800, refresh_token: 'ref-1', refresh_token_expires_in: 15897600 })
      }
      json(404, {})
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server.close()
  setGitHubAuth(null)
})

// Cada caso com a própria pasta de usuário e o próprio cofre: nada da conta de quem roda os testes.
const envFor = (extra: Record<string, string> = {}): NodeJS.ProcessEnv => ({
  VVPOST_USER_DATA: mkdtempSync(join(tmpdir(), 'vvpost-gh-')),
  VVPOST_VAULT_DIR: mkdtempSync(join(tmpdir(), 'vvpost-gh-vault-')),
  VVPOST_VAULT_KEYSTORE: 'file',
  VVPOST_GITHUB_API: `${base}/api/v3`,
  GH_TOKEN: '',
  GITHUB_TOKEN: '',
  PATH: '',
  ...extra
})

describe('conta do GitHub no VVPost', () => {
  it('token pessoal: confere no GitHub, guarda no cofre, vale antes da máquina e sai', async () => {
    const env = envFor({ VVPOST_GITHUB_CLIENT_ID: '' })
    await expect(saveGitHubToken('tok-ruim', { env })).rejects.toThrow(/recusou o token/)
    expect(await saveGitHubToken('  tok-bom \n', { env })).toEqual({ login: 'victor', source: 'vvpost' })
    expect(await savedGitHubAccount(env)).toEqual({ login: 'victor', token: 'tok-bom' })
    expect(await gitHubToken({ ...env, GH_TOKEN: 'da-maquina' })).toBe('tok-bom')
    expect(await gitHubAccountStatus({ env })).toEqual({ account: { login: 'victor', source: 'vvpost' }, deviceFlow: false })
    await forgetGitHubAccount(env)
    expect(await savedGitHubAccount(env)).toBeNull()
    expect(await gitHubToken({ ...env, GH_TOKEN: 'da-maquina' })).toBe('da-maquina')
  })

  it('device flow: pendente, slow_down e o token, respeitando o intervalo', async () => {
    const env = envFor({ VVPOST_GITHUB_CLIENT_ID: 'cid-vvpost' })
    polls = 0
    const code = await startDeviceLogin({ env })
    expect(code).toMatchObject({ userCode: 'ABCD-1234', verificationUri: `${base}/login/device`, interval: 1 })
    const waits: number[] = []
    const account = await finishDeviceLogin(code, { env, sleep: async (ms) => void waits.push(ms) })
    expect(account).toEqual({ login: 'victor', source: 'vvpost' })
    expect(waits).toEqual([1000, 1000, 2000])
    expect((await savedGitHubAccount(env))?.token).toBe('tok-bom')
    const { readVault } = await import('@vvpost/core/vault')
    const stored = (await readVault(join(env['VVPOST_USER_DATA']!, 'contas'), env))['github']
    expect(stored?.['refresh']).toBe('ref-1')
    expect(Number(stored?.['expiresAt']) - Date.now()).toBeGreaterThan(28000 * 1000)
  })

  it('token que expira: renova pelo refresh_token sem segredo, e o refresh recusado tira a conta', async () => {
    const env = envFor({ VVPOST_GITHUB_CLIENT_ID: 'cid-vvpost' })
    refreshes = 0
    await saveGitHubToken('tok-bom', { env, expiry: { expiresAt: Date.now() + 60 * 60_000, refresh: 'ref-1' } })
    expect(await savedGitHubAccount(env)).toEqual({ login: 'victor', token: 'tok-bom' })
    expect(refreshes).toBe(0)
    // A 2 minutos de expirar (dentro da margem de 5): renova uma vez e o Git do processo passa a usar o novo.
    await saveGitHubToken('tok-bom', { env, expiry: { expiresAt: Date.now() + 2 * 60_000, refresh: 'ref-1' } })
    expect(refreshes).toBe(1)
    expect(await savedGitHubAccount(env)).toEqual({ login: 'victor', token: 'tok-novo' })
    expect(gitAuthEnv({})['GIT_CONFIG_VALUE_0']).toBe(`AUTHORIZATION: basic ${Buffer.from('x-access-token:tok-novo').toString('base64')}`)
    // Sem rede: a conta fica.
    const offline = envFor({ VVPOST_GITHUB_CLIENT_ID: 'cid-vvpost' })
    await saveGitHubToken('tok-bom', { env: offline, expiry: { expiresAt: Date.now() + 60 * 60_000, refresh: 'ref-1' } })
    const { updateVault } = await import('@vvpost/core/vault')
    await updateVault(join(offline['VVPOST_USER_DATA']!, 'contas'), (store) => void (store['github']!['expiresAt'] = String(Date.now() - 1)), offline)
    const semRede = async () => {
      throw new Error('offline')
    }
    expect(await savedGitHubAccount(offline, semRede)).toEqual({ login: 'victor', token: 'tok-bom' })
    // Refresh recusado: a conta sai.
    const velho = envFor({ VVPOST_GITHUB_CLIENT_ID: 'cid-vvpost' })
    await saveGitHubToken('tok-bom', { env: velho, expiry: { expiresAt: Date.now() - 1, refresh: 'ref-velho' } })
    expect(await savedGitHubAccount(velho)).toBeNull()
    setGitHubAuth(null)
  })

  it('device flow recusado e sem Client ID', async () => {
    await expect(startDeviceLogin({ env: envFor({ VVPOST_GITHUB_CLIENT_ID: '' }) })).rejects.toThrow(/token pessoal/)
    const env = envFor({ VVPOST_GITHUB_CLIENT_ID: 'cid-vvpost' })
    denied = true
    try {
      await expect(finishDeviceLogin(await startDeviceLogin({ env }), { env, sleep: async () => {} })).rejects.toThrow(/recusado/)
    } finally {
      denied = false
    }
  })

  it('o Git do processo autentica no host do GitHub por cabeçalho, somado ao GIT_CONFIG_* que já existe', () => {
    setGitHubAuth({ token: 'tok-bom', web: 'https://github.com' })
    const extra = gitAuthEnv({ GIT_CONFIG_COUNT: '1' })
    expect(extra['GIT_CONFIG_COUNT']).toBe('2')
    expect(extra['GIT_CONFIG_KEY_1']).toBe('http.https://github.com/.extraheader')
    expect(extra['GIT_CONFIG_VALUE_1']).toBe(`AUTHORIZATION: basic ${Buffer.from('x-access-token:tok-bom').toString('base64')}`)
    setGitHubAuth(null)
    expect(gitAuthEnv({})).toEqual({})
  })

  it('vvpost git login --token, whoami e logout, sem mostrar o token', async () => {
    const env = envFor()
    const { main } = await import('../src/main/cli')
    const out: string[] = []
    const io = { stdout: (s: string) => void out.push(s), stderr: (s: string) => void out.push(s), env: { ...env, VVPOST_NO_PLUGINS: '1', VVPOST_LOCALE: 'pt-BR' }, cwd: tmpdir(), isTTY: false, appDir: '', readSecret: async () => 'tok-bom' } as never
    expect(await main(['git', 'login', '--token'], io)).toBe(0)
    expect(out.join('')).toContain('GitHub: victor (conta do VVPost)')
    expect(out.join('')).not.toContain('tok-bom')
    out.length = 0
    expect(await main(['git', 'whoami', '--json', '-'], io)).toBe(0)
    expect(JSON.parse(out.join(''))).toEqual({ account: { login: 'victor', source: 'vvpost' }, deviceFlow: true })
    out.length = 0
    expect(await main(['git', 'logout'], io)).toBe(0)
    expect(out.join('')).toContain('sem conta')
  })
})
