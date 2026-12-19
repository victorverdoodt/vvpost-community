// Pass a checkout of the official VVBuilder plugin. Uses a local API fixture and disposable Git repositories.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
import { createHash } from 'node:crypto'
const electronBin = createRequire(import.meta.url)('electron')
const KEY = ['pagina', 'e2e', 'chave', 'Zq81'].join('-')


const plugin = process.argv[2]
assert.ok(plugin, 'Pass the vvpost-vvbuilder plugin directory')
let back, head, conversation, sent
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  const url = new URL(req.url, 'http://localhost')
  const json = data => res.end(JSON.stringify(data))
  if (url.pathname === '/api/jobs/12') return json({job:{id:12,title:'Paginação da lista de tickets',repo:'tickets-api',status:'running',agent:'claude',current_step:'code',ticket:{},result:{}},events:[]})
  if (url.pathname === '/api/jobs/12/canal') {
    if (req.method === 'GET') return json([{id:1,de:'coder',para:'pessoa',tipo:'mensagem',texto:'A paginação está em teste.'}])
    let body = ''
    req.on('data', chunk => { body += chunk })
    return req.on('end', () => { sent = JSON.parse(body); json({ok:true}) })
  }
  if (url.pathname === '/api/state') return json({ workers: [{ online: true }], agents: [{id:'claude', installed:true, configured:true}] })
  if (url.pathname === '/api/conversas') return json([conversation])
  if (url.pathname === '/api/conversas/7') return json(conversation)
  if (url.pathname === '/api/jobs/7/vvpost/previa' && url.searchParams.get('expected') === head)
    return json({ head, data: back.toString('base64'), part: 0, parts: 1 })
  if (url.pathname === '/api/jobs/page') {
    const rows = url.searchParams.get('status') === 'running,queued,paused'
      ? [{id:12,title:'Paginação da lista de tickets',repo:'tickets-api',status:'running',agent:'claude',current_step:'code',pergunta_pessoa:false},
         {id:11,title:'Verificar contrato da API',repo:'tickets-api',status:'queued',agent:'codex',pergunta_pessoa:false}]
      : []
    return json({ rows, total:rows.length })
  }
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
const stamp = new Date().toISOString()
put(userData, 'central/' + createHash('sha1').update(workspace).digest('hex').slice(0,16) + '/conversas.json', {
  threads: [{ id:'free-chat', title:'Planejar a API de tickets', cli:'claude-code', createdAt:stamp,
    messages:[{id:'m1',from:'Claude Code',text:'Vamos começar pelo contrato dos tickets.',at:stamp}] }]
})
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))

conversation = { id: 7, titulo: 'Revisar retorno da API', repo: 'demo', origem: { caminho: workspace },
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
// A Central detecta a CLI com --version. A fixture não envia nada a um provedor.
const cli = process.platform === 'win32' ? 'claude.cmd' : 'claude'
put(userData, 'bin/' + cli, process.platform === 'win32'
  ? '@if "%1"=="--version" exit /b 0\r\n@node "%~dp0approval.cjs"\r\n'
  : '#!/bin/sh\n[ "$1" = "--version" ] && exit 0\nexec node "$(dirname "$0")/approval.cjs"\n')
put(userData, 'bin/approval.cjs', `
const say = msg => console.log(JSON.stringify(msg))
require('node:readline').createInterface({ input:process.stdin }).on('line', line => {
  const msg = JSON.parse(line)
  if (msg.type === 'user') say({type:'control_request',request_id:'demo',request:{subtype:'can_use_tool',tool_name:'Bash',input:{command:'echo approval-demo'}}})
  if (msg.type === 'control_response') {
    say({type:'assistant',message:{content:[{type:'text',text:'Demo '+msg.response.response.behavior}]}})
    say({type:'result',subtype:'success'})
  }
})
`)
chmodSync(join(userData, 'bin', cli), 0o755)
const app = await _electron.launch({
  env: {...process.env, VVPOST_MCP_PORT:'0', VVPOST_LOCALE:'pt-BR', PATH:join(userData, 'bin')+(process.platform === 'win32' ? ';' : ':')+process.env.PATH},
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})
try {
  const win = await app.firstWindow()

  win.setDefaultTimeout(15000)
  try {
    await win.getByRole('button', { name: 'Quick Request', exact: true }).waitFor()
    const button = win.getByRole('button', { name: /Abrir as conversas|Abrir o chat de Central/ })
    if (await button.isVisible()) await button.click()
    const input = win.getByRole('textbox', { name: 'O pedido', exact: true })
    await win.getByRole('button', {name:/#12 Paginação/}).waitFor()
    await input.waitFor()
    const composer = win.getByRole('group', {name:/Pedido novo a Central/})
    for (const label of ['Agente', 'Modelo', 'Esforço']) await composer.getByLabel(label, {exact:true}).waitFor()
    assert.equal(await composer.getByLabel('Modo', {exact:true}).count(), 0)
    assert.equal(await composer.getByLabel('Juntar resultado', {exact:true}).count(), 0)
    const permissions = composer.getByLabel('Edição e terminal da CLI')
    await permissions.selectOption('ask')
    const merge = composer.getByLabel('Aprovação de merge do projeto')
    await merge.waitFor()
    assert.equal(await merge.inputValue(), 'pedir')
    await merge.selectOption('sozinho')
    await composer.locator('option[value="sozinho"]:checked').waitFor({state:'attached'})
    await merge.selectOption('pedir')
    await composer.locator('option[value="pedir"]:checked').waitFor({state:'attached'})
    await composer.getByLabel('Esforço').selectOption('high')
    assert.equal(await win.getByRole('combobox', { name: /Executar em/ }).count(), 0)
    assert.equal(await win.getByRole('group', {name:/Pedido novo a Central/}).count(), 1)
    assert.equal(await win.getByRole('group', {name:/Pedido novo a VVBuilder/}).count(), 0)
    await input.fill('Mostre o andamento da API de tickets e o que falta revisar.')
    const history = win.getByRole('list', {name:'Conversas',exact:true})
    const toggle = win.getByRole('button', {name:'Alternar lista de conversas'})
    await toggle.click()
    await history.waitFor({state:'hidden'})
    await toggle.click()
    await history.getByRole('button', {name:/Planejar a API/}).waitFor()
    await history.getByRole('button', {name:/#11 Verificar/}).waitFor()
    await history.getByRole('button', {name:/Planejar a API/}).click()
    await win.getByText('Vamos começar pelo contrato dos tickets.').first().waitFor()
    const message = win.getByRole('textbox', {name:'Mensagem',exact:true})
    await message.fill('Rascunho da conversa livre')
    await history.getByRole('button', {name:/#12 Paginação/}).click()
    await win.getByText('A paginação está em teste.').first().waitFor()
    assert.equal(await message.inputValue(), '')
    await history.getByRole('button', {name:/Planejar a API/}).click()
    await win.getByText('Vamos começar pelo contrato dos tickets.').first().waitFor()
    assert.equal(await message.inputValue(), 'Rascunho da conversa livre')
    await win.getByRole('button', {name:'Voltar à Central'}).click()
    await input.waitFor()
    assert.equal(await composer.getByLabel('Esforço').inputValue(), 'high')
    assert.equal(await permissions.inputValue(), 'ask')
    if (process.env.VVPOST_CHAT_SHOT) {
      await win.locator('section[role=status]').filter({has:input}).screenshot({ path:process.env.VVPOST_CHAT_SHOT })
    }
    const original = await input.inputValue()
    await composer.getByRole('button', {name:'Enviar',exact:true}).click()
    await win.getByText(/echo approval-demo/).first().waitFor()
    await win.getByRole('button', {name:'Recusar ação'}).click()
    await win.getByText('Demo deny', {exact:true}).first().waitFor()
    await win.getByRole('button', {name:'Voltar à Central'}).click()
    await input.fill(original)
    await win.getByRole('button', {name:/#12 Paginação/}).click()
    await win.getByText('A paginação está em teste.').first().waitFor()
    await win.getByRole('textbox', {name:'Mensagem',exact:true}).fill('Confira o limite.')
    await win.getByRole('button', {name:'Enviar',exact:true}).click()
    for (let i = 0; i < 100 && !sent; i++) await win.waitForTimeout(100)
    assert.equal(sent?.texto, 'Confira o limite.')
    await win.getByRole('button', {name:'Voltar à Central'}).click()
    assert.equal(await input.inputValue(), 'Mostre o andamento da API de tickets e o que falta revisar.')
    await win.getByRole('button', { name: /Revisar retorno da API/ }).click()
    await win.getByRole('button', { name: 'Ver alterações', exact:true }).click()
    await win.getByText('novo.txt', { exact: true }).filter({ visible: true }).first().waitFor()
    assert.equal(git(workspace, 'rev-list', '--count', 'HEAD'), '1')
    await win.getByRole('button', { name: 'Aplicar no projeto', exact: true }).click()
    await win.getByRole('button', { name: /Clique de novo para juntar/ }).click()
    for (let i = 0; i < 100 && git(workspace, 'rev-parse', 'HEAD') !== head; i++) await win.waitForTimeout(100)
    assert.equal(readFileSync(join(workspace, 'novo.txt'), 'utf8').replaceAll('\r\n', '\n'), 'do job\n')
    await win.keyboard.press('Control+k')
    await win.keyboard.type('Configurações')
    await win.keyboard.press('Enter')
    const settings = win.getByRole('region', {name:'Esteira do projeto'})
    const mode = settings.getByLabel('Modo', {exact:true})
    await mode.waitFor()
    assert.equal(await mode.inputValue(), 'sem')
    await mode.selectOption('com')
    await settings.getByRole('button', {name:'Abrir modelo no Flow Studio'}).waitFor()
    assert.equal(await mode.inputValue(), 'com')
    await mode.selectOption('sem')
    await settings.getByRole('button', {name:'Abrir modelo no Flow Studio'}).waitFor({state:'hidden'})
    assert.equal(await mode.inputValue(), 'sem')
    console.log('OK: unified history, draft, job reply, review, local merge')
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
