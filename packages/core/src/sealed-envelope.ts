import { createHash, createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, type KeyObject } from 'node:crypto'
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js'
import { t } from './i18n'

/**
 * O envelope com que o VVBuilder passa credenciais entre máquinas (worker/vvbuilder_worker/seal.mjs e o
 * static/envelope.js do painel), feito no VVPost para vvpost.secrets.seal: o valor sai do cofre local já cifrado para
 * a chave pública de cada destinatário e a página de plugin só vê o envelope.
 *
 * v1: X25519 (chave efêmera) + HKDF-SHA256 + AES-256-GCM.
 * v2 (pós-quântico): com a chave ML-KEM-768 do destino, o segredo do ML-KEM entra no HKDF junto do X25519, e as duas
 * chaves do destino e o texto cifrado do ML-KEM entram no rótulo. O ML-KEM é o do @noble/post-quantum (FIPS 203), o
 * mesmo do painel do VVBuilder, para não depender do node:crypto ter ML-KEM.
 */

export const SEAL_FORMAT = 'vvbuilder-handoff'

export interface SealRecipient {
  /** Nome do destinatário (o worker): a chave do envelope na resposta. */
  id: string
  /** X25519 crua (32 bytes) em base64. */
  publicKey: string
  /** ML-KEM-768 crua (1184 bytes) em base64: com ela, o envelope sai v2. */
  publicKeyPq?: string
}

export interface SealedEnvelope {
  v: 1 | 2
  epk: string
  ct?: string
  iv: string
  data: string
  tag: string
}

const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex')
const B64 = /^[A-Za-z0-9+/]+={0,2}$/

function decode(text: unknown, bytes: number, what: string): Buffer {
  const out = typeof text === 'string' && B64.test(text) ? Buffer.from(text, 'base64') : null
  if (!out || out.length !== bytes) throw new Error(t('{what} inválida: precisa de {bytes} bytes em base64.', { what, bytes }))
  return out
}

const x25519Public = (raw: Buffer): KeyObject => createPublicKey({ key: Buffer.concat([X25519_SPKI, raw]), format: 'der', type: 'spki' })
const rawPublic = (key: KeyObject): Buffer => key.export({ format: 'der', type: 'spki' }).subarray(-32)
const fingerprint = (b64: string): string => createHash('sha256').update(Buffer.from(b64, 'base64')).digest('base64')

/** Confere a chave X25519 (e a ML-KEM, se veio) de um destinatário; lança com o motivo. */
export function checkRecipient(r: SealRecipient): void {
  decode(r.publicKey, 32, t('Chave pública X25519 de {id}', { id: r.id }))
  if (r.publicKeyPq !== undefined) decode(r.publicKeyPq, 1184, t('Chave pública ML-KEM-768 de {id}', { id: r.id }))
}

/** Cifra `plain` (vai como JSON) para um destinatário. */
export function seal(recipient: SealRecipient, plain: unknown): SealedEnvelope {
  const recipientKey = x25519Public(decode(recipient.publicKey, 32, t('Chave pública X25519 de {id}', { id: recipient.id })))
  const eph = generateKeyPairSync('x25519')
  const epk = rawPublic(eph.publicKey).toString('base64')
  const ssDh = diffieHellman({ privateKey: eph.privateKey, publicKey: recipientKey })
  let ikm: Buffer = ssDh
  let info = `vvbuilder-handoff|${epk}|${recipient.publicKey}`
  let ct: string | undefined
  if (recipient.publicKeyPq !== undefined) {
    const kem = ml_kem768.encapsulate(decode(recipient.publicKeyPq, 1184, t('Chave pública ML-KEM-768 de {id}', { id: recipient.id })))
    ct = Buffer.from(kem.cipherText).toString('base64')
    ikm = Buffer.concat([Buffer.from(kem.sharedSecret), ssDh])
    // O texto cifrado e a chave ML-KEM entram pelo SHA-256: o info do HKDF do Node aceita até 1024 bytes.
    info = `vvbuilder-handoff-v2|${epk}|${fingerprint(ct)}|${recipient.publicKey}|${fingerprint(recipient.publicKeyPq)}`
  }
  const key = Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), Buffer.from(info), 32))
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(plain), 'utf8'), cipher.final()])
  const rest = { iv: iv.toString('base64'), data: data.toString('base64'), tag: cipher.getAuthTag().toString('base64') }
  return ct ? { v: 2, epk, ct, ...rest } : { v: 1, epk, ...rest }
}
