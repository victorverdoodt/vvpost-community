// Pass a checkout of the official VVBuilder plugin. Uses a local API fixture and disposable Git repositories.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const KEY = ['pagina', 'e2e', 'chave', 'Zq81'].join('-')


const plugin = process.argv[2]
assert.ok(plugin, 'Pass the vvpost-vvbuilder plugin directory')
let back, head, conversation
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  const url = new URL(req.url, 'http://localhost')
  const json = data => res.end(JSON.stringify(data))
  if (url.pathname === '/api/state') return json({ workers: [{ online: true }], agents: [{id:'claude', installed:true, configured:true}] })
  if (url.pathname === '/api/conversas') return json([conversation])
  if (url.pathname === '/api/conversas/7') return json(conversation)
  if (url.pathname === '/api/jobs/7/vvpost/previa' && url.searchParams.get('expected') === head)
    return json({ head, data: back.toString('base64'), part: 0, parts: 1 })
  if (url.pathname === '/api/jobs/page') return json({ rows: [], total: 0 })
  res.statusCode = 404
  json({})
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const put = (dir, path, data) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
const workspace = mkdtempSync(join(tmpdir(), 'vvpost-plugin-pages-ws-'))
put(workspace, 'connectors/vvbuilder.connector.vvpost.json', {
  id: 'vvbuilder',
  name: 'API',
  version: '1.0.0',
  config: { baseUrl: '{{BASE_URL}}', headers: { 'x-api-key': '{{API_KEY}}' } },
  endpoints: [{ id: 'jobs', name: 'Jobs', method: 'GET', path: '/jobs' }]
})
put(workspace, 'environments/dev.env.json', {
  id: 'dev',
  name: 'Dev',
  variables: { BASE_URL: { type: 'string', value: base }, API_KEY: { type: 'string', value: KEY } }
})

// O VVPost só abre o projeto em Open Backend (.obk): o migrate troca o JSON acima pelo par .obk, no mesmo lugar.
execFileSync(process.execPath, [join(root, 'out/main/cli.js'), 'migrate', '--obk', '--workspace', workspace], { stdio: 'pipe' })

// O workspace é um repositório Git; a "volta" é um bundle com um commit novo numa branch acme/job-1.
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }).trim()
git(workspace, 'init', '-q', '-b', 'main')
git(workspace, 'add', '-A')
git(workspace, 'commit', '-q', '-m', 'workspace')
const clone = mkdtempSync(join(tmpdir(), 'vvpost-plugin-pages-clone-'))
git(clone, 'clone', '-q', workspace, '.')
git(clone, 'switch', '-q', '-c', 'acme/job-1')
writeFileSync(join(clone, 'novo.txt'), 'do job\n')
git(clone, 'add', '-A')
git(clone, 'commit', '-q', '-m', 'job')
head = git(clone, 'rev-parse', 'HEAD')
git(clone, 'update-ref', 'refs/vvbuilder/previa', head)
git(clone, 'bundle', 'create', '-q', join(clone, 'volta.bundle'), 'refs/vvbuilder/previa', '^main')
back = readFileSync(join(clone, 'volta.bundle'))

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))

conversation = { id: 7, titulo: 'Teste de entrega', repo: 'demo', origem: { caminho: workspace },
  modo: 'edicao', status: 'conversa', diff_stat: 'novo.txt | +1', previa: { head, base: 'main' }, mensagens: [] }
for (const file of ['index.js','relay.js','esteira.js','comandos.js','catalogo.json']) {
  put(userData, 'plugins/vvpost-vvbuilder/' + file, readFileSync(join(plugin, file), 'utf8'))
}
put(userData, 'plugins/vvpost-vvbuilder/ui/console.html', '<h1>VVBuilder</h1>')
put(userData, 'plugins/vvpost-vvbuilder/vvpost-plugin.json', {
  id: 'vvpost-vvbuilder', name: 'VVBuilder', version: '1.0.0', main: 'index.js', apiVersion: 1,
  contributes: { pages: [{ id: 'console', title: 'VVBuilder', file: 'ui/console.html', connector: 'vvbuilder',
    repo: { branches: 'vvbuilder/' }, chat: { title: 'VVBuilder', refreshSeconds: 5 } }] }
})
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})
try {
  const win = await app.firstWindow()

  win.setDefaultTimeout(15000)
  try {
    await win.getByRole('button', { name: 'Quick Request', exact: true }).waitFor()
    const button = win.getByRole('button', { name: /Abrir as conversas|Abrir o chat de VVBuilder/ })
    if (await button.isVisible()) await button.click()
    const provider = win.getByRole('combobox', { name: /Executar em/ })
    await provider.selectOption('chat:vvpost/central')
    const input = win.getByRole('textbox', { name: 'O pedido', exact: true })
    if (await input.isVisible()) await input.fill('Pedido de teste')
    const draft = await input.isVisible() ? await input.inputValue() : ''
    await provider.selectOption('chat:vvpost-vvbuilder/console')
    if (draft) assert.equal(await input.inputValue(), draft)
    await win.getByRole('button', { name: /Teste de entrega/ }).click()
    await win.getByRole('button', { name: 'Ver alterações', exact:true }).click()
    await win.getByText('novo.txt', { exact: true }).filter({ visible: true }).first().waitFor()
    assert.equal(git(workspace, 'rev-list', '--count', 'HEAD'), '1')
    await win.getByRole('button', { name: 'Aplicar no projeto', exact: true }).click()
    await win.getByRole('button', { name: /Clique de novo para juntar/ }).click()
    for (let i = 0; i < 100 && git(workspace, 'rev-parse', 'HEAD') !== head; i++) await win.waitForTimeout(100)
    assert.equal(readFileSync(join(workspace, 'novo.txt'), 'utf8').replaceAll('\r\n', '\n'), 'do job\n')
    console.log('OK: VVBuilder chat, review, local merge')
  } catch (e) {
    console.error((await win.locator('body').innerText()).slice(0,1400))
    throw e
  }
} finally {
  await app.close()
  server.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
  rmSync(clone, { recursive: true, force: true })
}
