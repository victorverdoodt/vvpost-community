#!/usr/bin/env node
// Assina o SHA256SUMS.txt de uma release com a chave de release (Ed25519 + ML-DSA-65) e grava
// SHA256SUMS.txt.sig.json ao lado. Roda no job da GitHub Release, sem node_modules: no Node 24 o node:crypto
// tem ML-DSA; sem ele (Node 22, nos testes) usa o @noble/post-quantum do repositório.
// O formato é o de packages/core/src/release-sums.ts (o teste confere um contra o outro).
//
// Uso: RELEASE_SIGNING_KEY="<arquivo de chave PEM>" node scripts/sign-sums.mjs dist/SHA256SUMS.txt
import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'

const CONTEXT = 'vvpost-release-sums:ed25519:v1\n'
const CONTEXT_PQ = 'vvpost-release-sums:ml-dsa-65:v1\n'
const OID = '0609608648016503040312'
const PKCS8_SEED_PREFIX = Buffer.from(`3034020100300b${OID}04228020`, 'hex')
const SPKI_PQ_PREFIX = Buffer.from(`308207b2300b${OID}038207a100`, 'hex')
const SPKI_ED_PREFIX_LEN = 12

const file = process.argv[2]
const keyText = process.env.RELEASE_SIGNING_KEY
if (!file) {
  console.error('uso: node scripts/sign-sums.mjs <SHA256SUMS.txt>')
  process.exit(2)
}
if (!keyText) {
  console.error('RELEASE_SIGNING_KEY ausente')
  process.exit(2)
}

let ed = null
let seed = null
for (const m of keyText.matchAll(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----/g)) {
  const der = Buffer.from(m[0].replace(/-----[^-]+-----|\s/g, ''), 'base64')
  if (der.length === PKCS8_SEED_PREFIX.length + 32 && der.subarray(0, PKCS8_SEED_PREFIX.length).equals(PKCS8_SEED_PREFIX)) seed = der.subarray(PKCS8_SEED_PREFIX.length)
  else ed = createPrivateKey(m[0])
}
if (!ed || ed.asymmetricKeyType !== 'ed25519' || !seed) {
  console.error('a chave de release precisa ter a Ed25519 e a ML-DSA-65 (semente), como o vvpost plugin keygen grava')
  process.exit(2)
}

async function pqSigner() {
  try {
    const key = createPrivateKey({ key: Buffer.concat([PKCS8_SEED_PREFIX, seed]), format: 'der', type: 'pkcs8' })
    const probe = Buffer.from('vvpost')
    if (verify(null, probe, createPublicKey(key), sign(null, probe, key))) {
      const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).subarray(SPKI_PQ_PREFIX.length).toString('base64')
      return { publicKey, sign: (msg) => sign(null, msg, key).toString('base64') }
    }
  } catch {
    // sem ML-DSA no node:crypto: vai para o @noble
  }
  const { ml_dsa65 } = await import('@noble/post-quantum/ml-dsa.js')
  const keys = ml_dsa65.keygen(new Uint8Array(seed))
  return { publicKey: Buffer.from(keys.publicKey).toString('base64'), sign: (msg) => Buffer.from(ml_dsa65.sign(new Uint8Array(msg), keys.secretKey)).toString('base64') }
}

const sums = readFileSync(file)
const publicKey = createPublicKey(ed).export({ format: 'der', type: 'spki' }).subarray(SPKI_ED_PREFIX_LEN).toString('base64')
const pq = await pqSigner()
const out = {
  version: 1,
  algorithm: 'ed25519',
  publicKey,
  signature: sign(null, Buffer.concat([Buffer.from(CONTEXT), sums]), ed).toString('base64'),
  pq: { algorithm: 'ml-dsa-65', publicKey: pq.publicKey, signature: pq.sign(Buffer.concat([Buffer.from(`${CONTEXT_PQ}${publicKey}\n`), sums])) }
}
writeFileSync(`${file}.sig.json`, `${JSON.stringify(out, null, 2)}\n`)
console.log(`Assinado: ${file}.sig.json`)
