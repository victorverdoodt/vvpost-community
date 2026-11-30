#!/usr/bin/env node
// Teste ponta a ponta do Dev Tunnel dos webhooks no app real (build de produção em out/), com um
// devtunnel falso no lugar do CLI da Microsoft: "Expor na internet" no painel Webhooks liga o
// servidor, pede o login por código, abre o túnel e mostra a URL pública; o servidor aceita o
// host do túnel só enquanto ele está aberto, e fechar o túnel (e o app) encerra o processo.
// Uso: npm run build && node scripts/e2e-webhook-tunnel.mjs   (Linux sem display: xvfb-run -a)
// No Windows o devtunnel falso não roda como executável (é um script): o teste é pulado.
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

if (process.platform === 'win32') {
  console.log('E2E Dev Tunnel: pulado no Windows (o devtunnel falso é um script)')
  process.exit(0)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT
const json = (v) => `${JSON.stringify(v, null, 2)}\n`

const port = 47481
const workspace = mkdtempSync(join(tmpdir(), 'vvpost-tunnel-ws-'))
mkdirSync(join(workspace, 'environments'), { recursive: true })
mkdirSync(join(workspace, '.vvpost'), { recursive: true })
writeFileSync(join(workspace, 'environments/dev.env.json'), json({ id: 'dev', name: 'Dev', variables: {} }))
writeFileSync(join(workspace, '.vvpost/webhooks.json'), json({ port, hooks: [] }))

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), json({ dir: workspace }))

const tools = mkdtempSync(join(tmpdir(), 'vvpost-devtunnel-'))
const exe = join(tools, 'devtunnel')
copyFileSync(join(root, 'test/fixtures/devtunnel/fake-devtunnel.mjs'), exe)
chmodSync(exe, 0o755)
const stateFile = join(tools, 'state.json')
writeFileSync(stateFile, JSON.stringify({ loggedIn: false, tunnels: {}, calls: [] }))
const calls = () => JSON.parse(readFileSync(stateFile, 'utf8')).calls

const tunnelHost = `tmpabc-${port}.brs.devtunnels.ms`
const send = (host) =>
  new Promise((resolve, reject) => {
    const req = request(`http://127.0.0.1:${port}/pagamentos`, { method: 'POST', headers: { host, 'content-type': 'application/json' } }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
    })
    req.on('error', reject)
    req.end('{"status":"paid"}')
  })

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_DEVTUNNEL: exe, FAKE_DEVTUNNEL_STATE: stateFile }
})

let closed = false
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))

  await win.getByRole('button', { name: /^Webhooks:/ }).waitFor()
  await win.keyboard.press('Control+0')
  await win.getByRole('button', { name: 'Expor na internet' }).first().click()

  // Sem login: o inspector oferece Microsoft e GitHub; o login por código segue sozinho até o túnel.
  await win.getByRole('button', { name: 'Microsoft' }).click({ timeout: 15_000 })
  const publicUrl = win.getByRole('button', { name: new RegExp(tunnelHost.replace(/\./g, '\\.')) }).first()
  await publicUrl.waitFor({ timeout: 15_000 })
  assert.ok(calls().includes('user login -d'), 'o login tem de ser por código')
  assert.ok(calls().includes(`host -p ${port} --allow-anonymous --protocol http`), 'túnel temporário com acesso anônimo')

  assert.equal(await send(tunnelHost), 200)
  const events = win.getByRole('table', { name: 'Eventos recebidos' })
  await events.getByRole('row').filter({ hasText: '/pagamentos' }).first().waitFor({ timeout: 10_000 })
  if (screenshot) await win.screenshot({ path: screenshot })

  await win.getByRole('button', { name: 'Fechar o túnel' }).click()
  await win.getByRole('button', { name: 'Expor na internet' }).first().waitFor({ timeout: 10_000 })
  assert.equal(await send(tunnelHost), 403, 'sem túnel, o host dele volta a ser recusado')
  assert.ok(calls().some((c) => c.startsWith('closed tmpabc')), 'fechar o túnel encerra o devtunnel')

  // Aberto de novo e o app fechado: o processo do devtunnel não sobra.
  await win.getByRole('button', { name: 'Expor na internet' }).first().click()
  await publicUrl.waitFor({ timeout: 15_000 })
  const before = calls().filter((c) => c.startsWith('closed')).length
  assert.deepEqual(errors, [])
  await app.close()
  closed = true
  const deadline = Date.now() + 5000
  while (calls().filter((c) => c.startsWith('closed')).length === before && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50))
  assert.equal(calls().filter((c) => c.startsWith('closed')).length, before + 1, 'fechar o app encerra o devtunnel')
  console.log('E2E Dev Tunnel: ok')
} finally {
  if (!closed) await app.close()
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
  rmSync(tools, { recursive: true, force: true })
}
