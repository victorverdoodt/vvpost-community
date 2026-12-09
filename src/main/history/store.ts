import { statSync } from 'node:fs'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { Kysely, SqliteDialect, sql, type Generated, type Selectable, type SqliteDatabase } from 'kysely'
import { Migrator, type Migration } from 'kysely/migration'
import {
  HISTORY_LEVELS,
  type AssertionResult,
  type AuthUsage,
  type HistoryExchange,
  type HistoryLevel,
  type HistoryOutcome,
  type HistoryQuery,
  type HistoryRunDetail,
  type HistoryRunSummary,
  type HistorySettings,
  type HistorySource,
  type HistoryStats,
  type HttpHeader,
  type HttpMethod,
  type HttpTimings,
  type RequestPayload,
  type RequestScripts
} from '@shared/ipc'
import { SECRET_PLACEHOLDER, SENSITIVE_HEADERS, isSensitiveName } from '@vvpost/core/secrets'
import { REDACTED, createSecretSanitizer, type SecretSanitizer } from '@vvpost/core/sanitizer'
import type { PiiMasker } from '@vvpost/core/pii'
import { peopleAssertions, peopleHeaders, peopleText } from '@vvpost/core/pii-people'
import { compareResults, withFlaky, type ReportComparison, type ReportOutcome, type TestResultRow } from '@vvpost/core/report'
import { t } from '../i18n'

// O valor de cabeçalhos sensíveis, de parâmetros de query e de campos do corpo com
// nome de credencial nunca vai para o disco: no modelo da requisição vira o mesmo
// marcador que o Git Workspace usa para segredos, e o que foi para a rede
// e a resposta passam pelo Secret Sanitizer (testes em secret-leaks.test.ts).
export { SECRET_PLACEHOLDER } from '@vvpost/core/secrets'

export const DEFAULT_HISTORY_SETTINGS: HistorySettings = {
  levels: { request: 'full', scenarios: 'full', flow: 'full' },
  maxRuns: 1000,
  maxAgeDays: 30,
  maxBodyKB: 256,
  maxSizeMB: 200
}

/** Limites aceitos nas configurações (o que vem do renderer é conferido). */
const LIMITS = {
  maxRuns: [10, 100_000],
  maxAgeDays: [0, 3650],
  maxBodyKB: [1, 10_240],
  maxSizeMB: [1, 10_240]
} as const

interface HistoryRunTable {
  id: Generated<number>
  created_at: number
  source: string
  level: string
  title: string
  outcome: string
  status: number | null
  error_code: string | null
  duration_ms: number
  connector_id: string | null
  environment_id: string | null
  flow_id: string | null
  method: string | null
  url: string | null
  exchange_count: number
  /** JSON de { passed, failed, error }. */
  totals: string | null
  /** JSON do relatório no nível da execução. */
  report: string | null
  replay_of: number | null
  bytes: number
  /** JSON de HistoryRunSummary['remote']: a execução rodou num Execution Runner. */
  remote: string | null
  /** JSON de HistoryRunSummary['agent']: a execução veio do agente pelo MCP. */
  agent: string | null
  /** JSON de HistoryRunSummary['origin']: a execução veio de um plugin (contributes.pages[].history). */
  origin: string | null
  /** "<plugin>/<página>" da origem, para o filtro. */
  origin_source: string | null
  /** "<plugin>/<página>/<id>": o plugin não grava a mesma execução duas vezes. */
  origin_key: string | null
  /** Perfil de .vvpost/profiles.json que escolheu os testes. */
  profile_id: string | null
  git_commit: string | null
  git_branch: string | null
  /** "A mesma execução" de outro dia: o perfil ou a seleção (conector, fluxo e caso, ambientes); a referência da comparação. */
  selection: string | null
}

/** Um teste num ambiente, por execução: a linha do tempo e a comparação leem daqui. */
interface HistoryResultTable {
  id: Generated<number>
  run_id: number
  /** Chave estável com o ambiente (TestResultRow.key). */
  key: string
  kind: string
  label: string
  environment_id: string
  outcome: string
  duration_ms: number
  reason: string | null
  /** A mensagem da falha (asserções que falharam), mascarada como o resto. */
  message: string | null
}

interface HistoryExchangeTable {
  id: Generated<number>
  run_id: number
  seq: number
  created_at: number
  label: string | null
  /** JSON de HistoryExchange['ref']. */
  ref: string | null
  method: string
  url: string
  status: number | null
  error_code: string | null
  error_message: string | null
  outcome: string | null
  duration_ms: number
  size_bytes: number | null
  connector_id: string | null
  environment_id: string | null
  replayable: number
  /** JSON com template, sent, response, timings, auth, assertions, logs e replayBlocked. */
  detail: string
}

interface HistorySettingsTable {
  key: string
  value: string
}

interface Schema {
  history_run: HistoryRunTable
  history_exchange: HistoryExchangeTable
  history_settings: HistorySettingsTable
  history_results: HistoryResultTable
}

const migrations: Record<string, Migration> = {
  '0001_request_history': {
    async up(db) {
      await db.schema
        .createTable('request_history')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addColumn('method', 'text', (c) => c.notNull())
        .addColumn('url', 'text', (c) => c.notNull())
        .addColumn('request_headers', 'text', (c) => c.notNull())
        .addColumn('request_body', 'text')
        .addColumn('status', 'integer')
        .addColumn('error_code', 'text')
        .addColumn('duration_ms', 'real', (c) => c.notNull())
        .addColumn('size_bytes', 'integer')
        .execute()
    }
  },
  // Requisições com conector guardam a URL como digitada, relativa à baseUrl
  // e com {{VAR}}: sem o conector e o ambiente a entrada não seria repetível.
  '0002_request_connector': {
    async up(db) {
      await db.schema.alterTable('request_history').addColumn('connector_id', 'text').execute()
      await db.schema.alterTable('request_history').addColumn('environment_id', 'text').execute()
    }
  },
  // Histórico rico: execuções de qualquer origem com as requisições delas. As
  // entradas da tabela antiga viram execuções do Quick Request com uma requisição cada.
  '0003_history_runs': {
    async up(db) {
      await db.schema
        .createTable('history_run')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addColumn('source', 'text', (c) => c.notNull())
        .addColumn('level', 'text', (c) => c.notNull())
        .addColumn('title', 'text', (c) => c.notNull())
        .addColumn('outcome', 'text', (c) => c.notNull())
        .addColumn('status', 'integer')
        .addColumn('error_code', 'text')
        .addColumn('duration_ms', 'real', (c) => c.notNull())
        .addColumn('connector_id', 'text')
        .addColumn('environment_id', 'text')
        .addColumn('flow_id', 'text')
        .addColumn('method', 'text')
        .addColumn('url', 'text')
        .addColumn('exchange_count', 'integer', (c) => c.notNull())
        .addColumn('totals', 'text')
        .addColumn('report', 'text')
        .addColumn('replay_of', 'integer')
        .addColumn('bytes', 'integer', (c) => c.notNull())
        .execute()
      await db.schema.createIndex('history_run_created').on('history_run').column('created_at').execute()
      await db.schema.createIndex('history_run_source').on('history_run').columns(['source', 'id']).execute()
      await db.schema
        .createTable('history_exchange')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('run_id', 'integer', (c) => c.notNull().references('history_run.id').onDelete('cascade'))
        .addColumn('seq', 'integer', (c) => c.notNull())
        .addColumn('created_at', 'integer', (c) => c.notNull())
        .addColumn('label', 'text')
        .addColumn('ref', 'text')
        .addColumn('method', 'text', (c) => c.notNull())
        .addColumn('url', 'text', (c) => c.notNull())
        .addColumn('status', 'integer')
        .addColumn('error_code', 'text')
        .addColumn('error_message', 'text')
        .addColumn('outcome', 'text')
        .addColumn('duration_ms', 'real', (c) => c.notNull())
        .addColumn('size_bytes', 'integer')
        .addColumn('connector_id', 'text')
        .addColumn('environment_id', 'text')
        .addColumn('replayable', 'integer', (c) => c.notNull())
        .addColumn('detail', 'text', (c) => c.notNull())
        .execute()
      await db.schema.createIndex('history_exchange_run').on('history_exchange').columns(['run_id', 'seq']).execute()
      await db.schema
        .createTable('history_settings')
        .addColumn('key', 'text', (c) => c.primaryKey())
        .addColumn('value', 'text', (c) => c.notNull())
        .execute()

      await sql`
        INSERT INTO history_run (id, created_at, source, level, title, outcome, status, error_code, duration_ms,
          connector_id, environment_id, method, url, exchange_count, bytes)
        SELECT id, created_at, 'request', 'full', method || ' ' || url,
          CASE WHEN status IS NULL THEN 'error' WHEN status >= 400 THEN 'failed' ELSE 'passed' END,
          status, error_code, duration_ms, connector_id, environment_id, method, url, 1,
          length(request_headers) + coalesce(length(request_body), 0)
        FROM request_history`.execute(db)
      await sql`
        INSERT INTO history_exchange (run_id, seq, created_at, method, url, status, error_code, outcome, duration_ms,
          size_bytes, connector_id, environment_id, replayable, detail)
        SELECT id, 0, created_at, method, url, status, error_code,
          CASE WHEN status IS NULL THEN 'error' WHEN status >= 400 THEN 'failed' ELSE 'passed' END,
          duration_ms, size_bytes, connector_id, environment_id,
          CASE WHEN instr(request_headers || coalesce(request_body, ''), '${sql.raw(SECRET_PLACEHOLDER)}') > 0 THEN 0 ELSE 1 END,
          json_object('template', json_object('headers', json(request_headers), 'body', request_body))
        FROM request_history`.execute(db)
      await db.schema.dropTable('request_history').execute()
    }
  },
  // Execuções remotas: o relatório do runner entra no histórico marcado como remoto.
  '0004_history_remote': {
    async up(db) {
      await db.schema.alterTable('history_run').addColumn('remote', 'text').execute()
    }
  },
  // Execuções do agente pelo MCP: entram como as do app, marcadas com a ferramenta que as disparou.
  '0005_history_agent': {
    async up(db) {
      await db.schema.alterTable('history_run').addColumn('agent', 'text').execute()
    }
  },
  // Histórico comparado: o resultado de cada teste por execução, e o perfil, o commit e a seleção da execução.
  '0006_history_results': {
    async up(db) {
      for (const column of ['profile_id', 'git_commit', 'git_branch', 'selection']) {
        await db.schema.alterTable('history_run').addColumn(column, 'text').execute()
      }
      await db.schema.createIndex('history_run_selection').on('history_run').columns(['selection', 'id']).execute()
      await db.schema.createIndex('history_run_profile').on('history_run').columns(['profile_id', 'id']).execute()
      await db.schema
        .createTable('history_results')
        .addColumn('id', 'integer', (c) => c.primaryKey().autoIncrement())
        .addColumn('run_id', 'integer', (c) => c.notNull().references('history_run.id').onDelete('cascade'))
        .addColumn('key', 'text', (c) => c.notNull())
        .addColumn('kind', 'text', (c) => c.notNull())
        .addColumn('label', 'text', (c) => c.notNull())
        .addColumn('environment_id', 'text', (c) => c.notNull())
        .addColumn('outcome', 'text', (c) => c.notNull())
        .addColumn('duration_ms', 'real', (c) => c.notNull())
        .addColumn('reason', 'text')
        .addColumn('message', 'text')
        .execute()
      await db.schema.createIndex('history_results_run').on('history_results').column('run_id').execute()
      await db.schema.createIndex('history_results_key').on('history_results').columns(['key', 'run_id']).execute()
    }
  },
  // Execuções que um plugin trouxe (o VVBuilder): a origem, a chave que evita gravar duas vezes, e o índice da história
  // de um endpoint (as requisições por conector).
  '0007_history_origin': {
    async up(db) {
      for (const column of ['origin', 'origin_source', 'origin_key']) {
        await db.schema.alterTable('history_run').addColumn(column, 'text').execute()
      }
      await db.schema.createIndex('history_run_origin_key').on('history_run').column('origin_key').execute()
      await db.schema.createIndex('history_run_origin_source').on('history_run').columns(['origin_source', 'id']).execute()
      await db.schema.createIndex('history_exchange_connector').on('history_exchange').columns(['connector_id', 'run_id']).execute()
    }
  }
}

/** O que o motor sabe de uma requisição; o nível decide o que disto vai para o disco. */
export interface NewHistoryExchange {
  createdAt: number
  label?: string
  ref?: HistoryExchange['ref']
  method: HttpMethod
  /** Como o chamador montou, com {{VAR}}. */
  url: string
  status: number | null
  errorCode: string | null
  errorMessage?: string | null
  outcome?: HistoryOutcome | null
  durationMs: number
  sizeBytes: number | null
  connectorId: string | null
  environmentId: string | null
  template?: {
    headers: HttpHeader[]
    body?: string | null
    payload?: RequestPayload
    inheritHeaders?: boolean
    dropHeaders?: string[]
    anonymous?: boolean
    extra?: Readonly<Record<string, string>>
    prepareFlowId?: string
    endpointId?: string
    scripts?: RequestScripts
  }
  sent?: { url: string; headers: HttpHeader[]; body?: string | null }
  response?: {
    status: number
    statusText: string
    headers: HttpHeader[]
    body: string
    bodyBase64?: string
    truncated: boolean
    sizeBytes: number
    timings: HttpTimings
  }
  timings?: HttpTimings | { totalMs: number }
  auth?: AuthUsage
  assertions?: AssertionResult[]
  logs?: string
}

export interface NewHistoryRun {
  createdAt: number
  source: HistorySource
  title: string
  outcome: HistoryOutcome
  status?: number | null
  errorCode?: string | null
  durationMs: number
  connectorId?: string | null
  environmentId?: string | null
  flowId?: string | null
  totals?: { passed: number; failed: number; error: number } | null
  /**
   * Relatório da execução. No nível `metadata` só ficam os campos de `report.meta`; o resto
   * passa a contar a partir de `headers`, e `report.full` só em `full`.
   */
  report?: { meta?: unknown; headers?: unknown; full?: unknown }
  replayOf?: number | null
  remote?: HistoryRunSummary['remote']
  agent?: HistoryRunSummary['agent']
  origin?: HistoryRunSummary['origin']
  /** Perfil de execução (.vvpost/profiles.json) que escolheu os testes. */
  profileId?: string | null
  git?: { commit?: string; branch?: string } | null
  /** A seleção que identifica "a mesma execução" (padrão: o perfil, ou a origem com o conector ou o fluxo). */
  selection?: string | null
  /** O resultado de cada teste em cada ambiente (comparação e linha do tempo). */
  results?: TestResultRow[]
  exchanges: NewHistoryExchange[]
}

export { runSelection } from './selection'
import { runSelection } from './selection'

/** Um ponto da linha do tempo de um teste: a execução e o resultado nela. */
export interface TimelinePoint {
  runId: number
  createdAt: number
  outcome: ReportOutcome
  durationMs: number
}

export interface HistoryComparison {
  comparison: ReportComparison
  run: HistoryRunSummary
  baseline: HistoryRunSummary
}

export interface AddRunOptions {
  /** Sanitizer que já conhece os segredos do workspace e as credenciais vistas no dispatcher. */
  sanitizer?: SecretSanitizer
  /** Nível no lugar do configurado para a origem (o `--history` do CLI). */
  level?: HistoryLevel
  /**
   * Dados pessoais mascarados também para pessoas (@vvpost/core/pii-people): respostas, o que foi
   * para a rede, asserções, logs e relatório. O modelo da requisição fica como digitado, para
   * reproduzir.
   */
  pii?: PiiMasker
}

/**
 * Abre (ou cria) o banco SQLite do histórico em modo WAL e aplica as migrações.
 * Usa o `node:sqlite` embutido no Node do Electron: nada de módulo nativo para
 * recompilar a cada versão do Electron, e nada a mais no instalador.
 */
export async function openHistoryStore(path: string) {
  const sqlite = new DatabaseSync(path)
  // auto_vacuum só vale num banco novo (antes da primeira tabela): o espaço das execuções
  // apagadas volta para o sistema com incremental_vacuum, sem VACUUM completo.
  sqlite.exec(
    'PRAGMA auto_vacuum = INCREMENTAL; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000; PRAGMA foreign_keys = ON;'
  )

  const db = new Kysely<Schema>({ dialect: new SqliteDialect({ database: kyselyAdapter(sqlite) }) })
  const { error } = await new Migrator({
    db,
    provider: { getMigrations: async () => migrations }
  }).migrateToLatest()
  if (error) {
    await db.destroy()
    throw error
  }

  let settings = await readSettings()
  let sinceVacuum = 0

  async function readSettings(): Promise<HistorySettings> {
    const row = await db.selectFrom('history_settings').select('value').where('key', '=', 'settings').executeTakeFirst()
    if (!row) return DEFAULT_HISTORY_SETTINGS
    try {
      return normalizeSettings(JSON.parse(row.value))
    } catch {
      return DEFAULT_HISTORY_SETTINGS
    }
  }

  /** Idade, número de execuções e tamanho somado, nesta ordem. */
  async function prune(now = Date.now()): Promise<void> {
    if (settings.maxAgeDays > 0) {
      await db.deleteFrom('history_run').where('created_at', '<', now - settings.maxAgeDays * 86_400_000).execute()
    }
    await sql`DELETE FROM history_run WHERE id NOT IN (SELECT id FROM history_run ORDER BY id DESC LIMIT ${settings.maxRuns})`.execute(db)
    const limit = settings.maxSizeMB * 1024 * 1024
    for (;;) {
      const { total } = await db
        .selectFrom('history_run')
        .select(sql<number>`coalesce(sum(bytes), 0)`.as('total'))
        .executeTakeFirstOrThrow()
      if (total <= limit) break
      // A mais antiga sai até caber; a mais recente fica mesmo que sozinha passe do limite.
      const oldest = await db.selectFrom('history_run').select(['id', 'bytes']).orderBy('id').limit(50).execute()
      const newest = await db.selectFrom('history_run').select('id').orderBy('id', 'desc').limit(1).executeTakeFirst()
      let excess = total - limit
      const ids: number[] = []
      for (const r of oldest) {
        if (excess <= 0 || r.id === newest?.id) break
        ids.push(r.id)
        excess -= r.bytes
      }
      if (!ids.length) break
      await db.deleteFrom('history_run').where('id', 'in', ids).execute()
    }
    if (++sinceVacuum >= 50) {
      sinceVacuum = 0
      sqlite.exec('PRAGMA incremental_vacuum')
    }
  }

  const api = {
    /** Grava a execução no nível da origem; `null` quando o nível é `off`. */
    async addRun(run: NewHistoryRun, options: AddRunOptions = {}): Promise<number | null> {
      const level = options.level ?? (run.source === 'cli' ? 'metadata' : settings.levels[run.source])
      if (level === 'off') return null
      const sanitizer = options.sanitizer ?? createSecretSanitizer()
      const maxBody = settings.maxBodyKB * 1024
      const shaped = run.exchanges.map((x) => shapeExchange(x, level, sanitizer, maxBody, options.pii))
      const report = shapeReport(run.report, level, sanitizer, options.pii)
      const results = (run.results ?? []).map((r) => shapeResult(r, sanitizer, options.pii))
      const first = shaped[0]
      const title = options.pii ? options.pii.text(scrub(run.title, sanitizer)) : scrub(run.title, sanitizer)
      const bytes = shaped.reduce(
        (n, x) => n + x.detail.length + x.url.length,
        title.length + (report?.length ?? 0) + results.reduce((n, r) => n + r.key.length + r.label.length + (r.message?.length ?? 0), 0)
      )

      const id = await db.transaction().execute(async (tx) => {
        const row = await tx
          .insertInto('history_run')
          .values({
            created_at: run.createdAt,
            source: run.source,
            level,
            title,
            outcome: run.outcome,
            status: run.status ?? null,
            error_code: run.errorCode ?? null,
            duration_ms: run.durationMs,
            connector_id: run.connectorId ?? null,
            environment_id: run.environmentId ?? null,
            flow_id: run.flowId ?? null,
            method: first?.method ?? null,
            url: first?.url ?? null,
            exchange_count: shaped.length,
            totals: run.totals ? JSON.stringify(run.totals) : null,
            report,
            replay_of: run.replayOf ?? null,
            bytes,
            remote: run.remote ? JSON.stringify(run.remote) : null,
            agent: run.agent ? JSON.stringify(run.agent) : null,
            // A origem vem do plugin: os textos dela passam pelo sanitizer como o título (os ids ficam).
            origin: run.origin ? JSON.stringify({ ...run.origin, label: scrub(run.origin.label, sanitizer), ref: deepScrub(run.origin.ref, sanitizer) }) : null,
            origin_source: run.origin ? `${run.origin.pluginId}/${run.origin.pageId}` : null,
            origin_key: run.origin ? `${run.origin.pluginId}/${run.origin.pageId}/${run.origin.id}` : null,
            profile_id: run.profileId ?? null,
            git_commit: run.git?.commit ?? null,
            git_branch: run.git?.branch ?? null,
            // Requisição avulsa não é teste: sem seleção. O resto passa pelo sanitizer, como o título.
            selection: run.source === 'request' ? null : scrub(runSelection(run), sanitizer)
          })
          .returning('id')
          .executeTakeFirstOrThrow()
        // Lotes grandes: em partes, para não passar do limite de parâmetros do SQLite.
        for (let i = 0; i < shaped.length; i += 50) {
          await tx
            .insertInto('history_exchange')
            .values(shaped.slice(i, i + 50).map((x, j) => ({ ...x, run_id: row.id, seq: i + j })))
            .execute()
        }
        for (let i = 0; i < results.length; i += 50) {
          await tx
            .insertInto('history_results')
            .values(results.slice(i, i + 50).map((r) => ({ ...r, run_id: row.id })))
            .execute()
        }
        return row.id
      })
      await prune()
      return id
    },

    async list(query: HistoryQuery = {}): Promise<HistoryRunSummary[]> {
      let q = db.selectFrom('history_run').selectAll()
      if (query.source) q = q.where('source', '=', query.source)
      if (query.remote !== undefined) q = q.where('remote', query.remote ? 'is not' : 'is', null)
      if (query.agent !== undefined) q = q.where('agent', query.agent ? 'is not' : 'is', null)
      if (query.origin === true) q = q.where('origin_source', 'is not', null)
      else if (typeof query.origin === 'string' && query.origin) q = q.where('origin_source', '=', query.origin)
      if (query.outcome) q = q.where('outcome', '=', query.outcome)
      if (query.profileId) q = q.where('profile_id', '=', query.profileId)
      if (query.beforeId) q = q.where('id', '<', query.beforeId)
      const search = query.search?.trim()
      if (search) {
        const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
        q = q.where((eb) =>
          eb.or([
            sql<boolean>`title LIKE ${like} ESCAPE '\\'`,
            sql<boolean>`url LIKE ${like} ESCAPE '\\'`,
            sql<boolean>`EXISTS (SELECT 1 FROM history_exchange x WHERE x.run_id = history_run.id AND (x.url LIKE ${like} ESCAPE '\\' OR x.label LIKE ${like} ESCAPE '\\'))`
          ])
        )
      }
      const rows = await q
        .orderBy('id', 'desc')
        .limit(Math.min(Math.max(1, query.limit ?? 100), 1000))
        .execute()
      return rows.map(toSummary)
    },

    /** Os ids das execuções que o plugin já trouxe (as mais novas primeiro): o "known" do history.runs. */
    async originIds(source: string, limit = 200): Promise<string[]> {
      const rows = await db
        .selectFrom('history_run')
        .select('origin_key')
        .where('origin_source', '=', source)
        .orderBy('id', 'desc')
        .limit(limit)
        .execute()
      return rows.map((r) => (r.origin_key ?? '').slice(source.length + 1)).filter(Boolean)
    },

    /** A execução do plugin já está no Histórico (mesmo que mais velha que as 200 do known). */
    async hasOrigin(key: string): Promise<boolean> {
      return !!(await db.selectFrom('history_run').select('id').where('origin_key', '=', key).executeTakeFirst())
    },

    /**
     * A história de um endpoint: as execuções com um teste dele (cenário do conector e do endpoint, em qualquer origem)
     * ou uma requisição dele (Quick Request pelo endpoint, lote do agente), a mais nova primeiro, com o resultado só do
     * que é do endpoint.
     */
    async endpointRuns(connectorId: string, endpointId: string, limit = 50): Promise<EndpointRunRow[]> {
      const prefix = `scenario:${connectorId}/${endpointId}/`
      const fromResults = await db
        .selectFrom('history_results')
        .select(['run_id', 'label', 'outcome'])
        .where(sql<boolean>`substr(key, 1, ${prefix.length}) = ${prefix}`)
        .orderBy('run_id', 'desc')
        .limit(2000)
        .execute()
      const fromExchanges = await db
        .selectFrom('history_exchange')
        .select(['run_id', 'label', 'outcome', 'status'])
        .where('connector_id', '=', connectorId)
        .where((eb) =>
          eb.or([
            sql<boolean>`json_extract(ref, '$.endpointId') = ${endpointId}`,
            sql<boolean>`(ref IS NULL AND json_extract(detail, '$.template.endpointId') = ${endpointId})`
          ])
        )
        .orderBy('run_id', 'desc')
        .limit(2000)
        .execute()
      const byRun = new Map<number, { tests: Map<string, string>; fromResults: boolean }>()
      for (const r of fromResults) {
        const e = byRun.get(r.run_id) ?? { tests: new Map(), fromResults: true }
        e.tests.set(r.label, worse(e.tests.get(r.label), r.outcome))
        byRun.set(r.run_id, e)
      }
      for (const x of fromExchanges) {
        const known = byRun.get(x.run_id)
        if (known?.fromResults) continue
        const e = known ?? { tests: new Map(), fromResults: false }
        const outcome = x.outcome ?? (x.status === null ? 'error' : x.status >= 400 ? 'failed' : 'passed')
        const label = x.label ?? endpointId
        e.tests.set(label, worse(e.tests.get(label), outcome))
        byRun.set(x.run_id, e)
      }
      const ids = [...byRun.keys()].sort((a, b) => b - a).slice(0, limit)
      if (!ids.length) return []
      const runs = await db.selectFrom('history_run').selectAll().where('id', 'in', ids).orderBy('id', 'desc').execute()
      return runs.map((r) => {
        const tests = byRun.get(r.id)!.tests
        const totals = { passed: 0, failed: 0, error: 0 }
        for (const o of tests.values()) {
          if (o === 'passed') totals.passed++
          else if (o === 'failed') totals.failed++
          else if (o === 'error') totals.error++
        }
        const outcome: HistoryOutcome = totals.error ? 'error' : totals.failed ? 'failed' : totals.passed ? 'passed' : (r.outcome as HistoryOutcome)
        return { run: toSummary(r), outcome, totals, tests: [...tests.keys()].slice(0, 20) }
      })
    },

    async get(id: number): Promise<HistoryRunDetail | null> {
      const run = await db.selectFrom('history_run').selectAll().where('id', '=', id).executeTakeFirst()
      if (!run) return null
      const exchanges = await db.selectFrom('history_exchange').selectAll().where('run_id', '=', id).orderBy('seq').execute()
      return { ...toSummary(run), exchanges: exchanges.map(toExchange), report: run.report ? JSON.parse(run.report) : null }
    },

    async getExchange(id: number): Promise<(HistoryExchange & { runId: number }) | null> {
      const row = await db.selectFrom('history_exchange').selectAll().where('id', '=', id).executeTakeFirst()
      return row ? { ...toExchange(row), runId: row.run_id } : null
    },

    /** O resultado de cada teste da execução (vazio em execução gravada antes do histórico comparado). */
    async results(runId: number): Promise<TestResultRow[]> {
      const rows = await db.selectFrom('history_results').selectAll().where('run_id', '=', runId).orderBy('id').execute()
      return rows.map(toResult)
    },

    /** Os perfis que aparecem no histórico, para o filtro. */
    async profiles(): Promise<string[]> {
      const rows = await db.selectFrom('history_run').select('profile_id').distinct().where('profile_id', 'is not', null).orderBy('profile_id').execute()
      return rows.map((r) => r.profile_id!)
    },

    /**
     * A referência de uma comparação: a última execução terminada (não interrompida) da mesma seleção,
     * com resultados por teste, antes de `beforeId` (ou a última de todas).
     */
    async lastRun(selection: string, beforeId?: number): Promise<HistoryRunSummary | null> {
      let q = db
        .selectFrom('history_run')
        .selectAll()
        .where('selection', '=', selection)
        .where('outcome', '!=', 'canceled')
        .where(sql<boolean>`EXISTS (SELECT 1 FROM history_results r WHERE r.run_id = history_run.id)`)
      if (beforeId !== undefined) q = q.where('id', '<', beforeId)
      const row = await q.orderBy('id', 'desc').limit(1).executeTakeFirst()
      return row ? toSummary(row) : null
    },

    /** Execuções com resultado por teste, antes de `beforeId`: as opções do "Comparar com…" (as da mesma seleção primeiro). */
    async comparable(runId: number, limit = 30): Promise<HistoryRunSummary[]> {
      const run = await db.selectFrom('history_run').select('selection').where('id', '=', runId).executeTakeFirst()
      const rows = await db
        .selectFrom('history_run')
        .selectAll()
        .where('id', '<', runId)
        .where(sql<boolean>`EXISTS (SELECT 1 FROM history_results r WHERE r.run_id = history_run.id)`)
        .orderBy(sql`CASE WHEN selection = ${run?.selection ?? null} THEN 0 ELSE 1 END`)
        .orderBy('id', 'desc')
        .limit(Math.min(Math.max(1, limit), 200))
        .execute()
      return rows.map(toSummary)
    },

    /**
     * A linha do tempo de cada teste (chave com ambiente): os resultados das últimas `limit` execuções,
     * a mais antiga primeiro. Com `selection`, só as execuções daquela seleção (o mesmo perfil).
     */
    async timeline(keys: readonly string[], options: { limit?: number; selection?: string; untilId?: number } = {}): Promise<Map<string, TimelinePoint[]>> {
      const out = new Map<string, TimelinePoint[]>()
      const limit = Math.min(Math.max(1, options.limit ?? 20), 100)
      const unique = [...new Set(keys)]
      for (let i = 0; i < unique.length; i += 200) {
        const part = unique.slice(i, i + 200)
        // i18n-ignore-next-line: SQL, não texto de interface.
        const { rows } = await sql<{ key: string; run_id: number; created_at: number; outcome: string; duration_ms: number }>`
          SELECT key, run_id, created_at, outcome, duration_ms FROM (
            SELECT r.key, r.run_id, run.created_at, r.outcome, r.duration_ms,
              ROW_NUMBER() OVER (PARTITION BY r.key ORDER BY r.run_id DESC) AS n
            FROM history_results r JOIN history_run run ON run.id = r.run_id
            WHERE r.key IN (${sql.join(part)})
              ${options.selection !== undefined ? sql`AND run.selection = ${options.selection}` : sql``}
              ${options.untilId !== undefined ? sql`AND r.run_id <= ${options.untilId}` : sql``}
          ) WHERE n <= ${limit} ORDER BY run_id`.execute(db)
        for (const r of rows) {
          const list = out.get(r.key) ?? []
          list.push({ runId: r.run_id, createdAt: r.created_at, outcome: r.outcome as ReportOutcome, durationMs: r.duration_ms })
          out.set(r.key, list)
        }
      }
      return out
    },

    /**
     * Compara uma execução com a referência (`baselineId` ou a última da mesma seleção antes dela) e
     * marca os instáveis pela linha do tempo da mesma seleção. null: sem resultados para comparar.
     */
    async compare(runId: number, baselineId?: number, options: { slowerRatio?: number; slowerMinMs?: number } = {}): Promise<HistoryComparison | null> {
      const row = await db.selectFrom('history_run').selectAll().where('id', '=', runId).executeTakeFirst()
      if (!row) return null
      const run = toSummary(row)
      const baseline =
        baselineId !== undefined
          ? await db.selectFrom('history_run').selectAll().where('id', '=', baselineId).executeTakeFirst().then((r) => (r ? toSummary(r) : null))
          : row.selection
            ? await api.lastRun(row.selection, runId)
            : null
      if (!baseline) return null
      const [after, before] = await Promise.all([api.results(runId), api.results(baseline.id)])
      if (!after.length || !before.length) return null
      const comparison = compareResults(
        before,
        after,
        {
          label: `#${baseline.id} ${baseline.title}`,
          startedAt: baseline.createdAt,
          runId: baseline.id,
          ...((baseline.gitCommit || baseline.gitBranch) && { git: { ...(baseline.gitCommit && { commit: baseline.gitCommit }), ...(baseline.gitBranch && { branch: baseline.gitBranch }) } }),
          ...(baseline.profileId && { profileId: baseline.profileId })
        },
        options
      )
      const timeline = row.selection ? await api.timeline(after.map((r) => r.key), { limit: 10, selection: row.selection, untilId: runId }) : new Map()
      const outcomes = new Map([...timeline].map(([k, points]) => [k, points.map((p: TimelinePoint) => p.outcome)]))
      return { comparison: withFlaky(comparison, after, outcomes), run, baseline }
    },

    async delete(id: number): Promise<void> {
      await db.deleteFrom('history_run').where('id', '=', id).execute()
    },

    async clear(): Promise<void> {
      await db.deleteFrom('history_run').execute()
      sqlite.exec('PRAGMA incremental_vacuum')
    },

    settings: (): HistorySettings => settings,

    async setSettings(value: unknown): Promise<HistorySettings> {
      settings = normalizeSettings(value)
      const json = JSON.stringify(settings)
      await db
        .insertInto('history_settings')
        .values({ key: 'settings', value: json })
        .onConflict((oc) => oc.column('key').doUpdateSet({ value: json }))
        .execute()
      await prune()
      return settings
    },

    async stats(): Promise<HistoryStats> {
      const runs = await db
        .selectFrom('history_run')
        .select([sql<number>`count(*)`.as('runs'), sql<number>`coalesce(sum(bytes), 0)`.as('bytes'), sql<number>`coalesce(sum(exchange_count), 0)`.as('exchanges')])
        .executeTakeFirstOrThrow()
      let fileBytes = 0
      for (const file of [path, `${path}-wal`]) {
        try {
          fileBytes += statSync(file).size
        } catch {
          // sem WAL no momento
        }
      }
      return { runs: runs.runs, exchanges: runs.exchanges, bytes: runs.bytes, fileBytes }
    },

    /** Usado nos testes para confirmar o modo do journal. */
    async journalMode(): Promise<string> {
      const { rows } = await sql<{ journal_mode: string }>`PRAGMA journal_mode`.execute(db)
      return rows[0]?.journal_mode ?? ''
    },

    close: () => db.destroy()
  }
  return api
}

export type HistoryStore = Awaited<ReturnType<typeof openHistoryStore>>

/** Configurações vindas do renderer ou do banco: campos ausentes ou fora do limite voltam ao padrão. */
export function normalizeSettings(value: unknown): HistorySettings {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof HistorySettings, unknown>>
  const levels = (v.levels && typeof v.levels === 'object' ? v.levels : {}) as Record<string, unknown>
  const level = (x: unknown, fallback: HistoryLevel): HistoryLevel =>
    HISTORY_LEVELS.includes(x as HistoryLevel) ? (x as HistoryLevel) : fallback
  const num = (key: keyof typeof LIMITS) => {
    const n = Number(v[key])
    const [min, max] = LIMITS[key]
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : DEFAULT_HISTORY_SETTINGS[key]
  }
  const d = DEFAULT_HISTORY_SETTINGS.levels
  return {
    levels: { request: level(levels['request'], d.request), scenarios: level(levels['scenarios'], d.scenarios), flow: level(levels['flow'], d.flow) },
    maxRuns: num('maxRuns'),
    maxAgeDays: num('maxAgeDays'),
    maxBodyKB: num('maxBodyKB'),
    maxSizeMB: num('maxSizeMB')
  }
}

type ExchangeRow = Omit<HistoryExchangeTable, 'id' | 'run_id' | 'seq'>

/** Aplica o nível e as máscaras: nada sai daqui com segredo. */
function shapeExchange(x: NewHistoryExchange, level: Exclude<HistoryLevel, 'off'>, s: SecretSanitizer, maxBody: number, pii?: PiiMasker): ExchangeRow {
  const withHeaders = level !== 'metadata'
  const full = level === 'full'
  const url = pii ? pii.text(scrub(maskUrl(x.url), s)) : scrub(maskUrl(x.url), s)
  const detail: Record<string, unknown> = {}

  let replayBlocked: string | undefined
  if (x.template) {
    const tt = x.template
    const template: NonNullable<HistoryExchange['template']> = {}
    if (withHeaders) template.headers = tt.headers.map((h) => ({ name: h.name, value: scrub(maskHeaderValue(h), s) }))
    if (full && tt.body !== undefined) template.body = tt.body === null ? null : scrub(cut(maskBody(tt.body), maxBody).text, s)
    // Do corpo estruturado ficam os campos (valores mascarados como o resto) e os caminhos dos arquivos.
    if (full && tt.payload) template.payload = s.sanitize(structuredClone(tt.payload))
    if (tt.inheritHeaders === false) template.inheritHeaders = false
    if (tt.dropHeaders?.length) template.dropHeaders = tt.dropHeaders
    if (tt.anonymous) template.anonymous = true
    if (tt.prepareFlowId) template.prepareFlowId = tt.prepareFlowId
    if (tt.endpointId) template.endpointId = tt.endpointId
    // Os scripts são código: ficam no nível completo, com os valores de segredo mascarados como o corpo.
    if (full && tt.scripts) template.scripts = { ...(tt.scripts.pre && { pre: scrub(tt.scripts.pre, s) }), ...(tt.scripts.post && { post: scrub(tt.scripts.post, s) }) }
    if (full && tt.extra && Object.keys(tt.extra).length) template.extra = s.sanitize({ ...tt.extra })
    detail['template'] = template

    const hasBody = (tt.body !== undefined && tt.body !== null && tt.body !== '') || !!tt.payload || !!tt.scripts
    const hasExtra = !!tt.extra && Object.keys(tt.extra).length > 0
    if (!withHeaders) replayBlocked = t('o nível "metadados" não guarda headers e corpo')
    else if ((hasBody || hasExtra) && !full) replayBlocked = t('o nível "headers" não guarda o corpo, os scripts nem os valores de $nodes')
    else if (tt.body && tt.body.length > maxBody) replayBlocked = t('o corpo foi cortado ao gravar')
    else if (containsMask(JSON.stringify(template)) || containsMask(url)) {
      replayBlocked = t('há valores mascarados (credencial digitada à mão); reabra no Quick Request e preencha')
    }
  } else replayBlocked = t('sem o modelo da requisição')

  if (withHeaders && x.sent) {
    detail['sent'] = s.sanitize({
      url: x.sent.url,
      headers: x.sent.headers,
      ...(full && x.sent.body !== undefined && { body: x.sent.body === null ? null : cut(cleanBody(x.sent.body, s), maxBody).text })
    })
    if (pii) detail['sent'] = peopleText(detail['sent'], pii)
  }
  if (withHeaders && x.response) {
    const r = x.response
    const body = full ? cut(r.body, maxBody) : undefined
    detail['response'] = {
      status: r.status,
      statusText: r.statusText,
      headers: pii ? peopleHeaders(s.sanitize(r.headers), pii) : s.sanitize(r.headers),
      ...(body && { body: pii ? pii.text(cleanBody(body.text, s)) : cleanBody(body.text, s), ...(body.cut && { bodyCut: true }) }),
      // Corpo binário: os bytes inteiros ou nada (um pedaço de imagem ou PDF não abre).
      ...(full && r.bodyBase64 !== undefined && r.bodyBase64.length <= maxBody && { bodyBase64: r.bodyBase64 }),
      truncated: r.truncated,
      sizeBytes: r.sizeBytes
    }
  }
  const timings = x.response?.timings ?? x.timings
  if (timings) detail['timings'] = timings
  if (x.auth) detail['auth'] = x.auth
  if (x.assertions?.length) {
    const assertions = s.sanitize(x.assertions)
    detail['assertions'] = pii ? peopleAssertions(assertions, pii) : assertions
  }
  if (withHeaders && x.logs) detail['logs'] = pii ? pii.text(s.text(x.logs)) : s.text(x.logs)
  if (replayBlocked) detail['replayBlocked'] = replayBlocked

  return {
    created_at: x.createdAt,
    label: x.label ?? null,
    ref: x.ref ? JSON.stringify(x.ref) : null,
    method: x.method,
    url,
    status: x.status,
    error_code: x.errorCode,
    error_message: x.errorMessage ? s.text(x.errorMessage) : null,
    outcome: x.outcome ?? null,
    duration_ms: x.durationMs,
    size_bytes: x.sizeBytes,
    connector_id: x.connectorId,
    environment_id: x.environmentId,
    replayable: replayBlocked ? 0 : 1,
    detail: JSON.stringify(deepScrub(detail, s))
  }
}

function shapeReport(report: NewHistoryRun['report'], level: Exclude<HistoryLevel, 'off'>, s: SecretSanitizer, pii?: PiiMasker): string | null {
  if (!report) return null
  const parts = [report.meta, level !== 'metadata' ? report.headers : undefined, level === 'full' ? report.full : undefined]
  const merged = parts.reduce<Record<string, unknown> | null>(
    (acc, part) => (part && typeof part === 'object' ? { ...(acc ?? {}), ...(part as Record<string, unknown>) } : acc),
    null
  )
  if (!merged) return null
  // No relatório, as saídas dos nós são dado da resposta: a chave marcada vale (pii.sanitize).
  return JSON.stringify(deepScrub(pii ? pii.sanitize(s.sanitize(merged)) : s.sanitize(merged), s))
}

function toSummary(r: Selectable<HistoryRunTable>): HistoryRunSummary {
  return {
    id: r.id,
    createdAt: r.created_at,
    source: r.source as HistorySource,
    level: r.level as HistoryRunSummary['level'],
    title: r.title,
    outcome: r.outcome as HistoryOutcome,
    status: r.status,
    errorCode: r.error_code,
    durationMs: r.duration_ms,
    connectorId: r.connector_id,
    environmentId: r.environment_id,
    flowId: r.flow_id,
    exchangeCount: r.exchange_count,
    totals: r.totals ? JSON.parse(r.totals) : null,
    method: r.method as HttpMethod | null,
    url: r.url,
    replayOf: r.replay_of,
    bytes: r.bytes,
    remote: r.remote ? JSON.parse(r.remote) : null,
    agent: r.agent ? JSON.parse(r.agent) : null,
    origin: r.origin ? JSON.parse(r.origin) : null,
    profileId: r.profile_id ?? null,
    gitCommit: r.git_commit ?? null,
    gitBranch: r.git_branch ?? null,
    selection: r.selection ?? null
  }
}

/** Uma execução na história de um endpoint (EndpointHistoryRun no IPC). */
export interface EndpointRunRow {
  run: HistoryRunSummary
  outcome: HistoryOutcome
  totals: { passed: number; failed: number; error: number }
  tests: string[]
}

const SEVERITY: Record<string, number> = { error: 4, failed: 3, passed: 2, skipped: 1, excluded: 0, canceled: 4 }
/** O pior dos dois resultados (o mesmo cenário em dois ambientes vale pelo pior). */
const worse = (a: string | undefined, b: string): string => (a === undefined || (SEVERITY[b] ?? 0) > (SEVERITY[a] ?? 0) ? b : a)

function toResult(r: Selectable<HistoryResultTable>): TestResultRow {
  return {
    key: r.key,
    kind: r.kind as TestResultRow['kind'],
    label: r.label,
    environmentId: r.environment_id,
    outcome: r.outcome as ReportOutcome,
    durationMs: r.duration_ms,
    ...(r.reason && { reason: r.reason }),
    ...(r.message && { message: r.message })
  }
}

/** O resultado de um teste como vai para o disco: rótulo e mensagem pelo sanitizer e pela máscara de PII. */
function shapeResult(r: TestResultRow, s: SecretSanitizer, pii?: PiiMasker): Omit<HistoryResultTable, 'id' | 'run_id'> {
  const clean = (x: string) => (pii ? pii.text(s.text(x)) : s.text(x))
  return {
    key: scrub(r.key, s),
    kind: r.kind,
    label: scrub(r.label, s),
    environment_id: r.environmentId,
    outcome: r.outcome,
    duration_ms: r.durationMs,
    reason: r.reason ?? null,
    message: r.message ? clean(r.message).slice(0, 2000) : null
  }
}

function toExchange(r: Selectable<HistoryExchangeTable>): HistoryExchange {
  const detail = JSON.parse(r.detail) as Partial<HistoryExchange>
  return {
    id: r.id,
    seq: r.seq,
    createdAt: r.created_at,
    label: r.label,
    ref: r.ref ? JSON.parse(r.ref) : null,
    method: r.method as HttpMethod,
    url: r.url,
    status: r.status,
    errorCode: r.error_code,
    errorMessage: r.error_message,
    outcome: r.outcome as HistoryOutcome | null,
    durationMs: r.duration_ms,
    sizeBytes: r.size_bytes,
    connectorId: r.connector_id,
    environmentId: r.environment_id,
    replayable: r.replayable === 1,
    ...detail
  }
}

function cut(text: string, max: number): { text: string; cut: boolean } {
  return text.length > max ? { text: text.slice(0, max), cut: true } : { text, cut: false }
}

const containsMask = (text: string) => text.includes(SECRET_PLACEHOLDER) || text.includes(REDACTED)

/** Valores que o sanitizer conhece (segredos do workspace, tokens vistos), onde quer que estejam. */
function scrub(text: string, s: SecretSanitizer): string {
  return s.leaks(text) ? s.text(text) : text
}

function deepScrub<T>(value: T, s: SecretSanitizer): T {
  if (typeof value === 'string') return scrub(value, s) as T
  if (Array.isArray(value)) return value.map((v) => deepScrub(v, s)) as T
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, deepScrub(v, s)])) as T
  }
  return value
}

/** Corpo pelo sanitizer, mas com a formatação original quando nada mudou. */
function cleanBody(body: string, s: SecretSanitizer): string {
  const out = s.text(body)
  if (out === body) return body
  try {
    if (JSON.stringify(JSON.parse(out)) === JSON.stringify(JSON.parse(body))) return body
  } catch {
    // não é JSON: fica a versão do sanitizer
  }
  return out
}

/** Valor que é só uma referência {{VAR}} (ou "Bearer {{VAR}}"): o nome da variável, não o segredo. Fica como está. */
const isTemplate = (value: string) => /^\s*(?:(?:Bearer|Basic|Token|Digest)\s+)?\{\{[^{}]+\}\}\s*$/i.test(value)

function maskHeaderValue(h: HttpHeader): string {
  const name = h.name.trim().toLowerCase()
  return (SENSITIVE_HEADERS.has(name) || isSensitiveName(name)) && h.value && !isTemplate(h.value) ? SECRET_PLACEHOLDER : h.value
}

export function maskHeaders(headers: HttpHeader[]): HttpHeader[] {
  return headers.map((h) => ({ ...h, value: maskHeaderValue(h) }))
}

/** Parâmetros de query de nome sensível (api_key, access_token, sig...) viram o marcador. */
export function maskUrl(url: string): string {
  const q = url.indexOf('?')
  if (q < 0) return url
  const hash = url.indexOf('#', q)
  const end = hash < 0 ? url.length : hash
  return url.slice(0, q + 1) + maskForm(url.slice(q + 1, end)) + url.slice(end)
}

/** form-urlencoded, campo a campo, sem reordenar nem recodificar o resto. */
function maskForm(text: string): string {
  return text
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=')
      if (eq < 0) return pair
      let name = pair.slice(0, eq)
      let value = pair.slice(eq + 1)
      try {
        name = decodeURIComponent(name.replace(/\+/g, ' '))
        value = decodeURIComponent(value.replace(/\+/g, ' '))
      } catch {
        // Codificação quebrada: o nome cru decide.
      }
      return isSensitiveName(name) && value && !isTemplate(value) ? `${pair.slice(0, eq)}=${SECRET_PLACEHOLDER}` : pair
    })
    .join('&')
}

/**
 * Corpo como vai para o disco: campos JSON e de formulário com nome de credencial
 * (password, client_secret, token...) viram o marcador; {{VAR}} fica. Texto que não
 * é JSON nem formulário passa igual.
 */
export function maskBody(body: string): string {
  const trimmed = body.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return body
    }
    let changed = false
    const walk = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(walk)
      if (!value || typeof value !== 'object') return value
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => {
          if (isSensitiveName(k) && v !== null && v !== '' && typeof v !== 'object' && !(typeof v === 'string' && isTemplate(v))) {
            changed = true
            return [k, SECRET_PLACEHOLDER]
          }
          return [k, walk(v)]
        })
      )
    }
    const masked = walk(parsed)
    return changed ? JSON.stringify(masked, null, /\n\s/.test(trimmed) ? 2 : undefined) : body
  }
  return /^[^\s=&]+=[^\s]*$/.test(trimmed) ? maskForm(trimmed) : body
}

/** O SqliteDialect do Kysely espera a interface do better-sqlite3; o node:sqlite é quase igual. */
function kyselyAdapter(db: DatabaseSync): SqliteDatabase {
  return {
    close: () => db.close(),
    prepare(query) {
      const stmt = db.prepare(query)
      const args = (params: ReadonlyArray<unknown>) => params as SQLInputValue[]
      return {
        reader: stmt.columns().length > 0,
        all: (params) => stmt.all(...args(params)),
        run: (params) => stmt.run(...args(params)),
        iterate: (params) => stmt.iterate(...args(params))
      }
    }
  }
}
