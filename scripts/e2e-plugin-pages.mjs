#!/usr/bin/env node
// Teste ponta a ponta de uma página de plugin (contributes.pages) no app real (build de produção em out/): o plugin fica
// na pasta de plugins do usuário e a página abre em Páginas de plugins. Confere que vvpost.request vai pelo conector da
// página (o header da auth posto no VVPost, que a página não vê), que vvpost.call roda no processo do plugin, que URL
// absoluta é recusada e que o iframe não tem rede própria (fetch direto falha). Com repo no manifesto, vvpost.repo manda o
// histórico do Git do workspace ao conector e traz de volta uma branch, sem trocar a branch atual. Os contratos que põem o
// plugin nas partes do app: o chat no balão do canto (aberto pela barra de status), as páginas debaixo do conector no Explorador, o item do
// menu de contexto do Explorador, a ação de um item da seção e a revisão de uma branch no painel Git (review), todos pelo
// processo do plugin.
// Uso: npm run build && node scripts/e2e-plugin-pages.mjs   (Linux sem display: xvfb-run -a)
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

const hits = []
const sent = []
const chat = []
let responding = true
let back = Buffer.alloc(0)
const server = createServer((req, res) => {
  hits.push({ url: req.url, key: req.headers['x-api-key'] ?? '' })
  res.setHeader('content-type', 'application/json')
  res.setHeader('access-control-allow-origin', '*')
  if (req.headers['x-api-key'] !== KEY) {
    res.statusCode = 401
    return res.end('{"error":"unauthorized"}')
  }
  if (req.url === '/jobs') return res.end(JSON.stringify({ total: 3 }))
  if (req.url === '/repo' && req.method === 'POST') {
    let body = ''
    req.on('data', (c) => (body += c))
    return req.on('end', () => {
      sent.push(JSON.parse(body))
      res.end('{}')
    })
  }
  if (req.url === '/chat' && req.method === 'POST') {
    let body = ''
    req.on('data', (c) => (body += c))
    return req.on('end', () => {
      chat.push(JSON.parse(body))
      res.end('{}')
    })
  }
  if (req.url === '/busy') return res.end(JSON.stringify({ responding }))
  if (req.url === '/chat') return res.end(JSON.stringify(chat))
  if (req.url.startsWith('/volta?part=')) return res.end(JSON.stringify({ parts: 1, data: back.toString('base64') }))
  res.statusCode = 404
  res.end('{}')
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const base = `http://127.0.0.1:${server.address().port}`

const put = (dir, path, data) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
const workspace = mkdtempSync(join(tmpdir(), 'vvpost-plugin-pages-ws-'))
put(workspace, 'connectors/api.connector.vvpost.json', {
  id: 'api',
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
git(clone, 'bundle', 'create', '-q', join(clone, 'volta.bundle'), 'acme/job-1', '^main')
back = readFileSync(join(clone, 'volta.bundle'))

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
put(userData, 'plugins/acme-painel/vvpost-plugin.json', {
  id: 'acme-painel',
  name: 'Painel de exemplo',
  version: '1.0.0',
  main: 'index.js',
  apiVersion: 1,
  contributes: { pages: [{ id: 'inicio', title: 'Painel Acme', file: 'ui/inicio.html', connector: 'api', repo: { branches: 'acme/' }, findings: ['history', 'contract'], icon: 'rocket', explorer: { title: 'Acme', refreshSeconds: 10 }, chat: { title: 'Acme', refreshSeconds: 5 }, docs: { title: 'Guias do Acme' }, menu: { label: 'Pedir ao Acme', targets: ['connector', 'endpoint'] }, status: { refreshSeconds: 5 }, history: { label: 'Acme', refreshSeconds: 15 } }] }
})
put(userData, 'plugins/acme-painel/index.js', `module.exports = { pages: { inicio: { async call(ctx) {
  if (ctx.method === 'explorer') {
    const r = await ctx.http.send({ method: 'GET', url: '/jobs' })
    return { items: [{ id: 'jobs', label: 'Jobs', badge: r.json().total, tone: 'warning', route: 'jobs', items: [{ id: 'j2', label: 'Job dois', route: 'item/2' }] }, { id: 'rodar', label: 'Rodar o Acme', action: { label: 'Rodar agora', method: 'rodar', params: { quem: 'explorador' } } }] }
  }
  const post = (body) => ctx.http.send({ method: 'POST', url: '/chat', body })
  if (ctx.method === 'rodar') {
    await post({ rodar: ctx.params.quem })
    return { message: 'Acme rodou pelo ' + ctx.params.quem }
  }
  if (ctx.method === 'menu') {
    // O app pede um pedido sugerido (params.draft): ele vai à caixa do balão, para a pessoa editar antes de mandar.
    if (ctx.params.draft) return { draft: 'Trabalhe no ' + ctx.params.target.kind + ' ' + ctx.params.target.connectorId }
    await post({ menu: ctx.params.target.kind + ' ' + ctx.params.target.connectorId })
    return { message: 'Pedido do ' + ctx.params.target.kind + ' ' + ctx.params.target.name }
  }
  if (ctx.method === 'chat.create') {
    await post({ create: ctx.params.text, action: ctx.params.action, workflow: ctx.params.options?.workflow, target: ctx.params.target && ctx.params.target.kind })
    return { chat: 't1', message: 'Pedido aberto no Job um.' }
  }
  if (ctx.method === 'history.runs') {
    if (ctx.params.known.includes('7')) return { runs: [] }
    const result = { endpointId: 'jobs', scenarioId: 'lista', environmentId: 'dev', outcome: 'failed', request: { method: 'GET', url: '/jobs' }, status: 500, durationMs: 5, assertions: [] }
    const report = { version: 1, startedAt: Date.now() - 1000, durationMs: 900, environments: ['dev'], canceled: false, flows: [],
      scenarios: [{ runId: 'g', connectorId: 'api', startedAt: Date.now() - 1000, durationMs: 5, results: [result], totals: { passed: 0, failed: 1, error: 0 }, canceled: false }] }
    return { runs: [{ id: 7, ref: { label: 'job #7', chat: 't1' }, report }] }
  }
  if (ctx.method === 'history.endpoint') {
    return { items: [{ id: 'j7', title: '#7 Jobs ' + ctx.params.target.endpointId + ' refs ' + ctx.params.refs.join(','), state: 'entregue', tone: 'success', chat: 't1' }] }
  }
  if (ctx.method === 'status') return { text: 'Acme: 1 espera', tone: 'warning', title: 'Abrir o chat do Acme' }
  if (ctx.method === 'docs') return { pages: [{ id: 'guia', title: 'Guia do Acme', group: 'acme', markdown: '# Bem-vindo ao Acme\\n\\nRegras do repositório.' }] }
  if (ctx.method === 'chat.threads') return { threads: [{ id: 't1', title: 'Job um', detail: 'Espera você', waiting: true }], create: { placeholder: 'Peça ao Acme', options: [{ id: 'workflow', label: 'Fluxo de trabalho', value: 'conversar', choices: [{ value: 'conversar', label: 'Agente direto' }, { value: 'executar', label: 'Com esteira' }] }], actions: [{ id: 'executar', label: 'Executar', primary: true }, { id: 'conversar', label: 'Conversar' }] } }
  if (ctx.method === 'chat.thread') {
    const said = (await ctx.http.send({ method: 'GET', url: '/chat' })).json().filter((c) => c.text)
    return {
      title: 'Job um',
      route: 'item/1',
      messages: [{ id: 1, from: 'Planner', text: 'Qual página primeiro?', open: true }, ...said.map((c, i) => ({ id: 'm' + i, from: 'Você', me: true, text: c.text + (c.files ? ' [' + c.files + ']' : '') }))],
      actions: [{ id: 'aprovar', label: 'Aprovar', primary: true }, { id: 'revisar', label: 'Revisar o diff' }, { id: 'assumir', label: 'Assumir' }, { id: 'recusar', label: 'Recusar', confirm: 'Clique de novo para recusar' }, { id: 'quebrar', label: 'Quebrar' }],
      compose: { defer: (await ctx.http.send({ method: 'GET', url: '/busy' })).json().responding, placeholder: 'Fale com o Acme', attachments: { accept: '.txt' } }
    }
  }
  if (ctx.method === 'chat.send') {
    const files = (ctx.params.attachments ?? []).map((a) => a.name + ':' + a.size + ':' + atob(a.data)).join(',')
    await post({ text: ctx.params.text, thread: ctx.params.id, replyTo: ctx.params.replyTo, ...(files && { files }) })
    return {}
  }
  if (ctx.method === 'chat.action' && ctx.params.action === 'revisar') {
    // A revisão no painel Git: a proposta (o mesmo bundle da volta) numa ref escondida, com as ações do plugin.
    return { review: { url: '/volta', title: 'Job um', detail: 'aguarda aprovação', key: 't1', notes: true, actions: [{ id: 'ok', label: 'Aprovar o diff', primary: true, text: 'required' }] } }
  }
  if (ctx.method === 'chat.action' && ctx.params.action === 'assumir') {
    return { message: 'O Job um está com você.', copy: { label: 'Cole no terminal', text: 'acme assumir 1' } }
  }
  if (ctx.method === 'chat.action' && ctx.params.action === 'quebrar') throw new Error('O Acme recusou: o job mudou de estado.')
  if (ctx.method === 'chat.action') {
    await post({ action: ctx.params.action, thread: ctx.params.id })
    return { message: 'Aprovado.' }
  }
  if (ctx.method === 'review.action') {
    await post({ review: ctx.params.action, key: ctx.params.key, text: ctx.params.text, notes: ctx.params.notes, base: ctx.params.base })
    return { message: 'Diff aprovado.' }
  }
  if (ctx.method !== 'resumo') throw new Error('método desconhecido: ' + ctx.method)
  const r = await ctx.http.send({ method: 'GET', url: '/jobs' })
  return { total: r.json().total, dobro: r.json().total * 2 }
} } } }`)
put(
  userData,
  'plugins/acme-painel/ui/inicio.html',
  `<!doctype html><html><body><h1>Painel Acme</h1><p id="ambiente"></p><p id="direto"></p><p id="processo"></p><p id="absoluta"></p><p id="rede"></p><p id="git"></p><p id="achados"></p><p id="rota"></p><p id="tema"></p>
<script>
const out = (id, text) => { document.getElementById(id).textContent = text }
vvpost.onContext((c) => { out('ambiente', 'ambiente ' + c.environmentId + ' conector ' + c.connector); out('tema', 'tema ' + (getComputedStyle(document.documentElement).getPropertyValue('--vvpost-accent').trim() ? 'com cores' : 'sem cores') + ' ' + c.colorScheme) })
vvpost.onRoute((r) => out('rota', 'rota ' + r))
vvpost.request({ url: '/jobs' }).then((r) => out('direto', 'direto ' + r.status + ' total ' + r.json().total + ' headers ' + JSON.stringify(r.headers)), (e) => out('direto', 'erro ' + e.code))
vvpost.call('resumo').then((v) => out('processo', 'processo dobro ' + v.dobro), (e) => out('processo', 'erro ' + e.message))
vvpost.request({ url: ${JSON.stringify(base + '/jobs')} }).then(() => out('absoluta', 'absoluta passou'), (e) => out('absoluta', 'absoluta ' + e.code))
fetch(${JSON.stringify(base + '/jobs')}).then(() => out('rede', 'rede passou'), () => out('rede', 'rede bloqueada'))
;(async () => {
  try {
    const info = await vvpost.repo.info()
    const ida = await vvpost.repo.send('/repo', {})
    const volta = await vvpost.repo.receive('/volta', { branch: 'acme/job-1' })
    const fora = await vvpost.repo.receive('/volta', { branch: 'main' }).then(() => 'passou', (e) => 'recusada')
    out('git', 'git ' + info.branch + ' ida ' + ida.parts + ' volta ' + volta.branch + ' fora ' + fora + ' contexto ' + vvpost.context().repo)
  } catch (e) { out('git', 'git erro ' + e.message) }
})()
vvpost.findings.list().then(async (f) => {
  const docs = await vvpost.findings.list(['docs']).then(() => 'docs passou', () => 'docs fechado')
  const sem = await vvpost.findings.evidence('scenario:outro/x/y@dev', 1).then(() => 'evidencia passou', () => 'evidencia recusada')
  out('achados', 'achados ' + Object.keys(f).sort().join(',') + ' ' + [f.history, f.contract].every(Array.isArray) + ' ' + docs + ' ' + sem + ' contexto ' + vvpost.context().findings.join(','))
}, (e) => out('achados', 'achados erro ' + e.message))
</script></body></html>`
)

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  // A página é um módulo próprio na barra lateral (com páginas, a lista Páginas de plugins sai dela).
  const modules = win.getByRole('navigation', { name: 'Módulos' })
  await modules.getByRole('button', { name: 'Painel Acme' }).click()
  assert.equal(await modules.getByRole('button', { name: 'Páginas de plugins' }).count(), 0)
  const page = win.frameLocator('iframe[title="Página Painel Acme do plugin Painel de exemplo"]')
  await page.getByText('ambiente dev conector api').waitFor({ timeout: 30_000 })
  // Na página do próprio plugin o balão do chat fica recolhido (as conversas já estão na página e ele cobriria o
  // formulário dela): só o botão do canto aparece, até a pessoa abrir.
  await win.getByRole('button', { name: 'Abrir o chat de Acme' }).waitFor()
  assert.equal(await win.getByRole('list', { name: 'Conversas de Acme' }).count(), 0)
  await page.getByText('direto 200 total 3', { exact: false }).waitFor({ timeout: 30_000 })
  await page.getByText('processo dobro 6').waitFor({ timeout: 30_000 })
  await page.getByText('absoluta POLICY_DENIED').waitFor()
  await page.getByText('rede bloqueada').waitFor()
  const direto = await page.locator('#direto').textContent()
  assert.ok(!direto.includes(KEY), 'a credencial do conector chegou à página')
  assert.ok(hits.length >= 2 && hits.every((h) => h.key === KEY), `o servidor viu ${JSON.stringify(hits)}`)
  assert.ok(!hits.some((h) => h.key === ''), 'uma requisição saiu sem a auth do conector (rede direta do iframe?)')
  await page.getByText('git main ida 1 volta acme/job-1 fora recusada contexto acme/').waitFor({ timeout: 30_000 })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].head, git(workspace, 'rev-parse', 'main'))
  assert.equal(git(workspace, 'show', 'acme/job-1:novo.txt'), 'do job')
  assert.equal(git(workspace, 'symbolic-ref', '--short', 'HEAD'), 'main', 'a branch atual mudou')
  await page.getByText('achados contract,history true docs passou evidencia recusada contexto history,contract').waitFor({ timeout: 30_000 })
  await page.getByText('tema com cores dark').waitFor()
  // Os itens do plugin no Explorador, lidos pelo processo do plugin pelo conector da página, ficam debaixo do conector
  // (uma árvore só, sem seção própria); o item abre a página nele.
  const explorer = modules.getByRole('button', { name: 'Explorador' })
  if ((await explorer.getAttribute('aria-pressed')) !== 'true') await explorer.click()
  const section = win.getByRole('group', { name: 'Contrato' })
  await section.getByText('Jobs').waitFor({ timeout: 30_000 })
  assert.equal(await win.getByRole('group', { name: 'Acme' }).count(), 0, 'o plugin ainda tem seção própria')
  await section.getByText('Guias do Acme').waitFor()
  await section.getByRole('treeitem').filter({ hasText: 'Jobs' }).getByRole('button', { name: 'Expandir' }).click()
  await section.getByText('Job dois').click()
  await page.getByText('rota item/2').waitFor({ timeout: 30_000 })
  // A ação do item (sem route): roda no processo do plugin, e a mensagem volta num aviso.
  await section.getByText('Rodar o Acme').click()
  await win.getByText('Acme rodou pelo explorador').waitFor({ timeout: 30_000 })
  // O menu de contexto do Explorador: "Pedir ao Acme" no conector abre o balão com o pedido sugerido, para editar e mandar.
  await win.getByRole('group', { name: 'Contrato' }).getByText('API', { exact: true }).click({ button: 'right' })
  await win.getByRole('menuitem', { name: 'Pedir ao Acme' }).click()
  const balloon = win.getByRole('status', { name: 'Atividade do agente pelo MCP' })
  const pedido = balloon.getByRole('textbox', { name: 'O pedido' })
  await pedido.waitFor({ timeout: 30_000 })
  assert.equal(await pedido.inputValue(), 'Trabalhe no connector api')
  if (process.env.VVPOST_E2E_SHOTS) await win.screenshot({ path: join(process.env.VVPOST_E2E_SHOTS, 'balao-pedido-sugerido.png') })
  const workflow = balloon.getByLabel('Fluxo de trabalho')
  assert.equal(await workflow.inputValue(), 'conversar')
  await workflow.selectOption('executar')
  await balloon.getByLabel('Etapas previstas').getByText('Planejar').waitFor({ timeout: 5000 })
  await pedido.fill('Trabalhe no connector api e cubra o login')
  await balloon.getByRole('button', { name: 'Executar' }).click()
  // A resposta leva à conversa do pedido, com o aviso no tom de sucesso.
  await balloon.getByText('Pedido aberto no Job um.').waitFor({ timeout: 30_000 })
  await balloon.getByText('Qual página primeiro?').waitFor({ timeout: 30_000 })
  // Assumir devolve a linha do terminal num bloco com Copiar, que não some com a próxima leitura.
  await balloon.getByRole('button', { name: 'Assumir' }).click()
  await balloon.getByText('acme assumir 1').waitFor({ timeout: 30_000 })
  await balloon.getByRole('button', { name: 'Copiar' }).waitFor()
  // Recusar pede o segundo clique; sem ele, nada vai ao plugin.
  await balloon.getByRole('button', { name: 'Recusar' }).click()
  await balloon.getByRole('button', { name: 'Clique de novo para recusar' }).waitFor()
  if (process.env.VVPOST_E2E_SHOTS) await win.screenshot({ path: join(process.env.VVPOST_E2E_SHOTS, 'balao-copiar-e-confirmar.png') })
  // O erro vem no tom de erro (alerta), não na mesma linha cinza do sucesso.
  await balloon.getByRole('button', { name: 'Quebrar' }).click()
  await balloon.getByRole('alert').getByText('O Acme recusou: o job mudou de estado.').waitFor({ timeout: 30_000 })
  if (process.env.VVPOST_E2E_SHOTS) await win.screenshot({ path: join(process.env.VVPOST_E2E_SHOTS, 'balao-erro.png') })
  await balloon.getByRole('button', { name: 'Voltar às conversas' }).click()
  // O log do MCP fica à parte das conversas: um botão no cabeçalho troca para ele e o voltar traz a lista de volta.
  await balloon.getByRole('list', { name: 'Conversas de Acme' }).waitFor()
  await balloon.getByRole('button', { name: 'Log do MCP' }).click()
  assert.equal(await balloon.getByRole('list', { name: 'Conversas de Acme' }).isVisible(), false)
  await balloon.getByRole('button', { name: 'Voltar às conversas' }).click()
  await balloon.getByRole('list', { name: 'Conversas de Acme' }).waitFor()
  // A página só leitura do plugin, debaixo do conector, abre numa aba.
  await section.getByText('Guia do Acme').click()
  await win.getByRole('heading', { name: 'Bem-vindo ao Acme' }).waitFor({ timeout: 30_000 })
  // A barra de status mostra o estado e, com conversa esperando, abre direto nela, na mensagem que pede a ação (sem passar
  // pela lista); a conversa responde a pergunta e aprova.
  await win.getByRole('button', { name: 'Acme: 1 espera' }).click()
  await balloon.getByText('Qual página primeiro?').waitFor({ timeout: 30_000 })
  assert.equal(await balloon.getByRole('list', { name: 'Conversas de Acme' }).isVisible(), false, 'o aviso abriu a lista, não a conversa que espera')
  await balloon.getByRole('button', { name: 'Responder' }).first().click()
  await balloon.getByRole('textbox', { name: 'Mensagem' }).fill('A de pedidos')
  // O anexo vai junto da resposta: o plugin recebe nome, tamanho e conteúdo.
  await balloon.getByLabel('Arquivos para anexar').setInputFiles({ name: 'log.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') })
  await balloon.getByRole('button', { name: 'Tirar log.txt' }).waitFor({ timeout: 30_000 })
  await balloon.getByRole('textbox', { name: 'Mensagem' }).press('Control+Enter')
  await balloon.getByRole('button', { name: 'Cancelar envio' }).waitFor({ timeout: 5000 })
  assert.equal(chat.some(c => c.text), false)
  responding = false
  await balloon.getByText('A de pedidos [log.txt:2:oi]').waitFor({ timeout: 30_000 })
  await balloon.getByRole('button', { name: 'Aprovar' }).click()
  await balloon.getByText('Aprovado.').waitFor({ timeout: 30_000 })
  // Revisar o diff: o painel Git abre na revisão, com o arquivo da proposta lado a lado, sem criar branch.
  const branches = git(workspace, 'branch', '--list')
  await balloon.getByRole('button', { name: 'Revisar o diff' }).click()
  const review = win.getByRole('region', { name: 'Revisão: Job um' })
  await review.getByText('novo.txt').first().waitFor({ timeout: 30_000 })
  await review.getByLabel('Diff de novo.txt').getByText('do job').waitFor({ timeout: 30_000 })
  assert.equal(git(workspace, 'branch', '--list'), branches, 'a revisão criou branch')
  assert.equal(git(workspace, 'for-each-ref', '--format=%(refname)', 'refs/vvpost/review').split('/').length, 4)
  if (process.env.VVPOST_E2E_SHOTS) await win.screenshot({ path: join(process.env.VVPOST_E2E_SHOTS, 'revisao-painel-git.png') })
  // Nota presa a uma linha: o número da linha da proposta abre a nota, e ela vai com a decisão.
  await review.getByLabel('Diff de novo.txt').getByRole('button', { name: 'Anotar a linha 1' }).last().click()
  await review.getByRole('textbox', { name: 'Nota na linha 1' }).fill('Explique o "do job"')
  await review.getByRole('button', { name: 'Adicionar nota' }).click()
  await review.getByText('1 nota(s) no diff vão com a decisão.').waitFor({ timeout: 10_000 })
  await review.getByRole('textbox', { name: 'Comentário da revisão' }).fill('Li o diff')
  await review.getByRole('button', { name: 'Aprovar o diff' }).click()
  await win.getByText('Diff aprovado.').waitFor({ timeout: 30_000 })
  assert.equal(git(workspace, 'for-each-ref', 'refs/vvpost/review'), '', 'a ref da revisão ficou')
  // O Histórico traz a execução do plugin (history.runs) com o filtro Acme, diz de onde veio e leva ao chat.
  await modules.getByRole('button', { name: 'Histórico', exact: true }).click()
  const history = win.locator('main > div:not([hidden])')
  await history.getByRole('radio', { name: 'Acme' }).click()
  await history.getByRole('button', { name: 'Acme · job #7' }).click({ timeout: 30_000 })
  await history.getByText('Rodado pelo Acme, job #7').waitFor({ timeout: 30_000 })
  await history.getByRole('button', { name: 'Abrir no chat do Acme' }).click()
  await balloon.getByText('Qual página primeiro?').waitFor({ timeout: 30_000 })
  // No Catálogo, a aba História do endpoint junta a execução do Histórico e o que o plugin conta dele.
  await modules.getByRole('button', { name: 'Catálogo' }).click()
  const catalog = win.locator('main > div:not([hidden])')
  await catalog.getByRole('tab', { name: 'Documentação' }).click()
  const endpoint = catalog.getByRole('region', { name: 'Endpoint Jobs' })
  await endpoint.getByRole('tab', { name: 'História' }).click()
  await endpoint.getByText('Acme · job #7').waitFor({ timeout: 30_000 })
  await endpoint.getByText('#7 Jobs jobs refs 7').waitFor({ timeout: 30_000 })
  await endpoint.getByText('entregue').waitFor()
  assert.deepEqual(chat, [{ rodar: 'explorador' }, { create: 'Trabalhe no connector api e cubra o login', action: 'executar', workflow: 'executar', target: 'connector' }, { text: 'A de pedidos', thread: 't1', replyTo: '1', files: 'log.txt:2:oi' }, { action: 'aprovar', thread: 't1' }, { review: 'ok', key: 't1', text: 'Li o diff', notes: [{ path: 'novo.txt', line: 1, side: 'head', text: 'Explique o "do job"', excerpt: 'do job' }], base: 'main' }])
  assert.deepEqual(errors, [])
  console.log(`e2e plugin-pages: ok (${hits.length} requisições pelo conector da página)`)
} finally {
  await app.close()
  server.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
  rmSync(clone, { recursive: true, force: true })
}
