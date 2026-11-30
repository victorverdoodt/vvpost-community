#!/usr/bin/env node
// Teste ponta a ponta dos fluxos na Matriz de cenários (build de produção em out/): um conector
// de jobs com um cenário e um fluxo de vários nós que cria o job, acompanha o status por polling e
// confere o resultado. O fluxo entra na lista junto com os endpoints, com a marca de fluxo, roda
// na matriz por ambiente e o detalhe mostra o nó que falhou e as tentativas do polling.
// Uso: npm run build && node scripts/e2e-scenario-flows.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')

// Cada ambiente tem o próprio job: em dev ele termina DONE na terceira consulta; em hml, FAILED.
const polls = new Map()
const server = createServer((req, res) => {
  req.resume()
  req.on('end', () => {
    const env = req.headers['x-env']
    res.setHeader('content-type', 'application/json')
    if (req.method === 'POST' && req.url === '/jobs') {
      polls.set(env, 0)
      res.statusCode = 202
      return res.end(JSON.stringify({ id: 'job-1' }))
    }
    if (req.method === 'GET' && req.url === '/jobs/job-1') {
      const n = (polls.get(env) ?? 0) + 1
      polls.set(env, n)
      const state = n < 3 ? 'PENDING' : env === 'hml' ? 'FAILED' : 'DONE'
      return res.end(JSON.stringify({ state }))
    }
    res.statusCode = 404
    res.end('{}')
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-workspace-'))
const put = (path, data) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), JSON.stringify(data, null, 2))
}
put('connectors/jobs.connector.vvpost.json', {
  id: 'jobs',
  name: 'Jobs',
  version: '1.0.0',
  config: { baseUrl: '{{BASE_URL}}', headers: { 'X-Env': '{{ENV}}' } },
  endpoints: [
    {
      id: 'criar',
      name: 'Criar job',
      method: 'POST',
      path: '/jobs',
      body: { tipo: 'relatorio' },
      scenarios: [{ id: 'aceito', name: 'Job aceito', assertions: [{ target: 'status', operator: 'equals', expected: 202 }] }]
    },
    { id: 'status', name: 'Status do job', method: 'GET', path: '/jobs/{id}' }
  ]
})
put('flows/job.ponta-a-ponta.flow.vvpost.json', {
  id: 'job.ponta-a-ponta',
  name: 'Job ponta a ponta',
  nodes: [
    { id: 'criar', name: 'Criar', type: 'request', request: { connector: 'jobs', endpoint: 'criar' } },
    {
      id: 'st',
      name: 'Status',
      type: 'request',
      request: {
        connector: 'jobs',
        endpoint: 'status',
        pathParams: { id: '{{ $nodes.Criar.data.id }}' },
        poll: { until: { target: '$nodes.Status.data.state', operator: 'notEquals', expected: 'PENDING' }, intervalMs: 100, timeoutMs: 5000 }
      }
    },
    { id: 'fim', name: 'Concluido', type: 'condition', failWhenFalse: true, condition: { target: '$nodes.Status.data.state', operator: 'equals', expected: 'DONE' } }
  ],
  edges: [
    { from: 'criar', to: 'st' },
    { from: 'st', to: 'fim' }
  ],
  // Dica viva: o estado final do job cai numa linha da tabela da doc.
  hints: [
    { doc: 'docs/jobs.md#erros', when: { node: 'Status', assertions: [{ target: 'body.state', operator: 'equals', expected: 'FAILED' }] } },
    // O estado no corpo de um 200 também aponta para a doc: a linha do DONE aparece no sucesso.
    { doc: 'docs/jobs.md#estados', field: 'body.state', when: { node: 'Status' } }
  ]
})
mkdirSync(join(workspace, 'docs'), { recursive: true })
writeFileSync(
  join(workspace, 'docs/jobs.md'),
  '# Jobs\n\n## Erros do job {#erros}\n\n| Estado | Causa | O que fazer |\n| --- | --- | --- |\n| FAILED | Fila de relatórios parada | Reinicie o worker |\n| CANCELED | Cancelado por alguém | Crie outro job |\n\n## Estados {#estados}\n\n| Estado | Quer dizer |\n| --- | --- |\n| DONE | Relatório pronto para baixar |\n'
)
for (const [id, name, env] of [
  ['env.dev', 'Desenvolvimento', 'dev'],
  ['env.hml', 'Homologação', 'hml']
]) {
  put(`environments/${env}.env.json`, {
    id,
    name,
    variables: { BASE_URL: { type: 'string', value: origin }, ENV: { type: 'string', value: env } }
  })
}

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root]
})
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, workspace)

  await win.getByRole('button', { name: 'Cenários de teste' }).click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByRole('button', { name: 'Abrir workspace…' }).click()
  await panel.locator('select[aria-label="Conector"]').selectOption('jobs')
  await panel.getByText('Job aceito').waitFor()

  // Na lista, o fluxo vem junto com os endpoints, com a marca de fluxo.
  const list = panel.getByRole('navigation', { name: 'Endpoints' })
  const entry = list.getByRole('button', { name: /Job ponta a ponta/ })
  await entry.waitFor()
  await entry.getByText('FLUXO').waitFor()
  await list.getByRole('button', { name: /Todos os testes/ }).waitFor()

  // Na matriz, uma linha para o fluxo, com o que ele confere.
  const matrix = panel.getByRole('table', { name: 'Matriz de cenários' })
  await matrix.getByRole('button', { name: 'Ver o fluxo Job ponta a ponta' }).waitFor()
  await matrix.getByText('Status: polling até $nodes.Status.data.state != "PENDING"').waitFor()
  await matrix.getByText('$nodes.Status.data.state == "DONE"').waitFor()

  const envs = panel.getByRole('group', { name: 'Ambientes da matriz' })
  await envs.getByLabel('Sem ambiente').uncheck()
  await envs.getByLabel('Desenvolvimento').check()
  await envs.getByLabel('Homologação').check()

  // Os dois ambientes do fluxo rodam ao mesmo tempo (paralelismo 2; o padrão é 4).
  const concurrency = panel.getByLabel('Fluxos em paralelo')
  assert.equal(await concurrency.inputValue(), '4')
  await concurrency.fill('2')

  await panel.getByRole('button', { name: 'Rodar 2 cenários e 2 fluxos' }).click()
  const cell = (name, env) => panel.getByRole('button', { name: `${name} em ${env}` })
  await panel.getByText('3 passaram').waitFor()
  await panel.getByText('1 falharam').waitFor()
  assert.match(await cell('Job ponta a ponta', 'Desenvolvimento').textContent(), /ms|s$/)
  assert.match(await cell('Job ponta a ponta', 'Desenvolvimento').getAttribute('title'), /^Passou: .* · dica: state: DONE · Relatório pronto para baixar$/)
  assert.equal(await cell('Job ponta a ponta', 'Homologação').textContent(), 'Concluido')
  assert.match(await cell('Job ponta a ponta', 'Homologação').getAttribute('title'), /^Concluido: ASSERTION_FAILED/)

  // O detalhe da célula: o nó que falhou em destaque e as tentativas do polling.
  await cell('Job ponta a ponta', 'Homologação').click()
  const detail = panel.getByRole('region', { name: 'Detalhe do fluxo' })
  await detail.getByText('Falhou no nó Concluido').waitFor()
  await detail.getByRole('list', { name: 'Nós do fluxo' }).getByText(/3 tentativas/).waitFor()
  // A dica do nó Status: a linha da tabela da doc, com a prévia, e o botão que abre a doc na seção.
  // As dicas configuradas ficam no inspetor antes e depois de rodar, com o link para a doc.
  await panel.getByRole('list', { name: 'Dicas configuradas' }).getByText('aparece com nó Status, o valor de body.state na tabela').waitFor()
  const hints = detail.getByRole('list', { name: 'Dicas da documentação' })
  await hints.getByText('FAILED · Fila de relatórios parada · Reinicie o worker').waitFor()
  await hints.getByLabel('Prévia de docs/jobs.md#erros').getByRole('cell', { name: 'Reinicie o worker' }).waitFor()
  assert.equal(await hints.getByText('Crie outro job').count(), 0)
  await hints.scrollIntoViewIfNeeded()
  if (process.env.E2E_SCREENSHOT) await win.screenshot({ path: process.env.E2E_SCREENSHOT })
  // No sucesso (dev), o estado do corpo aponta para a linha da doc.
  await matrix.getByRole('button', { name: 'Job ponta a ponta em Desenvolvimento' }).click()
  const okHints = panel.getByRole('region', { name: 'Detalhe do fluxo' }).getByRole('list', { name: 'Dicas da documentação' })
  await okHints.getByText('state: DONE · Relatório pronto para baixar').waitFor()
  await okHints.scrollIntoViewIfNeeded()
  if (process.env.E2E_SCREENSHOT_OK) await win.screenshot({ path: process.env.E2E_SCREENSHOT_OK })
  await matrix.getByRole('button', { name: 'Job ponta a ponta em Homologação' }).click()
  await hints.getByRole('button', { name: 'Abrir na doc' }).first().click()
  await win.getByRole('heading', { name: 'Erros do job' }).first().waitFor()
  await win.getByRole('button', { name: 'Cenários de teste' }).click()

  // Escolher o fluxo na lista mostra só ele; o Rodar passa a contar só os fluxos.
  await entry.click()
  assert.equal(await matrix.getByText('Job aceito').count(), 0)
  await panel.getByRole('button', { name: 'Rodar 2 fluxos' }).waitFor()

  // Só falhas: o fluxo que falhou em hml continua.
  await list.getByRole('button', { name: /Todos os testes/ }).click()
  await panel.getByLabel('Só falhas').check()
  await matrix.getByRole('button', { name: 'Ver o fluxo Job ponta a ponta' }).waitFor()
  assert.equal(await matrix.getByText('Job aceito').count(), 0)
  await panel.getByLabel('Só falhas').uncheck()

  // Desmarcar o fluxo tira ele do Rodar.
  await panel.getByLabel('Selecionar Job ponta a ponta').uncheck()
  await panel.getByRole('button', { name: /Rodar 2 cenários(?! e)/ }).waitFor()

  // Abrir no Flow Studio.
  await matrix.getByRole('button', { name: 'Abrir Job ponta a ponta no Flow Studio' }).click()
  const nav = win.getByRole('navigation', { name: 'Módulos' })
  await nav.locator('button[aria-label="Flow Studio"][aria-current="page"]').waitFor()
  assert.deepEqual(errors, [])
} finally {
  await app.close()
  server.close()
}
rmSync(userData, { recursive: true, force: true })
rmSync(workspace, { recursive: true, force: true })
console.log('E2E dos fluxos na Matriz de cenários: ok')
