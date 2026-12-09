#!/usr/bin/env node
// Teste ponta a ponta dos grupos do Explorador (build de produção em out/): o cabeçalho de cada grupo conta os arquivos
// com mudança não commitada no Git (Proposta e requisitos, Código) e os problemas (segredo pendente em Ambientes e
// segredos); o Código lista a pasta sem o que o .gitignore ignora.
// Uso: npm run build && node scripts/e2e-explorer-groups.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-explorer-groups-'))
cpSync(join(root, 'examples/demo-workspace'), workspace, { recursive: true })
mkdirSync(join(workspace, 'src'), { recursive: true })
mkdirSync(join(workspace, 'dist'), { recursive: true })
writeFileSync(join(workspace, 'src', 'app.ts'), 'export const app = 1\n')
writeFileSync(join(workspace, 'dist', 'app.js'), 'gerado\n')
writeFileSync(join(workspace, '.gitignore'), 'dist/\n')
const git = (...args) => execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@localhost', ...args], { cwd: workspace })
git('init', '-q')
git('add', '-A')
git('commit', '-qm', 'base')
// Depois do commit: uma página nova, um arquivo do código mudado e um novo.
mkdirSync(join(workspace, 'docs'), { recursive: true })
writeFileSync(join(workspace, 'docs', 'proposta-e2e.md'), '# Proposta\n')
writeFileSync(join(workspace, 'src', 'app.ts'), 'export const app = 2\n')
writeFileSync(join(workspace, 'src', 'novo.ts'), 'export {}\n')

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0' }
})

try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await win.locator('[data-start-screen]').waitFor()
  await win.keyboard.press('Control+Shift+E')
  const tree = win.getByRole('tree', { name: 'Arquivos do projeto' })
  const header = (name) => tree.getByRole('group', { name }).getByRole('button', { name: new RegExp(`^${name}`) }).first()

  // Proposta e requisitos: a página nova conta 1; Código: o arquivo mudado e o novo contam 2.
  await header('Proposta e requisitos').getByTitle('1 arquivo(s) com mudança não commitada').waitFor()
  await header('Código').getByTitle('2 arquivo(s) com mudança não commitada').waitFor()
  assert.equal(await header('Contrato').getByTitle(/mudança não commitada/).count(), 0, 'Contrato não mudou')

  // Código sem o que o .gitignore ignora.
  const code = tree.getByRole('group', { name: 'Código' })
  await code.getByRole('button', { name: 'src', exact: true }).waitFor()
  assert.equal(await code.getByRole('button', { name: 'dist', exact: true }).count(), 0, 'dist/ está no .gitignore')

  if (screenshot) await win.screenshot({ path: screenshot })

  // Commitado, os contadores somem (relê ao voltar o foco da janela).
  git('add', '-A')
  git('commit', '-qm', 'tudo')
  await win.evaluate(() => window.dispatchEvent(new Event('focus')))
  await header('Código').getByTitle(/mudança não commitada/).waitFor({ state: 'detached' })
  await header('Proposta e requisitos').getByTitle(/mudança não commitada/).waitFor({ state: 'detached' })

  assert.deepEqual(errors, [])
  console.log('E2E dos grupos do Explorador: ok')
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
}
