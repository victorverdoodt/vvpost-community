import type { BackendFact, FactSource } from '../backend-facts'
import { citeByName, esc, lineOf } from './shared'

/** O schema de um banco guardado no workspace (database/schema.ts). */
export const SCHEMA_SNAPSHOT = /(^|\/)databases\/[^/]+\.schema\.json$/

/**
 * Tabelas, visões e colunas do banco de verdade, do schema guardado por `vvpost db schema` em
 * `databases/<conector>.schema.json`: `table:pedidos` (o mesmo tipo das tabelas do código), `view:vendas_dia` e
 * `column:pedidos.status`. Fora do esquema public, o nome leva o esquema (`table:relatorios.vendas`).
 */
export const databaseSchemaSource: FactSource = {
  id: 'db-schema',
  kinds: ['table', 'view', 'column'],
  matches: (file) => SCHEMA_SNAPSHOT.test(file),
  facts(file, text) {
    let data: { connectorId?: unknown; tables?: unknown }
    try {
      data = JSON.parse(text) as typeof data
    } catch {
      return []
    }
    if (!Array.isArray(data.tables)) return []
    const db = typeof data.connectorId === 'string' ? data.connectorId : ''
    const out: BackendFact[] = []
    for (const raw of data.tables as { schema?: unknown; name?: unknown; kind?: unknown; columns?: unknown }[]) {
      if (!raw || typeof raw.name !== 'string') continue
      const schema = typeof raw.schema === 'string' ? raw.schema : 'public'
      const name = schema === 'public' ? raw.name : `${schema}.${raw.name}`
      const at = text.search(new RegExp(`"name":\\s*"${esc(raw.name)}"`))
      const line = at >= 0 ? lineOf(text, at) : 1
      out.push({ kind: raw.kind === 'view' ? 'view' : 'table', name, file, line, ...(db && { detail: db }) })
      for (const c of Array.isArray(raw.columns) ? (raw.columns as { name?: unknown; type?: unknown }[]) : []) {
        if (!c || typeof c.name !== 'string') continue
        out.push({ kind: 'column', name: `${name}.${c.name}`, file, line, ...(typeof c.type === 'string' && { detail: c.type }) })
      }
    }
    return out
  },
  citation: (f) => citeByName(f.kind, f.name)
}
