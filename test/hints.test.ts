import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Hint } from '@vvpost/schemas'
import { validateConnector, validateFlow } from '@vvpost/schemas'
import { loadHintDocs, matchHints, type HintSubject } from '@vvpost/core/hints'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-hints-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const DOC = [
  '# Descontos',
  '',
  '## Concessão {#concessao}',
  '',
  'A concessão debita o saldo da campanha.',
  '',
  '## Erros da concessão {#erros}',
  '',
  'Antes de testar em hml, confira o saldo.',
  '',
  '| Status | Código | Causa | O que fazer |',
  '| --- | :---: | --- | --- |',
  '| 422 | `SALDO_INSUFICIENTE` | Campanha sem saldo | Ponha saldo no **cotawebs** |',
  '| 422 | **CAMPANHA_ENCERRADA** | Fora da vigência | Use uma campanha ativa |',
  '| 409 | ORCAMENTO_DUPLICADO | Orçamento já usado | Gere outro código |',
  '',
  '## Outra seção',
  ''
].join('\n')

const failure = (status: number, body: unknown): HintSubject => ({
  status,
  response: { status, body, headers: [], responseTimeMs: 1, bodyIsJson: true, truncated: false }
})

describe('dicas vivas', () => {
  it('sem when, acha sozinha a linha da tabela que o erro cita, com o cabeçalho na prévia', async () => {
    const dir = workspace({ 'docs/descontos.md': DOC })
    const hints: Hint[] = [{ doc: 'docs/descontos.md#erros' }]
    const docs = await loadHintDocs(dir, hints)
    const [m] = matchHints(hints, failure(422, { erro: { codigo: 'SALDO_INSUFICIENTE' } }), docs)
    expect(m).toEqual({
      title: '422 · SALDO_INSUFICIENTE · Campanha sem saldo · Ponha saldo no cotawebs',
      doc: 'docs/descontos.md#erros',
      row: '422 · SALDO_INSUFICIENTE · Campanha sem saldo · Ponha saldo no cotawebs',
      preview: '| Status | Código | Causa | O que fazer |\n| --- | :---: | --- | --- |\n| 422 | `SALDO_INSUFICIENTE` | Campanha sem saldo | Ponha saldo no **cotawebs** |'
    })
    // A ênfase em volta da célula não atrapalha; o status sozinho empata e fica a primeira linha.
    expect(matchHints(hints, failure(422, { code: 'campanha_encerrada' }), docs)[0]?.row).toMatch(/^422 · CAMPANHA_ENCERRADA/)
    // Sucesso não mostra dica de tabela, e erro que nenhuma linha cita também não.
    expect(matchHints(hints, failure(200, { code: 'SALDO_INSUFICIENTE' }), docs)).toEqual([])
    expect(matchHints(hints, failure(500, { code: 'OUTRO' }), docs)).toEqual([])
    // Erro de rede pelo código.
    expect(matchHints([{ doc: 'docs/descontos.md#erros', row: 'ORCAMENTO_DUPLICADO' }], failure(409, {}), docs)[0]?.title).toContain('Gere outro código')
  })

  it('com when, ele decide; a prévia é a seção (ou a linha fixada em row)', async () => {
    const dir = workspace({ 'docs/descontos.md': DOC })
    const hints: Hint[] = [
      { doc: 'docs/descontos.md#concessao', title: 'Saldo da campanha', when: { status: [402, 422], assertions: [{ target: 'body.ok', operator: 'equals', expected: false }] } },
      { doc: 'docs/descontos.md#erros', when: { code: 'TIMEOUT' } }
    ]
    const docs = await loadHintDocs(dir, hints)
    const [m] = matchHints(hints, failure(422, { ok: false }), docs)
    expect(m).toMatchObject({ title: 'Saldo da campanha', doc: 'docs/descontos.md#concessao' })
    expect(m!.preview).toContain('A concessão debita o saldo')
    expect(m!.preview).not.toContain('Erros da concessão')
    expect(matchHints(hints, failure(422, { ok: true }), docs)).toEqual([])
    expect(matchHints(hints, { code: 'TIMEOUT' }, docs).map((h) => h.title)).toEqual(['Erros da concessão'])
  })

  it('doc fora do workspace ou âncora que não existe vira null, e a dica com when ainda aparece sem prévia', async () => {
    const dir = workspace({ 'docs/descontos.md': DOC })
    const hints: Hint[] = [{ doc: 'docs/descontos.md#nao-existe', when: { status: 422 } }, { doc: '../fora.md' }]
    const docs = await loadHintDocs(dir, hints)
    expect(docs.get('docs/descontos.md#nao-existe')).toBeNull()
    expect(docs.get('../fora.md')).toBeNull()
    expect(matchHints(hints, failure(422, {}), docs)).toEqual([{ title: 'docs/descontos.md#nao-existe', doc: 'docs/descontos.md#nao-existe' }])
  })

  it('o schema e o validate: doc .md, when.node só no fluxo e para um nó que existe', () => {
    const connector = (hints: unknown) => ({
      id: 'c',
      name: 'C',
      version: '1.0.0',
      config: { baseUrl: 'https://x' },
      endpoints: [{ id: 'e', name: 'E', method: 'GET', path: '/e', hints }]
    })
    expect(validateConnector(connector([{ doc: 'docs/a.md#b', when: { status: 422 } }])).ok).toBe(true)
    expect(validateConnector(connector([{ doc: 'docs/a.txt' }])).ok).toBe(false)
    expect(validateConnector(connector([{ doc: 'docs/a.md', when: { node: 'X' } }])).ok).toBe(false)
    const flow = (node: string) => ({
      id: 'f',
      name: 'F',
      nodes: [{ id: 'a', name: 'Conceder', type: 'request', request: { connector: 'c', endpoint: 'e' } }],
      edges: [],
      hints: [{ doc: 'docs/a.md#b', when: { node } }]
    })
    expect(validateFlow(flow('Conceder')).ok).toBe(true)
    expect(validateFlow(flow('Outro')).ok).toBe(false)
  })

  it('o lint acusa a dica cuja página ou âncora não existe', async () => {
    const dir = workspace({
      'docs/descontos.md': DOC,
      'connectors/descontos.connector.vvpost.json': {
        id: 'descontos',
        name: 'Descontos',
        version: '1.0.0',
        config: { baseUrl: 'https://api.exemplo.com' },
        endpoints: [
          {
            id: 'conceder',
            name: 'Conceder',
            method: 'POST',
            path: '/descontos',
            hints: [{ doc: 'docs/descontos.md#erros' }, { doc: 'docs/descontos.md#saldo' }]
          }
        ]
      },
      'flows/conceder.flow.vvpost.json': {
        id: 'conceder',
        name: 'Conceder e acompanhar',
        nodes: [{ id: 'a', name: 'Conceder', type: 'request', request: { connector: 'descontos', endpoint: 'conceder' } }],
        edges: [],
        hints: [{ doc: 'docs/nao-existe.md' }]
      }
    })
    const { findings } = await lintWorkspace(dir)
    expect(findings.filter((f) => f.code === 'hint-doc-missing').map((f) => `${f.label}: ${f.message}`)).toEqual([
      'descontos/conceder: A dica de descontos/conceder aponta para docs/descontos.md#saldo, que não existe',
      'conceder: A dica de conceder aponta para docs/nao-existe.md, que não existe'
    ])
  })
})
