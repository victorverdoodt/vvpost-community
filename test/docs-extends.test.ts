import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, extendsPath, mergeExtends, pageHeader } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { pageCoverage } from '@vvpost/core/docs/coverage'
import { createMcpServer } from '../src/main/mcp/server'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const BASE = `Texto da base.

## Visão geral

O serviço faz X.

## Segurança {#seguranca}

Bearer em toda rota.

### Detalhe

Herdado junto.

## Operação

Roda no VVCloud.
`

function workspace(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-extends-'))
  dirs.push(dir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

describe('herança de páginas (herda: no cabeçalho)', () => {
  it('herda as seções da base, troca as reescritas (título ou {#id}) e põe as novas no fim, com a origem de cada uma', async () => {
    const files: Record<string, string> = { 'docs/base.md': BASE }
    const child = '---\ntipo: guia\nherda: docs/base.md\n---\n## Segurança e acesso {#seguranca}\n\nAqui é mTLS.\n\n## Operação\n\nRoda no cluster da empresa.\n\n## Contato\n\nTime X.\n'
    const merged = await mergeExtends(child, 'docs/pedidos.md', async (rel) => files[rel]!)
    expect(merged.text).toBe('Texto da base.\n\n## Visão geral\n\nO serviço faz X.\n\n## Segurança e acesso {#seguranca}\n\nAqui é mTLS.\n\n## Operação\n\nRoda no cluster da empresa.\n\n## Contato\n\nTime X.\n')
    expect(merged.sections.map((s) => `${s.origin} ${s.title} ${s.file}:${s.line}`)).toEqual([
      'inherited Visão geral docs/base.md:3',
      'overridden Segurança e acesso docs/pedidos.md:5',
      'overridden Operação docs/pedidos.md:9',
      'own Contato docs/pedidos.md:13'
    ])
    expect(merged.lines[0]).toEqual({ file: 'docs/base.md', line: 1 })
    expect(merged.orphans).toEqual([])
  })

  it('a seção só da página fica onde a página a pôs, não no fim', async () => {
    const files: Record<string, string> = { 'docs/base.md': '## A\n\nbase A\n\n## B\n\nbase B\n\n## C\n\nbase C\n' }
    const child = '---\nherda: docs/base.md\n---\n## Antes\n\nantes\n\n## A\n\nfilha A\n\n## Riscos\n\nriscos\n\n## C\n\nfilha C\n'
    const merged = await mergeExtends(child, 'docs/p.md', async (rel) => files[rel]!)
    expect(merged.sections.map((s) => `${s.origin} ${s.title}`)).toEqual(['own Antes', 'overridden A', 'own Riscos', 'inherited B', 'overridden C'])
  })

  it('include de uma página inteira com herda: casa as seções antes de descer os títulos', async () => {
    const dir = workspace({ 'docs/base.md': BASE, 'docs/filha.md': '---\nherda: docs/base.md\n---\n## Operação\n\nRoda no cluster.\n' })
    const ws = await loadWorkspace(dir)
    const composed = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '# Doc\n\n## Serviço\n\n{{> include docs/filha.md}}\n', config: { toc: false } })
    expect(composed.diagnostics).toEqual([])
    const headings = composed.markdown.split('\n').filter((l) => /^#+ /.test(l))
    expect(headings.filter((h) => /Operação/.test(h))).toEqual(['### Operação'])
    expect(headings.filter((h) => /Visão geral/.test(h))).toEqual(['### Visão geral'])
    expect(composed.markdown).toContain('Roda no cluster.')
    expect(composed.markdown).not.toContain('Roda no VVCloud.')
  })

  it('na medida, a seção herdada com {{> flows}} continua provada', () => {
    const catalog = { endpoints: new Map(), connectors: new Set<string>(), flows: new Set<string>(), facts: new Set<string>() }
    const c = pageCoverage('docs/p.md', '## Fluxos\n\n{{> flows}}\n', catalog, () => false)
    expect(c.lines).toEqual({ cited: 0, inherited: 1, written: 0 })
    expect(c.sections).toEqual([{ title: 'Fluxos', trust: 'proven' }])
  })

  it('base que estende outra, em cadeia; ciclo é erro', async () => {
    const files: Record<string, string> = {
      'docs/raiz.md': '## A\n\nraiz A\n\n## B\n\nraiz B\n',
      'docs/meio.md': '---\nherda: ./raiz.md\n---\n## B\n\nmeio B\n',
      'docs/ciclo.md': '---\nherda: docs/ciclo2.md\n---\n',
      'docs/ciclo2.md': '---\nextends: docs/ciclo.md\n---\n'
    }
    const read = async (rel: string) => files[rel]!
    const merged = await mergeExtends('---\nherda: docs/meio.md\n---\n## A\n\nfolha A\n', 'docs/folha.md', read)
    expect(merged.text).toBe('## A\n\nfolha A\n\n## B\n\nmeio B\n')
    expect(merged.bases).toEqual(['docs/meio.md', 'docs/raiz.md'])
    expect(merged.sections.map((s) => `${s.origin} ${s.title} ${s.file}`)).toEqual(['overridden A docs/folha.md', 'inherited B docs/meio.md'])
    await expect(mergeExtends(files['docs/ciclo.md']!, 'docs/ciclo.md', read)).rejects.toThrow(/herança circular/)
  })

  it('a montagem resolve a herança, devolve as seções com a origem e liga a prévia só às linhas da página', async () => {
    const dir = workspace({ 'docs/base.md': BASE })
    const ws = await loadWorkspace(dir)
    const source = '---\nherda: docs/base.md\n---\n\n## Operação\n\nRoda no cluster.\n'
    const composed = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source, sourceFile: 'docs/projeto.md', config: { toc: false }, sourceMap: true })
    expect(composed.diagnostics).toEqual([])
    expect(composed.markdown).toContain('Bearer em toda rota.')
    expect(composed.markdown).toContain('Roda no cluster.')
    expect(composed.markdown).not.toContain('Roda no VVCloud.')
    expect(composed.includes).toContain('docs/base.md')
    expect(composed.sections?.map((s) => `${s.origin} ${s.title}`)).toEqual(['inherited Visão geral', 'inherited Segurança', 'overridden Operação'])
    const lines = composed.printMarkdown.split('\n')
    expect(composed.sourceLines![lines.indexOf('Roda no cluster.')]).toBe(7)
  })

  it('include de uma seção herdada, extends fora da primeira linha e base que não existe viram erro', async () => {
    const dir = workspace({ 'docs/base.md': BASE, 'docs/filha.md': '---\nherda: docs/base.md\n---\n## Operação\n\nfilha\n' })
    const ws = await loadWorkspace(dir)
    const source = '# Doc\n\n{{> include docs/filha.md#seguranca}}\n\n{{> extends docs/base.md}}\n'
    const composed = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source, config: { toc: false } })
    expect(composed.markdown).toContain('Bearer em toda rota.')
    expect(composed.diagnostics.map((d) => `${d.line} ${d.message}`)).toEqual(['5 a herança vai no cabeçalho da página: --- / extends: <base.md> / ---'])
    const broken = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: '---\nherda: docs/nada.md\n---\n\n## A\n\nx\n', config: { toc: false } })
    expect(broken.diagnostics.map((d) => `${d.severity} ${d.line} ${d.message}`)).toEqual([expect.stringMatching(/^error 2 não deu para ler a base "docs\/nada.md"/)])
    expect(broken.markdown).toContain('x')
  })

  it('o lint avisa a seção com {#id} que sobrescreve o que a base não tem mais (doc-extends-orphan)', async () => {
    const dir = workspace({
      'docs/base.md': BASE,
      'docs/pedidos.md': '---\nherda: docs/base.md\n---\n\n## Limites {#limites}\n\n100 por minuto.\n\n## Contato\n\nsem id: é só desta página\n'
    })
    const result = await lintWorkspace(dir)
    const found = result.findings.filter((f) => f.code === 'doc-extends-orphan')
    expect(found.map((f) => `${f.severity} ${f.file}:${f.line} ${f.label}`)).toEqual(['warn docs/pedidos.md:5 Limites'])
    expect(found[0]!.message).toContain('docs/base.md não tem mais')
  })

  it('o cabeçalho é o objeto da página (chaves em português ou inglês) e não sai no documento; régua --- não é cabeçalho', async () => {
    const text = '---\ntipo: adr\nid: adr-3\nstatus: aceita\nafeta: connector:loja, table:fila\n---\n# Decisão\n'
    expect(pageHeader(text)?.fields).toEqual({ type: 'adr', id: 'adr-3', status: 'aceita', affects: 'connector:loja, table:fila' })
    expect(pageHeader('---\nUm parágrafo depois de uma régua.\n---\n')).toBeNull()
    const dir = workspace({})
    const ws = await loadWorkspace(dir)
    const composed = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: text, config: { toc: false } })
    expect(composed.markdown).not.toContain('adr-3')
    expect(composed.markdown).toContain('# Decisão')
  })
})

describe('herança entre projetos (a base no Compartilhado)', () => {
  const PROJETO = `## Visão geral

{{> include docs/contexto.md}}

## Segurança {#seguranca}

Bearer em toda rota.

## Operação

Roda no VVCloud.
`
  /** Workspace com dois projetos (a e b) e a base comum na raiz. */
  function projects(extra: Record<string, string> = {}): string {
    return workspace({
      'docs/modelos/projeto.md': PROJETO,
      'docs/contexto.md': 'Contexto comum.\n',
      'docs/modelos/irma.md': '---\nherda: ./projeto.md\n---\n## Operação\n\nDa irmã.\n',
      'a/vvpost.project.json': JSON.stringify({ id: 'a', name: 'A' }),
      'b/vvpost.project.json': JSON.stringify({ id: 'b', name: 'B' }),
      'a/docs/contexto.md': 'Contexto do projeto A.\n',
      ...extra
    })
  }
  const compose = async (dir: string, source: string, sourceFile = 'docs/projeto.md') =>
    composeDocumentation(await loadWorkspace(dir), await loadFlows(dir), { projectName: 'P', source, sourceFile, config: { toc: false } })

  it('a página do projeto herda a base que só o Compartilhado tem; as diretivas da base montam no projeto que herda', async () => {
    const root = projects()
    const page = '---\nherda: docs/modelos/projeto.md\n---\n## Operação\n\nRoda no cluster do projeto.\n'
    const a = await compose(join(root, 'a'), page)
    expect(a.diagnostics).toEqual([])
    expect(a.markdown).toContain('Contexto do projeto A.')
    expect(a.markdown).toContain('Bearer em toda rota.')
    expect(a.markdown).toContain('Roda no cluster do projeto.')
    expect(a.markdown).not.toContain('Roda no VVCloud.')
    expect(a.includes).toEqual(expect.arrayContaining(['/docs/modelos/projeto.md', 'docs/contexto.md']))
    expect(a.sections?.map((s) => `${s.origin} ${s.title} ${s.file}`)).toEqual([
      'inherited Visão geral /docs/modelos/projeto.md',
      'inherited Segurança /docs/modelos/projeto.md',
      'overridden Operação docs/projeto.md'
    ])
    // O projeto b não tem o contexto: vem o do Compartilhado.
    const b = await compose(join(root, 'b'), page)
    expect(b.markdown).toContain('Contexto comum.')
    expect(b.includes).toContain('/docs/contexto.md')
  })

  it('o arquivo do projeto com o mesmo caminho ganha; "/" fixa o Compartilhado; "./" numa base do Compartilhado fica lá', async () => {
    const root = projects({ 'a/docs/modelos/projeto.md': '## Visão geral\n\nModelo próprio do A.\n' })
    const a = await compose(join(root, 'a'), '---\nherda: docs/modelos/projeto.md\n---\n')
    expect(a.markdown).toContain('Modelo próprio do A.')
    expect(a.markdown).not.toContain('Bearer em toda rota.')
    const fixed = await compose(join(root, 'a'), '---\nherda: /docs/modelos/projeto.md\n---\n')
    expect(fixed.markdown).toContain('Bearer em toda rota.')
    expect(fixed.markdown).not.toContain('Modelo próprio do A.')
    const chain = await compose(join(root, 'b'), '---\nherda: /docs/modelos/irma.md\n---\n')
    expect(chain.diagnostics).toEqual([])
    expect(chain.markdown).toContain('Da irmã.')
    expect(chain.markdown).toContain('Bearer em toda rota.')
    expect(chain.sections?.map((s) => `${s.origin} ${s.title} ${s.file}`)).toEqual([
      'inherited Visão geral /docs/modelos/projeto.md',
      'inherited Segurança /docs/modelos/projeto.md',
      'inherited Operação /docs/modelos/irma.md'
    ])
  })

  it('fora de um workspace com projetos, "/" é a raiz, como sempre foi; "../" além da raiz é recusado', async () => {
    const dir = workspace({ 'docs/modelos/projeto.md': '## A\n\nda base\n' })
    const one = await compose(dir, '---\nherda: /docs/modelos/projeto.md\n---\n')
    expect(one.diagnostics).toEqual([])
    expect(one.markdown).toContain('da base')
    const root = projects()
    const out = await compose(join(root, 'a'), '---\nherda: ../../fora.md\n---\n')
    expect(out.diagnostics.map((d) => d.message)).toEqual([expect.stringContaining('fica fora do workspace')])
  })

  it('a página que só a base do Compartilhado inclui está no documento (sem doc-page-outside)', async () => {
    const root = projects({
      'docs/modelos/projeto.md': '## Arquitetura\n\n{{> include docs/c4.md}}\n',
      'a/docs/projeto.md': '---\nherda: docs/modelos/projeto.md\n---\n',
      'a/docs/c4.md': '# C4\n\nTexto.\n',
      'a/docs/solta.md': '# Solta\n'
    })
    const found = (await lintWorkspace(join(root, 'a'))).findings.filter((f) => f.code === 'doc-page-outside')
    // O contexto do fixture não é mais incluído por esta base: esse sim fica fora.
    expect(found.map((f) => f.file)).toEqual(['docs/contexto.md', 'docs/solta.md'])
  })

  it('o lint de cada projeto avisa a seção que sumiu da base do Compartilhado', async () => {
    const root = projects({
      'a/docs/projeto.md': '---\nherda: docs/modelos/projeto.md\n---\n## Limites {#limites}\n\n10 por minuto.\n',
      'b/docs/projeto.md': '---\nherda: /docs/modelos/projeto.md\n---\n## Segurança {#seguranca}\n\nmTLS.\n'
    })
    const a = (await lintWorkspace(join(root, 'a'))).findings.filter((f) => f.code === 'doc-extends-orphan')
    expect(a.map((f) => `${f.file}:${f.line} ${f.label}`)).toEqual(['docs/projeto.md:4 Limites'])
    expect(a[0]!.message).toContain('/docs/modelos/projeto.md não tem mais')
    const b = (await lintWorkspace(join(root, 'b'))).findings.filter((f) => f.code === 'doc-extends-orphan')
    expect(b).toEqual([])
  })

  it('write_docs_page numa base do Compartilhado devolve as páginas dos projetos que herdam dela', async () => {
    const root = projects({
      'a/docs/projeto.md': '---\nherda: docs/modelos/projeto.md\n---\n',
      'b/docs/guias/servico.md': '---\nherda: /docs/modelos/irma.md\n---\n',
      'b/docs/solta.md': '## Nada herdado\n'
    })
    const s = createMcpServer({ workspaceDir: root, http: { cancel() {}, send: async () => ({ ok: false, error: { code: 'X', message: '' } }) } as never, auth: createAuthEngine() })
    const res = (await s.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'write_docs_page', arguments: { file: 'docs/modelos/projeto.md', edits: [{ find: 'Roda no VVCloud.', replace: 'Roda no VVCloud, em duas zonas.' }] } }
    })) as { result: { isError: boolean; content: { text: string }[] } }
    const data = JSON.parse(res.result.content[0]!.text)
    expect(res.result.isError).toBe(false)
    expect(data.inheritedBy).toEqual({ 'docs/modelos/projeto.md': ['a:docs/projeto.md', 'b:docs/guias/servico.md'] })
    expect(data.note).toBeUndefined()
  })

  it('o caminho citado: "/" é do Compartilhado e leva os relativos junto; sair da raiz deixa ".." na frente', () => {
    expect(extendsPath('/docs/x.md', 'docs/p.md')).toBe('/docs/x.md')
    expect(extendsPath('./y.md', '/docs/modelos/x.md')).toBe('/docs/modelos/y.md')
    expect(extendsPath('../y.md', '/docs/modelos/x.md')).toBe('/docs/y.md')
    expect(extendsPath('docs/y.md', '/docs/x.md')).toBe('docs/y.md')
    expect(extendsPath('../../y.md', '/docs/x.md')).toBe('../y.md')
    expect(extendsPath('./y.md', 'docs/p.md')).toBe('docs/y.md')
  })
})
