#!/usr/bin/env node
// Teste ponta a ponta do MCP de UI (scripts/ui-mcp.mjs): fala com o servidor por stdio, como um agente, e dirige três
// VVPost ao mesmo tempo (o projeto de demonstração em português, o mesmo em inglês e um com uma página de plugin).
// Confere que as sessões não se misturam, que o snapshot dá refs que o clique aceita (também dentro do iframe do
// plugin), que a captura sai em PNG, que ui_read/ui_eval leem o estado, que ui_dialog responde o diálogo nativo e que
// um erro de uso volta como isError. No Linux roda sem DISPLAY: o servidor sobe o Xvfb dele.
// Uso: npm run build && node scripts/e2e-ui-mcp.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const work = mkdtempSync(join(tmpdir(), 'vvpost-e2e-ui-mcp-'))
const out = join(work, 'capturas')

// Um plugin com uma página: um botão que conta os cliques.
const plugin = join(work, 'acme-contador')
mkdirSync(join(plugin, 'ui'), { recursive: true })
writeFileSync(
  join(plugin, 'vvpost-plugin.json'),
  JSON.stringify({ id: 'acme-contador', name: 'Contador', version: '1.0.0', main: 'index.js', apiVersion: 1, contributes: { pages: [{ id: 'inicio', title: 'Contador Acme', file: 'ui/inicio.html', icon: 'rocket' }] } })
)
writeFileSync(join(plugin, 'index.js'), 'module.exports = { pages: { inicio: { async call() { return {} } } } }\n')
writeFileSync(
  join(plugin, 'ui', 'inicio.html'),
  '<!doctype html><html><body><h1>Contador</h1><button id="b">Somar</button><button>Parado</button><button id="q">Quebrado</button><button id="x">Excluir tudo</button><p id="n">cliques: 0</p>' +
    '<script>let n = 0; document.getElementById("b").onclick = () => { document.getElementById("n").textContent = "cliques: " + ++n }; ' +
    'document.getElementById("q").onclick = () => { throw new Error("quebrou") }; document.getElementById("x").onclick = () => { document.body.textContent = "" }</script></body></html>'
)

const env = { ...process.env, VVPOST_UI_MCP_OUT: out }
// Sem DISPLAY no Linux: o servidor tem de subir o Xvfb dele (é como roda na nuvem).
if (process.platform === 'linux') delete env.DISPLAY
const server = spawn(process.execPath, [join(root, 'scripts', 'ui-mcp.mjs')], { env, stdio: ['pipe', 'pipe', 'inherit'] })
const waiting = new Map()
let buffer = ''
server.stdout.setEncoding('utf8')
server.stdout.on('data', (chunk) => {
  buffer += chunk
  let newline
  while ((newline = buffer.indexOf('\n')) !== -1) {
    const message = JSON.parse(buffer.slice(0, newline))
    buffer = buffer.slice(newline + 1)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  }
})
let nextId = 0
const rpc = (method, params) =>
  new Promise((done) => {
    const id = ++nextId
    waiting.set(id, done)
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
  })
/** Chama uma ferramenta e devolve o resultado inteiro (content, isError). */
const raw = async (name, args) => (await rpc('tools/call', { name, arguments: args })).result
/** Chama uma ferramenta que tem de dar certo e devolve o texto. */
const call = async (name, args) => {
  const result = await raw(name, args)
  assert.ok(!result.isError, `${name} falhou: ${result.content?.[0]?.text}`)
  return result.content[0].text
}
const refOf = (snapshot, pattern) => {
  const ref = new RegExp(`${pattern} \\[ref=(\\w+)\\]`).exec(snapshot)?.[1]
  assert.ok(ref, `sem ${pattern} no snapshot:\n${snapshot.slice(0, 2000)}`)
  return ref
}

try {
  const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } })
  assert.equal(init.result.protocolVersion, '2025-06-18')
  assert.equal(init.result.serverInfo.name, 'vvpost-ui')
  const tools = (await rpc('tools/list', {})).result.tools.map((t) => t.name)
  for (const name of ['ui_open', 'ui_snapshot', 'ui_click', 'ui_fill', 'ui_press', 'ui_screenshot', 'ui_read', 'ui_eval', 'ui_logs', 'ui_dialog', 'ui_wait', 'ui_audit', 'ui_sweep', 'ui_close']) assert.ok(tools.includes(name), `falta ${name}`)
  // Era moderna: a versão vem no _meta e o resultado leva resultType.
  const modern = await rpc('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } })
  assert.equal(modern.result.resultType, 'complete')

  // Três sessões abertas ao mesmo tempo.
  const [pt, en, pl] = (
    await Promise.all([
      call('ui_open', { workspace: 'demo', demoApi: true }),
      call('ui_open', { workspace: 'demo', locale: 'en', width: 1440, height: 900 }),
      call('ui_open', { plugins: [plugin] })
    ])
  ).map((t) => JSON.parse(t))
  assert.equal(new Set([pt.session, en.session, pl.session]).size, 3)
  assert.notEqual(pt.userData, en.userData)
  assert.ok(!pt.workspace.startsWith(root), 'o projeto de demonstração é uma cópia, não a pasta do repositório')
  assert.equal(JSON.parse(await call('ui_sessions', {})).length, 3)

  // Cada sessão num módulo diferente, em paralelo: o estado de uma não vaza para a outra.
  // O módulo do plugin entra na barra lateral quando o plugin carrega: ui_wait espera e já devolve o snapshot.
  const [snapPt, snapEn, snapPl] = await Promise.all([
    call('ui_snapshot', { session: pt.session }),
    call('ui_snapshot', { session: en.session }),
    call('ui_wait', { session: pl.session, role: 'button', name: 'Contador Acme', snapshot: true })
  ])
  assert.match(snapPt, /navigation "Módulos"/)
  assert.match(snapEn, /navigation "Modules"/)
  await Promise.all([
    call('ui_click', { session: pt.session, ref: refOf(snapPt, 'button "Catálogo"') }),
    call('ui_click', { session: en.session, role: 'button', name: 'Secrets', exact: true }),
    call('ui_click', { session: pl.session, ref: refOf(snapPl, 'button "Contador Acme"') })
  ])
  const pressed = (s, name) => call('ui_read', { session: s.session, selector: `nav button[aria-label="${name}"]`, what: 'attribute', attribute: 'aria-current' })
  assert.equal(await pressed(pt, 'Catálogo'), 'page')
  assert.equal(await pressed(en, 'Secrets'), 'page')
  assert.notEqual(await pressed(pt, 'Secrets'), 'page')
  assert.deepEqual(JSON.parse(await call('ui_eval', { session: en.session, code: '[innerWidth, innerHeight]' })), [1440, 900])

  // A página do plugin: o snapshot entra no iframe, e o ref de lá serve ao clique.
  await call('ui_wait', { session: pl.session, frame: 'iframe', text: 'cliques: 0' })
  const page = await call('ui_snapshot', { session: pl.session })
  const somar = refOf(page, 'button "Somar"')
  assert.match(somar, /^f\d+e\d+$/, 'o ref do botão é de dentro do iframe')
  await call('ui_click', { session: pl.session, ref: somar })
  await call('ui_click', { session: pl.session, frame: 'iframe', role: 'button', name: 'Somar' })
  assert.equal(await call('ui_read', { session: pl.session, frame: 'iframe', selector: '#n', what: 'text' }), 'cliques: 2')
  assert.equal(JSON.parse(await call('ui_eval', { session: pl.session, frame: 'iframe', code: 'document.querySelector("h1").textContent' })), 'Contador')

  // Captura: PNG na resposta e no arquivo, do tamanho da janela.
  const shot = await raw('ui_screenshot', { session: en.session, path: 'segredos.png' })
  assert.equal(shot.content[1].mimeType, 'image/png')
  const png = readFileSync(shot.content[0].text)
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1440, 900])
  assert.ok(shot.content[0].text.startsWith(out))
  const part = await raw('ui_screenshot', { session: pt.session, role: 'navigation', name: 'Módulos', inline: false })
  assert.equal(part.content.length, 1)
  assert.ok(existsSync(part.content[0].text))

  // Teclado: o atalho abre a paleta de comandos e o texto digitado chega ao campo.
  await call('ui_press', { session: pt.session, key: 'Control+K' })
  await call('ui_fill', { session: pt.session, value: 'cobran', mode: 'type' })
  assert.equal(JSON.parse(await call('ui_eval', { session: pt.session, code: 'document.activeElement.value' })), 'cobran')
  await call('ui_press', { session: pt.session, key: 'Escape' })

  // Diálogo nativo respondido de antemão, lido de volta no processo principal.
  assert.deepEqual(JSON.parse(await call('ui_eval', { session: pt.session, where: 'main', code: 'return await electron.dialog.showOpenDialog({ title: "Abrir pasta" })' })), { canceled: true, filePaths: [] })
  assert.match(await call('ui_logs', { session: pt.session }), /\[diálogo nativo\] abrir: Abrir pasta/)
  await call('ui_dialog', { session: pt.session, open: [work] })
  assert.deepEqual(JSON.parse(await call('ui_eval', { session: pt.session, where: 'main', code: 'return (await electron.dialog.showOpenDialog({})).filePaths' })), [work])

  // A API de mentira da sessão responde, e os ambientes da cópia apontam para ela.
  assert.match(pt.demoApi, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.equal((await fetch(`${pt.demoApi}/nada`)).status, 401, 'a API de mentira pede o token')
  assert.ok(readFileSync(join(pt.workspace, 'environments', 'dev.env.obk'), 'utf8').includes(pt.demoApi))

  // Auditoria de padrão: o Catálogo do projeto de demonstração não tem cor, raio nem fonte fora dos tokens.
  const audit = JSON.parse(await call('ui_audit', { session: pt.session, focus: 5 }))
  for (const key of ['offTokenColor', 'offTokenRadius', 'offTokenFont']) assert.equal(audit[key].count, 0, `${key}: ${JSON.stringify(audit[key].examples)}`)
  assert.ok(audit.buttonStyles.length > 0 && audit.elements > 50)
  assert.equal(audit.horizontalScroll, false)
  assert.ok(audit.focus.stops > 0)
  // Regressão (Windows, PR #377): o clique que troca a variante de um botão faz texto e fundo atravessarem um ao outro, e
  // a auditoria medida no meio da transição acusava contraste de 1,01. Ela espera a tela parar e mede o estado final:
  // a transição que termina legível não é desvio; a que termina ilegível continua acusada.
  await call('ui_eval', {
    session: pt.session,
    code: `(() => {
      const box = document.createElement('div')
      box.id = 'audit-transicao'
      const ends = { boa: ['rgb(0, 0, 0)', 'rgb(255, 255, 255)'], ruim: ['rgb(128, 128, 128)', 'rgb(128, 128, 128)'] }
      for (const id of Object.keys(ends)) {
        const b = document.createElement('button')
        b.textContent = 'Transição ' + id
        // A boa começa já no meio (atraso negativo), onde as duas cores se cruzam; a ruim só fica ilegível no fim.
        const delay = id === 'boa' ? '-290ms' : '0ms'
        b.style.cssText = 'width:140px;height:32px;color:rgb(255,255,255);background-color:rgb(0,0,0);transition:color 600ms linear ' + delay + ',background-color 600ms linear ' + delay
        box.appendChild(b)
      }
      ;(document.querySelector('main > div:not([hidden])') ?? document.body).prepend(box)
      box.getBoundingClientRect()
      for (const b of box.children) [b.style.color, b.style.backgroundColor] = ends[b.textContent.split(' ')[1]]
      return document.getAnimations().length
    })()`
  })
  const moving = JSON.parse(await call('ui_audit', { session: pt.session, scope: '#audit-transicao' }))
  assert.deepEqual(moving.lowContrast.examples.map((e) => e.name), ['Transição ruim'], `contraste medido no meio da transição: ${JSON.stringify(moving.lowContrast)}`)
  await call('ui_eval', { session: pt.session, code: `document.getElementById('audit-transicao').remove()` })
  // No iframe do plugin a página não usa os tokens: a fonte padrão do navegador aparece como desvio.
  const pluginAudit = JSON.parse(await call('ui_audit', { session: pl.session, frame: 'iframe' }))
  assert.ok(pluginAudit.offTokenFont.count > 0)

  // Varredura: cada clique diz o que mudou; o botão do plugin que não faz nada é o botão morto, e o destrutivo é pulado.
  const swept = JSON.parse(await call('ui_sweep', { session: pl.session, frame: 'iframe', selector: 'body' }))
  const by = Object.fromEntries(swept.results.map((r) => [r.name, r]))
  assert.equal(by['Somar'].effect, 'changed')
  assert.ok(by['Somar'].added.some((l) => l.includes('cliques: 3')))
  assert.equal(by['Parado'].effect, 'none')
  assert.deepEqual(swept.dead, ['button "Parado"'])
  assert.equal(by['Quebrado'].effect, 'error')
  assert.equal(by['Excluir tudo'].effect, 'skipped')
  assert.equal(await call('ui_read', { session: pl.session, frame: 'iframe', selector: '#n', what: 'text' }), 'cliques: 3')

  // Com audit, a varredura confere o padrão do que cada clique abre e conta só o desvio novo.
  const audited = JSON.parse(await call('ui_sweep', { session: pt.session, selector: 'nav[aria-label="Módulos"]', limit: 4, audit: true }))
  assert.equal(audited.deviations, 0, JSON.stringify(audited.results.filter((r) => r.deviations)))

  // Link externo não abre navegador: fica anotado na sessão.
  await call('ui_eval', { session: pt.session, where: 'main', code: 'await electron.shell.openExternal("https://example.com/doc")' })
  assert.match(await call('ui_logs', { session: pt.session }), /\[link externo\] https:\/\/example\.com\/doc/)

  // Erros de uso voltam como isError, com texto que diz o que fazer.
  const missing = await raw('ui_click', { session: pt.session, role: 'button', name: 'Botão que não existe', timeoutMs: 500 })
  assert.equal(missing.isError, true)
  assert.match(missing.content[0].text, /Timeout 500ms/)
  assert.equal((await raw('ui_snapshot', { session: 'nada' })).isError, true)
  assert.match((await raw('ui_click', { session: pt.session })).content[0].text, /diga o elemento/)
  assert.match(await call('ui_logs', { session: pl.session }), /\[pageerror\] quebrou/)
  assert.doesNotMatch(await call('ui_logs', { session: en.session }), /pageerror|crash/)

  // Fechar uma sessão não derruba as outras.
  await call('ui_close', { session: en.session })
  assert.equal(JSON.parse(await call('ui_sessions', {})).length, 2)
  assert.match(await call('ui_snapshot', { session: pt.session }), /navigation "Módulos"/)
  assert.ok(existsSync(join(out, shot.content[0].text.slice(out.length + 1))), 'a captura fica depois de a sessão fechar')
  console.log('e2e-ui-mcp: ok (3 sessões em paralelo, snapshot, clique por ref, iframe de plugin, captura, teclado, diálogo)')
} finally {
  // Fechar a entrada encerra o servidor, que fecha as sessões que sobraram e o Xvfb dele.
  server.stdin.end()
  await new Promise((done) => {
    const timer = setTimeout(() => (server.kill(), done()), 20_000)
    server.once('exit', () => (clearTimeout(timer), done()))
  })
  rmSync(work, { recursive: true, force: true, maxRetries: 3 })
}
