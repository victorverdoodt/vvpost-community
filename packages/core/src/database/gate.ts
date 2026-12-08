import type { Environment, PluginDatabaseDriver } from '@vvpost/schemas'
import { ConfigError } from '../connectors/errors'
import { interpolate, type VariableScope } from '../connectors/template'
import { piiPlaceholder, type PiiType } from '../pii'
import { isProtectedEnvironment } from '../policy/protected'
import { normalizeName } from '../secrets'
import { databasePolicy, databasePolicyDenial } from './governance'
import { classifyMongo } from './mongo'
import { bindParams, checkSql, compileSqlTemplates, SqlParamError, sqlDialect, type CompiledSql, type SqlCheck, type SqlDialect } from './sql'
import { t } from '../i18n'
import type { ConfigFix } from '../types'

/**
 * A porta de um driver de banco (adapter com `database` no manifesto): o host confere o SQL e
 * monta o que o plugin recebe em ctx.database. O plugin não decide se escreve, quantas linhas
 * devolve nem quanto espera: decide o ambiente, aqui.
 */

export const DEFAULT_ROW_LIMIT = 200
export const MAX_ROW_LIMIT = 5000
export const DEFAULT_DB_TIMEOUT_MS = 10_000

/** O que chega ao plugin em ctx.database. */
export interface DatabaseCall {
  engine: string
  /** SQL com o marcador do banco no lugar dos :nome. */
  sql: string
  values: unknown[]
  /** Abre a transação só leitura (o padrão) ou deixa escrever. */
  readOnly: boolean
  /** Linhas no máximo; o plugin pede uma a mais para saber se cortou. */
  rowLimit: number
  timeoutMs: number
  /** Exportação: o resultado inteiro, em lotes por ctx.emit (só leitura, sem rowLimit). timeoutMs vale por lote. */
  stream?: { batchRows: number }
  /**
   * Transação de teste do fluxo (database.rollback): os comandos do mesmo id rodam numa conexão só,
   * dentro de uma transação, cada um no seu savepoint; `end` desfaz tudo e fecha a conexão.
   */
  session?: { id: string; end?: true }
}

/** Linhas por lote na exportação: pouca memória no driver e no host, e poucas idas e voltas. */
export const EXPORT_BATCH_ROWS = 2000

/** O que o plugin devolve em data. */
export interface DatabaseResult {
  rows: Record<string, unknown>[]
  fields: { name: string; type?: string }[]
  rowCount: number
  truncated: boolean
  command?: string
}

/** A escrita (ou a consulta) não pode rodar aqui; `fix` diz onde se libera (o ambiente ou a política). */
export class DatabaseDenied extends Error {
  readonly fix: ConfigFix | undefined
  constructor(message: string, fix?: ConfigFix) {
    super(message)
    this.fix = fix
  }
}

export interface PrepareInput {
  driver: PluginDatabaseDriver
  /** config já montada pelo manifesto (sql, params, rowLimit). */
  config: Record<string, unknown>
  environment: Environment | undefined
  scope: VariableScope
  /** Textos vindos de respostas: não passam pela troca de {{VAR}}. */
  tainted: ReadonlySet<string>
  /** Exportação aos poucos: só para o que lê. */
  stream?: boolean
  /** O conector e a consulta salva, para a política central dos bancos (database/governance.ts). */
  connectorId?: string
  savedQuery?: string
}

/** Monta a chamada ou lança ConfigError (SQL ou parâmetro errado) e DatabaseDenied (escrita onde não pode). */
export function prepareDatabaseCall(input: PrepareInput): { call: DatabaseCall; check: SqlCheck } {
  const raw = input.config['sql']
  if (typeof raw !== 'string' || !raw.trim()) throw new ConfigError(t('a consulta não tem SQL'))
  // {{VAR}} no SQL vira parâmetro (compileSqlTemplates): o valor nunca entra no texto do comando.
  const dialect = sqlDialect(input.driver.engine)
  const { sql, templates } = compileOrFail(raw, dialect)
  let check = checkSql(sql, dialect)
  if (check.error) throw new ConfigError(check.error)
  if (check.statements === 0) throw new ConfigError(t('a consulta não tem SQL'))
  if (check.statements > 1) throw new ConfigError(t('um comando por consulta (este SQL tem {count})', { count: check.statements }))
  const db = input.environment?.database
  const enforce = (c: SqlCheck) => {
    if (input.stream && c.kind === 'write') {
      throw new ConfigError(t('exportar vale só para consulta que lê ({reason} escreve)', { reason: c.reason ?? c.verb.toUpperCase() }))
    }
    const central = databasePolicyDenial({
      engine: input.driver.engine,
      ...(input.connectorId && { connectorId: input.connectorId }),
      ...(input.savedQuery && { savedQuery: input.savedQuery }),
      write: c.kind === 'write',
      reason: c.reason ?? c.verb.toUpperCase()
    })
    if (central) throw new DatabaseDenied(central, { kind: 'policy' })
    if (c.kind !== 'write') return
    if (input.environment && isProtectedEnvironment(input.environment)) {
      throw new DatabaseDenied(t('o ambiente "{env}" é protegido: o banco só aceita leitura fora do app ({reason} escreve)', { env: input.environment.id, reason: c.reason ?? c.verb }), {
        kind: 'environment',
        environmentId: input.environment.id,
        field: 'protected'
      })
    }
    if (db?.allowWrite !== true) {
      throw new DatabaseDenied(
        t('{reason} escreve no banco e o ambiente não libera escrita (database.allowWrite no ambiente)', { reason: c.reason ?? c.verb.toUpperCase() }),
        input.environment ? { kind: 'environment', environmentId: input.environment.id, field: 'database.allowWrite' } : undefined
      )
    }
  }
  enforce(check)
  const params = withTemplates(resolveParams(input.config['params'], input.scope, input.tainted), templates, input.scope, input.tainted)
  let bound
  try {
    bound = bindParams(sql, params, input.driver.placeholder ?? 'dollar', dialect)
  } catch (err) {
    if (err instanceof SqlParamError) throw new ConfigError(err.message)
    throw err
  }
  // No MongoDB o valor de um parâmetro é parte do documento: confere de novo com os valores (um $merge num valor).
  if (dialect === 'mongodb' && check.kind === 'read') {
    const final = classifyMongo(JSON.parse(bound.sql) as Record<string, unknown>)
    if (final.kind === 'write') {
      check = { ...check, ...final }
      enforce(check)
    }
  }
  const asked = typeof input.config['rowLimit'] === 'number' ? input.config['rowLimit'] : undefined
  const maxRows = databasePolicy()?.maxRows
  const ceiling = Math.min(db?.rowLimit ?? DEFAULT_ROW_LIMIT, typeof maxRows === 'number' && maxRows >= 1 ? maxRows : Infinity)
  const rowLimit = Math.max(1, Math.min(asked ?? ceiling, ceiling, MAX_ROW_LIMIT))
  return {
    call: {
      engine: input.driver.engine,
      sql: bound.sql,
      values: bound.values,
      readOnly: check.kind === 'read',
      rowLimit,
      timeoutMs: db?.timeoutMs ?? DEFAULT_DB_TIMEOUT_MS,
      ...(input.stream && { stream: { batchRows: EXPORT_BATCH_ROWS } })
    },
    check
  }
}

function compileOrFail(sql: string, dialect: SqlDialect): CompiledSql {
  try {
    return compileSqlTemplates(sql, dialect)
  } catch (err) {
    if (err instanceof SqlParamError) throw new ConfigError(err.message)
    throw err
  }
}

/** Junta aos parâmetros os {{...}} compilados do SQL, já resolvidos pelo ambiente. */
function withTemplates(params: unknown, templates: Record<string, string>, scope: VariableScope, tainted: ReadonlySet<string>): unknown {
  const names = Object.keys(templates)
  if (!names.length) return params
  if (Array.isArray(params)) throw new ConfigError(t('o SQL tem {{...}}: os parâmetros precisam ser um objeto ({ "nome": valor }), não uma lista'))
  return { ...(params as Record<string, unknown>), ...(resolveParams(templates, scope, tainted) as Record<string, unknown>) }
}

/**
 * Antes da config do plugin: compila os {{...}} do SQL em parâmetros, para os {{ $nodes... }} de um
 * fluxo serem resolvidos como os outros valores de params (buildPluginConfig).
 */
export function compileDatabaseConfig(raw: Record<string, unknown> | undefined, dialect: SqlDialect = 'postgres'): Record<string, unknown> | undefined {
  const sql = raw?.['sql']
  if (typeof sql !== 'string' || !sql.includes('{{')) return raw
  const { sql: compiled, templates } = compileOrFail(sql, dialect)
  if (!Object.keys(templates).length) return raw
  let given = raw!['params']
  if (typeof given === 'string' && given.trim()) {
    try {
      given = JSON.parse(given)
    } catch {
      throw new ConfigError(t('params precisa ser um objeto JSON ({ "nome": valor }) ou uma lista'))
    }
  }
  if (Array.isArray(given)) throw new ConfigError(t('o SQL tem {{...}}: os parâmetros precisam ser um objeto ({ "nome": valor }), não uma lista'))
  const base = given && typeof given === 'object' ? (given as Record<string, unknown>) : {}
  return { ...raw, sql: compiled, params: { ...base, ...templates } }
}

/** {{VAR}} do ambiente nos valores dos parâmetros (o segredo segue ao driver como parâmetro, nunca no SQL). */
function resolveParams(params: unknown, scope: VariableScope, tainted: ReadonlySet<string>): unknown {
  if (params === undefined || params === null || params === '') return {}
  if (typeof params === 'string') {
    try {
      return resolveParams(JSON.parse(params), scope, tainted)
    } catch {
      throw new ConfigError(t('params precisa ser um objeto JSON ({ "nome": valor }) ou uma lista'))
    }
  }
  if (typeof params !== 'object') throw new ConfigError(t('params precisa ser um objeto JSON ({ "nome": valor }) ou uma lista'))
  const one = (v: unknown): unknown => (typeof v === 'string' && v.includes('{{') && !tainted.has(v) ? interpolate(v, scope) : v)
  if (Array.isArray(params)) return params.map(one)
  return Object.fromEntries(Object.entries(params as Record<string, unknown>).map(([k, v]) => [k, one(v)]))
}

/** Colunas que, pelo nome, guardam dado pessoal. O nome é comparado sem acento, caixa ou _. */
const SENSITIVE_COLUMNS: Record<string, PiiType> = {
  cpf: 'cpf',
  cnpj: 'cnpj',
  email: 'email',
  emails: 'email',
  telefone: 'phone',
  celular: 'phone',
  phone: 'phone',
  phonenumber: 'phone',
  whatsapp: 'phone',
  mobile: 'phone',
  rg: 'rg',
  datanascimento: 'birthDate',
  nascimento: 'birthDate',
  birthdate: 'birthDate',
  dateofbirth: 'birthDate',
  dob: 'birthDate',
  endereco: 'address',
  logradouro: 'address',
  address: 'address',
  cep: 'address',
  cartao: 'card',
  cardnumber: 'card',
  documento: 'document',
  passaporte: 'document',
  passport: 'document',
  ssn: 'document'
}

/** O tipo de dado pessoal de uma coluna pelo nome (cpf, email_contato, data_nascimento...). */
export function sensitiveColumn(name: string, extra?: ReadonlyMap<string, PiiType>): PiiType | undefined {
  const key = normalizeName(name).replace(/[^a-z0-9]/g, '')
  const marked = extra?.get(normalizeName(name))
  if (marked) return marked
  if (SENSITIVE_COLUMNS[key]) return SENSITIVE_COLUMNS[key]
  for (const [word, type] of Object.entries(SENSITIVE_COLUMNS)) {
    if (word.length >= 4 && (key.startsWith(word) || key.endsWith(word))) return type
  }
  return undefined
}

/**
 * Normaliza o que o plugin devolveu e mascara as colunas de dado pessoal (pelo nome e pelos campos
 * marcados com x-sensitive no projeto). Linhas além do limite são cortadas aqui também.
 */
export function finishDatabaseResult(value: unknown, call: DatabaseCall, marked?: ReadonlyMap<string, PiiType>): DatabaseResult & { masked: string[] } {
  const data = (value && typeof value === 'object' ? value : {}) as Partial<DatabaseResult>
  const rawRows = Array.isArray(data.rows) ? data.rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && !Array.isArray(r)) : []
  const truncated = data.truncated === true || rawRows.length > call.rowLimit
  const rows = rawRows.slice(0, call.rowLimit)
  const fields = Array.isArray(data.fields)
    ? data.fields.filter((f) => f && typeof f.name === 'string').map((f) => ({ name: f.name, ...(typeof f.type === 'string' && { type: f.type }) }))
    : Object.keys(rows[0] ?? {}).map((name) => ({ name }))
  const masked = fields.map((f) => f.name).filter((name) => sensitiveColumn(name, marked))
  const nested = new Set<string>()
  const out = rows.map((row) => {
    const copy = { ...row }
    for (const [name, v] of Object.entries(copy)) {
      if (masked.includes(name)) {
        if (v !== null && v !== undefined && v !== '') copy[name] = piiPlaceholder(sensitiveColumn(name, marked)!)
      } else if (v !== null && typeof v === 'object') copy[name] = maskNested(v, name, nested, marked)
    }
    return copy
  })
  masked.push(...[...nested].filter((n) => !masked.includes(n)))
  return {
    rows: out,
    fields,
    rowCount: typeof data.rowCount === 'number' ? data.rowCount : rows.length,
    truncated,
    ...(typeof data.command === 'string' && { command: data.command }),
    masked
  }
}

/**
 * Dado pessoal dentro de um valor aninhado (documento do MongoDB, json do Postgres): a chave com nome
 * de dado pessoal sai mascarada em qualquer nível; o caminho (contato.email) entra em `found`.
 */
function maskNested(value: unknown, path: string, found: Set<string>, marked?: ReadonlyMap<string, PiiType>): unknown {
  if (Array.isArray(value)) return value.map((v) => (v !== null && typeof v === 'object' ? maskNested(v, path, found, marked) : v))
  if (!value || typeof value !== 'object') return value
  const out: Record<string, unknown> = {}
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    const type = sensitiveColumn(key, marked)
    if (type && v !== null && v !== undefined && v !== '') {
      out[key] = piiPlaceholder(type)
      found.add(`${path}.${key}`)
    } else out[key] = v !== null && typeof v === 'object' ? maskNested(v, `${path}.${key}`, found, marked) : v
  }
  return out
}

/** Um lote da exportação: as colunas (uma vez, antes das linhas) ou linhas como listas. */
export interface DatabaseChunk {
  fields?: { name: string; type?: string }[]
  rows?: unknown[][]
}

/**
 * Confere e mascara cada lote que o driver manda na exportação, como finishDatabaseResult faz com
 * o resultado inteiro: as colunas de dado pessoal saem como [REDACTED_PII:<tipo>] antes de chegar ao arquivo.
 */
export function databaseChunkMasker(marked?: ReadonlyMap<string, PiiType>): (chunk: unknown) => DatabaseChunk & { masked?: string[] } {
  let mask: [number, string][] = []
  let names: string[] = []
  let width = 0
  return (chunk) => {
    const data = (chunk && typeof chunk === 'object' ? chunk : {}) as DatabaseChunk
    if (Array.isArray(data.fields)) {
      const fields = data.fields.filter((f) => f && typeof f.name === 'string').map((f) => ({ name: f.name, ...(typeof f.type === 'string' && { type: f.type }) }))
      width = fields.length
      names = fields.map((f) => f.name)
      mask = fields.flatMap((f, i): [number, string][] => {
        const type = sensitiveColumn(f.name, marked)
        return type ? [[i, piiPlaceholder(type)]] : []
      })
      return { fields, masked: mask.map(([i]) => fields[i]!.name) }
    }
    const rows = Array.isArray(data.rows) ? data.rows.filter((r): r is unknown[] => Array.isArray(r)) : []
    return {
      rows: rows.map((row) => {
        const out = width ? row.slice(0, width) : [...row]
        for (const [i, placeholder] of mask) if (out[i] !== null && out[i] !== undefined && out[i] !== '') out[i] = placeholder
        for (let i = 0; i < out.length; i++) {
          const v = out[i]
          if (v !== null && typeof v === 'object' && !mask.some(([m]) => m === i)) out[i] = maskNested(v, names[i] ?? String(i), new Set(), marked)
        }
        return out
      })
    }
  }
}
