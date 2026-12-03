#!/usr/bin/env node
// Teste ponta a ponta da rolagem da documentação no app real (build de produção em out/): com
// dezenas de diagramas Mermaid, tabelas e imagens, o texto que está na tela não pula quando um
// diagrama acima ou abaixo termina de desenhar, a página quase não muda de altura enquanto os
// diagramas chegam (a barra de rolagem não "foge") e, numa segunda passada, não muda nada.
// Uso: npm run build && node scripts/e2e-docs-scroll.mjs   (Linux sem display: xvfb-run -a)
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from 'playwright-core'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const electronBin = createRequire(import.meta.url)('electron')

const workspace = mkdtempSync(join(tmpdir(), 'vvpost-docs-scroll-'))
const put = (path, data) => {
  mkdirSync(dirname(join(workspace, path)), { recursive: true })
  writeFileSync(join(workspace, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}
put('connectors/loja.connector.vvpost.json', {
  id: 'connector.loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'https://loja.example' },
  endpoints: [{ id: 'listar', name: 'Listar', method: 'GET', path: '/itens' }]
})

// Diagramas de alturas bem diferentes (um passo, cadeias longas, sequências), tabelas e imagens.
const chain = (dir, n) => [`flowchart ${dir}`, ...Array.from({ length: n }, (_, i) => `  N${i}[Passo ${i}] --> N${i + 1}[Passo ${i + 1}]`)].join('\n')
const sequence = (n) => ['sequenceDiagram', '  participant A as App', '  participant B as API', ...Array.from({ length: n }, (_, i) => `  A->>B: chamada ${i}`)].join('\n')
const image = (w, h) =>
  `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#888"/></svg>`).toString('base64')}`
const sections = []
for (let i = 1; i <= 30; i++) {
  const diagram = [chain('TD', 1 + (i % 7)), chain('LR', 3 + (i % 5)), sequence(2 + (i % 9))][i % 3]
  const rows = Array.from({ length: 4 + (i % 12) }, (_, r) => `| ${r} | valor ${r} | descrição da linha ${r} |`)
  sections.push(
    `## Seção ${i}`,
    '',
    `Parágrafo da seção ${i}. `.repeat(12),
    '',
    '```mermaid',
    diagram,
    '```',
    '',
    '| # | Valor | Descrição |',
    '| - | - | - |',
    ...rows,
    '',
    i % 4 === 0 ? `![Imagem ${i}](${image(800, 200 + 40 * (i % 6))})` : '',
    '',
    `Fim da seção ${i}. `.repeat(8),
    ''
  )
}
// Sumário escrito no texto: o sumário fixo só entra quando ele sai da tela, sem vão reservado antes.
// Tabela larga e mais alta que a tela (caminhos de código que não quebram): ela rola para o lado
// dentro da própria caixa, e o que estava fora da tela ao abrir aparece pintado depois de rolar.
const wide = Array.from({ length: 10 }, (_, r) => `| \`src/Descontos/Servicos/Processamento/Etapas/ValidacaoOrcamento${r}Servico.cs\` | Duplicidade com outra concessão: o processamento recusa e devolve o motivo. | \`tests/Descontos/Servicos/Processamento/Etapas/ValidacaoOrcamento${r}ServicoTests.cs\` FIM${r} |`)
sections.push('## Tabela larga', '', '| Arquivo | Regra | Teste |', '| - | - | - |', ...wide, '', 'Depois da tabela larga.', '')
const summary = ['## Sumário', '', ...Array.from({ length: 30 }, (_, i) => `- Seção ${i + 1}`), '']
put('docs/projeto.md', ['# Rolagem estável', '', ...summary, ...sections].join('\n'))

const userData = mkdtempSync(join(tmpdir(), 'vvpost-e2e-'))
writeFileSync(join(userData, 'workspace.json'), JSON.stringify({ dir: workspace }))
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

  await win.getByRole('navigation', { name: 'Módulos' }).getByRole('button', { name: 'Documentação' }).click()
  const panel = win.locator('main > div:not([hidden])')
  await panel.getByRole('radio', { name: 'Visualizar' }).click()
  const viewer = panel.getByRole('region', { name: 'Documentação gerada' })
  await viewer.getByText('Fim da seção 30.').first().waitFor()
  const scroll = viewer.locator('#doc-scroll')

  // Com o sumário do texto na tela, nada ao lado do documento: nem a barra, nem o lugar dela vazio.
  const outline = viewer.getByRole('navigation', { name: 'Sumário fixo do documento' })
  await win.waitForTimeout(300)
  assert.equal(await outline.count(), 0, 'o sumário fixo (ou o lugar dele) aparece com o sumário do texto na tela')
  const left = async () => scroll.evaluate((el) => Math.round(el.getBoundingClientRect().left))
  const columnLeft = await left()

  /**
   * Rola a página de cima a baixo em passos de meia tela, esperando os diagramas perto da tela
   * desenharem a cada passo. Devolve quanto a altura da página mudou somada (a barra que "foge") e
   * o maior pulo do texto que estava no alto da tela (scroll anchoring). O passo em que o sumário
   * fixo entra não conta na altura: a coluna estreita e a página fica mais alta uma vez, por largura,
   * não por diagrama chegando; o que conta ali é o texto não pular.
   */
  const pass = () =>
    scroll.evaluate(async (el) => {
      const settle = async () => {
        // Os diagramas perto da tela desenham em alguns quadros; espera a altura ficar parada.
        let last = -1
        for (let i = 0; i < 40; i++) {
          await new Promise((r) => setTimeout(r, 50))
          const pending = el.querySelectorAll('.mermaid-pending').length
          const h = el.scrollHeight
          if (h === last && i > 3) return pending
          last = h
        }
      }
      const reading = () => {
        const top = el.getBoundingClientRect().top + 40
        const blocks = [...el.querySelectorAll('.markdown > p, .markdown > h2')]
        return blocks.find((b) => b.getBoundingClientRect().top >= top) ?? null
      }
      let grew = 0
      let jump = 0
      el.scrollTop = 0
      await settle()
      let height = el.scrollHeight
      while (el.scrollTop + el.clientHeight < el.scrollHeight - 2) {
        const outline = () => !!document.querySelector('nav[aria-label="Sumário fixo do documento"]')
        const had = outline()
        el.scrollTop += Math.round(el.clientHeight / 2)
        const block = reading()
        const before = block?.getBoundingClientRect().top ?? 0
        await settle()
        if (block) jump = Math.max(jump, Math.abs(block.getBoundingClientRect().top - before))
        if (outline() === had) grew += Math.abs(el.scrollHeight - height)
        height = el.scrollHeight
      }
      return { grew: Math.round(grew), jump: Math.round(jump), height }
    })

  // Rolando até o sumário do texto sair da tela, a barra entra e o texto no alto não sai do lugar.
  const entered = await scroll.evaluate(async (el) => {
    const list = el.querySelector('.markdown > ul')
    el.scrollTop = list.offsetTop + list.offsetHeight + 200
    await new Promise((r) => setTimeout(r, 300))
    const top = el.getBoundingClientRect().top
    const block = [...el.querySelectorAll('.markdown > p, .markdown > h2')].find((b) => b.getBoundingClientRect().top >= top + 40)
    return block?.textContent?.slice(0, 40)
  })
  await outline.waitFor()
  assert.ok((await left()) > columnLeft, 'a coluna do texto não abriu espaço para o sumário fixo')
  console.log('sumário fixo entrou; bloco no alto:', entered)

  // O sumário fixo acompanha a rolagem: o item destacado é a seção em leitura e fica à vista na
  // barra (a lista é mais alta que a tela; o destaque descia para fora dela). No fim do documento,
  // a última seção fica destacada mesmo sem o título subir até o alto.
  const spy = async (where) => {
    await scroll.evaluate((el, where) => {
      const heading = [...el.querySelectorAll('.markdown h2')].find((h) => h.textContent === where)
      el.scrollTop = heading ? el.scrollTop + heading.getBoundingClientRect().top - el.getBoundingClientRect().top - 8 : el.scrollHeight
    }, where)
    await win.waitForTimeout(400)
    return outline.evaluate((nav) => {
      const current = nav.querySelector('[aria-current]')
      if (!current) return { current: null }
      const box = nav.getBoundingClientRect()
      const item = current.getBoundingClientRect()
      return { current: current.textContent, inView: item.top >= box.top && item.bottom <= box.bottom }
    })
  }
  for (const section of ['Seção 3', 'Seção 18', 'Seção 29', 'Seção 7']) {
    const state = await spy(section)
    assert.equal(state.current, section, `o sumário fixo destaca ${state.current} com ${section} no alto da tela`)
    assert.ok(state.inView, `o destaque de ${section} ficou fora da área visível do sumário fixo`)
  }
  const end = await spy('fim')
  assert.equal(end.current, 'Tabela larga', `no fim do documento o sumário fixo destaca ${end.current}`)
  assert.ok(end.inView, 'no fim do documento o destaque ficou fora da área visível do sumário fixo')
  console.log('sumário fixo acompanha a rolagem')

  // A janela em si nunca rola: o Mermaid mede o diagrama num rascunho fora da prévia, e se esse
  // rascunho fizesse o body transbordar, uma segunda barra de rolagem piscaria por cima da prévia.
  await win.evaluate(() => {
    window.__overflow = 0
    const check = () => {
      const s = document.scrollingElement
      if (s && (s.scrollHeight > s.clientHeight || s.scrollWidth > s.clientWidth)) window.__overflow++
    }
    new MutationObserver(check).observe(document.body, { childList: true })
    const tick = () => {
      check()
      requestAnimationFrame(tick)
    }
    tick()
  })

  const first = await pass()
  console.log('primeira passada', first)
  // Sem a reserva (lugar fixo de 8rem e o sumário fixo entrando no meio), a página crescia ~10 mil px.
  assert.ok(first.grew < 0.12 * first.height, `a página cresceu ${first.grew}px enquanto rolava (${first.height}px)`)
  assert.ok(first.jump <= 2, `o texto na tela pulou ${first.jump}px`)
  const second = await pass()
  console.log('segunda passada', second)
  // Na volta, cada diagrama e imagem já tem a altura que vai ter.
  assert.ok(second.grew <= 4, `a página mudou ${second.grew}px na segunda passada`)
  assert.ok(second.jump <= 2, `o texto na tela pulou ${second.jump}px na segunda passada`)

  // Subindo: os diagramas soltos acima desenham de novo sem empurrar o texto.
  const up = await scroll.evaluate(async (el) => {
    el.scrollTop = el.scrollHeight
    await new Promise((r) => setTimeout(r, 600))
    let jump = 0
    while (el.scrollTop > 0) {
      el.scrollTop -= Math.round(el.clientHeight / 2)
      const top = el.getBoundingClientRect().top + 40
      const block = [...el.querySelectorAll('.markdown > p, .markdown > h2')].find((b) => b.getBoundingClientRect().top >= top)
      const before = block?.getBoundingClientRect().top ?? 0
      await new Promise((r) => setTimeout(r, 250))
      if (block) jump = Math.max(jump, Math.abs(block.getBoundingClientRect().top - before))
    }
    return jump
  })
  console.log('subindo, maior pulo', up)
  assert.ok(up <= 2, `o texto pulou ${up}px subindo`)

  // A tabela larga rola para o lado (roda do mouse sobre ela) e a última coluna aparece pintada.
  const wideBox = viewer.locator('.md-table-scroll').filter({ hasText: 'FIM9' })
  await wideBox.evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await win.waitForTimeout(300)
  const tableScroll = await wideBox.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }))
  assert.ok(tableScroll.sw > tableScroll.cw + 100, `a tabela larga não transborda (${JSON.stringify(tableScroll)})`)
  const visible = await wideBox.boundingBox()
  await win.mouse.move(visible.x + visible.width / 2, visible.y + 60)
  for (let i = 0; i < 20; i++) await win.mouse.wheel(200, 0)
  await win.waitForTimeout(400)
  assert.ok((await wideBox.evaluate((el) => el.scrollLeft)) > 100, 'a roda do mouse não rolou a tabela larga para o lado')
  // O texto da última coluna é pintado: a captura da célula muda quando o texto some.
  const cell = wideBox.locator('td').filter({ hasText: 'FIM0' })
  const cellBox = await cell.boundingBox()
  const scrollBox = await scroll.boundingBox()
  assert.ok(cellBox.x + cellBox.width <= visible.x + visible.width + 1, 'a última coluna não ficou à vista depois de rolar')
  const top = Math.max(cellBox.y, scrollBox.y)
  const clip = { x: cellBox.x, y: top, width: cellBox.width, height: Math.min(cellBox.y + cellBox.height, scrollBox.y + scrollBox.height) - top }
  const painted = await win.screenshot({ clip })
  await cell.evaluate((el) => (el.style.color = 'transparent'))
  await cell.locator('code').evaluate((el) => (el.style.color = 'transparent'))
  const empty = await win.screenshot({ clip })
  await cell.evaluate((el) => (el.style.color = ''))
  await cell.locator('code').evaluate((el) => (el.style.color = ''))
  assert.ok(!painted.equals(empty), 'a última coluna da tabela larga ficou sem pintar depois de rolar para o lado')

  const overflow = await win.evaluate(() => window.__overflow)
  console.log('janela transbordou', overflow, 'vez(es)')
  assert.equal(overflow, 0, 'a janela ganhou barra de rolagem enquanto os diagramas desenhavam')
  assert.deepEqual(errors, [])
  console.log('OK: rolagem da documentação estável')
} finally {
  await app.close()
  rmSync(workspace, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
}
