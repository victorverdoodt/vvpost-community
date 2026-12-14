import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from 'playwright-core'
import { loadDesignCss, loadDesignMarkup } from '@vvpost/core/docs/design-files'
import { designMarkdownToHtml } from '@vvpost/core/docs/design-markdown'
import { printDocument, printLayout } from '@vvpost/core/docs/theme'
import type { DocsConfig } from '@vvpost/schemas'

// Teste de paridade (P): a Página paginada é o mesmo documento de impressão que vai para o PDF. Aqui o documento de um
// design de exemplo abre no Chromium duas vezes: na tela, como a Página paginada mostra, e impresso em PDF, como o
// "Exportar PDF" grava. Cada página do PDF tem de ser uma página do design (mesma quantidade, mesmo texto) e cada texto
// tem de estar no mesmo lugar nas duas. O Chromium é o do Playwright (CI: npx playwright-core install --only-shell).

const INTER = readFileSync(join(process.cwd(), 'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'))
// PNG 1x1 (cinza): a imagem do documento entra embutida.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==', 'base64')

const CSS = `
*{box-sizing:border-box}
body{margin:0;font-family:Corpo,sans-serif;font-size:10pt;color:#1c2422}
.page{width:210mm;height:297mm;position:relative;overflow:hidden;padding:20mm 16mm 18mm;break-after:page;background:#fff}
@media screen{body{background:#888}.page{margin:10mm auto}}
.runhead{position:absolute;top:0;left:0;right:0;height:9mm;background:#3f5a37;color:#fff;padding:3mm 16mm;font-size:8pt}
footer{position:absolute;left:16mm;right:16mm;bottom:8mm;display:flex;justify-content:space-between;font-size:7.5pt}
h1.cv{font-size:40pt;margin:40mm 0 0}
h2.big{font-size:22pt;margin:0 0 4mm}
.eyebrow{font-size:8pt;letter-spacing:.2em;text-transform:uppercase;color:#e2702a}
.two{display:grid;grid-template-columns:1fr 1fr;gap:8mm}
.sig{display:inline-block;background:#c8321e;color:#fff;padding:1mm 2mm;font-size:8pt}
.fig{position:relative}.fig img{display:block;width:100%;height:40mm}.ov{position:absolute;inset:0;width:100%;height:40mm}
.bub{fill:#16283c}.bt{fill:#fff;text-anchor:middle;dominant-baseline:central}.ld{stroke:#16283c}
table{border-collapse:collapse;width:100%}td,th{border:1px solid #d9d2c0;padding:1.5mm 2mm;text-align:left}
`

const SOURCE = `---
type: manual
capa-titulo: Exemplo
capa-linha: Manual de teste do design
---

:::: pagina {secao="Introdução"}
{.big eyebrow="Bem-vindo"}
## Obrigado pela escolha

{.lead}
Este manual mostra como usar o produto com segurança.

::: two
::: bloco
Coluna da esquerda.
:::
::: bloco
Coluna da direita.
:::
:::

::: sig
PERIGO
:::
::::

:::: pagina {secao="Dados"}
{.big}
## Dados técnicos

| | |
|---|---|
| Peso {th} | 1,2 kg |
| Comprimento {th} | 904 mm |

::: fig
![](img/vista.png)

\`\`\`chamadas
imagem: 400x200
"1": [20, 50, 0, -20]
"2": [70, 40, 10, 20]
\`\`\`
:::
::::
`

let browser: Browser | null = null
let dir = ''
beforeAll(async () => {
  browser = await chromium.launch({ headless: true }).catch(() => null)
  dir = mkdtempSync(join(tmpdir(), 'vvpost-paridade-'))
  const files: Record<string, string | Buffer> = {
    'design/tema.css': CSS,
    'design/capa.html': '<section class="page cover"><h1 class="cv">{{capa.titulo}}</h1><p>{{capa.linha}}</p><p>{{subtitle|Manual do usuário}}</p></section>',
    'design/moldura.html': '{{#secao}}<div class="runhead"><span>{{secao}}</span></div>{{/secao}}{{conteudo}}<footer><span>{{title}}</span><span class="pn">{{page}}</span></footer>',
    'design/fontes/Corpo.woff2': INTER,
    'docs/manual.md': SOURCE,
    'docs/img/vista.png': PNG
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), data)
  }
})
afterAll(async () => {
  await browser?.close()
  rmSync(dir, { recursive: true, force: true })
})

/** O documento de impressão como o app monta: o HTML pelo design e a página do PDF em volta (printableDocs). */
async function printPage(): Promise<string> {
  const config: DocsConfig = {
    source: 'docs/manual.md',
    title: 'Exemplo de manual',
    page: { size: 'A4' },
    design: { css: 'design/tema.css', cover: 'design/capa.html', frame: 'design/moldura.html', fonts: [{ family: 'Corpo', file: 'design/fontes/Corpo.woff2', weight: '100 900' }] }
  }
  const { markup, problems } = await loadDesignMarkup(dir, config, SOURCE, 'docs/manual.md')
  expect(problems).toEqual([])
  const body = designMarkdownToHtml(SOURCE.replace(/^---[\s\S]*?\n---\n/, ''), markup)
  const layout = printLayout(config, { title: 'Exemplo de manual', project: 'p', date: '14/12/2026' }, { cover: true, design: { css: await loadDesignCss(dir, config.design!) } })
  return printDocument('Exemplo de manual', body, layout)
}

interface Run {
  page: number
  text: string
  x: number
  y: number
  /** Na tela: a caixa de cada linha do texto, em pontos a partir do canto da página. */
  boxes: { left: number; right: number; top: number; bottom: number }[]
}

/** Os textos de cada página como a tela desenha (a Página paginada), em pontos a partir do canto da página. */
async function screenRuns(html: string): Promise<{ pages: number; runs: Run[] }> {
  const page = await browser!.newPage()
  await page.setContent(html)
  await page.evaluate('document.fonts.ready')
  // Roda na página (texto, para o tsc do Node não pedir os tipos do DOM).
  const result = (await page.evaluate(`(() => {
    const sections = [...document.querySelectorAll('section.page')]
    const runs = []
    sections.forEach((section, i) => {
      const box = section.getBoundingClientRect()
      const pt = 210 / 25.4 / (box.width / 72) // px → pt pela largura da página (210 mm)
      const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = n.textContent.trim()
        if (!text) continue
        const range = document.createRange()
        range.selectNodeContents(n)
        const boxes = [...range.getClientRects()].map((r) => ({ left: (r.left - box.left) * pt, right: (r.right - box.left) * pt, top: (r.top - box.top) * pt, bottom: (r.bottom - box.top) * pt }))
        if (boxes.length) runs.push({ page: i + 1, text, x: boxes[0].left, y: 0, boxes })
      }
    })
    return { pages: sections.length, runs }
  })()`)) as { pages: number; runs: Run[] }
  await page.close()
  return result
}

/** Os mesmos textos no PDF impresso, pelo pdf.js: a página, o início (x) e a linha de base (y, do topo). */
async function pdfRuns(html: string): Promise<{ pages: number; runs: Run[] }> {
  const page = await browser!.newPage()
  await page.setContent(html)
  await page.evaluate('document.fonts.ready')
  // O mesmo printToPDF do app: fundo, tamanho do @page, sem faixa de cabeçalho e rodapé.
  const pdf = await page.pdf({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false })
  await page.close()
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf) }).promise
  const runs: Run[] = []
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i)
    const height = p.view[3]!
    const scale = 595.28 / p.view[2]!
    for (const item of (await p.getTextContent()).items) {
      if (!('str' in item) || !item.str.trim()) continue
      runs.push({ page: i, text: item.str.trim(), x: item.transform[4] * scale, y: (height - item.transform[5]) * scale, boxes: [] })
    }
  }
  return { pages: doc.numPages, runs }
}

describe('paridade da Página paginada com o PDF', () => {
  it('as mesmas páginas, com o mesmo texto no mesmo lugar', async ({ skip }) => {
    if (!browser) skip()
    const html = await printPage()
    const [screen, printed] = await Promise.all([screenRuns(html), pdfRuns(html)])
    // Capa + 2 páginas: nada transbordou para uma página a mais nem se juntou.
    expect(screen.pages).toBe(3)
    expect(printed.pages).toBe(screen.pages)
    for (let page = 1; page <= screen.pages; page++) {
      // Os caracteres de cada página (a ordem de leitura do PDF, o espaçamento e o text-transform do CSS não contam).
      const chars = (runs: Run[]) => [...runs.filter((r) => r.page === page).map((r) => r.text.toLowerCase()).join('').replace(/\s+/g, '')].sort().join('')
      expect(chars(printed.runs), `texto da página ${page}`).toBe(chars(screen.runs))
    }
    // Cada texto do PDF cai dentro da caixa do mesmo texto na tela (1 pt de folga): início e linha de base.
    const flat = (text: string) => text.toLowerCase().replace(/\s+/g, '')
    let checked = 0
    for (const run of printed.runs) {
      const inside = screen.runs.some(
        (r) =>
          r.page === run.page &&
          flat(r.text).includes(flat(run.text)) &&
          r.boxes.some((b) => run.x >= b.left - 1 && run.x <= b.right + 1 && run.y >= b.top - 1 && run.y <= b.bottom + 1)
      )
      expect(inside, `"${run.text}" na página ${run.page} em (${run.x.toFixed(1)}, ${run.y.toFixed(1)}) pt`).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThan(15)
    // A moldura numerou as páginas depois da capa e as chamadas saíram como texto do SVG.
    expect(printed.runs.filter((r) => r.text === '02' || r.text === '03').map((r) => r.page)).toEqual([2, 3])
    expect(printed.runs.some((r) => r.page === 3 && r.text === '2')).toBe(true)
  })
})
