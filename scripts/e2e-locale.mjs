#!/usr/bin/env node
// Teste ponta a ponta do idioma da interface no app real (build de produção em out/): com
// VVPOST_LOCALE=en o shell abre em inglês (<html lang="en">, navegação, Configurações); trocar
// para Português (Brasil) nas Configurações reabre a janela em português e grava a escolha, que
// vale na próxima abertura mesmo com VVPOST_LOCALE=en; "Igual ao sistema" volta a seguir a variável.
// Uso: npm run build && node scripts/e2e-locale.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-locale-ws-'))
const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))

const launch = () =>
  _electron.launch({
    executablePath: electronBin,
    args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
    env: { ...process.env, VVPOST_LOCALE: 'en' }
  })

/** Abre as Configurações pela navegação, no idioma dado. */
async function openSettings(win, { modules, settings }) {
  const nav = win.getByRole('navigation', { name: modules })
  await nav.waitFor()
  await nav.getByRole('button', { name: settings, exact: true }).click()
  return win.locator('main > div:not([hidden])')
}

let app = await launch()
try {
  let win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))

  // Inglês pela variável de ambiente: <html lang>, navegação e Configurações.
  let panel = await openSettings(win, { modules: 'Modules', settings: 'Settings' })
  assert.equal(await win.evaluate(() => document.documentElement.lang), 'en')
  await panel.getByRole('heading', { name: 'Settings' }).waitFor()
  await panel.getByRole('region', { name: 'Local services' }).waitFor()
  await win.getByRole('button', { name: 'Command palette', exact: true }).waitFor()
  const language = panel.getByRole('combobox', { name: 'Language' })
  await language.waitFor()
  assert.equal(await language.inputValue(), 'system')

  // Trocar para português reabre a janela em português.
  const next = app.waitForEvent('window')
  await language.selectOption('pt-BR')
  win = await next
  win.on('pageerror', (e) => errors.push(e.message))
  panel = await openSettings(win, { modules: 'Módulos', settings: 'Configurações' })
  assert.equal(await win.evaluate(() => document.documentElement.lang), 'pt-BR')
  await panel.getByRole('region', { name: 'Serviços locais' }).waitFor()
  assert.equal(await panel.getByRole('combobox', { name: 'Idioma' }).inputValue(), 'pt-BR')
  assert.deepEqual(JSON.parse(readFileSync(join(userData, 'ui-settings.json'), 'utf8')), { locale: 'pt-BR' })
  assert.equal(app.windows().length, 1, 'a janela antiga fecha')
  assert.deepEqual(errors, [])
  await app.close()

  // A escolha gravada vale na próxima abertura, mesmo com VVPOST_LOCALE=en.
  app = await launch()
  win = await app.firstWindow()
  panel = await openSettings(win, { modules: 'Módulos', settings: 'Configurações' })
  const idioma = panel.getByRole('combobox', { name: 'Idioma' })
  await idioma.waitFor()
  // Igual ao sistema: volta a seguir VVPOST_LOCALE (inglês).
  const back = app.waitForEvent('window')
  await idioma.selectOption('system')
  win = await back
  await openSettings(win, { modules: 'Modules', settings: 'Settings' })
  assert.equal(await win.evaluate(() => document.documentElement.lang), 'en')
  console.log('E2E locale: ok')
} finally {
  await app.close().catch(() => {})
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
}
