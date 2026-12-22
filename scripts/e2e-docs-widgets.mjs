#!/usr/bin/env node
// Teste ponta a ponta dos blocos vivos da documentação (docs/widgets.md) no app real (build de produção em out/): o bloco
// ```widget escrito na página e a extensão de docs/widgets/ citada com {{> widget}} rodam na visualização do documento,
// com os parâmetros, os dados do JSON e o tema do app, e a altura acompanha o conteúdo. O bloco fica isolado: não vê o
// app (window.parent, window.vvpost do preload), nem cookies ou storage, e não chega na rede (fetch, imagem de fora),
// nem navega o app; o segredo do cofre que está no JSON não chega ao bloco.
// Uso: npm run build && node scripts/e2e-docs-widgets.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT
const VAULT_SECRET = `vault-${Math.random().toString(36).slice(2)}-Wg3`

// Um servidor local que conta qualquer acesso: o bloco não pode chegar nele.
let hits = 0
const server = createServer((req, res) => {
  hits++
  res.end('ok')
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const leak = `http://127.0.0.1:${server.address().port}`

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-docs-widgets-'))
const put = (path, data) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
put('environments/dev.env.json', { id: 'dev', name: 'Dev', variables: { TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } })
put('.vvpost/secrets.local.json', { dev: { TOKEN: VAULT_SECRET } })
put('dados.json', { linhas: [{ modelo: 'haiku', custo: 1.5 }, { modelo: 'opus', custo: 9 }], token: VAULT_SECRET })
put(
  'docs/widgets/painel.html',
  `<title>Painel de custos</title>
<style>body { margin: 0; font-family: var(--vvpost-font-sans); color: var(--vvpost-fg) } .linha { height: 40px }</style>
<h3 id="titulo"></h3>
<div id="linhas"></div>
<p id="tema"></p>
<p id="isolado"></p>
<button id="sair">Sair</button>
<script>
  titulo.textContent = vvpost.params.titulo + ' (' + vvpost.data.linhas.length + ')'
  for (const l of vvpost.data.linhas) {
    const d = document.createElement('div')
    d.className = 'linha'
    d.textContent = l.modelo + ': ' + l.custo
    linhas.append(d)
  }
  tema.textContent = 'accent=' + (getComputedStyle(document.documentElement).getPropertyValue('--vvpost-accent').trim() ? 'sim' : 'nao') + ' token=' + JSON.stringify(vvpost.data.token)
  const tentativas = []
  try { tentativas.push('parent:' + typeof window.parent.document) } catch (e) { tentativas.push('parent:bloqueado') }
  try { tentativas.push('storage:' + typeof localStorage.length) } catch (e) { tentativas.push('storage:bloqueado') }
  try { tentativas.push('cookie:' + document.cookie.length) } catch (e) { tentativas.push('cookie:bloqueado') }
  try { tentativas.push('preload:' + typeof window.parent.vvpost) } catch (e) { tentativas.push('preload:bloqueado') }
  isolado.textContent = tentativas.join(' ')
  fetch('${leak}/fetch').then(() => (document.body.dataset.rede = 'saiu'), () => (document.body.dataset.rede = 'bloqueada'))
  const img = new Image()
  img.src = '${leak}/img'
  sair.onclick = () => {
    try { top.location.href = '${leak}/top' } catch (e) {}
    setTimeout(() => { location.href = '${leak}/self' }, 50)
  }
</script>
`
)
// A malha leve do modelo (asset=) e uma biblioteca embutida (lib=), sem rede: a L2 do kit de prototipagem.
put('out/previa.stl', 'solid previa\nendsolid previa\n')
put('docs/widgets/lib/malha.js', 'window.Malha = { nome: function (t) { return t.split("\\n")[0].replace("solid ", "") } }')
put(
  'docs/widgets/previa.html',
  `<title>Prévia do modelo</title>
<p id="asset"></p>
<script>
  const a = vvpost.asset
  asset.textContent = a.name + ' ' + a.size + ' ' + Malha.nome(a.text()) + ' ' + new Uint8Array(a.arrayBuffer())[0]
</script>
`
)
put(
  'docs/projeto.md',
  [
    '# Blocos vivos',
    '',
    'Texto antes.',
    '',
    '```widget',
    '<title>Contador</title>',
    '<button id="b">0</button>',
    '<script>b.onclick = () => (b.textContent = String(Number(b.textContent) + 1))</script>',
    '```',
    '',
    '{{> widget docs/widgets/painel.html titulo="Custos por modelo" data=dados.json}}',
    '',
    '{{> widget docs/widgets/previa.html asset=out/previa.stl lib=docs/widgets/lib/malha.js}}',
    '',
    'Texto depois.',
    ''
  ].join('\n')
)

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0' }
})
try {
  const win = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 800))
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  const startUrl = win.url()

  await win.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Documentação' }).click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByRole('radio', { name: 'Visualizar' }).click()
  const viewer = panel.getByRole('region', { name: 'Documentação gerada' })
  await viewer.getByText('Texto depois.').first().waitFor()

  // O bloco escrito na página roda e responde ao clique.
  const counterFrame = viewer.locator('iframe[title="Contador"]')
  await counterFrame.waitFor()
  assert.equal(await counterFrame.getAttribute('sandbox'), 'allow-scripts')
  const counter = viewer.frameLocator('iframe[title="Contador"]')
  await counter.getByRole('button', { name: '0' }).waitFor()
  // O bloco pequeno encolhe para o conteúdo (o iframe nasce com 160 px). O clique espera o bloco assentar: o botão
  // aparece no mesmo instante em que o iframe muda de tamanho e de lugar (a página perde a barra de rolagem), e um
  // clique nesse meio pode não chegar ao iframe, sem erro: o contador ficou em 0 até o tempo esgotar (CI do Ubuntu, 22/12).
  await win.waitForFunction(() => {
    const f = document.querySelector('iframe[title="Contador"]')
    return f && f.getBoundingClientRect().height < 100
  })
  await counter.getByRole('button', { name: '0' }).click()
  await counter.getByRole('button', { name: '1' }).waitFor()

  // A extensão: parâmetros, dados do JSON (sem o segredo), tema e o isolamento.
  const painelFrame = viewer.locator('iframe[title="Painel de custos"]')
  await painelFrame.scrollIntoViewIfNeeded()
  const painel = viewer.frameLocator('iframe[title="Painel de custos"]')
  await painel.getByText('Custos por modelo (2)').waitFor()
  await painel.getByText('opus: 9').waitFor()
  const tema = await painel.locator('#tema').innerText()
  assert.match(tema, /accent=sim/, 'o tema do app chega como variável CSS')
  assert.match(tema, /token="\[REDACTED_SECRET\]"/, 'o segredo do cofre não chega ao bloco')
  const isolado = await painel.locator('#isolado').innerText()
  assert.match(isolado, /parent:bloqueado/, isolado)
  assert.match(isolado, /storage:bloqueado/, isolado)
  assert.match(isolado, /cookie:bloqueado/, isolado)
  assert.match(isolado, /preload:bloqueado/, isolado)
  await painel.locator('body[data-rede="bloqueada"]').waitFor()

  // A altura acompanha o conteúdo (duas linhas de 40 px e os textos), maior que a inicial de 160 px.
  const height = await painelFrame.evaluate((f) => f.getBoundingClientRect().height)
  assert.ok(height > 160, `altura do bloco: ${height}`)
  // E cabe inteiro, sem barra de rolagem por dentro.
  await win.waitForTimeout(300)
  const overflow = await painel.locator('html').evaluate((el) => el.scrollHeight - el.clientHeight)
  assert.ok(overflow <= 0, `o bloco ficou com barra de rolagem (${overflow} px a mais)`)

  // asset= e lib=: o arquivo do repositório chega em vvpost.asset e a biblioteca roda antes do script do bloco.
  const previa = viewer.frameLocator('iframe[title="Prévia do modelo"]')
  await viewer.locator('iframe[title="Prévia do modelo"]').scrollIntoViewIfNeeded()
  await previa.getByText('previa.stl 29 previa 115').waitFor()

  if (screenshot) await win.screenshot({ path: screenshot })
  // Nada saiu para a rede; a navegação do app e a do próprio iframe para fora são barradas e o app fica onde estava.
  await painel.getByRole('button', { name: 'Sair' }).click()
  await win.waitForTimeout(800)
  assert.equal(hits, 0, 'o bloco chegou no servidor local')
  assert.equal(win.url(), startUrl, 'o app saiu da página')
  await viewer.getByText('Texto antes.').first().waitFor()

  assert.deepEqual(errors, [])
  console.log('e2e-docs-widgets: ok')
} finally {
  await app.close()
  server.close()
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
}
