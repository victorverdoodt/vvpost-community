import { describe, expect, it, vi } from 'vitest'
import type { CatalogConnector } from '@shared/ipc'
import { cleanEntries, isItem, type ContextMenuEntries, type ContextMenuItem } from '../src/renderer/src/design-system/navigation/menu-entries'
import { cellText, toTsv } from '../src/renderer/src/design-system/tables/ResultGrid'
import { databaseConnectors, databaseEngine, isQueryEndpoint, paramText, paramValue, queryFolderOf, queryId, queryTree, splitQueryName } from '../src/renderer/src/app/workspace/databases'
import { databaseConnector, databaseFile, databaseSlug } from '../src/renderer/src/app/workspace/new-database'
import { databaseMenu, queryFolderMenu, queryMenu, sectionMenu, type ExplorerMenuDeps } from '../src/renderer/src/app/workspace/explorer-menus'
import { docKey, docTitle, OPEN_DOC, RUN_QUERY, takeRun } from '../src/renderer/src/app/workspace/docs'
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

  it('id da consulta nova sai do nome no padrão dos .sql: minúsculas, sem acento, com hífen e sem repetir', () => {
    expect(queryId('Pedidos em aberto', [])).toBe('pedidos-em-aberto')
    expect(queryId('Pedidos em aberto', ['pedidos-em-aberto'])).toBe('pedidos-em-aberto-2')
    expect(queryId('Ações do mês', [])).toBe('acoes-do-mes')
    expect(queryId('2024', [])).toBe('2024')
    expect(queryId('!!!', [])).toBe('consulta')
  })

  it('consultas .sql em pastas: a árvore do explorador e o pasta/Nome do salvar', () => {
    const sqlQuery = (id: string, sqlFile?: string) => ({ ...query(id), ...(sqlFile && { sqlFile }) })
    const list = [
      sqlQuery('pedidos', 'databases/db.loja/pedidos.sql'),
      sqlQuery('vendas', 'databases/db.loja/relatorios/mensal/vendas.sql'),
      sqlQuery('legado'),
      sqlQuery('estoque', 'databases/db.loja/almoxarifado/estoque.sql')
    ]
    expect(queryFolderOf('db.loja', list[1]!)).toBe('relatorios/mensal/')
    expect(queryFolderOf('db.loja', list[2]!)).toBe('')
    const tree = queryTree('db.loja', list)
    expect(tree.queries.map((q) => q.id)).toEqual(['pedidos', 'legado'])
    expect(tree.folders.map((f) => f.path)).toEqual(['almoxarifado/', 'relatorios/'])
    expect(tree.folders[1]!.folders[0]).toMatchObject({ path: 'relatorios/mensal/', name: 'mensal', queries: [{ id: 'vendas' }] })
    expect(splitQueryName('relatorios / Vendas do mês')).toEqual({ folder: 'relatorios/', name: 'Vendas do mês' })
    expect(splitQueryName('Vendas', 'relatorios/')).toEqual({ folder: 'relatorios/', name: 'Vendas' })
    expect(databaseFile('db.loja')).toBe('databases/db.loja/db.loja.connector.vvpost.json')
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
      expect(ids(q)).toEqual(['open', 'run-query', 'run', 'copy-name', 'copy-sql', 'delete'])
      item(q, 'open').run!()
      expect(opened.at(-1)).toEqual({ kind: 'query', connectorId: 'db.loja', endpointId: 'porStatus' })
      item(q, 'copy-name').run!()
      item(q, 'copy-sql').run!()
      expect(d.copy).toHaveBeenNthCalledWith(1, 'db.loja.porStatus', 'Nome copiado')
      expect(d.copy).toHaveBeenNthCalledWith(2, 'select * from pedidos where status = :s', 'SQL copiado')
      item(q, 'delete').run!()
      expect(d.remove).toHaveBeenCalledWith(expect.objectContaining({ ops: [{ op: 'deleteEndpoint', connectorId: 'db.loja', endpointId: 'porStatus' }] }))
      // Executar abre a consulta e roda assim que o editor carregar (takeRun).
      item(q, 'run-query').run!()
      expect(opened.at(-1)).toEqual({ kind: 'query', connectorId: 'db.loja', endpointId: 'porStatus', run: true })
      expect(takeRun('db.loja', 'porStatus')).toBe(true)
      expect(takeRun('db.loja', 'porStatus')).toBe(false)
      expect(RUN_QUERY).toBe('vvpost:run-query')
      // A consulta .sql mostra o arquivo e diz que é ele que sai.
      const file = { ...query('vendas'), sqlFile: 'databases/db.loja/relatorios/vendas.sql' }
      const fq = queryMenu(c, file, d)
      expect(ids(fq)).toEqual(['open', 'run-query', 'run', 'copy-name', 'copy-sql', 'reveal', 'delete'])
      item(fq, 'delete').run!()
      expect(d.remove).toHaveBeenLastCalledWith(expect.objectContaining({ message: expect.stringContaining('databases/db.loja/relatorios/vendas.sql') }))
      const folder = queryFolderMenu(c, 'relatorios/', d)
      item(folder, 'new-query').run!()
      expect(opened.at(-1)).toEqual({ kind: 'query', connectorId: 'db.loja', folder: 'relatorios/' })
      item(folder, 'copy-path').run!()
      expect(d.copy).toHaveBeenLastCalledWith('databases/db.loja/relatorios/', 'Caminho copiado')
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
