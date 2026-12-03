import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import type { FlowCatalog } from '@shared/ipc'

/**
 * A página de obsoletos é uma projeção do catálogo: {{> deprecations}} lista os endpoints com
 * deprecated, o dia em que saem (sunset) e o substituto (successor), e o endpoint mostra o mesmo.
 * Mudou o catálogo, a página muda junto, sem ninguém reescrever o texto.
 */
describe('{{> deprecations}} e sunset/successor no endpoint', () => {
  let dir: string
  let ws: LoadedWorkspace
  let flows: FlowCatalog
  const put = (path: string, data: unknown) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const compose = (source: string, language?: string) =>
    composeDocumentation(ws, flows, {
      projectName: 'Loja',
      now: new Date('2026-12-03T12:00:00Z'),
      source,
      sourceFile: 'docs/projeto.md',
      ...(language && { config: { language } })
    })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-deprecations-'))
    put('connectors/loja.connector.vvpost.json', {
      id: 'loja',
      name: 'Loja API',
      version: '1.0.0',
      config: { baseUrl: 'https://loja.example' },
      endpoints: [
        {
          id: 'listarProdutos',
          name: 'Listar produtos',
          method: 'GET',
          path: '/produtos',
          deprecated: true,
          sunset: '2027-06-30',
          successor: 'https://catalogo.loja.example/v1/produtos'
        },
        { id: 'listarPedidos', name: 'Listar pedidos', method: 'GET', path: '/pedidos', deprecated: true, successor: 'loja/buscarPedidos' },
        { id: 'buscarPedidos', name: 'Buscar pedidos', method: 'GET', path: '/v2/pedidos' }
      ]
    })
    ws = await loadWorkspace(dir)
    flows = await loadFlows(dir)
  })

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('a tabela sai do catálogo, com o dia no formato do idioma e o substituto pelo nome', async () => {
    const { markdown, diagnostics } = await compose('## Obsoletos\n\n{{> deprecations}}')
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('| `GET /produtos`<br>Listar produtos | Loja API | 30/06/2027 | <https://catalogo.loja.example/v1/produtos> |')
    // Sem sunset, vai para o fim; o substituto do catálogo sai pelo método, caminho e nome.
    expect(markdown).toContain('| `GET /pedidos`<br>Listar pedidos | Loja API | — | `GET /v2/pedidos` (Buscar pedidos, `loja/buscarPedidos`) |')
    expect(markdown.indexOf('/produtos')).toBeLessThan(markdown.indexOf('`GET /pedidos`'))
    expect(markdown).not.toContain('Buscar pedidos |')
  })

  it('o endpoint diz quando sai e para onde migrar; em inglês, a data por extenso', async () => {
    const pt = await compose('{{> endpoint loja/listarProdutos}}')
    expect(pt.markdown).toContain('**Obsoleto.** Sai do ar em 30/06/2027. Migre para <https://catalogo.loja.example/v1/produtos>.')
    const en = await compose('{{> endpoint loja/listarProdutos}}', 'en')
    expect(en.markdown).toContain('**Deprecated.** It goes offline on June 30, 2027. Migrate to <https://catalogo.loja.example/v1/produtos>.')
  })

  it('sem obsoletos, a diretiva diz isso em vez de sumir', async () => {
    put('connectors/loja.connector.vvpost.json', { id: 'loja', name: 'Loja API', version: '1.0.0', config: { baseUrl: 'https://loja.example' }, endpoints: [{ id: 'a', name: 'A', method: 'GET', path: '/a' }] })
    ws = await loadWorkspace(dir)
    const { markdown } = await compose('{{> deprecations}}')
    expect(markdown).toContain('Nenhum endpoint obsoleto.')
  })
})
