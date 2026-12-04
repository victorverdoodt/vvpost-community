import type { Connector, Endpoint } from '@vvpost/schemas'
import { databaseAdapterOf } from '@vvpost/core/database/url'
import { QUERY_ID, QUERY_SUFFIX, queryFileMisfit, queryFileText, queryFolder } from '@vvpost/core/database/query-file'
import { ProjectOpError, type ProjectOpIssue } from './ops'
import { t } from '../i18n'

/**
 * As consultas de banco em .sql (docs/databases.md, Consultas em arquivos .sql) dentro de um lote de
 * applyProjectOps: as operações de endpoint (upsertEndpoint, moveEndpoint, deleteEndpoint) valem
 * nelas como num endpoint do conector, e o arquivo segue o padrão databases/<banco>/<pasta>/<id>.sql.
 */

export interface QueryEntry {
  file: string
  endpoint: Endpoint
  /** Arquivo de onde veio, se mudou de lugar (outro id, outra pasta, outro banco). */
  from?: string
  dirty: boolean
  op: number
}

/** As consultas .sql do lote: "<conector>/<consulta>" → entrada. */
export type QueryEntries = Map<string, QueryEntry>

const key = (connectorId: string, id: string) => `${connectorId}/${id}`

/** A pasta dentro do banco (relatorios/ em databases/db.loja/relatorios/x.sql), ou "". */
function subfolder(file: string, connectorId: string): string {
  const inside = file.slice(queryFolder(connectorId).length + 1)
  const cut = inside.lastIndexOf('/')
  return cut < 0 ? '' : inside.slice(0, cut + 1)
}

function cleanFolder(folder: string | undefined): string {
  if (!folder) return ''
  const parts = folder.split(/[\\/]+/).filter(Boolean)
  if (parts.some((p) => p === '..' || p.startsWith('.') || !/^[A-Za-z0-9_][A-Za-z0-9 _.-]*$/.test(p))) {
    throw new ProjectOpError(t('pasta de consulta inválida: {folder} (nomes de pasta dentro de databases/<banco>/, sem ..)', { folder }))
  }
  return parts.length ? `${parts.join('/')}/` : ''
}

const fileOf = (connectorId: string, folder: string, id: string) => `${queryFolder(connectorId)}/${folder}${id}${QUERY_SUFFIX}`

/** O id cabe num nome de arquivo de consulta (sem ponto: o CLI separa banco.consulta pelo último ponto). */
const fileId = (id: string) => QUERY_ID.test(id)

/**
 * upsertEndpoint numa consulta de banco: atualiza o .sql que já existe ou, numa consulta nova que
 * cabe num .sql (só nome, descrição, SQL e parâmetros), cria o arquivo. Devolve false quando o
 * endpoint fica no .connector.vvpost.json (endpoint HTTP, consulta com cenários, id que já está lá).
 * Uma consulta .sql que passa a ter o que o .sql não guarda (cenários, timeout) vai para o conector.
 */
export function upsertQueryFile(
  queries: QueryEntries,
  connector: Connector,
  endpoint: Endpoint,
  op: { folder?: string },
  i: number,
  warnings: ProjectOpIssue[],
  deleted: Map<string, number>
): boolean {
  const k = key(connector.id, endpoint.id)
  const existing = queries.get(k)
  const misfit = endpoint.plugin ? queryFileMisfit(endpoint) : t('não é uma consulta de banco')
  if (existing) {
    if (misfit) {
      queries.delete(k)
      deleted.set(existing.from ?? existing.file, i)
      if (existing.from) deleted.set(existing.file, i)
      warnings.push({ op: i, message: t('a consulta "{id}" saiu de {file} para o conector: {reason}', { id: endpoint.id, file: existing.file, reason: misfit }) })
      return false
    }
    const folder = op.folder === undefined ? subfolder(existing.file, connector.id) : cleanFolder(op.folder)
    const file = fileOf(connector.id, folder, endpoint.id)
    if (file !== existing.file) existing.from ??= existing.file
    existing.file = file
    existing.endpoint = withAdapter(endpoint, existing.endpoint.plugin?.adapter)
    existing.dirty = true
    existing.op = i
    return true
  }
  const inConnector = connector.endpoints?.some((e) => e.id === endpoint.id)
  if (inConnector || misfit || !databaseAdapterOf(connector.config?.baseUrl) || !fileId(endpoint.id)) {
    if (op.folder) throw new ProjectOpError(t('folder vale só para uma consulta em .sql: {reason}', { reason: misfit ?? (inConnector ? t('"{id}" já está no conector', { id: endpoint.id }) : t('o id ou o banco não servem para um .sql')) }))
    return false
  }
  const file = fileOf(connector.id, cleanFolder(op.folder), endpoint.id)
  queries.set(k, { file, endpoint: withAdapter(endpoint, databaseAdapterOf(connector.config?.baseUrl)), dirty: true, op: i })
  return true
}

function withAdapter(endpoint: Endpoint, adapter: string | undefined): Endpoint {
  const plugin = endpoint.plugin!
  return { ...endpoint, method: 'GET', path: `/${endpoint.id}`, plugin: { ...plugin, adapter: plugin.adapter || adapter || 'postgres' } }
}

/** moveEndpoint de uma consulta .sql: outro id e/ou outro banco, na mesma subpasta. */
export function moveQueryFile(queries: QueryEntries, from: Connector, to: Connector, endpointId: string, newId: string, i: number): boolean {
  const entry = queries.get(key(from.id, endpointId))
  if (!entry) return false
  if (!databaseAdapterOf(to.config?.baseUrl)) throw new ProjectOpError(t('"{id}" não é um banco: a consulta .sql vai para outro banco', { id: to.id }))
  if (!fileId(newId)) throw new ProjectOpError(t('"{id}" não serve de id de consulta: letras, números, - e _ (ex.: pedidos-abertos)', { id: newId }))
  const target = key(to.id, newId)
  if (target !== key(from.id, endpointId) && (queries.has(target) || to.endpoints?.some((e) => e.id === newId))) {
    throw new ProjectOpError(t('já existe o endpoint "{newId}" em "{id}"', { newId, id: to.id }))
  }
  queries.delete(key(from.id, endpointId))
  entry.from ??= entry.file
  entry.file = fileOf(to.id, subfolder(entry.file, from.id), newId)
  entry.endpoint = { ...entry.endpoint, id: newId, path: `/${newId}` }
  entry.dirty = true
  entry.op = i
  queries.set(target, entry)
  return true
}

/** deleteEndpoint de uma consulta .sql: o arquivo sai. */
export function deleteQueryFile(queries: QueryEntries, connectorId: string, endpointId: string, i: number, deleted: Map<string, number>): boolean {
  const entry = queries.get(key(connectorId, endpointId))
  if (!entry) return false
  queries.delete(key(connectorId, endpointId))
  deleted.set(entry.from ?? entry.file, i)
  if (entry.from) deleted.set(entry.file, i)
  return true
}

/** deleteConnector: as consultas .sql do banco saem junto. */
export function deleteConnectorQueries(queries: QueryEntries, connectorId: string, i: number, deleted: Map<string, number>): void {
  for (const k of [...queries.keys()]) if (k.startsWith(`${connectorId}/`)) deleteQueryFile(queries, connectorId, k.slice(connectorId.length + 1), i, deleted)
}

/** moveConnector com id novo: a pasta databases/<id>/ acompanha. */
export function renameConnectorQueries(queries: QueryEntries, fromId: string, toId: string, i: number): void {
  for (const [k, entry] of [...queries]) {
    if (!k.startsWith(`${fromId}/`)) continue
    queries.delete(k)
    entry.from ??= entry.file
    entry.file = fileOf(toId, subfolder(entry.file, fromId), entry.endpoint.id)
    entry.dirty = true
    entry.op = i
    queries.set(key(toId, entry.endpoint.id), entry)
  }
}

/** A consulta .sql de um endpoint, para a mensagem de quem tenta cenário ou exemplo nela. */
export function queryFileRefusal(queries: QueryEntries, connectorId: string, endpointId: string): string | undefined {
  const entry = queries.get(key(connectorId, endpointId))
  return entry
    ? t('a consulta "{endpointId}" de "{connectorId}" está em {file}, que guarda só o nome, a descrição, o SQL e os parâmetros: para cenários e exemplos, grave-a no conector com upsertEndpoint (com scenarios)', { endpointId, connectorId, file: entry.file })
    : undefined
}

/** Id repetido entre o conector e os .sql do banco (o catálogo ignoraria o .sql). */
export function queryFileClashes(queries: QueryEntries, connectors: Iterable<[string, { doc: Connector; op: number }]>): { op: number; message: string }[] {
  const out: { op: number; message: string }[] = []
  for (const [id, e] of connectors) {
    for (const endpoint of e.doc.endpoints ?? []) {
      const q = queries.get(key(id, endpoint.id))
      if (q) out.push({ op: Math.max(q.op, e.op), message: t('id "{id}" já usado em {first}; ignorado', { id: endpoint.id, first: q.file }) })
    }
  }
  return out
}

/** O conteúdo dos .sql que o lote mudou. */
export function queryFileChanges(queries: QueryEntries): { file: string; from?: string; content: string; op: number }[] {
  return [...queries.values()].filter((e) => e.dirty).map((e) => ({ file: e.file, ...(e.from && e.from !== e.file && { from: e.from }), content: queryFileText(e.endpoint), op: e.op }))
}
