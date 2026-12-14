#!/usr/bin/env node
// Teste ponta a ponta do TLS pós-quântico no app real (Electron, BoringSSL): a resposta de um servidor
// que fala X25519MLKEM768 mostra PQ, a de um só X25519 mostra só "TLS 1.3", e com "Exigir TLS
// pós-quântico" em Configurações › Rede o servidor só clássico vira erro de TLS com o motivo.
// Uso: npm run build && node scripts/e2e-tls-pq.mjs (Linux sem display: xvfb-run -a ...)
// VVPOST_E2E_SHOTS=<pasta> grava capturas.
import 'reflect-metadata'
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:https'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as x509 from '@peculiar/x509'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const shots = process.env.VVPOST_E2E_SHOTS
if (shots) mkdirSync(shots, { recursive: true })

// Certificado autoassinado só em memória (a verificação fica desligada no teste).
x509.cryptoProvider.set(webcrypto)
const alg = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }
const keys = await webcrypto.subtle.generateKey(alg, true, ['sign', 'verify'])
const cert = await x509.X509CertificateGenerator.createSelfSigned({
  serialNumber: '01',
  name: 'CN=127.0.0.1',
  notBefore: new Date(Date.now() - 60_000),
  notAfter: new Date(Date.now() + 3600_000),
  keys,
  signingAlgorithm: alg
})
const tls = { cert: cert.toString('pem'), key: x509.PemConverter.encode(await webcrypto.subtle.exportKey('pkcs8', keys.privateKey), 'PRIVATE KEY') }

async function start(ecdhCurve) {
  const server = createServer({ ...tls, ecdhCurve }, (_req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ grupo: ecdhCurve }))
  })
  server.on('tlsClientError', () => {})
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { server, url: `https://127.0.0.1:${server.address().port}/` }
}
const hybrid = await start('X25519MLKEM768')
const classic = await start('X25519')

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})

async function settings(win, change) {
  await win.keyboard.press('Escape')
  await win.locator('body').click({ position: { x: 600, y: 790 } })
  await win.keyboard.press('Control+k')
  await win.keyboard.type('Configurações')
  await win.keyboard.press('Enter')
  await win.getByRole('button', { name: 'Salvar rede e cookies' }).waitFor()
  await change()
  await win.getByRole('button', { name: 'Salvar rede e cookies' }).click()
  await win.getByText('Configurações de rede salvas').first().waitFor()
  await win.keyboard.press('Control+1')
}

try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await win.locator('[data-start-screen]').waitFor()
  await win.keyboard.press('Control+n')
  await win.locator('input[aria-label="URL"]').waitFor()
  await settings(win, () => win.getByLabel('Verificar o certificado TLS dos servidores').uncheck())

  await win.fill('input[aria-label="URL"]', hybrid.url)
  await win.getByRole('button', { name: 'Enviar' }).click()
  const pq = win.getByText('PQ', { exact: true })
  await pq.waitFor()
  assert.match(await pq.getAttribute('title'), /X25519MLKEM768/)
  if (shots) await win.screenshot({ path: join(shots, 'resposta-pq.png') })

  await win.fill('input[aria-label="URL"]', classic.url)
  await win.getByRole('button', { name: 'Enviar' }).click()
  await pq.waitFor({ state: 'detached' })
  const classical = win.getByText('TLS 1.3', { exact: true })
  await classical.waitFor()
  assert.match(await classical.getAttribute('title'), /X25519.*clássica/)

  await settings(win, () => win.getByLabel('Exigir TLS pós-quântico (X25519MLKEM768)').check())
  await win.getByRole('button', { name: 'Enviar' }).click()
  await win.getByText(/não aceitou troca de chaves pós-quântica/).waitFor()
  if (shots) await win.screenshot({ path: join(shots, 'exigencia-recusa.png') })
  // O erro leva à tela onde se desliga a exigência.
  await win.getByRole('button', { name: 'Abrir a rede nas Configurações' }).click()
  await win.getByLabel('Exigir TLS pós-quântico (X25519MLKEM768)').waitFor()
  await win.keyboard.press('Control+1')
  await win.fill('input[aria-label="URL"]', hybrid.url)
  await win.getByRole('button', { name: 'Enviar' }).click()
  await pq.waitFor()

  assert.deepEqual(errors, [])
  console.log('TLS pós-quântico: PQ no híbrido, clássico marcado e a exigência recusando o servidor só X25519 OK')
} finally {
  await app.close()
  hybrid.server.close()
  classic.server.close()
  rmSync(userData, { recursive: true, force: true })
}
