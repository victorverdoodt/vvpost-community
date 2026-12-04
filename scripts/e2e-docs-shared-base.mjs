#!/usr/bin/env node
// Teste ponta a ponta da herança de páginas entre projetos (build de produção em out/): o documento do projeto herda a
// base do Compartilhado (herda: /docs/modelos/projeto.md); o editor monta a base com a seção reescrita, o painel Origem
// das seções diz que a seção veio do Compartilhado, e o clique troca para o Compartilhado e abre a base.
// Uso: npm run build && node scripts/e2e-docs-shared-base.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-docs-shared-'))
const put = (path, data) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
}
put('docs/modelos/projeto.md', '## Visão geral\n\nTexto comum aos projetos.\n\n## Operação\n\nRoda no VVCloud.\n')
put('pedidos/vvpost.project.json', { id: 'pedidos', name: 'Pedidos' })
put('pedidos/vvpost.docs.json', { source: 'docs/projeto.md' })
put('pedidos/docs/projeto.md', '---\nherda: /docs/modelos/projeto.md\n---\n## Operação\n\nRoda no cluster de pedidos.\n')

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: join(workspace, 'pedidos') }))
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
  const project = win.getByRole('button', { name: 'Trocar de projeto' })
  await win.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Documentação' }).click()
  await project.getByText('Pedidos').waitFor()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByRole('radio', { name: 'Editor' }).click()
  const editor = panel.getByRole('region', { name: 'Editor da documentação do projeto' })
  await editor.locator('[data-editor="monaco"]').waitFor()

  // A base vem do Compartilhado: a seção comum herdada, a Operação reescrita no projeto.
  const origins = editor.getByLabel('Origem das seções')
  const shared = origins.getByRole('button').filter({ hasText: 'Visão geral' })
  await shared.getByText('herdada do Compartilhado (docs/modelos/projeto.md)').waitFor({ timeout: 60_000 })
  await origins.getByRole('button').filter({ hasText: 'Operação' }).getByText('reescrita aqui').waitFor()
  await editor.getByRole('log', { name: 'Log da compilação' }).getByText('sem problemas').waitFor()

  // O clique troca para o Compartilhado e abre a base.
  await shared.click()
  await project.getByText('Compartilhado').waitFor()
  await win.getByRole('tab', { name: /projeto\.md/ }).waitFor()
  await win.getByText('docs/modelos/projeto.md', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('E2E herança entre projetos: ok')
} finally {
  await app.close()
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
}
