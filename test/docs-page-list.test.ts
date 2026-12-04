import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, DOC_DIRECTIVES, headerPages, parsePageListQuery, renderPageList, selectPages } from '@vvpost/core/docs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-pages-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  return dir
}

const PAGES = {
  'docs/adr/0001-postgres.md': '---\ntipo: adr\nid: adr-1\nstatus: aceita\ndata: 2026-10-02\nafeta: table:pedidos, connector:loja\n---\n# Postgres como banco\n',
  'docs/adr/0002-fila.md': '---\ntype: ADR\nid: adr-2\nstatus: proposta\ndate: 2026-11-20\n---\n# Fila | SQS\n',
  'docs/adr/0003-mongo.md': '---\ntipo: decisão\nid: adr-3\nstatus: rejeitada\ndata: 2026-09-01\n---\n# Mongo\n',
  'docs/adr/0002-fila.en.md': '---\ntype: adr\nid: adr-2\n---\n# Queue\n',
  'docs/req/bloqueio.md': '---\ntipo: requisito\nid: req-bloqueio\n---\n# Bloquear o login\n',
  'docs/req/exporta.md': '---\ntipo: requisito\nid: req-exporta\nstatus: "em uso"\n---\n# Exportar CSV\n',
  'docs/guia.md': '# Sem cabeçalho\n'
}

const pages = headerPages(Object.entries(PAGES).map(([file, text]) => ({ file, text })))
const ids = (arg: string, proven?: (id: string) => boolean) => selectPages(pages, parsePageListQuery(arg), proven).map((p) => p.header.fields.id)

describe('{{> pages}}: as páginas pelo cabeçalho', () => {
  it('filtra por chave em português ou inglês, tipo com sinônimos, a|b, *, != e pelo começo do arquivo', () => {
    expect(ids('tipo=adr')).toEqual(['adr-1', 'adr-2', 'adr-3'])
    expect(ids('type=adr status=aceita|proposta')).toEqual(['adr-1', 'adr-2'])
    expect(ids('tipo=adr status!=rejeitada')).toEqual(['adr-1', 'adr-2'])
    expect(ids('status=*')).toEqual(['adr-1', 'adr-2', 'adr-3', 'req-exporta'])
    expect(ids('afeta=connector:loja')).toEqual(['adr-1'])
    expect(ids('arquivo=docs/req/')).toEqual(['req-bloqueio', 'req-exporta'])
    expect(ids('status="em uso"')).toEqual(['req-exporta'])
    expect(ids('tipo=requisito provado=não', (id) => id === 'req-bloqueio')).toEqual(['req-exporta'])
    expect(ids('tipo=adr ordem=-data')).toEqual(['adr-2', 'adr-1', 'adr-3'])
  })

  it('a tabela traz o título e as colunas que alguma página tem, ou as pedidas; sem página, diz', () => {
    const q = parsePageListQuery('tipo=adr ordem=data')
    expect(renderPageList(selectPages(pages, q), q)).toBe(
      [
        '| Página | Id | Status | Data |',
        '| --- | --- | --- | --- |',
        '| Mongo | `adr-3` | rejeitada | 2026-09-01 |',
        '| Postgres como banco | `adr-1` | aceita | 2026-10-02 |',
        '| Fila \\| SQS | `adr-2` | proposta | 2026-11-20 |'
      ].join('\n')
    )
    const c = parsePageListQuery('tipo=requisito colunas=id,provado,arquivo')
    expect(renderPageList(selectPages(pages, c), c, 'en', (id) => id === 'req-bloqueio')).toBe(
      ['| Id | Proven | File |', '| --- | --- | --- |', '| `req-bloqueio` | yes | `docs/req/bloqueio.md` |', '| `req-exporta` | no | `docs/req/exporta.md` |'].join('\n')
    )
    expect(renderPageList([], parsePageListQuery('tipo=nada'))).toBe('_Nenhuma página casa com o filtro._')
    expect(() => parsePageListQuery('adr')).toThrow(/não é filtro nem opção/)
    expect(() => parsePageListQuery('status=')).toThrow(/sem valor/)
  })

  it('monta no documento, com as páginas listadas entre as que ele inclui, e erro na consulta mal escrita', async () => {
    const dir = workspace(PAGES)
    const composed = await composeDocumentation(await loadWorkspace(dir), await loadFlows(dir), {
      projectName: 'Loja',
      source: '# Decisões\n\n{{> pages tipo=adr status=aceita}}\n\n{{> pages}}\n\n{{> pages tipo=requisito provado=não colunas=id}}\n',
      config: { toc: false }
    })
    expect(composed.markdown).toContain('| Postgres como banco | `adr-1` | aceita | 2026-10-02 |')
    expect(composed.markdown).not.toContain('adr-2')
    expect(composed.markdown).toContain('| `req-bloqueio` |\n| `req-exporta` |')
    expect(composed.diagnostics.map((d) => `${d.severity} ${d.line} ${d.message}`)).toEqual([expect.stringMatching(/^error 5 pages precisa de um filtro/)])
    expect(composed.includes).toEqual(expect.arrayContaining(['docs/adr/0001-postgres.md', 'docs/req/exporta.md']))
    expect(DOC_DIRECTIVES.some((d) => d.kind === 'pages')).toBe(true)
  })
})

describe('os modelos de metodologia listam as páginas pelo tipo', () => {
  it('arc42 e Diátaxis montam a lista de conceitos, ADRs, requisitos, tutoriais e guias', async () => {
    const { BUILTIN_DOC_TEMPLATES } = await import('@vvpost/core/docs/templates')
    const arc42 = BUILTIN_DOC_TEMPLATES.find((t) => t.id === 'builtin:arc42')!.source
    const diataxis = BUILTIN_DOC_TEMPLATES.find((t) => t.id === 'builtin:diataxis')!.source
    for (const d of ['{{> c4}}', '{{> pages tipo=conceito}}', '{{> pages tipo=adr ordem=-data}}', '{{> pages tipo=requisito colunas=titulo,id,status,provado}}']) expect(arc42).toContain(d)
    for (const d of ['{{> pages tipo=tutorial}}', '{{> pages tipo=guia}}', '{{> pages tipo=explicacao}}']) expect(diataxis).toContain(d)
    const dir = workspace({
      'docs/conceitos/erros.md': '---\ntipo: conceito\n---\n# Tratamento de erros\n',
      'docs/como/cancelar.md': '---\ntipo: how-to\n---\n# Cancelar um pedido\n'
    })
    const ws = await loadWorkspace(dir)
    const a = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: arc42, config: { toc: false } })
    expect(a.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(a.markdown).toContain('| Tratamento de erros |')
    const d = await composeDocumentation(ws, await loadFlows(dir), { projectName: 'Loja', source: diataxis, config: { toc: false } })
    expect(d.markdown).toContain('| Cancelar um pedido |')
    expect(d.markdown).toContain('| Tratamento de erros |')
  })
})
