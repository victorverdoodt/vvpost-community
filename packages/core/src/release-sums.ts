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

/** Chave Ed25519 de release (base64 crua), criada pelo Victor em 09/12/2026; impressão digital b426:a6ed:b99a:0c34:4a51:d18f:ba95:2512. */
export const RELEASE_KEY: string | undefined = 'iEcuegboBClQ2yVQ4zm5poa/QIYD0qCcdtY/W9GdKtk='
/** Chave ML-DSA-65 de release (base64 crua, 1952 bytes); impressão digital b870:f148:64f7:ce02:eb05:fb85:0ad8:0eb9. */
export const RELEASE_KEY_PQ: string | undefined =
  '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' +
  '1VQ='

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
