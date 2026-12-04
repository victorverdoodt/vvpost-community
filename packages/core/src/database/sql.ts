import { t } from '../i18n'
import { bindMongo, checkMongo, compileMongoTemplates, MongoQueryError } from './mongo'

/**
 * Leitura do SQL antes de ir ao banco: quantos comandos há, se algum escreve e onde estão os
 * parâmetros com nome. Não é um parser de SQL: um tokenizador que respeita strings, identificadores
 * entre aspas, comentários e o dollar quoting do Postgres, o bastante para as três perguntas. A
 * transação só leitura do próprio banco é a outra camada (docs/databases.md).
 *
 * O dialeto muda onde um texto ou um comentário termina, e errar isso esconderia um comando de
 * escrita dentro do que parece uma string: no MySQL a barra invertida escapa nas aspas, # comenta,
 * -- só comenta com espaço depois, comentário de bloco não aninha e /*! ... *\/ roda o que tem dentro;
 * no SQL Server [colchetes] são identificadores (com ]] dentro); no Oracle, q'[...]' é texto com o
 * delimitador escolhido e o comentário de bloco não aninha; só o Postgres tem dollar quoting. O MongoDB
 * não tem SQL: o dialeto mongodb leva às mesmas perguntas pelo comando do banco (mongo.ts).
 */

export type Placeholder = 'dollar' | 'question' | 'at' | 'colon' | 'named'

export type SqlDialect = 'postgres' | 'mysql' | 'sqlserver' | 'oracle' | 'mongodb'

/** O dialeto do SQL pelo banco ou protocolo do driver (postgres, mysql, mariadb, sqlserver...). */
export function sqlDialect(engine: string | undefined): SqlDialect {
  const e = (engine ?? '').toLowerCase()
  if (e === 'mysql' || e === 'mariadb') return 'mysql'
  if (e === 'sqlserver' || e === 'mssql') return 'sqlserver'
  if (e === 'oracle') return 'oracle'
  if (e === 'mongodb' || e === 'mongo' || e === 'mongodb+srv') return 'mongodb'
  return 'postgres'
}

interface Token {
  /** word: palavra ou identificador sem aspas; param: :nome; semi: ponto e vírgula; other: o resto. */
  type: 'word' | 'param' | 'semi' | 'other'
  text: string
  start: number
  end: number
}

/** Tokens do SQL, sem comentários, strings e identificadores entre aspas (que viram `other`). */
export function tokenize(sql: string, comments?: [number, number][], dialect: SqlDialect = 'postgres'): Token[] {
  const mysql = dialect === 'mysql'
  // Comentário de bloco só aninha no Postgres e no SQL Server.
  const nests = dialect === 'postgres' || dialect === 'sqlserver'
  const out: Token[] = []
  let i = 0
  const n = sql.length
  while (i < n) {
    const c = sql[i]!
    const start = i
    if (/\s/.test(c)) {
      i++
      continue
    }
    // No MySQL, -- só comenta seguido de espaço (1--1 é conta); # comenta até o fim da linha.
    if ((c === '-' && sql[i + 1] === '-' && (!mysql || i + 2 >= n || /[\s\x00-\x1f]/.test(sql[i + 2]!))) || (mysql && c === '#')) {
      while (i < n && sql[i] !== '\n') i++
      comments?.push([start, i])
      continue
    }
    if (mysql && c === '/' && sql[i + 1] === '*' && /^\/\*M?!/.test(sql.slice(i, i + 4))) {
      // /*! ... */ do MySQL não é comentário: o banco roda o que tem dentro. Só o marcador sai.
      const m = /^\/\*M?!\d*/.exec(sql.slice(i))!
      i += m[0].length
      out.push({ type: 'other', text: m[0], start, end: i })
      continue
    }
    if (c === '/' && sql[i + 1] === '*') {
      // Comentários de bloco aninham no Postgres e no SQL Server; no MySQL, acabam no primeiro */.
      let depth = 1
      i += 2
      while (i < n && depth > 0) {
        if (nests && sql[i] === '/' && sql[i + 1] === '*') {
          depth++
          i += 2
        } else if (sql[i] === '*' && sql[i + 1] === '/') {
          depth--
          i += 2
        } else i++
      }
      comments?.push([start, i])
      continue
    }
    if (dialect === 'oracle' && /[nNqQ]/.test(c) && /^[nN]?[qQ]'/.test(sql.slice(i, i + 3)) && !/[A-Za-z0-9_$#]/.test(sql[i - 1] ?? '')) {
      if (/[nN]/.test(c)) i++
      // q'[...]' do Oracle (e nq'...'): o texto acaba no delimitador de fechamento seguido de aspa.
      const open = sql[i + 2] ?? ''
      const close = ({ '[': ']', '{': '}', '(': ')', '<': '>' } as Record<string, string>)[open] ?? open
      const end = open ? sql.indexOf(`${close}'`, i + 3) : -1
      i = end < 0 ? n : end + 2
      out.push({ type: 'other', text: sql.slice(start, i), start, end: i })
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      i++
      while (i < n) {
        if (sql[i] === c) {
          if (sql[i + 1] === c) i += 2
          else {
            i++
            break
          }
        } else if (sql[i] === '\\' && ((mysql && c !== '`') || (dialect === 'postgres' && c === "'" && /[eE]/.test(sql[start - 1] ?? '')))) i += 2
        else i++
      }
      out.push({ type: 'other', text: sql.slice(start, i), start, end: i })
      continue
    }
    if ((c === '@' || c === '#') && dialect === 'sqlserver' && /[A-Za-z_@#]/.test(sql[i + 1] ?? '')) {
      // @variavel, @@funcao e #temporaria do SQL Server: um nome só, não palavra (@update não é UPDATE).
      i++
      while (i < n && /[A-Za-z0-9_@#$]/.test(sql[i]!)) i++
      out.push({ type: 'other', text: sql.slice(start, i), start, end: i })
      continue
    }
    if (c === '[' && dialect === 'sqlserver') {
      // Identificador do SQL Server: ]] é um ] dentro dele.
      i++
      while (i < n) {
        if (sql[i] === ']') {
          if (sql[i + 1] === ']') i += 2
          else {
            i++
            break
          }
        } else i++
      }
      out.push({ type: 'other', text: sql.slice(start, i), start, end: i })
      continue
    }
    if (c === '$' && dialect === 'postgres') {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i))
      if (tag) {
        const close = sql.indexOf(tag[0], i + tag[0].length)
        i = close < 0 ? n : close + tag[0].length
        out.push({ type: 'other', text: sql.slice(start, i), start, end: i })
        continue
      }
    }
    if (c === ':' && sql[i + 1] === ':') {
      // Cast do Postgres (valor::int): não é parâmetro.
      i += 2
      out.push({ type: 'other', text: '::', start, end: i })
      continue
    }
    if (c === ':' && /[A-Za-z_]/.test(sql[i + 1] ?? '') && sql[i - 1] !== ':') {
      i++
      while (i < n && /[A-Za-z0-9_]/.test(sql[i]!)) i++
      out.push({ type: 'param', text: sql.slice(start + 1, i), start, end: i })
      continue
    }
    if (c === ';') {
      i++
      out.push({ type: 'semi', text: ';', start, end: i })
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      i++
      while (i < n && /[A-Za-z0-9_$]/.test(sql[i]!)) i++
      out.push({ type: 'word', text: sql.slice(start, i), start, end: i })
      continue
    }
    i++
    out.push({ type: 'other', text: c, start, end: i })
  }
  return out
}

/** Comandos que só leem, pelo primeiro verbo. `WITH` e `EXPLAIN` são olhados por dentro. */
const READ_VERBS = new Set(['select', 'values', 'table', 'show', 'describe', 'desc', 'explain', 'with', 'pragma'])
/** Palavras que, em qualquer ponto do comando, mudam dados, schema ou sessão. */
const WRITE_WORDS = new Set([
  'insert',
  'update',
  'delete',
  'merge',
  'upsert',
  'replace',
  'truncate',
  'create',
  'alter',
  'drop',
  'grant',
  'revoke',
  'comment',
  'vacuum',
  'analyze',
  'reindex',
  'cluster',
  'copy',
  'call',
  'exec',
  'execute',
  'do',
  'lock',
  'refresh',
  'set',
  'reset',
  'discard',
  'begin',
  'start',
  'commit',
  'rollback',
  'savepoint',
  'release',
  'prepare',
  'deallocate',
  'listen',
  'notify',
  'unlisten',
  'load',
  'attach',
  'detach',
  'import'
])

/**
 * No SQL Server, um comando novo começa sem ponto e vírgula (`select 1 shutdown` são dois): estas palavras,
 * em qualquer ponto de uma leitura, são um comando que muda o servidor, a sessão ou uma fila.
 */
const SQLSERVER_WRITE_WORDS = new Set([
  'shutdown',
  'dbcc',
  'backup',
  'restore',
  'kill',
  'bulk',
  'checkpoint',
  'reconfigure',
  'setuser',
  'use',
  'deny',
  'revert',
  'save',
  'receive',
  'send',
  'conversation',
  'enable',
  'disable',
  'waitfor',
  'openquery',
  'openrowset',
  'opendatasource',
  'writetext',
  'updatetext'
])

export interface SqlCheck {
  /** Comandos (sem contar o ; do fim). */
  statements: number
  /** O verbo do comando, em minúsculas (select, insert...). */
  verb: string
  /** read: só lê; write: escreve ou muda a sessão. */
  kind: 'read' | 'write'
  /** Por que é escrita (a palavra que decidiu), para a mensagem. */
  reason?: string
  /** Parâmetros com nome, na ordem em que aparecem (repetidos uma vez só). */
  params: string[]
  /** O comando não pôde ser lido (só no MongoDB, cujo comando é um documento). */
  error?: string
}

/** Classifica o SQL: um comando só lê se o verbo é de leitura e nenhuma palavra de escrita aparece nele. */
export function checkSql(sql: string, dialect: SqlDialect = 'postgres'): SqlCheck {
  if (dialect === 'mongodb') return checkMongo(sql)
  const tokens = tokenize(sql, undefined, dialect)
  let statements = 0
  let open = false
  for (const tok of tokens) {
    if (tok.type === 'semi') {
      if (open) statements++
      open = false
    } else open = true
  }
  if (open) statements++
  const words = tokens.filter((tok) => tok.type === 'word').map((tok) => tok.text.toLowerCase())
  const verb = words[0] ?? ''
  const params = [...new Set(tokens.filter((tok) => tok.type === 'param').map((tok) => tok.text))]
  if (!READ_VERBS.has(verb)) return { statements, verb, kind: 'write', reason: verb.toUpperCase() || 'SQL', params }
  // EXPLAIN ANALYZE roda o comando de verdade.
  if (verb === 'explain' && words.includes('analyze')) return { statements, verb, kind: 'write', reason: 'EXPLAIN ANALYZE', params }
  // SELECT ... INTO cria tabela; FOR UPDATE/SHARE trava linhas.
  const into = words.indexOf('into')
  if (verb === 'select' && into > 0) return { statements, verb, kind: 'write', reason: 'SELECT INTO', params }
  for (let i = 1; i < words.length; i++) {
    const w = words[i]!
    if (w === 'for' && ['update', 'share', 'no'].includes(words[i + 1] ?? '')) return { statements, verb, kind: 'write', reason: `FOR ${words[i + 1]!.toUpperCase()}`, params }
    if (dialect === 'sqlserver' && (SQLSERVER_WRITE_WORDS.has(w) || w === 'set') && !isColumnLike(tokens, w)) {
      return { statements, verb, kind: 'write', reason: w.toUpperCase(), params }
    }
    // "set" e "analyze" também aparecem em leituras comuns (ex.: nomes de coluna): só contam no verbo.
    if (w === 'set' || w === 'analyze' || w === 'do' || w === 'start' || w === 'release' || w === 'load' || w === 'import' || w === 'comment' || w === 'replace') continue
    if (WRITE_WORDS.has(w) && !isColumnLike(tokens, w)) return { statements, verb, kind: 'write', reason: w.toUpperCase(), params }
  }
  return { statements, verb, kind: 'read', params }
}

/** "update" e cia. usados como nome (alias, coluna) logo depois de um ponto ou como `as update`: não contam. */
function isColumnLike(tokens: Token[], word: string): boolean {
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    if (tok.type !== 'word' || tok.text.toLowerCase() !== word) continue
    const prev = tokens[i - 1]
    if (prev && prev.type === 'other' && prev.text === '.') continue
    if (prev && prev.type === 'word' && prev.text.toLowerCase() === 'as') continue
    return false
  }
  return true
}

export class SqlParamError extends Error {}

export interface BoundSql {
  sql: string
  values: unknown[]
}

/**
 * Troca os parâmetros com nome (:nome) pelo marcador do banco e devolve os valores na ordem.
 * Com `params` em lista, o SQL já usa o marcador do banco ($1, ?) e nada muda. Parâmetro usado e
 * não informado é erro; informado e não usado também, para um nome errado não passar em silêncio.
 */
export function bindParams(sql: string, params: unknown, placeholder: Placeholder = 'dollar', dialect: SqlDialect = 'postgres'): BoundSql {
  if (dialect === 'mongodb') return mongoOrParamError(() => bindMongo(sql, params))
  if (Array.isArray(params)) return { sql, values: params }
  const given = params && typeof params === 'object' ? (params as Record<string, unknown>) : {}
  const tokens = tokenize(sql, undefined, dialect).filter((tok) => tok.type === 'param')
  const missing = [...new Set(tokens.map((tok) => tok.text).filter((name) => !Object.hasOwn(given, name)))]
  if (missing.length) throw new SqlParamError(t('parâmetro sem valor: {names}', { names: missing.map((m) => `:${m}`).join(', ') }))
  const unused = Object.keys(given).filter((name) => !tokens.some((tok) => tok.text === name))
  if (unused.length) throw new SqlParamError(t('parâmetro informado e não usado no SQL: {names}', { names: unused.join(', ') }))
  if (placeholder === 'named') return { sql, values: tokens.length ? [given] : [] }
  const order: string[] = []
  let out = ''
  let last = 0
  for (const tok of tokens) {
    let index = order.indexOf(tok.text)
    if (placeholder === 'question' || placeholder === 'colon' || index < 0) {
      order.push(tok.text)
      index = order.length - 1
    }
    out += sql.slice(last, tok.start) + (placeholder === 'question' ? '?' : placeholder === 'at' ? `@p${index + 1}` : placeholder === 'colon' ? `:${index + 1}` : `$${index + 1}`)
    last = tok.end
  }
  out += sql.slice(last)
  return { sql: out, values: order.map((name) => given[name]) }
}

/** O SQL com cada {{...}} trocado por um parâmetro, e o texto do {{...}} de cada parâmetro. */
export interface CompiledSql {
  sql: string
  /** Nome do parâmetro (sem os dois-pontos) → o {{...}} original, que o motor resolve como valor. */
  templates: Record<string, string>
}

const TEMPLATE = /\{\{\s*([^{}]+?)\s*\}\}/g

/**
 * Compila os {{VAR}} e {{ $nodes... }} do SQL em parâmetros com nome: `where id = {{CLIENTE}}` vira
 * `where id = :CLIENTE` e o valor segue ao banco como parâmetro, nunca como texto do comando. O mesmo
 * {{...}} vira o mesmo parâmetro. Num comentário, fica como está; dentro de aspas (texto, dollar
 * quoting, identificador) é erro, porque ali o valor viraria parte do comando: junte fora das aspas
 * ('%' || {{TERMO}} || '%').
 */
export function compileSqlTemplates(sql: string, dialect: SqlDialect = 'postgres'): CompiledSql {
  if (!sql.includes('{{')) return { sql, templates: {} }
  if (dialect === 'mongodb') return mongoOrParamError(() => compileMongoTemplates(sql))
  const comments: [number, number][] = []
  const tokens = tokenize(sql, comments, dialect)
  const taken = new Set(tokens.filter((tok) => tok.type === 'param').map((tok) => tok.text))
  const quoted = tokens.filter((tok) => tok.type === 'other' && tok.text.length > 1 && /^['"`[$]/.test(tok.text))
  const inside = (spans: { start: number; end: number }[], at: number) => spans.some((s) => at >= s.start && at < s.end)
  const templates: Record<string, string> = {}
  const byExpr = new Map<string, string>()
  let out = ''
  let last = 0
  for (const m of sql.matchAll(TEMPLATE)) {
    const at = m.index
    if (inside(comments.map(([start, end]) => ({ start, end })), at)) continue
    if (inside(quoted, at)) {
      throw new SqlParamError(
        t("{template} está dentro de aspas: o valor entra como parâmetro, então junte fora delas (por exemplo '%' || {template} || '%')", { template: m[0] })
      )
    }
    const expr = m[1]!
    let name = byExpr.get(expr)
    if (!name) {
      const base = expr.replace(/^\$+/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'valor'
      const start = /^[A-Za-z_]/.test(base) ? base : `v_${base}`
      name = start
      for (let n = 2; taken.has(name); n++) name = `${start}_${n}`
      taken.add(name)
      byExpr.set(expr, name)
      templates[name] = m[0]
    }
    // Um espaço antes quando o {{...}} vem colado a uma palavra ou a dois-pontos (a::{{T}} não é parâmetro).
    const glue = /[A-Za-z0-9_:]$/.test(sql.slice(0, at)) ? ' ' : ''
    out += sql.slice(last, at) + glue + `:${name}`
    last = at + m[0].length
  }
  out += sql.slice(last)
  return { sql: out, templates }
}

/** O erro de leitura do comando do MongoDB como o erro de parâmetro do SQL (vira ConfigError no gate). */
function mongoOrParamError<T>(fn: () => T): T {
  try {
    return fn()
  } catch (err) {
    if (err instanceof MongoQueryError) throw new SqlParamError(err.message)
    throw err
  }
}

/**
 * O comando para a trilha: textos e números trocados por ?, para nenhum valor escrito no comando sair
 * da máquina (os :nome já não têm valor). Cortado em 4000 caracteres.
 */
export function redactStatement(sql: string, dialect: SqlDialect = 'postgres'): string {
  let out: string
  if (dialect === 'mongodb') {
    out = sql
      .replace(/(["'])(?:\\.|(?!\1)[^\\])*\1/g, '?')
      .replace(/\/(?![*/])(?:\\.|[^/\n\\])+\/[a-z]*/g, '?')
      .replace(/(^|[^A-Za-z0-9_$.:])-?\d+(\.\d+)?([eE][-+]?\d+)?\b/g, '$1?')
  } else {
    // Trechos que saem: comentário (some) e texto literal (vira ?). Números saem depois, só fora deles.
    const comments: [number, number][] = []
    const cuts: { start: number; end: number; text: string }[] = []
    const tokens = tokenize(sql, comments, dialect)
    for (const [a, b] of comments) cuts.push({ start: a, end: b, text: ' ' })
    tokens.forEach((tok, k) => {
      if (tok.type !== 'other') return
      const quoted = tok.text.startsWith("'") || (dialect === 'mysql' && tok.text.startsWith('"'))
      const dollar = dialect === 'postgres' && /^\$[A-Za-z_0-9]*\$/.test(tok.text)
      const oracleQ = dialect === 'oracle' && /^[nN]?[qQ]'/.test(tok.text)
      if (!quoted && !dollar && !oracleQ) return
      // N'...', E'...', X'...', B'...': o prefixo vai junto.
      const prev = tokens[k - 1]
      const from = prev && prev.type === 'word' && prev.end === tok.start && /^[NEXBnexb]$/.test(prev.text) ? prev.start : tok.start
      cuts.push({ start: from, end: tok.end, text: '?' })
    })
    cuts.sort((a, b) => a.start - b.start)
    const numbers = (part: string): string => part.replace(/(^|[^A-Za-z0-9_$@#:.])(0[xX][0-9A-Fa-f]+|\d+(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)/g, '$1?')
    out = ''
    let last = 0
    for (const cut of cuts) {
      if (cut.start < last) continue
      out += numbers(sql.slice(last, cut.start)) + cut.text
      last = cut.end
    }
    out += numbers(sql.slice(last))
  }
  out = out.replace(/\s+/g, ' ').trim()
  return out.length > 4000 ? `${out.slice(0, 4000)}…` : out
}
