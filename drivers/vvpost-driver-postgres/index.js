// @ts-check
'use strict'

/**
 * Driver oficial vvpost-driver-postgres: adapter "postgres" que fala o protocolo do Postgres
 * direto (versão 3, sem dependências), baixado sob demanda pelo VVPost.
 *
 * O host (database/gate.ts) já conferiu o SQL e manda em ctx.database o comando com $1, $2, os
 * valores, se a transação é só leitura, o limite de linhas e o tempo. Aqui: conecta ao host do
 * conector (TLS pelo sslmode), autentica (SCRAM-SHA-256, MD5 ou texto), roda o comando pelo
 * protocolo estendido e devolve { rows, fields, rowCount, truncated, command }. Leitura roda
 * dentro de BEGIN READ ONLY e termina em ROLLBACK, com default_transaction_read_only na sessão.
 *
 * Transação de teste (ctx.database.session, do database.rollback do fluxo): os comandos do mesmo id
 * rodam numa conexão só, aberta com BEGIN, um de cada vez, cada um no seu savepoint (o que só lê, com
 * transaction_read_only no savepoint). session.end faz ROLLBACK e fecha. A conexão que cai, ou fica
 * parada além de SESSION_IDLE_MS, é desfeita pelo próprio banco.
 */

const crypto = require('node:crypto')
const net = require('node:net')
const tls = require('node:tls')

class PgError extends Error {
  /** @param {string} message @param {string} [code] @param {Record<string, string>} [fields] */
  constructor(message, code, fields) {
    super(message)
    this.code = code || 'PG_ERROR'
    this.fields = fields
  }
}

// ── Escrita das mensagens ──────────────────────────────────────────────────────────────────

/** @param {string | null} type @param {Buffer[]} parts */
function message(type, parts) {
  const body = Buffer.concat(parts)
  const len = Buffer.alloc(4)
  len.writeInt32BE(body.length + 4)
  return type ? Buffer.concat([Buffer.from(type, 'latin1'), len, body]) : Buffer.concat([len, body])
}
const cstr = (/** @type {string} */ s) => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])])
const int16 = (/** @type {number} */ n) => {
  const b = Buffer.alloc(2)
  b.writeInt16BE(n)
  return b
}
const int32 = (/** @type {number} */ n) => {
  const b = Buffer.alloc(4)
  b.writeInt32BE(n)
  return b
}

/** Valor de parâmetro em formato texto (null vira -1 no Bind). */
function paramText(/** @type {unknown} */ v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'boolean') return v ? 't' : 'f'
  if (v instanceof Date) return v.toISOString()
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

// ── Leitura das mensagens ──────────────────────────────────────────────────────────────────

class Connection {
  /** @param {net.Socket} socket @param {{ deadline: number, signal?: AbortSignal }} limits */
  constructor(socket, limits) {
    this.socket = socket
    this.limits = limits
    /** @type {Buffer} */
    this.buffer = Buffer.alloc(0)
    /** @type {{ type: string, body: Buffer }[]} */
    this.queue = []
    /** @type {((m: { type: string, body: Buffer } | Error) => void) | null} */
    this.waiter = null
    /** @type {Error | null} */
    this.failure = null
    this.attach(socket)
  }

  /** @param {net.Socket} socket */
  attach(socket) {
    this.socket = socket
    socket.on('data', (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk])
      while (this.buffer.length >= 5) {
        const len = this.buffer.readInt32BE(1)
        if (this.buffer.length < len + 1) break
        const msg = { type: String.fromCharCode(this.buffer[0] ?? 0), body: this.buffer.subarray(5, len + 1) }
        this.buffer = this.buffer.subarray(len + 1)
        this.push(msg)
      }
    })
    socket.on('error', (err) => this.fail(new PgError(`conexão com o banco falhou: ${err.message}`, 'NETWORK_ERROR')))
    socket.on('close', () => this.fail(new PgError('o banco fechou a conexão', 'NETWORK_ERROR')))
  }

  /** @param {{ type: string, body: Buffer } | Error} msg */
  push(msg) {
    const w = this.waiter
    if (w) {
      this.waiter = null
      w(msg)
    } else if (!(msg instanceof Error)) this.queue.push(msg)
  }

  /** @param {Error} err */
  fail(err) {
    if (this.failure) return
    this.failure = err
    this.push(err)
  }

  /** @returns {Promise<{ type: string, body: Buffer }>} */
  next() {
    const queued = this.queue.shift()
    if (queued) return Promise.resolve(queued)
    if (this.failure) return Promise.reject(this.failure)
    return new Promise((resolve, reject) => {
      const left = this.limits.deadline - Date.now()
      const timer = setTimeout(() => {
        this.waiter = null
        this.socket.destroy()
        reject(new PgError('o banco não respondeu a tempo', 'TIMEOUT'))
      }, Math.max(left, 1))
      const onAbort = () => {
        clearTimeout(timer)
        this.waiter = null
        this.socket.destroy()
        reject(new PgError('consulta cancelada', 'ABORTED'))
      }
      this.limits.signal?.addEventListener('abort', onAbort, { once: true })
      this.waiter = (m) => {
        clearTimeout(timer)
        this.limits.signal?.removeEventListener('abort', onAbort)
        if (m instanceof Error) reject(m)
        else resolve(m)
      }
    })
  }

  /** @param {Buffer} data */
  write(data) {
    this.socket.write(data)
  }

  /** Próxima mensagem que não é aviso; ErrorResponse vira exceção (depois de esperar o ReadyForQuery, se pedido). */
  async expect() {
    for (;;) {
      const msg = await this.next()
      if (msg.type === 'N' || msg.type === 'S' || msg.type === 'K' || msg.type === 'A') continue
      return msg
    }
  }

  /** Lê até o ReadyForQuery (Z), descartando o resto; devolve o primeiro erro, se houve. */
  async drain() {
    /** @type {PgError | null} */
    let error = null
    for (;;) {
      const msg = await this.expect()
      if (msg.type === 'E' && !error) error = errorFrom(msg.body)
      if (msg.type === 'Z') return error
    }
  }
}

/** Campos de ErrorResponse: S severidade, C SQLSTATE, M mensagem, D detalhe, H dica, P posição. */
function errorFrom(/** @type {Buffer} */ body) {
  /** @type {Record<string, string>} */
  const fields = {}
  let i = 0
  while (i < body.length && body[i] !== 0) {
    const code = String.fromCharCode(body[i] ?? 0)
    const end = body.indexOf(0, i + 1)
    fields[code] = body.subarray(i + 1, end).toString('utf8')
    i = end + 1
  }
  const parts = [fields['M'] || 'erro do banco']
  if (fields['D']) parts.push(fields['D'])
  if (fields['H']) parts.push(`dica: ${fields['H']}`)
  return new PgError(`${parts.join('. ')}${fields['C'] ? ` (SQLSTATE ${fields['C']})` : ''}`, fields['C'] === '25006' ? 'READ_ONLY' : 'PG_ERROR', fields)
}

// ── Conexão, TLS e autenticação ────────────────────────────────────────────────────────────

/** @param {any} conn */
function target(conn) {
  /** @type {URL} */
  let url
  try {
    url = new URL(conn.url)
  } catch {
    throw new PgError(`a baseUrl do conector não é uma URL (${conn.url})`, 'CONFIG_ERROR')
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new PgError(`a baseUrl do conector precisa ser postgres://host:porta/banco (veio ${url.protocol}//)`, 'CONFIG_ERROR')
  }
  const sslmode = url.searchParams.get('sslmode') || 'prefer'
  if (!['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(sslmode)) {
    throw new PgError(`sslmode inválido: ${sslmode}`, 'CONFIG_ERROR')
  }
  const auth = conn.auth || {}
  const user = auth.username || decodeURIComponent(url.username) || ''
  if (!user) throw new PgError('falta o usuário do banco: use a auth basic do conector', 'CONFIG_ERROR')
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')) || user,
    user,
    password: auth.password ?? decodeURIComponent(url.password),
    sslmode,
    tls: conn.tls || {}
  }
}

/** @param {ReturnType<typeof target>} t @param {{ deadline: number, signal?: AbortSignal }} limits @returns {Promise<net.Socket>} */
function openSocket(t, limits) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: t.host, port: t.port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new PgError(`o banco ${t.host}:${t.port} não respondeu a tempo`, 'TIMEOUT'))
    }, Math.max(limits.deadline - Date.now(), 1))
    socket.once('error', (err) => {
      clearTimeout(timer)
      reject(new PgError(`não conectou a ${t.host}:${t.port}: ${err.message}`, /** @type {any} */ (err).code === 'ECONNREFUSED' ? 'CONNECTION_REFUSED' : 'NETWORK_ERROR'))
    })
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.removeAllListeners('error')
      resolve(socket)
    })
  })
}

/** SSLRequest: o servidor responde S (segue em TLS) ou N (sem TLS). */
async function upgrade(/** @type {net.Socket} */ socket, /** @type {ReturnType<typeof target>} */ t) {
  if (t.sslmode === 'disable' || t.sslmode === 'allow') return socket
  socket.write(message(null, [int32(80877103)]))
  const answer = await new Promise((resolve, reject) => {
    socket.once('data', (b) => resolve(String.fromCharCode(b[0] ?? 0)))
    socket.once('error', reject)
  })
  if (answer !== 'S') {
    if (t.sslmode === 'prefer') return socket
    throw new PgError(`o banco não aceita TLS e o sslmode é ${t.sslmode}`, 'TLS_FAILURE')
  }
  const verify = t.sslmode === 'verify-ca' || t.sslmode === 'verify-full'
  return new Promise((resolve, reject) => {
    const secure = tls.connect({
      socket,
      ...(!net.isIP(t.host) && { servername: t.host }),
      rejectUnauthorized: verify,
      ...(t.sslmode === 'verify-ca' && { checkServerIdentity: () => undefined }),
      ...(t.tls.ca && { ca: t.tls.ca }),
      ...(t.tls.cert && { cert: t.tls.cert }),
      ...(t.tls.key && { key: t.tls.key }),
      ...(t.tls.pfx && { pfx: Buffer.from(t.tls.pfx, 'base64') }),
      ...(t.tls.passphrase && { passphrase: t.tls.passphrase })
    })
    secure.once('secureConnect', () => {
      secure.removeAllListeners('error')
      resolve(secure)
    })
    secure.once('error', (err) => reject(new PgError(`TLS com o banco falhou: ${err.message}`, 'TLS_FAILURE')))
  })
}

const hmac = (/** @type {Buffer} */ key, /** @type {string} */ data) => crypto.createHmac('sha256', key).update(data).digest()
const sha256 = (/** @type {Buffer} */ data) => crypto.createHash('sha256').update(data).digest()

/** @param {Connection} c @param {ReturnType<typeof target>} t @param {string[]} mechanisms */
async function scram(c, t, mechanisms) {
  if (!mechanisms.includes('SCRAM-SHA-256')) throw new PgError(`o banco pede ${mechanisms.join(', ')}, que o driver não fala`, 'AUTH_FAILED')
  const nonce = crypto.randomBytes(18).toString('base64')
  const firstBare = `n=*,r=${nonce}`
  const first = Buffer.from(`n,,${firstBare}`)
  c.write(message('p', [cstr('SCRAM-SHA-256'), int32(first.length), first]))
  const cont = await c.expect()
  if (cont.type === 'E') throw authError(cont.body)
  if (cont.body.readInt32BE(0) !== 11) throw new PgError('resposta SCRAM inesperada', 'AUTH_FAILED')
  const serverFirst = cont.body.subarray(4).toString('utf8')
  const attrs = Object.fromEntries(serverFirst.split(',').map((p) => [p[0], p.slice(2)]))
  if (!attrs['r'] || !attrs['r'].startsWith(nonce) || !attrs['s'] || !attrs['i']) throw new PgError('resposta SCRAM inválida do banco', 'AUTH_FAILED')
  const secret = Buffer.from(String(t.password).normalize('NFKC'), 'utf8')
  const salted = crypto.pbkdf2Sync(secret, Buffer.from(attrs['s'], 'base64'), Number(attrs['i']), 32, 'sha256')
  const clientKey = hmac(salted, 'Client Key')
  const finalBare = `c=biws,r=${attrs['r']}`
  const authMessage = `${firstBare},${serverFirst},${finalBare}`
  const signature = hmac(sha256(clientKey), authMessage)
  const proof = Buffer.from(clientKey.map((b, i) => b ^ (signature[i] ?? 0)))
  const final = Buffer.from(`${finalBare},p=${proof.toString('base64')}`)
  c.write(message('p', [final]))
  const done = await c.expect()
  if (done.type === 'E') throw authError(done.body)
  const serverFinal = done.body.subarray(4).toString('utf8')
  const expected = hmac(hmac(salted, 'Server Key'), authMessage).toString('base64')
  if (serverFinal !== `v=${expected}`) throw new PgError('o banco não provou que conhece a senha (assinatura SCRAM errada)', 'AUTH_FAILED')
}

const authError = (/** @type {Buffer} */ body) => {
  const err = errorFrom(body)
  err.code = 'AUTH_FAILED'
  return err
}

/** @param {Connection} c @param {ReturnType<typeof target>} t @param {Record<string, string>} options */
async function startup(c, t, options) {
  const params = { user: t.user, database: t.database, application_name: 'vvpost', client_encoding: 'UTF8', ...options }
  c.write(message(null, [int32(196608), ...Object.entries(params).flatMap(([k, v]) => [cstr(k), cstr(v)]), Buffer.from([0])]))
  for (;;) {
    const msg = await c.expect()
    if (msg.type === 'E') throw authError(msg.body)
    if (msg.type === 'Z') return
    if (msg.type !== 'R') continue
    const kind = msg.body.readInt32BE(0)
    if (kind === 0) continue
    if (!t.password) throw new PgError('o banco pede senha: ponha a senha na auth basic do conector (no cofre)', 'AUTH_FAILED')
    if (kind === 3) c.write(message('p', [cstr(t.password)]))
    else if (kind === 5) {
      const salt = msg.body.subarray(4, 8)
      const inner = crypto.createHash('md5').update(t.password + t.user).digest('hex')
      const outer = crypto.createHash('md5').update(Buffer.concat([Buffer.from(inner), salt])).digest('hex')
      c.write(message('p', [cstr(`md5${outer}`)]))
    } else if (kind === 10) {
      const mechanisms = msg.body.subarray(4).toString('utf8').split('\0').filter(Boolean)
      await scram(c, t, mechanisms)
    } else throw new PgError(`método de autenticação ${kind} não suportado`, 'AUTH_FAILED')
  }
}

// ── Consulta ───────────────────────────────────────────────────────────────────────────────

/** Nomes dos tipos mais comuns, pelo OID. */
const TYPES = /** @type {Record<number, string>} */ ({
  16: 'bool', 17: 'bytea', 18: 'char', 19: 'name', 20: 'int8', 21: 'int2', 23: 'int4', 25: 'text', 26: 'oid',
  114: 'json', 700: 'float4', 701: 'float8', 790: 'money', 1042: 'bpchar', 1043: 'varchar', 1082: 'date',
  1083: 'time', 1114: 'timestamp', 1184: 'timestamptz', 1186: 'interval', 1266: 'timetz', 1700: 'numeric',
  2950: 'uuid', 3802: 'jsonb', 1000: 'bool[]', 1005: 'int2[]', 1007: 'int4[]', 1016: 'int8[]', 1009: 'text[]',
  1015: 'varchar[]', 2951: 'uuid[]'
})

/** Texto do Postgres → valor JSON: números, booleanos e JSON viram o tipo; o resto fica texto. */
function parseValue(/** @type {string} */ text, /** @type {number} */ oid) {
  switch (oid) {
    case 16:
      return text === 't'
    case 21:
    case 23:
    case 26:
    case 700:
    case 701:
      return Number(text)
    case 20: {
      const n = Number(text)
      return Number.isSafeInteger(n) ? n : text
    }
    case 114:
    case 3802:
      try {
        return JSON.parse(text)
      } catch {
        return text
      }
    default:
      return text
  }
}

/** @param {Connection} c @param {any} db */
async function run(c, db) {
  if (db.readOnly) {
    c.write(message('Q', [cstr('BEGIN TRANSACTION READ ONLY')]))
    const err = await c.drain()
    if (err) throw err
  }
  const values = (db.values || []).map(paramText)
  c.write(
    Buffer.concat([
      message('P', [cstr(''), cstr(db.sql), int16(0)]),
      message('B', [
        cstr(''),
        cstr(''),
        int16(0),
        int16(values.length),
        ...values.flatMap((/** @type {string | null} */ v) => (v === null ? [int32(-1)] : [int32(Buffer.byteLength(v)), Buffer.from(v, 'utf8')])),
        int16(0)
      ]),
      message('D', [Buffer.from('P'), cstr('')]),
      // Uma linha a mais que o limite: o host sabe que cortou.
      message('E', [cstr(''), int32(db.rowLimit + 1)]),
      message('S', [])
    ])
  )
  /** @type {{ name: string, oid: number }[]} */
  let fields = []
  /** @type {Record<string, unknown>[]} */
  const rows = []
  let command = ''
  let rowCount = 0
  let suspended = false
  /** @type {PgError | null} */
  let error = null
  for (;;) {
    const msg = await c.expect()
    if (msg.type === 'T') {
      const count = msg.body.readInt16BE(0)
      let i = 2
      fields = []
      for (let f = 0; f < count; f++) {
        const end = msg.body.indexOf(0, i)
        const name = msg.body.subarray(i, end).toString('utf8')
        i = end + 1
        const oid = msg.body.readInt32BE(i + 6)
        i += 18
        fields.push({ name, oid })
      }
    } else if (msg.type === 'D') {
      const count = msg.body.readInt16BE(0)
      let i = 2
      /** @type {Record<string, unknown>} */
      const row = {}
      for (let f = 0; f < count; f++) {
        const len = msg.body.readInt32BE(i)
        i += 4
        const field = fields[f] || { name: `coluna${f + 1}`, oid: 25 }
        if (len < 0) row[field.name] = null
        else {
          row[field.name] = parseValue(msg.body.subarray(i, i + len).toString('utf8'), field.oid)
          i += len
        }
      }
      rows.push(row)
    } else if (msg.type === 'C') {
      command = msg.body.subarray(0, msg.body.indexOf(0)).toString('utf8')
    } else if (msg.type === 's') {
      suspended = true
    } else if (msg.type === 'E') {
      error = error || errorFrom(msg.body)
    } else if (msg.type === 'Z') break
  }
  if (db.readOnly) {
    c.write(message('Q', [cstr('ROLLBACK')]))
    await c.drain()
  }
  if (error) throw error
  const tag = /^(\w+)(?: \d+)? (\d+)$|^(\w+) (\d+)$/.exec(command)
  rowCount = tag ? Number(tag[2] ?? tag[4]) : rows.length
  const verb = command.split(' ')[0] || (suspended ? 'SELECT' : '')
  return {
    rows: rows.slice(0, db.rowLimit),
    fields: fields.map((f) => ({ name: f.name, type: TYPES[f.oid] || `oid:${f.oid}` })),
    rowCount: suspended ? rows.length : rowCount,
    truncated: suspended || rows.length > db.rowLimit,
    command: verb
  }
}

/** Lê a RowDescription (T): nome e oid de cada coluna. @param {Buffer} body */
function fieldsOf(body) {
  const count = body.readInt16BE(0)
  let i = 2
  const fields = []
  for (let f = 0; f < count; f++) {
    const end = body.indexOf(0, i)
    const name = body.subarray(i, end).toString('utf8')
    i = end + 1
    const oid = body.readInt32BE(i + 6)
    i += 18
    fields.push({ name, oid })
  }
  return fields
}

/** Uma DataRow (D) como lista, na ordem das colunas. @param {Buffer} body @param {{ oid: number }[]} fields */
function rowOf(body, fields) {
  const count = body.readInt16BE(0)
  let i = 2
  const row = []
  for (let f = 0; f < count; f++) {
    const len = body.readInt32BE(i)
    i += 4
    if (len < 0) row.push(null)
    else {
      row.push(parseValue(body.subarray(i, i + len).toString('utf8'), (fields[f] || { oid: 25 }).oid))
      i += len
    }
  }
  return row
}

/**
 * Exportação: o resultado inteiro, aos poucos. Numa transação só leitura, o portal entrega
 * db.stream.batchRows linhas por Execute (com Flush, sem Sync, para o portal seguir aberto), e cada
 * lote vai ao host por ctx.emit, que só volta depois de o host gravar: a memória fica num lote.
 * @param {Connection} c @param {any} db @param {any} ctx
 */
async function stream(c, db, ctx) {
  const batch = Math.max(1, Math.floor(db.stream.batchRows || 1000))
  c.write(message('Q', [cstr('BEGIN TRANSACTION READ ONLY')]))
  const begun = await c.drain()
  if (begun) throw begun
  const values = (db.values || []).map(paramText)
  const execute = Buffer.concat([message('E', [cstr(''), int32(batch)]), message('H', [])])
  c.write(
    Buffer.concat([
      message('P', [cstr(''), cstr(db.sql), int16(0)]),
      message('B', [
        cstr(''),
        cstr(''),
        int16(0),
        int16(values.length),
        ...values.flatMap((/** @type {string | null} */ v) => (v === null ? [int32(-1)] : [int32(Buffer.byteLength(v)), Buffer.from(v, 'utf8')])),
        int16(0)
      ]),
      message('D', [Buffer.from('P'), cstr('')]),
      execute
    ])
  )
  /** @type {{ name: string, oid: number }[]} */
  let fields = []
  let total = 0
  /** @type {unknown[][]} */
  let rows = []
  /** @type {PgError | null} */
  let error = null
  for (;;) {
    c.limits.deadline = Date.now() + ctx.timeoutMs
    const msg = await c.expect()
    if (msg.type === 'T') {
      fields = fieldsOf(msg.body)
      await ctx.emit({ fields: fields.map((f) => ({ name: f.name, type: TYPES[f.oid] || `oid:${f.oid}` })) })
    } else if (msg.type === 'D') rows.push(rowOf(msg.body, fields))
    else if (msg.type === 's' || msg.type === 'C') {
      if (rows.length) {
        total += rows.length
        await ctx.emit({ rows })
        rows = []
      }
      if (msg.type === 's') c.write(execute)
      else break
    } else if (msg.type === 'E') {
      error = errorFrom(msg.body)
      break
    }
  }
  c.write(message('S', []))
  await c.drain()
  c.write(message('Q', [cstr('ROLLBACK')]))
  await c.drain()
  if (error) throw error
  return { rows: [], fields: fields.map((f) => ({ name: f.name, type: TYPES[f.oid] || `oid:${f.oid}` })), rowCount: total, truncated: false, command: 'SELECT' }
}

/** Comando simples (Query); erro vira exceção. @param {Connection} c @param {string} sql */
async function simple(c, sql) {
  c.write(message('Q', [cstr(sql)]))
  const err = await c.drain()
  if (err) throw err
}

/** Sessão parada além disso: o driver desfaz e fecha (o fluxo que a abriu caiu sem dizer). */
const SESSION_IDLE_MS = 5 * 60_000

/**
 * As transações de teste abertas, pelo id da sessão.
 * @type {Map<string, { socket: net.Socket, c: Connection, queue: Promise<unknown>, n: number, timer: NodeJS.Timeout | null, closed: boolean }>}
 */
const sessions = new Map()

/** Sessões que caíram antes do fim: o resto do fluxo falha, em vez de seguir numa transação nova sem o que veio antes. */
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
  try {
    if (!s.c.failure) s.socket.write(message('X', []))
  } catch {
    // a conexão já caiu
  }
  s.socket.destroy()
}

/** Conecta e autentica. @param {any} conn @param {any} db @param {{ deadline: number, signal?: AbortSignal }} limits */
async function connect(conn, db, limits, readOnly) {
  const t = target(conn)
  const raw = await openSocket(t, limits)
  /** @type {net.Socket} */
  let socket = raw
  try {
    socket = await upgrade(raw, t)
    const c = new Connection(socket, limits)
    const options = [`-c statement_timeout=${Math.max(1, Math.floor(db.timeoutMs))}`]
    if (readOnly) options.push('-c default_transaction_read_only=on')
    await startup(c, t, { options: options.join(' ') })
    return { socket, c }
  } catch (err) {
    socket.destroy()
    throw err
  }
}

/**
 * Um comando dentro da transação de teste: um de cada vez na conexão da sessão, no seu savepoint.
 * @param {any} ctx @param {any} db @param {{ deadline: number, signal?: AbortSignal }} limits
 */
async function runInSession(ctx, db, limits) {
  const id = String(db.session.id)
  if (dead.has(id)) throw new PgError('a transação de teste caiu (a conexão com o banco fechou ou ficou parada): o que ela fez já foi desfeito', 'NETWORK_ERROR')
  let s = sessions.get(id)
  if (!s) {
    const conn = ctx.connection
    if (!conn) throw new PgError('escolha um conector com a baseUrl do banco (ex.: postgres://localhost:5432/app)', 'CONFIG_ERROR')
    const opened = await connect(conn, db, limits, false)
    if (sessions.has(id)) {
      // Outro nó abriu a mesma sessão enquanto esta conectava: fica a primeira.
      opened.socket.destroy()
    } else {
      // Sem BEGIN, nada roda na sessão: um comando fora da transação não seria desfeito.
      const begin = simple(opened.c, 'BEGIN').catch((err) => {
        closeSession(id)
        throw err
      })
      sessions.set(id, { ...opened, queue: begin, n: 0, timer: null, closed: false })
      opened.socket.on('close', () => {
        if (sessions.get(id)?.socket === opened.socket) closeSession(id)
      })
    }
    s = /** @type {any} */ (sessions.get(id))
  }
  const session = /** @type {NonNullable<typeof s>} */ (s)
  const work = session.queue.then(async () => {
    if (session.closed || session.c.failure) throw new PgError('a transação de teste caiu (a conexão com o banco fechou): o que ela fez já foi desfeito', 'NETWORK_ERROR')
    if (session.timer) clearTimeout(session.timer)
    session.c.limits = limits
    const sp = `vv_${++session.n}`
    await simple(session.c, `SAVEPOINT ${sp}`)
    if (db.readOnly) await simple(session.c, 'SET LOCAL transaction_read_only = on')
    try {
      const data = await run(session.c, { ...db, readOnly: false })
      if (db.readOnly) await simple(session.c, `ROLLBACK TO SAVEPOINT ${sp}`)
      await simple(session.c, `RELEASE SAVEPOINT ${sp}`)
      return data
    } catch (err) {
      if (!session.c.failure) {
        await simple(session.c, `ROLLBACK TO SAVEPOINT ${sp}`)
        await simple(session.c, `RELEASE SAVEPOINT ${sp}`)
      }
      throw err
    } finally {
      session.timer = setTimeout(() => closeSession(id), SESSION_IDLE_MS)
      session.timer.unref()
    }
  })
  // A fila segue mesmo quando um comando falha; a sessão que caiu falha nos próximos.
  session.queue = work.catch(() => undefined)
  try {
    return await work
  } catch (err) {
    if (session.c.failure) closeSession(id)
    throw err
  }
}

/** Fim da transação de teste: ROLLBACK e fecha. @param {any} db @param {number} timeoutMs */
async function endSession(db, timeoutMs) {
  const id = String(db.session.id)
  dead.delete(id)
  const s = sessions.get(id)
  if (!s) return { rows: [], fields: [], rowCount: 0, truncated: false, command: 'ROLLBACK' }
  try {
    await s.queue.catch(() => undefined)
    if (!s.c.failure) {
      s.c.limits = { deadline: Date.now() + timeoutMs }
      await simple(s.c, 'ROLLBACK')
    }
  } finally {
    closeSession(id, true)
    dead.delete(id)
  }
  return { rows: [], fields: [], rowCount: 0, truncated: false, command: 'ROLLBACK' }
}

/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  adapters: {
    postgres: {
      async send(ctx) {
        const db = /** @type {any} */ (ctx).database
        if (!db) throw new PgError('o driver só roda pelo VVPost (falta ctx.database)', 'CONFIG_ERROR')
        if (db.session?.end) {
          const data = await endSession(db, ctx.timeoutMs)
          ctx.log('transação de teste desfeita (ROLLBACK)')
          return { data, status: 200, headers: {} }
        }
        if (db.session && !db.stream) {
          const started = Date.now()
          const data = await runInSession(ctx, db, { deadline: Date.now() + ctx.timeoutMs, signal: ctx.signal })
          ctx.log(`${data.command || 'consulta'}: ${data.rowCount} linha(s) em ${Date.now() - started} ms, na transação de teste`)
          return { data, status: 200, headers: {} }
        }
        const conn = ctx.connection
        if (!conn) throw new PgError('escolha um conector com a baseUrl do banco (ex.: postgres://localhost:5432/app)', 'CONFIG_ERROR')
        const t = target(conn)
        const limits = { deadline: Date.now() + ctx.timeoutMs, signal: ctx.signal }
        const raw = await openSocket(t, limits)
        /** @type {net.Socket} */
        let socket = raw
        /** @type {Connection | null} */
        let c = null
        try {
          socket = await upgrade(raw, t)
          c = new Connection(socket, limits)
          const options = [`-c statement_timeout=${Math.max(1, Math.floor(db.timeoutMs))}`]
          if (db.readOnly) options.push('-c default_transaction_read_only=on')
          await startup(c, t, { options: options.join(' ') })
          const started = Date.now()
          const data = db.stream ? await stream(c, db, ctx) : await run(c, db)
          ctx.log(`${data.command || 'consulta'}: ${data.rowCount} linha(s) em ${Date.now() - started} ms`)
          return { data, status: 200, headers: {} }
        } finally {
          try {
            if (c && !c.failure) socket.write(message('X', []))
          } catch {
            // a conexão já caiu
          }
          socket.destroy()
        }
      }
    }
  }
}
