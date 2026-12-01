#!/usr/bin/env node
// Teste ponta a ponta da vista Visual do editor de diagramas no app real (build de produção em out/):
// o fluxograma abre como canvas; arrastar uma forma cria o nó no código, puxar de uma alça cria a
// ligação, o campo da barra renomeia, Delete exclui, a direção muda o cabeçalho, e o que se digita no
// código aparece no canvas. Na sequência, arrastar o ponto de uma coluna cria a mensagem e arrastar a
// coluna reordena os participantes. Salvar grava o mesmo texto que as duas vistas mostram.
// Uso: npm run build && node scripts/e2e-diagram-visual.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')
const screenshot = process.env.E2E_SCREENSHOT

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-diagram-visual-'))
const put = (base, path, data) => {
  mkdirSync(dirname(join(base, path)), { recursive: true })
  writeFileSync(join(base, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
const read = (path) => readFileSync(join(workspace, path), 'utf8')
put(workspace, 'vvpost.docs.json', { title: 'Arquitetura', cover: false, toc: false })
put(workspace, 'docs/projeto.md', ['# Arquitetura', '', '```mermaid', 'flowchart LR', '  %% fica como está', '  api[API] --> banco[(Banco)]', '```', '', '{{> diagram docs/diagramas/fila.mmd}}', ''].join('\n'))
put(workspace, 'docs/diagramas/fila.mmd', 'sequenceDiagram\n  participant API\n  participant Fila\n  API->>Fila: evento\n')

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

  const nav = win.getByRole('navigation', { name: 'Módulos' })
  await nav.getByRole('button', { name: 'Documentação' }).click()
  const panel = win.locator('main > div:not([hidden])')
  const viewer = panel.getByRole('region', { name: 'Documentação gerada' })
  await viewer.locator('figure.mermaid-diagram svg').nth(1).waitFor({ timeout: 30_000 })

  await viewer.getByRole('button', { name: 'Editar diagrama 1' }).click()
  const studio = panel.getByLabel('Editor de diagramas', { exact: true })
  await studio.locator('[data-editor="monaco"]').waitFor()
  const codeText = () => studio.locator('.monaco-editor .view-lines').first().innerText()
  const waitCode = async (re) => {
    for (let i = 0; i < 50; i++) {
      const text = (await codeText()).replace(/[\u00a0\u200b]/g, (c) => (c === '\u00a0' ? ' ' : ''))
      if (re.test(text)) return text
      await win.waitForTimeout(100)
    }
    assert.fail(`o código não chegou em ${re}: ${JSON.stringify(await codeText())}`)
  }

  // Vista Visual: o fluxograma vira canvas com os nós do código.
  await studio.getByRole('radio', { name: 'Visual' }).click()
  const visual = studio.getByTestId('diagram-visual')
  assert.equal(await visual.getAttribute('data-kind'), 'flowchart')
  await visual.getByTestId('visual-node-api').waitFor()
  await visual.getByTestId('visual-node-banco').waitFor()

  // Arrastar a forma Decisão para o canvas cria o nó no código.
  const pane = visual.locator('.react-flow__pane')
  await visual.getByRole('button', { name: 'Forma Decisão' }).dragTo(pane, { targetPosition: { x: 120, y: 260 } })
  await visual.getByTestId('visual-node-decisao').waitFor()
  await waitCode(/decisao\{Decisão\}/)
  await studio.getByText('não salvo').waitFor()

  // Com o nó escolhido, a barra renomeia.
  const name = visual.getByLabel('Texto do nó')
  await name.fill('Pago?')
  await name.press('Enter')
  await waitCode(/decisao\{Pago\?\}/)

  // Puxar da alça do nó API até a decisão cria a ligação.
  const handle = visual.locator('.react-flow__node[data-id="api"] .react-flow__handle.source')
  const target = visual.getByTestId('visual-node-decisao')
  const from = await handle.boundingBox()
  const to = await target.boundingBox()
  await win.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await win.mouse.down()
  await win.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await win.mouse.up()
  await waitCode(/api --> decisao/)

  // Ligação escolhida: texto pela barra, e Delete tira do código.
  await pane.click({ position: { x: 5, y: 5 } })
  // O fluxo redesenha as ligações depois de cada mudança no código: com force o clique não espera, então
  // a ligação precisa estar visível antes (no CI ela às vezes ainda estava sem tamanho).
  const edge = visual.locator('.react-flow__edge').first()
  await edge.waitFor({ state: 'visible' })
  await edge.click({ force: true })
  const edgeText = visual.getByLabel('Texto da ligação')
  await edgeText.fill('grava')
  await edgeText.press('Enter')
  await waitCode(/api\[API\] -->\|grava\| banco/)

  // Direção pela barra muda o cabeçalho.
  await pane.click({ position: { x: 5, y: 5 } })
  await visual.getByLabel('Direção do fluxograma').selectOption('TB')
  await waitCode(/flowchart TB/)

  // O que se digita no código aparece no canvas.
  await studio.locator('.monaco-editor').first().click()
  await win.keyboard.press('Control+End')
  await win.keyboard.type('\n  fila[Fila]')
  await visual.getByTestId('visual-node-fila').waitFor()

  await pane.click({ position: { x: 5, y: 5 } })
  if (screenshot) await win.screenshot({ path: screenshot })

  // Delete com o nó escolhido tira ele e as ligações; o Ctrl+Z do código desfaz.
  await visual.getByTestId('visual-node-decisao').click()
  await win.keyboard.press('Delete')
  await visual.getByTestId('visual-node-decisao').waitFor({ state: 'detached' })
  const after = await waitCode(/fila\[Fila\]/)
  assert.ok(!after.includes('decisao'), after)

  // Salvar grava no bloco do Markdown o mesmo texto: comentário intacto, ligações e nós novos.
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/projeto.md, linha 3').waitFor()
  const md = read('docs/projeto.md')
  assert.match(md, /```mermaid\nflowchart TB\n {2}%% fica como está\n {2}api\[API\] -->\|grava\| banco\[\(Banco\)\]\n+ {2}fila\[Fila\]\n```/)

  // Sequência: a vista Visual fica escolhida e mostra colunas e mensagens.
  await studio.getByRole('button', { name: 'Voltar' }).click()
  await viewer.getByRole('button', { name: 'Editar diagrama 2' }).click()
  await studio.getByText('docs/diagramas/fila.mmd', { exact: true }).first().waitFor()
  await visual.and(studio.locator('[data-kind="sequence"]')).waitFor()
  await visual.getByTestId('visual-message-0').waitFor()

  // Arrastar o ponto da coluna Fila até a API cria a mensagem de volta.
  await visual.getByTestId('visual-link-Fila').dragTo(visual.getByTestId('visual-participant-API'))
  await waitCode(/Fila->>API: mensagem/)
  const text = visual.getByLabel('Texto da mensagem')
  await text.fill('ack')
  await text.press('Enter')
  await waitCode(/Fila->>API: ack/)

  // Arrastar a coluna Fila para cima da API troca a ordem das declarações.
  await visual.getByTestId('visual-participant-Fila').dragTo(visual.getByTestId('visual-participant-API'))
  await waitCode(/participant Fila\s+participant API/)
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/fila.mmd').waitFor()
  assert.equal(read('docs/diagramas/fila.mmd'), 'sequenceDiagram\n  participant Fila\n  participant API\n  API->>Fila: evento\n  Fila->>API: ack\n')

  assert.deepEqual(errors, [])
  console.log('E2E do editor visual de diagramas: ok')
} finally {
  await app.close()
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
}
