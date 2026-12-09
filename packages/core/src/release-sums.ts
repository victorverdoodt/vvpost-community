import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir, stat } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { fingerprintOf, publicKeyObject } from './plugins/signature'
import { PQ_ALGORITHM, pqFingerprintOf, pqSign, pqVerify, readKeyFile } from './plugins/pq'
import { t } from './i18n'

/**
 * O SHA256SUMS.txt das releases do VVPost, assinado com Ed25519 e ML-DSA-65 (as duas obrigatórias) em
 * SHA256SUMS.txt.sig.json. Quem baixa um instalador confere com `vvpost release verify <pasta>`: a assinatura
 * das somas contra as chaves de release fixadas aqui e o SHA-256 de cada arquivo da pasta que aparece nas somas.
 *
 * A chave de release é só desta finalidade (não é a da curadoria dos plugins); o contexto de cada assinatura
 * a separa de qualquer outra mensagem assinada pelo VVPost.
 */

export const SUMS_FILE = 'SHA256SUMS.txt'
export const SUMS_SIGNATURE_FILE = 'SHA256SUMS.txt.sig.json'

/** Chave Ed25519 de release (base64 crua). Enquanto não houver, `release verify` pede a chave por --key. */
export const RELEASE_KEY: string | undefined = undefined
/** Chave ML-DSA-65 de release (base64 crua, 1952 bytes). */
export const RELEASE_KEY_PQ: string | undefined = undefined

const CONTEXT = 'vvpost-release-sums:ed25519:v1\n'
const CONTEXT_PQ = 'vvpost-release-sums:ml-dsa-65:v1\n'

export interface SumsSignature {
  version: 1
  algorithm: 'ed25519'
  publicKey: string
  signature: string
  pq: { algorithm: typeof PQ_ALGORITHM; publicKey: string; signature: string }
}

function messagePq(edPublicKey: string, sums: Buffer): Buffer {
  return Buffer.concat([Buffer.from(`${CONTEXT_PQ}${edPublicKey}\n`), sums])
}

/** Assina os bytes do SHA256SUMS.txt com o arquivo de chave (PEM com a Ed25519 e a ML-DSA-65, as duas exigidas). */
export function signSums(sums: Buffer, keyFile: string): SumsSignature {
  const keys = readKeyFile(keyFile)
  if (!keys.ed25519Pem || !keys.pq) throw new Error(t('a chave de release precisa ter a Ed25519 e a ML-DSA-65 (vvpost plugin keygen)'))
  const key = createPrivateKey(keys.ed25519Pem)
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(t('a chave de release precisa ter a Ed25519 e a ML-DSA-65 (vvpost plugin keygen)'))
  const publicKey = (createPublicKey(key).export({ format: 'der', type: 'spki' }) as Buffer).subarray(12).toString('base64')
  return {
    version: 1,
    algorithm: 'ed25519',
    publicKey,
    signature: sign(null, Buffer.concat([Buffer.from(CONTEXT), sums]), key).toString('base64'),
    pq: { algorithm: PQ_ALGORITHM, publicKey: keys.pq.publicKey, signature: pqSign(keys.pq, messagePq(publicKey, sums)) }
  }
}

export interface TrustedReleaseKeys {
  publicKey: string
  publicKeyPq: string
}

/** As chaves fixadas no VVPost, ou null enquanto a chave de release não foi criada. */
export function pinnedReleaseKeys(): TrustedReleaseKeys | null {
  return RELEASE_KEY && RELEASE_KEY_PQ ? { publicKey: RELEASE_KEY, publicKeyPq: RELEASE_KEY_PQ } : null
}

/** Confere a assinatura das somas; lança com o motivo quando não confere. */
export function verifySums(sums: Buffer, sigText: string, trusted: TrustedReleaseKeys): void {
  let sig: Partial<SumsSignature>
  try {
    sig = JSON.parse(sigText) as Partial<SumsSignature>
  } catch {
    throw new Error(t('{file} não é JSON', { file: SUMS_SIGNATURE_FILE }))
  }
  if (sig.version !== 1 || sig.algorithm !== 'ed25519' || typeof sig.publicKey !== 'string' || typeof sig.signature !== 'string')
    throw new Error(t('{file} num formato desconhecido', { file: SUMS_SIGNATURE_FILE }))
  if (sig.publicKey !== trusted.publicKey) throw new Error(t('as somas foram assinadas por outra chave ({fingerprint}), não pela de release', { fingerprint: fingerprintOf(sig.publicKey) }))
  let ok = false
  try {
    ok = verify(null, Buffer.concat([Buffer.from(CONTEXT), sums]), publicKeyObject(sig.publicKey), Buffer.from(sig.signature, 'base64'))
  } catch {
    ok = false
  }
  if (!ok) throw new Error(t('a assinatura Ed25519 das somas não confere'))
  const pq = sig.pq
  if (!pq) throw new Error(t('as somas não trazem a assinatura pós-quântica (ML-DSA-65)'))
  if (pq.algorithm !== PQ_ALGORITHM || typeof pq.publicKey !== 'string' || typeof pq.signature !== 'string')
    throw new Error(t('a assinatura pós-quântica das somas está num formato desconhecido'))
  if (pq.publicKey !== trusted.publicKeyPq) throw new Error(t('as somas trazem a assinatura pós-quântica de outra chave ({fingerprint})', { fingerprint: pqFingerprintOf(pq.publicKey) }))
  if (!pqVerify(pq.publicKey, messagePq(sig.publicKey, sums), pq.signature)) throw new Error(t('a assinatura pós-quântica (ML-DSA-65) das somas não confere'))
}

/** Linhas do sha256sum: "<hex>  <arquivo>" (o "*" do modo binário também vale). */
export function parseSums(sums: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of sums.split(/\r?\n/)) {
    if (!line.trim()) continue
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line)
    if (!m) throw new Error(t('linha que não é do sha256sum em {file}: {line}', { file: SUMS_FILE, line: line.slice(0, 80) }))
    out.set(m[2]!, m[1]!)
  }
  return out
}

function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(file)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

export interface ReleaseCheck {
  /** Arquivos da pasta que aparecem nas somas e conferem. */
  matched: string[]
  /** Arquivos da pasta que aparecem nas somas e não conferem. */
  mismatched: string[]
}

/**
 * Confere uma pasta com SHA256SUMS.txt e SHA256SUMS.txt.sig.json (ou o caminho de um dos dois): a assinatura e o
 * hash de cada arquivo da pasta que as somas listam. Lança se a assinatura não conferir.
 */
export async function verifyReleaseDir(target: string, trusted: TrustedReleaseKeys): Promise<ReleaseCheck> {
  const dir = (await stat(target)).isDirectory() ? target : dirname(target)
  const sums = await readFile(join(dir, SUMS_FILE)).catch(() => {
    throw new Error(t('não há {file} em {dir}', { file: SUMS_FILE, dir }))
  })
  const sig = await readFile(join(dir, SUMS_SIGNATURE_FILE), 'utf8').catch(() => {
    throw new Error(t('não há {file} em {dir}', { file: SUMS_SIGNATURE_FILE, dir }))
  })
  verifySums(sums, sig, trusted)
  const listed = parseSums(sums.toString('utf8'))
  const result: ReleaseCheck = { matched: [], mismatched: [] }
  for (const name of (await readdir(dir)).sort()) {
    const expected = listed.get(name)
    if (!expected || basename(name) !== name) continue
    const hash = await sha256File(join(dir, name))
    ;(hash === expected ? result.matched : result.mismatched).push(name)
  }
  return result
}
