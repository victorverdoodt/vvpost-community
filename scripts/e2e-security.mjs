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
    if (method === 'local.projects') return [{ name: 'Exemplo', status: 'blocked' }]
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
  await click('Controles')
  await page.getByText(/Cobertura · 0 de/).waitFor()
  await click('Projetos')
  await page.getByText(/Exemplo ·/).waitFor()
  await page.evaluate(() => {
    let thread, job
    window.vvpost.request = async ({ url, method, body }) => {
      const ok = (data, status = 200) => ({ status, json: () => data })
      if (url === '/api/state')
        return ok({ repos: ['demo'], agents: ['alpha', 'beta'].map((id) => ({ id, installed: true, configured: true })) })
      if (url === '/api/conversas' && method === 'POST' && body.modo === 'leitura' && body.aprovar_ferramentas) {
        thread = {
          ...body,
          id: 7,
          mensagens: [
            { autor: 'agente', texto: JSON.stringify({ decision: 'accepted', confidence: 'high', severity: 'high' }) },
          ],
        }
        return ok({ id: 7 }, 201)
      }
      if (url === '/api/conversas/7') return ok(thread)
      if (url === '/api/jobs' && body.require_approval && body.agent === 'beta') {
        job = { ...body, id: 9, status: 'running' }
        return ok({ id: 9 }, 201)
      }
      if (url.startsWith('/api/jobs/9/security-history?'))
        return ok({ job, events: [{ id: 1, step: 'gates', at: '2026-12-19', kind: 'step' }], more: false })
      if (url === '/api/jobs/9') return ok({ job })
      throw Error('Unexpected request')
    }
  })
  await click('Achados')
  await click('Revisar')
  await click('Segunda opinião')
  await page.getByLabel('Repositório', { exact: true }).selectOption('demo')
  await page.getByLabel('Agente', { exact: true }).selectOption('alpha')
  await click('Pedir parecer')
  await click('Revisar')
  await click('Consultar parecer')
  await click('Revisar')
  await page.getByText(/accepted/).waitFor()
  await click('Preparar correção')
  await page.getByLabel('Projeto de destino').selectOption('demo')
  assert.equal(await page.locator('option[value="alpha"]').count(), 0)
  await page.getByLabel('Agente', { exact: true }).selectOption('beta')
  await click('Criar execução no VVBuilder')
  await click('Fechar')
  await click('Revisar')
  await click('Atualizar execução')
  await page.getByText(/#9 · running/).waitFor()
  await click('Fechar')
  await click('Documentação')
  await click('Histórico')
  await page.getByText('Evolução do projeto').waitFor()
  await click('#9 · beta')
  await page.getByText(/gates · step/).waitFor()
  await click('Fechar')
  await click('Documentação')
  await page.getByText('{{> security trend}}').waitFor()
  assert.deepEqual(errors, [])
  await page.setViewportSize({ width: 375, height: 700 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('Security UI OK')
} finally {
  await browser.close()
}
