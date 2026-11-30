#!/usr/bin/env node
// Teste ponta a ponta dos casos de um fluxo (flow.cases) na Matriz de cenários (build em out/):
// um fluxo de desconto com três casos vira três linhas, cada uma roda o fluxo com as variáveis
// do caso; o caso que espera erro passa com o 422, e o detalhe do caso que falha diz a asserção.
// Uso: npm run build && node scripts/e2e-flow-cases.mjs   (Linux sem display: xvfb-run -a)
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

const bodies = []
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', () => {
    res.setHeader('content-type', 'application/json')
    const data = JSON.parse(body || '{}')
    bodies.push(data)
    if (req.method === 'POST' && req.url === '/descontos') {
      if (data.cpf === '000') {
        res.statusCode = 422
        return res.end(JSON.stringify({ erro: 'SALDO_INSUFICIENTE' }))
      }
      return res.end(JSON.stringify({ status: 'APROVADO', valor: data.valor }))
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
put('connectors/desc.connector.vvpost.json', {
  id: 'desc',
  name: 'Descontos',
  version: '1.0.0',
  config: { baseUrl: '{{BASE_URL}}' },
  endpoints: [{ id: 'solicitar', name: 'Solicitar desconto', method: 'POST', path: '/descontos', body: { cpf: '1', valor: 1 } }]
})
const status = (expected) => [{ target: '$nodes.Solicitar.data.status', operator: 'equals', expected }]
put('flows/desconto.flow.vvpost.json', {
  id: 'desconto',
  name: 'Desconto',
  nodes: [{ id: 's', name: 'Solicitar', type: 'request', request: { connector: 'desc', endpoint: 'solicitar', body: { cpf: '{{cpf}}', valor: '{{valor}}' } } }],
  edges: [],
  cases: [
    { id: 'aprovado', name: 'Aprovado', vars: { cpf: '123', valor: 10 }, assertions: status('APROVADO') },
    {
      id: 'saldo',
      name: 'Sem saldo',
      vars: { cpf: '000', valor: 10 },
      expectError: { node: 'Solicitar', code: 'HTTP_STATUS' },
      assertions: [{ target: '$nodes.Solicitar.status', operator: 'equals', expected: 422 }]
    },
    { id: 'errado', name: 'Esperava negado', vars: { cpf: '123', valor: 5 }, assertions: status('NEGADO') }
  ]
})
put('environments/dev.env.json', { id: 'env.dev', name: 'Desenvolvimento', variables: { BASE_URL: { type: 'string', value: origin } } })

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
  await panel.locator('select[aria-label="Conector"]').selectOption('desc')
  const list = panel.getByRole('navigation', { name: 'Endpoints' })
  await list.getByRole('button', { name: /Desconto/ }).click()

  // Uma linha por caso.
  const matrix = panel.getByRole('table', { name: 'Matriz de cenários' })
  for (const name of ['Aprovado', 'Sem saldo', 'Esperava negado']) await matrix.getByRole('button', { name: `Ver o fluxo Desconto · ${name}` }).waitFor()
  await matrix.getByText('Solicitar: espera erro HTTP_STATUS').waitFor()

  const envs = panel.getByRole('group', { name: 'Ambientes da matriz' })
  await envs.getByLabel('Sem ambiente').uncheck()
  await envs.getByLabel('Desenvolvimento').check()
  await panel.getByRole('button', { name: 'Rodar 3 fluxos' }).click()
  await panel.getByText('2 passaram').waitFor()
  await panel.getByText('1 falharam').waitFor()
  const cell = (name) => panel.getByRole('button', { name: `Desconto · ${name} em Desenvolvimento` })
  assert.match(await cell('Esperava negado').getAttribute('title'), /Caso Esperava negado: \$nodes\.Solicitar\.data\.status/)

  // As variáveis do caso chegaram no corpo, com tipo.
  assert.deepEqual(
    bodies.map((b) => `${b.cpf}:${typeof b.valor}`).sort(),
    ['000:number', '123:number', '123:number']
  )

  // O detalhe do caso: as variáveis, o erro esperado marcado e o que não valeu.
  await cell('Sem saldo').click()
  const inspector = win.getByRole('region', { name: 'Detalhe do fluxo' })
  await inspector.getByRole('list', { name: 'Nós do fluxo' }).getByText('esperado').waitFor()
  await cell('Esperava negado').click()
  await inspector.getByText('O caso Esperava negado não passou').waitFor()
  if (process.env.E2E_SCREENSHOT) await win.screenshot({ path: process.env.E2E_SCREENSHOT })
  assert.deepEqual(errors, [])
} finally {
  await app.close()
  server.close()
}
rmSync(userData, { recursive: true, force: true })
rmSync(workspace, { recursive: true, force: true })
console.log('E2E dos casos de fluxo na Matriz de cenários: ok')
