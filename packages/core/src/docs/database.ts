import { resolveConnector } from '../connectors/resolve'
import type { LoadedWorkspace } from '../connectors/workspace'
import { officialDriver } from '../database/drivers'
import { checkSql, compileSqlTemplates } from '../database/sql'
import { databaseScheme } from '../database/url'
import { docText } from './output-text'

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
    const compiled = compileSqlTemplates(sql)
    variables = Object.values(compiled.templates)
    const check = checkSql(compiled.sql)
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
