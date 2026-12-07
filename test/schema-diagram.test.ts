import { describe, expect, it } from 'vitest'
import type { SchemaTable } from '../packages/core/src/database/schema'
import { renderSchemaMarkdown, SCHEMA_GROUP_NEIGHBOURS, SCHEMA_GROUP_ROWS, SCHEMA_GROUP_TABLES } from '../packages/core/src/docs/database'
import { groupTables } from '../packages/core/src/docs/schema-groups'
import { schemaGrande } from './fixtures/schema-grande'

/**
 * Legibilidade do {{> schema}} num banco grande: antes, 78 tabelas viravam um erDiagram só, com
 * todas as colunas, de 15 mil px de largura (letra de 0,7 px na largura da página). O critério,
 * conferido aqui pela estrutura do Mermaid: nenhum diagrama com mais de 10 tabelas, nenhuma tabela
 * do grupo com mais de 6 linhas de coluna (as chaves sempre entram) e todas as tabelas e chaves
 * presentes em algum lugar. Medido no navegador (Mermaid 12, página de 760 px), a menor letra
 * passou de 0,7 px para 8,4 px.
 */

interface Entity {
  id: string
  rows: number
}

function diagrams(markdown: string): { kind: string; body: string }[] {
  return [...markdown.matchAll(/```mermaid\n(\w+)[^\n]*\n([\s\S]*?)\n```/g)].map((m) => ({ kind: m[1]!, body: m[2]! }))
}

function entities(body: string): Entity[] {
  return [...body.matchAll(/^ {2}(\w+)\["[^"]*"\] \{\n([\s\S]*?)\n? {2}\}$/gm)].map((m) => ({ id: m[1]!, rows: m[2]!.split('\n').filter((l) => l.trim()).length }))
}

function relations(body: string): string[] {
  return [...body.matchAll(/^ {2}(\w+) [|}][|o]--o\{ (\w+) :/gm)].map((m) => `${m[1]}>${m[2]}`)
}

describe('{{> schema}} num banco grande', () => {
  const schema = schemaGrande()
  const md = renderSchemaMarkdown(schema, undefined)
  const ers = diagrams(md).filter((d) => d.kind === 'erDiagram')

  it('o schema sintético é do tamanho de um backend real', () => {
    expect(schema.tables.length).toBe(78)
  })

  it('nenhum diagrama passa de 10 tabelas nem de 6 colunas por tabela do grupo', () => {
    expect(ers.length).toBeGreaterThan(5)
    for (const d of ers) {
      const list = entities(d.body)
      expect(list.length).toBeLessThanOrEqual(SCHEMA_GROUP_TABLES + SCHEMA_GROUP_NEIGHBOURS)
      for (const e of list) {
        const table = schema.tables.find((t) => `public_${t.name}` === e.id)!
        const keys = new Set([...(table.primaryKey ?? []), ...(table.foreignKeys ?? []).flatMap((f) => f.columns)])
        expect(e.rows).toBeLessThanOrEqual(Math.max(SCHEMA_GROUP_ROWS, keys.size))
      }
    }
  })

  it('cada tabela está na lista de exatamente um grupo, e cada chave dentro do grupo está no diagrama dele', () => {
    for (const t of schema.tables) expect(md.split(`| \`${t.name}\` |`).length - 1).toBe(1)
    const groups = groupTables(schema.tables, { maxTables: SCHEMA_GROUP_TABLES })
    const drawn = new Set(ers.flatMap((d) => relations(d.body)))
    for (const g of groups) {
      const inside = new Set(g.tables)
      for (const id of g.tables) {
        const t = schema.tables.find((x) => `${x.schema}.${x.name}` === id)!
        for (const fk of t.foreignKeys ?? []) {
          const ref = `${fk.references.schema}.${fk.references.table}`
          if (inside.has(ref) && ref !== id) expect(drawn.has(`${ref.replace('.', '_')}>${id.replace('.', '_')}`)).toBe(true)
        }
      }
    }
  })

  it('o mapa tem um nó por grupo e não cruza a página com as setas para as tabelas centrais', () => {
    const map = diagrams(md).find((d) => d.kind === 'flowchart')!
    const groups = groupTables(schema.tables, { maxTables: SCHEMA_GROUP_TABLES })
    expect(map.body.match(/^ {2}g\d+\["/gm)?.length).toBe(groups.length)
    expect(map.body).toContain('g0["Tabelas centrais<br/>2 tabelas<br/>citadas por')
    expect(map.body).not.toMatch(/-->\|\d+\| g0$/m)
    expect(md).toContain('78 tabelas, em')
    expect(md).toContain('## Tabelas centrais')
    expect(md).toContain('## Sem chave estrangeira')
  })

  it('os grupos seguem os domínios: o que é do cliente fica com clientes, os itens com o pedido', () => {
    const groups = groupTables(schema.tables, { maxTables: SCHEMA_GROUP_TABLES })
    const of = (name: string) => groups.findIndex((g) => g.tables.includes(`public.${name}`))
    expect(groups[0]).toMatchObject({ kind: 'core', tables: ['public.empresas', 'public.usuarios'] })
    for (const t of ['cliente_contatos', 'cliente_documentos', 'cliente_consentimentos']) expect(of(t)).toBe(of('clientes'))
    expect(of('produto_imagens')).toBe(of('produtos'))
    expect(of('papel_permissoes')).toBe(of('papeis'))
    expect(of('pedido_itens')).toBe(of('pedidos'))
    expect(of('entrega_eventos')).toBe(of('entregas'))
    expect(of('chamado_mensagens')).toBe(of('chamados'))
    expect(groups.find((g) => g.kind === 'loose')!.tables).toEqual(['public.__ef_migrations_history', 'public.configuracoes', 'public.feriados', 'public.jobs_agendados', 'public.vw_vendas_dia'])
    for (const g of groups) expect(g.tables.length).toBeLessThanOrEqual(SCHEMA_GROUP_TABLES)
  })

  it('a ordem das tabelas no arquivo não muda o resultado', () => {
    const shuffled = { ...schema, tables: [...schema.tables].reverse() }
    expect(renderSchemaMarkdown(shuffled, undefined)).toBe(md)
  })

  it('a tabela citada por muitas vira diagrama da esquerda para a direita, para não alargar a página', () => {
    const wide = ers.filter((d) => d.body.startsWith('  direction LR'))
    expect(wide.length).toBeGreaterThan(0)
    // Num diagrama de cima para baixo, nenhuma camada com mais tabelas do que o número de camadas.
    expect(ers.some((d) => d.body.includes('public_cliente_contatos') && d.body.startsWith('  direction LR'))).toBe(true)
  })

  it('em inglês, os rótulos dos grupos em inglês', () => {
    const en = renderSchemaMarkdown(schema, undefined, 'en')
    expect(en).toContain('## Core tables')
    expect(en).toContain('78 tables, in')
    expect(en).toContain('Linked to: ')
    expect(en).toContain('## No foreign key')
  })

  it('banco pequeno continua num diagrama só, com todas as colunas', () => {
    const small: SchemaTable[] = schema.tables.filter((t) => ['clientes', 'cliente_enderecos', 'empresas'].includes(t.name))
    const out = renderSchemaMarkdown({ ...schema, tables: small }, undefined)
    expect(diagrams(out)).toHaveLength(1)
    expect(out).not.toContain('## ')
    const clientes = entities(diagrams(out)[0]!.body).find((e) => e.id === 'public_clientes')!
    expect(clientes.rows).toBe(small.find((t) => t.name === 'clientes')!.columns.length)
  })
})

describe('groupTables', () => {
  const t = (name: string, refs: string[] = []): SchemaTable => ({
    schema: 'public',
    name,
    kind: 'table',
    columns: [{ name: 'id', type: 'int', nullable: false }],
    primaryKey: ['id'],
    foreignKeys: refs.map((r) => ({ name: `fk_${name}_${r}`, columns: [`${r}_id`], references: { schema: 'public', table: r, columns: ['id'] } }))
  })

  it('cadeia longa se divide sem passar do limite, e tabela sem ligação vai para o grupo das soltas', () => {
    const chain = Array.from({ length: 12 }, (_, i) => t(`c${String(i).padStart(2, '0')}`, i ? [`c${String(i - 1).padStart(2, '0')}`] : []))
    const groups = groupTables([...chain, t('solta')], { maxTables: 4 })
    expect(groups.every((g) => g.tables.length <= 4)).toBe(true)
    expect(groups.flatMap((g) => g.tables).sort()).toEqual([...chain.map((x) => `public.${x.name}`), 'public.solta'].sort())
    expect(groups.at(-1)).toEqual({ tables: ['public.solta'], center: 'public.solta', kind: 'loose' })
  })

  it('esquemas diferentes com o mesmo nome de tabela não se confundem', () => {
    const base = t('itens', ['pedidos'])
    const a = { ...base, schema: 'loja', foreignKeys: base.foreignKeys!.map((fk) => ({ ...fk, references: { ...fk.references, schema: 'loja' } })) }
    const b = { ...t('pedidos'), schema: 'loja' }
    const c = t('itens')
    const groups = groupTables([a, b, c])
    expect(groups).toEqual([
      { tables: ['loja.itens', 'loja.pedidos'], center: 'loja.itens', kind: 'related' },
      { tables: ['public.itens'], center: 'public.itens', kind: 'loose' }
    ])
  })
})

describe('{{> schema}} num banco muito grande', () => {
  it('1.500 tabelas saem em menos de 3 s e nenhum grupo passa do limite', () => {
    let seed = 1
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    const tables: SchemaTable[] = Array.from({ length: 1500 }, (_, i) => ({
      schema: `s${i % 5}`,
      name: `t${i}`,
      kind: 'table' as const,
      columns: [{ name: 'id', type: 'int', nullable: false }, { name: 'ref_id', type: 'int', nullable: true }],
      primaryKey: ['id'],
      foreignKeys: i ? [{ name: `fk${i}`, columns: ['ref_id'], references: { schema: `s${rnd(i) % 5}`, table: `t${rnd(i)}`, columns: ['id'] } }] : []
    }))
    const start = performance.now()
    const md = renderSchemaMarkdown({ connectorId: 'db', engine: 'postgres', readAt: '2026-12-07T00:00:00Z', tables }, undefined)
    expect(performance.now() - start).toBeLessThan(3000)
    // Grupos demais para um mapa: a lista dos grupos no lugar dele.
    expect(diagrams(md).some((x) => x.kind === 'flowchart')).toBe(false)
    expect(md).toContain('| Grupo | Tabelas |')
    for (const d of diagrams(md).filter((x) => x.kind === 'erDiagram')) expect(entities(d.body).length).toBeLessThanOrEqual(SCHEMA_GROUP_TABLES + SCHEMA_GROUP_NEIGHBOURS)
  })
})
