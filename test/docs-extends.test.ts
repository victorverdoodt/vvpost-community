import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, mergeExtends, pageHeader } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'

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
    expect(composed.diagnostics.map((d) => `${d.line} ${d.message}`)).toEqual(['5 a herança vai no cabeçalho da página: --- / herda: <base.md> / ---'])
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
