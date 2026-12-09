import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fingerprintOf, generateSigningKey } from '@vvpost/core/plugins/signature'
import { pqFingerprintOf, readKeyFile } from '@vvpost/core/plugins/pq'
import { parseSums, pinnedReleaseKeys, signSums, SUMS_FILE, SUMS_SIGNATURE_FILE, verifyReleaseDir, verifySums } from '@vvpost/core/release-sums'
import { main, type Io } from '../src/main/cli'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRIPT = join(HERE, '..', 'scripts', 'sign-sums.mjs')

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-sums-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

const sha = (data: string) => createHash('sha256').update(data).digest('hex')

/** Uma "release" na pasta: dois instaladores e o SHA256SUMS.txt como o sha256sum escreve. */
function release(): Buffer {
  writeFileSync(join(tmp, 'VVPost-1.0.0-setup.exe'), 'instalador windows')
  writeFileSync(join(tmp, 'VVPost-1.0.0-amd64.deb'), 'pacote debian')
  const sums = `${sha('pacote debian')}  VVPost-1.0.0-amd64.deb\n${sha('instalador windows')}  VVPost-1.0.0-setup.exe\n`
  writeFileSync(join(tmp, SUMS_FILE), sums)
  return Buffer.from(sums)
}

describe('SHA256SUMS.txt assinado', () => {
  const key = generateSigningKey()
  const trusted = { publicKey: key.publicKey, publicKeyPq: key.publicKeyPq }

  it('assina com Ed25519 e ML-DSA-65 e confere a pasta inteira', async () => {
    const sums = release()
    writeFileSync(join(tmp, SUMS_SIGNATURE_FILE), JSON.stringify(signSums(sums, key.privateKeyPem)))
    expect(await verifyReleaseDir(tmp, trusted)).toEqual({ matched: ['VVPost-1.0.0-amd64.deb', 'VVPost-1.0.0-setup.exe'], mismatched: [] })
  })

  it('o arquivo trocado depois da assinatura aparece como divergente', async () => {
    const sums = release()
    writeFileSync(join(tmp, SUMS_SIGNATURE_FILE), JSON.stringify(signSums(sums, key.privateKeyPem)))
    writeFileSync(join(tmp, 'VVPost-1.0.0-setup.exe'), 'instalador adulterado')
    expect((await verifyReleaseDir(tmp, trusted)).mismatched).toEqual(['VVPost-1.0.0-setup.exe'])
  })

  it('somas alteradas, outra chave ou sem a pós-quântica: recusa', () => {
    const sums = release()
    const sig = signSums(sums, key.privateKeyPem)
    expect(() => verifySums(Buffer.from(`${sha('x')}  VVPost-1.0.0-setup.exe\n`), JSON.stringify(sig), trusted)).toThrow(/Ed25519 das somas não confere/)
    const other = generateSigningKey()
    expect(() => verifySums(sums, JSON.stringify(signSums(sums, other.privateKeyPem)), trusted)).toThrow(/outra chave/)
    const { pq: _pq, ...semPq } = sig
    expect(() => verifySums(sums, JSON.stringify(semPq), trusted)).toThrow(/pós-quântica \(ML-DSA-65\)/)
    // A ML-DSA de outra chave por cima da Ed25519 certa também não passa.
    const mixed = { ...sig, pq: signSums(sums, `${readKeyFile(key.privateKeyPem).ed25519Pem}${other.privateKeyPem.split(/(?=-----BEGIN)/)[1]}`).pq }
    expect(() => verifySums(sums, JSON.stringify(mixed), trusted)).toThrow(/pós-quântica de outra chave/)
    // A assinatura pós-quântica cobre as somas: trocar um byte derruba mesmo com a Ed25519 refeita à parte.
    expect(() => verifySums(sums, JSON.stringify({ ...sig, pq: { ...sig.pq, signature: Buffer.alloc(3309).toString('base64') } }), trusted)).toThrow(/ML-DSA-65\) das somas não confere/)
  })

  it('a chave de release precisa das duas', () => {
    expect(() => signSums(Buffer.from('x'), readKeyFile(key.privateKeyPem).ed25519Pem!)).toThrow(/Ed25519 e a ML-DSA-65/)
  })

  it('lê o formato do sha256sum, com o * do modo binário', () => {
    expect(parseSums(`${sha('a')} *a.zip\n${sha('b')}  b c.deb\n`)).toEqual(new Map([['a.zip', sha('a')], ['b c.deb', sha('b')]]))
    expect(() => parseSums('não é soma\n')).toThrow(/sha256sum/)
  })

  it('o script da release grava o mesmo formato que o VVPost confere', async () => {
    const sums = release()
    execFileSync(process.execPath, [SCRIPT, join(tmp, SUMS_FILE)], { env: { ...process.env, RELEASE_SIGNING_KEY: key.privateKeyPem }, stdio: 'pipe' })
    const sig = JSON.parse(readFileSync(join(tmp, SUMS_SIGNATURE_FILE), 'utf8')) as { publicKey: string; pq: { publicKey: string } }
    expect(sig.publicKey).toBe(key.publicKey)
    expect(sig.pq.publicKey).toBe(key.publicKeyPq)
    expect(() => verifySums(sums, JSON.stringify(sig), trusted)).not.toThrow()
    expect(() => execFileSync(process.execPath, [SCRIPT, join(tmp, SUMS_FILE)], { env: { ...process.env, RELEASE_SIGNING_KEY: '' }, stdio: 'pipe' })).toThrow()
  })

  it('vvpost release verify: 0 quando confere, 1 com o arquivo trocado', async () => {
    const sums = release()
    writeFileSync(join(tmp, SUMS_SIGNATURE_FILE), JSON.stringify(signSums(sums, key.privateKeyPem)))
    writeFileSync(join(tmp, 'chaves.json'), JSON.stringify(trusted))
    const run = async () => {
      let stdout = ''
      let stderr = ''
      const io: Io = { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_RELEASE_KEYS: 'chaves.json' }, cwd: tmp, isTTY: false, appDir: tmp }
      const code = await main(['release', 'verify', '.'], io)
      return { code, stdout, stderr }
    }
    const ok = await run()
    expect(ok.code).toBe(0)
    expect(ok.stdout).toContain('✓ VVPost-1.0.0-setup.exe')
    writeFileSync(join(tmp, 'VVPost-1.0.0-amd64.deb'), 'outro')
    const bad = await run()
    expect(bad.code).toBe(1)
    expect(bad.stdout).toContain('✗ VVPost-1.0.0-amd64.deb')
  })

  it('a chave de release fixada é a criada em 09/12, e o verify sem VVPOST_RELEASE_KEYS só aceita ela', async () => {
    const pinned = pinnedReleaseKeys()!
    expect(fingerprintOf(pinned.publicKey)).toBe('b426:a6ed:b99a:0c34:4a51:d18f:ba95:2512')
    expect(pqFingerprintOf(pinned.publicKeyPq)).toBe('b870:f148:64f7:ce02:eb05:fb85:0ad8:0eb9')
    const sums = release()
    writeFileSync(join(tmp, SUMS_SIGNATURE_FILE), JSON.stringify(signSums(sums, key.privateKeyPem)))
    let stderr = ''
    const code = await main(['release', 'verify', tmp], { stdout: () => {}, stderr: (s) => (stderr += s), env: { VVPOST_LOCALE: 'pt-BR' }, cwd: tmp, isTTY: false, appDir: tmp })
    expect(code).toBe(1)
    expect(stderr).toMatch(/outra chave/)
  })
})
