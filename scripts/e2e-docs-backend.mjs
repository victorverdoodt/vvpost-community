#!/usr/bin/env node
// Teste ponta a ponta da aba Backend da Documentação (build de produção em out/): a cobertura do backend por tipo de
// fato (citado, só mencionado, ausente, com a citação pronta para copiar), o contrato do backend criado com o código
// (o mesmo vvpost backend init), o que o código mudou desde então e o "Sincronizar com o código", que grava o
// extraído e deixa o escrito à mão como estava. Também abre pela paleta de comandos.
// Uso: npm run build && node scripts/e2e-docs-backend.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-docs-backend-'))
const put = (path, text) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), text)
}
const jobs = (names) => names.map((n) => `agendar('${n}')`).join('\n') + '\n'
put('vvpost.docs.json', JSON.stringify({ facts: { patterns: [{ kind: 'tarefa', regex: "agendar\\('([\\w-]+)'\\)", files: 'src/**/*.js' }] } }))
put('src/tarefas.js', jobs(['limpeza', 'relatorio', 'backup']))
put('docs/projeto.md', '# Projeto\n\nA `tarefa:limpeza` roda à noite. O relatorio sai de manhã.\n')
// Um Git de verdade: a seção Código e páginas compara o código com as páginas desde o commit.
const git = (...a) => execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', ...a], { cwd: workspace })
git('init', '-q')
git('add', '-A')
git('commit', '-qm', 'inicio')

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0', VVPOST_LOCALE: 'pt-BR', VVPOST_NO_PLUGINS: '1' }
})

try {
  const win = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1280, 800))
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  // A área de transferência do Electron: o que o botão de copiar gravou.
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText())

  const nav = win.getByRole('navigation', { name: 'Módulos' })
  await nav.getByRole('button', { name: 'Documentação' }).click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByRole('radio', { name: 'Backend' }).click()
  const view = panel.getByTestId('backend-view')

  // Cobertura: 1 citada (tarefa:limpeza), 1 só mencionada (relatorio), 1 ausente (backup).
  const coverage = view.getByRole('region', { name: 'Cobertura do backend' })
  await coverage.getByTestId('backend-coverage-total').getByText('1 de 3 fatos citados (33.3%)', { exact: false }).waitFor({ timeout: 60_000 }).catch(async (e) => {
    throw new Error(`${e.message}\n${await view.textContent()}`)
  })
  // Código e páginas (vvpost sync --code): sem mudança desde o commit, nada pendente.
  await view.getByRole('region', { name: 'Código e páginas' }).getByText('Nada pendente na documentação.').waitFor({ timeout: 30_000 })
  assert.ok(await view.getByRole('button', { name: 'Exportar AsyncAPI…' }).isVisible())

  await coverage.getByRole('button', { name: 'tarefa' }).click()
  const uncovered = coverage.getByRole('list', { name: 'Fatos de tarefa sem citação' })
  await uncovered.getByText('backup').waitFor()
  assert.match((await uncovered.textContent()) ?? '', /ausente.*backup.*src\/tarefas\.js:3.*mencionado.*relatorio/s)
  await uncovered.getByRole('button', { name: 'Copiar a citação de backup' }).click()
  await win.getByText('Citação na área de transferência.').waitFor()
  assert.equal(await clipboard(), '`tarefa:backup`')

  // Sem contrato: criar com o código, com confirmação.
  const contract = view.getByRole('region', { name: 'Contrato do backend' })
  await contract.getByText('O projeto não tem contrato do backend.').waitFor()
  await contract.getByRole('button', { name: 'Criar o contrato com o código' }).click()
  await win.getByRole('dialog').getByRole('button', { name: 'Criar o contrato' }).click()
  await win.getByText('contrato.obk gravado com 3 objetos do código').waitFor()
  await contract.getByText('O contrato está em dia com o código.').waitFor()
  assert.match(readFileSync(join(workspace, 'contrato.obk'), 'utf8'), /tarefa backup/)

  // Uma pessoa escreve por cima e o código muda: a aba mostra o que mudou, sem gravar.
  const text = readFileSync(join(workspace, 'contrato.obk'), 'utf8').trimEnd()
  writeFileSync(join(workspace, 'contrato.obk'), `${text}\ntarefa fila-pagamentos "A fila do time de pagamentos" origin=declared\n`)
  put('src/tarefas.js', jobs(['limpeza', 'relatorio', 'backup', 'arquivo']))
  await view.getByRole('button', { name: 'Ler o backend de novo' }).click()
  const changes = contract.getByRole('list', { name: 'Mudanças do código no contrato' })
  await changes.getByText('tarefa:arquivo').waitFor()
  assert.match((await changes.textContent()) ?? '', /novo\s*tarefa:arquivo/)
  await contract.getByRole('button', { name: 'tarefa' }).click()
  const objects = contract.getByRole('list', { name: 'Objetos de tarefa no contrato' })
  await objects.getByText('fila-pagamentos').waitFor()
  assert.match((await objects.textContent()) ?? '', /escrito à mão\s*fila-pagamentos\s*A fila do time de pagamentos/)
  if (screenshot) await win.screenshot({ path: screenshot })

  await contract.getByRole('button', { name: 'Sincronizar com o código' }).click()
  await win.getByRole('dialog').getByRole('button', { name: 'Sincronizar' }).click()
  await win.getByText('Contrato em dia: 1 mudança(s) gravada(s)').waitFor()
  await contract.getByText('O contrato está em dia com o código.').waitFor()
  const after = readFileSync(join(workspace, 'contrato.obk'), 'utf8')
  assert.match(after, /tarefa arquivo/)
  assert.match(after, /fila-pagamentos "A fila do time de pagamentos"/)

  // Depois do código mudar (tarefa arquivo), a seção relida aponta o fato novo que nenhuma página cita.
  const pendings = view.getByRole('list', { name: 'Pendências da documentação' })
  await pendings.getByText('arquivo', { exact: false }).first().waitFor({ timeout: 30_000 })
  assert.match((await pendings.textContent()) ?? '', /novo no código\s*tarefa arquivo/)

  // A busca da Documentação (vvpost search): a seção da página por relevância, e o clique abre a página.
  await panel.getByRole('searchbox', { name: 'Buscar na documentação' }).fill('relatorio de manhã')
  const results = panel.getByRole('listbox', { name: 'Resultados da busca' })
  await results.getByRole('option').first().waitFor({ timeout: 30_000 })
  assert.match((await results.textContent()) ?? '', /Projeto.*docs\/projeto\.md/s)
  if (process.env.E2E_SEARCH_SHOT) await win.screenshot({ path: process.env.E2E_SEARCH_SHOT })

  // A paleta abre a aba Backend de outro módulo.
  await nav.getByRole('button', { name: 'Quick Request', exact: true }).click()
  await win.keyboard.press('Control+k')
  await win.getByRole('dialog', { name: 'Paleta de comandos' }).waitFor()
  await win.keyboard.type('Cobertura e contrato do backend')
  await win.keyboard.press('Enter')
  await panel.getByTestId('backend-view').waitFor()
  assert.equal(await panel.getByRole('radio', { name: 'Backend' }).getAttribute('aria-checked'), 'true')

  assert.deepEqual(errors, [])
  console.log('ok: aba Backend com a cobertura, o contrato criado com o código, o sync com confirmação, Código e páginas e a busca')
} finally {
  await app.close()
  for (const d of [workspace, userData]) rmSync(d, { recursive: true, force: true })
}
