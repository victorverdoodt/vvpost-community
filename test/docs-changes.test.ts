import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { contractChanges } from '@vvpost/core/docs/changes'

/**
 * {{> changes <versão>}}: a nota de versão sai do catálogo, comparando os conectores com os de uma
 * tag do Git. As quebras vêm separadas, e nada depende de alguém lembrar de escrever.
 */
describe('{{> changes}}', () => {
  let repo: string
  const put = (path: string, data: unknown) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const run = (...args: string[]) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' })
  const loja = (endpoints: unknown[], baseUrl = 'https://loja.example') => ({ id: 'loja', name: 'Loja API', version: '1.0.0', config: { baseUrl }, endpoints })
  const erro404 = { status: 404, headers: { 'Content-Type': 'application/json' }, body: { erro: { codigo: 'PEDIDO_NAO_ENCONTRADO', mensagem: 'não achei' } } }

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'vvpost-changes-'))
    run('init', '-q')
    run('config', 'user.email', 't@t')
    run('config', 'user.name', 't')
    put(
      'api/connectors/loja.connector.vvpost.json',
      loja([
        { id: 'criarPedido', name: 'Criar pedido', method: 'POST', path: '/pedidos', bodySchema: { type: 'object', required: ['itens'], properties: { itens: { type: 'array' }, cupom: { type: 'string' } } } },
        { id: 'buscarPedido', name: 'Buscar pedido', method: 'GET', path: '/pedidos/{id}', examples: [{ status: 200, body: { id: 'p1', total: 10 } }, erro404] },
        { id: 'listarProdutos', name: 'Listar produtos', method: 'GET', path: '/produtos' },
        { id: 'cancelar', name: 'Cancelar', method: 'POST', path: '/pedidos/{id}/cancelar' }
      ])
    )
    put('api/connectors/transnorte.connector.vvpost.json', { id: 'transnorte', name: 'TransNorte', version: '1.0.0', config: { baseUrl: 'https://transnorte.example' }, endpoints: [{ id: 'cotar', name: 'Cotar', method: 'POST', path: '/cotacoes' }] })
    run('add', '.')
    run('commit', '-q', '-m', 'v1')
    run('tag', 'v1.3.0')
    put(
      'api/connectors/loja.connector.vvpost.json',
      loja([
        { id: 'criarPedido', name: 'Criar pedido', method: 'POST', path: '/pedidos', requiresAuth: true, bodySchema: { type: 'object', required: ['itens', 'cep'], properties: { itens: { type: 'array' }, cep: { type: 'string' } } } },
        {
          id: 'buscarPedido',
          name: 'Buscar pedido',
          method: 'GET',
          path: '/v2/pedidos/{id}',
          examples: [
            { status: 200, body: { id: 'p1', total: '10.00', moeda: 'BRL' } },
            { status: 404, headers: { 'Content-Type': 'application/problem+json' }, body: { type: 'x', title: 'y', status: 404, detail: 'z', codigo: 'PEDIDO_NAO_ENCONTRADO' } }
          ]
        },
        { id: 'listarProdutos', name: 'Listar produtos', method: 'GET', path: '/produtos', deprecated: true, sunset: '2027-06-30', successor: 'https://catalogo.example/v1/produtos' },
        { id: 'rastrear', name: 'Rastrear', method: 'GET', path: '/pedidos/{id}/rastreio' }
      ])
    )
    put('api/connectors/nortelog.connector.vvpost.json', { id: 'nortelog', name: 'NorteLog', version: '1.0.0', config: { baseUrl: 'https://nortelog.example' }, endpoints: [{ id: 'cotar', name: 'Cotar', method: 'POST', path: '/cotacoes' }] })
    rmSync(join(repo, 'api/connectors/transnorte.connector.vvpost.json'))
  })

  afterAll(() => rmSync(repo, { recursive: true, force: true }))

  it('acha cada quebra e cada mudança comum', async () => {
    const { connectorsAtRef, connectorsOnDisk } = await import('@vvpost/core/docs/changes')
    const before = await connectorsAtRef(repo, join(repo, 'api'), 'v1.3.0')
    const changes = contractChanges(before, await connectorsOnDisk(join(repo, 'api')))
    const lines = changes.map((c) => `${c.breaking ? 'QUEBRA' : 'mudança'} ${c.connector} ${c.endpoint ?? '-'} ${c.detail.replace(/\{(\w+)\}/g, (_m, k: string) => String(c.vars?.[k]))}`)
    expect(lines).toEqual([
      'QUEBRA Loja API POST /pedidos passou a exigir autenticação',
      'QUEBRA Loja API POST /pedidos campo obrigatório novo no corpo: cep',
      'QUEBRA Loja API POST /pedidos o corpo não aceita mais: cupom',
      'QUEBRA Loja API GET /v2/pedidos/{id} era GET /pedidos/{id}',
      'QUEBRA Loja API GET /v2/pedidos/{id} na resposta 200, mudou o tipo de: total (number → string)',
      'mudança Loja API GET /v2/pedidos/{id} a resposta 200 traz também: moeda',
      'QUEBRA Loja API GET /v2/pedidos/{id} a resposta 404 não traz mais: erro',
      'mudança Loja API GET /v2/pedidos/{id} a resposta 404 traz também: type, title, status, detail, codigo',
      'QUEBRA Loja API GET /v2/pedidos/{id} a resposta 404 passou de application/json para application/problem+json',
      'mudança Loja API GET /produtos ficou obsoleto, sai do ar em 2027-06-30; migre para https://catalogo.example/v1/produtos',
      'mudança Loja API GET /pedidos/{id}/rastreio endpoint novo: Rastrear',
      'QUEBRA Loja API POST /pedidos/{id}/cancelar o endpoint saiu (Cancelar)',
      'mudança NorteLog - conector novo (1 endpoint(s))',
      'QUEBRA TransNorte - o conector saiu do catálogo (1 endpoint(s))'
    ])
  })

  it('no documento, as quebras numa tabela e o resto noutra; versão que não existe vira erro na linha', async () => {
    const dir = join(repo, 'api')
    const ws = await loadWorkspace(dir)
    const flows = await loadFlows(dir)
    const compose = (source: string) => composeDocumentation(ws, flows, { projectName: 'Loja', now: new Date('2026-12-03T12:00:00Z'), source, sourceFile: 'docs/projeto.md' })
    const { markdown, diagnostics } = await compose('# Versão 2.0.0\n\n{{> changes v1.3.0}}')
    expect(diagnostics).toEqual([])
    expect(markdown).toContain('Mudanças de contrato desde `v1.3.0`, tiradas do catálogo.')
    expect(markdown).toContain('**Quebras de contrato (9)**')
    expect(markdown).toContain('| Loja API | `GET /v2/pedidos/{id}` | a resposta 404 passou de application/json para application/problem+json |')
    expect(markdown).toContain('**Outras mudanças (5)**')
    const bad = await compose('{{> changes v9.9.9}}')
    expect(bad.diagnostics.map((d) => d.message)).toEqual(['a referência "v9.9.9" não existe no Git deste repositório'])
    const injected = await compose('{{> changes --output=/tmp/x}}')
    expect(injected.diagnostics[0]!.message).toContain('não é uma referência do Git')
  })
})
