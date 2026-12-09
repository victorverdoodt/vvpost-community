import { createHash, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadIndex } from '@vvpost/core/plugins/catalog'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { generatePqKey, nativeMlDsa, pqFingerprintOf, pqKeyFromDer, pqKeyToPem, pqSign, pqVerify, readKeyFile, setNativeMlDsaForTests } from '@vvpost/core/plugins/pq'
import type { Fetcher } from '@vvpost/core/plugins/registry'
import { generateSigningKey, signPluginDir, SIGNATURE_FILE, verifyPluginDir } from '@vvpost/core/plugins/signature'
import { writeZip } from '@vvpost/core/plugins/archive'

const HERE = dirname(fileURLToPath(import.meta.url))
const OFFICIAL = join(HERE, '..', 'plugins')
const manifest = { id: 'acme-hello', version: '1.0.0' }

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-pq-'))
})
afterEach(() => {
  setNativeMlDsaForTests(undefined)
  rmSync(tmp, { recursive: true, force: true })
})

function write(root: string, path: string, data: unknown): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

function plugin(version = '1.0.0'): string {
  const dir = join(tmp, `acme-${version}`)
  write(dir, 'vvpost-plugin.json', { id: 'acme-hello', name: 'Acme Hello', version, author: 'Acme', main: 'index.js', apiVersion: 1, contributes: { nodes: [{ type: 'acme.hello', title: 'Hello' }] } })
  write(dir, 'index.js', `module.exports = { nodes: { 'acme.hello': { run: () => 'olá ${version}' } } }`)
  return dir
}

/** A chave Ed25519 sozinha (um arquivo de chave de antes da pós-quântica). */
const classicOnly = (pem: string): string => readKeyFile(pem).ed25519Pem!

describe('ML-DSA-65', () => {
  it('o @noble chega na mesma pública do node:crypto do Node 24 e aceita a assinatura dele', () => {
    const vector = JSON.parse(readFileSync(join(HERE, 'fixtures', 'pq', 'ml-dsa-65-node24.json'), 'utf8')) as { seedByte: number; message: string; publicKeySha256: string; signature: string }
    setNativeMlDsaForTests(false)
    const der = Buffer.concat([Buffer.from('3034020100300b060960864801650304031204228020', 'hex'), Buffer.alloc(32, vector.seedByte)])
    const key = pqKeyFromDer(der)!
    expect(createHash('sha256').update(Buffer.from(key.publicKey, 'base64')).digest('hex')).toBe(vector.publicKeySha256)
    expect(pqVerify(key.publicKey, Buffer.from(vector.message), vector.signature)).toBe(true)
    expect(pqVerify(key.publicKey, Buffer.from(`${vector.message}!`), vector.signature)).toBe(false)
  })

  it('os dois caminhos (node:crypto e @noble) assinam e conferem um ao outro', () => {
    const message = Buffer.from('índice')
    const key = generatePqKey()
    const signed = pqSign(key, message)
    setNativeMlDsaForTests(false)
    expect(pqVerify(key.publicKey, message, signed)).toBe(true)
    const byNoble = pqSign(key, message)
    setNativeMlDsaForTests(undefined)
    expect(pqVerify(key.publicKey, message, byNoble)).toBe(true)
    // Chave e assinatura de tamanho errado não chegam a ser conferidas.
    expect(pqVerify(key.publicKey.slice(4), message, signed)).toBe(false)
    expect(pqVerify(key.publicKey, message, signed.slice(8))).toBe(false)
  })

  it('o arquivo de chave guarda a semente em PKCS#8 e volta igual', () => {
    const key = generatePqKey()
    const back = readKeyFile(pqKeyToPem(key))
    expect(back.ed25519Pem).toBeNull()
    expect(back.pq?.publicKey).toBe(key.publicKey)
    expect(pqFingerprintOf(key.publicKey)).toMatch(/^([0-9a-f]{4}:){7}[0-9a-f]{4}$/)
    expect(() => readKeyFile(pqKeyToPem(key) + pqKeyToPem(generatePqKey()))).toThrow(/duas chaves ML-DSA-65/)
    if (nativeMlDsa()) expect(Buffer.from(pqKeyToPem(key).replace(/-----[^-]+-----|\s/g, ''), 'base64').length).toBe(54)
  })
})

describe('assinatura de plugin com ML-DSA-65', () => {
  it('a chave nova assina com as duas; mexer na pós-quântica invalida', async () => {
    const key = generateSigningKey()
    expect(key.publicKeyPq && key.fingerprintPq).toBeTruthy()
    const dir = plugin()
    const sig = await signPluginDir(dir, key.privateKeyPem, manifest)
    expect(sig).toMatchObject({ version: 1, algorithm: 'ed25519', publicKey: key.publicKey, pq: { algorithm: 'ml-dsa-65', publicKey: key.publicKeyPq } })
    write(dir, SIGNATURE_FILE, sig)
    expect(await verifyPluginDir(dir, manifest)).toEqual({ status: 'valid', publicKey: key.publicKey, fingerprint: key.fingerprint, publicKeyPq: key.publicKeyPq, fingerprintPq: key.fingerprintPq })

    // Outra chave ML-DSA no lugar: a assinatura é sobre ela, não confere.
    write(dir, SIGNATURE_FILE, { ...sig, pq: { ...sig.pq, publicKey: generatePqKey().publicKey } })
    expect(await verifyPluginDir(dir, manifest)).toMatchObject({ status: 'invalid', reason: 'a assinatura pós-quântica (ML-DSA-65) não confere' })
    // Trocar a Ed25519 também derruba a pós-quântica, que cobre as duas públicas.
    const other = await signPluginDir(dir, generateSigningKey().privateKeyPem, manifest)
    write(dir, SIGNATURE_FILE, { ...other, pq: sig.pq })
    expect(await verifyPluginDir(dir, manifest)).toMatchObject({ status: 'invalid', reason: 'a assinatura pós-quântica (ML-DSA-65) não confere' })
    write(dir, SIGNATURE_FILE, { ...sig, pq: { algorithm: 'falcon' } })
    expect(await verifyPluginDir(dir, manifest)).toMatchObject({ status: 'invalid', reason: 'a assinatura pós-quântica está num formato desconhecido' })
  })

  it('a chave antiga (só Ed25519) segue assinando, e o VVPost antigo confere a assinatura nova', async () => {
    const key = generateSigningKey()
    const dir = plugin()
    const old = await signPluginDir(dir, classicOnly(key.privateKeyPem), manifest)
    expect(old.pq).toBeUndefined()
    write(dir, SIGNATURE_FILE, old)
    expect(await verifyPluginDir(dir, manifest)).toEqual({ status: 'valid', publicKey: key.publicKey, fingerprint: key.fingerprint })
    // A assinatura nova é a antiga mais o campo pq: os campos que o VVPost antigo assina não mudam.
    const both = await signPluginDir(dir, key.privateKeyPem, manifest)
    expect({ ...both, pq: undefined }).toEqual({ ...old, pq: undefined })
  })

  it('quem confia numa chave com ML-DSA não aceita a mesma Ed25519 sem a pós-quântica', async () => {
    const userData = join(tmp, 'ud')
    const manager = new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200 })
    try {
      const key = generateSigningKey()
      const zip = async (dir: string): Promise<string> => {
        const file = join(tmp, `${basename(dir)}.zip`)
        writeFileSync(file, writeZip(['vvpost-plugin.json', 'index.js', SIGNATURE_FILE].map((f) => ({ path: f, data: readFileSync(join(dir, f)) }))))
        return file
      }
      const v1 = plugin('1.0.0')
      write(v1, SIGNATURE_FILE, await signPluginDir(v1, key.privateKeyPem, manifest))
      const first = await manager.previewArchive(await zip(v1))
      expect(first).toMatchObject({ canInstall: true, signature: { status: 'untrusted', fingerprint: key.fingerprint, fingerprintPq: key.fingerprintPq } })
      const catalog = await manager.install(first.id, { trustKey: true })
      expect(catalog.trustedKeys).toMatchObject([{ publicKey: key.publicKey, publicKeyPq: key.publicKeyPq }])

      // A versão nova só com a Ed25519 (a pós-quântica tirada): nem confiável, nem atualiza.
      const v2 = plugin('1.1.0')
      write(v2, SIGNATURE_FILE, await signPluginDir(v2, classicOnly(key.privateKeyPem), { id: 'acme-hello', version: '1.1.0' }))
      const stripped = await manager.previewArchive(await zip(v2))
      expect(stripped.signature).toMatchObject({ status: 'untrusted' })
      expect(stripped.canInstall).toBe(false)
      expect(stripped.problems).toEqual([`a versão instalada (1.0.0) trazia a assinatura pós-quântica ${key.fingerprintPq}; esta não a traz. Remova o plugin antes, se a troca for esperada`])

      write(v2, SIGNATURE_FILE, await signPluginDir(v2, key.privateKeyPem, { id: 'acme-hello', version: '1.1.0' }))
      expect(await manager.previewArchive(await zip(v2))).toMatchObject({ canInstall: true, replaces: '1.0.0', signature: { status: 'trusted' } })
    } finally {
      await manager.shutdown()
    }
  })
})

describe('index.sig.json com ML-DSA-65', () => {
  const URL_INDEX = 'https://espelho.vvpost.test/index.json'
  const bytes = Buffer.from(JSON.stringify({ version: 2, name: 'Comunidade', generatedAt: '2026-12-01T00:00:00Z', plugins: [] }))
  const curadoria = generateSigningKey()
  const keys = readKeyFile(curadoria.privateKeyPem)
  const ed = sign(null, Buffer.concat([Buffer.from('vvpost-plugin-index:v1\n'), bytes]), keys.ed25519Pem!).toString('base64')
  const pq = { algorithm: 'ml-dsa-65', publicKey: curadoria.publicKeyPq!, signature: pqSign(keys.pq!, Buffer.concat([Buffer.from(`vvpost-plugin-index:ml-dsa-65:v1\n${curadoria.publicKey}\n`), bytes])) }
  const load = (sig: unknown, pinnedKeyPq?: string) => {
    const fetcher: Fetcher = async (url) => {
      if (url === URL_INDEX) return bytes
      if (url.endsWith('index.sig.json')) return Buffer.from(JSON.stringify(sig))
      throw new Error(`404 ${url}`)
    }
    return loadIndex(URL_INDEX, { fetcher, pinnedKey: curadoria.publicKey!, ...(pinnedKeyPq && { pinnedKeyPq }) })
  }
  const base = { version: 1, algorithm: 'ed25519', publicKey: curadoria.publicKey, signature: ed }

  it('confere as duas quando vem o pq, e o exige quando a pública ML-DSA está fixada', async () => {
    expect((await load({ ...base, pq }, curadoria.publicKeyPq)).indexSignature).toBe('pinned')
    expect((await load({ ...base, pq })).indexSignature).toBe('pinned')
    // Sem a pública ML-DSA fixada, o índice só com a Ed25519 ainda vale (o índice de hoje).
    expect((await load(base)).indexSignature).toBe('pinned')
    await expect(load(base, curadoria.publicKeyPq)).rejects.toThrow('o índice não traz a assinatura pós-quântica (ML-DSA-65) que a curadoria exige')
    await expect(load({ ...base, pq }, generatePqKey().publicKey)).rejects.toThrow('o índice traz a assinatura pós-quântica de outra chave, não a da curadoria')
    await expect(load({ ...base, pq: { ...pq, signature: pqSign(keys.pq!, Buffer.from('outro')) } })).rejects.toThrow('a assinatura pós-quântica (ML-DSA-65) do índice não confere')
    await expect(load({ ...base, pq: { algorithm: 'ml-dsa-65' } })).rejects.toThrow('a assinatura pós-quântica do índice está num formato desconhecido')
  })
})

describe('chave ML-DSA-65 da curadoria fixada no app', () => {
  it('o índice publicado da Comunidade (cópia de 09/12) confere com as duas chaves fixadas', async () => {
    const { COMMUNITY_INDEX_KEY, COMMUNITY_INDEX_KEY_PQ } = await import('@vvpost/core/plugins/catalog')
    expect(pqFingerprintOf(COMMUNITY_INDEX_KEY_PQ!)).toBe('e751:15f5:be92:2ab2:ac62:dc18:cd7a:b187')
    const bytes = readFileSync(join(HERE, 'fixtures', 'pq', 'comunidade-index.json'))
    const sig = readFileSync(join(HERE, 'fixtures', 'pq', 'comunidade-index.sig.json'))
    const fetcher: Fetcher = async (url) => (url.endsWith('index.sig.json') ? sig : bytes)
    const loaded = await loadIndex('https://x.test/index.json', { fetcher, pinnedKey: COMMUNITY_INDEX_KEY!, pinnedKeyPq: COMMUNITY_INDEX_KEY_PQ! })
    expect(loaded.indexSignature).toBe('pinned')
    // Sem o campo pq (um índice velho, ou alguém que o tirou): recusado.
    const { pq: _pq, ...classic } = JSON.parse(sig.toString('utf8')) as Record<string, unknown>
    const stripped: Fetcher = async (url) => (url.endsWith('index.sig.json') ? Buffer.from(JSON.stringify(classic)) : bytes)
    await expect(loadIndex('https://x.test/index.json', { fetcher: stripped, pinnedKey: COMMUNITY_INDEX_KEY!, pinnedKeyPq: COMMUNITY_INDEX_KEY_PQ! })).rejects.toThrow('o índice não traz a assinatura pós-quântica (ML-DSA-65) que a curadoria exige')
  })

  it('plugin assinado pela curadoria precisa da ML-DSA dela; a assinatura publicada de um oficial confere', async () => {
    const { COMMUNITY_INDEX_KEY, COMMUNITY_INDEX_KEY_PQ, pinnedPqFor } = await import('@vvpost/core/plugins/catalog')
    expect(pinnedPqFor(COMMUNITY_INDEX_KEY)).toBe(COMMUNITY_INDEX_KEY_PQ)
    expect(pinnedPqFor(generateSigningKey().publicKey)).toBeUndefined()
    // Cópia de signatures/vvpost-driver-mysql/1.0.1.sig.json do vvpost-plugins, co-assinada em 09/12.
    const sig = JSON.parse(readFileSync(join(HERE, 'fixtures', 'pq', 'oficial-vvpost-driver-mysql-1.0.1.sig.json'), 'utf8')) as { plugin: { id: string; version: string }; files: Record<string, string>; publicKey: string; pq: { publicKey: string; signature: string } }
    expect(sig.publicKey).toBe(COMMUNITY_INDEX_KEY)
    expect(sig.pq.publicKey).toBe(COMMUNITY_INDEX_KEY_PQ)
    const files = Object.fromEntries(Object.keys(sig.files).sort().map((k) => [k, sig.files[k]]))
    const message = Buffer.from(`vvpost-plugin-signature:ml-dsa-65:v1\n${JSON.stringify({ plugin: sig.plugin, files, publicKey: sig.publicKey, publicKeyPq: sig.pq.publicKey })}`)
    expect(pqVerify(sig.pq.publicKey, message, sig.pq.signature)).toBe(true)
  })
})
