import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { composeDocumentation, DOC_DIRECTIVES, DOC_HIDE_PARTS, docsAgentGuide, HIDE_KINDS, splitDirectiveOptions } from '@vvpost/core/docs'
import type { FlowCatalog } from '@shared/ipc'
import { hideOptionCompletion, hidePartCompletions } from '../src/renderer/src/modules/docs/hide-completions'
import { directiveAt, directiveTarget } from '../src/renderer/src/modules/docs/references'

/**
 * hide= nas diretivas do catálogo: esconde partes do trecho gerado (a descrição de negócio de um
 * fluxo, por exemplo) na prévia e nas exportações, que saem todas do mesmo documento montado.
 */
describe('hide= nas diretivas', () => {
  let dir: string
  let ws: LoadedWorkspace
  let flows: FlowCatalog
  const put = (path: string, data: unknown) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const compose = (source: string) =>
    composeDocumentation(ws, flows, { projectName: 'Pagamentos', now: new Date('2026-12-02T12:00:00Z'), source, sourceFile: 'docs/projeto.md' })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-hide-'))
    put('connectors/billing.connector.vvpost.json', {
      id: 'billing',
      name: 'Billing',
      version: '1.0.0',
      description: 'Conector de cobrança para o time comercial.',
      config: { baseUrl: 'https://api.exemplo.com' },
      endpoints: [
        {
          id: 'cobrar',
          name: 'Cobrar',
          method: 'POST',
          path: '/cobrancas',
          description: 'Quando a cliente fecha o pedido, a gente cobra.',
          scenarios: [
            {
              id: 'ok',
              name: 'Aprovada',
              description: 'Caminho feliz contado para o negócio.',
              assertions: [{ target: 'status', operator: 'equals', expected: 201 }]
            }
          ]
        }
      ]
    })
    put('connectors/billing.connector.vvpost.md', ['# Billing', 'Visão geral escrita.', '## Cobrar {#cobrar}', 'Texto escrito do endpoint.'].join('\n'))
    put('flows/checkout.flow.vvpost.json', {
      id: 'flow.checkout',
      name: 'Checkout',
      description: 'A jornada da compra, contada sem termos técnicos.',
      nodes: [{ id: 'cobrar', name: 'Cobrar', type: 'request', request: { connector: 'billing', endpoint: 'cobrar' } }],
      edges: []
    })
    ws = await loadWorkspace(dir)
    flows = await loadFlows(dir)
  })

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('sem hide=, o trecho sai inteiro (as referências de antes não mudam)', async () => {
    const { markdown, diagnostics } = await compose(['## Fluxos', '{{> flows}}', '## Cobrar', '{{> endpoint billing/cobrar}}'].join('\n'))
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('A jornada da compra')
    expect(markdown).toContain('Quando a cliente fecha o pedido')
    expect(markdown).toContain('Caminho feliz contado')
    expect(markdown).toContain('Texto escrito do endpoint.')
    expect(markdown).toContain('```mermaid')
  })

  it('hide=description tira a descrição dos fluxos, do endpoint, dos cenários e dos fluxos que usam o endpoint', async () => {
    const { markdown, printMarkdown, diagnostics } = await compose(
      ['## Fluxos', '{{> flows hide=description}}', '## Cobrar', '{{> endpoint billing/cobrar hide=description}}'].join('\n')
    )
    expect(diagnostics).toEqual([])
    for (const text of [markdown, printMarkdown]) {
      expect(text).toContain('| Checkout |')
      expect(text).not.toContain('A jornada da compra')
      expect(text).not.toContain('Quando a cliente fecha o pedido')
      expect(text).not.toContain('Caminho feliz contado')
      // O resto do trecho fica: a doc escrita, a sequência, os cenários e os fluxos.
      expect(text).toContain('Texto escrito do endpoint.')
      expect(text).toContain('#### Sequência')
      expect(text).toContain('Aprovada')
      expect(text).toContain('Fluxos que usam este endpoint')
      expect(text).not.toContain('hide=')
    }
  })

  it('várias partes de uma vez, no conector e na request', async () => {
    const { markdown, diagnostics } = await compose(
      [
        '## Conector',
        '{{> connector billing hide=description,docs,endpoints}}',
        '## Endpoint',
        '{{> endpoint billing/cobrar hide=diagrams,scenarios hide=flows}}',
        '## Request',
        '{{> request billing/cobrar/ok hide=description}}'
      ].join('\n')
    )
    expect(diagnostics).toEqual([])
    expect(markdown).not.toContain('Conector de cobrança para o time comercial.')
    expect(markdown).not.toContain('Visão geral escrita.')
    expect(markdown).not.toContain('Documentação escrita')
    expect(markdown).toContain('Hierarquia e herança')
    // No endpoint: sem diagramas, cenários e fluxos; a descrição fica.
    expect(markdown).toContain('Quando a cliente fecha o pedido')
    expect(markdown).not.toContain('Sequência')
    expect(markdown).not.toContain('Requests (cenários de teste)')
    expect(markdown).not.toContain('Fluxos que usam este endpoint')
    // A request sozinha, sem a descrição.
    expect(markdown).toContain('Aprovada')
    expect(markdown).not.toContain('Caminho feliz contado')
  })

  it('parte desconhecida, hide= vazio e diretiva que não monta trecho do catálogo viram erro na linha', async () => {
    const { diagnostics } = await compose(
      ['## A', '{{> endpoint billing/cobrar hide=descricao}}', '{{> flows hide=}}', '{{> include docs/x.md hide=description}}'].join('\n')
    )
    const at = (line: number) => diagnostics.find((d) => d.line === line)?.message
    expect(at(2)).toMatch(/hide= não conhece "descricao"; use description, docs/)
    expect(at(3)).toMatch(/hide= sem partes/)
    expect(at(4)).toMatch(/include não aceita hide=/)
  })

  it('splitDirectiveOptions separa o argumento das partes, sem confundir um caminho', () => {
    expect(splitDirectiveOptions('billing/cobrar hide=Description,docs,description')).toEqual({
      arg: 'billing/cobrar',
      hide: ['description', 'docs'],
      unknown: [],
      given: true
    })
    expect(splitDirectiveOptions('hide="description, flows"')).toMatchObject({ arg: '', hide: ['description', 'flows'] })
    expect(splitDirectiveOptions('docs/hide=x.md')).toEqual({ arg: 'docs/hide=x.md', hide: [], unknown: [], given: false })
  })

  it('o guia da IA e a lista de diretivas explicam o hide= com todas as partes', () => {
    const guide = docsAgentGuide()
    expect(guide).toContain('hide=description,scenarios')
    for (const p of DOC_HIDE_PARTS) expect(guide).toContain(`\`${p.part}\``)
    for (const kind of HIDE_KINDS) expect(DOC_DIRECTIVES.some((d) => d.kind === kind)).toBe(true)
  })

  it('o editor sugere hide= depois do argumento e as partes que faltam depois do =', () => {
    expect(hideOptionCompletion('{{> endpoint billing/cobrar ')?.items.map((i) => i.label)).toEqual(['hide='])
    expect(hideOptionCompletion('{{> flows h')).toMatchObject({ typed: 'h', items: [{ label: 'hide=' }] })
    expect(hideOptionCompletion('{{> include docs/a.md ')).toBeNull()
    expect(hidePartCompletions('{{> endpoint billing/cobrar')).toBeUndefined()
    const parts = hidePartCompletions('{{> endpoint billing/cobrar hide=description,sc')
    expect(parts?.typed).toBe('sc')
    expect(parts?.items.map((i) => i.label)).toEqual(DOC_HIDE_PARTS.map((p) => p.part).filter((p) => p !== 'description'))
    expect(hidePartCompletions('{{> include docs/a.md hide=')).toBeNull()
  })

  it('o Ctrl+clique abre o mesmo arquivo com ou sem hide=', () => {
    const span = directiveAt('{{> endpoint billing/cobrar hide=description}}')!
    expect(directiveTarget(span, { connectors: [] })).toEqual({ kind: 'endpoint', connectorId: 'billing', endpointId: 'cobrar' })
    expect(directiveTarget({ kind: 'connector', arg: 'billing hide=docs' }, { connectors: [] })).toEqual({ kind: 'connector', connectorId: 'billing' })
  })
})
