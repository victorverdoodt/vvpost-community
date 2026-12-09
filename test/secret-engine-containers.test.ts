// Secret Engine com "containers": o worker do VVBuilder no modo local lê os segredos dos cenários por
// host.docker.internal. Só a API do Vault, só leitura e só com o token do cofre; sem a opção, nada muda.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { dockerBridgeAddress, startSecretEngine, type RunningEngine } from '../src/main/secret-engine/server'
import { engineContainerToken, readVault, updateVault } from '@vvpost/core/vault'
import { main as vvpostCli } from '../src/main/cli'

const VALUE = 'postgres://dev:pw-81c2@localhost/app'

function call(host: string, port: number, path: string, headers: Record<string, string> = {}, method = 'GET', address = '127.0.0.1') {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = request({ host: address, port, path, method, headers: { host, ...headers } }, (res) => {
      let body = ''
      res.on('data', (c) => (body += c))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }))
    })
    req.on('error', reject)
    req.end(method === 'GET' ? undefined : '{"data":{"value":"x"}}')
  })
}

function workspace(containers: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-engine-ct-'))
  mkdirSync(join(dir, 'environments'))
  mkdirSync(join(dir, '.vvpost'))
  writeFileSync(join(dir, 'environments/dev.env.json'), JSON.stringify({ id: 'env.dev', name: 'Dev', variables: {} }))
  writeFileSync(join(dir, '.vvpost/secrets-engine.json'), JSON.stringify({ mode: 'localMock', localMock: { activeEnvironment: 'env.dev' }, containers }))
  return dir
}

describe('Secret Engine para contêineres (containers)', () => {
  let dir: string
  let engine: RunningEngine
  let token: string

  beforeAll(async () => {
    dir = workspace(true)
    await updateVault(dir, (store) => void (store['env.dev'] = { DATABASE_URL: VALUE }))
    engine = await startSecretEngine(dir, { port: 0 })
    token = await engineContainerToken(dir)
  })
  afterAll(async () => {
    await engine.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('o contêiner lê com o token pelo host.docker.internal; sem ele, com outro ou de outro host, 403', async () => {
    const path = '/v1/secret/data/DATABASE_URL'
    const ok = await call('host.docker.internal', engine.port, path, { 'x-vault-token': token })
    expect(ok.status).toBe(200)
    expect(JSON.parse(ok.body).data.data).toEqual({ value: VALUE })
    for (const headers of [{}, { 'x-vault-token': 'outro' }, { 'x-vault-token': token.slice(0, -1) }] as Record<string, string>[]) {
      const r = await call('host.docker.internal', engine.port, path, headers)
      expect(r.status).toBe(403)
      expect(r.body).not.toContain(VALUE)
    }
    expect((await call('evil.example', engine.port, path, { 'x-vault-token': token })).status).toBe(403)
    // Navegador (Origin) continua barrado, com ou sem o token.
    expect((await call('host.docker.internal', engine.port, path, { 'x-vault-token': token, origin: 'https://evil.example' })).status).toBe(403)
  })

  it('o contêiner só lê e só pela API do Vault', async () => {
    const write = await call('host.docker.internal', engine.port, '/v1/secret/data/NOVO', { 'x-vault-token': token, 'content-type': 'application/json' }, 'POST')
    expect(write.status).toBe(403)
    expect((await readVault(dir))['env.dev']).toEqual({ DATABASE_URL: VALUE })
    expect((await call('host.docker.internal', engine.port, '/secrets/DATABASE_URL?api-version=7.4', { 'x-vault-token': token })).status).toBe(403)
    const list = await call('host.docker.internal', engine.port, '/v1/secret/metadata?list=true', { 'x-vault-token': token })
    expect(list.status).toBe(200)
    expect(JSON.parse(list.body).data.keys).toContain('DATABASE_URL')
  })

  it('o cliente local continua como antes, sem token', async () => {
    const r = await call('localhost', engine.port, '/v1/secret/data/DATABASE_URL')
    expect(r.status).toBe(200)
  })

  it('o token fica fora dos valores do cofre e o vvpost secrets engine-token mostra e troca', async () => {
    expect(JSON.stringify(await readVault(dir))).not.toContain(token)
    const out: string[] = []
    const io = { stdout: (s: string) => void out.push(s), stderr: (s: string) => void out.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_VAULT_DIR: process.env['VVPOST_VAULT_DIR']!, VVPOST_VAULT_KEYSTORE: process.env['VVPOST_VAULT_KEYSTORE'] ?? '' }, cwd: dir, isTTY: false, appDir: dir }
    expect(await vvpostCli(['secrets', 'engine-token', '--workspace', dir], io as never)).toBe(0)
    expect(out.join('').trim()).toBe(token)
    out.length = 0
    expect(await vvpostCli(['secrets', 'engine-token', '--workspace', dir, '--rotate'], io as never)).toBe(0)
    const novo = out.join('').trim()
    expect(novo).not.toBe(token)
    expect(await engineContainerToken(dir)).toBe(novo)
  })

  it.skipIf(!dockerBridgeAddress())('no Linux escuta também na ponte docker0, só para contêineres', async () => {
    const bridge = dockerBridgeAddress()!
    expect(engine.containers?.bridge).toBe(bridge)
    // O engine ligado segue com o token da hora em que subiu (trocar vale ao religar).
    const ok = await call('host.docker.internal', engine.port, '/v1/secret/data/DATABASE_URL', { 'x-vault-token': token }, 'GET', bridge)
    expect(ok.status).toBe(200)
    // Pela ponte, "localhost" no Host não vira cliente local.
    expect((await call('localhost', engine.port, '/v1/secret/data/DATABASE_URL', {}, 'GET', bridge)).status).toBe(403)
  })
})

describe('Secret Engine sem containers', () => {
  it('recusa o host.docker.internal mesmo com um token e não escuta na ponte', async () => {
    const dir = workspace(false)
    const engine = await startSecretEngine(dir, { port: 0 })
    try {
      const token = await engineContainerToken(dir)
      expect((await call('host.docker.internal', engine.port, '/v1/secret/data/X', { 'x-vault-token': token })).status).toBe(403)
      expect(engine.containers).toBeUndefined()
    } finally {
      await engine.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
