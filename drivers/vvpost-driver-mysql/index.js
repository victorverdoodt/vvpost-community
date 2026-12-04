// @ts-check
'use strict'

/**
 * Driver oficial vvpost-driver-mysql: adapter "mysql" que fala o protocolo do MySQL e do MariaDB
 * direto (protocolo 4.1, sem dependências), baixado sob demanda pelo VVPost.
 *
 * O host (database/gate.ts) já conferiu o SQL e manda em ctx.database o comando com ?, os valores,
 * se a transação é só leitura, o limite de linhas e o tempo. Aqui: conecta ao host do conector (TLS
 * pelo ssl-mode), autentica (mysql_native_password e caching_sha2_password, com a chave RSA do
 * servidor quando não há TLS), prepara o comando no servidor (os valores vão no COM_STMT_EXECUTE,
 * nunca no texto) e lê pelo cursor só até o limite. Leitura roda dentro de START TRANSACTION READ
 * ONLY e termina em ROLLBACK, com a sessão em TRANSACTION READ ONLY.
 *
 * Transação de teste (ctx.database.session): os comandos do mesmo id rodam numa conexão só, dentro
 * de uma transação, cada um no seu savepoint; o que só lê volta ao savepoint no fim. Comando que
 * confirma a transação sozinho no MySQL (CREATE, ALTER, DROP..., e CALL, que pode ter um) é recusado dentro dela.
 */

const crypto = require('node:crypto')
const net = require('node:net')
const tls = require('node:tls')

class MyError extends Error {
  /** @param {string} message @param {string} [code] @param {Record<string, unknown>} [fields] */
  constructor(message, code, fields) {
    super(message)
    this.code = code || 'MYSQL_ERROR'
    this.fields = fields
  }
}

// ── Capacidades e comandos do protocolo ────────────────────────────────────────────────────

const CLIENT = {
  LONG_PASSWORD: 0x1,
  FOUND_ROWS: 0x2,
  LONG_FLAG: 0x4,
  CONNECT_WITH_DB: 0x8,
  PROTOCOL_41: 0x200,
  SSL: 0x800,
  TRANSACTIONS: 0x2000,
  SECURE_CONNECTION: 0x8000,
  MULTI_RESULTS: 0x20000,
  PS_MULTI_RESULTS: 0x40000,
  PLUGIN_AUTH: 0x80000,
  PLUGIN_AUTH_LENENC_CLIENT_DATA: 0x200000
}
const COM = { QUIT: 0x01, QUERY: 0x03, STMT_PREPARE: 0x16, STMT_EXECUTE: 0x17, STMT_CLOSE: 0x19, STMT_FETCH: 0x1c }
const STATUS = { CURSOR_EXISTS: 0x40, LAST_ROW_SENT: 0x80 }
/** utf8mb4_general_ci: existe no MySQL 5.5+ e no MariaDB. */
const CHARSET = 45
const MAX_PACKET = 0xffffff

// ── Leitura e escrita dos pacotes ──────────────────────────────────────────────────────────

class Reader {
  /** @param {Buffer} buf */
  constructor(buf) {
    this.buf = buf
    this.pos = 0
  }
  u8() {
    return this.buf[this.pos++] ?? 0
  }
  u16() {
    const v = this.buf.readUInt16LE(this.pos)
    this.pos += 2
    return v
  }
  u24() {
    const v = this.buf.readUIntLE(this.pos, 3)
    this.pos += 3
    return v
  }
  u32() {
    const v = this.buf.readUInt32LE(this.pos)
    this.pos += 4
    return v
  }
  /** @returns {bigint} */
  u64() {
    const v = this.buf.readBigUInt64LE(this.pos)
    this.pos += 8
    return v
  }
  /** @param {number} n */
  bytes(n) {
    const v = this.buf.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  /** Inteiro de tamanho variável (lenenc); null para 0xfb (NULL numa linha de texto). */
  lenenc() {
    const first = this.u8()
    if (first < 0xfb) return first
    if (first === 0xfb) return null
    if (first === 0xfc) return this.u16()
    if (first === 0xfd) return this.u24()
    return Number(this.u64())
  }
  lenencBytes() {
    const n = this.lenenc()
    return n === null ? null : this.bytes(n)
  }
  lenencStr() {
    const b = this.lenencBytes()
    return b === null ? '' : b.toString('utf8')
  }
  nulStr() {
    const end = this.buf.indexOf(0, this.pos)
    const v = this.buf.subarray(this.pos, end < 0 ? this.buf.length : end).toString('utf8')
    this.pos = end < 0 ? this.buf.length : end + 1
    return v
  }
  rest() {
    return this.bytes(this.buf.length - this.pos)
  }
  done() {
    return this.pos >= this.buf.length
  }
}

/** @param {number} n */
function lenencInt(n) {
  if (n < 0xfb) return Buffer.from([n])
  if (n < 0x10000) return Buffer.from([0xfc, n & 0xff, n >> 8])
  if (n < 0x1000000) return Buffer.from([0xfd, n & 0xff, (n >> 8) & 0xff, n >> 16])
  const b = Buffer.alloc(9)
  b[0] = 0xfe
  b.writeBigUInt64LE(BigInt(n), 1)
  return b
}
const lenencBuf = (/** @type {Buffer} */ b) => Buffer.concat([lenencInt(b.length), b])
const u32le = (/** @type {number} */ n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}
const nul = (/** @type {string} */ s) => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])])

class Connection {
  /** @param {net.Socket} socket @param {{ deadline: number, signal?: AbortSignal }} limits */
  constructor(socket, limits) {
    this.limits = limits
    /** @type {Buffer} */
    this.buffer = Buffer.alloc(0)
    /** @type {Buffer[]} */
    this.partial = []
    /** @type {Buffer[]} */
    this.queue = []
    /** @type {((m: Buffer | Error) => void) | null} */
    this.waiter = null
    /** @type {Error | null} */
    this.failure = null
    this.seq = 0
    /** @type {net.Socket} */
    this.socket = socket
    /** @type {((chunk: Buffer) => void) | null} */
    this.onData = null
    this.attach(socket)
  }

  /** @param {net.Socket} socket */
  attach(socket) {
    this.socket = socket
    this.onData = (chunk) => {
      this.buffer = Buffer.concat([this.buffer, chunk])
      while (this.buffer.length >= 4) {
        const len = this.buffer.readUIntLE(0, 3)
        if (this.buffer.length < len + 4) break
        this.seq = ((this.buffer[3] ?? 0) + 1) & 0xff
        const payload = this.buffer.subarray(4, len + 4)
        this.buffer = this.buffer.subarray(len + 4)
        // Pacote de 16 MB é continuado no seguinte.
        if (len === MAX_PACKET) {
          this.partial.push(payload)
          continue
        }
        const body = this.partial.length ? Buffer.concat([...this.partial, payload]) : payload
        this.partial = []
        this.push(body)
      }
    }
    socket.on('data', this.onData)
    socket.on('error', (err) => this.fail(new MyError(`conexão com o banco falhou: ${err.message}`, 'NETWORK_ERROR')))
    socket.on('close', () => this.fail(new MyError('o banco fechou a conexão', 'NETWORK_ERROR')))
  }

  /** Solta o socket (antes de subir para TLS). */
  detach() {
    if (this.onData) this.socket.off('data', this.onData)
    this.socket.removeAllListeners('error')
    this.socket.removeAllListeners('close')
  }

  /** @param {Buffer | Error} msg */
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

  /** @returns {Promise<Buffer>} */
  next() {
    const queued = this.queue.shift()
    if (queued) return Promise.resolve(queued)
    if (this.failure) return Promise.reject(this.failure)
    return new Promise((resolve, reject) => {
      const left = this.limits.deadline - Date.now()
      const timer = setTimeout(() => {
        this.waiter = null
        this.socket.destroy()
        reject(new MyError('o banco não respondeu a tempo', 'TIMEOUT'))
      }, Math.max(left, 1))
      const onAbort = () => {
        clearTimeout(timer)
        this.waiter = null
        this.socket.destroy()
        reject(new MyError('consulta cancelada', 'ABORTED'))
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

  /** Escreve um pacote na sequência atual (resposta do cliente na autenticação). @param {Buffer} payload */
  write(payload) {
    let offset = 0
    for (;;) {
      const len = Math.min(MAX_PACKET, payload.length - offset)
      const head = Buffer.alloc(4)
      head.writeUIntLE(len, 0, 3)
      head[3] = this.seq
      this.seq = (this.seq + 1) & 0xff
      this.socket.write(Buffer.concat([head, payload.subarray(offset, offset + len)]))
      offset += len
      if (len < MAX_PACKET) break
    }
  }

  /** Um comando novo: a sequência recomeça do zero. @param {Buffer} payload */
  command(payload) {
    this.queue = []
    this.seq = 0
    this.write(payload)
  }
}

/** ERR: código, SQLSTATE e mensagem. @param {Buffer} body */
function errorFrom(body) {
  const r = new Reader(body)
  r.u8()
  const code = r.u16()
  let state = ''
  if (body[r.pos] === 0x23) {
    r.u8()
    state = r.bytes(5).toString('latin1')
  }
  const text = r.rest().toString('utf8')
  const kind = code === 1045 || code === 1044 || code === 1698 ? 'AUTH_FAILED' : code === 1792 || state === '25006' ? 'READ_ONLY' : 'MYSQL_ERROR'
  return new MyError(`${text} (erro ${code}${state ? `, SQLSTATE ${state}` : ''})`, kind, { code, state })
}

const isErr = (/** @type {Buffer} */ b) => b[0] === 0xff
const isEof = (/** @type {Buffer} */ b) => b[0] === 0xfe && b.length < 9

/** OK: linhas afetadas e status. @param {Buffer} body */
function okFrom(body) {
  const r = new Reader(body)
  r.u8()
  const affected = r.lenenc() ?? 0
  r.lenenc()
  const status = r.done() ? 0 : r.u16()
  return { affected, status }
}

/** EOF: o status do servidor (cursor aberto, última linha). @param {Buffer} body */
const eofStatus = (body) => (body.length >= 5 ? body.readUInt16LE(3) : 0)

// ── Conexão e autenticação ─────────────────────────────────────────────────────────────────

const SSL_MODES = /** @type {Record<string, string>} */ ({
  disabled: 'disable',
  disable: 'disable',
  preferred: 'prefer',
  prefer: 'prefer',
  required: 'require',
  require: 'require',
  verify_ca: 'verify-ca',
  'verify-ca': 'verify-ca',
  verify_identity: 'verify-full',
  'verify-full': 'verify-full'
})

/** @param {any} conn */
function target(conn) {
  /** @type {URL} */
  let url
  try {
    url = new URL(conn.url)
  } catch {
    throw new MyError(`a baseUrl do conector não é uma URL (${conn.url})`, 'CONFIG_ERROR')
  }
  if (!['mysql:', 'mariadb:'].includes(url.protocol)) {
    throw new MyError(`a baseUrl do conector precisa ser mysql://host:porta/banco (veio ${url.protocol}//)`, 'CONFIG_ERROR')
  }
  const given = (url.searchParams.get('ssl-mode') || url.searchParams.get('sslmode') || 'preferred').toLowerCase()
  const sslmode = SSL_MODES[given]
  if (!sslmode) throw new MyError(`ssl-mode inválido: ${given} (DISABLED, PREFERRED, REQUIRED, VERIFY_CA ou VERIFY_IDENTITY)`, 'CONFIG_ERROR')
  const auth = conn.auth || {}
  const user = auth.username || decodeURIComponent(url.username) || ''
  if (!user) throw new MyError('falta o usuário do banco: use a auth basic do conector', 'CONFIG_ERROR')
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 3306),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    user,
    password: String(auth.password ?? decodeURIComponent(url.password)),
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
      reject(new MyError(`o banco ${t.host}:${t.port} não respondeu a tempo`, 'TIMEOUT'))
    }, Math.max(limits.deadline - Date.now(), 1))
    socket.once('error', (err) => {
      clearTimeout(timer)
      reject(new MyError(`não conectou a ${t.host}:${t.port}: ${err.message}`, /** @type {any} */ (err).code === 'ECONNREFUSED' ? 'CONNECTION_REFUSED' : 'NETWORK_ERROR'))
    })
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.removeAllListeners('error')
      resolve(socket)
    })
  })
}

/** @param {net.Socket} socket @param {ReturnType<typeof target>} t @returns {Promise<tls.TLSSocket>} */
function startTls(socket, t) {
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
    secure.once('error', (err) => reject(new MyError(`TLS com o banco falhou: ${err.message}`, 'TLS_FAILURE')))
  })
}

const sha1 = (/** @type {Buffer[]} */ ...parts) => {
  const h = crypto.createHash('sha1')
  for (const p of parts) h.update(p)
  return h.digest()
}
const sha256 = (/** @type {Buffer[]} */ ...parts) => {
  const h = crypto.createHash('sha256')
  for (const p of parts) h.update(p)
  return h.digest()
}
const xor = (/** @type {Buffer} */ a, /** @type {Buffer} */ b) => Buffer.from(a.map((v, i) => v ^ (b[i % b.length] ?? 0)))

/** A resposta de um plugin de autenticação ao desafio (scramble). @param {string} plugin @param {string} password @param {Buffer} scramble @param {boolean} secure */
function authResponse(plugin, password, scramble, secure) {
  if (!password) return plugin === 'sha256_password' ? Buffer.from([0]) : Buffer.alloc(0)
  const pw = Buffer.from(password, 'utf8')
  if (plugin === 'mysql_native_password') {
    const one = sha1(pw)
    return xor(one, sha1(scramble, sha1(one)))
  }
  if (plugin === 'caching_sha2_password') {
    const one = sha256(pw)
    return xor(one, sha256(sha256(one), scramble))
  }
  // sha256_password: a senha pelo TLS; sem TLS, pede a chave pública do servidor (0x01) e cifra.
  if (plugin === 'sha256_password') return secure ? nul(password) : Buffer.from([0x01])
  if (plugin === 'mysql_clear_password') {
    if (!secure) throw new MyError('o banco pede a senha em texto (mysql_clear_password), e a conexão não tem TLS: use ssl-mode=required', 'AUTH_FAILED')
    return nul(password)
  }
  throw new MyError(`o banco pede a autenticação ${plugin}, que o driver não fala (use mysql_native_password ou caching_sha2_password)`, 'AUTH_FAILED')
}

/**
 * Handshake: o servidor fala primeiro; TLS pelo SSLRequest; a resposta com o plugin dele; troca de
 * plugin (AuthSwitch) e a autenticação completa do caching_sha2_password (senha no TLS, ou cifrada
 * com a chave RSA do servidor).
 * @param {Connection} c @param {ReturnType<typeof target>} t
 */
async function startup(c, t) {
  const hello = await c.next()
  if (isErr(hello)) throw authError(hello)
  const r = new Reader(hello)
  const protocol = r.u8()
  if (protocol !== 10) throw new MyError(`protocolo ${protocol} do banco não suportado`, 'CONFIG_ERROR')
  const version = r.nulStr()
  r.u32()
  const part1 = r.bytes(8)
  r.u8()
  let caps = r.u16()
  r.u8()
  r.u16()
  caps |= r.u16() << 16
  const authLen = r.u8()
  r.bytes(10)
  const part2 = r.bytes(Math.max(13, authLen - 8))
  let plugin = caps & CLIENT.PLUGIN_AUTH ? r.nulStr() : 'mysql_native_password'
  let scramble = Buffer.concat([part1, part2.subarray(0, 12)])
  if (!(caps & CLIENT.PROTOCOL_41)) throw new MyError(`o banco (${version}) é antigo demais: o driver pede o protocolo 4.1`, 'CONFIG_ERROR')

  let flags =
    CLIENT.LONG_PASSWORD | CLIENT.FOUND_ROWS | CLIENT.LONG_FLAG | CLIENT.PROTOCOL_41 | CLIENT.TRANSACTIONS | CLIENT.SECURE_CONNECTION | CLIENT.MULTI_RESULTS | CLIENT.PS_MULTI_RESULTS | CLIENT.PLUGIN_AUTH | CLIENT.PLUGIN_AUTH_LENENC_CLIENT_DATA
  if (t.database) flags |= CLIENT.CONNECT_WITH_DB
  flags &= caps | CLIENT.PROTOCOL_41
  let secure = false
  if (t.sslmode !== 'disable') {
    if (caps & CLIENT.SSL) {
      flags |= CLIENT.SSL
      c.write(Buffer.concat([u32le(flags), u32le(MAX_PACKET), Buffer.from([CHARSET]), Buffer.alloc(23)]))
      c.detach()
      const upgraded = await startTls(c.socket, t)
      c.attach(upgraded)
      secure = true
    } else if (t.sslmode !== 'prefer') throw new MyError(`o banco não aceita TLS e o ssl-mode é ${t.sslmode}`, 'TLS_FAILURE')
  }
  const answer = authResponse(plugin, t.password, scramble, secure)
  c.write(
    Buffer.concat([
      u32le(flags),
      u32le(MAX_PACKET),
      Buffer.from([CHARSET]),
      Buffer.alloc(23),
      nul(t.user),
      lenencBuf(answer),
      ...(flags & CLIENT.CONNECT_WITH_DB ? [nul(t.database)] : []),
      nul(plugin)
    ])
  )
  for (;;) {
    const msg = await c.next()
    if (msg[0] === 0x00) return { version, mariadb: /mariadb/i.test(version) }
    if (isErr(msg)) throw authError(msg)
    if (msg[0] === 0xfe) {
      // AuthSwitch: outro plugin, com outro desafio.
      const sw = new Reader(msg)
      sw.u8()
      plugin = sw.nulStr()
      const data = sw.rest()
      scramble = data[data.length - 1] === 0 ? data.subarray(0, data.length - 1) : data
      c.write(authResponse(plugin, t.password, scramble, secure))
      continue
    }
    if (msg[0] === 0x01 && plugin === 'sha256_password' && !secure) {
      const pem = msg.subarray(1).toString('latin1')
      c.write(crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, xor(nul(t.password), scramble)))
      continue
    }
    if (msg[0] === 0x01 && plugin === 'caching_sha2_password') {
      if (msg[1] === 0x03) continue
      if (msg[1] === 0x04) {
        // Autenticação completa: a senha pelo TLS, ou cifrada com a chave pública do servidor.
        if (secure) c.write(nul(t.password))
        else {
          c.write(Buffer.from([0x02]))
          const key = await c.next()
          if (isErr(key)) throw authError(key)
          const pem = key.subarray(1).toString('latin1')
          const plain = xor(nul(t.password), scramble)
          c.write(crypto.publicEncrypt({ key: pem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING }, plain))
        }
        continue
      }
    }
    throw new MyError('resposta de autenticação inesperada do banco', 'AUTH_FAILED')
  }
}

const authError = (/** @type {Buffer} */ body) => {
  const err = errorFrom(body)
  if (err.code === 'MYSQL_ERROR') err.code = 'AUTH_FAILED'
  return err
}

// ── Consulta ───────────────────────────────────────────────────────────────────────────────

/** Nomes dos tipos, pelo código do protocolo. */
const TYPES = /** @type {Record<number, string>} */ ({
  0x00: 'decimal', 0x01: 'tinyint', 0x02: 'smallint', 0x03: 'int', 0x04: 'float', 0x05: 'double', 0x06: 'null',
  0x07: 'timestamp', 0x08: 'bigint', 0x09: 'mediumint', 0x0a: 'date', 0x0b: 'time', 0x0c: 'datetime', 0x0d: 'year',
  0x0f: 'varchar', 0x10: 'bit', 0xf5: 'json', 0xf6: 'decimal', 0xf7: 'enum', 0xf8: 'set', 0xf9: 'tinyblob',
  0xfa: 'mediumblob', 0xfb: 'longblob', 0xfc: 'blob', 0xfd: 'varchar', 0xfe: 'char', 0xff: 'geometry'
})
const UNSIGNED = 32
const BINARY_CHARSET = 63

/** @typedef {{ name: string, type: number, flags: number, charset: number, decimals: number }} Column */

/** Definição de coluna (protocolo 4.1). @param {Buffer} body @returns {Column} */
function columnOf(body) {
  const r = new Reader(body)
  r.lenencStr()
  r.lenencStr()
  r.lenencStr()
  r.lenencStr()
  const name = r.lenencStr()
  r.lenencStr()
  r.lenenc()
  const charset = r.u16()
  r.u32()
  const type = r.u8()
  const flags = r.u16()
  const decimals = r.u8()
  return { name, type, flags, charset, decimals }
}

/** O nome do tipo como o banco escreve (int unsigned, varbinary...). @param {Column} f */
function typeName(f) {
  let name = TYPES[f.type] || `tipo:${f.type}`
  if (f.charset === BINARY_CHARSET && (f.type === 0xfd || f.type === 0x0f)) name = 'varbinary'
  else if (f.charset === BINARY_CHARSET && f.type === 0xfe) name = 'binary'
  else if (f.charset !== BINARY_CHARSET && f.type >= 0xf9 && f.type <= 0xfc) name = name.replace('blob', 'text')
  return f.flags & UNSIGNED && [0x01, 0x02, 0x03, 0x08, 0x09].includes(f.type) ? `${name} unsigned` : name
}

const pad = (/** @type {number} */ n, /** @type {number} */ w = 2) => String(n).padStart(w, '0')

/** Data e hora binárias como o banco escreve (YYYY-MM-DD HH:MM:SS[.ffffff]). @param {Reader} r @param {number} type @param {number} decimals */
function dateOf(r, type, decimals) {
  const len = r.u8()
  if (len === 0) return type === 0x0a ? '0000-00-00' : '0000-00-00 00:00:00'
  const y = r.u16()
  const mo = r.u8()
  const d = r.u8()
  let text = `${pad(y, 4)}-${pad(mo)}-${pad(d)}`
  if (type === 0x0a) {
    if (len > 4) r.bytes(len - 4)
    return text
  }
  const h = len >= 7 ? r.u8() : 0
  const mi = len >= 7 ? r.u8() : 0
  const s = len >= 7 ? r.u8() : 0
  const us = len >= 11 ? r.u32() : 0
  text += ` ${pad(h)}:${pad(mi)}:${pad(s)}`
  return text + fraction(us, decimals)
}

/** As frações de segundo com as casas da coluna (datetime(3) → .456), como o banco escreve. @param {number} us @param {number} decimals */
function fraction(us, decimals) {
  if (decimals >= 1 && decimals <= 6) return `.${pad(us, 6).slice(0, decimals)}`
  return us ? `.${pad(us, 6).replace(/0+$/, '')}` : ''
}

/** TIME binário: [-]HHH:MM:SS[.ffffff]. @param {Reader} r @param {number} decimals */
function timeOf(r, decimals) {
  const len = r.u8()
  if (len === 0) return '00:00:00'
  const negative = r.u8() === 1
  const days = r.u32()
  const h = r.u8() + days * 24
  const mi = r.u8()
  const s = r.u8()
  const us = len >= 12 ? r.u32() : 0
  return `${negative ? '-' : ''}${pad(h)}:${pad(mi)}:${pad(s)}${fraction(us, decimals)}`
}

/** Inteiro de 64 bits: número quando cabe sem perder, texto quando não. @param {bigint} v */
const big = (v) => (v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString())

/** Linha do protocolo binário: o mapa de nulos e cada valor pelo tipo. @param {Buffer} body @param {Column[]} fields */
function binaryRow(body, fields) {
  const r = new Reader(body)
  r.u8()
  const nulls = r.bytes(Math.floor((fields.length + 9) / 8))
  /** @type {unknown[]} */
  const out = []
  fields.forEach((f, i) => {
    const bit = i + 2
    if ((nulls[bit >> 3] ?? 0) & (1 << (bit & 7))) {
      out.push(null)
      return
    }
    const unsigned = (f.flags & UNSIGNED) !== 0
    switch (f.type) {
      case 0x01: {
        const b = r.u8()
        out.push(unsigned ? b : (b << 24) >> 24)
        break
      }
      case 0x02:
      case 0x0d: {
        const v = r.u16()
        out.push(unsigned || f.type === 0x0d ? v : (v << 16) >> 16)
        break
      }
      case 0x03:
      case 0x09: {
        const v = r.u32()
        out.push(unsigned ? v : v | 0)
        break
      }
      case 0x08: {
        const v = r.u64()
        out.push(big(unsigned ? v : BigInt.asIntN(64, v)))
        break
      }
      case 0x04: {
        out.push(Number(r.bytes(4).readFloatLE(0).toPrecision(7)))
        break
      }
      case 0x05: {
        out.push(r.bytes(8).readDoubleLE(0))
        break
      }
      case 0x07:
      case 0x0a:
      case 0x0c:
        out.push(dateOf(r, f.type, f.decimals))
        break
      case 0x0b:
        out.push(timeOf(r, f.decimals))
        break
      case 0x06:
        out.push(null)
        break
      case 0x10: {
        const b = r.lenencBytes() ?? Buffer.alloc(0)
        let v = 0n
        for (const byte of b) v = (v << 8n) | BigInt(byte)
        out.push(big(v))
        break
      }
      default: {
        const b = r.lenencBytes() ?? Buffer.alloc(0)
        if (f.type === 0xf5) {
          const text = b.toString('utf8')
          try {
            out.push(JSON.parse(text))
          } catch {
            out.push(text)
          }
        } else if (f.charset === BINARY_CHARSET && f.type !== 0xf6 && f.type !== 0x00) out.push(`\\x${b.toString('hex')}`)
        else out.push(b.toString('utf8'))
      }
    }
  })
  return out
}

/** Valor de parâmetro como texto (o servidor converte pelo contexto). @param {unknown} v */
function paramText(v) {
  if (v === null || v === undefined) return null
  if (typeof v === 'boolean') return v ? '1' : '0'
  if (v instanceof Date) return v.toISOString().replace('T', ' ').replace('Z', '')
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

/** Comando de texto (COM_QUERY) sem resultado; erro vira exceção. Devolve o status do servidor. @param {Connection} c @param {string} sql @returns {Promise<number>} */
async function simple(c, sql) {
  c.command(Buffer.concat([Buffer.from([COM.QUERY]), Buffer.from(sql, 'utf8')]))
  for (;;) {
    const msg = await c.next()
    if (isErr(msg)) throw errorFrom(msg)
    if (msg[0] === 0x00) {
      // Mais resultados na fila (MULTI_RESULTS): lê até o último.
      const status = okFrom(msg).status
      if (!(status & 0x08)) return status
    } else {
      // Um SET que devolve linhas não acontece; um resultado aqui é descartado até o EOF final.
      for (let eofs = 0; eofs < 2; ) {
        const m = await c.next()
        if (isErr(m)) throw errorFrom(m)
        if (isEof(m)) eofs++
      }
      return 0
    }
  }
}

/** Lê definições até o EOF. @param {Connection} c @param {number} n */
async function readColumns(c, n) {
  /** @type {Column[]} */
  const cols = []
  for (let i = 0; i < n; i++) cols.push(columnOf(await c.next()))
  const eof = await c.next()
  if (isErr(eof)) throw errorFrom(eof)
  return { cols, status: eofStatus(eof) }
}

/** O primeiro verbo do SQL (SELECT, INSERT...), pulando comentários. @param {string} sql */
function verbOf(sql) {
  const clean = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(--\s|#)[^\n]*/g, ' ')
  return (/[A-Za-z]+/.exec(clean)?.[0] || '').toUpperCase()
}

/**
 * Prepara o comando, executa com os valores e lê pelo cursor até `limit` linhas (ou tudo, para a
 * exportação, em lotes por onBatch). Fecha o comando preparado no fim.
 * @param {Connection} c @param {any} db @param {{ limit: number, batch?: number, onFields?: (f: Column[]) => Promise<void>, onBatch?: (rows: unknown[][]) => Promise<void> }} read
 */
async function execute(c, db, read) {
  c.command(Buffer.concat([Buffer.from([COM.STMT_PREPARE]), Buffer.from(db.sql, 'utf8')]))
  const prepared = await c.next()
  if (isErr(prepared)) throw errorFrom(prepared)
  const pr = new Reader(prepared)
  pr.u8()
  const id = pr.u32()
  const numCols = pr.u16()
  const numParams = pr.u16()
  if (numParams) await readColumns(c, numParams)
  if (numCols) await readColumns(c, numCols)
  const close = () => {
    try {
      c.command(Buffer.concat([Buffer.from([COM.STMT_CLOSE]), u32le(id)]))
    } catch {
      // a conexão já caiu
    }
  }
  try {
    const values = (db.values || []).map(paramText)
    if (values.length !== numParams) throw new MyError(`o comando tem ${numParams} parâmetro(s) e vieram ${values.length}`, 'CONFIG_ERROR')
    const parts = [Buffer.from([COM.STMT_EXECUTE]), u32le(id), Buffer.from([numCols ? 0x01 : 0x00]), u32le(1)]
    if (numParams) {
      const bitmap = Buffer.alloc(Math.floor((numParams + 7) / 8))
      values.forEach((v, i) => {
        if (v === null) bitmap[i >> 3] = (bitmap[i >> 3] ?? 0) | (1 << (i & 7))
      })
      parts.push(bitmap, Buffer.from([1]), Buffer.concat(values.map(() => Buffer.from([0xfd, 0x00]))))
      for (const v of values) if (v !== null) parts.push(lenencBuf(Buffer.from(v, 'utf8')))
    }
    c.command(Buffer.concat(parts))
    const head = await c.next()
    if (isErr(head)) throw errorFrom(head)
    const verb = verbOf(db.sql)
    if (head[0] === 0x00) {
      const ok = okFrom(head)
      return { rows: [], fields: [], rowCount: ok.affected, truncated: false, command: verb }
    }
    const count = new Reader(head).lenenc() ?? 0
    const { cols, status } = await readColumns(c, count)
    await read.onFields?.(cols)
    /** @type {unknown[][]} */
    const rows = []
    let total = 0
    let more = false
    const take = async (/** @type {unknown[]} */ row) => {
      total++
      if (read.onBatch) {
        rows.push(row)
        if (rows.length >= (read.batch || 1000)) await read.onBatch(rows.splice(0))
      } else if (rows.length < read.limit) rows.push(row)
      else more = true
    }
    if (status & STATUS.CURSOR_EXISTS) {
      // Cursor no servidor: busca só o que precisa (uma linha a mais que o limite diz se cortou).
      const size = read.onBatch ? read.batch || 1000 : read.limit
      for (;;) {
        c.command(Buffer.concat([Buffer.from([COM.STMT_FETCH]), u32le(id), u32le(size)]))
        let last = 0
        for (;;) {
          const m = await c.next()
          if (isErr(m)) throw errorFrom(m)
          if (isEof(m)) {
            last = eofStatus(m)
            break
          }
          await take(binaryRow(m, cols))
        }
        if (last & STATUS.LAST_ROW_SENT || (!read.onBatch && total >= read.limit)) break
      }
    } else {
      for (;;) {
        const m = await c.next()
        if (isErr(m)) throw errorFrom(m)
        if (isEof(m)) {
          // Mais resultados (CALL): descarta o resto até o último OK.
          if (eofStatus(m) & 0x08) {
            for (;;) {
              const x = await c.next()
              if (isErr(x)) throw errorFrom(x)
              if (x[0] === 0x00 && !(okFrom(x).status & 0x08)) break
            }
          }
          break
        }
        await take(binaryRow(m, cols))
      }
    }
    if (read.onBatch && rows.length) await read.onBatch(rows.splice(0))
    const fields = cols.map((f) => ({ name: f.name, type: typeName(f) }))
    const named = rows.map((row) => Object.fromEntries(cols.map((f, i) => [f.name, row[i]])))
    return { rows: named, fields, rowCount: total, truncated: more || total > read.limit, command: verb || 'SELECT' }
  } finally {
    if (!c.failure) close()
  }
}

/** @param {Connection} c @param {any} db */
async function run(c, db) {
  if (db.readOnly) await simple(c, 'START TRANSACTION READ ONLY')
  try {
    const data = await execute(c, db, { limit: db.rowLimit + 1 })
    return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated: data.truncated || data.rows.length > db.rowLimit, rowCount: Math.min(data.rowCount, data.rows.length > db.rowLimit ? data.rows.length : data.rowCount) }
  } finally {
    if (db.readOnly && !c.failure) await simple(c, 'ROLLBACK').catch(() => undefined)
  }
}

/** Exportação: o resultado inteiro, em lotes por ctx.emit, dentro da transação só leitura. @param {Connection} c @param {any} db @param {any} ctx */
async function stream(c, db, ctx) {
  const batch = Math.max(1, Math.floor(db.stream.batchRows || 1000))
  await simple(c, 'START TRANSACTION READ ONLY')
  try {
    const data = await execute(c, db, {
      limit: Number.MAX_SAFE_INTEGER,
      batch,
      onFields: async (cols) => {
        await ctx.emit({ fields: cols.map((f) => ({ name: f.name, type: typeName(f) })) })
      },
      onBatch: async (rows) => {
        c.limits.deadline = Date.now() + ctx.timeoutMs
        await ctx.emit({ rows })
      }
    })
    return { rows: [], fields: data.fields, rowCount: data.rowCount, truncated: false, command: data.command }
  } finally {
    if (!c.failure) await simple(c, 'ROLLBACK').catch(() => undefined)
  }
}

const SQL_MODE = `SET SESSION sql_mode = TRIM(BOTH ',' FROM REPLACE(REPLACE(REPLACE(CONCAT(',', @@SESSION.sql_mode, ','), ',ANSI_QUOTES,', ','), ',NO_BACKSLASH_ESCAPES,', ','), ',ANSI,', ','))`

/** Conecta, autentica e prepara a sessão (tempo por comando, só leitura). @param {any} conn @param {any} db @param {{ deadline: number, signal?: AbortSignal }} limits @param {boolean} readOnly */
async function connect(conn, db, limits, readOnly) {
  const t = target(conn)
  const socket = await openSocket(t, limits)
  const c = new Connection(socket, limits)
  try {
    const server = await startup(c, t)
    const ms = Math.max(1, Math.floor(Number(db.timeoutMs) || limits.deadline - Date.now()))
    // Tempo por comando: max_statement_time no MariaDB (segundos), max_execution_time no MySQL (só SELECT).
    await simple(c, server.mariadb ? `SET SESSION max_statement_time = ${(ms / 1000).toFixed(3)}` : `SET SESSION max_execution_time = ${ms}`)
    // O VVPost confere o SQL com as regras de texto do MySQL (barra invertida escapa, "..." é texto):
    // sem ANSI_QUOTES e NO_BACKSLASH_ESCAPES na sessão, o banco lê o comando como a trava leu.
    await simple(c, SQL_MODE)
    if (readOnly) await simple(c, 'SET SESSION TRANSACTION READ ONLY')
    return { socket: c.socket, c }
  } catch (err) {
    c.socket.destroy()
    throw err
  }
}

/** Fecha a conexão com COM_QUIT. @param {Connection} c */
function quit(c) {
  try {
    if (!c.failure) c.command(Buffer.from([COM.QUIT]))
  } catch {
    // a conexão já caiu
  }
  c.socket.destroy()
}

// ── Transação de teste ─────────────────────────────────────────────────────────────────────

/** Sessão parada além disso: o driver desfaz e fecha. */
const SESSION_IDLE_MS = 5 * 60_000

/** Comandos que confirmam a transação sozinhos no MySQL: não cabem na transação de teste. */
const IMPLICIT_COMMIT = new Set(['CALL', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE', 'RENAME', 'GRANT', 'REVOKE', 'LOCK', 'UNLOCK', 'INSTALL', 'UNINSTALL', 'ANALYZE', 'OPTIMIZE', 'REPAIR', 'FLUSH', 'START', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SET', 'LOAD', 'CACHE', 'RESET', 'PURGE', 'CHANGE', 'XA', 'SAVEPOINT', 'RELEASE'])

/** @type {Map<string, { c: Connection, queue: Promise<unknown>, n: number, timer: NodeJS.Timeout | null, closed: boolean }>} */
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
  quit(s.c)
}

/** @param {any} ctx @param {any} db @param {{ deadline: number, signal?: AbortSignal }} limits */
async function runInSession(ctx, db, limits) {
  const id = String(db.session.id)
  if (dead.has(id)) throw new MyError('a transação de teste caiu (a conexão com o banco fechou ou ficou parada): o que ela fez já foi desfeito', 'NETWORK_ERROR')
  const verb = verbOf(db.sql)
  if (IMPLICIT_COMMIT.has(verb)) {
    throw new MyError(
      verb === 'CALL'
        ? 'CALL não cabe na transação de teste: um COMMIT ou DDL dentro do procedimento confirmaria a transação (rode fora dela)'
        : `no MySQL, ${verb} confirma a transação sozinho: ele não cabe na transação de teste (rode fora dela)`,
      'CONFIG_ERROR'
    )
  }
  let s = sessions.get(id)
  if (!s) {
    const conn = ctx.connection
    if (!conn) throw new MyError('escolha um conector com a baseUrl do banco (ex.: mysql://localhost:3306/app)', 'CONFIG_ERROR')
    const opened = await connect(conn, db, limits, false)
    if (sessions.has(id)) quit(opened.c)
    else {
      // Sem a transação aberta, nada roda na sessão: um comando fora dela não seria desfeito.
      const begin = simple(opened.c, 'START TRANSACTION').catch((err) => {
        closeSession(id)
        throw err
      })
      sessions.set(id, { c: opened.c, queue: begin, n: 0, timer: null, closed: false })
      opened.c.socket.on('close', () => {
        if (sessions.get(id)?.c === opened.c) closeSession(id)
      })
    }
    s = /** @type {any} */ (sessions.get(id))
  }
  const session = /** @type {NonNullable<typeof s>} */ (s)
  const work = session.queue.then(async () => {
    if (session.closed || session.c.failure) throw new MyError('a transação de teste caiu (a conexão com o banco fechou): o que ela fez já foi desfeito', 'NETWORK_ERROR')
    if (session.timer) clearTimeout(session.timer)
    session.c.limits = limits
    const sp = `vv_${++session.n}`
    await simple(session.c, `SAVEPOINT ${sp}`)
    try {
      const data = await execute(session.c, db, { limit: db.rowLimit + 1 })
      // O que só lê volta ao savepoint: uma função que escreve não deixa rastro na transação.
      if (db.readOnly) await simple(session.c, `ROLLBACK TO SAVEPOINT ${sp}`)
      const status = await simple(session.c, `RELEASE SAVEPOINT ${sp}`)
      // SERVER_STATUS_IN_TRANS: se o comando confirmou a transação, ela não desfaz mais nada.
      if (!(status & 0x01)) {
        closeSession(id)
        throw new MyError('o comando confirmou a transação de teste (COMMIT implícito do MySQL): o que veio antes dele ficou no banco', 'CONFIG_ERROR')
      }
      return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated: data.truncated || data.rows.length > db.rowLimit }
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
  const done = { rows: [], fields: [], rowCount: 0, truncated: false, command: 'ROLLBACK' }
  if (!s) return done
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
  return done
}

/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  adapters: {
    mysql: {
      async send(ctx) {
        const db = /** @type {any} */ (ctx).database
        if (!db) throw new MyError('o driver só roda pelo VVPost (falta ctx.database)', 'CONFIG_ERROR')
        if (db.session?.end) {
          const data = await endSession(db, ctx.timeoutMs)
          ctx.log('transação de teste desfeita (ROLLBACK)')
          return { data, status: 200, headers: {} }
        }
        const limits = { deadline: Date.now() + ctx.timeoutMs, signal: ctx.signal }
        const started = Date.now()
        if (db.session && !db.stream) {
          const data = await runInSession(ctx, db, limits)
          ctx.log(`${data.command || 'consulta'}: ${data.rowCount} linha(s) em ${Date.now() - started} ms, na transação de teste`)
          return { data, status: 200, headers: {} }
        }
        const conn = ctx.connection
        if (!conn) throw new MyError('escolha um conector com a baseUrl do banco (ex.: mysql://localhost:3306/app)', 'CONFIG_ERROR')
        const { c } = await connect(conn, db, limits, db.readOnly)
        try {
          const data = db.stream ? await stream(c, db, ctx) : await run(c, db)
          ctx.log(`${data.command || 'consulta'}: ${data.rowCount} linha(s) em ${Date.now() - started} ms`)
          return { data, status: 200, headers: {} }
        } finally {
          quit(c)
        }
      }
    }
  }
}
