import { resolveConnector } from '../connectors/resolve'
import type { LoadedWorkspace } from '../connectors/workspace'
import { officialDriver } from '../database/drivers'
import { checkSql, compileSqlTemplates, sqlDialect } from '../database/sql'
import { databaseScheme } from '../database/url'
import type { DatabaseSchema, SchemaForeignKey, SchemaTable } from '../database/schema'
import { docText, type DocText } from './output-text'
import { groupTables, tableId, tableLinks, type SchemaGroup } from './schema-groups'

/**
 * Bancos de dados na documentação: `{{> query <banco>/<consulta>}}` cita uma consulta salva (o SQL
 * como está no arquivo, os parâmetros com o valor salvo, as variáveis do ambiente e se lê ou
 * escreve). O título é `SQL · <nome>`, e a tela da documentação põe o "Testar" ao lado dele.
 */

/** Consulta que não existe ou não é de banco: vira o diagnóstico da linha da diretiva. */
export class QueryDocError extends Error {}

/** O título da consulta no documento (a tela casa o "Testar" por ele). */
export function queryHeading(name: string): string {
  return `SQL · ${name}`
}

export function renderQueryMarkdown(ws: LoadedWorkspace, arg: string, lang?: string): string {
  const T = docText(lang)
  const at = arg.lastIndexOf('/')
  const connectorId = arg.slice(0, at).trim()
  const queryId = arg.slice(at + 1).trim()
  if (at < 0 || !connectorId || !queryId) throw new QueryDocError('use {{> query <banco>/<consulta>}}')
  if (!ws.connectors.has(connectorId)) throw new QueryDocError(`conector "${connectorId}" não existe no workspace`)
  const connector = resolveConnector(connectorId, ws.connectors)
  const endpoint = connector.endpoints.find((e) => e.id === queryId)
  if (!endpoint) throw new QueryDocError(`consulta "${connectorId}/${queryId}" não existe no workspace`)
  const adapter = endpoint.plugin?.adapter
  const driver = adapter ? officialDriver(adapter) : undefined
  if (!adapter || !driver) throw new QueryDocError(`"${connectorId}/${queryId}" não é uma consulta de banco; para um endpoint HTTP use {{> endpoint ${connectorId}/${queryId}}}`)

  const config = endpoint.plugin!.config ?? {}
  const sql = String(config['sql'] ?? '').replace(/\s+$/, '')
  const params = config['params'] && typeof config['params'] === 'object' && !Array.isArray(config['params']) ? (config['params'] as Record<string, unknown>) : {}
  let kind: string
  let variables: string[] = []
  try {
    const dialect = sqlDialect(driver.engine)
    const compiled = compileSqlTemplates(sql, dialect)
    variables = Object.values(compiled.templates)
    const check = checkSql(compiled.sql, dialect)
    kind = check.kind === 'write' ? T('escreve no banco ({verb})', { verb: check.reason ?? check.verb.toUpperCase() }) : T('só lê')
  } catch (err) {
    throw new QueryDocError(`o SQL de "${connectorId}/${queryId}" não compila: ${(err as Error).message}`)
  }

  const engine = databaseScheme(connector.baseUrl) ? driver.engine : adapter
  const out = [`## ${escapeHeading(queryHeading(endpoint.name))}`, '']
  if (endpoint.description) out.push(escapeInline(endpoint.description), '')
  out.push(
    `${T('Banco')}: **${escapeInline(connector.name)}** (${engine}) · ${T('Consulta')}: \`${connectorId}/${queryId}\` · ${kind}`,
    '',
    fence(sql, 'sql'),
    ''
  )
  const names = Object.keys(params)
  if (names.length) {
    out.push(`| ${T('Parâmetro')} | ${T('Valor salvo')} |`, '| --- | --- |')
    for (const name of names) out.push(`| \`:${name}\` | ${cell(paramText(params[name]))} |`)
    out.push('')
  }
  if (variables.length) {
    out.push(`${T('Variáveis do ambiente, compiladas como parâmetros')}: ${[...new Set(variables)].map((v) => `\`${v}\``).join(', ')}`, '')
  }
  return out.join('\n')
}

function paramText(value: unknown): string {
  if (value === null) return 'NULL'
  return typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
}

/** Cerca que não fecha antes da hora: uma crase a mais que a maior sequência do texto. */
function fence(text: string, lang: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length))
  const mark = '`'.repeat(longest + 1)
  return `${mark}${lang}\n${text}\n${mark}`
}

function cell(text: string): string {
  return text ? `\`${escapeInline(text).replace(/\|/g, '\\|').replace(/`/g, "'").replace(/\r?\n/g, ' ')}\`` : '—'
}

function escapeInline(text: string): string {
  return text.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;'))
}

function escapeHeading(text: string): string {
  return escapeInline(text).replace(/[\r\n]+/g, ' ').replace(/#+\s*$/, '')
}

/**
 * `{{> schema <banco>}}`: o diagrama ER (Mermaid) do banco inteiro e a lista das tabelas;
 * `{{> schema <banco>/<esquema>}}`: só as tabelas daquele esquema;
 * `{{> schema <banco>/<tabela>}}` (ou `<esquema>.<tabela>`): as colunas e as tabelas ligadas a ela.
 * Lê o schema guardado em databases/<banco>.schema.json (vvpost db schema ou o app atualizam).
 */
export function renderSchemaMarkdown(schema: DatabaseSchema, target: string | undefined, lang?: string, code?: CodeOfTable): string {
  const T = docText(lang)
  const schemas = new Set(schema.tables.map((t) => t.schema))
  const label = (t: SchemaTable) => (schemas.size > 1 || t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name)
  // O que vem aqui é uma foto do banco num ambiente, não o código: a página diz isso, e a tabela que o código
  // declara (migration, entidade, DbContext) leva ao arquivo dela.
  const source = `${T('Snapshot do banco {db}, lido em {when}', { db: `\`${schema.connectorId}\``, when: schema.readAt.slice(0, 10) })}${schema.environmentId ? ` (${T('ambiente')} \`${schema.environmentId}\`)` : ''}: ${T('a estrutura real do banco, não o código')}.`
  const where = (t: SchemaTable) => code?.(t)
  if (target) {
    const table = findTable(schema, target)
    if (!table && schemas.has(target)) return overview(schema.tables.filter((t) => t.schema === target), label, T, source, where)
    if (!table) throw new QueryDocError(`tabela "${target}" não está no schema de "${schema.connectorId}" (${schemaFileHint(schema.connectorId)})`)
    return tableMarkdown(schema, table, label, T, source, where)
  }
  return overview(schema.tables, label, T, source, where)
}

/** Onde o código declara a tabela (a migration, a entidade, o DbContext), pelos fatos do código: `src/Pedido.cs:12`. */
export type CodeOfTable = (table: SchemaTable) => { file: string; line: number } | undefined

function schemaFileHint(connectorId: string): string {
  return `atualize com vvpost db schema ${connectorId}`
}

export function findTable(schema: DatabaseSchema, target: string): SchemaTable | undefined {
  const dot = target.lastIndexOf('.')
  if (dot > 0) {
    const hit = schema.tables.find((t) => t.schema === target.slice(0, dot) && t.name === target.slice(dot + 1))
    if (hit) return hit
  }
  const named = schema.tables.filter((t) => t.name === target)
  return named.find((t) => t.schema === 'public') ?? named[0]
}

/**
 * Até aqui o banco cabe num diagrama só, com todas as colunas. Passou disso (um backend real tem
 * dezenas de tabelas), o diagrama único fica largo demais para ler na página: as tabelas se dividem
 * em grupos pelas chaves estrangeiras (schema-groups.ts), com um mapa dos grupos e um diagrama por
 * grupo só com as chaves e as primeiras colunas.
 */
export const SCHEMA_SINGLE_DIAGRAM = { tables: 12, rows: 90 }
/** Tabelas por grupo. */
export const SCHEMA_GROUP_TABLES = 8
/** Linhas de coluna por tabela no diagrama de um grupo (as chaves vêm primeiro). */
export const SCHEMA_GROUP_ROWS = 6
/** Grupos no mapa: passou disso, o mapa vira uma lista. */
export const SCHEMA_MAP_GROUPS = 24
/** Tabelas de outros grupos que aparecem num diagrama, só com o nome e a chave. */
export const SCHEMA_GROUP_NEIGHBOURS = 2

type Where = (t: SchemaTable) => { file: string; line: number } | undefined

function overview(tables: SchemaTable[], label: (t: SchemaTable) => string, T: DocText, source: string, where: Where): string {
  const rows = tables.reduce((n, t) => n + t.columns.length, 0)
  if (tables.length <= SCHEMA_SINGLE_DIAGRAM.tables && rows <= SCHEMA_SINGLE_DIAGRAM.rows) {
    const out = [source, '', erDiagram(tables, tables, label), '']
    out.push(...tableList(tables, label, T, where))
    return out.join('\n')
  }
  return groupedOverview(tables, label, T, source, where)
}

/** A lista das tabelas; com a coluna "Código" quando o código declara alguma delas. */
function tableList(tables: SchemaTable[], label: (t: SchemaTable) => string, T: DocText, where: Where): string[] {
  const code = tables.map(where)
  const withCode = code.some(Boolean)
  const out = [
    `| ${T('Tabela')} | ${T('Tipo')} | ${T('Colunas')} |${withCode ? ` ${T('Código')} |` : ''} ${T('Descrição')} |`,
    `| --- | --- | --- |${withCode ? ' --- |' : ''} --- |`
  ]
  tables.forEach((t, i) => {
    const c = code[i]
    out.push(`| \`${label(t)}\` | ${t.kind === 'view' ? T('visão') : T('tabela')} | ${t.columns.length} |${withCode ? ` ${c ? codeCell(c) : '—'} |` : ''} ${t.comment ? inline(t.comment) : ''} |`)
  })
  return out
}

function codeCell(c: { file: string; line: number }): string {
  return `\`${c.file.replace(/\|/g, '\\|').replace(/`/g, "'")}:${c.line}\``
}

function groupedOverview(tables: SchemaTable[], label: (t: SchemaTable) => string, T: DocText, source: string, where: Where): string {
  const groups = groupTables(tables, { maxTables: SCHEMA_GROUP_TABLES })
  const byId = new Map(tables.map((t) => [tableId(t), t]))
  const groupOf = new Map<string, number>()
  groups.forEach((g, i) => g.tables.forEach((id) => groupOf.set(id, i)))
  const looseCount = groups.filter((g) => g.kind === 'loose').length
  let looseSeen = 0
  const names = groups.map((g) => {
    if (g.kind === 'core') return T('Tabelas centrais')
    if (g.kind === 'loose') return looseCount > 1 ? `${T('Sem chave estrangeira')} ${++looseSeen}` : T('Sem chave estrangeira')
    return label(byId.get(g.center)!)
  })
  const heading = (i: number) => (groups[i]!.kind === 'related' ? T('Grupo {name}', { name: names[i]! }) : names[i]!)

  // Chaves entre grupos: de quem tem a chave para quem é citado.
  const between = new Map<string, number>()
  for (const t of tables) {
    const from = groupOf.get(tableId(t))!
    for (const fk of t.foreignKeys ?? []) {
      const to = groupOf.get(`${fk.references.schema}.${fk.references.table}`)
      if (to === undefined || to === from) continue
      between.set(`${from}>${to}`, (between.get(`${from}>${to}`) ?? 0) + 1)
    }
  }

  const out = [source, '']
  if (groups.length <= SCHEMA_MAP_GROUPS) {
    out.push(
      T('{tables} tabelas, em {groups} grupos pelas chaves estrangeiras. O mapa mostra os grupos e quantas chaves ligam um ao outro; o diagrama de cada grupo mostra as chaves e as primeiras colunas, e a lista diz quantas colunas cada tabela tem.', { tables: tables.length, groups: groups.length }),
      '',
      groupMap(groups, names, between, T),
      ''
    )
  } else {
    // Grupos demais para um mapa legível: a lista deles no lugar.
    out.push(T('{tables} tabelas, em {groups} grupos pelas chaves estrangeiras. O diagrama de cada grupo mostra as chaves e as primeiras colunas, e a lista diz quantas colunas cada tabela tem.', { tables: tables.length, groups: groups.length }), '')
    out.push(`| ${T('Grupo')} | ${T('Tabelas')} |`, '| --- | --- |')
    groups.forEach((g, i) => out.push(`| ${inline(heading(i))} | ${g.tables.length} |`))
    out.push('')
  }
  const links = tableLinks(tables)
  groups.forEach((g, i) => {
    const own = g.tables.map((id) => byId.get(id)!)
    out.push(`## ${escapeHeading(heading(i))}`, '')
    // As vizinhas de outros grupos mais ligadas a este entram no diagrama só com a chave.
    const weight = new Map<string, number>()
    for (const id of g.tables) for (const [to, w] of links.get(id)!) if (groupOf.get(to) !== i) weight.set(to, (weight.get(to) ?? 0) + w)
    const near = [...weight.entries()].sort(([a, wa], [b, wb]) => wb - wa || a.localeCompare(b)).slice(0, SCHEMA_GROUP_NEIGHBOURS).map(([id]) => byId.get(id)!)
    const other = new Map<number, number>()
    for (const [key, n] of between) {
      const [from, to] = key.split('>').map(Number) as [number, number]
      if (from === i) other.set(to, (other.get(to) ?? 0) + n)
      else if (to === i) other.set(from, (other.get(from) ?? 0) + n)
    }
    if (g.kind !== 'loose') out.push(erDiagram([...own, ...near], own, label, undefined, SCHEMA_GROUP_ROWS, true), '')
    if (other.size) {
      const list = [...other.entries()].sort(([a, na], [b, nb]) => nb - na || a - b).map(([j, n]) => `${heading(j)} (${n})`)
      out.push(`${T('Liga-se a')}: ${list.map(escapeInline).join(', ')}.`, '')
    }
    out.push(...tableList(own, label, T, where), '')
  })
  return out.join('\n').replace(/\n+$/, '')
}

/**
 * O mapa dos grupos: um nó por grupo, com o número de tabelas, e uma seta por par com o total de
 * chaves. As setas para as tabelas centrais ficam de fora (quase todo grupo tem uma e elas cruzariam
 * o mapa inteiro): o nó delas diz quantos grupos as citam.
 */
function groupMap(groups: SchemaGroup[], names: string[], between: Map<string, number>, T: DocText): string {
  const lines = ['```mermaid', 'flowchart LR']
  const core = groups.findIndex((g) => g.kind === 'core')
  const citing = new Set([...between.keys()].map((k) => k.split('>').map(Number) as [number, number]).filter(([a, b]) => b === core && a !== core).map(([a]) => a))
  groups.forEach((g, i) => {
    const extra = i === core && citing.size ? `<br/>${T('citadas por {n} grupos', { n: citing.size })}` : ''
    const text = `${names[i]!}<br/>${T('{n} tabelas', { n: g.tables.length })}${extra}`.replace(/"/g, "'")
    lines.push(`  g${i}["${text}"]`)
  })
  for (const [key, n] of [...between.entries()].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
    const [from, to] = key.split('>').map(Number) as [number, number]
    if (from === core || to === core) continue
    lines.push(`  g${from} -->|${n}| g${to}`)
  }
  lines.push('```')
  return lines.join('\n')
}

function tableMarkdown(schema: DatabaseSchema, table: SchemaTable, label: (t: SchemaTable) => string, T: DocText, source: string, where: Where): string {
  const out = [`## ${escapeHeading(`${table.kind === 'view' ? T('Visão') : T('Tabela')} ${label(table)}`)}`, '']
  if (table.comment) out.push(inline(table.comment), '')
  const code = where(table)
  if (code) out.push(`${T('No código')}: ${codeCell(code)}`, '')
  out.push(source, '')
  const fkOf = new Map<string, string>()
  for (const fk of table.foreignKeys ?? []) fk.columns.forEach((c, i) => fkOf.set(c, `${refLabel(schema, fk.references, label)}.${fk.references.columns[i] ?? ''}`))
  const pk = new Set(table.primaryKey ?? [])
  const unique = new Set((table.unique ?? []).filter((u) => u.length === 1).map((u) => u[0]!))
  out.push(`| ${T('Coluna')} | ${T('Tipo')} | ${T('Nulo')} | ${T('Chave')} | ${T('Padrão')} | ${T('Descrição')} |`, '| --- | --- | --- | --- | --- | --- |')
  for (const c of table.columns) {
    const key = [pk.has(c.name) && 'PK', unique.has(c.name) && 'UK', fkOf.has(c.name) && `FK → \`${fkOf.get(c.name)}\``].filter(Boolean).join(', ')
    out.push(`| \`${c.name}\` | \`${c.type}\` | ${c.nullable ? T('sim') : T('não')} | ${key} | ${c.default ? `\`${inline(c.default).replace(/`/g, "'")}\`` : ''} | ${[c.comment && inline(c.comment), c.pii && T('dado pessoal ({type}), mascarado nos resultados', { type: c.pii })].filter(Boolean).join(' · ')} |`)
  }
  // As vizinhas: as que ela cita e as que citam ela.
  const id = (t: { schema: string; name?: string; table?: string }) => `${t.schema}.${t.name ?? t.table}`
  const self = id(table)
  const near = new Set([self, ...(table.foreignKeys ?? []).map((fk) => id(fk.references))])
  for (const t of schema.tables) if ((t.foreignKeys ?? []).some((fk) => id(fk.references) === self)) near.add(id(t))
  const neighbours = schema.tables.filter((t) => near.has(id(t)))
  out.push('', erDiagram(neighbours, [table], label, self))
  return out.join('\n')
}

function refLabel(schema: DatabaseSchema, ref: SchemaForeignKey['references'], label: (t: SchemaTable) => string): string {
  const t = schema.tables.find((x) => x.schema === ref.schema && x.name === ref.table)
  return t ? label(t) : `${ref.schema}.${ref.table}`
}

/**
 * erDiagram do Mermaid: as tabelas de `full` com as colunas, as outras só com a chave; uma linha por
 * chave estrangeira entre as que estão no diagrama (a do lado "muitos" é a que tem a chave).
 */
function erDiagram(tables: SchemaTable[], full: SchemaTable[], label: (t: SchemaTable) => string, focus?: string, maxRows?: number, autoDirection = false): string {
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  for (const t of tables) {
    let id = `${t.schema}_${t.name}`.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?=\d)/, 't')
    while (taken.has(id)) id += '_'
    taken.add(id)
    ids.set(`${t.schema}.${t.name}`, id)
  }
  const detailed = new Set(full.map((t) => `${t.schema}.${t.name}`))
  const lines = ['```mermaid', 'erDiagram']
  if (autoDirection && wideLayers(tables)) lines.push('  direction LR')
  for (const t of tables) {
    const key = `${t.schema}.${t.name}`
    const pk = new Set(t.primaryKey ?? [])
    const fk = new Set((t.foreignKeys ?? []).flatMap((f) => f.columns))
    let cols = detailed.has(key) ? t.columns : t.columns.filter((c) => pk.has(c.name))
    if (maxRows !== undefined && cols.length > maxRows) {
      // As chaves primeiro, depois as outras colunas até o limite; a ordem da tabela fica.
      const keyed = cols.filter((c) => pk.has(c.name) || fk.has(c.name))
      const keep = new Set([...keyed, ...cols.filter((c) => !keyed.includes(c))].slice(0, Math.max(maxRows, keyed.length)))
      cols = cols.filter((c) => keep.has(c))
    }
    lines.push(`  ${ids.get(key)}["${label(t).replace(/"/g, "'")}"] {`)
    for (const c of cols) {
      const keys = [pk.has(c.name) && 'PK', fk.has(c.name) && 'FK'].filter(Boolean).join(', ')
      lines.push(`    ${mermaidType(c.type)} ${mermaidName(c.name)}${keys ? ` ${keys}` : ''}`)
    }
    lines.push('  }')
  }
  for (const t of tables) {
    const from = ids.get(`${t.schema}.${t.name}`)!
    for (const fk of t.foreignKeys ?? []) {
      const to = ids.get(`${fk.references.schema}.${fk.references.table}`)
      if (!to) continue
      if (focus && focus !== `${t.schema}.${t.name}` && focus !== `${fk.references.schema}.${fk.references.table}`) continue
      const optional = fk.columns.some((c) => t.columns.find((x) => x.name === c)?.nullable)
      lines.push(`  ${to} ${optional ? '|o' : '||'}--o{ ${from} : "${fk.columns.join(', ').replace(/"/g, "'")}"`)
    }
  }
  lines.push('```')
  return lines.join('\n')
}

/**
 * Se o diagrama de cima para baixo sai mais largo que alto: o Mermaid põe a tabela citada numa
 * camada e as que a citam na de baixo, então uma tabela citada por sete fica com sete lado a lado.
 * Nesse caso o diagrama vai da esquerda para a direita (as sete ficam uma embaixo da outra).
 */
function wideLayers(tables: SchemaTable[]): boolean {
  const ids = new Set(tables.map((t) => `${t.schema}.${t.name}`))
  const layer = new Map([...ids].map((id) => [id, 0]))
  // Camada = o caminho mais longo vindo das citadas; o limite de voltas segura os ciclos.
  for (let round = 0; round < ids.size; round++) {
    let changed = false
    for (const t of tables) {
      const me = `${t.schema}.${t.name}`
      for (const fk of t.foreignKeys ?? []) {
        const ref = `${fk.references.schema}.${fk.references.table}`
        if (ref === me || !ids.has(ref)) continue
        if (layer.get(me)! < layer.get(ref)! + 1) {
          layer.set(me, layer.get(ref)! + 1)
          changed = true
        }
      }
    }
    if (!changed) break
  }
  const size = new Map<number, number>()
  for (const l of layer.values()) size.set(l, (size.get(l) ?? 0) + 1)
  return Math.max(...size.values()) > size.size
}

/** O tipo vira uma palavra do Mermaid: character varying(80) → varchar(80), integer[] → integer[]. */
function mermaidType(type: string): string {
  const short = type
    .replace(/^character varying/, 'varchar')
    .replace(/^timestamp(\(\d+\))? with time zone/, 'timestamptz$1')
    .replace(/^timestamp(\(\d+\))? without time zone/, 'timestamp$1')
    .replace(/^time(\(\d+\))? with(out)? time zone/, 'time$1')
    .replace(/^double precision/, 'float8')
    .replace(/^character\b/, 'char')
    .replace(/^bit varying/, 'varbit')
  return short.replace(/,\s*/g, '_').replace(/[^A-Za-z0-9_()[\]]/g, '_') || 'unknown'
}

function mermaidName(name: string): string {
  const clean = name.replace(/[^A-Za-z0-9_]/g, '_')
  return /^[A-Za-z_]/.test(clean) ? clean : `_${clean}`
}

function inline(text: string): string {
  return escapeInline(text).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')
}
