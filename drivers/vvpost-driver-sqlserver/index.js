// @ts-check
'use strict'

/**
 * Driver oficial vvpost-driver-sqlserver: adapter "sqlserver" que fala o TDS 7.4 do SQL Server direto
 * (sem dependências), baixado sob demanda pelo VVPost.
 *
 * O host (database/gate.ts) já conferiu o SQL e manda em ctx.database o comando com @p1, @p2, os
 * valores, se o comando só lê, o limite de linhas e o tempo. Aqui: PRELOGIN, TLS dentro do TDS
 * (encrypt=true, o padrão), LOGIN7 com usuário e senha, e o comando por sp_executesql com os valores
 * como parâmetros (nunca no texto). O SQL Server não tem transação só leitura: a leitura roda dentro de
 * BEGIN TRANSACTION e termina em ROLLBACK, então o que ela escrevesse volta. Ao passar do limite de
 * linhas, o driver manda o ATTENTION do TDS e o servidor para de mandar.
 *
 * Transação de teste (ctx.database.session): os comandos do mesmo id rodam numa conexão só, dentro de
 * uma transação, cada um no seu SAVE TRANSACTION; o que só lê volta ao savepoint no fim. DDL é
 * transacional no SQL Server e cabe nela; COMMIT, ROLLBACK e BEGIN no comando são recusados.
 */

const net = require('node:net')
const tls = require('node:tls')
const { Duplex } = require('node:stream')

class SqlError extends Error {
  /** @param {string} message @param {string} [code] @param {Record<string, unknown>} [fields] */
  constructor(message, code, fields) {
    super(message)
    this.code = code || 'SQLSERVER_ERROR'
    this.fields = fields
  }
}

// ── Leitura de bytes ───────────────────────────────────────────────────────────────────────

/** Faltam bytes: o token chega no próximo pacote. */
const NEED_MORE = Symbol('need-more')

class Reader {
  /** @param {Buffer} buf @param {number} [pos] */
  constructor(buf, pos = 0) {
    this.buf = buf
    this.pos = pos
  }
  /** @param {number} n */
  need(n) {
    if (this.pos + n > this.buf.length) throw NEED_MORE
  }
  u8() {
    this.need(1)
    return /** @type {number} */ (this.buf[this.pos++])
  }
  u16() {
    this.need(2)
    const v = this.buf.readUInt16LE(this.pos)
    this.pos += 2
    return v
  }
  u32() {
    this.need(4)
    const v = this.buf.readUInt32LE(this.pos)
    this.pos += 4
    return v
  }
  i32() {
    this.need(4)
    const v = this.buf.readInt32LE(this.pos)
    this.pos += 4
    return v
  }
  u64() {
    this.need(8)
    const v = this.buf.readBigUInt64LE(this.pos)
    this.pos += 8
    return v
  }
  /** @param {number} n */
  bytes(n) {
    this.need(n)
    const v = this.buf.subarray(this.pos, this.pos + n)
    this.pos += n
    return v
  }
  /** B_VARCHAR: tamanho em caracteres num byte, UCS-2. */
  bVarchar() {
    return this.bytes(this.u8() * 2).toString('utf16le')
  }
  /** US_VARCHAR: tamanho em caracteres em dois bytes, UCS-2. */
  usVarchar() {
    return this.bytes(this.u16() * 2).toString('utf16le')
  }
}

const u8 = (/** @type {number} */ n) => Buffer.from([n & 0xff])
const u16le = (/** @type {number} */ n) => {
  const b = Buffer.alloc(2)
  b.writeUInt16LE(n)
  return b
}
const u32le = (/** @type {number} */ n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}
const ucs2 = (/** @type {string} */ s) => Buffer.from(s, 'utf16le')

// ── Pacotes ─────────────────────────────────────────────────────────────────────────────────

const PACKET = { BATCH: 0x01, RPC: 0x03, ATTENTION: 0x06, LOGIN7: 0x10, PRELOGIN: 0x12 }
const DONE = { MORE: 0x01, ERROR: 0x02, COUNT: 0x10, ATTN: 0x20 }
/** Acima disto no buffer, o driver para de ler o socket até a exportação gravar (o TCP segura o servidor). */
const HIGH_WATER = 8 * 1024 * 1024

class Connection {
  /** @param {net.Socket} raw @param {{ deadline: number, signal?: AbortSignal }} limits */
  constructor(raw, limits) {
    this.raw = raw
    this.limits = limits
    /** Para onde vão os pacotes TDS (o socket ou o TLS por cima dele). @type {import('node:stream').Duplex} */
    this.out = raw
    /** De onde vêm (para pausar). @type {import('node:stream').Duplex} */
    this.source = raw
    this.packetSize = 4096
    this.packetId = 1
    this.inbuf = Buffer.alloc(0)
    /** O conteúdo das mensagens, sem os cabeçalhos dos pacotes. */
    this.data = Buffer.alloc(0)
    this.pos = 0
    /** Quantas mensagens terminaram (pacote com EOM). */
    this.eom = 0
    /** @type {Error | null} */
    this.failure = null
    /** @type {(() => void) | null} */
    this.wake = null
    /** A transação em curso (ENVCHANGE), mandada em todo pedido. */
    this.descriptor = Buffer.alloc(8)
    /** @type {Column[]} */
    this.columns = []
    /** Durante o handshake TLS, o conteúdo dos pacotes PRELOGIN vai para o TLS. @type {((payload: Buffer) => void) | null} */
    this.onPayload = null
    raw.on('data', (chunk) => this.frame(chunk))
    raw.on('error', (err) => this.fail(new SqlError(`conexão com o banco falhou: ${err.message}`, 'NETWORK_ERROR')))
    raw.on('close', () => this.fail(new SqlError('o banco fechou a conexão', 'NETWORK_ERROR')))
  }

  /** Separa os pacotes TDS. @param {Buffer} chunk */
  frame(chunk) {
    this.inbuf = this.inbuf.length ? Buffer.concat([this.inbuf, chunk]) : chunk
    while (this.inbuf.length >= 8) {
      const len = this.inbuf.readUInt16BE(2)
      if (len < 8) {
        this.fail(new SqlError('pacote TDS inválido do banco', 'NETWORK_ERROR'))
        return
      }
      if (this.inbuf.length < len) break
      const status = /** @type {number} */ (this.inbuf[1])
      const payload = this.inbuf.subarray(8, len)
      this.inbuf = this.inbuf.subarray(len)
      if (this.onPayload) {
        this.onPayload(Buffer.from(payload))
        continue
      }
      this.data = this.pos < this.data.length ? Buffer.concat([this.data.subarray(this.pos), payload]) : Buffer.from(payload)
      this.pos = 0
      if (status & 0x01) this.eom++
    }
    if (this.data.length - this.pos > HIGH_WATER) this.source.pause()
    this.signal()
  }

  signal() {
    const w = this.wake
    this.wake = null
    w?.()
  }

  /** @param {Error} err */
  fail(err) {
    if (this.failure) return
    this.failure = err
    this.signal()
  }

  /** Espera mais dados, com o prazo e o cancelamento da consulta. @returns {Promise<void>} */
  wait() {
    if (this.failure) return Promise.reject(this.failure)
    if (this.source.isPaused()) this.source.resume()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.wake = null
        this.abort(new SqlError('o banco não respondeu a tempo', 'TIMEOUT'))
        reject(this.failure)
      }, Math.max(this.limits.deadline - Date.now(), 1))
      const onAbort = () => {
        clearTimeout(timer)
        this.wake = null
        this.abort(new SqlError('consulta cancelada', 'ABORTED'))
        reject(this.failure)
      }
      this.limits.signal?.addEventListener('abort', onAbort, { once: true })
      this.wake = () => {
        clearTimeout(timer)
        this.limits.signal?.removeEventListener('abort', onAbort)
        if (this.failure) reject(this.failure)
        else resolve()
      }
    })
  }

  /** Prazo estourado ou cancelado: ATTENTION para o servidor parar, e a conexão fecha. @param {Error} err */
  abort(err) {
    this.fail(err)
    try {
      this.send(PACKET.ATTENTION, Buffer.alloc(0))
    } catch {
      // a conexão já caiu
    }
    setTimeout(() => this.raw.destroy(), 100).unref()
  }

  /**
   * Lê um item com `read`; faltando bytes, espera mais e tenta de novo do começo do item. Para um
   * valor grande, espera o buffer dobrar (ou a mensagem acabar) antes de tentar de novo.
   * @template T @param {(r: Reader) => T} read @returns {Promise<T>}
   */
  async parse(read) {
    for (;;) {
      const r = new Reader(this.data, this.pos)
      try {
        const value = read(r)
        this.pos = r.pos
        if (this.source.isPaused() && this.data.length - this.pos < HIGH_WATER / 2) this.source.resume()
        return value
      } catch (err) {
        if (err !== NEED_MORE) throw err
      }
      const avail = this.data.length - this.pos
      const target = avail + Math.max(avail, 4096)
      const eom = this.eom
      do await this.wait()
      while (this.data.length - this.pos < target && this.eom === eom)
    }
  }

  /** Uma mensagem inteira (a resposta do PRELOGIN). */
  async message() {
    const eom = this.eom
    while (this.eom === eom) await this.wait()
    const body = this.data.subarray(this.pos)
    this.pos = this.data.length
    return body
  }

  /** Manda uma mensagem em pacotes do tamanho combinado. @param {number} type @param {Buffer} payload */
  send(type, payload) {
    const max = this.packetSize - 8
    let off = 0
    do {
      const chunk = payload.subarray(off, off + max)
      off += chunk.length
      const head = Buffer.alloc(8)
      head[0] = type
      head[1] = off >= payload.length ? 0x01 : 0x00
      head.writeUInt16BE(chunk.length + 8, 2)
      head[6] = this.packetId
      this.packetId = (this.packetId + 1) & 0xff
      this.out.write(Buffer.concat([head, chunk]))
    } while (off < payload.length)
  }

  get inTransaction() {
    return !this.descriptor.equals(ZERO8)
  }
}

const ZERO8 = Buffer.alloc(8)

// ── Conexão e login ─────────────────────────────────────────────────────────────────────────

/** @param {any} conn */
function target(conn) {
  /** @type {URL} */
  let url
  try {
    url = new URL(conn.url)
  } catch {
    throw new SqlError(`a baseUrl do conector não é uma URL (${conn.url})`, 'CONFIG_ERROR')
  }
  if (!['sqlserver:', 'mssql:'].includes(url.protocol)) {
    throw new SqlError(`a baseUrl do conector precisa ser sqlserver://host:porta/banco (veio ${url.protocol}//)`, 'CONFIG_ERROR')
  }
  const param = (/** @type {string[]} */ ...names) => {
    for (const n of names) {
      for (const [k, v] of url.searchParams) if (k.toLowerCase() === n) return v.toLowerCase()
    }
    return undefined
  }
  const yes = (/** @type {string | undefined} */ v, /** @type {boolean} */ fallback) => {
    if (v === undefined) return fallback
    if (['true', 'yes', '1', 'mandatory'].includes(v)) return true
    if (['false', 'no', '0', 'optional'].includes(v)) return false
    throw new SqlError(`valor inválido na baseUrl: ${v} (true ou false)`, 'CONFIG_ERROR')
  }
  const auth = conn.auth || {}
  const user = auth.username || decodeURIComponent(url.username) || ''
  if (!user) throw new SqlError('falta o usuário do banco: use a auth basic do conector', 'CONFIG_ERROR')
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 1433),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
    user,
    password: String(auth.password ?? decodeURIComponent(url.password)),
    encrypt: yes(param('encrypt'), true),
    trust: yes(param('trustservercertificate', 'trust-server-certificate'), false),
    tls: conn.tls || {}
  }
}

/** @param {ReturnType<typeof target>} t @param {{ deadline: number, signal?: AbortSignal }} limits @returns {Promise<net.Socket>} */
function openSocket(t, limits) {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: t.host, port: t.port })
    const timer = setTimeout(() => {
      socket.destroy()
      reject(new SqlError(`o banco ${t.host}:${t.port} não respondeu a tempo`, 'TIMEOUT'))
    }, Math.max(limits.deadline - Date.now(), 1))
    socket.once('error', (err) => {
      clearTimeout(timer)
      reject(new SqlError(`não conectou a ${t.host}:${t.port}: ${err.message}`, /** @type {any} */ (err).code === 'ECONNREFUSED' ? 'CONNECTION_REFUSED' : 'NETWORK_ERROR'))
    })
    socket.once('connect', () => {
      clearTimeout(timer)
      socket.removeAllListeners('error')
      socket.setNoDelay(true)
      resolve(socket)
    })
  })
}

const ENCRYPT = { OFF: 0, ON: 1, NOT_SUP: 2, REQ: 3 }

/** PRELOGIN: versão do cliente e se a conexão vai cifrada. @param {boolean} encrypt */
function prelogin(encrypt) {
  const options = [
    [0x00, Buffer.from([1, 0, 0, 0, 0, 0])],
    [0x01, Buffer.from([encrypt ? ENCRYPT.ON : ENCRYPT.NOT_SUP])],
    [0x02, Buffer.from([0])],
    [0x03, Buffer.alloc(4)],
    [0x04, Buffer.from([0])]
  ]
  const head = []
  const body = []
  let offset = options.length * 5 + 1
  for (const [token, data] of options) {
    const entry = Buffer.alloc(5)
    entry[0] = /** @type {number} */ (token)
    entry.writeUInt16BE(offset, 1)
    entry.writeUInt16BE(/** @type {Buffer} */ (data).length, 3)
    head.push(entry)
    body.push(/** @type {Buffer} */ (data))
    offset += /** @type {Buffer} */ (data).length
  }
  return Buffer.concat([...head, Buffer.from([0xff]), ...body])
}

/** A opção ENCRYPTION da resposta do PRELOGIN. @param {Buffer} body */
function encryptionOf(body) {
  for (let i = 0; i + 4 < body.length && body[i] !== 0xff; i += 5) {
    if (body[i] === 0x01) return body[body.readUInt16BE(i + 1)] ?? ENCRYPT.NOT_SUP
  }
  return ENCRYPT.NOT_SUP
}

/**
 * TLS dentro do TDS: o handshake vai em pacotes PRELOGIN; depois dele, os registros TLS passam direto
 * pelo socket e os pacotes TDS vão por dentro do TLS.
 * @param {Connection} c @param {ReturnType<typeof target>} t
 */
async function startTls(c, t) {
  let passthrough = false
  const shim = new Duplex({
    read() {},
    write(chunk, _enc, done) {
      if (passthrough) c.raw.write(chunk, done)
      else {
        c.send(PACKET.PRELOGIN, chunk)
        done()
      }
    }
  })
  c.onPayload = (payload) => shim.push(payload)
  c.raw.once('close', () => shim.push(null))
  /** @type {tls.TLSSocket} */
  const secure = await new Promise((resolve, reject) => {
    const s = tls.connect({
      socket: /** @type {any} */ (shim),
      ...(!net.isIP(t.host) && { servername: t.host }),
      // O TDS 7.x cifra no TLS 1.2; o 1.3 é do TDS 8 (strict).
      maxVersion: 'TLSv1.2',
      rejectUnauthorized: !t.trust,
      ...(t.tls.ca && { ca: t.tls.ca }),
      ...(t.tls.cert && { cert: t.tls.cert }),
      ...(t.tls.key && { key: t.tls.key }),
      ...(t.tls.pfx && { pfx: Buffer.from(t.tls.pfx, 'base64') }),
      ...(t.tls.passphrase && { passphrase: t.tls.passphrase })
    })
    const timer = setTimeout(() => reject(new SqlError('o banco não terminou o TLS a tempo', 'TIMEOUT')), Math.max(c.limits.deadline - Date.now(), 1))
    s.once('secureConnect', () => {
      clearTimeout(timer)
      s.removeAllListeners('error')
      resolve(s)
    })
    s.once('error', (err) => {
      clearTimeout(timer)
      reject(new SqlError(`TLS com o banco falhou: ${err.message}${/self.signed|unable to verify/i.test(err.message) ? ' (com certificado próprio do servidor, ponha trustServerCertificate=true na baseUrl ou o ca no TLS do conector)' : ''}`, 'TLS_FAILURE'))
    })
  })
  passthrough = true
  c.onPayload = null
  c.raw.removeAllListeners('data')
  c.raw.on('data', (chunk) => shim.push(chunk))
  secure.on('data', (chunk) => c.frame(chunk))
  secure.on('error', (err) => c.fail(new SqlError(`TLS com o banco falhou: ${err.message}`, 'NETWORK_ERROR')))
  secure.on('close', () => c.fail(new SqlError('o banco fechou a conexão', 'NETWORK_ERROR')))
  c.out = secure
  c.source = secure
}

/** A senha no LOGIN7: cada byte do UCS-2 com as metades trocadas e XOR 0xA5. @param {string} password */
function scramble(password) {
  const b = ucs2(password)
  for (let i = 0; i < b.length; i++) {
    const v = /** @type {number} */ (b[i])
    b[i] = (((v << 4) & 0xf0) | (v >> 4)) ^ 0xa5
  }
  return b
}

/** LOGIN7 (TDS 7.4) com usuário e senha do SQL Server. @param {ReturnType<typeof target>} t @param {number} packetSize */
function login7(t, packetSize) {
  const fields = [
    ucs2('vvpost'), // HostName
    ucs2(t.user),
    scramble(t.password),
    ucs2('VVPost'), // AppName
    ucs2(t.host), // ServerName
    Buffer.alloc(0), // Extension
    ucs2('vvpost'), // CltIntName
    Buffer.alloc(0), // Language
    ucs2(t.database)
  ]
  const fixed = Buffer.alloc(94)
  fixed.writeUInt32LE(0x74000004, 4)
  fixed.writeUInt32LE(packetSize, 8)
  fixed.writeUInt32LE(0x01000000, 12)
  fixed.writeUInt32LE(process.pid >>> 0, 16)
  // USE_DB_ON, INIT_DB_FATAL, SET_LANG_ON | INIT_LANG_FATAL, ODBC_ON (QUOTED_IDENTIFIER, ANSI_NULLS...).
  fixed[24] = 0xe0
  fixed[25] = 0x03
  fixed.writeUInt32LE(0x0409, 32)
  let offset = 94
  fields.forEach((f, i) => {
    fixed.writeUInt16LE(f.length ? offset : 0, 36 + i * 4)
    fixed.writeUInt16LE(f.length / 2, 38 + i * 4)
    offset += f.length
  })
  // ClientID (72), SSPI (78), AtchDBFile (82), ChangePassword (86), SSPILong (90): vazios.
  for (const at of [78, 82, 86]) fixed.writeUInt16LE(offset, at)
  const body = Buffer.concat([fixed, ...fields])
  body.writeUInt32LE(body.length, 0)
  return body
}

const AUTH_ERRORS = new Set([18456, 18452, 18470, 18486, 18487, 18488, 4060, 4064])

/** ERROR e INFO: número, estado, gravidade e a mensagem. @param {Buffer} body */
function infoOf(body) {
  const r = new Reader(body)
  const number = r.u32()
  const state = r.u8()
  const severity = r.u8()
  const message = r.usVarchar()
  r.bVarchar()
  const proc = r.bVarchar()
  const line = r.u32()
  return { number, state, severity, message, proc, line }
}

/** @param {ReturnType<typeof infoOf>} info */
function errorOf(info) {
  const code = AUTH_ERRORS.has(info.number) ? 'AUTH_FAILED' : info.number === 3906 || info.number === 3908 ? 'READ_ONLY' : info.number === 1222 ? 'TIMEOUT' : 'SQLSERVER_ERROR'
  return new SqlError(`${info.message} (erro ${info.number}, nível ${info.severity}${info.line ? `, linha ${info.line}` : ''})`, code, { number: info.number, state: info.state })
}

// ── Tipos ───────────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {{ t: number, kind: 'fixed' | 'byte' | 'short' | 'plp' | 'long' | 'variant', size?: number, max?: number,
 *   prec?: number, scale?: number, collation?: Buffer, udt?: string }} TypeInfo
 * @typedef {{ name: string, type: TypeInfo }} Column
 */

/** Tipos de tamanho fixo e quantos bytes têm. */
const FIXED = /** @type {Record<number, number>} */ ({ 0x1f: 0, 0x30: 1, 0x32: 1, 0x34: 2, 0x38: 4, 0x3a: 4, 0x3b: 4, 0x3c: 8, 0x3d: 8, 0x3e: 8, 0x7a: 4, 0x7f: 8 })

/** TYPE_INFO de uma coluna. @param {Reader} r @returns {TypeInfo} */
function typeInfo(r) {
  const t = r.u8()
  const size = FIXED[t]
  if (size !== undefined) return { t, kind: 'fixed', size }
  switch (t) {
    case 0x24:
    case 0x26:
    case 0x68:
    case 0x6d:
    case 0x6e:
    case 0x6f:
      return { t, kind: 'byte', max: r.u8() }
    case 0x37:
    case 0x3f:
    case 0x6a:
    case 0x6c:
      return { t, kind: 'byte', max: r.u8(), prec: r.u8(), scale: r.u8() }
    case 0x28:
      return { t, kind: 'byte' }
    case 0x29:
    case 0x2a:
    case 0x2b:
      return { t, kind: 'byte', scale: r.u8() }
    case 0xa5:
    case 0xad: {
      const max = r.u16()
      return { t, kind: max === 0xffff ? 'plp' : 'short', max }
    }
    case 0xa7:
    case 0xaf:
    case 0xe7:
    case 0xef: {
      const max = r.u16()
      return { t, kind: max === 0xffff ? 'plp' : 'short', max, collation: Buffer.from(r.bytes(5)) }
    }
    case 0xf1: {
      if (r.u8()) {
        r.bVarchar()
        r.bVarchar()
        r.usVarchar()
      }
      return { t, kind: 'plp' }
    }
    case 0xf0: {
      r.u16()
      r.bVarchar()
      r.bVarchar()
      const udt = r.bVarchar()
      r.usVarchar()
      return { t, kind: 'plp', udt }
    }
    case 0x22:
    case 0x23:
    case 0x63: {
      r.u32()
      return { t, kind: 'long', ...(t !== 0x22 && { collation: Buffer.from(r.bytes(5)) }) }
    }
    case 0x62:
      r.u32()
      return { t, kind: 'variant' }
    default:
      throw new SqlError(`tipo 0x${t.toString(16)} do SQL Server não suportado pelo driver`, 'SQLSERVER_ERROR')
  }
}

/** O valor cru de uma coluna (null para NULL). @param {Reader} r @param {TypeInfo} ti @returns {Buffer | null} */
function rawValue(r, ti) {
  switch (ti.kind) {
    case 'fixed':
      return ti.size ? r.bytes(/** @type {number} */ (ti.size)) : null
    case 'byte': {
      const len = r.u8()
      return len ? r.bytes(len) : null
    }
    case 'short': {
      const len = r.u16()
      return len === 0xffff ? null : r.bytes(len)
    }
    case 'plp': {
      const total = r.u64()
      if (total === 0xffffffffffffffffn) return null
      /** @type {Buffer[]} */
      const parts = []
      for (;;) {
        const len = r.u32()
        if (!len) break
        parts.push(r.bytes(len))
      }
      return parts.length === 1 ? /** @type {Buffer} */ (parts[0]) : Buffer.concat(parts)
    }
    case 'long': {
      const ptr = r.u8()
      if (!ptr) return null
      r.bytes(ptr)
      r.bytes(8)
      return r.bytes(r.u32())
    }
    case 'variant': {
      const len = r.u32()
      return len ? r.bytes(len) : null
    }
  }
  return null
}

const big = (/** @type {bigint} */ v) => (v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER) ? Number(v) : v.toString())
const pad = (/** @type {number} */ n, /** @type {number} */ w = 2) => String(n).padStart(w, '0')
const DAY = 86_400_000
/** 0001-01-01 em ms (o Date.UTC leva anos de 0 a 99 para 1900). */
const YEAR_ONE = (() => {
  const d = new Date(0)
  d.setUTCFullYear(1, 0, 1)
  return d.getTime()
})()
const YEAR_1900 = Date.UTC(1900, 0, 1)

/** Dia como o banco escreve (YYYY-MM-DD). @param {number} ms */
function dayText(ms) {
  const d = new Date(ms)
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

/** Hora de um time/datetime2 (unidades de 10^-scale s). @param {number} units @param {number} scale */
function timeText(units, scale) {
  const per = 10 ** scale
  const seconds = Math.floor(units / per)
  const frac = units - seconds * per
  const text = `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`
  return scale ? `${text}.${pad(frac, scale)}` : text
}

/** Inteiro sem sinal de até 6 bytes (time e date). @param {Buffer} b @param {number} at @param {number} len */
const uint = (b, at, len) => (len ? b.readUIntLE(at, len) : 0)

/** decimal/numeric: sinal e o inteiro em little endian, com a escala. @param {Buffer} b @param {number} scale */
function decimalText(b, scale) {
  let v = 0n
  for (let i = b.length - 1; i >= 1; i--) v = (v << 8n) | BigInt(/** @type {number} */ (b[i]))
  const digits = v.toString().padStart(scale + 1, '0')
  const text = scale ? `${digits.slice(0, -scale)}.${digits.slice(-scale)}` : digits
  return b[0] === 1 ? text : `-${text}`
}

/** money: inteiro em décimos de milésimo. @param {bigint} v */
function moneyText(v) {
  const negative = v < 0n
  const digits = (negative ? -v : v).toString().padStart(5, '0')
  return `${negative ? '-' : ''}${digits.slice(0, -4)}.${digits.slice(-4)}`
}

/** Texto de char/varchar/text pela collation (UTF-8 nas _UTF8, senão a página 1252). @param {Buffer} b @param {Buffer | undefined} collation */
function ansiText(b, collation) {
  const utf8 = collation && collation.length >= 4 && (collation.readUInt32LE(0) >>> 26) & 1
  if (utf8) return b.toString('utf8')
  try {
    return new TextDecoder('windows-1252').decode(b)
  } catch {
    return b.toString('latin1')
  }
}

/** O valor de uma coluna em JS: inteiros e bit como número e booleano, datas e decimais como o banco escreve. @param {TypeInfo} ti @param {Buffer | null} b @returns {unknown} */
function valueOf(ti, b) {
  if (b === null) return null
  switch (ti.t) {
    case 0x30:
      return b.readUInt8(0)
    case 0x34:
      return b.readInt16LE(0)
    case 0x38:
      return b.readInt32LE(0)
    case 0x7f:
      return big(b.readBigInt64LE(0))
    case 0x26:
      return b.length === 1 ? b.readUInt8(0) : b.length === 2 ? b.readInt16LE(0) : b.length === 4 ? b.readInt32LE(0) : big(b.readBigInt64LE(0))
    case 0x32:
    case 0x68:
      return b[0] !== 0
    case 0x3b:
      return Number(b.readFloatLE(0).toPrecision(7))
    case 0x3e:
      return b.readDoubleLE(0)
    case 0x6d:
      return b.length === 4 ? Number(b.readFloatLE(0).toPrecision(7)) : b.readDoubleLE(0)
    case 0x3c:
    case 0x7a:
    case 0x6e:
      return moneyText(b.length === 4 ? BigInt(b.readInt32LE(0)) : (BigInt(b.readInt32LE(0)) << 32n) | BigInt(b.readUInt32LE(4)))
    case 0x3d:
    case 0x3a:
    case 0x6f: {
      if (b.length === 4) {
        const ms = YEAR_1900 + b.readUInt16LE(0) * DAY + b.readUInt16LE(2) * 60_000
        return `${dayText(ms)} ${new Date(ms).toISOString().slice(11, 19)}`
      }
      const ms = YEAR_1900 + b.readInt32LE(0) * DAY + Math.round((b.readUInt32LE(4) * 10) / 3)
      return `${dayText(ms)} ${new Date(ms).toISOString().slice(11, 23)}`
    }
    case 0x37:
    case 0x3f:
    case 0x6a:
    case 0x6c:
      return decimalText(b, ti.scale ?? 0)
    case 0x24: {
      const hex = b.toString('hex')
      const le = (/** @type {number} */ at, /** @type {number} */ len) => Buffer.from(b.subarray(at, at + len)).reverse().toString('hex')
      return `${le(0, 4)}-${le(4, 2)}-${le(6, 2)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase()
    }
    case 0x28:
      return dayText(YEAR_ONE + uint(b, 0, 3) * DAY)
    case 0x29:
      return timeText(uint(b, 0, b.length), ti.scale ?? 7)
    case 0x2a: {
      const tl = b.length - 3
      return `${dayText(YEAR_ONE + uint(b, tl, 3) * DAY)} ${timeText(uint(b, 0, tl), ti.scale ?? 7)}`
    }
    case 0x2b: {
      const tl = b.length - 5
      const scale = ti.scale ?? 7
      const offset = b.readInt16LE(tl + 3)
      // Guardado em UTC: a hora local soma o deslocamento.
      const units = uint(b, 0, tl) + offset * 60 * 10 ** scale
      const perDay = 86_400 * 10 ** scale
      const days = uint(b, tl, 3) + Math.floor(units / perDay)
      const local = units - Math.floor(units / perDay) * perDay
      const sign = offset < 0 ? '-' : '+'
      const abs = Math.abs(offset)
      return `${dayText(YEAR_ONE + days * DAY)} ${timeText(local, scale)} ${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
    }
    case 0xa7:
    case 0xaf:
    case 0x23:
      return ansiText(b, ti.collation)
    case 0xe7:
    case 0xef:
    case 0x63:
    case 0xf1:
      return b.toString('utf16le')
    case 0x62:
      return variantOf(b)
    default:
      // binary, varbinary, image e os UDT (geography, hierarchyid...): em hexadecimal.
      return `\\x${b.toString('hex')}`
  }
}

/** sql_variant: o tipo de base, as propriedades dele e o valor. @param {Buffer} b */
function variantOf(b) {
  const t = /** @type {number} */ (b[0])
  const props = b.subarray(2, 2 + (b[1] ?? 0))
  const data = b.subarray(2 + (b[1] ?? 0))
  /** @type {TypeInfo} */
  const ti = { t, kind: 'byte' }
  if (t === 0x6a || t === 0x6c) ti.scale = props[1] ?? 0
  else if (t === 0x29 || t === 0x2a || t === 0x2b) ti.scale = props[0] ?? 7
  else if (t === 0xa7 || t === 0xaf) ti.collation = props.subarray(0, 5)
  return valueOf(ti, data)
}

/** O nome do tipo como o SQL Server escreve. @param {TypeInfo} ti */
function typeName(ti) {
  const byLen = (/** @type {Record<number, string>} */ names, /** @type {string} */ fallback) => names[ti.max ?? 0] ?? fallback
  switch (ti.t) {
    case 0x26:
      return byLen({ 1: 'tinyint', 2: 'smallint', 4: 'int', 8: 'bigint' }, 'int')
    case 0x6d:
      return byLen({ 4: 'real', 8: 'float' }, 'float')
    case 0x6e:
      return byLen({ 4: 'smallmoney', 8: 'money' }, 'money')
    case 0x6f:
      return byLen({ 4: 'smalldatetime', 8: 'datetime' }, 'datetime')
    case 0xf0:
      return ti.udt || 'udt'
  }
  return TYPE_NAMES[ti.t] || `tipo:${ti.t}`
}

const TYPE_NAMES = /** @type {Record<number, string>} */ ({
  0x1f: 'null', 0x30: 'tinyint', 0x32: 'bit', 0x34: 'smallint', 0x38: 'int', 0x3a: 'smalldatetime', 0x3b: 'real', 0x3c: 'money',
  0x3d: 'datetime', 0x3e: 'float', 0x7a: 'smallmoney', 0x7f: 'bigint', 0x24: 'uniqueidentifier', 0x68: 'bit', 0x37: 'decimal',
  0x3f: 'numeric', 0x6a: 'decimal', 0x6c: 'numeric', 0x28: 'date', 0x29: 'time', 0x2a: 'datetime2', 0x2b: 'datetimeoffset',
  0xa5: 'varbinary', 0xad: 'binary', 0xa7: 'varchar', 0xaf: 'char', 0xe7: 'nvarchar', 0xef: 'nchar', 0xf1: 'xml', 0x22: 'image',
  0x23: 'text', 0x63: 'ntext', 0x62: 'sql_variant'
})

// ── Tokens ──────────────────────────────────────────────────────────────────────────────────

/** COLMETADATA. @param {Reader} r @returns {Column[]} */
function columnsOf(r) {
  const n = r.u16()
  if (n === 0xffff) return []
  /** @type {Column[]} */
  const out = []
  for (let i = 0; i < n; i++) {
    r.u32()
    r.u16()
    const type = typeInfo(r)
    if (type.kind === 'long') {
      const parts = r.u8()
      for (let p = 0; p < parts; p++) r.usVarchar()
    }
    out.push({ name: r.bVarchar(), type })
  }
  return out
}

/** ROW e NBCROW (com o mapa de nulos). @param {Reader} r @param {Column[]} cols @param {boolean} nbc */
function rowOf(r, cols, nbc) {
  const nulls = nbc ? r.bytes(Math.ceil(cols.length / 8)) : null
  return cols.map((c, i) => (nulls && ((nulls[i >> 3] ?? 0) >> (i & 7)) & 1 ? null : valueOf(c.type, rawValue(r, c.type))))
}

/**
 * @typedef {{ type: number, columns?: Column[], row?: unknown[], status?: number, count?: bigint, info?: ReturnType<typeof infoOf> }} Token
 */

/** Um token do fluxo de resposta. @param {Reader} r @param {Connection} c @returns {Token} */
function tokenOf(r, c) {
  const type = r.u8()
  switch (type) {
    case 0x81: {
      const columns = columnsOf(r)
      c.columns = columns
      return { type, columns }
    }
    case 0xd1:
    case 0xd2:
      return { type, row: rowOf(r, c.columns, type === 0xd2) }
    case 0xfd:
    case 0xfe:
    case 0xff: {
      const status = r.u16()
      r.u16()
      return { type, status, count: r.u64() }
    }
    case 0xaa:
    case 0xab:
      return { type, info: infoOf(r.bytes(r.u16())) }
    case 0xe3: {
      envChange(c, r.bytes(r.u16()))
      return { type }
    }
    case 0xad:
    case 0xa9:
    case 0xa4:
    case 0xa5:
      r.bytes(r.u16())
      return { type }
    case 0x79:
      r.i32()
      return { type }
    case 0x78:
      r.u16()
      r.u16()
      return { type }
    case 0xe4:
      r.bytes(r.u32())
      return { type }
    case 0xae:
      for (;;) {
        if (r.u8() === 0xff) break
        r.bytes(r.u32())
      }
      return { type }
    case 0xac: {
      r.u16()
      r.bVarchar()
      r.u8()
      r.u32()
      r.u16()
      rawValue(r, typeInfo(r))
      return { type }
    }
    default:
      throw new SqlError(`resposta do banco fora do protocolo (token 0x${type.toString(16)})`, 'NETWORK_ERROR')
  }
}

/** ENVCHANGE: o tamanho do pacote e a transação em curso. @param {Connection} c @param {Buffer} body */
function envChange(c, body) {
  const type = body[0]
  if (type === 8 || type === 9 || type === 10) {
    const len = body[1] ?? 0
    c.descriptor = len === 8 ? Buffer.from(body.subarray(2, 10)) : Buffer.alloc(8)
  } else if (type === 4) {
    const r = new Reader(body, 1)
    const size = Number(r.bVarchar())
    if (size >= 512 && size <= 32767) c.packetSize = size
  }
}

/**
 * Manda um pedido e lê a resposta até o DONE final. Com `onRow` devolvendo true, manda o ATTENTION e
 * descarta o resto. Erro do banco é lançado depois de ler a resposta inteira (a conexão segue usável).
 * @param {Connection} c @param {number} type @param {Buffer} payload
 * @param {{ onColumns?: (cols: Column[]) => Promise<void> | void, onRow?: (row: unknown[]) => Promise<boolean | void> | boolean | void }} [h]
 */
async function request(c, type, payload, h = {}) {
  if (c.failure) throw c.failure
  c.send(type, payload)
  /** @type {ReturnType<typeof infoOf>[]} */
  const errors = []
  /** @type {Column[] | null} */
  let first = null
  let sets = 0
  let count = 0
  let cancelling = false
  let cancelled = false
  for (;;) {
    const tok = await c.parse((r) => tokenOf(r, c))
    if (tok.type === 0x81) {
      if (!tok.columns?.length) continue
      sets++
      if (sets === 1) {
        first = tok.columns
        await h.onColumns?.(tok.columns)
      }
    } else if (tok.type === 0xd1 || tok.type === 0xd2) {
      if (sets === 1 && !cancelling && h.onRow && (await h.onRow(/** @type {unknown[]} */ (tok.row)))) {
        c.send(PACKET.ATTENTION, Buffer.alloc(0))
        cancelling = true
      }
    } else if (tok.type === 0xaa) {
      if ((tok.info?.severity ?? 0) > 10) errors.push(/** @type {ReturnType<typeof infoOf>} */ (tok.info))
    } else if (tok.type === 0xfd || tok.type === 0xfe || tok.type === 0xff) {
      const status = tok.status ?? 0
      if (status & DONE.COUNT && !cancelling) count = Number(tok.count)
      if (cancelling) {
        if (status & DONE.ATTN) {
          cancelled = true
          break
        }
        continue
      }
      if (tok.type !== 0xff && !(status & DONE.MORE)) break
    }
  }
  // Depois do ATTENTION, o servidor desfaz a transação aberta pelo comando cancelado só se não houver outra.
  if (errors.length && !cancelled) throw errorOf(/** @type {ReturnType<typeof infoOf>} */ (errors[0]))
  return { columns: first, count, cancelled }
}

/** ALL_HEADERS com a transação em curso (obrigatório desde o TDS 7.2). @param {Connection} c */
function allHeaders(c) {
  return Buffer.concat([u32le(22), u32le(18), u16le(2), c.descriptor, u32le(1)])
}

/** Um lote de SQL do próprio driver (BEGIN, SAVE, ROLLBACK...). @param {Connection} c @param {string} sql */
function batch(c, sql) {
  return request(c, PACKET.BATCH, Buffer.concat([allHeaders(c), ucs2(sql)]))
}

/** Latin1_General_CI_AS: a collation dos parâmetros de texto (o banco converte para a da coluna). */
const COLLATION = Buffer.from([0x09, 0x04, 0xd0, 0x00, 0x34])

/** nvarchar(max) em PLP. @param {string | null} text */
function nvarcharMax(text) {
  const head = Buffer.concat([u8(0xe7), u16le(0xffff), COLLATION])
  if (text === null) return Buffer.concat([head, Buffer.alloc(8, 0xff)])
  const data = ucs2(text)
  const total = Buffer.alloc(8)
  total.writeBigUInt64LE(BigInt(data.length))
  return Buffer.concat([head, total, ...(data.length ? [u32le(data.length), data] : []), u32le(0)])
}

/** O tipo de cada valor no sp_executesql: inteiro como bigint, número como float, bool como bit, o resto como texto. @param {unknown} v */
function paramOf(v) {
  if (v === null || v === undefined) return { decl: 'nvarchar(max)', bytes: nvarcharMax(null) }
  if (typeof v === 'boolean') return { decl: 'bit', bytes: Buffer.from([0x68, 1, 1, v ? 1 : 0]) }
  if (typeof v === 'bigint' && v <= 9223372036854775807n && v >= -9223372036854775808n) {
    const b = Buffer.alloc(8)
    b.writeBigInt64LE(v)
    return { decl: 'bigint', bytes: Buffer.concat([Buffer.from([0x26, 8, 8]), b]) }
  }
  if (typeof v === 'number' && Number.isFinite(v)) {
    const b = Buffer.alloc(8)
    if (Number.isSafeInteger(v)) {
      b.writeBigInt64LE(BigInt(v))
      return { decl: 'bigint', bytes: Buffer.concat([Buffer.from([0x26, 8, 8]), b]) }
    }
    b.writeDoubleLE(v)
    return { decl: 'float', bytes: Buffer.concat([Buffer.from([0x6d, 8, 8]), b]) }
  }
  if (v instanceof Date) return { decl: 'nvarchar(max)', bytes: nvarcharMax(v.toISOString().replace('Z', '')) }
  return { decl: 'nvarchar(max)', bytes: nvarcharMax(typeof v === 'object' ? JSON.stringify(v) : String(v)) }
}

/** O comando por sp_executesql (RPC 10), com @p1, @p2... @param {Connection} c @param {string} sql @param {unknown[]} values */
function executeSql(c, sql, values) {
  /** @param {string} name @param {Buffer} typed */
  const param = (name, typed) => Buffer.concat([u8(name.length), ucs2(name), u8(0), typed])
  const parts = [allHeaders(c), u16le(0xffff), u16le(10), u16le(0), param('', nvarcharMax(sql))]
  if (values.length) {
    const typed = values.map(paramOf)
    parts.push(param('', nvarcharMax(typed.map((p, i) => `@p${i + 1} ${p.decl}`).join(', '))))
    typed.forEach((p, i) => parts.push(param(`@p${i + 1}`, p.bytes)))
  }
  return Buffer.concat(parts)
}

/** O verbo do comando (SELECT, INSERT...), sem os comentários. @param {string} sql */
function verbOf(sql) {
  const clean = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')
  return (/[A-Za-z]+/.exec(clean)?.[0] || '').toUpperCase()
}

/**
 * Roda o comando e lê até `limit` linhas do primeiro resultado (ou tudo, em lotes, na exportação).
 * @param {Connection} c @param {any} db
 * @param {{ limit: number, batch?: number, onFields?: (f: Column[]) => Promise<void>, onBatch?: (rows: unknown[][]) => Promise<void> }} read
 */
async function execute(c, db, read) {
  /** @type {unknown[][]} */
  let rows = []
  let seen = 0
  /** @type {string[]} */
  let names = []
  const result = await request(c, PACKET.RPC, executeSql(c, db.sql, db.values || []), {
    onColumns: async (cols) => {
      names = uniqueNames(cols.map((col) => col.name))
      await read.onFields?.(cols)
    },
    onRow: async (row) => {
      seen++
      rows.push(row)
      if (read.batch && rows.length >= read.batch) {
        const full = rows
        rows = []
        await read.onBatch?.(full)
      }
      return seen >= read.limit
    }
  })
  if (read.batch && rows.length) await read.onBatch?.(rows)
  const cols = result.columns || []
  return {
    rows: read.batch ? [] : rows.map((row) => Object.fromEntries(names.map((n, i) => [n, row[i]]))),
    fields: cols.map((col, i) => ({ name: names[i] ?? col.name, type: typeName(col.type) })),
    rowCount: cols.length ? seen : result.count,
    truncated: result.cancelled,
    command: verbOf(db.sql)
  }
}

/** Coluna sem nome (select 1) vira coluna1; nome repetido ganha _2. @param {string[]} names */
function uniqueNames(names) {
  const taken = new Set()
  return names.map((name, i) => {
    let n = name || `coluna${i + 1}`
    for (let k = 2; taken.has(n); k++) n = `${name || `coluna${i + 1}`}_${k}`
    taken.add(n)
    return n
  })
}

/** Leitura num BEGIN TRANSACTION que termina em ROLLBACK; escrita em autocommit. @param {Connection} c @param {any} db */
async function run(c, db) {
  if (db.readOnly) await batch(c, 'BEGIN TRANSACTION')
  try {
    const data = await execute(c, db, { limit: db.rowLimit + 1 })
    const truncated = data.rows.length > db.rowLimit
    return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated }
  } finally {
    if (db.readOnly && !c.failure && c.inTransaction) await batch(c, 'IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION').catch(() => undefined)
  }
}

/** Exportação: o resultado inteiro, em lotes por ctx.emit, dentro da transação desfeita no fim. @param {Connection} c @param {any} db @param {any} ctx */
async function stream(c, db, ctx) {
  const size = Math.max(1, Math.floor(db.stream.batchRows || 1000))
  await batch(c, 'BEGIN TRANSACTION')
  try {
    const data = await execute(c, db, {
      limit: Number.MAX_SAFE_INTEGER,
      batch: size,
      onFields: async (cols) => {
        const names = uniqueNames(cols.map((col) => col.name))
        await ctx.emit({ fields: cols.map((col, i) => ({ name: names[i], type: typeName(col.type) })) })
      },
      onBatch: async (rows) => {
        await ctx.emit({ rows })
        c.limits.deadline = Date.now() + ctx.timeoutMs
      }
    })
    return { rows: [], fields: data.fields, rowCount: data.rowCount, truncated: false, command: data.command }
  } finally {
    if (!c.failure && c.inTransaction) await batch(c, 'IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION').catch(() => undefined)
  }
}

/** Conecta, cifra, faz o login e prepara a sessão. @param {any} conn @param {any} db @param {{ deadline: number, signal?: AbortSignal }} limits */
async function connect(conn, db, limits) {
  const t = target(conn)
  const raw = await openSocket(t, limits)
  const c = new Connection(raw, limits)
  try {
    c.send(PACKET.PRELOGIN, prelogin(t.encrypt))
    const encryption = encryptionOf(await c.message())
    if (t.encrypt) {
      if (encryption !== ENCRYPT.ON && encryption !== ENCRYPT.REQ) throw new SqlError('o banco não aceita TLS e a baseUrl pede encrypt=true', 'TLS_FAILURE')
      await startTls(c, t)
    } else if (encryption === ENCRYPT.REQ || encryption === ENCRYPT.ON) {
      throw new SqlError('o banco exige TLS: tire o encrypt=false da baseUrl', 'TLS_FAILURE')
    }
    try {
      await request(c, PACKET.LOGIN7, login7(t, 8192))
    } catch (err) {
      if (/** @type {any} */ (err).code === 'SQLSERVER_ERROR') /** @type {any} */ (err).code = 'AUTH_FAILED'
      throw err
    }
    const ms = Math.max(1, Math.floor(Number(db.timeoutMs) || limits.deadline - Date.now()))
    // Espera por trava também tem limite; o comando em si para pelo ATTENTION no prazo.
    await batch(c, `SET LOCK_TIMEOUT ${ms}; SET XACT_ABORT OFF; SET IMPLICIT_TRANSACTIONS OFF; SET NOCOUNT OFF`)
    return c
  } catch (err) {
    raw.destroy()
    throw err
  }
}

function quit(/** @type {Connection} */ c) {
  c.out.end()
  setTimeout(() => c.raw.destroy(), 1000).unref()
}

// ── Transação de teste ──────────────────────────────────────────────────────────────────────

const SESSION_IDLE_MS = 5 * 60 * 1000
/** Comandos que terminariam ou confundiriam a transação de teste. */
const TRANSACTION_VERBS = new Set(['BEGIN', 'COMMIT', 'ROLLBACK', 'SAVE'])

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
  // Fechar a conexão desfaz a transação aberta no servidor.
  quit(s.c)
}

/** @param {any} ctx @param {any} db @param {{ deadline: number, signal?: AbortSignal }} limits */
async function runInSession(ctx, db, limits) {
  const id = String(db.session.id)
  if (dead.has(id)) throw new SqlError('a transação de teste caiu (a conexão com o banco fechou ou ficou parada): o que ela fez já foi desfeito', 'NETWORK_ERROR')
  const verb = verbOf(db.sql)
  if (TRANSACTION_VERBS.has(verb)) throw new SqlError(`${verb} não cabe na transação de teste: o VVPost abre e desfaz a transação sozinho`, 'CONFIG_ERROR')
  let s = sessions.get(id)
  if (!s) {
    const conn = ctx.connection
    if (!conn) throw new SqlError('escolha um conector com a baseUrl do banco (ex.: sqlserver://localhost:1433/app)', 'CONFIG_ERROR')
    const opened = await connect(conn, db, limits)
    if (sessions.has(id)) quit(opened)
    else {
      // Sem a transação aberta, nada roda na sessão: um comando fora dela não seria desfeito.
      const begin = batch(opened, 'BEGIN TRANSACTION').catch((err) => {
        closeSession(id)
        throw err
      })
      sessions.set(id, { c: opened, queue: begin, n: 0, timer: null, closed: false })
      opened.raw.on('close', () => {
        if (sessions.get(id)?.c === opened) closeSession(id)
      })
    }
    s = /** @type {any} */ (sessions.get(id))
  }
  const session = /** @type {NonNullable<typeof s>} */ (s)
  const lost = () => new SqlError('a transação de teste acabou no meio do fluxo (o comando a confirmou ou desfez): o que veio antes pode ter ficado no banco', 'CONFIG_ERROR')
  const work = session.queue.then(async () => {
    if (session.closed || session.c.failure) throw new SqlError('a transação de teste caiu (a conexão com o banco fechou): o que ela fez já foi desfeito', 'NETWORK_ERROR')
    if (session.timer) clearTimeout(session.timer)
    session.c.limits = limits
    const sp = `vv_${++session.n}`
    await batch(session.c, `SAVE TRANSACTION ${sp}`)
    try {
      const data = await execute(session.c, db, { limit: db.rowLimit + 1 })
      if (!session.c.inTransaction) {
        closeSession(id)
        throw lost()
      }
      // O que só lê volta ao savepoint: nada do que ele fizesse fica na transação.
      if (db.readOnly) await batch(session.c, `ROLLBACK TRANSACTION ${sp}`)
      return { ...data, rows: data.rows.slice(0, db.rowLimit), truncated: data.truncated || data.rows.length > db.rowLimit }
    } catch (err) {
      if (session.closed || session.c.failure) throw err
      const e = /** @type {any} */ (err)
      const doomed = () => {
        closeSession(id)
        return new SqlError(`${e.message}. O erro desfez a transação de teste no banco: os próximos comandos dela falham`, e.code, e.fields)
      }
      if (!session.c.inTransaction) throw doomed()
      // Transação condenada (XACT_STATE -1): não volta ao savepoint; fecha, e o banco desfaz tudo.
      let xact = -1
      await request(session.c, PACKET.RPC, executeSql(session.c, 'select xact_state()', []), {
        onRow: (row) => {
          xact = Number(row[0])
        }
      }).catch(() => undefined)
      if (xact === 1) {
        await batch(session.c, `ROLLBACK TRANSACTION ${sp}`)
        throw err
      }
      throw doomed()
    } finally {
      if (!session.closed) {
        session.timer = setTimeout(() => closeSession(id), SESSION_IDLE_MS)
        session.timer.unref()
      }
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
    if (!s.c.failure && s.c.inTransaction) {
      s.c.limits = { deadline: Date.now() + timeoutMs }
      await batch(s.c, 'IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION')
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
    sqlserver: {
      async send(ctx) {
        const db = /** @type {any} */ (ctx).database
        if (!db) throw new SqlError('o driver só roda pelo VVPost (falta ctx.database)', 'CONFIG_ERROR')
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
        if (!conn) throw new SqlError('escolha um conector com a baseUrl do banco (ex.: sqlserver://localhost:1433/app)', 'CONFIG_ERROR')
        const c = await connect(conn, db, limits)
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
