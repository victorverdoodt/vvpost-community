import { describe, expect, it, vi } from 'vitest'
import type { CatalogConnector } from '@shared/ipc'
import { cleanEntries, isItem, type ContextMenuEntries, type ContextMenuItem } from '../src/renderer/src/design-system/navigation/menu-entries'
import { cellText, toTsv } from '../src/renderer/src/design-system/tables/ResultGrid'
import { databaseConnectors, databaseEngine, isQueryEndpoint, paramText, paramValue, queryId } from '../src/renderer/src/app/workspace/databases'
import { databaseConnector, databaseSlug } from '../src/renderer/src/app/workspace/new-database'
import { databaseMenu, queryMenu, sectionMenu, type ExplorerMenuDeps } from '../src/renderer/src/app/workspace/explorer-menus'
import { docKey, docTitle, OPEN_DOC } from '../src/renderer/src/app/workspace/docs'
import { directiveCompletions, directiveMenu } from '../src/renderer/src/modules/docs/directives'

type Endpoint = CatalogConnector['endpoints'][number]

const query = (id: string, sql = 'select 1'): Endpoint =>
  ({ id, name: id, method: 'GET', path: `/${id}`, headers: [], scenarios: [], plugin: { adapter: 'postgres', config: { sql } } }) as Endpoint
const connector = (over: Partial<CatalogConnector> = {}): CatalogConnector =>
  ({ id: 'db.loja', name: 'Loja', chain: ['db.loja'], file: 'connectors/loja.connector.vvpost.json', headers: [], endpoints: [], ...over }) as CatalogConnector

const deps = (): ExplorerMenuDeps => ({
  navigate: vi.fn(),
  openQuick: vi.fn(),
  copy: vi.fn(),
  reveal: vi.fn(),
  remove: vi.fn(),
  renameFile: vi.fn(),
  removeFile: vi.fn(),
  translateFile: vi.fn(),
  create: vi.fn()
})
const items = (entries: ContextMenuEntries) => cleanEntries(entries).filter(isItem)
const ids = (entries: ContextMenuEntries) => items(entries).map((i) => i.id)
const item = (entries: ContextMenuEntries, id: string) => items(entries).find((i) => i.id === id) as ContextMenuItem

describe('bancos de dados na interface', () => {
  it('reconhece o banco pelo esquema da baseUrl ou pelas consultas do driver', () => {
    expect(databaseEngine(connector({ baseUrl: 'postgres://{{DB_HOST}}:5432/loja' }))).toBe('postgres')
    expect(databaseEngine(connector({ baseUrl: 'POSTGRESQL://h/x' }))).toBe('postgres')
    expect(databaseEngine(connector({ baseUrl: '{{DB_URL}}', endpoints: [query('q')] }))).toBe('postgres')
    expect(databaseEngine(connector({ baseUrl: 'https://api.loja.com' }))).toBeUndefined()
    expect(isQueryEndpoint({ plugin: { adapter: 'grpc' } })).toBe(false)
    const list = [connector({ id: 'api', baseUrl: 'https://x' }), connector({ baseUrl: 'postgres://h/x' })]
    expect(databaseConnectors(list).map((c) => c.id)).toEqual(['db.loja'])
  })

  it('parâmetro vai como texto (o zero do CEP fica) e null sozinho é NULL', () => {
    expect(paramValue('01310100')).toBe('01310100')
    expect(paramValue(' null ')).toBeNull()
    expect(paramValue('{{CLIENTE}}')).toBe('{{CLIENTE}}')
    expect(paramText(42)).toBe('42')
    expect(paramText('pago')).toBe('pago')
    expect(paramText(null)).toBe('null')
  })

  it('id da consulta nova sai do nome, sem acento e sem repetir', () => {
    expect(queryId('Pedidos em aberto', [])).toBe('pedidosEmAberto')
    expect(queryId('Pedidos em aberto', ['pedidosEmAberto'])).toBe('pedidosEmAberto2')
    expect(queryId('Ações do mês', [])).toBe('acoesDoMes')
    expect(queryId('2024', [])).toBe('q2024')
    expect(queryId('!!!', [])).toBe('consulta')
  })

  it('conexão nova: id db.<nome>, usuário e senha em variáveis com o prefixo do banco', () => {
    expect(databaseSlug('Banco da Loja')).toBe('loja')
    expect(databaseSlug('Banco de dados')).toBe('app')
    const c = databaseConnector('Banco da Loja', 'postgres://{{LOJA_DB_HOST}}:5432/loja', ['db.loja'])
    expect(c.id).toBe('db.loja2')
    expect(c.config?.baseUrl).toBe('postgres://{{LOJA_DB_HOST}}:5432/loja')
    expect(c.config?.auth).toEqual({ type: 'basic', username: '{{LOJA2_DB_USER}}', password: '{{LOJA2_DB_PASSWORD}}' })
  })

  it('grade: NULL vazio na cópia, objeto em JSON e TSV sem quebrar a planilha', () => {
    expect(cellText(null)).toBe('')
    expect(cellText({ a: 1 })).toBe('{"a":1}')
    expect(toTsv([{ name: 'id' }, { name: 'obs' }], [{ id: 1, obs: 'linha\tcom\ntab' }, { id: 2, obs: null }])).toBe('id\tobs\n1\tlinha com tab\n2\t')
  })

  it('aba da consulta: a salva tem chave e título dela; a nova, uma aba nova', () => {
    const names = { connector: () => undefined, endpoint: (c: string, e: string) => (c === 'db.loja' && e === 'q' ? 'Pedidos' : undefined), scenario: () => undefined }
    expect(docKey({ kind: 'query', connectorId: 'db.loja', endpointId: 'q' })).toBe('doc:query:db.loja/q')
    expect(docKey({ kind: 'query', connectorId: null })).not.toBe(docKey({ kind: 'query', connectorId: null }))
    expect(docTitle({ kind: 'query', connectorId: 'db.loja', endpointId: 'q' }, names)).toBe('Pedidos')
    expect(docTitle({ kind: 'query', connectorId: 'db.loja' }, names)).toBe('Nova consulta')
  })

  it('menus: banco abre consulta nova e a conexão; consulta copia o nome do CLI e o SQL', () => {
    const opened: unknown[] = []
    const target = new EventTarget()
    target.addEventListener(OPEN_DOC, (e) => opened.push((e as CustomEvent).detail))
    vi.stubGlobal('window', target)
    try {
      const d = deps()
      const c = connector({ baseUrl: 'postgres://h/loja', endpoints: [query('porStatus', 'select * from pedidos where status = :s')] })
      const db = databaseMenu(c, d)
      expect(ids(db)).toEqual(['new-query', 'connection', 'copy-id', 'reveal', 'delete'])
      item(db, 'new-query').run!()
      item(db, 'connection').run!()
      expect(opened).toEqual([
        { kind: 'query', connectorId: 'db.loja' },
        { kind: 'connector', connectorId: 'db.loja' }
      ])

      const q = queryMenu(c, c.endpoints[0]!, d)
      expect(ids(q)).toEqual(['open', 'run', 'copy-name', 'copy-sql', 'delete'])
      item(q, 'open').run!()
      expect(opened.at(-1)).toEqual({ kind: 'query', connectorId: 'db.loja', endpointId: 'porStatus' })
      item(q, 'copy-name').run!()
      item(q, 'copy-sql').run!()
      expect(d.copy).toHaveBeenNthCalledWith(1, 'db.loja.porStatus', 'Nome copiado')
      expect(d.copy).toHaveBeenNthCalledWith(2, 'select * from pedidos where status = :s', 'SQL copiado')
      item(q, 'delete').run!()
      expect(d.remove).toHaveBeenCalledWith(expect.objectContaining({ ops: [{ op: 'deleteEndpoint', connectorId: 'db.loja', endpointId: 'porStatus' }] }))
      // Compartilhado é só leitura: nada de excluir.
      expect(ids(databaseMenu(connector({ shared: 'org' }), d))).not.toContain('delete')

      const section = sectionMenu('databases', { collapsed: false, toggle: vi.fn(), reload: vi.fn() }, d)
      item(section, 'new-query').run!()
      item(section, 'new-database').run!()
      expect(d.create).toHaveBeenNthCalledWith(1, 'query')
      expect(d.create).toHaveBeenNthCalledWith(2, 'database')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('{{> query}} no editor de documentos', () => {
  it('o editor sugere só as consultas de banco depois de {{> query', () => {
    const ctx = {
      connectors: [
        {
          id: 'db.loja',
          name: 'Banco da loja',
          endpoints: [
            { id: 'pedidosAbertos', name: 'Pedidos abertos', method: 'GET', path: '/p', scenarios: [], plugin: { adapter: 'postgres' } },
            { id: 'http', name: 'Um HTTP', method: 'GET', path: '/x', scenarios: [] }
          ]
        }
      ],
      markdownFiles: [],
      directives: [{ kind: 'query', usage: '{{> query <banco>/<consulta>}}', description: 'consulta' }]
    } as unknown as Parameters<typeof directiveCompletions>[1]
    expect(directiveCompletions('{{> que', ctx)?.items.find((i) => i.label === 'query')?.insert).toBe('query ')
    expect(directiveCompletions('{{> query db', ctx)?.items).toEqual([{ label: 'db.loja/pedidosAbertos', insert: 'db.loja/pedidosAbertos}}', detail: 'SQL · Pedidos abertos' }])
    expect(directiveCompletions('{{> schema d', ctx)?.items).toEqual([{ label: 'db.loja', insert: 'db.loja}}', detail: 'Banco da loja' }])
    const inserted: string[] = []
    const menu = directiveMenu(ctx, 'docs/x.md', (text) => inserted.push(text))
    const query = menu.find((m) => !!m && typeof m === 'object' && 'id' in m && m.id === 'query') as unknown as { items: { items: { run: () => void }[] }[] }
    query.items[0]!.items[0]!.run()
    const schema = menu.find((m) => !!m && typeof m === 'object' && 'id' in m && m.id === 'schema') as unknown as { items: { run: () => void }[] }
    schema.items[0]!.run()
    expect(inserted).toEqual(['{{> query db.loja/pedidosAbertos}}', '{{> schema db.loja}}'])
  })
})

describe('nó Consulta no Flow Studio', () => {
  it('a consulta salva arrastada vira Consulta pelo id; o botão cria uma com SQL no primeiro banco', async () => {
    const { newEndpointNode, newQueryNode } = await import('../src/renderer/src/modules/flow-studio/model')
    const flow = { id: 'flow.x', name: 'X', nodes: [] }
    expect(newEndpointNode(flow, { connector: 'db.loja', endpoint: 'pedidosAbertos' }, 'Pedidos abertos', { x: 0, y: 0 }, 'postgres')).toMatchObject({
      name: 'PedidosAbertos',
      type: 'plugin',
      plugin: { adapter: 'postgres', connector: 'db.loja', query: 'pedidosAbertos' }
    })
    expect(newEndpointNode(flow, { connector: 'api', endpoint: 'get' }, 'Buscar', { x: 0, y: 0 })).toMatchObject({ type: 'request' })
    expect(newQueryNode(flow, { id: 'db.loja' }, 'postgres', { x: 0, y: 0 })).toMatchObject({ name: 'Consulta1', type: 'plugin', plugin: { adapter: 'postgres', connector: 'db.loja', config: { sql: '' } } })
  })

  it('reconhece o nó de banco e a saída do driver para a grade', async () => {
    const { isQueryPlugin, queryData } = await import('../src/renderer/src/modules/flow-studio/QueryNode')
    expect(isQueryPlugin({ adapter: 'postgres', connector: 'db.loja' })).toBe(true)
    expect(isQueryPlugin({ adapter: 'graphql' })).toBe(false)
    expect(isQueryPlugin({ node: 'javascript.script' })).toBe(false)
    const data = { rows: [{ id: 1 }], fields: [{ name: 'id', type: 'int4' }], rowCount: 1, truncated: false }
    expect(queryData({ data })).toEqual(data)
    expect(queryData({ data: { id: 1 } })).toBeUndefined()
    expect(queryData(undefined)).toBeUndefined()
  })
})
