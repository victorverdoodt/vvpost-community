#!/usr/bin/env node
// Teste ponta a ponta da quarta porta da tela inicial: "Projeto de demonstração" copia o projeto
// que vem com o app para Documentos/VVPost, abre, grava o segredo de Development no cofre e sobe a
// API de mentira na 4010; a primeira requisição sai 200 sem configurar nada. Reaberto o app, o
// projeto lembrado sobe a API de novo; abrir outra pasta a derruba.
// Uso: npm run build && node scripts/e2e-demo-project.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { readVault } from './e2e-helpers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
const documents = mkdtempSync(join(tmpdir(), 'vvpost-docs-'))
const other = mkdtempSync(join(tmpdir(), 'vvpost-outro-'))
const demoDir = join(documents, 'VVPost', 'Projeto de demonstração')

/** A API de mentira responde? (o token com o segredo público da demonstração) */
async function apiUp() {
  try {
    const res = await fetch('http://127.0.0.1:4010/oauth/token', {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from('vvpost-demo:demo-secret').toString('base64')}` },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(1000)
    })
    return res.ok
  } catch {
    return false
  }
}
async function until(check, want, label) {
  for (let i = 0; i < 50; i++) {
    if ((await check()) === want) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(label)
}

assert.equal(await apiUp(), false, 'a porta 4010 já está ocupada: pare o demo-server.mjs antes deste teste')

const launch = async () => {
  const app = await _electron.launch({
    executablePath: electronBin,
    args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
  })
  await app.evaluate(({ app }, dir) => app.setPath('documents', dir), documents)
  return app
}

let app = await launch()
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  const doors = win.locator('[data-start-screen="doors"]')
  await doors.locator('[data-start-door="demo"]').click()
  await win.getByText(`Projeto de demonstração em ${demoDir}, com a API de mentira rodando.`).waitFor()
  assert.ok(existsSync(join(demoDir, '.vvpost', 'demo.json')))
  assert.equal(readVault(demoDir)['env.dev']?.CLIENT_SECRET, 'demo-secret')
  assert.equal(await apiUp(), true)

  // A primeira requisição sai sem tocar em Secrets: OAuth2 herdado da base corporativa e a API no ar.
  await win.locator('[data-start-screen]').getByRole('button', { name: /Requisição/ }).first().click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.locator('select[aria-label="Conector"]').selectOption('connector.customers.v2')
  await panel.locator('select[aria-label="Endpoint"]').selectOption('me')
  await panel.getByRole('button', { name: 'Enviar' }).click()
  await panel.getByText('200 OK').waitFor()
  assert.deepEqual(errors, [])
} finally {
  await app.close()
}
// O app fechou: a API foi junto.
await until(apiUp, false, 'a API de mentira sobreviveu ao app')

app = await launch()
try {
  const win = await app.firstWindow()
  // O projeto lembrado é o da demonstração: a API volta sem clicar em nada.
  await win.locator('footer').getByText(/Git: /).waitFor()
  await until(apiUp, true, 'a API de mentira não voltou com o projeto lembrado')
  // Outra pasta aberta: a API desce.
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, other)
  await win.evaluate(() => window.vvpost.openWorkspace())
  await until(apiUp, false, 'a API de mentira ficou no ar com outro projeto')
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(documents, { recursive: true, force: true })
  rmSync(other, { recursive: true, force: true })
}
console.log('E2E do projeto de demonstração: ok')
