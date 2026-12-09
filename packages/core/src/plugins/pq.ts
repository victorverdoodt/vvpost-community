import { createHash, createPrivateKey, createPublicKey, randomBytes, sign, verify } from 'node:crypto'
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js'
import { t } from '../i18n'

/**
 * ML-DSA-65 (FIPS 204), a assinatura pós-quântica que acompanha a Ed25519 nas assinaturas de plugin e
 * do índice. Usa o node:crypto quando ele tem ML-DSA (Node 24.6+, Electron 44) e o @noble/post-quantum
 * quando não tem (Node 22): os dois seguem a FIPS 204 e se conferem um ao outro.
 *
 * A privada é guardada como a semente de 32 bytes (o ξ da FIPS 204), em PKCS#8 "seed" (o formato que o
 * OpenSSL 3.5 lê); a pública vai crua (1952 bytes) em base64.
 */

export const PQ_ALGORITHM = 'ml-dsa-65'
export const PQ_PUBLIC_KEY_BYTES = 1952
export const PQ_SIGNATURE_BYTES = 3309

const OID = '0609608648016503040312'
/** PKCS#8 com só a semente: SEQUENCE { 0, AlgorithmIdentifier(ML-DSA-65), OCTET STRING { [0] seed } }. */
const PKCS8_SEED_PREFIX = Buffer.from(`3034020100300b${OID}04228020`, 'hex')
const SPKI_PREFIX = Buffer.from(`308207b2300b${OID}038207a100`, 'hex')

let nativeSupport: boolean | undefined
/** O node:crypto deste processo tem ML-DSA-65? */
export function nativeMlDsa(): boolean {
  if (nativeSupport === undefined) {
    try {
      // Ler a chave não basta: o Node 22 com OpenSSL 3.5 lê ML-DSA, mas o sign() dele não assina.
      const key = createPrivateKey({ key: Buffer.concat([PKCS8_SEED_PREFIX, Buffer.alloc(32, 1)]), format: 'der', type: 'pkcs8' })
      const probe = Buffer.from('vvpost')
      nativeSupport = verify(null, probe, createPublicKey(key), sign(null, probe, key))
    } catch {
      nativeSupport = false
    }
  }
  return nativeSupport
}

/** Só para os testes: força o caminho do @noble (false) ou volta a detectar (undefined). */
export function setNativeMlDsaForTests(value: false | undefined): void {
  nativeSupport = value
}

export interface PqKey {
  /** Semente de 32 bytes. */
  seed: Buffer
  /** Pública crua em base64. */
  publicKey: string
}

function publicFromSeed(seed: Buffer): string {
  if (nativeMlDsa()) {
    const priv = createPrivateKey({ key: Buffer.concat([PKCS8_SEED_PREFIX, seed]), format: 'der', type: 'pkcs8' })
    return (createPublicKey(priv).export({ format: 'der', type: 'spki' }) as Buffer).subarray(SPKI_PREFIX.length).toString('base64')
  }
  return Buffer.from(ml_dsa65.keygen(new Uint8Array(seed)).publicKey).toString('base64')
}

export function generatePqKey(): PqKey {
  const seed = randomBytes(32)
  return { seed, publicKey: publicFromSeed(seed) }
}

export function pqKeyToPem(key: PqKey): string {
  const b64 = Buffer.concat([PKCS8_SEED_PREFIX, key.seed]).toString('base64')
  // i18n-ignore-next-line: cabeçalho do PEM, não texto da interface.
  return `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`
}

/** Lê um bloco PEM "PRIVATE KEY" de ML-DSA-65; null se o bloco for de outro algoritmo. */
export function pqKeyFromDer(der: Buffer): PqKey | null {
  if (der.length === PKCS8_SEED_PREFIX.length + 32 && der.subarray(0, PKCS8_SEED_PREFIX.length).equals(PKCS8_SEED_PREFIX)) {
    const seed = Buffer.from(der.subarray(PKCS8_SEED_PREFIX.length))
    return { seed, publicKey: publicFromSeed(seed) }
  }
  // Outras formas do PKCS#8 de ML-DSA (semente e expandida, como o OpenSSL exporta por padrão): só com o node:crypto.
  if (der.includes(Buffer.from(OID, 'hex'))) {
    if (!nativeMlDsa()) throw new Error(t('esta chave ML-DSA-65 só é lida com o Node 24; regrave com vvpost plugin keygen'))
    const priv = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' })
    const jwk = priv.export({ format: 'jwk' }) as { priv?: string }
    if (!jwk.priv) throw new Error(t('a chave ML-DSA-65 não traz a semente'))
    const seed = Buffer.from(jwk.priv, 'base64url')
    return { seed, publicKey: publicFromSeed(seed) }
  }
  return null
}

export function pqSign(key: PqKey, message: Buffer): string {
  if (nativeMlDsa()) {
    const priv = createPrivateKey({ key: Buffer.concat([PKCS8_SEED_PREFIX, key.seed]), format: 'der', type: 'pkcs8' })
    return sign(null, message, priv).toString('base64')
  }
  const { secretKey } = ml_dsa65.keygen(new Uint8Array(key.seed))
  return Buffer.from(ml_dsa65.sign(new Uint8Array(message), secretKey)).toString('base64')
}

export function pqVerify(publicKey: string, message: Buffer, signature: string): boolean {
  const pub = Buffer.from(publicKey, 'base64')
  const sig = Buffer.from(signature, 'base64')
  if (pub.length !== PQ_PUBLIC_KEY_BYTES || sig.length !== PQ_SIGNATURE_BYTES) return false
  try {
    if (nativeMlDsa()) return verify(null, message, createPublicKey({ key: Buffer.concat([SPKI_PREFIX, pub]), format: 'der', type: 'spki' }), sig)
    return ml_dsa65.verify(new Uint8Array(sig), new Uint8Array(message), new Uint8Array(pub))
  } catch {
    return false
  }
}

/** Impressão digital da pública ML-DSA, no mesmo formato da Ed25519. */
export function pqFingerprintOf(publicKey: string): string {
  const hex = createHash('sha256').update(Buffer.from(publicKey, 'base64')).digest('hex').slice(0, 32)
  return hex.match(/.{4}/g)!.join(':')
}

/**
 * Os blocos "PRIVATE KEY" de um arquivo de chave: a Ed25519 (obrigatória para assinar) e, quando houver,
 * a ML-DSA-65. Um arquivo antigo, só com a Ed25519, continua valendo.
 */
export function readKeyFile(text: string): { ed25519Pem: string | null; pq: PqKey | null } {
  let ed25519Pem: string | null = null
  let pq: PqKey | null = null
  for (const m of text.matchAll(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/g)) {
    const der = Buffer.from(m[0].replace(/-----[^-]+-----|\s/g, ''), 'base64')
    const asPq = pqKeyFromDer(der)
    if (asPq) {
      if (pq) throw new Error(t('o arquivo de chave tem duas chaves ML-DSA-65'))
      pq = asPq
      continue
    }
    if (ed25519Pem) throw new Error(t('o arquivo de chave tem duas chaves Ed25519'))
    ed25519Pem = `${m[0]}\n`
  }
  return { ed25519Pem, pq }
}
