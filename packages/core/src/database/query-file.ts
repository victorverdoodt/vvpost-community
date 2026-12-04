import type { Endpoint } from '@vvpost/schemas'
import { t } from '../i18n'

/**
 * Consulta salva num arquivo .sql (docs/databases.md, "Consultas em arquivos .sql"). As consultas de
 * um banco ficam em databases/<id do banco>/, em subpastas à vontade; o nome do arquivo é o id da
 * consulta (pedidos-abertos.sql → db.loja.pedidos-abertos) e as pastas só organizam. O cabeçalho em
 * comentários leva o nome, a descrição e os valores padrão dos parâmetros:
 *
 *   -- name: Pedidos abertos de um cliente
 *   -- description: Os abertos, do mais novo ao mais antigo
 *   -- param cliente: 42
 *   select id, total from pedidos where cliente_id = :cliente and status = 'aberto'
 *
 * Na leitura, a consulta vira o mesmo endpoint de plugin de uma consulta do .connector.vvpost.json:
 * o fluxo (plugin.query), o CLI, o MCP e a política da organização a enxergam igual.
 */

export const QUERY_SUFFIX = '.sql'
export const QUERIES_DIR = 'databases'

/** A pasta das consultas de um banco: databases/<id>. */
export const queryFolder = (connectorId: string): string => `${QUERIES_DIR}/${connectorId}`

/** O id de uma consulta: o padrão do localId do schema, sem o ponto (o CLI separa banco.consulta pelo último ponto). */
export const QUERY_ID = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/

/** O id pelo nome do arquivo (relatorios/vendas-do-mes.sql → vendas-do-mes). */
export function queryIdOfFile(file: string): string {
  const name = file.split('/').at(-1) ?? file
  return name.endsWith(QUERY_SUFFIX) ? name.slice(0, -QUERY_SUFFIX.length) : name
}

/**
 * Id livre para uma consulta nova a partir do nome, no padrão dos arquivos: minúsculas sem acento,
 * palavras com hífen (Pedidos abertos → pedidos-abertos, pedidos-abertos-2 se já existe).
 */
export function querySlug(name: string, taken: readonly string[] = []): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .join('-') || 'consulta'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

const HEADER = /^--\s*(name|description|param\s+([A-Za-z_][A-Za-z0-9_]*))\s*:\s?(.*)$/

/** Valor de um parâmetro no cabeçalho: JSON quando é JSON ("01001000" fica texto), senão o texto. */
function paramOf(text: string): unknown {
  const trimmed = text.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    return trimmed
  }
}

export interface QueryFile {
  name?: string
  description?: string
  sql: string
  params?: Record<string, unknown>
}

/** Lê o cabeçalho (as linhas -- name/description/param do começo) e o SQL que vem depois. */
export function parseQueryFile(text: string): QueryFile {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  const out: QueryFile = { sql: '' }
  const params: Record<string, unknown> = {}
  let i = 0
  for (; i < lines.length; i++) {
    const m = HEADER.exec(lines[i]!.trim())
    if (!m) break
    if (m[1] === 'name') out.name = m[3]!.trim()
    else if (m[1] === 'description') out.description = m[3]!.trim()
    else params[m[2]!] = paramOf(m[3]!)
  }
  out.sql = lines.slice(i).join('\n').trim()
  if (Object.keys(params).length) out.params = params
  return out
}

/** O endpoint de plugin de uma consulta .sql, como o de uma consulta escrita no conector. */
export function queryFileEndpoint(id: string, file: QueryFile, adapter: string): Endpoint {
  return {
    id,
    name: file.name || id,
    ...(file.description && { description: file.description }),
    method: 'GET',
    path: `/${id}`,
    plugin: { adapter, config: { sql: file.sql, ...(file.params && { params: file.params }) } }
  }
}

const QUERY_KEYS = new Set(['id', 'name', 'description', 'method', 'path', 'plugin'])
const CONFIG_KEYS = new Set(['sql', 'params'])

/**
 * O motivo de a consulta não caber num .sql (cenários, exemplos, timeout, outra chave da config),
 * ou undefined quando cabe. O que não cabe fica no .connector.vvpost.json.
 */
export function queryFileMisfit(endpoint: Endpoint): string | undefined {
  const extra = Object.keys(endpoint).filter((k) => !QUERY_KEYS.has(k) && (endpoint as unknown as Record<string, unknown>)[k] !== undefined)
  if (extra.length) return t('o .sql guarda só o nome, a descrição, o SQL e os parâmetros (a consulta tem {keys})', { keys: extra.join(', ') })
  const plugin = endpoint.plugin
  if (!plugin) return t('a consulta precisa do plugin do driver')
  const pluginExtra = Object.keys(plugin).filter((k) => k !== 'adapter' && k !== 'config')
  const config = plugin.config ?? {}
  const configExtra = Object.keys(config).filter((k) => !CONFIG_KEYS.has(k))
  if (pluginExtra.length || configExtra.length) {
    return t('o .sql guarda só o nome, a descrição, o SQL e os parâmetros (a consulta tem {keys})', { keys: [...pluginExtra, ...configExtra.map((k) => `config.${k}`)].join(', ') })
  }
  if (typeof config['sql'] !== 'string' || !config['sql'].trim()) return t('a consulta não tem o SQL')
  const params = config['params']
  if (params !== undefined && (!params || typeof params !== 'object' || Array.isArray(params))) return t('no .sql, os parâmetros têm nome (params é um objeto)')
  if (/[\r\n]/.test(endpoint.name) || /[\r\n]/.test(endpoint.description ?? '')) return t('o nome e a descrição de uma consulta .sql cabem numa linha')
  return undefined
}

/** O texto do .sql de uma consulta (queryFileMisfit antes: o que não cabe aqui se perde). */
export function queryFileText(endpoint: Endpoint): string {
  const config = endpoint.plugin?.config ?? {}
  const head = [`-- name: ${endpoint.name}`]
  if (endpoint.description) head.push(`-- description: ${endpoint.description}`)
  const params = (config['params'] ?? {}) as Record<string, unknown>
  for (const [name, value] of Object.entries(params)) head.push(`-- param ${name}: ${JSON.stringify(value)}`)
  return `${head.join('\n')}\n${String(config['sql'] ?? '').trim()}\n`
}
