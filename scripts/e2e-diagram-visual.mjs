#!/usr/bin/env node
// Teste ponta a ponta da vista Visual do editor de diagramas no app real (build de produção em out/):
// o fluxograma abre como canvas; arrastar uma forma cria o nó no código, puxar de uma alça cria a
// ligação, o campo da barra renomeia, Delete exclui, a direção muda o cabeçalho, e o que se digita no
// código aparece no canvas. Na sequência, arrastar o ponto de uma coluna cria a mensagem e arrastar a
// coluna reordena os participantes, e uma mensagem escolhida vira um bloco (loop, alt com ramo) que se
// desfaz pela barra. Subgrafos: o quadro novo recebe o nó arrastado e a barra tira o nó e desfaz o
// quadro. Estados: forma da paleta, transição pela alça, "Ligar ao fim", renomear e o estado composto
// novo que recebe um estado pela barra e se desfaz. Arquitetura (architecture-beta): a ligação puxada
// de um lado do serviço até o lado do outro, o serviço da paleta, as setas e o grupo pela barra.
// Salvar grava o mesmo texto que as duas vistas mostram.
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
put(workspace, 'docs/projeto.md', ['# Arquitetura', '', '```mermaid', 'flowchart LR', '  %% fica como está', '  api[API] --> banco[(Banco)]', '```', '', '{{> diagram docs/diagramas/fila.mmd}}', '', '{{> diagram docs/diagramas/grupos.mmd}}', '', '{{> diagram docs/diagramas/estados.mmd}}', '', '{{> diagram docs/diagramas/arquitetura.mmd}}', ''].join('\n'))
put(workspace, 'docs/diagramas/fila.mmd', 'sequenceDiagram\n  participant API\n  participant Fila\n  API->>Fila: evento\n')
put(workspace, 'docs/diagramas/grupos.mmd', 'flowchart LR\n  a[A] --> b[B]\n  c[C]\n')
put(workspace, 'docs/diagramas/estados.mmd', 'stateDiagram-v2\n  [*] --> Pendente\n  Pendente --> Pago\n')
put(workspace, 'docs/diagramas/arquitetura.mmd', 'architecture-beta\n  group api(cloud)[API]\n  service db(database)[Banco] in api\n  service web(server)[Web]\n')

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

  // Blocos: a mensagem escolhida vira um loop; o texto e o tipo mudam pela barra; desfazer tira o bloco.
  await visual.getByTestId('visual-message-0').click()
  await visual.getByLabel('Envolver em bloco').selectOption('loop')
  await waitCode(/loop\s+API->>Fila: evento\s+end/)
  await visual.getByTestId('visual-block-0').waitFor()
  const blockText = visual.getByLabel('Texto do bloco')
  await blockText.fill('até confirmar')
  await blockText.press('Enter')
  await waitCode(/loop até confirmar/)
  await visual.getByLabel('Tipo do bloco').selectOption('alt')
  await visual.getByRole('button', { name: 'Ramo' }).click()
  await waitCode(/alt até confirmar\s+API->>Fila: evento\s+else senão\s+end/)
  // Arrastar a outra mensagem para o ramo leva ela para dentro dele.
  await visual.getByTestId('visual-message-1').dragTo(visual.getByTestId('visual-branch-0-0'))
  await waitCode(/else senão\s+Fila->>API: ack\s+end/)
  await visual.getByTestId('visual-block-0').getByRole('button', { name: /Bloco alt/ }).click()
  await visual.getByRole('button', { name: 'Desfazer bloco' }).click()
  await visual.getByTestId('visual-block-0').waitFor({ state: 'detached' })
  // Sem o bloco, o código volta a ser o que está salvo (Salvar fica desligado).
  await waitCode(/^sequenceDiagram\s+participant Fila\s+participant API\s+API->>Fila: evento\s+Fila->>API: ack\s*$/)
  await studio.getByText('não salvo').waitFor({ state: 'detached' })

  // Subgrafos: o quadro novo, o nó arrastado para dentro dele, a barra tira o nó e desfaz o quadro.
  await studio.getByRole('button', { name: 'Voltar' }).click()
  await viewer.getByRole('button', { name: 'Editar diagrama 3' }).click()
  await studio.getByText('docs/diagramas/grupos.mmd', { exact: true }).first().waitFor()
  await visual.and(studio.locator('[data-kind="flowchart"]')).waitFor()
  await visual.getByTestId('visual-node-c').waitFor()
  await visual.getByRole('button', { name: 'Subgrafo', exact: true }).click()
  const ask = win.getByRole('dialog', { name: 'Novo subgrafo' })
  await ask.getByRole('textbox').fill('Nuvem')
  await ask.getByRole('textbox').press('Enter')
  await waitCode(/subgraph nuvem \[Nuvem\]\s+end/)
  const box = visual.getByTestId('visual-group-nuvem')
  await box.waitFor()
  const node = await visual.getByTestId('visual-node-c').boundingBox()
  const frame = await box.boundingBox()
  await win.mouse.move(node.x + node.width / 2, node.y + node.height / 2)
  await win.mouse.down()
  await win.mouse.move(frame.x + frame.width / 2, frame.y + frame.height / 2 + 8, { steps: 15 })
  await win.mouse.up()
  await waitCode(/subgraph nuvem \[Nuvem\]\s+c\s+end/)
  await visual.getByTestId('visual-node-c').click()
  await visual.getByLabel('Subgrafo do nó').selectOption('')
  await waitCode(/subgraph nuvem \[Nuvem\]\s+end/)
  await visual.getByTestId('visual-node-a').click()
  await visual.getByLabel('Subgrafo do nó').selectOption('nuvem')
  await waitCode(/subgraph nuvem \[Nuvem\]\s+a\s+end/)
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/grupos.mmd').waitFor()
  assert.equal(read('docs/diagramas/grupos.mmd'), 'flowchart LR\n  a[A] --> b[B]\n  c[C]\n  subgraph nuvem [Nuvem]\n    a\n  end\n')
  await box.click({ position: { x: 20, y: 8 } })
  await visual.getByRole('button', { name: 'Desfazer subgrafo' }).click()
  await box.waitFor({ state: 'detached' })
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/grupos.mmd').nth(1).waitFor()
  assert.equal(read('docs/diagramas/grupos.mmd'), 'flowchart LR\n  a[A] --> b[B]\n  c[C]\n  a\n')

  // Estados: a paleta cria a escolha, a alça liga, "Ligar ao fim" e o nome pela barra.
  await studio.getByRole('button', { name: 'Voltar' }).click()
  await viewer.getByRole('button', { name: 'Editar diagrama 4' }).click()
  await studio.getByText('docs/diagramas/estados.mmd', { exact: true }).first().waitFor()
  await visual.and(studio.locator('[data-kind="state"]')).waitFor()
  await visual.getByTestId('visual-node-Pago').waitFor()
  await visual.getByRole('button', { name: 'Forma Escolha' }).click()
  await waitCode(/state Escolha <<choice>>/)
  const fromHandle = await visual.locator('.react-flow__node[data-id="Pendente"] .react-flow__handle.source').boundingBox()
  const choice = await visual.getByTestId('visual-node-Escolha').boundingBox()
  await win.mouse.move(fromHandle.x + fromHandle.width / 2, fromHandle.y + fromHandle.height / 2)
  await win.mouse.down()
  await win.mouse.move(choice.x + choice.width / 2, choice.y + choice.height / 2, { steps: 12 })
  await win.mouse.up()
  await waitCode(/Pendente --> Escolha/)
  await visual.getByTestId('visual-node-Pago').click()
  await visual.getByRole('button', { name: 'Ligar ao fim' }).click()
  await waitCode(/Pago --> \[\*\]/)
  const stateName = visual.getByLabel('Texto do nó')
  await stateName.fill('Pago com Pix')
  await stateName.press('Enter')
  await waitCode(/state "Pago com Pix" as Pago/)
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/estados.mmd').waitFor()
  assert.equal(
    read('docs/diagramas/estados.mmd'),
    'stateDiagram-v2\n  [*] --> Pendente\n  Pendente --> Pago\n  state Escolha <<choice>>\n  Pendente --> Escolha\n  Pago --> [*]\n  state "Pago com Pix" as Pago\n'
  )

  // Estado composto: o novo pela barra, o estado entra nele pelo seletor, e a barra do quadro o desfaz.
  await pane.click({ position: { x: 5, y: 5 } })
  await visual.getByRole('button', { name: 'Estado composto', exact: true }).click()
  const askComposite = win.getByRole('dialog', { name: 'Novo estado composto' })
  await askComposite.getByRole('textbox').fill('Conferência')
  await askComposite.getByRole('textbox').press('Enter')
  await waitCode(/state "Conferência" as Conferencia \{\s+\}/)
  await visual.getByTestId('visual-group-Conferencia').waitFor()
  await visual.getByTestId('visual-node-Escolha').click()
  await visual.getByLabel('Estado composto do estado').selectOption('Conferencia')
  await waitCode(/as Conferencia \{\s+state Escolha <<choice>>\s+\}/)
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/estados.mmd').nth(1).waitFor()
  assert.equal(
    read('docs/diagramas/estados.mmd'),
    'stateDiagram-v2\n  [*] --> Pendente\n  Pendente --> Pago\n  Pago --> [*]\n  state "Pago com Pix" as Pago\n  state "Conferência" as Conferencia {\n    state Escolha <<choice>>\n  }\n  Pendente --> Escolha\n'
  )
  await visual.getByTestId('visual-group-Conferencia').click({ position: { x: 20, y: 8 } })
  await visual.getByRole('button', { name: 'Desfazer estado composto' }).click()
  await visual.getByTestId('visual-group-Conferencia').waitFor({ state: 'detached' })
  await waitCode(/state Escolha <<choice>>\s+Pendente --> Escolha/)
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/estados.mmd').nth(2).waitFor()
  assert.equal(
    read('docs/diagramas/estados.mmd'),
    'stateDiagram-v2\n  [*] --> Pendente\n  Pendente --> Pago\n  Pago --> [*]\n  state "Pago com Pix" as Pago\n  state Escolha <<choice>>\n  Pendente --> Escolha\n'
  )

  // Arquitetura: a ligação sai do lado direito do Web e chega no esquerdo do Banco; a paleta cria o
  // disco, a barra põe a seta e leva o Web para o grupo.
  await studio.getByRole('button', { name: 'Voltar' }).click()
  await viewer.getByRole('button', { name: 'Editar diagrama 5' }).click()
  await studio.getByText('docs/diagramas/arquitetura.mmd', { exact: true }).first().waitFor()
  await visual.and(studio.locator('[data-kind="architecture"]')).waitFor()
  await visual.getByTestId('visual-node-db').waitFor()
  await visual.getByTestId('visual-group-api').waitFor()
  const right = await visual.locator('.react-flow__node[data-id="web"] .react-flow__handle[data-handleid="R"]').boundingBox()
  const left = await visual.locator('.react-flow__node[data-id="db"] .react-flow__handle[data-handleid="L"]').boundingBox()
  await win.mouse.move(right.x + right.width / 2, right.y + right.height / 2)
  await win.mouse.down()
  await win.mouse.move(left.x + left.width / 2, left.y + left.height / 2, { steps: 15 })
  await win.mouse.up()
  await waitCode(/web:R -- L:db/)
  await visual.getByRole('button', { name: 'Forma Disco' }).click()
  await waitCode(/service disco\(disk\)\[Disco\]/)
  await pane.click({ position: { x: 5, y: 5 } })
  const archEdge = visual.locator('.react-flow__edge').first()
  await archEdge.waitFor({ state: 'visible' })
  await archEdge.click({ force: true })
  await visual.getByLabel('Setas da ligação').selectOption('->')
  await waitCode(/web:R --> L:db/)
  await visual.getByTestId('visual-node-web').click()
  await visual.getByLabel('Grupo do serviço').selectOption('api')
  await waitCode(/service web\(server\)\[Web\] in api/)
  await studio.getByRole('button', { name: 'Salvar', exact: true }).click()
  await win.getByText('Diagrama salvo em docs/diagramas/arquitetura.mmd').waitFor()
  assert.equal(
    read('docs/diagramas/arquitetura.mmd'),
    'architecture-beta\n  group api(cloud)[API]\n  service db(database)[Banco] in api\n  service web(server)[Web] in api\n  service disco(disk)[Disco]\n  web:R --> L:db\n'
  )

  assert.deepEqual(errors, [])
  console.log('E2E do editor visual de diagramas: ok')
} finally {
  await app.close()
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
}
