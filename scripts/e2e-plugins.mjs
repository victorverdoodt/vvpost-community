#!/usr/bin/env node
// Teste ponta a ponta do Plugin SDK no app real (build de produção em out/): a aba
// Extensões e Plugins acha e instala um plugin do catálogo (montado da fonte, de um repositório
// Git local, conferido pelo hash do índice), lista os plugins oficiais, instala um plugin de uma pasta com prévia, e
// o Flow Studio roda um fluxo com o nó JavaScript, o adapter GraphQL (auth herdada do
// conector, sem o token passar pelo plugin) e o nó do plugin instalado. Também instala um
// plugin assinado de um .zip (feito pelo `vvpost plugin pack`) e a versão nova dele de um
// registro local. O mesmo adapter roda fora do Flow Studio: no Quick Request, escolhido como
// protocolo da aba, e num cenário de endpoint com plugin. Desligar um plugin deixa os nós
// dele indisponíveis.
// Uso: npm run build && node scripts/e2e-plugins.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT
const API_TOKEN = 'token-secreto-e2e-plugins'

const seen = []
/** Arquivos do registro local: caminho → conteúdo. */
const registryFiles = new Map()
const server = createServer((req, res) => {
  if (registryFiles.has(req.url)) return res.end(registryFiles.get(req.url))
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    const url = new URL(req.url, 'http://x')
    seen.push({ method: req.method, path: url.pathname, auth: req.headers.authorization, body })
    const reply = (status, data) => {
      res.statusCode = status
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(data))
    }
    if (url.pathname === '/session') return reply(200, { userId: 41 })
    if (url.pathname !== '/api/graphql') return reply(404, { error: 'NOT_FOUND' })
    if (req.headers.authorization !== `Bearer ${API_TOKEN}`) return reply(401, { errors: [{ message: 'unauthorized' }] })
    const { variables } = JSON.parse(body)
    reply(200, { data: { user: { id: variables.id, name: 'Ana' } } })
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-workspace-'))
const put = (base, path, data) => {
  mkdirSync(dirname(join(base, path)), { recursive: true })
  writeFileSync(join(base, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
put(workspace, 'connectors/api.connector.vvpost.json', {
  id: 'connector.api',
  name: 'API',
  version: '1.0.0',
  config: { baseUrl: '{{BASE_URL}}', basePath: '/api', auth: { type: 'bearer', token: '{{API_TOKEN}}' } },
  // Endpoint de plugin: chamado pelo adapter GraphQL no Quick Request e nos cenários.
  endpoints: [
    {
      id: 'user',
      name: 'Usuário por GraphQL',
      method: 'POST',
      path: '/graphql',
      plugin: { adapter: 'graphql', config: { url: '/graphql', query: 'query ($id: Int!) { user(id: $id) { id name } }', variables: { id: 7 } } },
      scenarios: [
        {
          id: 'ana',
          name: 'Usuário 8 é a Ana',
          overrides: { config: { variables: { id: 8 } } },
          assertions: [
            { target: 'status', operator: 'equals', expected: 200 },
            { target: 'body.data.user.id', operator: 'equals', expected: 8 },
            { target: 'body.data.user.name', operator: 'equals', expected: 'Ana' }
          ]
        }
      ]
    }
  ]
})
put(workspace, 'environments/dev.env.json', {
  id: 'env.dev',
  name: 'Desenvolvimento',
  variables: {
    BASE_URL: { type: 'string', value: origin },
    API_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
  }
})
put(workspace, '.vvpost/secrets.local.json', { 'env.dev': { API_TOKEN } })
put(workspace, 'flows/users.flow.vvpost.json', {
  id: 'flow.users',
  name: 'Usuários',
  nodes: [
    { id: 'session', name: 'Session', type: 'request', request: { method: 'GET', url: '{{BASE_URL}}/session' } },
    {
      id: 'next',
      name: 'NextId',
      type: 'plugin',
      plugin: { node: 'javascript.script', config: { code: "console.log('sessão', nodes.Session.data.userId)\nreturn { id: nodes.Session.data.userId + 1 }" } }
    },
    {
      id: 'user',
      name: 'User',
      type: 'plugin',
      plugin: {
        adapter: 'graphql',
        connector: 'connector.api',
        config: { url: '/graphql', query: 'query ($id: Int!) { user(id: $id) { id name } }', variables: { id: '{{ $nodes.NextId.data.id }}' } }
      }
    }
  ],
  edges: [
    { from: 'session', to: 'next' },
    { from: 'next', to: 'user' }
  ]
})

// Plugin de terceiro, instalado pela aba Extensões e Plugins a partir desta pasta.
const pluginSrc = mkdtempSync(join(tmpdir(), 'vvpost-plugin-src-'))
put(pluginSrc, 'vvpost-plugin.json', {
  id: 'acme-greeter',
  name: 'Acme Greeter',
  version: '1.0.0',
  author: 'Acme',
  main: 'index.js',
  apiVersion: 1,
  contributes: {
    nodes: [{ type: 'acme.greet', title: 'Greet', fields: [{ key: 'name', label: 'Nome', type: 'text', required: true }] }]
  }
})
put(pluginSrc, 'index.js', "module.exports = { nodes: { 'acme.greet': { run: (ctx) => 'Olá, ' + ctx.config.name + '!' } } }")

// Plugin assinado: chave e pacotes feitos pelo CLI do build (out/main/cli.js).
const signedDir = mkdtempSync(join(tmpdir(), 'vvpost-plugin-signed-'))
const signedManifest = (version) => ({
  id: 'acme-signed',
  name: 'Acme Signed',
  version,
  author: 'Acme Labs',
  main: 'index.js',
  apiVersion: 1,
  permissions: { network: ['api.acme.dev'] },
  contributes: { nodes: [{ type: 'acme.signed', title: 'Signed' }] }
})
const cli = (...args) => execFileSync(process.execPath, [join(root, 'out/main/cli.js'), 'plugin', ...args], { cwd: signedDir, encoding: 'utf8' })
cli('keygen', '--out', 'acme.key')
mkdirSync(join(signedDir, 'src'))
put(signedDir, 'src/index.js', "module.exports = { nodes: { 'acme.signed': { run: () => 'assinado' } } }")
put(signedDir, 'src/vvpost-plugin.json', signedManifest('1.0.0'))
const packed = cli('pack', 'src', '--key', 'acme.key', '--out', 'acme-signed-1.0.0.zip')
const fingerprint = /Assinatura: ([0-9a-f:]+)/.exec(packed)[1]
const publicKey = JSON.parse(packed.slice(packed.indexOf('{'))).publicKey
put(signedDir, 'src/vvpost-plugin.json', signedManifest('1.1.0'))
cli('pack', 'src', '--key', 'acme.key', '--out', 'acme-signed-1.1.0.zip')
const zip110 = readFileSync(join(signedDir, 'acme-signed-1.1.0.zip'))
registryFiles.set('/registry/acme-signed-1.1.0.zip', zip110)
registryFiles.set(
  '/registry/vvpost-registry.json',
  JSON.stringify({
    version: 1,
    name: 'Acme Registry',
    plugins: [
      {
        id: 'acme-signed',
        name: 'Acme Signed',
        author: 'Acme Labs',
        publicKey,
        versions: [{ version: '1.1.0', url: 'acme-signed-1.1.0.zip', sha256: createHash('sha256').update(zip110).digest('hex') }]
      }
    ]
  })
)

// Catálogo: o plugin no repositório Git do autor e o índice da "Comunidade" servido aqui (o app lê
// VVPOST_PLUGIN_INDEX_URL). O hash vem do `vvpost plugin build` no repositório, como o autor faria.
const catalogRepo = mkdtempSync(join(tmpdir(), 'vvpost-plugin-catalog-'))
put(catalogRepo, 'vvpost-plugin.json', {
  id: 'acme-catalog',
  name: 'Acme Catalog',
  version: '1.0.0',
  main: 'index.js',
  apiVersion: 1,
  contributes: { kits: { plugin: 'vvpost-vvbuilder' }, nodes: [{ type: 'acme.catalog', title: 'Catalog' }] }
})
put(catalogRepo, 'kits/sample/kit.json', { id: 'sample' })
put(catalogRepo, 'index.js', "module.exports = { nodes: { 'acme.catalog': { run: () => 'do catálogo' } } }")
const git = (...args) => execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@vvpost.dev', '-c', 'commit.gpgsign=false', ...args], { cwd: catalogRepo, encoding: 'utf8' })
git('init', '-q', '-b', 'main')
git('config', 'uploadpack.allowAnySHA1InWant', 'true')
git('add', '-A')
git('commit', '-qm', 'plugin')
const built = JSON.parse(execFileSync(process.execPath, [join(root, 'out/main/cli.js'), 'plugin', 'build', '--out', join(tmpdir(), `vvpost-catalog-build-${process.pid}`), '--json', '-'], { cwd: catalogRepo, encoding: 'utf8' }))
rmSync(join(tmpdir(), `vvpost-catalog-build-${process.pid}`), { recursive: true, force: true })
registryFiles.set(
  '/community/index.json',
  JSON.stringify({
    version: 2,
    name: 'Comunidade',
    generatedAt: new Date().toISOString(),
    plugins: [
      {
        id: 'acme-catalog',
        name: 'Acme Catalog',
        summary: 'Plugin de teste montado da fonte.',
        author: { name: 'Acme' },
        repository: pathToFileURL(catalogRepo).href,
        license: 'MIT',
        categories: ['no'],
        versions: [built.version]
      }
    ]
  })
)

registryFiles.set('/community/readmes/acme-catalog/1.0.0.md', '# Acme Catalog\n\nUm nó de teste, **montado da fonte**.\n')

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_PLUGIN_INDEX_URL: `${origin}/community/index.json`, VVPOST_PLUGIN_SOURCE_LOCAL: '1' }
})
let runMs
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ dialog }, answers) => {
    globalThis.__dialogAnswers = answers
    dialog.showOpenDialog = async () => globalThis.__dialogAnswers.shift() ?? { canceled: true, filePaths: [] }
  }, [
    { canceled: false, filePaths: [pluginSrc] },
    { canceled: false, filePaths: [join(signedDir, 'acme-signed-1.0.0.zip')] },
    { canceled: false, filePaths: [workspace] }
  ])
  await win.getByRole('button', { name: 'Quick Request', exact: true }).waitFor()

  // Extensões e Plugins abre em Explorar: o plugin do catálogo, com a tag da fonte, montado da fonte.
  await win.getByRole('button', { name: 'Extensões e Plugins' }).click()
  const hub = win.locator('main > div:not([hidden])')
  await hub.getByLabel('Buscar plugins').fill('catalog')
  const card = hub.getByRole('article', { name: 'Acme Catalog em Comunidade' })
  await card.getByText('Comunidade', { exact: true }).waitFor()
  // O detalhe mostra o README que o índice publica para a versão, no commit fixado.
  await card.getByRole('button', { name: 'Detalhes de Acme Catalog' }).click()
  const detail = hub.getByRole('region', { name: 'Detalhe de Acme Catalog' })
  await detail.getByRole('article', { name: 'README de Acme Catalog' }).getByText('montado da fonte').waitFor()
  await detail.getByText(`commit ${built.version.commit.slice(0, 12)}`).waitFor()
  await detail.getByRole('button', { name: 'Voltar para Explorar' }).click()
  await card.getByRole('button', { name: 'Instalar: Acme Catalog' }).click()
  const fromCatalog = hub.getByRole('dialog')
  await fromCatalog.getByText('Acme Catalog · 1.0.0').waitFor()
  assert.equal(await fromCatalog.evaluate(el => el.matches(':modal')), true)
  await fromCatalog.locator('summary').first().click()
  await fromCatalog.getByText(`commit ${built.version.commit.slice(0, 12)}`).waitFor()
  await fromCatalog.getByText(/confere com o índice/).waitFor()
  // Exercise the actual installation UI without touching the user's Docker runtime.
  await app.evaluate(({ ipcMain }) => {
    ipcMain.removeHandler('plugins:page-containers')
    let busy = true
    ipcMain.handle('plugins:page-containers', (_event, input) => {
      if (input.op === 'builderCheck') {
        const state = busy ? 'busy' : 'ready'
        busy = false
        return { ok: true, value: { state } }
      }
      if (input.op === 'builderApply') return { ok: true, value: { state: 'applying', startedAt: 123 } }
      if (input.op === 'status') return { ok: true, value: { status: { op: { startedAt: 123, running: false } } } }
      throw new Error(input.op)
    })
  })
  await fromCatalog.getByRole('button', { name: 'Instalar' }).click()
  await hub.getByText('Acme Catalog 1.0.0 ✓').waitFor()
  await card.getByRole('button', { name: 'Instalado: Acme Catalog' }).waitFor()
  await hub.getByRole('button', { name: 'Reiniciar quando terminar' }).click({ timeout: 10000 })
  await hub.getByRole('button', { name: 'Cancelar espera' }).waitFor()
  await hub.getByText('Atualização do VVBuilder concluída.').waitFor({ timeout: 30000 })
  await hub.locator('section').filter({ hasText: 'Atualização do VVBuilder concluída.' }).getByRole('button', { name: 'Fechar', exact: true }).last().click()
  const record = JSON.parse(readFileSync(join(userData, 'plugins/acme-catalog/.vvpost-install.json'), 'utf8'))
  assert.equal(record.origin.kind, 'catalog')
  assert.equal(record.origin.commit, built.version.commit)

  // Command Palette: Instalar plugin… pede o id e abre a prévia montada da fonte.
  await win.locator('body').focus()
  await win.keyboard.press('Control+k')
  const palette = win.getByRole('dialog', { name: 'Paleta de comandos' })
  await palette.waitFor()
  await win.keyboard.type('Instalar plugin')
  // Com a aba aberta, os comandos dela (Instalar plugin de uma pasta…) também aparecem: clica no do catálogo.
  await palette.locator('#cmd-plugins-install').click()
  const byId = win.getByRole('dialog', { name: 'Instalar plugin pelo id' })
  await byId.getByLabel('Id do plugin (id ou id@versão)').fill('acme-catalog@1.0.0')
  await byId.getByRole('button', { name: 'Ver a prévia' }).click()
  await fromCatalog.getByText('Acme Catalog · 1.0.0').waitFor()
  await fromCatalog.getByRole('button', { name: 'Cancelar' }).click()
  // Buscar plugins… volta a Explorar com o foco na busca.
  await win.keyboard.press('Control+k')
  await palette.waitFor()
  await win.keyboard.type('Buscar plugins')
  await palette.locator('#cmd-plugins-search').click()
  await hub.getByLabel('Buscar plugins').and(win.locator(':focus')).waitFor()

  // Instalados: os dois oficiais, ligados e com o processo parado.
  await hub.getByRole('tab', { name: 'Instalados' }).click()
  const js = hub.getByRole('article', { name: 'Plugin JavaScript' })
  const gql = hub.getByRole('article', { name: 'Plugin GraphQL' })
  await js.waitFor()
  const installedSearch = hub.getByLabel('Buscar plugins')
  await installedSearch.fill('GraphQL')
  await gql.waitFor()
  await js.waitFor({ state: 'hidden' })
  await installedSearch.clear()
  await js.waitFor()
  await hub.getByLabel(/Só com atualização/).check()
  await js.waitFor({ state: 'hidden' })
  await hub.getByLabel(/Só com atualização/).uncheck()
  await js.waitFor()
  assert.equal(await js.getByLabel('Estado de JavaScript').textContent(), 'processo parado')
  assert.equal(await gql.getByLabel('Ligar GraphQL').isChecked(), true)
  await gql.locator('summary').last().click()
  await gql.getByText('graphql', { exact: true }).waitFor()
  // Sem permissions.network: o plugin só manda requisições pelo host.
  assert.equal(await gql.getByLabel('Permissões de rede').textContent(), 'Rede: nenhuma própria (só requisições pelo VVPost)')
  await hub.getByText('Instale só plugins em que você confia').waitFor()

  // Instalar de pasta: prévia com o que o plugin contribui, depois a cópia.
  await hub.getByRole('button', { name: 'Instalar de pasta…' }).click()
  const dialog = hub.getByRole('dialog')
  await dialog.getByText('Acme Greeter · 1.0.0').waitFor()
  await dialog.locator('summary').first().click()
  await dialog.getByText('acme.greet').waitFor()
  await dialog.getByRole('button', { name: 'Instalar' }).click()
  await hub.getByText('Acme Greeter 1.0.0 ✓').waitFor()
  const acme = hub.getByRole('region', { name: 'Instalados' }).getByRole('article', { name: 'Plugin Acme Greeter' })
  await acme.waitFor()
  assert.ok(readFileSync(join(userData, 'plugins/acme-greeter/index.js'), 'utf8').includes('acme.greet'))
  await acme.locator('summary').last().click()
  await acme.getByLabel('Assinatura').getByText('sem assinatura').waitFor()

  // Instalar de arquivo: .zip assinado, chave ainda não confiável; marcar "Confiar nesta chave".
  await hub.getByRole('button', { name: 'Instalar de arquivo…' }).click()
  await dialog.getByText('Acme Signed · 1.0.0').waitFor()
  assert.match(await dialog.getByLabel('Assinatura').textContent(), new RegExp(`ainda não marcou como confiável \\(${fingerprint}\\)`))
  assert.equal(await dialog.getByLabel('Permissões de rede').textContent(), 'Rede: api.acme.dev')
  await dialog.getByLabel(/Confiar nesta chave/).check()
  await dialog.getByRole('button', { name: 'Instalar' }).click()
  await hub.getByText('Acme Signed 1.0.0 ✓').waitFor()
  const signed = hub.getByRole('region', { name: 'Instalados' }).getByRole('article', { name: 'Plugin Acme Signed' })
  assert.equal(await signed.getByLabel('Assinatura').textContent(), `Assinatura: assinado por Acme Labs (${fingerprint})`)
  await hub.getByRole('region', { name: 'Chaves confiáveis' }).getByText(fingerprint).waitFor()

  // Registro local (em Fontes): a versão 1.1.0, com a chave fixada pelo registro.
  await hub.getByRole('tab', { name: 'Fontes' }).click()
  await hub.getByRole('listitem', { name: 'Fonte Comunidade' }).getByText('1 plugin', { exact: true }).waitFor()
  await hub.getByLabel('URL do registro').fill(`${origin}/registry/vvpost-registry.json`)
  await hub.getByRole('button', { name: 'Adicionar registro' }).click()
  const registry = hub.getByRole('article', { name: 'Registro Acme Registry' })
  const update = registry.getByRole('button', { name: 'Atualizar para 1.1.0: Acme Signed' })
  await update.scrollIntoViewIfNeeded()
  const scroll = () => update.evaluate(el => {
    let parent = el.parentElement
    while (parent && getComputedStyle(parent).overflowY !== 'auto') parent = parent.parentElement
    return parent?.scrollTop ?? 0
  })
  const beforeUpdate = await scroll()
  await update.click()
  await dialog.getByText('Acme Signed · 1.1.0').waitFor()
  assert.equal(await scroll(), beforeUpdate)
  await win.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  assert.equal(await scroll(), beforeUpdate)
  await update.click()
  await dialog.getByText('Acme Signed · 1.1.0').waitFor()
  await dialog.getByText('(substitui a versão 1.0.0)').waitFor()
  await dialog.getByLabel('Assinatura').getByText(/assinado por registro Acme Registry/).waitFor()
  await dialog.getByRole('button', { name: 'Atualizar' }).click()
  await hub.getByText('Acme Signed 1.1.0 ✓').waitFor()
  await registry.getByRole('button', { name: 'Instalado: Acme Signed' }).waitFor()
  assert.equal(JSON.parse(readFileSync(join(userData, 'plugins/acme-signed/.vvpost-install.json'), 'utf8')).origin.kind, 'registry')

  // Flow Studio: sessão (requisição) → JavaScript → GraphQL pelo conector.
  await win.getByRole('button', { name: 'Flow Studio' }).click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByRole('button', { name: 'Abrir workspace…' }).click()
  await panel.getByTestId('flow-node-User').waitFor()
  await panel.getByTestId('flow-node-NextId').getByText('JavaScript', { exact: true }).waitFor()
  await panel.getByTestId('flow-node-User').getByText('GraphQL', { exact: true }).waitFor()
  await panel.locator('select[aria-label="Ambiente do fluxo"]').selectOption('env.dev')

  const start = performance.now()
  await panel.getByRole('button', { name: 'Rodar fluxo' }).click()
  const summary = panel.getByRole('status', { name: 'Resumo da execução' })
  await summary.getByText('Fluxo ok: 3 ok, 0 com erro, 0 pulados').waitFor()
  runMs = Math.round(performance.now() - start)
  const call = seen.find((s) => s.path === '/api/graphql')
  assert.equal(call.auth, `Bearer ${API_TOKEN}`)
  assert.deepEqual(JSON.parse(call.body).variables, { id: 42 })

  await panel.getByTestId('flow-node-NextId').click()
  const result = panel.getByRole('region', { name: 'Resultado do nó' })
  await result.getByText('sessão 41').waitFor()
  await panel.getByTestId('flow-node-User').click()
  assert.match(await result.getByLabel('Saída do nó').textContent(), /"name": "Ana"/)

  // Nó do plugin instalado, com o campo do manifesto preenchido pelo Visual Data Picker.
  await panel.locator('select[aria-label="Adicionar nó de plugin"]').selectOption({ label: 'Greet (Acme Greeter)' })
  await panel.getByTestId('flow-node-Greet1').waitFor()
  const name = panel.getByLabel('Nome', { exact: true })
  await name.focus()
  const picker = panel.getByRole('region', { name: 'Visual Data Picker' })
  await name.fill('{{ $nodes.User.data.data.user.name }}')
  await panel.getByRole('button', { name: 'Rodar fluxo' }).click()
  await summary.getByText('Fluxo ok: 4 ok, 0 com erro, 0 pulados').waitFor()
  await panel.getByTestId('flow-node-Greet1').click()
  assert.match(await result.getByLabel('Saída do nó').textContent(), /"data": "Olá, Ana!"/)
  if (process.env.E2E_SCREENSHOT_FLOW) await win.screenshot({ path: process.env.E2E_SCREENSHOT_FLOW })

  // Nó JavaScript novo: o picker escreve a referência em JavaScript (nodes.X), não {{ }}.
  await panel.locator('select[aria-label="Adicionar nó de plugin"]').selectOption({ label: 'JavaScript (JavaScript)' })
  await panel.getByTestId('flow-node-JavaScript1').waitFor()
  const code = panel.getByLabel('Script JavaScript')
  await code.fill('return ')
  await code.focus()
  await code.press('End')
  await picker.getByRole('button', { name: 'Inserir $nodes.Greet1.data' }).click()
  assert.equal(await code.inputValue(), 'return nodes.Greet1.data')

  await panel.getByRole('button', { name: 'Salvar' }).click()
  await panel.getByText('Salvo em flows/users.flow.vvpost.json').waitFor()
  const saved = JSON.parse(readFileSync(join(workspace, 'flows/users.flow.vvpost.json'), 'utf8'))
  assert.deepEqual(saved.nodes.find((n) => n.name === 'Greet1').plugin, {
    node: 'acme.greet',
    config: { name: '{{ $nodes.User.data.data.user.name }}' }
  })
  assert.deepEqual(saved.nodes.find((n) => n.name === 'JavaScript1').plugin, { node: 'javascript.script', config: { code: 'return nodes.Greet1.data' } })

  // Quick Request: o endpoint de plugin troca a aba para o protocolo GraphQL, com os campos do adapter.
  await win.getByRole('button', { name: 'Quick Request', exact: true }).click()
  await win.keyboard.press('Control+n')
  const quick = win.locator('main > div:not([hidden])')
  await quick.locator('select[aria-label="Conector"]').selectOption('connector.api')
  await quick.locator('select[aria-label="Ambiente"]').selectOption('env.dev')
  await quick.locator('select[aria-label="Endpoint"]').selectOption('user')
  assert.equal(await quick.locator('select[aria-label="Protocolo"]:visible').inputValue(), 'graphql')
  const fields = quick.getByRole('group', { name: 'Campos de GraphQL' })
  await fields.waitFor()
  const variables = fields.getByLabel('Variáveis')
  assert.match(await variables.inputValue(), /"id": 7/)
  await variables.fill('{ "id": 9 }')
  seen.length = 0
  await quick.getByRole('button', { name: 'Enviar' }).click()
  await quick.getByText('pelo adapter graphql').waitFor()
  await quick.getByText('"Ana"').first().waitFor()
  if (process.env.E2E_SCREENSHOT_QUICK) await win.screenshot({ path: process.env.E2E_SCREENSHOT_QUICK })
  const qcall = seen.find((s) => s.path === '/api/graphql')
  assert.equal(qcall.auth, `Bearer ${API_TOKEN}`)
  assert.deepEqual(JSON.parse(qcall.body).variables, { id: 9 })
  // De volta ao HTTP: método e URL voltam a aparecer.
  await quick.locator('select[aria-label="Protocolo"]:visible').selectOption('')
  await quick.locator('input[aria-label="URL"]:visible').waitFor()

  // Cenários: o endpoint de plugin roda pelo adapter, com overrides.config, e as asserções leem o data.
  await win.getByRole('button', { name: 'Cenários de teste' }).click()
  const scenarios = win.locator('main > div:not([hidden])')
  await scenarios.locator('select[aria-label="Conector"]').selectOption('connector.api')
  await scenarios.getByText('Usuário 8 é a Ana').first().waitFor()
  const envs = scenarios.getByRole('group', { name: 'Ambientes da matriz' })
  await envs.getByLabel('Sem ambiente').uncheck()
  await envs.getByLabel('Desenvolvimento').check()
  seen.length = 0
  await scenarios.getByRole('button', { name: 'Rodar 1 cenário' }).click()
  await scenarios.getByText('1 passaram').waitFor()
  assert.deepEqual(JSON.parse(seen.find((s) => s.path === '/api/graphql').body).variables, { id: 8 })

  // Processos ativos depois da execução; desligar o JavaScript deixa o nó indisponível.
  await win.getByRole('button', { name: 'Extensões e Plugins' }).click()
  await hub.getByRole('tab', { name: 'Instalados' }).click()
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await js.getByText('processo ativo').waitFor()
  await js.getByLabel('Ligar JavaScript').click()
  await js.getByText('desligado').waitFor()
  await win.getByRole('button', { name: 'Flow Studio' }).click()
  await panel.getByRole('button', { name: 'Rodar fluxo' }).click()
  await summary.getByText('Fluxo com erro: 1 ok, 1 com erro, 3 pulados').waitFor()
  await panel.getByTestId('flow-node-NextId').getByText(/desligado em Extensões e Plugins/).waitFor()
  await panel.getByTestId('flow-node-NextId').getByText('Plugin indisponível').waitFor()

  // Sem rede: o índice da Comunidade vem da cópia em disco, com o aviso, e a lista continua lá.
  server.close()
  server.closeAllConnections?.()
  await win.getByRole('button', { name: 'Extensões e Plugins' }).click()
  await hub.getByRole('tab', { name: 'Explorar' }).click()
  await hub.getByRole('button', { name: 'Atualizar' }).click()
  await hub.getByText(/Fonte Comunidade sem rede: a lista é a cópia de/).waitFor()
  await hub.getByRole('article', { name: 'Acme Catalog em Comunidade' }).waitFor()

  const html = await win.content()
  assert.ok(!html.includes(API_TOKEN), 'o token do ambiente chegou ao renderer')
  if (screenshot) {
    await win.getByRole('button', { name: 'Extensões e Plugins' }).click()
    await hub.getByRole('tab', { name: 'Instalados' }).click()
    await js.getByLabel('Ligar JavaScript').click()
    await js.getByText('processo parado').waitFor()
    await win.screenshot({ path: screenshot })
  }
  assert.deepEqual(errors, [])
} finally {
  await app.close()
  server.close()
}
rmSync(userData, { recursive: true, force: true })
rmSync(workspace, { recursive: true, force: true })
rmSync(pluginSrc, { recursive: true, force: true })
rmSync(signedDir, { recursive: true, force: true })
rmSync(catalogRepo, { recursive: true, force: true })
console.log(`E2E do Plugin SDK: ok (Extensões e Plugins: catálogo montado da fonte, instalação de pasta, de .zip assinado e de registro, JavaScript + GraphQL + plugin instalado em ${runMs} ms, GraphQL no Quick Request e num cenário)`)
