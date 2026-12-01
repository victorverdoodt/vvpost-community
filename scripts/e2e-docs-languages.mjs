#!/usr/bin/env node
// Teste ponta a ponta da documentação em vários idiomas (build de produção em out/): no
// explorador, guia-de-integracao.en.md fica dentro da página nativa; a aba troca de idioma e a
// tradução que ficou para trás se marca em dia; "Traduzir para…" cria a tradução; a visualização
// do projeto troca o documento inteiro de idioma.
// Uso: npm run build && node scripts/e2e-docs-languages.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'
import { setExplorer } from './e2e-helpers.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-docs-languages-'))
cpSync(join(root, 'examples/demo-workspace'), workspace, { recursive: true })
// A tradução em inglês do guia, sem a marca: ainda não conferida, fica desatualizada.
const guide = 'docs/guia-de-integracao.md'
const guideEn = 'docs/guia-de-integracao.en.md'
writeFileSync(join(workspace, guideEn), '# Integration guide\n\nTo charge a customer, get the token and create the charge.\n')
const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
const app = await _electron.launch({
  executablePath: electronBin,
  args: [...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), `--user-data-dir=${userData}`, root],
  env: { ...process.env, VVPOST_MCP_PORT: '0', VVPOST_LOCALE: 'pt-BR' }
})

try {
  const win = await app.firstWindow()
  const errors = []
  win.on('pageerror', (e) => errors.push(e.message))
  await setExplorer(win)
  const tree = win.getByRole('tree', { name: 'Arquivos do projeto' })

  // A tradução fica dentro da página nativa, que mostra o código do idioma.
  const nativeRow = tree.getByRole('treeitem').filter({ has: win.getByRole('button', { name: /^guia-de-integracao\.md/ }) })
  await nativeRow.waitFor()
  assert.match(await nativeRow.innerText(), /EN$/)
  assert.equal(await tree.getByRole('button', { name: /^guia-de-integracao\.en\.md/ }).count(), 0, 'a tradução apareceu solta')
  await nativeRow.getByRole('button', { name: 'Expandir' }).click()
  const enRow = tree.getByRole('button', { name: /^guia-de-integracao\.en\.md/ })
  await enRow.getByText('desatualizada').waitFor()
  assert.match(await enRow.innerText(), /English/)

  // Interface em português: o clique na página abre a nativa; a troca de idioma abre a tradução.
  await nativeRow.getByRole('button', { name: /^guia-de-integracao\.md/ }).click()
  const nativeTab = win.getByRole('region', { name: `Documento ${guide}` })
  await nativeTab.waitFor()
  await nativeTab.getByRole('radiogroup', { name: 'Idioma da página' }).getByRole('radio', { name: 'English' }).click()
  const enTab = win.getByRole('region', { name: `Documento ${guideEn}` })
  await enTab.waitFor()
  const banner = enTab.getByRole('status').filter({ hasText: 'mudou depois desta tradução' })
  await banner.waitFor()
  await banner.getByRole('button', { name: 'Marcar como em dia' }).click()
  await banner.waitFor({ state: 'detached' })
  assert.match(readFileSync(join(workspace, guideEn), 'utf8'), /^<!-- vvpost:translation-of [0-9a-f]{12} -->\n# Integration guide/)
  await enRow.getByText('desatualizada').waitFor({ state: 'detached' })

  // Traduzir para… cria a tradução ao lado, com o texto original, e abre a aba.
  await nativeRow.getByRole('button', { name: /^guia-de-integracao\.md/ }).click({ button: 'right' })
  await win.getByRole('menu', { name: `Documento ${guide}` }).getByRole('menuitem', { name: /^Traduzir para/ }).click()
  const ask = win.getByRole('dialog', { name: 'Traduzir guia-de-integracao.md' })
  const code = ask.getByRole('textbox')
  await code.fill('pt-br')
  await ask.getByText('Português (Brasil) é o idioma nativo do projeto.').waitFor()
  await code.fill('es')
  await ask.getByRole('button', { name: 'Criar tradução' }).click()
  await win.getByRole('region', { name: 'Documento docs/guia-de-integracao.es.md' }).waitFor()
  assert.equal(readFileSync(join(workspace, 'docs/guia-de-integracao.es.md'), 'utf8'), readFileSync(join(workspace, guide), 'utf8'))

  // A visualização do projeto troca o documento inteiro: o guia entra pela tradução em inglês.
  await win.getByRole('button', { name: 'Catálogo' }).click()
  const hierarchy = win.locator('main > div:not([hidden])').getByRole('navigation', { name: 'Hierarquia de conectores' })
  // A linha do projeto, no topo da hierarquia, abre a documentação do projeto.
  await hierarchy.getByRole('button', { name: /^vvpost-docs-languages-/ }).click()
  const viewer = win.getByRole('region', { name: 'Documentação gerada' })
  const languages = viewer.getByRole('radiogroup', { name: 'Idioma da documentação' })
  await languages.waitFor()
  assert.deepEqual(await languages.getByRole('radio').allInnerTexts(), ['Português (Brasil)', 'English', 'Español'])
  const article = viewer.getByRole('article')
  await article.getByText('Para cobrar um cliente').first().waitFor()
  await languages.getByRole('radio', { name: 'English' }).click()
  await article.getByText('To charge a customer, get the token and create the charge.').waitFor()
  assert.equal(await article.getByText('Para cobrar um cliente').count(), 0, 'o guia em português continuou no documento em inglês')
  await viewer.getByText(/páginas? sem tradução/).waitFor()

  assert.ok(existsSync(join(workspace, 'docs/guia-de-integracao.es.md')))
  assert.deepEqual(errors, [])
  console.log('E2E da documentação em vários idiomas: ok')
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(workspace, { recursive: true, force: true })
}
