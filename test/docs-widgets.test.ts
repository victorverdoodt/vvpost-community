import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import {
  composeDocumentation,
  docsAgentGuide,
  parseWidgetArgs,
  widgetBlock,
  widgetInputTag,
  widgetNetworkUses,
  widgetTitle,
  writeDocsPage,
  WidgetError,
  DOC_DIRECTIVES
} from '@vvpost/core/docs'
import { widgetPage } from '@vvpost/core/docs/export/widget-page'
import type { FlowCatalog } from '@shared/ipc'

const VAULT_SECRET = 'vault-s3cr3t-Kp4!widget'

describe('blocos vivos: o que é puro', () => {
  it('lê o arquivo, os parâmetros (com aspas) e o data= da diretiva', () => {
    expect(parseWidgetArgs('docs/widgets/x.html')).toEqual({ file: 'docs/widgets/x.html', params: {}, data: null, asset: null, libs: [] })
    expect(parseWidgetArgs(`/docs/widgets/prazo.html titulo="Prazo médio" meses=12 nota='a "b"' data=bench/out.json#linhas[0]`)).toEqual({
      file: '/docs/widgets/prazo.html',
      params: { titulo: 'Prazo médio', meses: '12', nota: 'a "b"' },
      data: 'bench/out.json#linhas[0]',
      asset: null,
      libs: []
    })
    expect(parseWidgetArgs('docs/widgets/x.html asset=out/previa.stl lib=docs/widgets/lib/three.min.js,docs/widgets/lib/stl.js lib=/docs/widgets/lib/orbita.js')).toMatchObject({
      asset: 'out/previa.stl',
      libs: ['docs/widgets/lib/three.min.js', 'docs/widgets/lib/stl.js', '/docs/widgets/lib/orbita.js']
    })
    expect(parseWidgetArgs('docs/widgets/x.html t="com \\"aspas\\""').params).toEqual({ t: 'com "aspas"' })
    expect(() => parseWidgetArgs('')).toThrow(WidgetError)
    expect(() => parseWidgetArgs('docs/widgets/x.js')).toThrow(/só arquivos .html/)
    expect(() => parseWidgetArgs('docs/widgets/x.html solto')).toThrow(/chave=valor/)
  })

  it('o JSON dos dados não fecha a tag de script nem quebra a linha do JavaScript', () => {
    const tag = widgetInputTag({ params: { a: '</script><script>alert(1)</script>' }, data: { s: 'x y' } })
    expect(tag.match(/<\/script>/g)).toHaveLength(1)
    expect(tag).not.toContain(' ')
    const json = /<script[^>]*>([\s\S]*)<\/script>/.exec(tag)![1]!
    expect(JSON.parse(json)).toEqual({ params: { a: '</script><script>alert(1)</script>' }, data: { s: 'x y' } })
  })

  it('o bloco usa uma cerca maior que qualquer uma do HTML, e só leva a entrada quando há parâmetro ou dado', () => {
    const plain = widgetBlock('<p>oi</p>\n')
    expect(plain).toEqual(['', '```widget', '<p>oi</p>', '```', ''])
    const fenced = widgetBlock('<pre>\n````\ncódigo\n````\n</pre>', { params: { a: '1' } })
    expect(fenced[1]).toBe('`````widget')
    expect(fenced.at(-2)).toBe('`````')
    expect(fenced[2]).toBe('<script type="application/json" id="vvpost-input">{"params":{"a":"1"}}</script>')
  })

  it('no site exportado, o asset= vai para a ponte (que roda antes do corpo) e a tag sai do corpo', () => {
    const html = widgetBlock('<p id="x"></p>', { params: {} }, { libs: ['window.L = 1'], asset: { name: 'a.stl', base64: Buffer.from('abc').toString('base64') } }).slice(2, -2).join('\n')
    const page = widgetPage(html, '#e2702a')
    expect(page).not.toContain('id="vvpost-asset"')
    expect(page).toContain('var b64="YWJj"')
    expect(page).toContain('name:"a.stl"')
    expect(page).toContain('<script>window.L = 1</script>')
  })

  it('o título é o <title> do HTML', () => {
    expect(widgetTitle('<html><head><title> Simulador <b>de</b> parcelas </title></head></html>')).toBe('Simulador de parcelas')
    expect(widgetTitle('<p>sem título</p>')).toBeNull()
  })

  it('aponta o que tenta buscar na rede (a CSP corta)', () => {
    const uses = widgetNetworkUses('<script src="https://cdn.x/lib.js"></script><img src="data:image/png;base64,AA"><style>@import url(//f.x/a.css)</style><script>fetch("/api")</script>')
    expect(uses.some((u) => u.includes('https://cdn.x'))).toBe(true)
    expect(uses.some((u) => u.startsWith('@import'))).toBe(true)
    expect(uses).toContain('fetch(')
    expect(uses.some((u) => u.includes('data:'))).toBe(false)
    expect(widgetNetworkUses('<p>só texto</p>')).toEqual([])
  })

  it('a diretiva está na lista do autocomplete e no guia da IA', () => {
    expect(DOC_DIRECTIVES.find((d) => d.kind === 'widget')?.usage).toContain('{{> widget')
    expect(docsAgentGuide()).toContain('{{> widget docs/widgets/<nome>.html')
  })
})

describe('blocos vivos: montagem e gravação', () => {
  let dir: string
  let ws: LoadedWorkspace
  const put = (path: string, data: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), data)
  }
  const compose = (source: string) =>
    composeDocumentation(ws, { flows: [], issues: [] } as unknown as FlowCatalog, { projectName: 'P', source, sourceFile: 'docs/projeto.md'})

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-widget-'))
    put('docs/widgets/contador.html', '<title>Contador</title>\n<button id="b">0</button>\n<script>b.onclick = () => (b.textContent = +b.textContent + 1)</script>\n')
    put('docs/widgets/grande.html', `<p>${'x'.repeat(300 * 1024)}</p>`)
    put('docs/nao-widget.html', '<p>fora</p>')
    put('docs/widgets/lib/um.js', 'window.UM = 1; var s = "</script>"')
    put('docs/widgets/lib/dois.js', 'window.DOIS = window.UM + 1')
    put('docs/widgets/lib/grande.js', `// ${'x'.repeat(1000 * 1024)}`)
    put('docs/widgets/lib/grande2.js', `// ${'y'.repeat(1000 * 1024)}`)
    put('docs/lib/fora.js', 'x')
    put('out/previa.stl', 'solid previa\nendsolid previa\n')
    writeFileSync(join(dir, 'out/enorme.bin'), Buffer.alloc(5 * 1024 * 1024))
    put('bench/out.json', JSON.stringify({ linhas: [{ modelo: 'haiku', custo: 1.5 }], segredo: VAULT_SECRET }))
    put('environments/dev.env.json', JSON.stringify({ id: 'dev', name: 'Dev', variables: { TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } }))
    put('.vvpost/secrets.local.json', JSON.stringify({ dev: { TOKEN: VAULT_SECRET } }))
    ws = await loadWorkspace(dir)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('{{> widget}} vira o bloco ```widget com o HTML, os parâmetros e os dados do JSON', async () => {
    const { markdown, diagnostics, includes } = await compose(['# Doc', '', '{{> widget docs/widgets/contador.html inicio=3 data=bench/out.json#linhas}}', ''].join('\n'))
    expect(diagnostics).toEqual([])
    expect(markdown).toContain(
      '```widget\n<script type="application/json" id="vvpost-input">{"params":{"inicio":"3"},"data":[{"modelo":"haiku","custo":1.5}]}</script>\n<title>Contador</title>'
    )
    expect(includes).toContain('docs/widgets/contador.html')
  })

  it('lib= embute as bibliotecas na ordem antes do HTML, e asset= traz o arquivo em base64', async () => {
    const { markdown, diagnostics, includes } = await compose(
      ['# Doc', '', '{{> widget docs/widgets/contador.html asset=out/previa.stl lib=docs/widgets/lib/um.js,docs/widgets/lib/dois.js}}', ''].join('\n')
    )
    expect(diagnostics).toEqual([])
    const b64 = Buffer.from('solid previa\nendsolid previa\n').toString('base64')
    expect(markdown).toContain(
      `\`\`\`widget\n<script type="application/octet-stream" id="vvpost-asset" data-name="previa.stl">${b64}</script>\n<script>window.UM = 1; var s = "<\\/script>"</script>\n<script>window.DOIS = window.UM + 1</script>\n<title>Contador</title>`
    )
    expect(includes).toEqual(expect.arrayContaining(['docs/widgets/lib/um.js', 'docs/widgets/lib/dois.js']))
  })

  it('lib= fora de uma pasta widgets/ ou acima do teto, e asset= grande, fora do repositório ou inexistente viram erro', async () => {
    const messages = async (args: string) => (await compose(`# Doc\n\n{{> widget docs/widgets/contador.html ${args}}}\n`)).diagnostics.map((d) => d.message).join('\n')
    expect(await messages('lib=docs/lib/fora.js')).toMatch(/lib= lê arquivos .js de uma pasta widgets\//)
    expect(await messages('lib=docs/widgets/lib/grande.js,docs/widgets/lib/grande2.js,docs/widgets/lib/grande.js')).toMatch(/passam de 2 MB/)
    expect(await messages('asset=out/enorme.bin')).toMatch(/passa de 4 MB/)
    expect(await messages('asset=../../fora.stl')).toMatch(/fora do repositório/)
    expect(await messages('asset=out/nada.stl')).toMatch(/não existe no repositório/)
  })

  it('o bloco escrito na página passa como está', async () => {
    const { markdown, diagnostics } = await compose(['```widget', '<p id="x">oi</p>', '```'].join('\n'))
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('```widget\n<p id="x">oi</p>\n```')
  })

  it('erros viram diagnóstico na linha: arquivo fora de docs/widgets, inexistente, grande demais, data ruim', async () => {
    const { diagnostics } = await compose(
      [
        '{{> widget docs/nao-widget.html}}',
        '{{> widget docs/widgets/nada.html}}',
        '{{> widget docs/widgets/grande.html}}',
        '{{> widget docs/widgets/contador.html data=bench/nada.json}}',
        '{{> widget}}',
        '{{> widget docs/widgets/contador.html solto}}'
      ].join('\n')
    )
    expect(diagnostics.map((d) => [d.line, d.severity])).toEqual([
      [1, 'error'],
      [2, 'error'],
      [3, 'error'],
      [4, 'error'],
      [5, 'error'],
      [6, 'error']
    ])
    expect(diagnostics[0]!.message).toContain('docs/widgets/')
    expect(diagnostics[2]!.message).toContain('256 KB')
  })

  it('o segredo do cofre nos dados não passa: o Secret Sanitizer troca, como no resto do documento', async () => {
    const { markdown } = await compose('{{> widget docs/widgets/contador.html data=bench/out.json}}')
    expect(markdown).not.toContain(VAULT_SECRET)
    expect(markdown).toContain('"segredo":"[REDACTED_SECRET]"')
  })

  it('write_docs_page grava a extensão em docs/widgets/ e recusa .html fora dela e segredo', async () => {
    expect(await writeDocsPage(ws, 'docs/widgets/novo.html', '<p>novo</p>')).toEqual({ file: 'docs/widgets/novo.html', deleted: false })
    expect(await writeDocsPage(ws, 'docs/guias/widgets/outro.html', '<p>outro</p>')).toEqual({ file: 'docs/guias/widgets/outro.html', deleted: false })
    await expect(writeDocsPage(ws, 'docs/solto.html', '<p>x</p>')).rejects.toThrow(/docs\/widgets/)
    await expect(writeDocsPage(ws, 'docs/widgets/../x.html', '<p>x</p>')).rejects.toThrow()
    await expect(writeDocsPage(ws, 'docs/widgets/s.html', `<script>const t = '${VAULT_SECRET}'</script>`)).rejects.toThrow(/segredo/)
    await expect(writeDocsPage(ws, 'docs/widgets/g.html', 'x'.repeat(257 * 1024))).rejects.toThrow(/256 KB/)
  })
})

describe('blocos vivos: lint', () => {
  it('doc-widget-network aponta o bloco que busca na rede, na extensão e no bloco escrito na página', async () => {
    const { buildLintDocument } = await import('@vvpost/core/lint/document')
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-widget-lint-'))
    try {
      mkdirSync(join(dir, 'docs/widgets'), { recursive: true })
      writeFileSync(join(dir, 'docs/widgets/cdn.html'), '<title>x</title>\n<script src="https://cdn.exemplo.com/chart.js"></script>\n')
      writeFileSync(join(dir, 'docs/widgets/ok.html'), '<p>só dentro</p>\n')
      writeFileSync(join(dir, 'docs/projeto.md'), ['# Doc', '', '```widget', '<p>a</p>', '<script>fetch("/x")</script>', '```', '', '```widget', '<p>ok</p>', '```', ''].join('\n'))
      const ws = await loadWorkspace(dir)
      const drift = ((await buildLintDocument(ws, { flows: [], issues: [] } as unknown as FlowCatalog)).data as { drift: { code: string; file: string; line?: number }[] }).drift.filter(
        (d) => d.code === 'doc-widget-network'
      )
      expect(drift.map((d) => [d.file, d.line])).toEqual([
        ['docs/widgets/cdn.html', 2],
        ['docs/projeto.md', 5]
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
