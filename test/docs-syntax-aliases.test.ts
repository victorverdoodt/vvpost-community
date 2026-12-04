import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { buildLintDocument } from '@vvpost/core/lint/document'
import { applyDriftFixes, type DriftItem } from '@vvpost/core/docs/architecture'
import { canonicalDirective, deprecatedSyntax } from '@vvpost/core/docs/syntax-aliases'
import { DOC_DIRECTIVES } from '@vvpost/core/docs'

// Pedido do Victor (04/12): a sintaxe da documentação toda em inglês, com os nomes antigos em português como alias.
const base = mkdtempSync(join(tmpdir(), 'vvpost-syntax-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

describe('canonicalDirective', () => {
  it('troca o nome e os argumentos em português pelos em inglês e diz o que trocou', () => {
    expect(canonicalDirective('eventos', ' canais ')).toEqual({ kind: 'events', arg: 'channels', renames: ['eventos → events', 'canais → channels'] })
    expect(canonicalDirective('acesso', '/pacientes')).toEqual({ kind: 'access', arg: '/pacientes', renames: ['acesso → access'] })
    expect(canonicalDirective('c4', 'componentes src/Api/Features').arg).toBe('components src/Api/Features')
    expect(canonicalDirective('c4', 'conteineres').arg).toBe('containers')
    expect(canonicalDirective('pages', 'tipo=requisito|decisão provado=não ordem=-data colunas=titulo,id,afeta hide=x status=aceita').arg).toBe(
      'type=requirement|adr proven=no sort=-date columns=title,id,affects hide=x status=aceita'
    )
  })

  it('a sintaxe em inglês fica como está, sem troca', () => {
    for (const [kind, arg] of [
      ['events', 'messages'],
      ['access', ''],
      ['c4', 'containers'],
      ['pages', 'type=adr status=accepted sort=-date'],
      ['endpoint', 'loja/pedidos']
    ] as const) {
      expect(canonicalDirective(kind, arg)).toEqual({ kind, arg, renames: [] })
    }
  })

  it('nenhuma diretiva documentada usa a sintaxe antiga', () => {
    for (const d of DOC_DIRECTIVES) {
      expect(d.kind).toMatch(/^[a-z0-9]+$/)
      expect(deprecatedSyntax(`# x\n\n${d.usage.replace(/<[^>]*>/g, 'x').replace(/\[([^\]|]*)[^\]]*\]/g, '$1')}\n`)).toEqual([])
    }
  })
})

describe('deprecatedSyntax', () => {
  it('acha a diretiva e a chave do cabeçalho antigas, fora do código, com a linha em inglês', () => {
    const page = [
      '---',
      'tipo: requisito',
      'id: req-1',
      'herda: docs/modelo.md',
      'status: aceita',
      '---',
      '# Requisito',
      '',
      '{{> eventos canais}}',
      'Use `{{> acesso}}` no texto.',
      '```markdown',
      '{{> acesso}}',
      '```',
      '{{> pages tipo=adr ordem=-data}}',
      '{{> events}}'
    ].join('\n')
    expect(deprecatedSyntax(page).map((d) => [d.line, d.after])).toEqual([
      [2, 'type: requirement'],
      [4, 'extends: docs/modelo.md'],
      [9, '{{> events channels}}'],
      [14, '{{> pages type=adr sort=-date}}']
    ])
  })
})

describe('doc-syntax-deprecated', () => {
  it('a página antiga monta igual à nova, o lint avisa e a correção deixa a página em inglês', async () => {
    const dir = mkdtempSync(join(base, 'ws-'))
    const old = '---\ntipo: adr\nid: adr-1\nafeta: connector:loja\n---\n# Decisão\n\n{{> c4 conteineres}}\n\n{{> pages tipo=adr colunas=titulo,id}}\n'
    for (const [f, text] of Object.entries({
      'docs/projeto.md': '# Projeto\n\n{{> include docs/adr.md}}\n',
      'docs/adr.md': old,
      'connectors/loja/connector.json': JSON.stringify({ id: 'loja', name: 'Loja', baseUrl: 'https://loja.test', endpoints: [] })
    })) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      writeFileSync(join(dir, f), text)
    }
    const ws = await loadWorkspace(dir)
    const flows = await loadFlows(dir)
    const drift = ((await buildLintDocument(ws, flows)).data as { drift: DriftItem[] }).drift.filter((d) => d.code === 'doc-syntax-deprecated')
    expect(drift.map((d) => [d.file, d.line])).toEqual([
      ['docs/adr.md', 2],
      ['docs/adr.md', 4],
      ['docs/adr.md', 8],
      ['docs/adr.md', 10]
    ])
    expect(drift[0]!.message).toContain('tipo: → type:')
    expect(applyDriftFixes(old, drift.map((d) => d.fix!))).toBe(
      '---\ntype: adr\nid: adr-1\naffects: connector:loja\n---\n# Decisão\n\n{{> c4 containers}}\n\n{{> pages type=adr columns=title,id}}\n'
    )
  })
})
