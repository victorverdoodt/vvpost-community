import { createDecipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, createHash, type KeyObject } from 'node:crypto'
import { ml_kem768 } from '@noble/post-quantum/ml-kem.js'
import { describe, expect, it } from 'vitest'
import { checkRecipient, seal, type SealedEnvelope } from '@vvpost/core/sealed-envelope'

// O open do worker/vvbuilder_worker/seal.mjs do VVBuilder, reescrito aqui para conferir o formato de ponta a ponta.
const raw = (key: KeyObject) => key.export({ format: 'der', type: 'spki' }).subarray(-32)
const pub = (b64: string) => createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from(b64, 'base64')]), format: 'der', type: 'spki' })
const impressao = (b64: string) => createHash('sha256').update(Buffer.from(b64, 'base64')).digest('base64')

function open(s: SealedEnvelope, keys: { privateKey: KeyObject; publicKeyPq?: string; secretKeyPq?: Uint8Array }): unknown {
  const mine = raw(createPublicKey(keys.privateKey)).toString('base64')
  const ssDh = diffieHellman({ privateKey: keys.privateKey, publicKey: pub(s.epk) })
  let key: Buffer
  if (s.v === 2) {
    const ssKem = ml_kem768.decapsulate(Buffer.from(s.ct!, 'base64'), keys.secretKeyPq!)
    key = Buffer.from(hkdfSync('sha256', Buffer.concat([Buffer.from(ssKem), ssDh]), Buffer.alloc(0), Buffer.from(`vvbuilder-handoff-v2|${s.epk}|${impressao(s.ct!)}|${mine}|${impressao(keys.publicKeyPq!)}`), 32))
  } else {
    key = Buffer.from(hkdfSync('sha256', ssDh, Buffer.alloc(0), Buffer.from(`vvbuilder-handoff|${s.epk}|${mine}`), 32))
  }
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(s.iv, 'base64'))
  d.setAuthTag(Buffer.from(s.tag, 'base64'))
  return JSON.parse(Buffer.concat([d.update(Buffer.from(s.data, 'base64')), d.final()]).toString('utf8'))
}

function worker(pq: boolean) {
  const { publicKey, privateKey } = generateKeyPairSync('x25519')
  const kem = pq ? ml_kem768.keygen() : null
  return {
    recipient: { id: pq ? 'worker-pq' : 'worker-1', publicKey: raw(publicKey).toString('base64'), ...(kem && { publicKeyPq: Buffer.from(kem.publicKey).toString('base64') }) },
    keys: { privateKey, ...(kem && { publicKeyPq: Buffer.from(kem.publicKey).toString('base64'), secretKeyPq: kem.secretKey }) }
  }
}

describe('envelope do VVBuilder (vvpost.secrets.seal)', () => {
  it('v1 com só a X25519: o worker abre e lê { nome: valor }', () => {
    const w = worker(false)
    const env = seal(w.recipient, { 'ANTHROPIC_API_KEY@cliente:acme': 'sk-ant-teste' })
    expect(env.v).toBe(1)
    expect(env.ct).toBeUndefined()
    expect(open(env, w.keys)).toEqual({ 'ANTHROPIC_API_KEY@cliente:acme': 'sk-ant-teste' })
  })

  it('v2 com a ML-KEM-768: o worker abre, e o tamanho cabe no que o orquestrador aceita', () => {
    const w = worker(true)
    const env = seal(w.recipient, { 'ANTHROPIC_API_KEY@empresa': 'sk-ant-teste' })
    expect(env.v).toBe(2)
    // valid_envelope do orquestrador: epk ≤ 64, iv ≤ 32, tag ≤ 32, ct ≤ 1452 caracteres em base64.
    expect([env.epk.length <= 64, env.iv.length <= 32, env.tag.length <= 32, env.ct!.length <= 1452]).toEqual([true, true, true, true])
    expect(open(env, w.keys)).toEqual({ 'ANTHROPIC_API_KEY@empresa': 'sk-ant-teste' })
  })

  it('cada envelope é de um destinatário só: outro worker não abre', () => {
    const a = worker(false)
    const b = worker(false)
    expect(() => open(seal(a.recipient, { X: 'y' }), b.keys)).toThrow()
  })

  it('chave pública com tamanho errado é recusada antes de cifrar', () => {
    expect(() => checkRecipient({ id: 'w', publicKey: Buffer.alloc(31).toString('base64') })).toThrow(/32 bytes/)
    expect(() => checkRecipient({ id: 'w', publicKey: Buffer.alloc(32).toString('base64'), publicKeyPq: 'abc' })).toThrow(/1184 bytes/)
    expect(() => seal({ id: 'w', publicKey: 'não é base64' }, {})).toThrow(/X25519/)
  })

  it('o AES-GCM separa a etiqueta como o seal.mjs (16 bytes)', () => {
    const env = seal(worker(false).recipient, { A: 'b' })
    expect(Buffer.from(env.tag, 'base64').length).toBe(16)
    expect(Buffer.from(env.iv, 'base64').length).toBe(12)
  })
})
