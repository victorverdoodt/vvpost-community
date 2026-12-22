import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { clickUntil } from './e2e-helpers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-artifact-'))
cpSync(join(root, 'examples/demo-workspace'), workspace, { recursive: true })
let stream
const feed = createServer((req, res) => {
  if (req.url === '/checkout') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'X-Trace-Id': 'abc123' }).end('{}')
    return
  }
  if (req.url !== '/live') {
    res.writeHead(404).end()
    return
  }
  stream = res
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
  res.write('data: {"level":"error","service":"orders","message":"Checkout timeout token=private-test","trace_id":"abc123"}\n\n')
})
await new Promise((resolve) => feed.listen(0, '127.0.0.1', resolve))
const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0' },
})

try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  const bar = win.getByRole('tablist', { name: 'Abas do workspace' })
  const panel = win.locator('main > div:not([hidden])')

  await win.locator('[data-start-screen]').waitFor()
  await win.keyboard.press('Control+Shift+E')
  const tree = win.getByRole('tree', { name: 'Arquivos do projeto' })

  win.setDefaultTimeout(10000)
  // A árvore ainda se preenche: o clique em "Novo stream de logs" se perdia quando as seções de cima chegavam no meio
  // dele, e o "Avançar" nunca aparecia (CI do Windows, 22/12).
  const next = win.getByRole('dialog', { name: 'Novo stream de logs' }).getByRole('button', { name: 'Avançar', exact: true })
  await clickUntil(tree.getByRole('button', { name: 'Novo stream de logs' }), next)
  await next.click()
  await win
    .getByRole('dialog')
    .getByRole('textbox')
    .fill('http://127.0.0.1:' + feed.address().port + '/live')
  await win.getByRole('button', { name: 'Criar', exact: true }).last().click()
  await tree.getByText('Logs · api', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Conectar', exact: true }).click()
  await panel.getByText(/Checkout timeout/).waitFor()
  assert.doesNotMatch(await panel.innerText(), /private-test/)
  const share = panel.getByRole('checkbox', { name: /Compartilhar todo/ })
  assert.equal(await share.isChecked(), false)
  await panel.getByRole('button', { name: 'Criar painel' }).click()
  await win.getByRole('button', { name: 'Criar', exact: true }).last().click()
  await panel.getByRole('button', { name: 'Autorizar e executar' }).click()
  const frame = win.frameLocator('iframe[src*="artifact"]')
  await frame.getByText(/Checkout timeout/).waitFor()
  await panel.getByRole('checkbox', { name: 'Atualizar a cada 5 segundos' }).check()
  stream.write('data: {"level":"info","message":"Refresh verified","trace_id":"other"}\n\n')
  await frame.getByText('Refresh verified').waitFor({ timeout: 15000 })
  assert.doesNotMatch(await frame.locator('body').innerText(), /private-test/)
  assert.doesNotMatch(readFileSync(join(workspace, 'docs/artifacts/logs-api.html'), 'utf8'), /Checkout timeout/)
  await bar.getByRole('tab', { name: /Logs · logs.api/ }).click()
  await win.keyboard.press('Control+n')
  await win.fill('input[aria-label="URL"]', 'http://127.0.0.1:' + feed.address().port + '/checkout')
  await win.keyboard.press('Control+Enter')
  await win.getByRole('tab', { name: 'Logs', exact: true }).click()
  await win
    .getByText(/Checkout timeout/)
    .filter({ visible: true })
    .waitFor()
  assert.equal(await win.getByText('Refresh verified').filter({ visible: true }).count(), 0)
  await bar.getByRole('tab', { name: /Logs · logs.api/ }).click()
  // O estado só muda após a confirmação do processo principal pelo IPC.
  for (const checked of [true, false]) {
    await share.click()
    await panel.getByRole('checkbox', { name: /Compartilhar todo/, checked }).waitFor()
    assert.equal(await share.isChecked(), checked)
  }
  await panel.getByText('orders', { exact: true }).click()
  assert.equal(await panel.getByPlaceholder('Serviço exato').inputValue(), 'orders')
  await panel.getByRole('button', { name: 'Desconectar e limpar' }).click()
  assert.doesNotMatch(await panel.innerText(), /Checkout timeout/)
  console.log('Live logs E2E OK')
} catch (error) {
  console.error((await (await app.firstWindow()).locator('body').innerText()).slice(-450))
  throw error
} finally {
  feed.closeAllConnections()
  feed.close()
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
}
