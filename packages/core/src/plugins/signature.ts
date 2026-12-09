import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { t } from '../i18n'
import { generatePqKey, PQ_ALGORITHM, pqFingerprintOf, pqKeyToPem, pqSign, pqVerify, readKeyFile } from './pq'

/**
 * Assinatura de plugins: `vvpost-plugin.sig.json` na raiz do plugin lista o SHA-256 de cada
 * arquivo e traz uma assinatura Ed25519 sobre essa lista, o id e a versão. Conferir é
 * recalcular os hashes (nenhum arquivo a mais, a menos ou diferente) e checar a assinatura
 * com a chave pública que vem no arquivo; confiar na chave é com o usuário (ou com o
 * registro, que pode fixar a chave de cada plugin).
 *
 * Assinatura pós-quântica: com uma chave ML-DSA-65 no arquivo de chave, o mesmo arquivo ganha o campo
 * `pq`, uma ML-DSA-65 sobre os mesmos hashes, o id, a versão e as duas públicas. As duas precisam
 * conferir. O VVPost antigo ignora o campo e confere só a Ed25519; quem fixa a pública ML-DSA (a
 * curadoria, ou uma chave confiável que a tem) exige o campo, para ninguém tirá-lo.
 */

export const SIGNATURE_FILE = 'vvpost-plugin.sig.json'
/** O que o app grava na pasta instalada (origem e assinatura conferida); fora da assinatura. */
export const INSTALL_RECORD = '.vvpost-install.json'
const CONTEXT = 'vvpost-plugin-signature:v1\n'
const CONTEXT_PQ = 'vvpost-plugin-signature:ml-dsa-65:v1\n'

export interface PqSignature {
  algorithm: 'ml-dsa-65'
  /** Pública ML-DSA-65 crua (1952 bytes) em base64. */
  publicKey: string
  /** ML-DSA-65 sobre CONTEXT_PQ + JSON canônico (plugin, arquivos e as duas públicas), em base64. */
  signature: string
}

export interface SignatureFile {
  version: 1
  algorithm: 'ed25519'
  /** Chave pública Ed25519 crua (32 bytes) em base64. */
  publicKey: string
  plugin: { id: string; version: string }
  /** Caminho relativo com "/" → SHA-256 em hex. */
  files: Record<string, string>
  /** Ed25519 sobre CONTEXT + JSON canônico dos campos acima, em base64. */
  signature: string
  /** A assinatura ML-DSA-65 que acompanha a Ed25519, quando o autor tem a chave pós-quântica. */
  pq?: PqSignature
}

export type SignatureCheck =
  | { status: 'unsigned' }
  | { status: 'invalid'; reason: string }
  | { status: 'valid'; publicKey: string; fingerprint: string; publicKeyPq?: string; fingerprintPq?: string }

/** Impressão digital de uma chave pública: SHA-256 da chave crua, 16 bytes em grupos de 4 hex. */
export function fingerprintOf(publicKey: string): string {
  const hex = createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex').slice(0, 32)
  return hex.match(/.{4}/g)!.join(':')
}

function canonical(file: Omit<SignatureFile, 'signature' | 'pq'>): Buffer {
  const files = Object.fromEntries(Object.keys(file.files).sort().map((k) => [k, file.files[k]]))
  return Buffer.from(
    CONTEXT + JSON.stringify({ version: file.version, algorithm: file.algorithm, publicKey: file.publicKey, plugin: { id: file.plugin.id, version: file.plugin.version }, files }),
    'utf8'
  )
}

function canonicalPq(file: Omit<SignatureFile, 'signature' | 'pq'>, publicKeyPq: string): Buffer {
  const files = Object.fromEntries(Object.keys(file.files).sort().map((k) => [k, file.files[k]]))
  return Buffer.from(
    CONTEXT_PQ + JSON.stringify({ plugin: { id: file.plugin.id, version: file.plugin.version }, files, publicKey: file.publicKey, publicKeyPq }),
    'utf8'
  )
}

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')

export function publicKeyObject(raw: string): KeyObject {
  const bytes = Buffer.from(raw, 'base64')
  if (bytes.length !== 32) throw new Error(t('chave pública Ed25519 precisa ter 32 bytes'))
  return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, bytes]), format: 'der', type: 'spki' })
}

function rawPublicKey(key: KeyObject): string {
  return (key.export({ format: 'der', type: 'spki' }) as Buffer).subarray(SPKI_PREFIX.length).toString('base64')
}

export interface GeneratedKey {
  /** O arquivo de chave: um bloco PEM (PKCS#8) por algoritmo. */
  privateKeyPem: string
  publicKey?: string
  fingerprint?: string
  publicKeyPq?: string
  fingerprintPq?: string
}

/**
 * Par de chaves novo: Ed25519 e ML-DSA-65 no mesmo arquivo (as públicas cruas em base64). `only`
 * gera uma só: a ML-DSA-65 sozinha serve para acrescentar a pós-quântica a uma chave Ed25519 que já existe.
 */
export function generateSigningKey(): GeneratedKey & { publicKey: string; fingerprint: string; publicKeyPq: string; fingerprintPq: string }
export function generateSigningKey(only: 'ed25519'): GeneratedKey & { publicKey: string; fingerprint: string }
export function generateSigningKey(only?: 'ed25519' | 'ml-dsa-65'): GeneratedKey
export function generateSigningKey(only?: 'ed25519' | 'ml-dsa-65'): GeneratedKey {
  const out: GeneratedKey = { privateKeyPem: '' }
  if (only !== PQ_ALGORITHM) {
    const { privateKey, publicKey } = generateKeyPairSync('ed25519')
    const raw = rawPublicKey(publicKey)
    Object.assign(out, { privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }) as string, publicKey: raw, fingerprint: fingerprintOf(raw) })
  }
  if (only !== 'ed25519') {
    const pq = generatePqKey()
    Object.assign(out, { privateKeyPem: out.privateKeyPem + pqKeyToPem(pq), publicKeyPq: pq.publicKey, fingerprintPq: pqFingerprintOf(pq.publicKey) })
  }
  return out
}

/** Os arquivos do plugin (sem .git e sem o próprio arquivo de assinatura), com "/". */
export async function listPluginFiles(dir: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (path: string, prefix: string): Promise<void> => {
    for (const e of await readdir(path, { withFileTypes: true })) {
      if (e.name === '.git') continue
      const rel = prefix ? `${prefix}/${e.name}` : e.name
      if (e.isDirectory()) await walk(join(path, e.name), rel)
      else if (e.isFile() && rel !== SIGNATURE_FILE && rel !== INSTALL_RECORD) out.push(rel)
      else if (!e.isFile() && !e.isDirectory()) throw new Error(t('{rel}: só arquivos e pastas podem ser assinados', { rel }))
    }
  }
  await walk(dir, '')
  return out.sort()
}

async function digests(dir: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  for (const rel of await listPluginFiles(dir)) files[rel] = createHash('sha256').update(await readFile(join(dir, ...rel.split('/')))).digest('hex')
  return files
}

/**
 * Assina a pasta com o arquivo de chave (PEM: a Ed25519 e, se houver, a ML-DSA-65) e devolve o
 * conteúdo de vvpost-plugin.sig.json.
 */
export async function signPluginDir(dir: string, privateKeyPem: string, plugin: { id: string; version: string }): Promise<SignatureFile> {
  const keys = readKeyFile(privateKeyPem)
  if (!keys.ed25519Pem) throw new Error(t('a chave de assinatura precisa ser Ed25519 (vvpost plugin keygen)'))
  const key = createPrivateKey(keys.ed25519Pem)
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(t('a chave de assinatura precisa ser Ed25519 (vvpost plugin keygen)'))
  const body: Omit<SignatureFile, 'signature' | 'pq'> = {
    version: 1,
    algorithm: 'ed25519',
    publicKey: rawPublicKey(createPublicKey(key)),
    plugin: { id: plugin.id, version: plugin.version },
    files: await digests(dir)
  }
  const signed: SignatureFile = { ...body, signature: sign(null, canonical(body), key).toString('base64') }
  if (keys.pq) signed.pq = { algorithm: PQ_ALGORITHM, publicKey: keys.pq.publicKey, signature: pqSign(keys.pq, canonicalPq(body, keys.pq.publicKey)) }
  return signed
}

/** Confere a assinatura de uma pasta contra o id e a versão do manifesto. */
export async function verifyPluginDir(dir: string, plugin: { id: string; version: string }): Promise<SignatureCheck> {
  let text: string
  try {
    text = await readFile(join(dir, SIGNATURE_FILE), 'utf8')
  } catch {
    return { status: 'unsigned' }
  }
  let file: SignatureFile
  try {
    file = JSON.parse(text) as SignatureFile
  } catch {
    return { status: 'invalid', reason: t('{SIGNATURE_FILE} não é JSON', { SIGNATURE_FILE }) }
  }
  if (file?.version !== 1 || file.algorithm !== 'ed25519' || typeof file.publicKey !== 'string' || typeof file.signature !== 'string' || !file.files || typeof file.files !== 'object') {
    return { status: 'invalid', reason: t('{file} num formato desconhecido', { file: SIGNATURE_FILE }) }
  }
  if (file.plugin?.id !== plugin.id || file.plugin?.version !== plugin.version) {
    return { status: 'invalid', reason: t('a assinatura é de {id}@{version}, não de {id3}@{version4}', { id: file.plugin?.id, version: file.plugin?.version, id3: plugin.id, version4: plugin.version }) }
  }
  let ok: boolean
  try {
    ok = verify(null, canonical(file), publicKeyObject(file.publicKey), Buffer.from(file.signature, 'base64'))
  } catch (err) {
    return { status: 'invalid', reason: t('assinatura ilegível ({message})', { message: (err as Error).message }) }
  }
  if (!ok) return { status: 'invalid', reason: t('a assinatura não confere com a chave') }
  const pq = file.pq
  if (pq !== undefined) {
    if (!pq || pq.algorithm !== PQ_ALGORITHM || typeof pq.publicKey !== 'string' || typeof pq.signature !== 'string') {
      return { status: 'invalid', reason: t('a assinatura pós-quântica está num formato desconhecido') }
    }
    if (!pqVerify(pq.publicKey, canonicalPq(file, pq.publicKey), pq.signature)) return { status: 'invalid', reason: t('a assinatura pós-quântica (ML-DSA-65) não confere') }
  }
  const actual = await digests(dir)
  const signed = new Set(Object.keys(file.files))
  for (const [rel, hash] of Object.entries(actual)) {
    if (!signed.has(rel)) return { status: 'invalid', reason: t('{rel} não está na assinatura (arquivo acrescentado)', { rel }) }
    if (file.files[rel] !== hash) return { status: 'invalid', reason: t('{rel} mudou depois da assinatura', { rel }) }
    signed.delete(rel)
  }
  const [missing] = signed
  if (missing !== undefined) return { status: 'invalid', reason: t('{missing} está na assinatura mas falta no plugin', { missing }) }
  return {
    status: 'valid',
    publicKey: file.publicKey,
    fingerprint: fingerprintOf(file.publicKey),
    ...(pq && { publicKeyPq: pq.publicKey, fingerprintPq: pqFingerprintOf(pq.publicKey) })
  }
}
