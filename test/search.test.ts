import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { mapUnits, pageUnits, searchUnits, searchWorkspace, tokens, workspaceUnits } from '@vvpost/core/search'
import { main } from '../src/main/cli/index'
import { createMcpServer } from '../src/main/mcp/server'

// A busca local (docs/mcp.md, "Buscar"): BM25 nas seções e no catálogo, sem modelo, com o mapa do grafo de citações.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

const loja = {
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'http://localhost:3000' },
  endpoints: [
    {
      id: 'criar-pedido',
      name: 'Criar pedido',
      method: 'POST',
      path: '/pedidos',
      description: 'Cria o pedido com os itens e o endereço de entrega.',
      bodySchema: { type: 'object', properties: { itens: { type: 'array' }, entrega: { $ref: 'schema:Endereco' } } }
    },
    { id: 'listar-produtos', name: 'Listar produtos', method: 'GET', path: '/produtos', deprecated: true, successor: 'catalogo' },
    { id: 'catalogo', name: 'Catálogo de produtos', method: 'GET', path: '/catalogo', description: 'Os produtos à venda, com preço e estoque.' }
  ]
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-search-'))
  dirs.push(dir)
  write(dir, {
    'connectors/loja.connector.vvpost.json': JSON.stringify(loja),
    'schemas/Endereco.schema.json': JSON.stringify({ type: 'object', properties: { cepEntrega: { type: 'string', description: 'CEP de entrega, só números' }, numero: { type: 'string' } } }),
    'docs/pedidos.md': [
      '# Pedidos',
      '',
      'Como a loja recebe e acompanha os pedidos.',
      '',
      '## Cancelamento',
      '',
      'Um pedido só pode ser cancelado antes do envio. O estorno volta no mesmo meio de pagamento.',
      '',
      '## Criar',
      '',
      '{{> endpoint loja/criar-pedido}}',
      '',
      '### Prazo de entrega',
      '',
      'O prazo conta em dias úteis a partir da confirmação do pagamento.'
    ].join('\n'),
    'docs/decisoes/0001-fila.md': ['---', 'id: adr-1', 'status: substituída', '---', '# 1. Fila no Redis', '', 'As notificações saem por uma fila no Redis.'].join('\n'),
    'docs/decisoes/0002-fila.md': ['---', 'id: adr-2', 'substitui: adr-1', '---', '# 2. Fila no Postgres', '', 'As notificações saem por uma fila no Postgres, com o LISTEN.'].join('\n'),
    'docs/export/site.md': '# Cópia exportada\n\nCancelamento de pedido.'
  })
  return dir
}

describe('termos', () => {
  it('sem acento, identificadores quebrados e o plural fora', () => {
    expect(tokens('Permissões dos pedidos')).toEqual(['permissao', 'pedido'])
    expect(tokens('cepEntrega')).toEqual(['cep', 'entrega', 'cepentrega'])
    expect(tokens('criar_pedido')).toEqual(['criar', 'pedido', 'criarpedido'])
    expect(tokens('Os papéis e os valores')).toEqual(['papel', 'valor'])
  })
})

describe('seções de uma página', () => {
  it('cada título vira uma unidade com a âncora, o caminho dos títulos e o texto só dela', () => {
    const units = pageUnits('docs/pedidos.md', '# Pedidos\n\nIntro.\n\n## Cancelamento\n\nTexto.\n\n### Estorno\n\nVolta.\n')
    expect(units.map((u) => [u.id, u.title, u.line])).toEqual([
      ['docs/pedidos.md#pedidos', 'Pedidos', 1],
      ['docs/pedidos.md#cancelamento', 'Pedidos › Cancelamento', 5],
      ['docs/pedidos.md#estorno', 'Pedidos › Cancelamento › Estorno', 9]
    ])
    expect(units[1]!.text.trim()).toBe('Texto.')
  })

  it('as diretivas, os links e as rotas citadas são as arestas do grafo', () => {
    const [u] = pageUnits('docs/a.md', '# A\n\n{{> endpoint loja/criar-pedido}} e [b](b.md#prazo), com `GET /produtos/{id}` e o `Endereco`.\n')
    expect(u!.refs).toEqual(expect.arrayContaining(['endpoint:loja/criar-pedido', 'section:docs/b.md#prazo', 'route:GET /produtos/{}', 'name:Endereco']))
  })
})

describe('busca', () => {
  it('o título vale mais que o corpo, e a seção vem com a linha que casa', async () => {
    const dir = workspace()
    const r = await searchWorkspace(dir, await loadWorkspace(dir), 'cancelar pedido estorno')
    expect(r.hits[0]).toMatchObject({ id: 'docs/pedidos.md#cancelamento', title: 'Pedidos › Cancelamento', line: 5 })
    expect(r.hits[0]!.snippet).toContain('estorno')
    // O que é exportado não entra: é cópia.
    expect(r.hits.some((h) => h.file.startsWith('docs/export/'))).toBe(false)
  })

  it('a rota exata acha o endpoint, e o campo do schema acha o schema', async () => {
    const dir = workspace()
    const ws = await loadWorkspace(dir)
    expect((await searchWorkspace(dir, ws, 'POST /pedidos')).hits[0]!.id).toBe('endpoint:loja/criar-pedido')
    expect((await searchWorkspace(dir, ws, 'cepEntrega')).hits[0]!.id).toBe('schema:Endereco')
  })

  it('o substituído nunca vem sozinho: desce, traz supersededBy e o sucessor logo depois', async () => {
    const dir = workspace()
    const ws = await loadWorkspace(dir)
    const fila = await searchWorkspace(dir, ws, 'fila Redis notificações')
    const old = fila.hits.findIndex((h) => h.id === 'docs/decisoes/0001-fila.md#1-fila-no-redis')
    expect(fila.hits[old]).toMatchObject({ supersededBy: 'docs/decisoes/0002-fila.md#2-fila-no-postgres' })
    expect(fila.hits.findIndex((h) => h.id === 'docs/decisoes/0002-fila.md#2-fila-no-postgres')).toBeLessThan(old + 2)
    const produtos = await searchWorkspace(dir, ws, 'listar produtos')
    const at = produtos.hits.findIndex((h) => h.id === 'endpoint:loja/listar-produtos')
    expect(produtos.hits[at]).toMatchObject({ supersededBy: 'endpoint:loja/catalogo' })
    expect(produtos.hits.slice(0, at + 2).map((h) => h.id)).toContain('endpoint:loja/catalogo')
  })

  it('related: o que o grafo liga aos resultados sem ter os termos (o schema do endpoint, a página que o cita)', async () => {
    const dir = workspace()
    const r = await searchWorkspace(dir, await loadWorkspace(dir), 'itens do pedido', { kinds: ['endpoint'], limit: 1 })
    expect(r.hits.map((h) => h.id)).toEqual(['endpoint:loja/criar-pedido'])
    expect(r.related.map((x) => x.id)).toEqual(expect.arrayContaining(['schema:Endereco', 'docs/pedidos.md#criar']))
  })

  it('a página que mudou no disco é relida na busca seguinte, as outras não', async () => {
    const dir = workspace()
    const ws = await loadWorkspace(dir)
    expect((await searchWorkspace(dir, ws, 'devolução')).hits).toEqual([])
    write(dir, { 'docs/pedidos.md': '# Pedidos\n\n## Devolução\n\nSete dias para devolver.\n' })
    utimesSync(join(dir, 'docs/pedidos.md'), new Date(), new Date(Date.now() + 5000))
    expect((await searchWorkspace(dir, ws, 'devolução')).hits[0]!.id).toBe('docs/pedidos.md#devolução')
  })

  it('o mapa em volta de um objeto, até o orçamento', async () => {
    const dir = workspace()
    const units = await workspaceUnits(dir, await loadWorkspace(dir))
    const map = mapUnits(units, ['endpoint:loja/criar-pedido', 'nada'], 3000)
    expect(map.unknown).toEqual(['nada'])
    expect(map.map.map((m) => m.id)).toEqual(expect.arrayContaining(['schema:Endereco', 'docs/pedidos.md#criar', 'connector:loja']))
    expect(mapUnits(units, ['POST /pedidos'], 60).map).toHaveLength(1)
  })

  it('sem nada em comum, nada volta', async () => {
    const dir = workspace()
    expect(searchUnits(await workspaceUnits(dir, await loadWorkspace(dir)), 'kubernetes helm').hits).toEqual([])
  })
})

describe('fatos do código', () => {
  it('a tabela da migration e o job entram, ligados à seção que os descreve', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'vvpost-search-code-'))
    dirs.push(repo)
    write(repo, {
      'src/db/migrations/0001_criar_pedidos.sql': 'CREATE TABLE pedidos (id text primary key, status text);\n',
      'api/connectors/loja.connector.vvpost.json': JSON.stringify(loja),
      'api/docs/dados.md': '# Dados\n\n## pedidos\n\nUm pedido por linha, com o status.\n\n## Outra\n\nNada.\n'
    })
    execFileSync('git', ['init', '-q'], { cwd: repo })
    const dir = join(repo, 'api')
    const ws = await loadWorkspace(dir)
    const r = await searchWorkspace(dir, ws, 'pedidos', { kinds: ['fact'] })
    expect(r.hits[0]).toMatchObject({ id: 'table:pedidos', kind: 'fact', file: 'src/db/migrations/0001_criar_pedidos.sql', line: 1 })
    expect(r.hits[0]!.snippet).toContain('src/db/migrations/0001_criar_pedidos.sql:1')
    const units = await workspaceUnits(dir, ws)
    expect(mapUnits(units, ['table:pedidos']).map.map((m) => m.id)).toContain('docs/dados.md#pedidos')
    // Sem o código: só a documentação e o catálogo.
    expect((await workspaceUnits(dir, ws, [], { code: false })).some((u) => u.kind === 'fact')).toBe(false)
  })
})

describe('pelo MCP e pelo CLI', () => {
  const call = async (dir: string, name: string, args: Record<string, unknown>) => {
    const server = createMcpServer({ workspaceDir: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as { result: { isError: boolean; content: { text: string }[] } }
    return { isError: r.result.isError, body: JSON.parse(r.result.content[0]!.text) }
  }

  it('search_docs devolve id, título e a linha; get_source page lê só a seção, com a versão', async () => {
    const dir = workspace()
    const found = await call(dir, 'search_docs', { query: 'prazo de entrega em dias úteis' })
    expect(found.body.hits[0]).toMatchObject({ id: 'docs/pedidos.md#prazo-de-entrega', title: 'Pedidos › Criar › Prazo de entrega' })
    const read = await call(dir, 'get_source', { kind: 'page', id: found.body.hits[0].id })
    expect(read.body).toMatchObject({ file: 'docs/pedidos.md', section: 'prazo-de-entrega', line: 13 })
    expect(read.body.markdown).toBe('### Prazo de entrega\n\nO prazo conta em dias úteis a partir da confirmação do pagamento.')
    expect(read.body.version).toMatch(/\w/)
    const whole = await call(dir, 'get_source', { kind: 'page', id: 'docs/pedidos.md#criar' })
    expect(whole.body.markdown).toContain('### Prazo de entrega')
    const missing = await call(dir, 'get_source', { kind: 'page', id: 'docs/pedidos.md#nada' })
    expect(missing.isError).toBe(true)
    expect(missing.body.sections).toContain('cancelamento')
    expect((await call(dir, 'get_source', { kind: 'page', id: '../fora.md' })).isError).toBe(true)
  })

  it('search_docs com focus devolve o mapa; sem query nem focus, erro', async () => {
    const dir = workspace()
    const map = await call(dir, 'search_docs', { focus: ['endpoint:loja/criar-pedido'] })
    expect(map.body.map.map((m: { id: string }) => m.id)).toContain('schema:Endereco')
    expect((await call(dir, 'search_docs', {})).isError).toBe(true)
  })

  it('vvpost search mostra os resultados com a linha; --json - em JSON', async () => {
    const dir = workspace()
    let out = ''
    const io = { cwd: dir, env: {}, stdout: (s: string) => (out += s), stderr: () => {} } as never
    expect(await main(['search', 'cancelamento', '--workspace', dir], io)).toBe(0)
    expect(out).toContain('1. docs/pedidos.md#cancelamento:5  Pedidos › Cancelamento')
    out = ''
    expect(await main(['search', 'kubernetes', '--workspace', dir, '--json', '-'], io)).toBe(1)
    expect(JSON.parse(out).hits).toEqual([])
  })

  it('vvpost search --index monta o índice e diz o andamento em JSON (o app mostra na barra de status)', async () => {
    const dir = workspace()
    let out = ''
    const env = { VVPOST_SEMANTIC_DIR: join(dir, '.sem-ausente') }
    const io = { cwd: dir, env, stdout: (s: string) => (out += s), stderr: () => {} } as never
    expect(await main(['search', '--index', '--workspace', dir, '--json', '-'], io)).toBe(0)
    const steps = out.trim().split('\n').map((l) => JSON.parse(l) as { phase: string; units?: number; semantic?: boolean })
    expect(steps.map((p) => p.phase)).toEqual(['reading', 'ready'])
    expect(steps[1]!.semantic).toBe(false)
    expect(steps[1]!.units).toBeGreaterThan(0)
  })
})
