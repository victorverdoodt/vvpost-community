#!/usr/bin/env node
// Teste ponta a ponta do editor de consultas (build de produção em out/), contra um Postgres de
// verdade: o explorador mostra a seção Bancos de dados, a consulta pede o driver, o app baixa o
// pacote oficial (de um espelho local, conferido pelo SHA-256) e roda; a grade mostra o tipo da
// coluna, NULL, a coluna mascarada, ordena e filtra; Salvar como grava a consulta num .sql da pasta
// do banco (databases/db.loja/relatorios/), que o explorador mostra na pasta e o menu executa; o nó do
// fluxo usa a consulta salva e salva o SQL dele como consulta nova; um DELETE pede confirmação, o
// ambiente sem escrita recusa e o botão do erro leva às configurações do ambiente, onde se libera.
// Uso: VVPOST_TEST_PG=postgres://usuario:senha@localhost:5432/banco npm run build && node scripts/e2e-database-query.mjs
// (Linux sem display: xvfb-run -a). Sem VVPOST_TEST_PG, o teste é pulado.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const PG = process.env.VVPOST_TEST_PG
if (!PG) {
  console.log('E2E do editor de consultas: pulado (sem VVPOST_TEST_PG)')
  process.exit(0)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT
const url = new URL(PG)

// Espelho local dos pacotes dos drivers (o app baixa daqui em vez do GitHub).
const packages = join(root, 'drivers/pacotes')
let downloads = 0
const mirror = createServer((req, res) => {
  try {
    const data = readFileSync(join(packages, basename(new URL(req.url, 'http://x').pathname)))
    downloads++
    res.writeHead(200, { 'content-type': 'application/zip' }).end(data)
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((ok) => mirror.listen(0, '127.0.0.1', ok))

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-db-query-'))
cpSync(join(root, 'examples/demo-workspace'), workspace, { recursive: true })
mkdirSync(join(workspace, 'connectors'), { recursive: true })
const connectorFile = join(workspace, 'connectors/loja.connector.vvpost.json')
writeFileSync(
  connectorFile,
  JSON.stringify({
    id: 'db.loja',
    name: 'Banco da loja',
    version: '1.0.0',
    config: {
      baseUrl: `postgres://{{DB_HOST}}:${url.port || 5432}${url.pathname}${url.search}`,
      auth: { type: 'basic', username: decodeURIComponent(url.username), password: '{{DB_PASS}}' }
    }
  })
)
writeFileSync(
  join(workspace, 'environments/banco.env.json'),
  JSON.stringify({
    id: 'env.banco',
    name: 'Banco local',
    variables: { DB_HOST: { type: 'string', value: url.hostname }, DB_PASS: { type: 'string', value: decodeURIComponent(url.password) } }
  })
)

// O fluxo grava num ambiente que libera a escrita (o env.banco não libera).
writeFileSync(
  join(workspace, 'environments/escrita.env.json'),
  JSON.stringify({
    id: 'env.escrita',
    name: 'Banco com escrita',
    database: { allowWrite: true },
    variables: { DB_HOST: { type: 'string', value: url.hostname }, DB_PASS: { type: 'string', value: decodeURIComponent(url.password) } }
  })
)

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0', VVPOST_DRIVERS_URL: `http://127.0.0.1:${mirror.address().port}/` }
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
  const dbs = tree.getByRole('group', { name: 'Bancos de dados' })
  await dbs.getByRole('button', { name: 'Banco da loja' }).click()
  await bar.getByRole('tab', { name: 'Nova consulta' }).waitFor()
  // O banco não aparece de novo entre os conectores de API.
  assert.equal(await tree.getByRole('group', { name: 'Conectores' }).getByRole('button', { name: 'Banco da loja' }).count(), 0)

  await panel.getByLabel('Ambiente', { exact: true }).selectOption('env.banco')
  const sql = panel.getByLabel('SQL', { exact: true })
  await sql.fill("select g as id, 'p' || g as nome, '000.000.000-0' || (g % 10) as cpf, null::text as obs from generate_series(1, :n::int) g")
  // O parâmetro :n aparece ao lado do SQL.
  await panel.getByLabel('Parâmetros').getByRole('textbox').fill('30')
  await sql.press('Control+Enter')

  // Sem driver: o app oferece instalar, baixa o pacote oficial e roda.
  await panel.getByText('PLUGIN_UNAVAILABLE').waitFor()
  await panel.getByRole('button', { name: 'Instalar o driver e executar' }).click()
  const grid = panel.getByRole('grid', { name: 'Resultado da consulta' })
  await grid.waitFor({ timeout: 30_000 })
  assert.equal(downloads, 1)
  await panel.getByText('30 linhas').waitFor()
  await panel.getByText('mascaradas: cpf').waitFor()
  await grid.getByRole('columnheader', { name: /id.*int4/ }).waitFor()
  await grid.getByText('NULL').first().waitFor()
  await grid.getByText('[REDACTED_PII:cpf]').first().waitFor()

  // Ordena pelo id (desce no segundo clique) e filtra pelas linhas.
  const idHeader = grid.getByRole('columnheader', { name: /id.*int4/ })
  await idHeader.getByRole('button').click()
  await idHeader.getByRole('button').click()
  assert.equal(await idHeader.getAttribute('aria-sort'), 'descending')
  assert.equal(await grid.getByRole('row').nth(1).getByRole('gridcell').first().textContent(), '30')
  await grid.getByRole('gridcell').nth(2).click()
  await panel.getByRole('button', { name: 'Painel do valor' }).click()
  if (process.env.E2E_GRID_SCREENSHOT) await win.screenshot({ path: process.env.E2E_GRID_SCREENSHOT })
  await panel.getByLabel('Filtrar as linhas do resultado').fill('p7')
  await panel.getByText('1 de 30').waitFor()

  // Salvar como: a consulta com nome vira databases/db.loja/relatorios/lista-de-teste.sql e aparece na pasta.
  await panel.getByRole('button', { name: 'Salvar como…' }).click()
  const prompt = win.getByRole('dialog', { name: 'Salvar a consulta' })
  await prompt.getByRole('textbox').fill('relatorios/Lista de teste')
  await prompt.getByRole('button', { name: 'Salvar' }).click()
  await bar.getByRole('tab', { name: 'Lista de teste' }).waitFor()
  const sqlFile = readFileSync(join(workspace, 'databases/db.loja/relatorios/lista-de-teste.sql'), 'utf8')
  assert.match(sqlFile, /^-- name: Lista de teste\n-- param n: "30"\nselect g as id, .*generate_series\(1, :n::int\) g\n$/)
  assert.equal(JSON.parse(readFileSync(connectorFile, 'utf8')).endpoints, undefined)
  await dbs.getByRole('button', { name: 'relatorios' }).waitFor()
  const savedRow = dbs.getByRole('button', { name: 'Lista de teste' })
  await savedRow.waitFor()

  // Executar no menu da consulta salva: abre e roda.
  await panel.getByLabel('Parâmetros').getByRole('textbox').fill('7')
  await savedRow.click({ button: 'right' })
  await win.getByRole('menuitem', { name: 'Executar', exact: true }).click()
  await panel.getByText('7 linhas').waitFor()

  // Escrita: pede confirmação, e o ambiente sem database.allowWrite recusa.
  await bar.getByRole('tab', { name: 'Lista de teste' }).click()
  await dbs.getByRole('button', { name: 'Banco da loja' }).click()
  const fresh = win.locator('main > div:not([hidden])')
  await fresh.getByLabel('SQL', { exact: true }).fill('delete from pg_temp.nada')
  await fresh.getByText('Escreve no banco (DELETE)', { exact: false }).waitFor()
  await fresh.getByRole('button', { name: 'Executar' }).click()
  await win.getByRole('dialog', { name: 'Escrever no banco?' }).getByRole('button', { name: 'Executar' }).click()
  await fresh.getByText('POLICY_DENIED').waitFor()

  // O erro leva à configuração: o botão abre o Secrets nas configurações do ambiente, com o campo
  // em destaque; liberar a escrita grava database.allowWrite e a mesma consulta passa do bloqueio.
  if (process.env.E2E_FIX_SCREENSHOT) await win.screenshot({ path: `${process.env.E2E_FIX_SCREENSHOT}-erro.png` })
  await fresh.getByRole('button', { name: 'Liberar escrita no ambiente' }).click()
  const settings = win.getByRole('region', { name: 'Configurações de Banco local' })
  await settings.waitFor()
  if (process.env.E2E_FIX_SCREENSHOT) {
    await win.waitForTimeout(600)
    await win.screenshot({ path: `${process.env.E2E_FIX_SCREENSHOT}-configuracao.png` })
  }
  const allowWrite = settings.getByRole('checkbox', { name: 'Liberar INSERT, UPDATE, DELETE e DDL' })
  await allowWrite.check()
  await settings.getByRole('button', { name: 'Salvar configurações' }).click()
  await win.getByRole('dialog', { name: 'Liberar escrita no banco em Banco local?' }).getByRole('button', { name: 'Liberar escrita' }).click()
  await win.getByText('Configurações de Banco local salvas em environments/banco.env.json.').first().waitFor()
  assert.deepEqual(JSON.parse(readFileSync(join(workspace, 'environments/banco.env.json'), 'utf8')).database, { allowWrite: true })
  await bar.getByRole('tab', { name: 'Nova consulta' }).click()
  await fresh.getByRole('button', { name: 'Executar' }).click()
  await win.getByRole('dialog', { name: 'Escrever no banco?' }).getByRole('button', { name: 'Executar' }).click()
  // Passa da política: o banco responde (a tabela não existe), e o erro já não é de configuração.
  await fresh.getByText('PLUGIN_ERROR').waitFor()
  assert.equal(await fresh.getByText('POLICY_DENIED').count(), 0)

  // Schema: o botão guarda as tabelas, colunas e chaves no projeto, para a documentação.
  await fresh.getByRole('button', { name: 'Atualizar o schema' }).click()
  await win.getByText(/tabelas? em databases\/db\.loja\.schema\.json\./).first().waitFor()
  const snapshot = JSON.parse(readFileSync(join(workspace, 'databases/db.loja.schema.json'), 'utf8'))
  assert.equal(snapshot.connectorId, 'db.loja')
  assert.ok(Array.isArray(snapshot.tables))

  // Documentação: a página cita a consulta e o schema; o Testar ao lado da consulta abre a aba dela.
  writeFileSync(join(workspace, 'docs/projeto.md'), '# Loja\n\n{{> query db.loja/lista-de-teste}}\n\n{{> schema db.loja}}\n')
  await win.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Documentação' }).click()
  const docs = win.locator('main > div:not([hidden])')
  await docs.getByRole('radio', { name: 'Documento do projeto' }).click()
  await docs.getByRole('radio', { name: 'Visualizar' }).click()
  const viewer = docs.getByRole('region', { name: 'Documentação gerada' })
  await viewer.getByText('SQL · Lista de teste').first().waitFor()
  assert.equal(await viewer.getByText(/O documento do projeto tem \d+ problema/).count(), 0)
  await viewer.getByRole('button', { name: 'Testar a consulta Lista de teste' }).click()
  await bar.getByRole('tab', { name: 'Lista de teste', selected: true }).waitFor()

  // Flow Studio: a consulta salva vira um nó Consulta com o parâmetro, e o resultado aparece na grade.
  // Com a transação de teste, o CREATE TABLE de outro nó é desfeito no fim: rodar de novo não colide.
  await win.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Flow Studio' }).click()
  const studio = win.locator('main > div:not([hidden])')
  await studio.getByRole('button', { name: 'Novo fluxo' }).last().click()
  await studio.getByLabel('Nome do novo fluxo').fill('Massa do banco')
  await studio.getByRole('button', { name: 'Criar', exact: true }).click()
  await studio.getByLabel('Ambiente do fluxo').selectOption('env.escrita')
  const palette = studio.getByRole('complementary', { name: 'Endpoints do catálogo' })
  await palette.getByRole('button', { name: /^Lista de teste/ }).dblclick()
  await studio.getByTestId('flow-node-ListaDeTeste').waitFor()
  assert.equal(await studio.getByLabel('Consulta do nó').inputValue(), 'lista-de-teste')
  await studio.getByLabel('Parâmetro n').fill('5')
  await studio.getByRole('button', { name: '+ Consulta' }).click()
  await studio.getByTestId('flow-node-Consulta1').waitFor()
  assert.equal(await studio.getByLabel('Banco do nó').inputValue(), 'db.loja')
  await studio.getByLabel('SQL', { exact: true }).fill(`create table vv_e2e_fluxo_${process.pid} (id int)`)
  // O SQL do nó vira consulta nova do banco, e o nó passa a usar ela.
  await studio.getByRole('button', { name: 'Salvar como consulta…' }).click()
  const nodePrompt = win.getByRole('dialog', { name: 'Nova consulta' })
  await nodePrompt.getByRole('textbox').fill('massa/Criar tabela')
  await nodePrompt.getByRole('button', { name: 'Salvar' }).click()
  await studio.getByRole('button', { name: 'Abrir no editor de consultas' }).waitFor()
  assert.equal(await studio.getByLabel('Consulta do nó').inputValue(), 'criar-tabela')
  assert.match(readFileSync(join(workspace, 'databases/db.loja/massa/criar-tabela.sql'), 'utf8'), /^-- name: Criar tabela\ncreate table vv_e2e_fluxo_/)
  await studio.locator('.react-flow__pane').click({ position: { x: 8, y: 8 } })
  await studio.getByLabel('Transação de teste').check()
  const runSummary = studio.getByRole('status', { name: 'Resumo da execução' })
  for (let round = 0; round < 2; round++) {
    await studio.getByRole('button', { name: 'Rodar fluxo' }).click()
    await runSummary.getByText('Fluxo ok: 2 ok, 0 com erro, 0 pulados').waitFor({ timeout: 30_000 })
  }
  await studio.getByTestId('flow-node-ListaDeTeste').click()
  const nodeGrid = studio.getByRole('grid', { name: 'Resultado da consulta do nó' })
  await nodeGrid.waitFor()
  await studio.getByText('5 linhas').waitFor()
  await nodeGrid.getByText('[REDACTED_PII:cpf]').first().waitFor()
  await studio.getByRole('button', { name: 'Salvar' }).click()
  const savedAt = (await studio.getByText(/Salvo em flows\//).first().textContent()).replace(/^.*Salvo em /, '').trim()
  const savedFlow = JSON.parse(readFileSync(join(workspace, savedAt), 'utf8'))
  assert.deepEqual(savedFlow.database, { rollback: true })
  assert.deepEqual(savedFlow.nodes.find((n) => n.name === 'ListaDeTeste').plugin, { adapter: 'postgres', connector: 'db.loja', query: 'lista-de-teste', config: { params: { n: '5' } } })
  assert.deepEqual(savedFlow.nodes.find((n) => n.name === 'Consulta1').plugin, { adapter: 'postgres', connector: 'db.loja', query: 'criar-tabela' })

  if (screenshot) await win.screenshot({ path: screenshot })
  assert.deepEqual(errors, [])
  console.log('E2E do editor de consultas: ok')
} catch (err) {
  const w = await app.firstWindow()
  if (process.env.E2E_DEBUG) await w.screenshot({ path: process.env.E2E_DEBUG })
  throw err
} finally {
  await app.close()
  mirror.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
}
