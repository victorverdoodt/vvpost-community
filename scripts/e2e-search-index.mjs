#!/usr/bin/env node
// O índice da busca montado ao abrir o app: o indicador "Busca" da barra de status passa por "lendo" e fica pronto,
// por palavra (sem a busca por sentido instalada). Com E2E_SEMANTIC_DIR apontando uma instalação
// (vvpost search --install-semantic), confere também a indexação dos vetores e o "palavra e sentido".
// Uso: npm run build && node scripts/e2e-search-index.mjs
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const workspace = mkdtempSync(join(tmpdir(), 'vvpost-search-ws-'))
const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
const semantic = process.env.E2E_SEMANTIC_DIR || mkdtempSync(join(tmpdir(), 'vvpost-sem-'))
mkdirSync(join(workspace, 'docs'), { recursive: true })
writeFileSync(join(workspace, 'docs/pedidos.md'), '# Pedidos\n\n## Cancelamento\n\nO pedido pago se cancela em até 7 dias.\n\n## Reembolso\n\nO estorno sai no mesmo cartão.\n')
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))

const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_LOCALE: 'pt-BR', VVPOST_SEMANTIC_DIR: semantic }
})
try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  const status = win.getByRole('button', { name: /^Busca:/ })
  await status.waitFor({ timeout: 30_000 })
  const ready = process.env.E2E_SEMANTIC_DIR ? 'Busca: palavra e sentido' : 'Busca: por palavra'
  await win.waitForFunction((text) => [...document.querySelectorAll('footer button')].some((b) => b.textContent?.trim() === text), ready, { timeout: 120_000 }).catch(async (e) => {
    throw new Error(`${e.message}\n${await status.textContent()}: ${await status.getAttribute('title')}`)
  })
  const title = await status.getAttribute('title')
  assert.match(title ?? '', /Índice pronto: \d+ unidades/)
  if (!process.env.E2E_SEMANTIC_DIR) assert.match(title ?? '', /--install-semantic/)
  assert.deepEqual(errors, [])
  console.log(`ok: ${ready} (${title?.split('.')[0]})`)
} finally {
  await app.close()
  for (const d of [workspace, userData, ...(process.env.E2E_SEMANTIC_DIR ? [] : [semantic])]) rmSync(d, { recursive: true, force: true })
}
