import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-artifact-'))
cpSync(join(root, 'examples/demo-workspace'), workspace, { recursive: true })
mkdirSync(join(workspace, 'docs/artifacts'), { recursive: true })
writeFileSync(join(workspace, 'docs/sample.md'), '# Chart 42')
writeFileSync(
  join(workspace, 'docs/artifacts/revenue.html'),
  `<!doctype html>
<script type="application/json" id="vvpost-sources">{"manual":{"kind":"docs","file":"docs/sample.md"}}</script>
<h1 id="output"></h1>
<script>
document.querySelector('h1').textContent=vvpost.data.manual.markdown
document.body.dataset.isolated=String(typeof require==='undefined'&&typeof process==='undefined'&&typeof RTCPeerConnection==='undefined')
fetch('https://example.invalid/blocked').catch(()=>document.body.dataset.blocked='yes')
</script>`,
)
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

  await tree.getByRole('button', { name: 'revenue' }).click()
  await bar.getByRole('tab', { name: 'revenue', exact: true }).waitFor()
  assert.equal(await win.locator('iframe[src*="artifact"]').count(), 0)
  await panel.getByRole('button', { name: 'Autorizar e executar' }).click()
  const frame = win.frameLocator('iframe[src*="artifact"]')
  await frame.getByText(/Chart 42/).waitFor({ timeout: 15000 })
  await frame.locator('body[data-isolated=true][data-blocked=yes]').waitFor({ timeout: 5000 })
  await panel.getByRole('button', { name: 'Código', exact: true }).click()
  await panel.getByLabel('Código HTML').fill('<h1>Second version</h1>')
  await panel.getByRole('button', { name: 'Salvar', exact: true }).click()
  await frame.getByText('Second version').waitFor({ timeout: 10000 })
  assert.match(readFileSync(join(workspace, 'docs/artifacts/revenue.html'), 'utf8'), /Second version/)
  await tree.getByRole('button', { name: 'Nova skill' }).click({ timeout: 6000 })
  await win.getByRole('button', { name: 'Criar', exact: true }).last().click({ timeout: 6000 })
  await tree.getByRole('button', { name: /review.md/ }).waitFor({ timeout: 6000 })
  assert.match(readFileSync(join(workspace, 'docs/skills/review.md'), 'utf8'), /Instruções da skill/)
  if (screenshot) await win.screenshot({ path: screenshot })
  assert.deepEqual(errors, [])
  console.log('Artifacts E2E OK')
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
}
