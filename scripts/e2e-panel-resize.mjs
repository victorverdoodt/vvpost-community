#!/usr/bin/env node
// Teste ponta a ponta do layout dos painéis (build de produção em out/): arrastar a borda do
// explorador, do inspector e da divisão entre a edição e a resposta do Quick Request muda o
// tamanho; o tamanho volta depois de reabrir o app; duplo clique volta ao padrão; arrastar até o
// fim recolhe; o explorador passa para a direita pela paleta de comandos.
// Uso: npm run build && node scripts/e2e-panel-resize.mjs   (Linux sem display: xvfb-run -a)
// E2E_SCREENSHOT=<pasta> grava capturas do resultado.
import assert from 'node:assert/strict'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { setExplorer } from './e2e-helpers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const shots = process.env.E2E_SCREENSHOT

const workspace = join(mkdtempSync(join(tmpdir(), 'vvpost-panels-')), 'acme-payments')
cpSync(join(root, 'examples/demo-workspace'), workspace, { recursive: true })
const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
if (shots) mkdirSync(shots, { recursive: true })

const launch = () =>
  _electron.launch({
    executablePath: electronBin,
    args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
    env: { ...process.env, VVPOST_MCP_PORT: '0' }
  })

/** Arrasta a borda `handle` por `dx`, `dy` px, em passos, como a mão faria. */
async function drag(win, handle, dx, dy = 0) {
  const box = await handle.boundingBox()
  assert.ok(box, 'a borda arrastável está visível')
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await win.mouse.move(x, y)
  await win.mouse.down()
  for (let i = 1; i <= 8; i++) await win.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8)
  await win.mouse.up()
}
/**
 * A borda mostra a seta de redimensionar nativa (ew/ns-resize: o col/row-resize do Chromium não
 * aparece no Electron do Windows) e é uma borda com esse nome que está sob o mouse nos 8 px em volta da borda: nada a
 * cobre. Durante o arraste, o cursor vale na tela toda (html[data-resizing]).
 */
async function assertResizeCursor(win, handle, cursor) {
  const r = await handle.evaluate((h) => {
    const b = h.getBoundingClientRect()
    const v = h.getAttribute('aria-orientation') === 'vertical'
    // A um quarto do comprimento, longe do cruzamento com outra borda (explorador × edição).
    const at = (d) => (v ? document.elementFromPoint(b.left + d, b.top + b.height / 4) : document.elementFromPoint(b.left + b.width / 4, b.top + d))
    return { cursor: getComputedStyle(h).cursor, thick: v ? b.width : b.height, covered: [0.5, 2, 4, 6, 7.5].filter((d) => at(d)?.getAttribute('aria-label') !== h.getAttribute('aria-label')) }
  })
  assert.equal(r.cursor, cursor, 'o cursor da borda é o de redimensionar')
  assert.ok(r.thick >= 8, `a borda tem ao menos 8 px para pegar (${r.thick})`)
  assert.deepEqual(r.covered, [], 'nada cobre a borda')
  const box = await handle.boundingBox()
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await win.mouse.down()
  const during = await win.evaluate(() => ({ flag: document.documentElement.dataset.resizing, main: getComputedStyle(document.querySelector('main') ?? document.body).cursor }))
  await win.mouse.up()
  assert.equal(during.flag, cursor, 'o arraste marca o cursor na tela toda')
  assert.equal(during.main, cursor, 'durante o arraste o resto da tela também mostra o cursor de redimensionar')
  assert.equal(await win.evaluate(() => document.documentElement.dataset.resizing), undefined, 'soltar devolve o cursor')
}

const widthOf = async (loc) => Math.round((await loc.boundingBox()).width)
const heightOf = async (loc) => Math.round((await loc.boundingBox()).height)

let app = await launch()
try {
  let win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  const shot = async (name) => {
    if (!shots) return
    await win.waitForTimeout(300)
    await win.screenshot({ path: join(shots, `${name}.png`) })
  }

  // Explorador: a borda direita ajusta a largura.
  await win.locator('[data-start-screen]').waitFor()
  // As medidas abaixo contam com a sidebar recolhida (48 px); no primeiro uso ela começa expandida.
  await win.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Recolher a navegação' }).click()
  await setExplorer(win)
  // O invólucro leva a largura (com a borda); o explorador fica dentro dele.
  const explorer = win.locator('[data-explorer-side]')
  const explorerHandle = win.getByRole('separator', { name: 'Largura do explorador' })
  await assertResizeCursor(win, explorerHandle, 'ew-resize')
  const before = await widthOf(explorer)
  await drag(win, explorerHandle, 140)
  const wider = await widthOf(explorer)
  assert.ok(wider >= before + 120, `o explorador alargou (${before} → ${wider})`)

  // Quick Request: a divisão entre a edição e a resposta ajusta a altura da edição (na requisição do Ctrl+N).
  await win.keyboard.press('Control+n')
  await win.locator('main > div:not([hidden]) input[aria-label="URL"]').waitFor()
  const splitHandle = win.getByRole('separator', { name: 'Altura da edição da requisição' })
  const editing = win.locator('main > div:not([hidden]) section').filter({ has: win.getByRole('tablist', { name: 'Requisição' }) }).first()
  await assertResizeCursor(win, splitHandle, 'ns-resize')
  const editBefore = await heightOf(editing)
  await drag(win, splitHandle, 0, 120)
  const editAfter = await heightOf(editing)
  assert.ok(editAfter >= editBefore + 100, `a edição cresceu (${editBefore} → ${editAfter})`)

  // Inspector: a borda esquerda ajusta a largura (agora até 720 px, não mais 440).
  const inspector = win.locator('main > div:not([hidden]) aside[data-inspector-mode="inline"]').first()
  await inspector.waitFor()
  const inspectorHandle = inspector.getByRole('separator', { name: 'Largura do inspector' })
  await assertResizeCursor(win, inspectorHandle, 'ew-resize')
  const inspBefore = await widthOf(inspector)
  await drag(win, inspectorHandle, -200)
  const inspAfter = await widthOf(inspector)
  assert.ok(inspAfter >= inspBefore + 120 && inspAfter > 440, `o inspector alargou além do antigo limite (${inspBefore} → ${inspAfter})`)
  await shot('paineis-redimensionados')

  // Reabrir o app: os tamanhos voltam como ficaram no workspace.
  await app.close()
  app = await launch()
  win = await app.firstWindow()
  win.on('pageerror', (e) => errors.push(e.message))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 900))
  await win.locator('[data-start-screen]').waitFor()
  await win.keyboard.press('Control+n')
  const explorer2 = win.locator('[data-explorer-side]')
  await setExplorer(win)
  assert.equal(await widthOf(explorer2), wider, 'a largura do explorador ficou lembrada')
  const inspector2 = win.locator('main > div:not([hidden]) aside[data-inspector-mode="inline"]').first()
  assert.ok(Math.abs((await widthOf(inspector2)) - inspAfter) <= 1, 'a largura do inspector ficou lembrada')

  // Duplo clique na borda volta ao padrão (240 px).
  await win.getByRole('separator', { name: 'Largura do explorador' }).dblclick()
  assert.equal(await widthOf(explorer2), 240, 'duplo clique volta à largura padrão')

  // A paleta de comandos passa o explorador para a direita; a borda passa para o lado esquerdo dele.
  await win.keyboard.press('Control+K')
  await win.keyboard.type('Mover o explorador para a direita')
  await win.keyboard.press('Enter')
  await win.locator('[data-explorer-side="right"]').waitFor()
  const exBox = await explorer2.boundingBox()
  const mainBox = await win.locator('main').boundingBox()
  assert.ok(exBox.x > mainBox.x + mainBox.width - 2, 'o explorador ficou à direita da área de trabalho')
  await drag(win, win.getByRole('separator', { name: 'Largura do explorador' }), -100)
  assert.ok((await widthOf(explorer2)) >= 320, 'à direita, arrastar para a esquerda alarga')
  await shot('explorador-a-direita')

  // Arrastar a borda até quase zero recolhe o explorador, como no VS Code.
  await drag(win, win.getByRole('separator', { name: 'Largura do explorador' }), 400)
  await win.getByRole('tree', { name: 'Arquivos do projeto' }).waitFor({ state: 'hidden' })

  assert.deepEqual(errors, [], 'sem erros no renderer')
  console.log('e2e-panel-resize: ok')
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
}
