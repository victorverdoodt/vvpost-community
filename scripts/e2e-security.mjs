import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
const root = resolve(process.argv[2])
const plugin = createRequire(import.meta.url)(root + '/index.js')
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 750, height: 800 } })
  page.setDefaultTimeout(4000)
  let saved = { revision: '0', data: null }
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.exposeFunction('bridge', async (method, params) => {
    if (method === 'local.read') return saved
    if (method === 'local.save') {
      assert.equal(params.revision, saved.revision)
      saved = { revision: String(Number(saved.revision) + 1), data: params.data }
      return saved
    }
    return plugin.pages.security.call({ method, params })
  })
  await page.evaluate(() => {
    window.vvpost = {
      onContext: (cb) => cb({}),
      call: window.bridge,
      request: async () => {
        throw Error('offline')
      },
    }
  })
  await page.setContent(readFileSync(root + '/security.html', 'utf8'))
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.getByText('Nenhum relatório registrado.').waitFor()
  await click('Importar relatório')
  await page
    .locator('textarea')
    .fill(JSON.stringify([{ File: 'example.js', RuleID: 'token', Secret: 'private-test', StartLine: 2 }]))
  await click('Importar')
  await click('Revisar')
  await click('Preparar correção')
  await page.getByText(/VVBuilder indisponível/).waitFor()
  await click('Fechar')
  await click('Revisar')
  await click('Confirmar')
  await click('Política')
  await page.getByLabel('Política').selectOption('recommended')
  await click('Salvar política')
  await click('Visão geral')
  await page.getByText(/Política local/).waitFor()
  await click('Documentação')
  await page.getByText('{{> security findings}}').waitFor()
  assert.equal(saved.data.snapshot.gate.status, 'blocked')
  assert.equal(saved.data.snapshot.findings[0].review, 'confirmed')
  assert.ok(!JSON.stringify(saved).includes('private-test'))
  assert.deepEqual(errors, [])
  await page.setViewportSize({ width: 375, height: 700 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('Security UI OK')
} finally {
  await browser.close()
}
