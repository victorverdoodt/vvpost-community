import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { lookupCell, parseCellRef } from '@vvpost/core/docs/cell'
import type { FlowCatalog } from '@shared/ipc'
import { directiveAtColumn, directivesIn, directiveTarget } from '../src/renderer/src/modules/docs/references'

const MENSAGENS = [
  '# Mensagens',
  '',
  '## Erros {#erros}',
  '',
  '| Id | Mensagem | Quando |',
  '| --- | --- | --- |',
  '| 1042 | Saldo insuficiente para o desconto | Valor acima do teto |',
  '| `1043` | **Susep** inativa \\| bloqueada | Corretor sem Susep |',
  '| 10 | Mensagem curta | - |',
  '',
  '## Status',
  '',
  '| Status |',
  '| --- |',
  '| 8 - Aguardando aprovação |'
].join('\n')

describe('{{> cell}}: o texto de uma linha de tabela pela chave', () => {
  let dir: string
  let ws: LoadedWorkspace
  let flows: FlowCatalog
  const put = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  const compose = (source: string, sourceFile = 'docs/manual.md') =>
    composeDocumentation(ws, flows, { projectName: 'Desconto', now: new Date('2026-12-01T12:00:00Z'), source, sourceFile, config: { toc: false } })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-cell-'))
    put('docs/mensagens.md', MENSAGENS)
    ws = await loadWorkspace(dir)
    flows = await loadFlows(dir)
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('troca a referência no meio de uma célula pelo texto da coluna ao lado da chave', async () => {
    const { markdown, diagnostics, includes } = await compose(
      [
        '| Cenário | Id | Retorno |',
        '| --- | --- | --- |',
        '| Valor alto | 1042 | {{> cell docs/mensagens.md#erros 1042}} |',
        '| Sem Susep | 1043 | {{> cell docs/mensagens.md#erros 1043}} (ver `{{> cell x.md#y 1}}`) |'
      ].join('\n')
    )
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('| Valor alto | 1042 | Saldo insuficiente para o desconto |')
    // A ênfase e o \| da origem ficam; a citação em código inline não é trocada.
    expect(markdown).toContain('| Sem Susep | 1043 | **Susep** inativa \\| bloqueada (ver `{{> cell x.md#y 1}}`) |')
    expect(includes).toContain('docs/mensagens.md')
  })

  it('pega a coluna pelo nome, a chave exata antes da que só começa igual, e a mesma página por #seção', async () => {
    const { markdown, diagnostics } = await compose(
      [
        '## Tabela local {#local}',
        '',
        '| Código | Texto |',
        '| --- | --- |',
        '| A1 | Texto local |',
        '',
        'Quando: {{> cell docs/mensagens.md#erros 1042 quando}}.',
        'Curta: {{> cell docs/mensagens.md#erros 10}}.',
        'Local: {{> cell #local A1}}.',
        'Status: {{> cell docs/mensagens.md#status 8}}.'
      ].join('\n')
    )
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('Quando: Valor acima do teto.')
    expect(markdown).toContain('Curta: Mensagem curta.')
    expect(markdown).toContain('Local: Texto local.')
    // Chave na última coluna ("8 - Aguardando"): o texto depois dela.
    expect(markdown).toContain('Status: Aguardando aprovação.')
  })

  it('a referência sozinha na linha também vale', async () => {
    const { markdown, diagnostics } = await compose('{{> cell docs/mensagens.md#erros 1042}}')
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('Saldo insuficiente para o desconto')
  })

  it('aponta o problema na linha e deixa o aviso dentro da célula, sem quebrar a tabela', async () => {
    const { markdown, diagnostics } = await compose(
      [
        '| Id | Retorno |',
        '| --- | --- |',
        '| 9999 | {{> cell docs/mensagens.md#erros 9999}} |',
        '| 1042 | {{> cell docs/mensagens.md#erros 1042 Nada}} |',
        '| x | {{> cell docs/mensagens.md#sumiu 1}} |',
        '| y | {{> cell ../../fora.md#a 1}} |'
      ].join('\n')
    )
    const at = (line: number) => diagnostics.find((d) => d.line === line)
    expect(at(3)).toMatchObject({ severity: 'error', file: 'docs/manual.md', message: expect.stringMatching(/nenhuma linha cita "9999"/) })
    expect(at(4)?.message).toMatch(/não tem a coluna "Nada" \(tem Id, Mensagem, Quando\)/)
    expect(at(5)?.message).toMatch(/seção "sumiu" não existe/)
    expect(at(6)?.message).toMatch(/fora do workspace/)
    expect(markdown).toMatch(/\| 9999 \| ⚠️ cell docs\/mensagens.md#erros 9999: nenhuma linha cita "9999" \|/)
    expect(markdown).not.toContain('> ⚠️')
  })

  it('segue a tabela quando o arquivo muda', async () => {
    put('docs/mensagens.md', MENSAGENS.replace('Saldo insuficiente para o desconto', 'Saldo abaixo do mínimo'))
    try {
      const { markdown } = await compose('| 1042 | {{> cell docs/mensagens.md#erros 1042}} |')
      expect(markdown).toContain('| 1042 | Saldo abaixo do mínimo |')
    } finally {
      put('docs/mensagens.md', MENSAGENS)
    }
  })
})

describe('cell: leitura da referência e da tabela', () => {
  it('lê arquivo, seção, chave (com aspas) e coluna', () => {
    expect(parseCellRef('docs/m.md#erros 1042')).toEqual({ file: 'docs/m.md', section: 'erros', key: '1042', column: '' })
    expect(parseCellRef('#erros "SEM SALDO" Texto da mensagem')).toEqual({ file: '', section: 'erros', key: 'SEM SALDO', column: 'Texto da mensagem' })
    expect(parseCellRef('docs/m.md#erros')).toMatch(/^use /)
    expect(parseCellRef('docs/m.json 1')).toMatch(/só arquivos \.md/)
  })

  it('ignora tabela dentro de bloco de código', () => {
    const text = ['```', '| Id | Texto |', '| --- | --- |', '| 1 | errado |', '```'].join('\n')
    expect(lookupCell(text, '1', '')).toEqual({ error: 'a seção não tem tabela' })
  })
})

describe('cell no editor', () => {
  it('acha cada referência no meio da linha, com as colunas do Monaco, e o arquivo para o Ctrl+clique', () => {
    const line = '| a | {{> cell docs/m.md#erros 1}} | `{{> cell x.md 2}}` | {{> cell #local A1}} |'
    const spans = directivesIn(line)
    expect(spans.map((s) => s.arg)).toEqual(['docs/m.md#erros 1', '#local A1'])
    expect(spans[0]).toMatchObject({ kind: 'cell', startColumn: 7, endColumn: 7 + '{{> cell docs/m.md#erros 1}}'.length })
    expect(directiveAtColumn(line, 10)?.arg).toBe('docs/m.md#erros 1')
    expect(directiveAtColumn(line, 2)).toBeNull()
    expect(directiveTarget(spans[0]!, { connectors: [] })).toEqual({ kind: 'markdown', file: 'docs/m.md', section: 'erros' })
    expect(directiveTarget(spans[1]!, { connectors: [] })).toBeNull()
    // A diretiva de linha inteira segue como antes.
    expect(directivesIn('{{> include docs/a.md}}').map((s) => s.kind)).toEqual(['include'])
  })
})
