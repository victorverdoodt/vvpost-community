#!/usr/bin/env node
// Teste ponta a ponta do botão Gerar do módulo Secrets no app real (build de produção em out/): escolhe o tipo
// (bytes, HMAC, par de chaves) e o tamanho, grava no cofre sem o valor chegar à tela, mostra a chave pública de um
// par, marca o segredo como Gerado, pede confirmação para gerar outro e recusa ambiente protegido e valor da pessoa.
// Uso: npm run build && node scripts/e2e-secrets-generate.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createPublicKey, createPrivateKey } from 'node:crypto'
import { readVault } from './e2e-helpers.mjs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT
const json = (v) => `${JSON.stringify(v, null, 2)}\n`
const secret = { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
const HUMAN = 'valor-da-pessoa-e2e'

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-secrets-gen-'))
mkdirSync(join(workspace, 'environments'))
mkdirSync(join(workspace, '.vvpost'))
writeFileSync(join(workspace, 'environments/local.env.json'), json({ id: 'env.local', name: 'Local', variables: { JWT_KEY: secret, ASSINATURA: secret, DA_PESSOA: secret } }))
writeFileSync(join(workspace, 'environments/prod.env.json'), json({ id: 'env.prod', name: 'Produção', variables: { JWT_KEY: secret } }))
writeFileSync(join(workspace, '.vvpost/secrets.local.json'), json({ 'env.local': { DA_PESSOA: HUMAN } }))

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), json({ dir: workspace }))

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})

try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await win.getByRole('button', { name: 'Secrets', exact: true }).click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByLabel('Ambiente dos segredos').selectOption('env.local')
  const rows = panel.getByRole('table', { name: 'Segredos de Local' })
  const row = (name) => rows.locator('tr', { has: win.getByRole('button', { name, exact: true }) })
  await rows.waitFor()
  const inspector = panel.getByRole('complementary', { name: 'Inspector' })
  const gen = () => inspector.getByRole('group', { name: /^Geração de / })

  // HMAC-SHA512 com 96 bytes: o tamanho mínimo é o do hash, e o valor não aparece.
  await rows.getByRole('button', { name: 'JWT_KEY', exact: true }).click()
  await gen().getByLabel('Tipo').selectOption('hmac-sha512')
  const size = gen().getByLabel('Tamanho (bytes)')
  assert.equal(await size.inputValue(), '64')
  await size.fill('32')
  assert.ok(await gen().getByRole('button', { name: 'Gerar', exact: true }).isDisabled(), 'abaixo do tamanho do hash não gera')
  await size.fill('96')
  await gen().getByRole('button', { name: 'Gerar', exact: true }).click()
  await win.getByText('JWT_KEY gerado no vault local de Local (hmac-sha512).').waitFor()
  await row('JWT_KEY').getByText('Gerado').waitFor()
  const jwt = readVault(workspace)['env.local'].JWT_KEY
  assert.equal(Buffer.from(jwt, 'base64url').length, 96)

  // Gerar outro pede confirmação; cancelar não troca.
  await gen().getByRole('button', { name: 'Gerar outro' }).click()
  const confirm = win.getByRole('dialog', { name: 'Gerar outro valor para JWT_KEY em Local?' })
  await confirm.getByRole('button', { name: 'Cancelar' }).click()
  assert.equal(readVault(workspace)['env.local'].JWT_KEY, jwt)

  // Par EC na curva P-384: a privada vai para o cofre, a pública aparece para copiar.
  await rows.getByRole('button', { name: 'ASSINATURA', exact: true }).click()
  await gen().getByLabel('Tipo').selectOption('ec')
  await gen().getByLabel('Tamanho (bits)').selectOption('384')
  await gen().getByRole('button', { name: 'Gerar', exact: true }).click()
  const shown = gen().locator('pre')
  await shown.waitFor()
  const publicPem = await shown.textContent()
  assert.match(publicPem, /BEGIN PUBLIC KEY/)
  if (screenshot) await win.screenshot({ path: screenshot })
  const privatePem = readVault(workspace)['env.local'].ASSINATURA
  assert.match(privatePem, /BEGIN PRIVATE KEY/)
  const key = createPrivateKey(privatePem)
  assert.equal(key.asymmetricKeyDetails.namedCurve, 'secp384r1')
  assert.equal(createPublicKey(key).export({ type: 'spki', format: 'pem' }).trim(), publicPem.trim())

  // O valor da pessoa: o VVPost não gera por cima.
  await rows.getByRole('button', { name: 'DA_PESSOA', exact: true }).click()
  await gen().getByText('O valor foi gravado por uma pessoa: o VVPost não gera por cima.').waitFor()
  assert.ok(await gen().getByRole('button', { name: 'Gerar', exact: true }).isDisabled())

  // Produção: protegido.
  await panel.getByLabel('Ambiente dos segredos').selectOption('env.prod')
  await panel.getByRole('table', { name: 'Segredos de Produção' }).getByRole('button', { name: 'JWT_KEY', exact: true }).click()
  await gen().getByText('Ambiente protegido (produção): o valor vem da pessoa.').waitFor()
  assert.ok(await gen().getByRole('button', { name: 'Gerar', exact: true }).isDisabled())

  const html = await win.content()
  const store = readVault(workspace)['env.local']
  for (const value of [store.JWT_KEY, store.ASSINATURA, HUMAN]) assert.ok(!html.includes(value), 'valor de segredo chegou à tela')
  assert.deepEqual(errors, [])
} finally {
  await app.close()
}

rmSync(workspace, { recursive: true, force: true })
rmSync(userData, { recursive: true, force: true })
console.log('E2E do botão Gerar (Secrets): ok')
