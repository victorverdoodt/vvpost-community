import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation, DOC_DIRECTIVES, generateDocumentation } from '@vvpost/core/docs'
import { loadFlows } from '@vvpost/core/flows/workspace'
import type { FlowCatalog } from '@shared/ipc'
import { directiveCompletions, directiveMenu } from '../src/renderer/src/modules/docs/directives'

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
      directives: [...DOC_DIRECTIVES]
    } as unknown as Parameters<typeof directiveCompletions>[1]
    expect(directiveCompletions('{{> que', ctx)?.items.find((i) => i.label === 'query')?.insert).toBe('query ')
    expect(directiveCompletions('{{> query db', ctx)?.items).toEqual([{ label: 'db.loja/pedidosAbertos', insert: 'db.loja/pedidosAbertos}}', detail: 'SQL · Pedidos abertos' }])
    const inserted: string[] = []
    const menu = directiveMenu(ctx, 'docs/x.md', (text) => inserted.push(text))
    const query = menu.find((m) => m && 'id' in m && m.id === 'query') as { items: { items: { run: () => void }[] }[] }
    query.items[0]!.items[0]!.run()
    expect(inserted).toEqual(['{{> query db.loja/pedidosAbertos}}'])
  })
})
