import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs/compose'
import { checkDesignCss, designImageRefs, loadDesignCss, loadDesignMarkup } from '@vvpost/core/docs/design-files'
import { calloutsSvg, designMarkdownToHtml, fillDesignTemplate, parseDesignAttrs, type DesignMarkup } from '@vvpost/core/docs/design-markdown'
import { printDocument, printLayout } from '@vvpost/core/docs/theme'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { validateDocsConfig, type DocsConfig } from '@vvpost/schemas'

// Design do documento (L9): a folha de estilo, as fontes, a capa e a moldura do modelo, e o Markdown do design
// (páginas, blocos com classe, diretivas em linha, chamadas) montado igual na Página paginada e no PDF.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, string | Buffer>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-docs-design-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), data)
  }
  return dir
}

const markup = (over: Partial<DesignMarkup> = {}): DesignMarkup => ({ icons: {}, fields: {}, images: {}, ...over })

describe('Markdown do design', () => {
  it('páginas, blocos com classe, atributos antes do bloco e texto solto sem parágrafo', () => {
    const html = designMarkdownToHtml(
      [
        '::::: pagina {secao="Uso"}',
        '{.big eyebrow="Operação"}',
        '## Carregar',
        '',
        '{.lead}',
        'Texto **forte**.',
        '',
        '::: sig',
        'PERIGO',
        ':::',
        '',
        ':::: note',
        'Número: :span[YB 01]{.mono}',
        '::: serial',
        ':::',
        '::::',
        ':::::'
      ].join('\n'),
      markup({ frame: '{{#secao}}<div class="runhead">{{secao}}</div>{{/secao}}{{conteudo}}<footer><span class="pn">{{page}}</span></footer>' })
    )
    expect(html).toContain('<section class="page"><div class="runhead">Uso</div>')
    expect(html).toContain('<div class="eyebrow">Operação</div><h2 class="big"')
    expect(html).toContain('<p class="lead">Texto <b>forte</b>.</p>')
    // Contêiner só com texto: sem parágrafo, como o HTML diagramado à mão.
    expect(html).toMatch(/<div class="sig">PERIGO\s*<\/div>/)
    expect(html).toMatch(/<div class="note">\s*<p>Número: <span class="mono">YB 01<\/span><\/p>\s*<div class="serial">/)
    expect(html).toContain('<footer><span class="pn">01</span></footer></section>')
  })

  it('{.solto} tira o parágrafo do texto ao lado de um bloco', () => {
    const html = designMarkdownToHtml([':::: note', '{.solto}', '**Série**', '::: serial', ':::', '::::'].join('\n'), markup())
    expect(html).toMatch(/<div class="note">\s*<b>Série<\/b>\s*<div class="serial">/)
  })

  it('células com atributos, tabela sem cabeçalho, ícone e imagem embutida', () => {
    const html = designMarkdownToHtml(
      ['| | |', '|---|---|', '| Peso {th} | 1,2 kg {.num} |', '', ':icone[olho]{.sm} Use óculos.', '', '![](img/a.png){.wide}'].join('\n'),
      markup({ icons: { olho: '<svg viewBox="0 0 1 1"></svg>' }, images: { 'img/a.png': 'data:image/png;base64,AAAA' } })
    )
    expect(html).toContain('<tr>\n<th>Peso</th>\n<td class="num">1,2 kg</td>')
    expect(html).not.toContain('<thead>')
    expect(html).toContain('<span class="ic sm"><svg viewBox="0 0 1 1"></svg></span> Use óculos.')
    expect(html).toContain('<img class="wide" src="data:image/png;base64,AAAA" alt="">')
  })

  it('chamadas viram o SVG das bolhas e das setas, na escala da imagem', () => {
    const svg = calloutsSvg(['imagem: 200x100', '"1": [50, 50, 10, -20]', 'seta1: {d: "M1 1 L5 5", classe: arrow, ponta: 4, id: ah, cor: "#e2702a"}'].join('\n'))
    expect(svg).toContain('viewBox="0 0 200 100"')
    expect(svg).toContain('<line x1="100.0" y1="50.0" x2="120.0" y2="30.0" class="ld"/>')
    expect(svg).toContain('>1</text>')
    expect(svg).toContain('<path class="arrow" d="M1 1 L5 5" marker-end="url(#ah)">')
    expect(svg).toContain('fill="#e2702a"')
    // O caminho da seta só leva comandos e números.
    expect(calloutsSvg('seta1: {d: "M1 1\\"/><script>", id: x}')).not.toContain('<script')
  })

  it('sumário pelas páginas: título grande com toc e o número da página', () => {
    const html = designMarkdownToHtml(
      [
        '::: pagina',
        '{{> sumario}}',
        ':::',
        '::: pagina',
        '{.big toc="Segurança"}',
        '## Antes de usar',
        ':::',
        '::: pagina',
        '{.big}',
        '## Limpeza',
        ':::'
      ].join('\n'),
      markup({ cover: '<section class="page cover">{{title}}</section>', fields: { title: 'Manual' }, frame: '{{conteudo}}<span class="pn">{{page}}</span>' })
    )
    expect(html).toContain('<li><span>Segurança</span><i></i><b>03</b></li><li><span>Limpeza</span><i></i><b>04</b></li>')
    expect(html).not.toContain('toc=')
    expect(html.startsWith('<section class="page cover">Manual</section>')).toBe(true)
  })

  it('capa: campos do cabeçalho, padrão, trecho condicional, figura e valores escapados', () => {
    const m = markup({
      fields: { 'capa-titulo': 'YB <50>', 'figura-lado': 'img/lado.png', 'figura-lado-cotas': 'img/cotas.svg' },
      images: { 'img/lado.png': 'data:image/png;base64,AA', 'img/cotas.svg': '<svg class="ov"></svg>' }
    })
    const html = fillDesignTemplate(
      '<!-- comentário -->{{capa.titulo}}|{{capa.rotulo_lado|VISTA LATERAL}}|{{#capa.sigla}}<b>{{capa.sigla}}</b>{{/capa.sigla}}|{{> figura vista=lado cotas=comprimento}}',
      m
    )
    expect(html).toBe('YB &lt;50&gt;|VISTA LATERAL||<img src="data:image/png;base64,AA"><svg class="ov"></svg>')
  })

  it('atributos: classes, id, chave com e sem aspas; evento fica de fora', () => {
    expect(parseDesignAttrs('.a .b #x k="v w" n=3 th')).toEqual({ classes: ['a', 'b'], attrs: { id: 'x', k: 'v w', n: '3', th: '' } })
    expect(designMarkdownToHtml('{onclick="x()" .ok}\nTexto', markup())).toBe('<p class="ok">Texto</p>\n')
  })
})

describe('arquivos do design', () => {
  it('a folha de estilo não traz rede, @import, @font-face nem HTML', () => {
    expect(checkDesignCss('@page{size:A4;margin:0} @media screen{.page{margin:10mm auto}} /* url(x) num comentário */')).toContain('@page')
    for (const bad of ['@import "x.css";', '.a{background:url(https://x/y.png)}', '@font-face{font-family:x}', '.a{x:expression(1)}', '</style><script>', '.a{content:"\\75rl("}'])
      expect(() => checkDesignCss(bad)).toThrow(/não pode ter/)
  })

  it('lê fontes, capa, moldura, ícones e imagens do workspace; o que fica fora dele não entra', async () => {
    const dir = workspace({
      'design/tema.css': '.page{width:210mm}',
      'design/capa.html': '<section class="page cover">{{capa.titulo}}</section>',
      'design/moldura.html': '{{conteudo}}',
      'design/fontes/Titulo.ttf': Buffer.from([0, 1, 0, 0]),
      'design/icones/olho.svg': '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>',
      'docs/manual.md': '---\ntype: manual\ncapa-titulo: YB\nfigura-lado: img/lado.png\n---\n\n![](img/a.png)\n![](img/b.svg)\n![](https://x/y.png)\n![](../../fora.png)\n',
      'docs/img/a.png': Buffer.from([137, 80, 78, 71]),
      'docs/img/b.svg': '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>',
      'docs/img/lado.png': Buffer.from([1])
    })
    const config: DocsConfig = {
      source: 'docs/manual.md',
      title: 'Manual',
      design: { css: 'design/tema.css', cover: 'design/capa.html', frame: 'design/moldura.html', icons: 'design/icones', fonts: [{ family: 'Titulo', file: 'design/fontes/Titulo.ttf' }] }
    }
    expect(validateDocsConfig(config).ok).toBe(true)
    const css = await loadDesignCss(dir, config.design!)
    expect(css).toContain('@font-face{font-family:"Titulo";src:url(data:font/ttf;base64,AAEAAA==) format("truetype")')
    expect(css).toContain('.page{width:210mm}')
    const source = '---\ntype: manual\ncapa-titulo: YB\nfigura-lado: img/lado.png\n---\n\n![](img/a.png)\n![](img/b.svg)\n![](https://x/y.png)\n![](../../fora.png)\n'
    const { markup: m, problems } = await loadDesignMarkup(dir, config, source, 'docs/manual.md', { date: '14/12/2026' })
    expect(m.fields).toMatchObject({ title: 'Manual', date: '14/12/2026', 'capa-titulo': 'YB', type: 'manual' })
    expect(m.icons['olho']).toBe('<svg viewBox="0 0 1 1"/>')
    expect(m.images['img/a.png']).toBe('data:image/png;base64,iVBORw==')
    expect(m.images['img/b.svg']).toBe('<svg><g/></svg>')
    expect(m.images['img/lado.png']).toBe('data:image/png;base64,AQ==')
    expect(m.images['https://x/y.png']).toBeUndefined()
    expect(m.images['../../fora.png']).toBeUndefined()
    expect(problems.join('\n')).toMatch(/fora\.png.*fora do workspace/)
    expect(m.cover).toContain('{{capa.titulo}}')
  })

  it('plugin:<id>/ lê o design da pasta que o plugin traz, sem cópia; plugin desligado, caminho para fora ou link saindo não entram', async () => {
    const dir = workspace({ 'docs/manual.md': '# Manual\n' })
    const kit = workspace({
      'design/tema.css': '.page{width:210mm}',
      'design/capa.html': '<section class="page cover">{{title}}</section>',
      'design/moldura.html': '{{conteudo}}',
      'design/icones/olho.svg': '<svg viewBox="0 0 1 1"/>',
      'design/fontes/T.woff2': Buffer.from([1, 2])
    })
    const fora = workspace({ 'segredo.css': '.x{}' })
    symlinkSync(join(fora, 'segredo.css'), join(kit, 'design/link.css'))
    const sources = { plugins: { 'kit-manual': await realpath(join(kit, 'design')) } }
    const design: NonNullable<DocsConfig['design']> = { css: 'plugin:kit-manual/tema.css', cover: 'plugin:kit-manual/capa.html', frame: 'plugin:kit-manual/moldura.html', icons: 'plugin:kit-manual/icones', fonts: [{ family: 'T', file: 'plugin:kit-manual/fontes/T.woff2' }] }
    const config: DocsConfig = { source: 'docs/manual.md', title: 'Manual', design }
    expect(validateDocsConfig(config).ok).toBe(true)
    const css = await loadDesignCss(dir, design, sources)
    expect(css).toContain('.page{width:210mm}')
    expect(css).toContain('data:font/woff2;base64,AQI=')
    const { markup: m } = await loadDesignMarkup(dir, config, '# Manual\n', 'docs/manual.md', {}, sources)
    expect(m.cover).toContain('{{title}}')
    expect(m.frame).toBe('{{conteudo}}')
    expect(m.icons['olho']).toBe('<svg viewBox="0 0 1 1"/>')
    await expect(loadDesignCss(dir, design)).rejects.toThrow(/kit-manual não está instalado e ligado/)
    await expect(loadDesignCss(dir, { css: 'plugin:kit-manual/../segredo.css' }, sources)).rejects.toThrow(/caminho inválido/)
    await expect(loadDesignCss(dir, { css: 'plugin:kit-manual/link.css' }, sources)).rejects.toThrow(/sai da pasta do plugin/)
    await expect(loadDesignCss(dir, { css: 'plugin:kit-manual/nao.css' }, sources)).rejects.toThrow(/não existe no plugin/)
    await expect(loadDesignCss(dir, { css: 'plugin:Kit/x.css' }, sources)).rejects.toThrow(/use plugin:<id do plugin>/)
  })

  it('figura sem imagem pronta vem do renderer do cabeçalho, guardada pelo hash e refeita quando o modelo muda', async () => {
    const dir = workspace({ 'm/modelo.scad': 'cube(1);', 'capa.html': '<i>{{> figura vista=lado estilo=traco}}</i><b>{{> figura estilo=traco vista=lado}}</b><u>{{> figura vista=iso}}</u>' })
    const cacheDir = join(dir, '..', `${dir.split('/').pop()}-cache`)
    dirs.push(cacheDir)
    const calls: unknown[] = []
    const figures = {
      versions: { 'ferramenta/vista': '1.0.0' },
      cacheDir,
      render: async (name: string, request: { attrs: Record<string, string>; fields: Record<string, string> }) => {
        calls.push([name, request])
        return { svg: `<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" class="vv-figura"><path d="M0 0L${calls.length} 1"/></svg>`, inputs: ['m/modelo.scad', '../fora.scad'] }
      }
    }
    const config: DocsConfig = { source: 'docs/manual.md', design: { cover: 'capa.html' } }
    const source = '---\nfiguras: ferramenta/vista\nmodelo: m/modelo.scad\nfigura-iso: img/iso.png\n---\n\n# Manual\n'
    const first = await loadDesignMarkup(dir, config, source, 'docs/manual.md', { date: '14/12/2026' }, { figures })
    expect(first.problems.filter((p) => !p.startsWith('imagem'))).toEqual([])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual(['ferramenta/vista', { attrs: { vista: 'lado', estilo: 'traco' }, fields: { figuras: 'ferramenta/vista', modelo: 'm/modelo.scad', 'figura-iso': 'img/iso.png' } }])
    expect(first.markup.figures).toEqual({ 'estilo=traco vista=lado': '<svg class="vv-figura"><path d="M0 0L1 1"/></svg>' })
    const cover = fillDesignTemplate(first.markup.cover!, first.markup)
    expect(cover).toContain('<i><svg class="vv-figura"><path d="M0 0L1 1"/></svg></i><b><svg class="vv-figura">')
    expect(cover).toContain('<u><img src="img/iso.png"></u>')
    // A mesma figura de novo (outro dia, outra prévia): do cache, sem chamar o renderer.
    await loadDesignMarkup(dir, config, source, 'docs/manual.md', { date: '15/12/2026' }, { figures })
    expect(calls).toHaveLength(1)
    // O modelo mudou: refaz.
    writeFileSync(join(dir, 'm/modelo.scad'), 'cube(2);')
    const again = await loadDesignMarkup(dir, config, source, 'docs/manual.md', {}, { figures })
    expect(calls).toHaveLength(2)
    expect(again.markup.figures?.['estilo=traco vista=lado']).toContain('L2 1')
    // Outra versão do plugin também refaz.
    await loadDesignMarkup(dir, config, source, 'docs/manual.md', {}, { figures: { ...figures, versions: { 'ferramenta/vista': '1.1.0' } } })
    expect(calls).toHaveLength(3)
  })

  it('figura com renderer que não está ligado, que falha ou que devolve outra coisa: problema, e o resto sai', async () => {
    const dir = workspace({ 'capa.html': '{{> figura vista=lado}}' })
    const config: DocsConfig = { source: 'docs/manual.md', design: { cover: 'capa.html' } }
    const source = '---\nfiguras: ferramenta/vista\n---\n'
    const cacheDir = join(dir, '.cache')
    const semPlugin = await loadDesignMarkup(dir, config, source, 'docs/manual.md', {}, { figures: { versions: {}, cacheDir, render: async () => ({}) } })
    expect(semPlugin.problems).toEqual([expect.stringMatching(/ferramenta\/vista não está instalado e ligado/)])
    const falha = await loadDesignMarkup(dir, config, source, 'docs/manual.md', {}, { figures: { versions: { 'ferramenta/vista': '1' }, cacheDir, render: async () => { throw new Error('o OpenSCAD falhou') } } })
    expect(falha.problems).toEqual(['figura vista=lado: o OpenSCAD falhou'])
    expect(falha.markup.figures).toBeUndefined()
    const outra = await loadDesignMarkup(dir, config, source, 'docs/manual.md', {}, { figures: { versions: { 'ferramenta/vista': '1' }, cacheDir, render: async () => ({ html: '<b>x</b>' }) } })
    expect(outra.problems).toEqual(['figura vista=lado: o renderer não devolveu { svg } nem { png }'])
    // Sem figuras: no cabeçalho, nada é pedido.
    expect((await loadDesignMarkup(dir, config, '# x\n', 'docs/manual.md', {}, {})).problems).toEqual([])
  })

  it('folha de estilo com url() recusa o design inteiro', async () => {
    const dir = workspace({ 'tema.css': '.a{background:url(x.png)}' })
    await expect(loadDesignCss(dir, { css: 'tema.css' })).rejects.toThrow(/url\(\)/)
  })

  it('imagens citadas: ![](...), <img> e os campos figura-*, só as locais', () => {
    expect(designImageRefs('![a](x.png) ![](<y z.jpg>) <img src="w.svg"> ![](data:image/png;base64,AA) ![](doc.pdf)', { 'figura-iso': 'iso.png', title: 't.png' })).toEqual([
      'x.png',
      'w.svg',
      'iso.png'
    ])
  })
})

describe('página de impressão com design', () => {
  it('sem margem, sem a faixa do Chromium, sem <main> e sem a capa padrão: o design diagrama a página inteira', () => {
    const layout = printLayout({ page: { size: 'A4' } }, { title: 'T', project: 'p', date: 'hoje' }, { cover: true, design: { css: '.page{height:297mm}' } })
    expect(layout.pdf).toMatchObject({ margins: { top: 0, bottom: 0, left: 0, right: 0 }, headerFooter: false, preferCSSPageSize: true })
    expect(layout.css).toContain('@page { size: A4 portrait; margin: 0; }')
    expect(layout.css).toContain('.page{height:297mm}')
    const page = printDocument('T', '<section class="page">x</section>', layout)
    expect(page).toContain('<body><section class="page">x</section></body>')
    expect(page).not.toContain('<main>')
    expect(page).toContain("default-src 'none'")
  })

  it('a montagem com design não põe título, sumário nem capa padrão, e deixa o {{> sumario}} para o design', async () => {
    const dir = workspace({ 'vvpost.workspace.json': JSON.stringify({ schemaVersion: 1, name: 'ws' }) })
    const ws = await loadWorkspace(dir)
    const source = '---\ntype: manual\n---\n\n::: pagina\n{{> sumario}}\n:::\n\n::: pagina\n## Uso\n:::\n'
    const composed = await composeDocumentation(ws, await loadFlows(dir), { source, sourceFile: 'docs/manual.md', config: { design: { css: 'x.css' }, title: 'Manual' } })
    expect(composed.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(composed.printMarkdown).toContain('{{> sumario}}')
    expect(composed.printMarkdown).not.toContain('# Manual')
    expect(composed.printMarkdown).not.toContain('type: manual')
  })
})
