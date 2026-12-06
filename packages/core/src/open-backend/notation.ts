/**
 * A notação do Open Backend (v0): uma linha por objeto, filhos por indentação de dois espaços.
 *
 *   openbackend 0 loja
 *   connector loja-api "Loja API" base={{LOJA_URL}}
 *     POST /pedidos criarPedido "Cria um pedido"
 *       body NovoPedido
 *       201 Pedido
 *   schema Pedido {id: string, total: number>=0}
 *   env homolog LOJA_URL LOJA_API_KEY*
 *   kind outbox "Outbox" {table: string}
 *   queue pedidos.criados "Pedido criado" payload=json{...} producer->service:loja @src/fila.js:3
 *
 * Atributo `k=v` (texto sem espaço fica sem aspas; o resto em JSON), ligação `rel->tipo:nome`, fonte `@arquivo:linha`,
 * resumo entre aspas logo depois do nome. A mesma entrada dá sempre o mesmo texto, e o texto volta ao mesmo modelo.
 */
import { t } from '../i18n'
import { emitType, parseType, TypeSyntaxError } from './types'
import { emptyOpenBackend, type ObAttrs, type ObConnector, type ObEndpoint, type ObLink, type ObObject, type OpenBackend } from './model'

export const OB_VERSION = 0
const RESERVED = new Set(['openbackend', 'connector', 'schema', 'env', 'kind'])
const LINK = /^[a-z][a-z0-9-]*->[a-z][a-z0-9-]*:\S+$/
const QUOTED_LINK = /^([a-z][a-z0-9-]*)->([a-z][a-z0-9-]*:)?("(?:[^"\\]|\\.)*")$/s
const METHOD = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)$/
const STATUS = /^([1-5]\d\d|[1-5]XX|default)$/

// ---------------------------------------------------------------------------------------------------------------------
// Escrita

/** Texto sem espaço, aspas, = ou -> que não pareça número, booleano ou JSON: sem aspas. */
export const bare = (v: string) => /^[^\s"=[\]{}@#][^\s"=]*$/.test(v) && !v.includes('->') && !/^(true|false|null|-?\d[\d.eE+-]*)$/.test(v)
export const word = (v: string) => (bare(v) ? v : JSON.stringify(v))
export const value = (v: unknown) => (typeof v === 'string' ? word(v) : JSON.stringify(v))
const attrs = (a: ObAttrs) =>
  Object.entries(a)
    .map(([k, v]) => ` ${k}=${value(v)}`)
    .join('')
/** `rel->tipo:nome`; o nome com espaço ou aspas vai em JSON (`usa->route:"GET /x"`). */
const linkTo = (to: string) => {
  const m = /^([a-z][a-z0-9-]*):(.*)$/s.exec(to)
  return m && !/^\S+$/.test(to) ? `${m[1]}:${JSON.stringify(m[2])}` : /^\S+$/.test(to) ? to : JSON.stringify(to)
}
const links = (l: ObLink[]) => l.map((x) => ` ${x.rel}->${linkTo(x.to)}`).join('')

export function emitOpenBackend(ob: OpenBackend): string {
  const L: string[] = [`openbackend ${OB_VERSION} ${word(ob.name)}${attrs(ob.attrs ?? {})}`]
  for (const c of ob.connectors) {
    L.push('', `connector ${word(c.id)}${c.name !== undefined ? ` ${JSON.stringify(c.name)}` : ''}${attrs(c.attrs)}`)
    for (const e of c.endpoints) {
      L.push(`  ${e.method} ${word(e.path)} ${word(e.id)}${e.name !== undefined ? ` ${JSON.stringify(e.name)}` : ''}${attrs(e.attrs)}${links(e.links)}`)
      if (e.params !== undefined) L.push(`    params ${emitType(e.params)}`)
      if (e.query !== undefined) L.push(`    query ${emitType(e.query)}`)
      if (e.headers !== undefined) L.push(`    headers ${emitType(e.headers)}`)
      if (e.body !== undefined) L.push(`    body ${emitType(e.body)}`)
      for (const r of e.responses) L.push(`    ${r.status}${r.type !== undefined ? ` ${emitType(r.type)}` : ''}`)
    }
  }
  const names = Object.keys(ob.schemas)
  if (names.length) L.push('')
  for (const n of names) L.push(`schema ${word(n)} ${emitType(ob.schemas[n]!)}`)
  if (ob.environments.length) L.push('')
  for (const e of ob.environments) L.push(`env ${word(e.id)}${e.variables.map((v) => ` ${v.name}${v.secret ? '*' : ''}`).join('')}`)
  if (ob.kinds.length || ob.objects.length) L.push('')
  for (const k of ob.kinds)
    L.push(`kind ${word(k.name)}${k.title !== undefined ? ` ${JSON.stringify(k.title)}` : ''}${k.attributes !== undefined ? ` ${emitType(k.attributes)}` : ''}`)
  for (const o of ob.objects) {
    L.push(
      `${o.kind} ${word(o.name)}${o.summary !== undefined ? ` ${JSON.stringify(o.summary)}` : ''}${attrs(o.attrs)}${links(o.links)}${o.source.map((s) => ` @${s.file}${s.line ? `:${s.line}` : ''}`).join('')}`
    )
    if (o.description !== undefined) L.push(`  description ${JSON.stringify(o.description)}`)
  }
  return L.join('\n') + '\n'
}

// ---------------------------------------------------------------------------------------------------------------------
// Leitura

export class ObSyntaxError extends Error {
  constructor(
    message: string,
    readonly line: number
  ) {
    super(`linha ${line}: ${message}`)
  }
}

/** Os pedaços de uma linha: palavra, "texto", [json] ou {json}, com k=valor e rel->alvo inteiros. */
export function tokens(text: string, line: number): string[] {
  const out: string[] = []
  let i = 0
  const scanValue = (): void => {
    const c = text[i]
    if (c === '"') {
      i++
      while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1
      if (i >= text.length) throw new ObSyntaxError(t('aspas sem fechar'), line)
      i++
    } else if (c === '[' || c === '{') {
      let depth = 0
      let inStr = false
      for (; i < text.length; i++) {
        const ch = text[i]
        if (inStr) {
          if (ch === '\\') i++
          else if (ch === '"') inStr = false
        } else if (ch === '"') inStr = true
        else if (ch === '[' || ch === '{') depth++
        else if ((ch === ']' || ch === '}') && --depth === 0) {
          i++
          return
        }
      }
      throw new ObSyntaxError(t('JSON sem fechar'), line)
    } else while (i < text.length && !/\s/.test(text[i]!)) i++
  }
  while (i < text.length) {
    if (/\s/.test(text[i]!)) {
      i++
      continue
    }
    const start = i
    const key = /^[A-Za-z_$][\w$-]*=/.exec(text.slice(i))
    // Ligação com o nome entre aspas: `rel->tipo:"nome com espaço"` ou `rel->"tipo:nome com espaço"`.
    const link = /^[a-z][a-z0-9-]*->(?:[a-z][a-z0-9-]*:)?(?=")/.exec(text.slice(i))
    if (key) i += key[0].length
    else if (link) i += link[0].length
    scanValue()
    out.push(text.slice(start, i))
  }
  return out
}

export function readValue(raw: string, line: number): unknown {
  if (/^["[{]/.test(raw) || /^(true|false|null|-?\d[\d.eE+-]*)$/.test(raw)) {
    try {
      return JSON.parse(raw)
    } catch {
      throw new ObSyntaxError(t('valor inválido: {raw}', { raw }), line)
    }
  }
  return raw
}
export const readWord = (raw: string, line: number): string => {
  const v = readValue(raw, line)
  return typeof v === 'string' ? v : raw
}

/** Atributos, ligações e fontes no fim de uma linha. */
function tail(toks: string[], line: number) {
  const a: ObAttrs = {}
  const l: ObLink[] = []
  const src: { file: string; line?: number }[] = []
  for (const tok of toks) {
    if (tok.startsWith('@')) {
      const m = /^@(.+?)(?::(\d+))?$/.exec(tok)!
      src.push({ file: m[1]!, ...(m[2] && { line: Number(m[2]) }) })
    } else if (LINK.test(tok) && !/^[^>]*->[a-z][a-z0-9-]*:"/.test(tok)) {
      const at = tok.indexOf('->')
      l.push({ rel: tok.slice(0, at), to: tok.slice(at + 2) })
    } else if (QUOTED_LINK.test(tok)) {
      const m = QUOTED_LINK.exec(tok)!
      l.push({ rel: m[1]!, to: `${m[2] ?? ''}${readWord(m[3]!, line)}` })
    } else {
      const m = /^([A-Za-z_$][\w$-]*)=(.*)$/s.exec(tok)
      if (!m)
        throw new ObSyntaxError(
          t('esperava k=valor, rel->tipo:nome ou @arquivo: {token}', {
            token: tok
          }),
          line
        )
      a[m[1]!] = readValue(m[2]!, line)
    }
  }
  return { attrs: a, links: l, source: src }
}

const typeOf = (text: string, line: number) => {
  try {
    return parseType(text)
  } catch (err) {
    if (err instanceof TypeSyntaxError) throw new ObSyntaxError(err.message, line)
    throw err
  }
}

export function parseOpenBackend(text: string): OpenBackend {
  const lines = text.split(/\r?\n/)
  let ob: OpenBackend | null = null
  let connector: ObConnector | null = null
  let endpoint: ObEndpoint | null = null
  let object: ObObject | null = null
  lines.forEach((raw, idx) => {
    const n = idx + 1
    if (!raw.trim() || raw.trimStart().startsWith('#')) return
    const indent = raw.length - raw.trimStart().length
    const body = raw.trim()
    if (!ob) {
      const m = /^openbackend\s+(\d+)\s+(.+)$/.exec(body)
      if (!m) throw new ObSyntaxError(t('a primeira linha é "openbackend <versão> <nome>"'), n)
      if (Number(m[1]) !== OB_VERSION)
        throw new ObSyntaxError(
          t('versão {v} não suportada (esta lê a {ob})', {
            v: m[1],
            ob: OB_VERSION
          }),
          n
        )
      const [name, ...rest] = tokens(m[2]!, n)
      ob = emptyOpenBackend(readWord(name!, n))
      const head = tail(rest, n)
      if (head.links.length || head.source.length) throw new ObSyntaxError(t('a primeira linha só aceita k=valor depois do nome'), n)
      if (Object.keys(head.attrs).length) ob.attrs = head.attrs
      return
    }
    if (indent === 0) {
      connector = null
      endpoint = null
      object = null
      const sp = body.indexOf(' ')
      const head = sp < 0 ? body : body.slice(0, sp)
      const rest = sp < 0 ? '' : body.slice(sp + 1)
      if (head === 'schema') {
        const m = /^(\S+|"(?:[^"\\]|\\.)*")\s+([\s\S]+)$/.exec(rest)
        if (!m) throw new ObSyntaxError(t('schema <Nome> <tipo>'), n)
        ob.schemas[readWord(m[1]!, n)] = typeOf(m[2]!, n)
        return
      }
      if (head === 'kind') {
        const tk = tokens(rest, n)
        const name = readWord(tk[0] ?? '', n)
        const k: OpenBackend['kinds'][number] = { name }
        let after = rest.slice(rest.indexOf(tk[0]!) + tk[0]!.length).trimStart()
        if (after.startsWith('"')) {
          const title = tokens(after, n)[0]!
          k.title = JSON.parse(title) as string
          after = after.slice(title.length).trimStart()
        }
        if (after) k.attributes = typeOf(after, n)
        ob.kinds.push(k)
        return
      }
      const tk = tokens(rest, n)
      if (head === 'env') {
        ob.environments.push({
          id: readWord(tk[0]!, n),
          variables: tk.slice(1).map((v) => ({
            name: v.replace(/\*$/, ''),
            secret: v.endsWith('*')
          }))
        })
        return
      }
      if (head === 'connector') {
        let i = 1
        const c: ObConnector = {
          id: readWord(tk[0]!, n),
          attrs: {},
          endpoints: []
        }
        if (tk[1]?.startsWith('"')) ((c.name = JSON.parse(tk[1]) as string), i++)
        c.attrs = tail(tk.slice(i), n).attrs
        ob.connectors.push(c)
        connector = c
        return
      }
      if (RESERVED.has(head) || !/^[a-z][a-z0-9-]*$/.test(head)) throw new ObSyntaxError(t('tipo inválido: {head}', { head }), n)
      if (!tk[0]) throw new ObSyntaxError(t('{head} sem nome', { head }), n)
      let i = 1
      const o: ObObject = {
        kind: head,
        name: readWord(tk[0], n),
        attrs: {},
        links: [],
        source: []
      }
      if (tk[1]?.startsWith('"')) ((o.summary = JSON.parse(tk[1]) as string), i++)
      Object.assign(o, tail(tk.slice(i), n))
      ob.objects.push(o)
      object = o
      return
    }
    if (indent === 2 && connector) {
      const tk = tokens(body, n)
      if (!METHOD.test(tk[0] ?? '')) throw new ObSyntaxError(t('esperava um endpoint (MÉTODO /caminho id): {body}', { body }), n)
      let i = 3
      const e: ObEndpoint = {
        method: tk[0]!,
        path: readWord(tk[1] ?? '', n),
        id: readWord(tk[2] ?? '', n),
        attrs: {},
        links: [],
        responses: []
      }
      if (!e.path || !e.id) throw new ObSyntaxError(t('endpoint precisa de caminho e id'), n)
      if (tk[3]?.startsWith('"')) ((e.name = JSON.parse(tk[3]) as string), i++)
      const x = tail(tk.slice(i), n)
      e.attrs = x.attrs
      e.links = x.links
      connector.endpoints.push(e)
      endpoint = e
      return
    }
    if (indent === 4 && endpoint) {
      const sp = body.indexOf(' ')
      const head = sp < 0 ? body : body.slice(0, sp)
      const rest = sp < 0 ? '' : body.slice(sp + 1)
      if (head === 'params' || head === 'query' || head === 'headers' || head === 'body') endpoint[head] = typeOf(rest, n)
      else if (STATUS.test(head))
        endpoint.responses.push({
          status: head,
          ...(rest && { type: typeOf(rest, n) })
        })
      else
        throw new ObSyntaxError(
          t('esperava params, query, headers, body ou um status: {head}', {
            head
          }),
          n
        )
      return
    }
    if (indent === 2 && object && body.startsWith('description ')) {
      object.description = JSON.parse(body.slice(12)) as string
      return
    }
    throw new ObSyntaxError(t('indentação fora do lugar'), n)
  })
  if (!ob) throw new ObSyntaxError(t('vazio: a primeira linha é "openbackend <versão> <nome>"'), 1)
  return ob
}
