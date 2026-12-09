#!/usr/bin/env node
// Teste ponta a ponta dos grupos do Explorador (build de produção em out/): o cabeçalho de cada grupo conta os arquivos
// com mudança não commitada no Git (Proposta e requisitos, Código) e os problemas (segredo pendente em Ambientes e
// segredos); o Código lista a pasta sem o que o .gitignore ignora.
// Uso: npm run build && node scripts/e2e-explorer-groups.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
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

// Um GitHub de mentira para a conta do VVPost: o token pessoal e o device flow (o código pendente até o fim do teste).
const github = createServer((req, res) => {
  const json = (status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(data))
  }
  req.resume()
  req.on('end', () => {
    if (req.url === '/api/v3/user') return req.headers.authorization === 'Bearer tok-e2e' ? json(200, { login: 'pessoa-e2e' }) : json(401, { message: 'Bad credentials' })
    if (req.url === '/login/device/code') return json(200, { device_code: 'd', user_code: 'WXYZ-9876', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 })
    if (req.url === '/login/oauth/access_token') return json(200, { error: 'authorization_pending' })
    json(404, {})
  })
})
await new Promise((r) => github.listen(0, '127.0.0.1', r))
const githubApi = `http://127.0.0.1:${github.address().port}/api/v3`

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0', VVPOST_GITHUB_API: githubApi, VVPOST_GITHUB_CLIENT_ID: 'cid-e2e', GH_TOKEN: '', GITHUB_TOKEN: '', GCM_INTERACTIVE: 'never' }
})

try {
  // O "Entrar com GitHub" abre o navegador do sistema: aqui ele só anota o endereço. Um navegador de verdade no CI
  // herdaria a saída do teste e deixaria o e2e-all esperando para sempre.
  await app.evaluate(({ shell }) => {
    shell.openExternal = async (url) => void (globalThis.__opened = url)
  })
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

  // A conta do GitHub no topo da árvore Workspace: o device flow mostra o código; o token pessoal entra e sai.
  const account = tree.getByLabel('Conta do GitHub')
  await account.getByRole('button', { name: 'Entrar com GitHub' }).click()
  await account.getByLabel('Código de autorização').getByText('WXYZ-9876').waitFor()
  assert.equal(await app.evaluate(() => globalThis.__opened), 'https://github.com/login/device')
  await account.getByRole('button', { name: 'Cancelar' }).click()
  await account.getByRole('button', { name: 'Usar um token' }).click()
  await account.getByLabel('Token do GitHub').fill('tok-ruim')
  await account.getByRole('button', { name: 'Entrar', exact: true }).click()
  await account.getByRole('alert').getByText(/recusou o token/).waitFor()
  await account.getByLabel('Token do GitHub').fill('tok-e2e')
  await account.getByRole('button', { name: 'Entrar', exact: true }).click()
  await tree.getByLabel('Conta do GitHub').getByText('GitHub: pessoa-e2e').waitFor()
  await tree.getByLabel('Conta do GitHub').getByRole('button', { name: 'Sair da conta do GitHub' }).click()
  await tree.getByLabel('Conta do GitHub').getByRole('button', { name: 'Entrar com GitHub' }).waitFor()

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
  github.closeAllConnections()
  github.close()
}
