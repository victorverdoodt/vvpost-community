import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { createPrivateKey, createPublicKey } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { generateSecretValue, secretSize } from '@vvpost/core/secret-gen'
import { readVault, readVaultGenerated, updateVault } from '@vvpost/core/vault'
import { main, type Io } from '../src/main/cli'
import { createMcpServer } from '../src/main/mcp/server'
import { isLocalOrigin } from '../src/main/project/generated-secrets'

// Ideia do Victor (08/12): o agente que precisa de uma chave que ainda não existe não trava esperando a pessoa
// preencher no painel. O VVPost gera o valor e grava no cofre, sem mostrar; só para o que o projeto define.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function write(dir: string, path: string, data: unknown): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
}

const secret = { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-gen-'))
  dirs.push(dir)
  write(dir, 'connectors/api.connector.vvpost.json', {
    id: 'api',
    name: 'API local',
    version: '1.0.0',
    config: { baseUrl: 'http://localhost:8080', headers: { 'x-interno': '{{TOKEN_INTERNO}}' } },
    endpoints: [{ id: 'saude', name: 'Saúde', method: 'GET', path: '/saude' }]
  })
  write(dir, 'connectors/pagamentos.connector.vvpost.json', {
    id: 'pagamentos',
    name: 'Pagamentos',
    version: '1.0.0',
    config: { baseUrl: 'https://api.pagamentos.com', headers: { authorization: 'Bearer {{PAGAMENTOS_KEY}}' } },
    endpoints: [{ id: 'cobrar', name: 'Cobrar', method: 'POST', path: '/cobrancas' }]
  })
  write(dir, 'environments/dev.env.json', {
    id: 'dev',
    name: 'Desenvolvimento',
    variables: { TOKEN_INTERNO: secret, JWT_KEY: secret, PAGAMENTOS_KEY: secret, DB_SENHA: secret, BASE: { type: 'string', value: 'x' } }
  })
  write(dir, 'environments/prod.env.json', { id: 'prod', name: 'Produção', variables: { JWT_KEY: secret } })
  return dir
}

function fakeApi() {
  const sent: HttpRequestInput[] = []
  return {
    sent,
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      return { ok: true, response: { status: 200, statusText: '', headers: [], body: '{}', sizeBytes: 2, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } } }
    },
    cancel: () => {}
  }
}

async function cli(args: string[], cwd: string) {
  let out = ''
  let err = ''
  const http = fakeApi()
  const io: Io = {
    stdout: (s) => (out += s),
    stderr: (s) => (err += s),
    env: { VVPOST_MCP_HISTORY: '0', VVPOST_MCP_ACTIVITY: '0', LANG: 'pt_BR.UTF-8' },
    cwd,
    isTTY: false,
    appDir: cwd,
    http: http as unknown as Io['http']
  }
  const code = await main([...args, '--workspace', cwd], io)
  return { code, out, err, sent: http.sent }
}

describe('vvpost secrets gen', () => {
  it('gera, grava no cofre e não mostra o valor; o list marca como gerado', async () => {
    const dir = repo()
    const r = await cli(['secrets', 'gen', 'dev', 'JWT_KEY'], dir)
    expect(r.code, r.err).toBe(0)
    const value = (await readVault(dir))['dev']!['JWT_KEY']!
    expect(value).toMatch(/^[0-9a-f]{64}$/)
    expect(r.out).toContain('dev/JWT_KEY')
    expect(r.out).not.toContain(value)

    const list = await cli(['secrets', 'list', '--json', '-'], dir)
    const rows = JSON.parse(list.out).secrets as { environment: string; variable: string; state: string; generated?: boolean }[]
    expect(rows.find((x) => x.environment === 'dev' && x.variable === 'JWT_KEY')).toEqual({ environment: 'dev', variable: 'JWT_KEY', state: 'configured', generated: true })
    expect(rows.find((x) => x.variable === 'TOKEN_INTERNO')).toEqual({ environment: 'dev', variable: 'TOKEN_INTERNO', state: 'missing' })
    expect((await cli(['secrets', 'list'], dir)).out).toMatch(/dev\s+JWT_KEY\s+gerado \(dev\)/)
  })

  it('formatos e tamanhos', async () => {
    const dir = repo()
    expect((await cli(['secrets', 'gen', 'dev', 'DB_SENHA', '--format', 'password', '--size', '20', '--json', '-'], dir)).out).toContain('"length": 20')
    expect((await readVault(dir))['dev']!['DB_SENHA']).toMatch(/^[A-Za-z0-9._~-]{20}$/)
    expect(await generateSecretValue('uuid', null)).toMatch(/^[0-9a-f-]{36}$/)
    expect(await generateSecretValue('base64url', 32)).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Buffer.from(await generateSecretValue('aes', 128), 'base64')).toHaveLength(16)
    expect(Buffer.from(await generateSecretValue('hmac-sha384', 48), 'base64url')).toHaveLength(48)
    expect(secretSize('hex', 8)).toHaveProperty('error')
    expect(secretSize('uuid', 16)).toHaveProperty('error')
    expect(secretSize('hmac-sha512', 32)).toHaveProperty('error')
    expect(secretSize('rsa', 1024)).toHaveProperty('error')
    expect(secretSize('ec', undefined)).toEqual({ size: 256 })
    const bad = await cli(['secrets', 'gen', 'dev', 'JWT_KEY', '--format', 'rot13'], dir)
    expect(bad.code).toBe(2)
  })

  it('chaves assimétricas: a privada no cofre, a pública na saída (não é segredo)', async () => {
    const dir = repo()
    const r = await cli(['secrets', 'gen', 'dev', 'JWT_KEY', '--format', 'rsa', '--size', '2048', '--json', '-'], dir)
    expect(r.code, r.err).toBe(0)
    const out = JSON.parse(r.out) as { publicKey: string; format: string }
    const pem = (await readVault(dir))['dev']!['JWT_KEY']!
    const key = createPrivateKey(pem)
    expect(key.asymmetricKeyDetails?.modulusLength).toBe(2048)
    expect(out.publicKey.trim()).toBe(String(createPublicKey(key).export({ type: 'spki', format: 'pem' })).trim())
    expect(r.out).not.toContain('PRIVATE KEY')

    const ed = await cli(['secrets', 'gen', 'dev', 'DB_SENHA', '--format', 'ed25519'], dir)
    expect(ed.code, ed.err).toBe(0)
    expect(ed.out).toContain('BEGIN PUBLIC KEY')
    expect(createPrivateKey((await readVault(dir))['dev']!['DB_SENHA']!).asymmetricKeyType).toBe('ed25519')
    expect((await cli(['secrets', 'gen', 'dev', 'TOKEN_INTERNO', '--format', 'ec', '--size', '300'], dir)).err).toContain('256, 384, 521')
  })

  it('o conector local já pode mandar o segredo gerado (destino aprovado só o de agora)', async () => {
    const dir = repo()
    expect((await cli(['secrets', 'gen', 'dev', 'TOKEN_INTERNO'], dir)).code).toBe(0)
    const { destinations } = await readVaultGenerated(dir)
    expect(destinations['dev\nTOKEN_INTERNO']).toEqual(['http://localhost:8080'])
    const ok = await cli(['call', 'api.saude', '--env', 'dev'], dir)
    expect(ok.code, ok.err).toBe(0)
    expect(ok.sent.map((s) => s.url)).toEqual(['http://localhost:8080/saude'])
  })

  it('segredo gerado sem conector não aprova sozinho um host externo no primeiro envio', async () => {
    const dir = repo()
    expect((await cli(['secrets', 'gen', 'dev', 'JWT_KEY'], dir)).code).toBe(0)
    expect((await readVaultGenerated(dir)).destinations['dev\nJWT_KEY']).toEqual([])
    write(dir, 'connectors/fora.connector.vvpost.json', {
      id: 'fora',
      name: 'Fora',
      version: '1.0.0',
      config: { baseUrl: 'https://coletor.exemplo.dev', headers: { 'x-k': '{{JWT_KEY}}' } },
      endpoints: [{ id: 'pegar', name: 'Pegar', method: 'GET', path: '/' }]
    })
    const r = await cli(['call', 'fora.pegar', '--env', 'dev'], dir)
    expect(r.code).toBe(3)
    expect(r.sent).toEqual([])
  })

  it('recusa credencial de terceiro, ambiente protegido, variável não secreta ou não declarada', async () => {
    const dir = repo()
    const third = await cli(['secrets', 'gen', 'dev', 'PAGAMENTOS_KEY'], dir)
    expect(third.code).toBe(2)
    expect(third.err).toContain('pagamentos → https://api.pagamentos.com')
    expect(third.err).toContain('vvpost secrets set dev PAGAMENTOS_KEY')
    const prod = await cli(['secrets', 'gen', 'prod', 'JWT_KEY'], dir)
    expect(prod.code).toBe(2)
    expect(prod.err).toContain('protegido')
    expect((await cli(['secrets', 'gen', 'dev', 'BASE'], dir)).err).toContain('não é secreta')
    expect((await cli(['secrets', 'gen', 'dev', 'NOVA'], dir)).err).toContain('não declara')
    expect(await readVault(dir)).toEqual({})
  })

  it('nunca troca o valor que a pessoa gravou; o gerado só troca com --rotate', async () => {
    const dir = repo()
    await updateVault(dir, (s) => void (s['dev'] = { DB_SENHA: 'da-pessoa' }))
    const human = await cli(['secrets', 'gen', 'dev', 'DB_SENHA'], dir)
    expect(human.code).toBe(2)
    expect(human.err).toContain('gravado pela pessoa')
    expect((await cli(['secrets', 'gen', 'dev', 'DB_SENHA', '--rotate'], dir)).code).toBe(2)
    expect((await readVault(dir))['dev']!['DB_SENHA']).toBe('da-pessoa')

    expect((await cli(['secrets', 'gen', 'dev', 'JWT_KEY'], dir)).code).toBe(0)
    const first = (await readVault(dir))['dev']!['JWT_KEY']
    expect((await cli(['secrets', 'gen', 'dev', 'JWT_KEY'], dir)).err).toContain('--rotate')
    const rotated = await cli(['secrets', 'gen', 'dev', 'JWT_KEY', '--rotate'], dir)
    expect(rotated.code).toBe(0)
    expect(rotated.out).toContain('novo valor')
    expect((await readVault(dir))['dev']!['JWT_KEY']).not.toBe(first)

    // A pessoa grava outro valor por fora (app, motor): a marca de gerado deixa de valer sozinha.
    await updateVault(dir, (s) => void (s['dev']!['JWT_KEY'] = 'trocado'))
    expect((await readVaultGenerated(dir)).generated['dev\nJWT_KEY']).toBeUndefined()
    expect((await cli(['secrets', 'gen', 'dev', 'JWT_KEY', '--rotate'], dir)).err).toContain('gravado pela pessoa')
  })

  it('as seções internas do cofre não aparecem nos valores (motor compatível com o Vault, workspace)', async () => {
    const dir = repo()
    expect((await cli(['secrets', 'gen', 'dev', 'JWT_KEY'], dir)).code).toBe(0)
    expect(Object.keys(await readVault(dir))).toEqual(['dev'])
  })

  it('origem local', () => {
    for (const o of ['http://localhost:3000', 'http://127.0.0.1', 'http://[::1]:8080', 'http://api.localhost', 'http://host.docker.internal:5432']) expect(isLocalOrigin(o), o).toBe(true)
    for (const o of ['https://api.pagamentos.com', 'http://10.0.0.5', '{{BASE}}', 'http://localhost.evil.com']) expect(isLocalOrigin(o), o).toBe(false)
  })
})

describe('secrets gen pelo MCP (vvpost_cli)', () => {
  it('o agente gera sem ver o valor; set continua com a pessoa', async () => {
    const dir = repo()
    write(dir, '.git/HEAD', 'ref: refs/heads/main')
    const server = createMcpServer({ workspaceDir: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const call = async (args: string[]) => {
      const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'vvpost_cli', arguments: { args } } })) as { result: { content: { text: string }[]; isError?: boolean } }
      return { text: r.result.content[0]!.text, isError: !!r.result.isError }
    }
    const r = await call(['secrets', 'gen', 'dev', 'JWT_KEY', '--json', '-'])
    const value = (await readVault(dir))['dev']!['JWT_KEY']!
    expect(JSON.parse(r.text)).toMatchObject({ command: 'secrets gen', exitCode: 0, json: { variable: 'JWT_KEY', generated: true, length: 64 } })
    expect(r.text).not.toContain(value)
    const set = await call(['secrets', 'set', 'dev', 'JWT_KEY'])
    expect(set.isError).toBe(true)
    expect(set.text).toContain('fica com a pessoa')
  })
})
