// @ts-check
'use strict'

/**
 * Driver oficial vvpost-driver-mongodb: adapter "mongodb" sobre o driver oficial do MongoDB para
 * Node.js, empacotado num arquivo só por scripts/build-driver.mjs.
 *
 * O host (database/mongo.ts e gate.ts) já leu a consulta (a forma do shell ou o documento do comando),
 * trocou os :nome pelos valores e conferiu se o comando só lê: ctx.database.sql chega como o documento
 * do comando em EJSON. O MongoDB não tem transação só leitura; a trava é a lista de comandos de leitura
 * do host. O limite de linhas é lido pelo cursor (getMore só até o limite, depois killCursors) e o tempo
 * é o maxTimeMS do comando no servidor, com o socketTimeoutMS da conexão de reserva (na exportação, por lote).
 *
 * Transação de teste (ctx.database.session): os comandos do mesmo id rodam numa sessão do MongoDB, dentro
 * de uma transação (precisa de replica set ou cluster com shards); o fim aborta a transação. O MongoDB não
 * tem savepoint e um erro dentro da transação a aborta: aí a sessão fecha e os próximos nós dizem que caiu.
 */

const { BSON, MongoClient } = require('mongodb')

const { EJSON } = BSON

class MongoDriverError extends Error {
  /** @param {string} message @param {string} code */
  constructor(message, code) {
    super(message)
    this.code = code
  }
}

/** O erro do MongoDB com o código que o VVPost entende. @param {any} err */
function translate(err) {
  if (err instanceof MongoDriverError) return err
  const message = String(err?.message ?? err).replace(/\n+/g, ' ').trim()
  const name = String(err?.name ?? '')
  const codeName = err?.codeName ? String(err.codeName) : ''
  let code = 'MONGO_ERROR'
  if (err?.code === 18 || codeName === 'AuthenticationFailed' || /Authentication failed/i.test(message)) code = 'AUTH_FAILED'
  else if (err?.code === 50 || codeName === 'MaxTimeMSExpired' || name === 'MongoOperationTimeoutError' || /timed out|operation exceeded time limit/i.test(message)) code = 'TIMEOUT'
  else if (/ECONNREFUSED/.test(message)) code = 'CONNECTION_REFUSED'
  else if (/certificate|self[- ]signed|SSL|TLS/i.test(message) && !/EJSON/.test(message)) code = 'TLS_FAILURE'
  else if (/ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|EHOSTUNREACH|MongoNetworkError|Server selection/i.test(`${name} ${message}`)) code = 'NETWORK_ERROR'
  else if (name === 'MongoParseError' || name === 'MongoInvalidArgumentError' || name === 'MongoAPIError') code = 'CONFIG_ERROR'
  const text = codeName && !message.includes(codeName) ? `${message} (${codeName})` : message
  return new MongoDriverError(text, code)
}

/** A URL do conector, as opções do cliente e o banco. @param {any} conn @param {number} timeoutMs */
function target(conn, timeoutMs) {
  /** @type {URL} */
  let url
  try {
    url = new URL(conn.url)
  } catch {
    throw new MongoDriverError(`a baseUrl do conector não é uma URL (${conn.url}): use mongodb://host:27017/banco ou mongodb+srv://cluster.exemplo.net/banco`, 'CONFIG_ERROR')
  }
  if (url.protocol !== 'mongodb:' && url.protocol !== 'mongodb+srv:') {
    throw new MongoDriverError(`a baseUrl do conector precisa ser mongodb://host:27017/banco ou mongodb+srv://... (veio ${url.protocol}//)`, 'CONFIG_ERROR')
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''))
  if (!database) throw new MongoDriverError('falta o banco na baseUrl (mongodb://host:27017/banco)', 'CONFIG_ERROR')
  const auth = conn.auth || {}
  const username = auth.username || decodeURIComponent(url.username) || ''
  const password = auth.password ?? decodeURIComponent(url.password)
  // Usuário e senha vão nas opções (não na URL), para não depender de escapar os caracteres.
  const uri = `${url.protocol}//${url.host}/${encodeURIComponent(database)}${url.search}`
  const tls = conn.tls || {}
  const ms = Math.max(1000, Math.floor(timeoutMs))
  return {
    uri,
    database,
    options: /** @type {import('mongodb').MongoClientOptions} */ ({
      ...(username && { auth: { username, password: String(password ?? '') } }),
      appName: 'VVPost',
      // int64 volta como bigint: o plain() devolve número quando cabe sem perda e texto quando não.
      useBigInt64: true,
      maxPoolSize: 1,
      minPoolSize: 0,
      serverSelectionTimeoutMS: ms,
      connectTimeoutMS: ms,
      socketTimeoutMS: ms + 2000,
      monitorCommands: false,
      ...(tls.ca && { ca: tls.ca }),
      ...(tls.cert && { cert: tls.cert }),
      ...(tls.key && { key: tls.key }),
      ...(tls.passphrase && { passphrase: tls.passphrase }),
    })
  }
}

/** Conecta (o cliente faz o handshake e a autenticação aqui). @param {any} conn @param {any} db @param {number} timeoutMs */
async function connect(conn, db, timeoutMs) {
  const t = target(conn, Number(db.timeoutMs) || timeoutMs)
  let client
  try {
    client = new MongoClient(t.uri, t.options)
  } catch (err) {
    throw translate(err)
  }
  try {
    await client.connect()
  } catch (err) {
    await client.close(true).catch(() => undefined)
    throw translate(err)
  }
  return { client, database: t.database }
}

// ── Valores ─────────────────────────────────────────────────────────────────────────────────

/** O valor BSON em JS que a grade e a exportação entendem. @param {any} v @returns {unknown} */
function plain(v) {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString()
  if (Array.isArray(v)) return v.map(plain)
  if (typeof v === 'bigint') return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString()
  if (typeof v !== 'object') return v
  switch (v._bsontype) {
    case 'ObjectId':
      return v.toHexString()
    case 'Decimal128':
      return v.toString()
    case 'Long': {
      const n = v.toNumber()
      return Number.isSafeInteger(n) ? n : v.toString()
    }
    case 'Int32':
    case 'Double':
      return v.valueOf()
    case 'Binary':
      if (v.sub_type === 4 && v.buffer?.length === 16) return v.toUUID().toHexString(true)
      return `\\x${Buffer.from(v.buffer).toString('hex')}`
    case 'Timestamp':
      return `Timestamp(${v.t ?? v.high}, ${v.i ?? v.low})`
    case 'BSONRegExp':
      return `/${v.pattern}/${v.options}`
    case 'Code':
    case 'MinKey':
    case 'MaxKey':
    case 'DBRef':
    case 'BSONSymbol':
      return EJSON.serialize(v, { relaxed: true })
    default:
      break
  }
  if (v instanceof RegExp) return String(v)
  if (Buffer.isBuffer(v)) return `\\x${v.toString('hex')}`
  /** @type {Record<string, unknown>} */
  const out = {}
  for (const [k, x] of Object.entries(v)) out[k] = plain(x)
  return out
}

/** O tipo BSON como o MongoDB escreve ($type). @param {any} v */
function bsonType(v) {
  if (v === null || v === undefined) return 'null'
  if (v instanceof Date) return 'date'
  if (Array.isArray(v)) return 'array'
  if (typeof v === 'string') return 'string'
  if (typeof v === 'boolean') return 'bool'
  if (typeof v === 'number') return Number.isInteger(v) && Math.abs(v) < 2 ** 31 ? 'int' : 'double'
  if (typeof v === 'bigint') return 'long'
  const t = v._bsontype
  const map = /** @type {Record<string, string>} */ ({ ObjectId: 'objectId', Decimal128: 'decimal', Long: 'long', Int32: 'int', Double: 'double', Binary: 'binData', Timestamp: 'timestamp', BSONRegExp: 'regex', Code: 'javascript', MinKey: 'minKey', MaxKey: 'maxKey', DBRef: 'dbPointer' })
  if (t && map[t]) return map[t]
  if (v instanceof RegExp) return 'regex'
  return 'object'
}

/**
 * As colunas de um lote de documentos: as chaves de primeiro nível na ordem em que aparecem, com o tipo
 * do primeiro valor que não é nulo. @param {any[]} docs @param {{ name: string, type: string }[]} [known]
 */
function fieldsOf(docs, known = []) {
  const fields = [...known]
  const at = new Map(fields.map((f, i) => [f.name, i]))
  for (const doc of docs) {
    for (const [k, v] of Object.entries(doc)) {
      const i = at.get(k)
      if (i === undefined) {
        at.set(k, fields.length)
        fields.push({ name: k, type: bsonType(v) })
      } else if (fields[i].type === 'null' && v !== null && v !== undefined) fields[i] = { name: k, type: bsonType(v) }
    }
  }
  return fields
}

// ── Comandos ────────────────────────────────────────────────────────────────────────────────

/** Comandos que devolvem cursor (lidos aos poucos, até o limite). */
const CURSOR = new Set(['find', 'aggregate', 'listCollections', 'listIndexes', 'listSearchIndexes'])
const META = new Set(['ok', '$clusterTime', 'operationTime', 'electionId', 'opTime', '$gleStats', 'lastCommittedOpTime', '$configServerState'])

/** O limite de tempo no servidor, se o comando não trouxe o dele. @param {Record<string, any>} cmd @param {any} db */
function withTime(cmd, db) {
  if (cmd.maxTimeMS === undefined && Number(db.timeoutMs) > 0) cmd.maxTimeMS = Math.floor(Number(db.timeoutMs))
  return cmd
}

/** @param {string} sql */
function parseCommand(sql) {
  try {
    // relaxed: false guarda NumberLong e NumberDecimal exatos (o relaxado viraria número do JS).
    const cmd = EJSON.parse(sql, { relaxed: false })
    if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) throw new Error('não é um documento')
    return /** @type {Record<string, any>} */ (cmd)
  } catch (err) {
    throw new MongoDriverError(`o comando não é um documento EJSON: ${/** @type {Error} */ (err).message}`, 'CONFIG_ERROR')
  }
}

/**
 * Roda o comando e lê pelo cursor até `limit` documentos (ou tudo, em lotes, na exportação).
 * @param {import('mongodb').Db} database @param {Record<string, any>} cmd
 * @param {{ limit: number, batch?: number, session?: import('mongodb').ClientSession, onFields?: (f: { name: string, type: string }[]) => Promise<void>, onBatch?: (rows: unknown[][]) => Promise<void> }} read
 */
async function execute(database, cmd, read) {
  const verb = Object.keys(cmd)[0] ?? ''
  const opts = read.session ? { session: read.session } : {}
  if (CURSOR.has(verb) && !cmd.explain) {
    const size = Math.max(1, Math.min(read.batch ?? read.limit, read.batch ?? 1000))
    if (verb === 'find') cmd.batchSize ??= size
    else cmd.cursor = { ...(cmd.cursor ?? {}), batchSize: cmd.cursor?.batchSize ?? size }
    let cursor
    try {
      cursor = database.runCursorCommand(cmd, opts).setBatchSize(size)
    } catch (err) {
      throw translate(err)
    }
    /** @type {any[]} */
    const docs = []
    /** @type {{ name: string, type: string }[] | null} */
    let fields = null
    let seen = 0
    /** @type {any[]} */
    let pending = []
    const flush = async () => {
      if (!pending.length) return
      if (!fields) {
        fields = fieldsOf(pending)
        await read.onFields?.(fields)
      }
      const names = /** @type {{ name: string }[]} */ (fields).map((f) => f.name)
      await read.onBatch?.(pending.map((d) => names.map((n) => (n in d ? plain(d[n]) : null))))
      pending = []
    }
    try {
      for (;;) {
        if (!read.batch && seen >= read.limit) break
        const doc = await cursor.next()
        if (!doc) break
        seen++
        if (read.batch) {
          pending.push(doc)
          if (pending.length >= read.batch) await flush()
        } else docs.push(doc)
      }
      if (read.batch) {
        await flush()
        if (!fields) {
          fields = []
          await read.onFields?.(fields)
        }
      }
    } catch (err) {
      throw translate(err)
    } finally {
      await cursor.close().catch(() => undefined)
    }
    const cols = read.batch ? /** @type {any} */ (fields) : fieldsOf(docs)
    return {
      rows: docs.map((d) => /** @type {Record<string, unknown>} */ (plain(d))),
      fields: cols,
      rowCount: seen,
      truncated: false,
      command: verb
    }
  }
  /** @type {any} */
  let res
  try {
    res = await database.command(cmd, opts)
  } catch (err) {
    throw translate(err)
  }
  const errors = res.writeErrors?.length ? res.writeErrors : res.writeConcernError ? [res.writeConcernError] : []
  if (errors.length) {
    const first = errors[0]
    throw new MongoDriverError(`${first.errmsg ?? first.message ?? 'erro na escrita'}${first.code ? ` (código ${first.code})` : ''}${errors.length > 1 ? ` e mais ${errors.length - 1} erro(s)` : ''}`, 'MONGO_ERROR')
  }
  /** @type {any[]} */
  let docs
  let rowCount
  if (verb === 'distinct') {
    docs = (res.values ?? []).map((/** @type {unknown} */ v) => ({ [String(cmd.key)]: v }))
    rowCount = docs.length
  } else {
    /** @type {Record<string, unknown>} */
    const doc = {}
    for (const [k, v] of Object.entries(res)) if (!META.has(k)) doc[k] = v
    docs = [doc]
    rowCount = typeof res.n === 'number' && ['insert', 'update', 'delete', 'findAndModify'].includes(verb) ? res.n : 1
  }
  if (read.batch) {
    const fields = fieldsOf(docs)
    await read.onFields?.(fields)
    await read.onBatch?.(docs.map((d) => fields.map((f) => (f.name in d ? plain(d[f.name]) : null))))
    return { rows: [], fields, rowCount: docs.length, truncated: false, command: verb }
  }
  const limited = docs.slice(0, read.limit)
  return { rows: limited.map((d) => /** @type {Record<string, unknown>} */ (plain(d))), fields: fieldsOf(limited), rowCount, truncated: false, command: verb }
}

/** Consulta avulsa: lê até o limite + 1 para saber se cortou. @param {import('mongodb').Db} database @param {any} db */
async function run(database, db) {
  const data = await execute(database, withTime(parseCommand(db.sql), db), { limit: db.rowLimit + 1 })
  const truncated = data.rows.length > db.rowLimit
  return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated }
}

/** Exportação: o resultado inteiro, em lotes por ctx.emit. @param {import('mongodb').Db} database @param {any} db @param {any} ctx */
async function stream(database, db, ctx) {
  const size = Math.max(1, Math.floor(db.stream.batchRows || 1000))
  const data = await execute(database, parseCommand(db.sql), {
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
}

// ── Transação de teste ──────────────────────────────────────────────────────────────────────

const SESSION_IDLE_MS = 5 * 60 * 1000
/** Comandos que mexem na própria transação ou na sessão. */
const TRANSACTION_COMMANDS = new Set(['committransaction', 'aborttransaction', 'startsession', 'endsessions', 'killsessions', 'killallsessions', 'refreshsessions'])

/** @type {Map<string, { client: MongoClient, database: import('mongodb').Db, session: import('mongodb').ClientSession, queue: Promise<unknown>, timer: NodeJS.Timeout | null, closed: boolean }>} */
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
  // Fechar sem commit desfaz a transação.
  s.session
    .abortTransaction()
    .catch(() => undefined)
    .finally(() => s.session.endSession().catch(() => undefined).finally(() => s.client.close(true).catch(() => undefined)))
}

/** @param {any} ctx @param {any} db */
async function runInSession(ctx, db) {
  const id = String(db.session.id)
  if (dead.has(id)) throw new MongoDriverError('a transação de teste caiu (um comando falhou dentro dela ou a conexão fechou): o que ela fez já foi desfeito', 'NETWORK_ERROR')
  const cmd = withTime(parseCommand(db.sql), db)
  const verb = Object.keys(cmd)[0] ?? ''
  if (TRANSACTION_COMMANDS.has(verb.toLowerCase())) throw new MongoDriverError(`${verb} mexe na transação: ele não cabe na transação de teste`, 'CONFIG_ERROR')
  let s = sessions.get(id)
  if (!s) {
    if (!ctx.connection) throw new MongoDriverError('escolha um conector com a baseUrl do banco (ex.: mongodb://localhost:27017/banco)', 'CONFIG_ERROR')
    const { client, database: name } = await connect(ctx.connection, db, ctx.timeoutMs)
    const database = client.db(name)
    /** @type {any} */
    let hello
    try {
      hello = await database.command({ hello: 1 })
    } catch (err) {
      await client.close(true).catch(() => undefined)
      throw translate(err)
    }
    if (!hello.setName && hello.msg !== 'isdbgrid') {
      await client.close(true).catch(() => undefined)
      throw new MongoDriverError('a transação de teste do MongoDB precisa de replica set ou de cluster com shards: este servidor é standalone', 'CONFIG_ERROR')
    }
    const session = client.startSession()
    session.startTransaction({ readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } })
    if (sessions.has(id)) {
      await session.endSession().catch(() => undefined)
      await client.close(true).catch(() => undefined)
    } else sessions.set(id, { client, database, session, queue: Promise.resolve(), timer: null, closed: false })
    s = /** @type {any} */ (sessions.get(id))
  }
  const state = /** @type {NonNullable<typeof s>} */ (s)
  const work = state.queue.then(async () => {
    if (state.closed) throw new MongoDriverError('a transação de teste caiu (a conexão com o banco fechou): o que ela fez já foi desfeito', 'NETWORK_ERROR')
    if (state.timer) clearTimeout(state.timer)
    try {
      const data = await execute(state.database, cmd, { limit: db.rowLimit + 1, session: state.session })
      return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated: data.rows.length > db.rowLimit }
    } catch (err) {
      // Sem savepoint no MongoDB: o erro aborta a transação inteira.
      closeSession(id)
      const e = translate(err)
      throw new MongoDriverError(`${e.message}. No MongoDB um erro aborta a transação de teste: o que veio antes foi desfeito`, e.code)
    } finally {
      if (!state.closed) {
        state.timer = setTimeout(() => closeSession(id), SESSION_IDLE_MS)
        state.timer.unref()
      }
    }
  })
  state.queue = work.catch(() => undefined)
  return work
}

/** Fim da transação de teste: abortTransaction e fecha. @param {any} db */
async function endSession(db) {
  const id = String(db.session.id)
  dead.delete(id)
  const s = sessions.get(id)
  const done = { rows: [], fields: [], rowCount: 0, truncated: false, command: 'abortTransaction' }
  if (!s) return done
  await s.queue.catch(() => undefined)
  sessions.delete(id)
  s.closed = true
  if (s.timer) clearTimeout(s.timer)
  try {
    await s.session.abortTransaction()
  } finally {
    await s.session.endSession().catch(() => undefined)
    await s.client.close(true).catch(() => undefined)
    dead.delete(id)
  }
  return done
}

/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  adapters: {
    mongodb: {
      async send(ctx) {
        const db = /** @type {any} */ (ctx).database
        if (!db) throw new MongoDriverError('o driver só roda pelo VVPost (falta ctx.database)', 'CONFIG_ERROR')
        if (db.session?.end) {
          const data = await endSession(db)
          ctx.log('transação de teste desfeita (abortTransaction)')
          return { data, status: 200, headers: {} }
        }
        const started = Date.now()
        if (db.session && !db.stream) {
          const data = await runInSession(ctx, db)
          ctx.log(`${data.command || 'comando'}: ${data.rowCount} documento(s) em ${Date.now() - started} ms, na transação de teste`)
          return { data, status: 200, headers: {} }
        }
        if (!ctx.connection) throw new MongoDriverError('escolha um conector com a baseUrl do banco (ex.: mongodb://localhost:27017/banco)', 'CONFIG_ERROR')
        const { client, database } = await connect(ctx.connection, db, ctx.timeoutMs)
        const onAbort = () => {
          client.close(true).catch(() => undefined)
        }
        ctx.signal?.addEventListener('abort', onAbort, { once: true })
        try {
          const data = db.stream ? await stream(client.db(database), db, ctx) : await run(client.db(database), db)
          ctx.log(`${data.command || 'comando'}: ${data.rowCount} documento(s) em ${Date.now() - started} ms`)
          return { data, status: 200, headers: {} }
        } catch (err) {
          if (ctx.signal?.aborted) throw new MongoDriverError('cancelado', 'ABORTED')
          throw err
        } finally {
          ctx.signal?.removeEventListener('abort', onAbort)
          await client.close(true).catch(() => undefined)
        }
      }
    }
  }
}
