// @ts-check
'use strict'

/**
 * Driver oficial vvpost-driver-oracle: adapter "oracle" sobre o node-oracledb no modo thin (JavaScript
 * puro, sem Instant Client), empacotado num arquivo só por scripts/build-driver.mjs.
 *
 * O host (database/gate.ts) já conferiu o SQL e manda em ctx.database o comando com :1, :2 na ordem
 * em que aparecem, os valores, se o comando só lê, o limite de linhas e o tempo. A leitura roda em
 * SET TRANSACTION READ ONLY e termina em ROLLBACK; o limite de linhas é lido pelo cursor (getRows),
 * e o tempo é o callTimeout da conexão.
 *
 * Transação de teste (ctx.database.session): os comandos do mesmo id rodam numa conexão só, dentro
 * de uma transação, cada um no seu savepoint; o que só lê volta ao savepoint no fim. DDL confirma a
 * transação sozinho no Oracle e é recusado dentro dela, como um bloco PL/SQL (pode ter COMMIT).
 */

const tls = require('node:tls')
const oracledb = require('oracledb')

// O modo thin usa o PEM de walletContent como ca, cert e key ao mesmo tempo, e o Node recusa um PEM sem chave
// privada como key. Para o conector que só traz o CA do servidor, o contexto fica só com o ca.
const createSecureContext = tls.createSecureContext
tls.createSecureContext = function (/** @type {any} */ options) {
  if (options && typeof options.key === 'string' && !/PRIVATE KEY/.test(options.key)) {
    const { cert, key, ...rest } = options
    return createSecureContext.call(this, rest)
  }
  return createSecureContext.call(this, options)
}

class OraError extends Error {
  /** @param {string} message @param {string} [code] */
  constructor(message, code) {
    super(message)
    this.code = code || 'ORACLE_ERROR'
  }
}

/** O erro do Oracle com o código que o VVPost entende. @param {any} err */
function translate(err) {
  if (err instanceof OraError) return err
  const message = String(err?.message ?? err)
  const num = Number(err?.errorNum) || 0
  let code = 'ORACLE_ERROR'
  if (num === 1017 || num === 28000 || num === 1005 || /ORA-01017|ORA-28000/.test(message)) code = 'AUTH_FAILED'
  else if (num === 1456 || /ORA-01456/.test(message)) code = 'READ_ONLY'
  else if (/NJS-123|DPI-1067|ORA-03156|call timeout/i.test(message)) code = 'TIMEOUT'
  else if (/ECONNREFUSED|NJS-503|ORA-12541/.test(message)) code = 'CONNECTION_REFUSED'
  else if (/NJS-500|NJS-501|NJS-511|ORA-12170|ETIMEDOUT|ENOTFOUND|ECONNRESET|NJS-003/.test(message)) code = 'NETWORK_ERROR'
  else if (/certificate|SSL|TLS/i.test(message) && /NJS-/.test(message)) code = 'TLS_FAILURE'
  else if (/NJS-515|NJS-516|ORA-12514/.test(message)) code = 'CONFIG_ERROR'
  return new OraError(message.replace(/\n+/g, ' ').trim(), code)
}

/** @param {any} conn */
function target(conn) {
  /** @type {URL} */
  let url
  try {
    url = new URL(conn.url)
  } catch {
    throw new OraError(`a baseUrl do conector não é uma URL (${conn.url})`, 'CONFIG_ERROR')
  }
  if (url.protocol !== 'oracle:') throw new OraError(`a baseUrl do conector precisa ser oracle://host:porta/servico (veio ${url.protocol}//)`, 'CONFIG_ERROR')
  const service = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!service) throw new OraError('falta o serviço na baseUrl (oracle://host:1521/FREEPDB1)', 'CONFIG_ERROR')
  const auth = conn.auth || {}
  const user = auth.username || decodeURIComponent(url.username) || ''
  if (!user) throw new OraError('falta o usuário do banco: use a auth basic do conector', 'CONFIG_ERROR')
  const protocol = (url.searchParams.get('protocol') || 'tcp').toLowerCase()
  if (protocol !== 'tcp' && protocol !== 'tcps') throw new OraError(`protocol inválido na baseUrl: ${protocol} (tcp ou tcps)`, 'CONFIG_ERROR')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const port = Number(url.port || (protocol === 'tcps' ? 2484 : 1521))
  return {
    user,
    password: String(auth.password ?? decodeURIComponent(url.password)),
    connectString: `${protocol === 'tcps' ? 'tcps://' : ''}${host}:${port}/${service}`,
    // TCPS: o CA do conector (e o certificado com a chave, no TLS mútuo) vai como walletContent; sem nada, os CAs do sistema.
    wallet: [conn.tls?.ca, conn.tls?.cert, conn.tls?.key].filter((v) => typeof v === 'string' && v.trim()).join('\n'),
    walletPassword: conn.tls?.passphrase
  }
}

/** Datas e números como o banco escreve: NUMBER com casas e números grandes como texto, datas como texto. */
const NLS = [
  "ALTER SESSION SET NLS_DATE_FORMAT = 'YYYY-MM-DD HH24:MI:SS'",
  "ALTER SESSION SET NLS_TIMESTAMP_FORMAT = 'YYYY-MM-DD HH24:MI:SS.FF'",
  "ALTER SESSION SET NLS_TIMESTAMP_TZ_FORMAT = 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM'",
  "ALTER SESSION SET NLS_NUMERIC_CHARACTERS = '.,'"
]

/** @param {any} meta */
function fetchType(meta) {
  const t = meta.dbType
  if (t === oracledb.DB_TYPE_NUMBER) {
    // Inteiro pequeno vira número; o resto (casas, NUMBER sem precisão, grande) vem como texto exato.
    if (meta.scale === 0 && meta.precision > 0 && meta.precision <= 15) return undefined
    // NUMBER sem precisão (o de COUNT(*) e das colunas identity) e inteiros grandes: número quando cabe sem perda.
    const whole = meta.scale === 0 || !meta.precision
    return { type: oracledb.STRING, converter: whole ? exactInteger : undefined }
  }
  // O modo thin lê datas como Date do JS (não segue o NLS): escritas aqui como o banco escreveria.
  if (t === oracledb.DB_TYPE_DATE) return { converter: (/** @type {Date | null} */ v) => dateText(v, 0) }
  if (t === oracledb.DB_TYPE_TIMESTAMP) return { converter: (/** @type {Date | null} */ v) => dateText(v, 3) }
  if (t === oracledb.DB_TYPE_TIMESTAMP_TZ || t === oracledb.DB_TYPE_TIMESTAMP_LTZ) {
    return { converter: (/** @type {Date | null} */ v) => (v instanceof Date ? v.toISOString() : v) }
  }
  if (t === oracledb.DB_TYPE_CLOB || t === oracledb.DB_TYPE_NCLOB) return { type: oracledb.STRING }
  if (t === oracledb.DB_TYPE_BLOB) return { type: oracledb.BUFFER }
  if (t === oracledb.DB_TYPE_INTERVAL_DS || t === oracledb.DB_TYPE_INTERVAL_YM) return { converter: intervalText }
  return undefined
}

/** DATE e TIMESTAMP sem fuso: o relógio da coluna, em AAAA-MM-DD HH:MM:SS. @param {Date | null} v @param {number} digits */
function dateText(v, digits) {
  if (!(v instanceof Date)) return v
  const p = (/** @type {number} */ n, w = 2) => String(n).padStart(w, '0')
  const day = `${p(v.getFullYear(), 4)}-${p(v.getMonth() + 1)}-${p(v.getDate())}`
  const time = `${p(v.getHours())}:${p(v.getMinutes())}:${p(v.getSeconds())}`
  return `${day} ${time}${digits ? `.${p(v.getMilliseconds(), 3)}` : ''}`
}

/** Texto de inteiro que cabe num número do JS vira número; o resto fica como veio. @param {string | null} v */
function exactInteger(v) {
  if (v === null || !/^-?\d+$/.test(v)) return v
  const n = Number(v)
  return Number.isSafeInteger(n) ? n : v
}

/** INTERVAL como o Oracle escreve: +02 03:04:05.000000 ou +01-06. @param {any} v */
function intervalText(v) {
  if (v === null || v === undefined) return v
  const pad = (/** @type {number} */ n, w = 2) => String(Math.abs(n)).padStart(w, '0')
  if ('years' in v) {
    const neg = v.years < 0 || v.months < 0
    return `${neg ? '-' : '+'}${pad(v.years)}-${pad(v.months)}`
  }
  const neg = v.days < 0 || v.hours < 0 || v.minutes < 0 || v.seconds < 0 || v.fseconds < 0
  const frac = pad(Math.round(Math.abs(v.fseconds || 0) / 1000), 6)
  return `${neg ? '-' : '+'}${pad(v.days)} ${pad(v.hours)}:${pad(v.minutes)}:${pad(v.seconds)}.${frac}`
}

/** O valor em JS: binário em hexadecimal, o resto como veio. @param {unknown} v */
function valueOf(v) {
  if (Buffer.isBuffer(v)) return `\\x${v.toString('hex')}`
  if (typeof v === 'bigint') return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString()
  return v
}

/** O tipo como o Oracle escreve (VARCHAR2, NUMBER...). @param {any} meta */
const typeName = (meta) => String(meta.dbTypeName || meta.dbType?.name || 'desconhecido').toLowerCase()

/** O valor de um parâmetro: o Oracle não tem booleano no SQL antes do 23ai, então 1 e 0. @param {unknown} v */
function bindOf(v) {
  if (v === undefined) return null
  if (typeof v === 'boolean') return v ? 1 : 0
  if (v !== null && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) return JSON.stringify(v)
  return v
}

/** O verbo do comando, sem os comentários. @param {string} sql */
function verbOf(sql) {
  const clean = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')
  return (/[A-Za-z]+/.exec(clean)?.[0] || '').toUpperCase()
}

const PLSQL = new Set(['BEGIN', 'DECLARE', 'CALL'])

/** O SQL como o Oracle aceita: sem o ; do fim (só o bloco PL/SQL termina em ;). @param {string} sql */
function clean(sql) {
  const text = sql.trim()
  return PLSQL.has(verbOf(text)) ? text : text.replace(/;\s*$/, '')
}

/** Conecta e prepara a sessão. @param {any} conn @param {any} db @param {number} timeoutMs */
async function connect(conn, db, timeoutMs) {
  const t = target(conn)
  /** @type {any} */
  let c
  try {
    c = await oracledb.getConnection({
      user: t.user,
      password: t.password,
      connectString: t.connectString,
      ...(t.wallet && { walletContent: t.wallet }),
      ...(t.walletPassword && { walletPassword: t.walletPassword }),
      connectTimeout: Math.max(1, Math.ceil(timeoutMs / 1000))
    })
  } catch (err) {
    throw translate(err)
  }
  try {
    c.callTimeout = Math.max(1, Math.floor(Number(db.timeoutMs) || timeoutMs))
    for (const sql of NLS) await c.execute(sql)
    return c
  } catch (err) {
    await c.close().catch(() => undefined)
    throw translate(err)
  }
}

/**
 * Roda o comando e lê pelo cursor até `limit` linhas (ou tudo, em lotes, na exportação).
 * @param {any} c @param {any} db
 * @param {{ limit: number, batch?: number, onFields?: (f: { name: string, type: string }[]) => Promise<void>, onBatch?: (rows: unknown[][]) => Promise<void> }} read
 */
async function execute(c, db, read) {
  const sql = clean(db.sql)
  const command = verbOf(sql)
  let r
  try {
    r = await c.execute(sql, (db.values || []).map(bindOf), { resultSet: true, outFormat: oracledb.OUT_FORMAT_ARRAY, fetchTypeHandler: fetchType, autoCommit: false })
  } catch (err) {
    throw translate(err)
  }
  if (!r.resultSet) {
    return { rows: [], fields: [], rowCount: r.rowsAffected ?? 0, truncated: false, command }
  }
  const metas = r.metaData || []
  const names = uniqueNames(metas.map((/** @type {any} */ m) => m.name))
  const fields = metas.map((/** @type {any} */ m, /** @type {number} */ i) => ({ name: names[i] ?? m.name, type: typeName(m) }))
  await read.onFields?.(fields)
  /** @type {unknown[][]} */
  const rows = []
  let seen = 0
  try {
    for (;;) {
      const want = read.batch ? read.batch : Math.min(read.limit - seen, 1000)
      if (want <= 0) break
      const got = await r.resultSet.getRows(want)
      if (!got.length) break
      const mapped = got.map((/** @type {unknown[]} */ row) => row.map(valueOf))
      seen += mapped.length
      if (read.batch) await read.onBatch?.(mapped)
      else rows.push(...mapped)
      if (got.length < want) break
    }
  } catch (err) {
    throw translate(err)
  } finally {
    await r.resultSet.close().catch(() => undefined)
  }
  return {
    rows: read.batch ? [] : rows.map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]]))),
    fields,
    rowCount: seen,
    truncated: false,
    command
  }
}

/** Coluna repetida ganha _2. @param {string[]} names */
function uniqueNames(names) {
  const taken = new Set()
  return names.map((name, i) => {
    let n = name || `COLUNA${i + 1}`
    for (let k = 2; taken.has(n); k++) n = `${name || `COLUNA${i + 1}`}_${k}`
    taken.add(n)
    return n
  })
}

/**
 * A transação só leitura do Oracle lê do instante em que começou e recusa (ORA-01466) a tabela criada ou
 * alterada há poucos segundos: tenta de novo por alguns segundos antes de devolver o erro.
 * @template T @param {() => Promise<T>} fn @param {AbortSignal | undefined} signal
 */
async function retryFresh(fn, signal) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (attempt >= 5 || signal?.aborted || !/ORA-01466/.test(String(/** @type {any} */ (err)?.message))) throw err
      await new Promise((r) => setTimeout(r, 1000))
    }
  }
}

/** Leitura em SET TRANSACTION READ ONLY, desfeita no fim; escrita confirmada (o ambiente liberou). @param {any} c @param {any} db */
async function run(c, db) {
  if (db.readOnly) {
    try {
      await c.execute('SET TRANSACTION READ ONLY')
    } catch (err) {
      throw translate(err)
    }
  }
  try {
    const data = await execute(c, db, { limit: db.rowLimit + 1 })
    if (!db.readOnly) await c.commit()
    const truncated = data.rows.length > db.rowLimit
    return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated }
  } finally {
    await c.rollback().catch(() => undefined)
  }
}

/** Exportação: o resultado inteiro, em lotes por ctx.emit, na transação só leitura. @param {any} c @param {any} db @param {any} ctx */
async function stream(c, db, ctx) {
  const size = Math.max(1, Math.floor(db.stream.batchRows || 1000))
  try {
    await c.execute('SET TRANSACTION READ ONLY')
  } catch (err) {
    throw translate(err)
  }
  try {
    const data = await execute(c, db, {
      limit: Number.MAX_SAFE_INTEGER,
      batch: size,
      onFields: async (fields) => {
        await ctx.emit({ fields })
      },
      onBatch: async (rows) => {
        await ctx.emit({ rows })
      }
    })
    return { rows: [], fields: data.fields, rowCount: data.rowCount, truncated: false, command: data.command }
  } finally {
    await c.rollback().catch(() => undefined)
  }
}

// ── Transação de teste ──────────────────────────────────────────────────────────────────────

const SESSION_IDLE_MS = 5 * 60 * 1000
/** Comandos que confirmam a transação sozinhos no Oracle (DDL) ou podem confirmar (PL/SQL). */
const IMPLICIT_COMMIT = new Set(['CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'RENAME', 'GRANT', 'REVOKE', 'COMMENT', 'ANALYZE', 'AUDIT', 'NOAUDIT', 'FLASHBACK', 'PURGE', 'ASSOCIATE', 'DISASSOCIATE', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'SET', 'LOCK', 'BEGIN', 'DECLARE', 'CALL'])

/** @type {Map<string, { c: any, queue: Promise<unknown>, n: number, wrote: boolean, timer: NodeJS.Timeout | null, closed: boolean }>} */
const sessions = new Map()
const dead = new Set()

/** @param {string} id @param {boolean} [ended] */
function closeSession(id, ended) {
  const s = sessions.get(id)
  if (!s) return
  sessions.delete(id)
  if (!ended) {
    dead.add(id)
    if (dead.size > 1000) dead.delete(dead.values().next().value)
  }
  s.closed = true
  if (s.timer) clearTimeout(s.timer)
  // Fechar sem COMMIT desfaz a transação.
  s.c.rollback().catch(() => undefined).finally(() => s.c.close().catch(() => undefined))
}

/** @param {any} ctx @param {any} db */
async function runInSession(ctx, db) {
  const id = String(db.session.id)
  if (dead.has(id)) throw new OraError('a transação de teste caiu (a conexão com o banco fechou ou ficou parada): o que ela fez já foi desfeito', 'NETWORK_ERROR')
  const verb = verbOf(db.sql)
  if (IMPLICIT_COMMIT.has(verb)) {
    throw new OraError(
      PLSQL.has(verb)
        ? `${verb} não cabe na transação de teste: um COMMIT dentro do PL/SQL confirmaria a transação (rode fora dela)`
        : `no Oracle, ${verb} confirma ou mexe na transação sozinho: ele não cabe na transação de teste (rode fora dela)`,
      'CONFIG_ERROR'
    )
  }
  let s = sessions.get(id)
  if (!s) {
    if (!ctx.connection) throw new OraError('escolha um conector com a baseUrl do banco (ex.: oracle://localhost:1521/FREEPDB1)', 'CONFIG_ERROR')
    const c = await connect(ctx.connection, db, ctx.timeoutMs)
    if (sessions.has(id)) await c.close().catch(() => undefined)
    else sessions.set(id, { c, queue: Promise.resolve(), n: 0, wrote: false, timer: null, closed: false })
    s = /** @type {any} */ (sessions.get(id))
  }
  const session = /** @type {NonNullable<typeof s>} */ (s)
  const work = session.queue.then(async () => {
    if (session.closed) throw new OraError('a transação de teste caiu (a conexão com o banco fechou): o que ela fez já foi desfeito', 'NETWORK_ERROR')
    if (session.timer) clearTimeout(session.timer)
    session.c.callTimeout = Math.max(1, Math.floor(Number(db.timeoutMs) || ctx.timeoutMs))
    const sp = `vv_${++session.n}`
    try {
      await session.c.execute(`SAVEPOINT ${sp}`)
    } catch (err) {
      closeSession(id)
      throw translate(err)
    }
    try {
      const data = await execute(session.c, db, { limit: db.rowLimit + 1 })
      if (db.readOnly) await session.c.execute(`ROLLBACK TO SAVEPOINT ${sp}`)
      else if (session.c.transactionInProgress) session.wrote = true
      // Depois de uma escrita, a transação segue aberta; se não, algo a confirmou.
      if (session.wrote && session.c.transactionInProgress === false) {
        closeSession(id)
        throw new OraError('o comando confirmou a transação de teste: o que veio antes dele ficou no banco', 'CONFIG_ERROR')
      }
      return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated: data.rows.length > db.rowLimit }
    } catch (err) {
      const e = translate(err)
      if (!session.closed) {
        try {
          await session.c.execute(`ROLLBACK TO SAVEPOINT ${sp}`)
        } catch {
          closeSession(id)
        }
      }
      throw e
    } finally {
      if (!session.closed) {
        session.timer = setTimeout(() => closeSession(id), SESSION_IDLE_MS)
        session.timer.unref()
      }
    }
  })
  session.queue = work.catch(() => undefined)
  return work
}

/** Fim da transação de teste: ROLLBACK e fecha. @param {any} db */
async function endSession(db) {
  const id = String(db.session.id)
  dead.delete(id)
  const s = sessions.get(id)
  const done = { rows: [], fields: [], rowCount: 0, truncated: false, command: 'ROLLBACK' }
  if (!s) return done
  await s.queue.catch(() => undefined)
  sessions.delete(id)
  s.closed = true
  if (s.timer) clearTimeout(s.timer)
  try {
    await s.c.rollback()
  } finally {
    await s.c.close().catch(() => undefined)
    dead.delete(id)
  }
  return done
}

/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  adapters: {
    oracle: {
      async send(ctx) {
        const db = /** @type {any} */ (ctx).database
        if (!db) throw new OraError('o driver só roda pelo VVPost (falta ctx.database)', 'CONFIG_ERROR')
        if (db.session?.end) {
          const data = await endSession(db)
          ctx.log('transação de teste desfeita (ROLLBACK)')
          return { data, status: 200, headers: {} }
        }
        const started = Date.now()
        if (db.session && !db.stream) {
          const data = await runInSession(ctx, db)
          ctx.log(`${data.command || 'consulta'}: ${data.rowCount} linha(s) em ${Date.now() - started} ms, na transação de teste`)
          return { data, status: 200, headers: {} }
        }
        if (!ctx.connection) throw new OraError('escolha um conector com a baseUrl do banco (ex.: oracle://localhost:1521/FREEPDB1)', 'CONFIG_ERROR')
        const c = await connect(ctx.connection, db, ctx.timeoutMs)
        const onAbort = () => {
          c.break().catch(() => undefined)
        }
        ctx.signal?.addEventListener('abort', onAbort, { once: true })
        try {
          const data = await retryFresh(() => (db.stream ? stream(c, db, ctx) : run(c, db)), ctx.signal)
          ctx.log(`${data.command || 'consulta'}: ${data.rowCount} linha(s) em ${Date.now() - started} ms`)
          return { data, status: 200, headers: {} }
        } finally {
          ctx.signal?.removeEventListener('abort', onAbort)
          await c.close().catch(() => undefined)
        }
      }
    }
  }
}
