import { t } from '../i18n'

/**
 * A consulta do MongoDB antes de ir ao banco. O texto é um comando só, em uma de duas formas:
 *
 * - a do shell: `db.pedidos.find({ status: :status }).sort({ criado: -1 }).limit(20)`, com find, findOne,
 *   aggregate, countDocuments, estimatedDocumentCount, distinct, insertOne/Many, updateOne/Many, replaceOne,
 *   deleteOne/Many, createIndex, drop e db.runCommand(...), db.getCollection('nome') para nomes com símbolos;
 * - o documento de comando do banco: `{ find: "pedidos", filter: { status: :status } }`.
 *
 * O JSON é o do shell: chave sem aspas, aspas simples, vírgula sobrando, comentários, ObjectId("..."),
 * ISODate("..."), NumberLong, NumberDecimal, UUID e /regex/i, que viram EJSON. `:nome` numa posição de
 * valor é parâmetro: o valor entra como valor no documento (nunca como texto a ser lido de novo).
 *
 * Só lê o comando da lista de leitura (find, aggregate sem $out nem $merge, count, distinct, list*...);
 * o resto escreve. O MongoDB não tem transação só leitura, então a lista é a trava.
 */

export class MongoQueryError extends Error {}

/** Um parâmetro :nome no meio do documento, até ser trocado pelo valor. */
class Param {
  constructor(readonly name: string) {}
}

type Value = null | boolean | number | string | Param | Value[] | { [key: string]: Value }

/** Comandos que só leem. */
const READ_COMMANDS = new Set([
  'find',
  'aggregate',
  'count',
  'distinct',
  'listcollections',
  'listindexes',
  'collstats',
  'dbstats',
  'ping',
  'buildinfo',
  'hello',
  'ismaster',
  'connectionstatus',
  'explain',
  'listsearchindexes'
])

// ── Leitura do texto ─────────────────────────────────────────────────────────────────────────

class Reader {
  i = 0
  constructor(readonly text: string) {}

  fail(message: string): never {
    const before = this.text.slice(0, this.i)
    const line = before.split('\n').length
    const col = this.i - before.lastIndexOf('\n')
    throw new MongoQueryError(t('{message} (linha {line}, coluna {col})', { message, line, col }))
  }

  /** Pula espaço e comentários. */
  space(): void {
    const s = this.text
    for (;;) {
      while (this.i < s.length && /\s/.test(s[this.i]!)) this.i++
      if (s.startsWith('//', this.i)) {
        const end = s.indexOf('\n', this.i)
        this.i = end < 0 ? s.length : end + 1
      } else if (s.startsWith('/*', this.i)) {
        const end = s.indexOf('*/', this.i + 2)
        if (end < 0) this.fail(t('comentário sem fim'))
        this.i = end + 2
      } else return
    }
  }

  peek(): string {
    this.space()
    return this.text[this.i] ?? ''
  }

  eat(c: string): boolean {
    if (this.peek() !== c) return false
    this.i++
    return true
  }

  expect(c: string): void {
    if (!this.eat(c)) this.fail(t('esperava "{c}"', { c }))
  }

  ident(): string {
    this.space()
    const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(this.text.slice(this.i))
    if (!m) this.fail(t('esperava um nome'))
    this.i += m[0].length
    return m[0]
  }

  string(): string {
    const q = this.text[this.i]!
    let out = ''
    this.i++
    while (this.i < this.text.length) {
      const c = this.text[this.i++]!
      if (c === q) return out
      if (c === '\\') {
        const e = this.text[this.i++] ?? ''
        const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', '0': '\0' }
        if (e === 'u') {
          out += String.fromCharCode(parseInt(this.text.slice(this.i, this.i + 4), 16))
          this.i += 4
        } else out += map[e] ?? e
      } else out += c
    }
    this.fail(t('texto sem a aspa de fechamento'))
  }

  value(): Value {
    const c = this.peek()
    if (c === '{') return this.object()
    if (c === '[') return this.array()
    if (c === '"' || c === "'") return this.string()
    if (c === ':') {
      this.i++
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.text.slice(this.i))
      if (!m) this.fail(t('esperava o nome do parâmetro depois de ":"'))
      this.i += m[0].length
      return new Param(m[0])
    }
    if (c === '/') return this.regex()
    const num = /^[-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|Infinity)/.exec(this.text.slice(this.i))
    if (num) {
      this.i += num[0].length
      return Number(num[0])
    }
    const word = this.ident()
    if (word === 'true') return true
    if (word === 'false') return false
    if (word === 'null' || word === 'undefined') return null
    if (word === 'new') return this.call(this.ident())
    if (this.peek() === '(') return this.call(word)
    this.fail(t('valor inesperado: {word}', { word }))
  }

  object(): { [key: string]: Value } {
    this.expect('{')
    const out: { [key: string]: Value } = {}
    while (!this.eat('}')) {
      const c = this.peek()
      const key = c === '"' || c === "'" ? this.string() : /[-\d]/.test(c) ? String(this.value()) : this.key()
      this.expect(':')
      if (Object.hasOwn(out, key)) this.fail(t('chave repetida: {key}', { key }))
      out[key] = this.value()
      if (!this.eat(',')) {
        this.expect('}')
        break
      }
    }
    return out
  }

  /** Chave sem aspas: nome com $ e pontos (a.b.c, $gte). */
  key(): string {
    this.space()
    const m = /^[A-Za-z_$][A-Za-z0-9_$.]*/.exec(this.text.slice(this.i))
    if (!m) this.fail(t('esperava uma chave'))
    this.i += m[0].length
    return m[0]
  }

  array(): Value[] {
    this.expect('[')
    const out: Value[] = []
    while (!this.eat(']')) {
      out.push(this.value())
      if (!this.eat(',')) {
        this.expect(']')
        break
      }
    }
    return out
  }

  regex(): Value {
    const s = this.text
    let i = this.i + 1
    let pattern = ''
    let klass = false
    for (; i < s.length; i++) {
      const c = s[i]!
      if (c === '\\') {
        pattern += c + (s[i + 1] ?? '')
        i++
        continue
      }
      if (c === '[') klass = true
      else if (c === ']') klass = false
      else if (c === '/' && !klass) break
      else if (c === '\n') break
      pattern += c
    }
    if (s[i] !== '/') this.fail(t('expressão regular sem a barra de fechamento'))
    const flags = /^[a-z]*/.exec(s.slice(i + 1))![0]
    this.i = i + 1 + flags.length
    return { $regularExpression: { pattern, options: [...flags].sort().join('') } }
  }

  /** ObjectId("..."), ISODate("..."), NumberLong(...) e cia., no EJSON que o driver entende. */
  call(name: string): Value {
    this.expect('(')
    const args: Value[] = []
    while (!this.eat(')')) {
      args.push(this.value())
      if (!this.eat(',')) {
        this.expect(')')
        break
      }
    }
    const arg = args[0]
    const text = (v: Value | undefined) => (v instanceof Param || typeof v !== 'string' ? (v instanceof Param ? v : String(v ?? '')) : v)
    switch (name) {
      case 'ObjectId':
        return { $oid: text(arg) as Value }
      case 'ISODate':
      case 'Date':
        return arg === undefined ? this.fail(t('{name}() precisa da data', { name })) : { $date: (typeof arg === 'number' ? { $numberLong: String(arg) } : text(arg)) as Value }
      case 'NumberLong':
        return { $numberLong: text(arg) as Value }
      case 'NumberInt':
        return { $numberInt: text(arg) as Value }
      case 'NumberDecimal':
        return { $numberDecimal: text(arg) as Value }
      case 'UUID':
        return { $uuid: text(arg) as Value }
      default:
        this.fail(t('função desconhecida no JSON: {name}()', { name }))
    }
  }
}

// ── A forma do shell ────────────────────────────────────────────────────────────────────────

type Call = { method: string; args: Value[] }

function readCalls(r: Reader): Call[] {
  const calls: Call[] = []
  while (r.eat('.')) {
    const method = r.ident()
    r.expect('(')
    const args: Value[] = []
    while (!r.eat(')')) {
      args.push(r.value())
      if (!r.eat(',')) {
        r.expect(')')
        break
      }
    }
    calls.push({ method, args })
  }
  return calls
}

const obj = (v: Value | undefined): { [key: string]: Value } | undefined => (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Param) ? v : undefined)

/** O documento de comando do que o shell escreveria (db.colecao.metodo(...).encadeado(...)). */
function shellCommand(r: Reader): { [key: string]: Value } {
  r.ident() // db
  r.expect('.')
  let collection = ''
  let first: Call | undefined
  // db.getCollection('nome') ou db.nome.com.pontos.metodo(
  const start = r.i
  const name = r.ident()
  if (name === 'getCollection' && r.peek() === '(') {
    r.expect('(')
    const v = r.value()
    r.expect(')')
    if (typeof v !== 'string') r.fail(t('getCollection precisa do nome da coleção entre aspas'))
    collection = v
  } else if ((name === 'runCommand' || name === 'getSiblingDB' || name === 'adminCommand') && r.peek() === '(') {
    if (name !== 'runCommand') r.fail(t('{name} não vale aqui: a consulta roda no banco da URL do conector', { name }))
    r.expect('(')
    const doc = obj(r.value())
    r.eat(',')
    r.expect(')')
    if (!doc) r.fail(t('runCommand precisa do documento do comando'))
    if (readCalls(r).length) r.fail(t('runCommand não encadeia métodos'))
    return doc
  } else {
    r.i = start
    const parts: string[] = []
    for (;;) {
      parts.push(r.ident())
      r.space()
      if (r.text[r.i] === '(') break
      r.expect('.')
    }
    const method = parts.pop()!
    collection = parts.join('.')
    if (!collection) r.fail(t('falta a coleção: db.colecao.{method}(...)', { method }))
    r.expect('(')
    const args: Value[] = []
    while (!r.eat(')')) {
      args.push(r.value())
      if (!r.eat(',')) {
        r.expect(')')
        break
      }
    }
    first = { method, args }
  }
  const calls = readCalls(r)
  if (!first) {
    first = calls.shift()
    if (!first) r.fail(t('falta o método: db.getCollection("x").find(...)'))
  }
  const chain = calls.filter((c) => c.method !== 'toArray' && c.method !== 'pretty')
  const [a, b, c] = first.args
  const plain = (): void => {
    if (chain.length) r.fail(t('{method}() não encadeia {next}()', { method: first!.method, next: chain[0]!.method }))
  }
  switch (first.method) {
    case 'find':
    case 'findOne': {
      const cmd: { [key: string]: Value } = { find: collection, filter: a ?? {} }
      if (b !== undefined) cmd['projection'] = b
      if (first.method === 'findOne') {
        cmd['limit'] = 1
        cmd['singleBatch'] = true
      }
      const allowed: Record<string, string> = { sort: 'sort', limit: 'limit', skip: 'skip', projection: 'projection', hint: 'hint', collation: 'collation', comment: 'comment', maxTimeMS: 'maxTimeMS', batchSize: 'batchSize' }
      for (const step of chain) {
        const key = allowed[step.method]
        if (!key || first.method === 'findOne') r.fail(t('{method}() não encadeia {next}()', { method: first.method, next: step.method }))
        cmd[key] = step.args[0] ?? null
      }
      return cmd
    }
    case 'aggregate': {
      plain()
      if (!Array.isArray(a) && !(a instanceof Param)) r.fail(t('aggregate precisa da lista de estágios: aggregate([ ... ])'))
      return { aggregate: collection, pipeline: a, cursor: {}, ...(obj(b) ?? {}) }
    }
    case 'countDocuments': {
      plain()
      // Como o countDocuments do driver: um aggregate que conta o que o filtro acha (0 quando não acha nada).
      const opts = obj(b) ?? {}
      return {
        aggregate: collection,
        pipeline: [
          { $match: a ?? {} },
          ...(opts['skip'] !== undefined ? [{ $skip: opts['skip'] }] : []),
          ...(opts['limit'] !== undefined ? [{ $limit: opts['limit'] }] : []),
          { $group: { _id: null, n: { $sum: 1 } } },
          // O $facet sempre devolve um documento: com nada achado, n é 0.
          { $facet: { c: [] } },
          { $project: { n: { $ifNull: [{ $arrayElemAt: ['$c.n', 0] }, 0] } } }
        ],
        cursor: {}
      }
    }
    case 'estimatedDocumentCount':
      plain()
      return { count: collection }
    case 'distinct':
      plain()
      if (typeof a !== 'string') r.fail(t('distinct precisa do campo entre aspas'))
      return { distinct: collection, key: a, ...(b !== undefined && { query: b }) }
    case 'insertOne':
      plain()
      return { insert: collection, documents: [a ?? {}] }
    case 'insertMany':
      plain()
      if (!Array.isArray(a) && !(a instanceof Param)) r.fail(t('insertMany precisa da lista de documentos'))
      return { insert: collection, documents: a, ...(obj(b) ?? {}) }
    case 'updateOne':
    case 'updateMany':
    case 'replaceOne': {
      plain()
      const opts = obj(c) ?? {}
      return { update: collection, updates: [{ q: a ?? {}, u: b ?? {}, multi: first.method === 'updateMany', ...opts }] }
    }
    case 'deleteOne':
    case 'deleteMany':
      plain()
      return { delete: collection, deletes: [{ q: a ?? {}, limit: first.method === 'deleteOne' ? 1 : 0, ...(obj(b) ?? {}) }] }
    case 'createIndex': {
      plain()
      const keys = obj(a)
      if (!keys) r.fail(t('createIndex precisa das chaves: createIndex({ campo: 1 })'))
      const opts = obj(b) ?? {}
      const auto = Object.entries(keys)
        .map(([k, v]) => `${k}_${typeof v === 'object' ? 'x' : String(v)}`)
        .join('_')
      return { createIndexes: collection, indexes: [{ key: keys, name: auto, ...opts }] }
    }
    case 'drop':
      plain()
      return { drop: collection }
    default:
      r.fail(t('método do shell que a consulta não conhece: {method}()', { method: first.method }))
  }
}

/** Lê o texto num documento de comando, com os :nome ainda como parâmetros. */
function parse(text: string): { [key: string]: Value } {
  const r = new Reader(text)
  const c = r.peek()
  let cmd: { [key: string]: Value } = {}
  if (c === '{') cmd = r.object()
  else if (text.slice(r.i).startsWith('db.') || /^db\s*\./.test(text.slice(r.i))) cmd = shellCommand(r)
  else r.fail(t('a consulta do MongoDB é db.colecao.metodo(...) ou o documento do comando ({ find: "colecao", ... })'))
  r.eat(';')
  if (r.peek() !== '') r.fail(t('um comando por consulta'))
  if (!Object.keys(cmd).length) r.fail(t('o documento do comando está vazio'))
  return cmd
}

// ── Classificação, parâmetros e {{...}} ────────────────────────────────────────────────────

function params(v: Value, out: string[]): string[] {
  if (v instanceof Param) {
    if (!out.includes(v.name)) out.push(v.name)
  } else if (Array.isArray(v)) v.forEach((x) => params(x, out))
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => params(x, out))
  return out
}

/** Algum estágio $out ou $merge (em qualquer nível, $facet e $lookup inclusive)? */
function writesStage(v: unknown): string | undefined {
  if (Array.isArray(v)) {
    for (const x of v) {
      const found = writesStage(x)
      if (found) return found
    }
  } else if (v && typeof v === 'object' && !(v instanceof Param)) {
    for (const [k, x] of Object.entries(v)) {
      if (k === '$out' || k === '$merge') return k
      const found = writesStage(x)
      if (found) return found
    }
  }
  return undefined
}

export interface MongoCheck {
  statements: number
  verb: string
  kind: 'read' | 'write'
  reason?: string
  params: string[]
  error?: string
}

/** O comando é de leitura? (no documento já com os valores, para um valor não esconder um $merge). */
export function classifyMongo(cmd: Record<string, unknown>): { verb: string; kind: 'read' | 'write'; reason?: string } {
  const verb = Object.keys(cmd)[0] ?? ''
  const lower = verb.toLowerCase()
  if (lower === 'explain') {
    const inner = cmd[verb]
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      const c = classifyMongo(inner as Record<string, unknown>)
      // explain com verbosity executionStats roda o comando de verdade: só lê se o de dentro só lê.
      return { verb, kind: c.kind, ...(c.reason && { reason: c.reason }) }
    }
  }
  if (!READ_COMMANDS.has(lower)) return { verb, kind: 'write', reason: verb }
  const stage = writesStage(cmd)
  if (stage) return { verb, kind: 'write', reason: stage }
  return { verb, kind: 'read' }
}

/** Como o checkSql: quantos comandos, o verbo, se escreve e os parâmetros. Não lança: o erro vem em `error`. */
export function checkMongo(text: string): MongoCheck {
  if (!text.trim()) return { statements: 0, verb: '', kind: 'read', params: [] }
  let cmd: { [key: string]: Value } = {}
  try {
    cmd = parse(text)
  } catch (err) {
    if (!(err instanceof MongoQueryError)) throw err
    return { statements: 1, verb: '', kind: 'write', reason: 'MongoDB', params: [], error: err.message }
  }
  return { statements: 1, ...classifyMongo(cmd), params: params(cmd, []) }
}

/** O documento do comando em JSON (EJSON relaxado), com o valor de cada :nome no lugar dele. */
export function bindMongo(text: string, given: unknown): { sql: string; values: unknown[] } {
  const cmd = parse(text)
  if (Array.isArray(given) && given.length) throw new MongoQueryError(t('no MongoDB os parâmetros são um objeto ({ "nome": valor })'))
  const values = given && typeof given === 'object' && !Array.isArray(given) ? (given as Record<string, unknown>) : {}
  const used = params(cmd, [])
  const missing = used.filter((n) => !Object.hasOwn(values, n))
  if (missing.length) throw new MongoQueryError(t('parâmetro sem valor: {names}', { names: missing.map((m) => `:${m}`).join(', ') }))
  const unused = Object.keys(values).filter((n) => !used.includes(n))
  if (unused.length) throw new MongoQueryError(t('parâmetro informado e não usado no comando: {names}', { names: unused.join(', ') }))
  const fill = (v: Value): unknown => {
    if (v instanceof Param) return values[v.name] === undefined ? null : values[v.name]
    if (Array.isArray(v)) return v.map(fill)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
    return v
  }
  return { sql: JSON.stringify(fill(cmd)), values: [] }
}

/** Posições de texto entre aspas e de comentários, para os {{...}} (fora de aspas viram parâmetro). */
function spans(text: string): { quoted: [number, number][]; comments: [number, number][] } {
  const quoted: [number, number][] = []
  const comments: [number, number][] = []
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (c === '"' || c === "'") {
      const start = i
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++
      quoted.push([start, i + 1])
    } else if (text.startsWith('//', i)) {
      const end = text.indexOf('\n', i)
      comments.push([i, end < 0 ? text.length : end])
      i = end < 0 ? text.length : end
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2)
      comments.push([i, end < 0 ? text.length : end + 2])
      i = end < 0 ? text.length : end + 1
    }
  }
  return { quoted, comments }
}

const TEMPLATE = /\{\{\s*([^{}]+?)\s*\}\}/g

/**
 * {{VAR}} e {{ $nodes... }} viram parâmetros :nome, como no SQL. Um texto que é só o {{...}}
 * ("{{CLIENTE}}") também vira parâmetro; dentro de um texto maior é erro.
 */
export function compileMongoTemplates(text: string, taken: string[] = []): { sql: string; templates: Record<string, string> } {
  if (!text.includes('{{')) return { sql: text, templates: {} }
  const { quoted, comments } = spans(text)
  const names = new Set(taken)
  try {
    params(parse(text.replace(TEMPLATE, (m) => 'null'.padEnd(m.length))), []).forEach((n) => names.add(n))
  } catch {
    // Texto ainda incompleto: os nomes tomados só evitam colisão.
  }
  const templates: Record<string, string> = {}
  const byExpr = new Map<string, string>()
  let out = ''
  let last = 0
  for (const m of text.matchAll(TEMPLATE)) {
    let at = m.index
    let end = at + m[0].length
    if (comments.some(([s, e]) => at >= s && at < e)) continue
    const inQuotes = quoted.find(([s, e]) => at > s && at < e)
    if (inQuotes) {
      // "{{VAR}}" sozinho entre aspas: o parâmetro ocupa o lugar do texto inteiro.
      if (inQuotes[0] === at - 1 && inQuotes[1] === end + 1) {
        at = inQuotes[0]
        end = inQuotes[1]
      } else {
        throw new MongoQueryError(t('{template} está no meio de um texto: use o {{...}} como valor inteiro ("{template}")', { template: m[0] }))
      }
    }
    const expr = m[1]!
    let name = byExpr.get(expr)
    if (!name) {
      const base = expr.replace(/^\$+/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'valor'
      const first = /^[A-Za-z_]/.test(base) ? base : `v_${base}`
      name = first
      for (let n = 2; names.has(name); n++) name = `${first}_${n}`
      names.add(name)
      byExpr.set(expr, name)
      templates[name] = m[0]
    }
    out += text.slice(last, at) + `:${name}`
    last = end
  }
  out += text.slice(last)
  return { sql: out, templates }
}
