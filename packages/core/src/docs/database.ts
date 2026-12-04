import { resolveConnector } from '../connectors/resolve'
import type { LoadedWorkspace } from '../connectors/workspace'
import { officialDriver } from '../database/drivers'
import { checkSql, compileSqlTemplates, sqlDialect } from '../database/sql'
import { databaseScheme } from '../database/url'
import type { DatabaseSchema, SchemaForeignKey, SchemaTable } from '../database/schema'
import { docText, type DocText } from './output-text'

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
export function renderSchemaMarkdown(schema: DatabaseSchema, target: string | undefined, lang?: string): string {
  const T = docText(lang)
  const schemas = new Set(schema.tables.map((t) => t.schema))
  const label = (t: SchemaTable) => (schemas.size > 1 || t.schema !== 'public' ? `${t.schema}.${t.name}` : t.name)
  const source = `${T('Lido do banco em {when}', { when: schema.readAt.slice(0, 10) })}${schema.environmentId ? ` (${T('ambiente')} \`${schema.environmentId}\`)` : ''}.`
  if (target) {
    const table = findTable(schema, target)
    if (!table && schemas.has(target)) return overview(schema.tables.filter((t) => t.schema === target), label, T, source)
    if (!table) throw new QueryDocError(`tabela "${target}" não está no schema de "${schema.connectorId}" (${schemaFileHint(schema.connectorId)})`)
    return tableMarkdown(schema, table, label, T, source)
  }
  return overview(schema.tables, label, T, source)
}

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

function overview(tables: SchemaTable[], label: (t: SchemaTable) => string, T: DocText, source: string): string {
  const out = [source, '', erDiagram(tables, tables, label), '']
  out.push(`| ${T('Tabela')} | ${T('Tipo')} | ${T('Colunas')} | ${T('Descrição')} |`, '| --- | --- | --- | --- |')
  for (const t of tables) out.push(`| \`${label(t)}\` | ${t.kind === 'view' ? T('visão') : T('tabela')} | ${t.columns.length} | ${t.comment ? inline(t.comment) : ''} |`)
  return out.join('\n')
}

function tableMarkdown(schema: DatabaseSchema, table: SchemaTable, label: (t: SchemaTable) => string, T: DocText, source: string): string {
  const out = [`## ${escapeHeading(`${table.kind === 'view' ? T('Visão') : T('Tabela')} ${label(table)}`)}`, '']
  if (table.comment) out.push(inline(table.comment), '')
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
function erDiagram(tables: SchemaTable[], full: SchemaTable[], label: (t: SchemaTable) => string, focus?: string): string {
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
  for (const t of tables) {
    const key = `${t.schema}.${t.name}`
    const pk = new Set(t.primaryKey ?? [])
    const fk = new Set((t.foreignKeys ?? []).flatMap((f) => f.columns))
    const cols = detailed.has(key) ? t.columns : t.columns.filter((c) => pk.has(c.name))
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
