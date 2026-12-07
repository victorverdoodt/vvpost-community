import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation, generateDocumentation } from '@vvpost/core/docs'
import { loadFlows } from '@vvpost/core/flows/workspace'
import type { FlowCatalog } from '@shared/ipc'

describe('{{> query}}: a consulta salva de um banco na documentação', () => {
  let dir: string
  let ws: LoadedWorkspace
  let flows: FlowCatalog
  const put = (path: string, data: unknown) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const compose = (source: string, language?: string) =>
    composeDocumentation(ws, flows, { projectName: 'Loja', now: new Date('2026-12-04T12:00:00Z'), source, ...(language && { config: { language } }) })

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'vvpost-docs-db-'))
    put('connectors/db.connector.vvpost.json', {
      id: 'db.loja',
      name: 'Banco da loja',
      version: '1.0.0',
      config: { baseUrl: 'postgres://{{DB_HOST}}:5432/loja', auth: { type: 'basic', username: 'app', password: '{{DB_PASSWORD}}' } },
      endpoints: [
        {
          id: 'pedidosAbertos',
          name: 'Pedidos abertos',
          description: 'Os pedidos que ainda não saíram.',
          method: 'GET',
          path: '/pedidos-abertos',
          plugin: { adapter: 'postgres', config: { sql: 'select id, total\nfrom pedidos\nwhere status = :status and loja = {{LOJA_ID}}', params: { status: 'aberto', limite: null } } }
        },
        { id: 'fecharPedido', name: 'Fechar pedido', method: 'POST', path: '/fechar', plugin: { adapter: 'postgres', config: { sql: 'update pedidos set status = :s where id = :id' } } },
        { id: 'http', name: 'Um HTTP', method: 'GET', path: '/x' }
      ]
    })
    ws = await loadWorkspace(dir)
    flows = await loadFlows(dir)
  })

  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('mostra o SQL salvo, os parâmetros, as variáveis e que só lê', async () => {
    const r = await compose('# Loja\n\n{{> query db.loja/pedidosAbertos}}\n')
    expect(r.diagnostics).toEqual([])
    const md = r.markdown
    expect(md).toContain('## SQL · Pedidos abertos')
    expect(md).toContain('Os pedidos que ainda não saíram.')
    expect(md).toContain('Banco: **Banco da loja** (postgres) · Consulta: `db.loja/pedidosAbertos` · só lê')
    expect(md).toContain('```sql\nselect id, total\nfrom pedidos\nwhere status = :status and loja = {{LOJA_ID}}\n```')
    expect(md).toContain('| `:status` | `aberto` |')
    expect(md).toContain('| `:limite` | `NULL` |')
    expect(md).toContain('`{{LOJA_ID}}`')
  })

  it('a que escreve diz o comando; em inglês, os rótulos em inglês', async () => {
    const r = await compose('{{> query db.loja/fecharPedido}}\n', 'en')
    expect(r.diagnostics).toEqual([])
    expect(r.markdown).toContain('Database: **Banco da loja** (postgres) · Query: `db.loja/fecharPedido` · writes to the database (UPDATE)')
  })

  it('consulta que não existe, endpoint HTTP e argumento errado viram erro na linha', async () => {
    const r = await compose('{{> query db.loja/nada}}\n{{> query db.loja/http}}\n{{> query db.loja}}\n{{> query outro/x}}\n')
    expect(r.diagnostics.map((d) => [d.line, d.severity, d.message])).toEqual([
      [1, 'error', 'consulta "db.loja/nada" não existe no workspace'],
      [2, 'error', '"db.loja/http" não é uma consulta de banco; para um endpoint HTTP use {{> endpoint db.loja/http}}'],
      [3, 'error', 'use {{> query <banco>/<consulta>}}'],
      [4, 'error', 'conector "outro" não existe no workspace']
    ])
  })

  it('o modelo marca a consulta de banco (o Testar abre o editor de consultas)', async () => {
    const { document: doc } = await generateDocumentation(ws, flows, { kind: 'project' }, { projectName: 'Loja', now: new Date('2026-12-04T12:00:00Z') })
    const endpoints = doc.connectors[0]!.endpoints
    expect(endpoints.find((e) => e.id === 'pedidosAbertos')?.database).toBe('postgres')
    expect(endpoints.find((e) => e.id === 'http')?.database).toBeUndefined()
  })
  it('{{> schema}}: o diagrama do banco, um esquema e uma tabela com as vizinhas', async () => {
    const before = await compose('{{> schema db.loja}}\n')
    expect(before.diagnostics[0]?.message).toContain('"db.loja" ainda não tem o schema guardado (databases/db.loja.schema.json): rode vvpost db schema db.loja')
    put('databases/db.loja.schema.json', {
      connectorId: 'db.loja',
      engine: 'postgres',
      environmentId: 'dev',
      readAt: '2026-12-03T10:00:00.000Z',
      tables: [
        { schema: 'public', name: 'clientes', kind: 'table', comment: 'Quem compra', primaryKey: ['id'], unique: [['email']], columns: [
          { name: 'id', type: 'integer', nullable: false },
          { name: 'email', type: 'character varying(120)', nullable: true, comment: 'Para o recibo', pii: 'email' }
        ] },
        { schema: 'public', name: 'pedidos', kind: 'table', primaryKey: ['id'], foreignKeys: [{ name: 'fk', columns: ['cliente_id'], references: { schema: 'public', table: 'clientes', columns: ['id'] } }], columns: [
          { name: 'id', type: 'bigint', nullable: false, default: "nextval('pedidos_id_seq'::regclass)" },
          { name: 'cliente_id', type: 'integer', nullable: false }
        ] },
        { schema: 'public', name: 'estoque', kind: 'table', columns: [{ name: 'sku', type: 'text', nullable: false }] },
        { schema: 'relatorios', name: 'vendas', kind: 'view', columns: [{ name: 'total', type: 'numeric', nullable: true }] }
      ]
    })
    const all = await compose('# Banco\n\n{{> schema db.loja}}\n')
    expect(all.diagnostics).toEqual([])
    expect(all.markdown).toContain('Snapshot do banco `db.loja`, lido em 2026-12-03 (ambiente `dev`): a estrutura real do banco, não o código.')
    expect(all.markdown).toContain('```mermaid\nerDiagram\n  public_clientes["public.clientes"] {\n    integer id PK\n    varchar(120) email\n  }')
    expect(all.markdown).toContain('public_clientes ||--o{ public_pedidos : "cliente_id"')
    expect(all.markdown).toContain('| `relatorios.vendas` | visão | 1 |  |')
    expect(all.markdown).toContain('| `public.clientes` | tabela | 2 | Quem compra |')

    const onlyReports = await compose('{{> schema db.loja/relatorios}}\n')
    expect(onlyReports.markdown).toContain('relatorios_vendas')
    expect(onlyReports.markdown).not.toContain('public_clientes')

    const table = await compose('# Banco\n\n{{> schema db.loja/pedidos}}\n')
    expect(table.diagnostics).toEqual([])
    expect(table.markdown).toContain('## Tabela public.pedidos')
    expect(table.markdown).toContain("| `id` | `bigint` | não | PK | `nextval('pedidos_id_seq'::regclass)` |  |")
    expect(table.markdown).toContain('| `cliente_id` | `integer` | não | FK → `public.clientes.id` |  |  |')
    // As vizinhas entram no diagrama só com a chave; a tabela sem ligação fica de fora.
    expect(table.markdown).toContain('public_clientes["public.clientes"] {\n    integer id PK\n  }')
    expect(table.markdown).not.toContain('public_estoque')

    const en = await compose('{{> schema db.loja/public.clientes}}\n', 'en')
    expect(en.markdown).toContain('Table public.clientes')
    expect(en.markdown).toContain('| `email` | `character varying(120)` | yes | UK |  | Para o recibo · personal data (email), masked in results |')

    const wrong = await compose('{{> schema db.loja/nada}}\n{{> schema outro}}\n{{> schema db.loja/}}\n')
    expect(wrong.diagnostics.map((d) => d.message)).toEqual([
      'tabela "nada" não está no schema de "db.loja" (atualize com vvpost db schema db.loja)',
      'conector "outro" não existe no workspace',
      'use {{> schema <banco>[/<tabela>]}}'
    ])
  })
})
