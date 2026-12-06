/**
 * Open Backend v1, a camada genérica: qualquer documento JSON do projeto (conector, fluxo, ambiente, configuração) em
 * texto de uma linha por objeto, sem perda. É a base da passagem do projeto inteiro para `.obk`
 * (vvpost-enterprise/docs/core/planos/projeto-obk.md, etapa 1).
 *
 *   openbackend 1 loja-api
 *   flow loja-api.cancelarPedido "Cancela um pedido" extends=loja-api order=5
 *     node request "Request" type=request
 *       request method=POST url=/pedidos/{id}/cancelamento body={"motivo":"string"}
 *         bodySchema: {motivo: string}
 *     example ok-200 "200 Pedido cancelado" status=200 headers={"Content-Type":"application/json"}
 *       schema: Pedido
 *
 * Regras, na ordem em que o escritor decide cada campo de um objeto:
 * - `id` (texto sem espaço) e `name` (texto) vão logo depois da cabeça: `<cabeça> <id> "<nome>"`.
 * - Texto com quebra de linha vira bloco: `<campo> |` (ou `|+`, que termina em quebra) e o texto nas linhas de baixo,
 *   dois espaços mais para dentro.
 * - Lista de objetos de um campo conhecido (`nodes`, `edges`, `examples`, `scenarios`...) vira um filho por item, com a
 *   cabeça no singular (`node`, `edge`, `example`, `scenario`).
 * - JSON Schema de um campo conhecido (`bodySchema`, `schema`) vira `<campo>: <tipo>`, nos tipos curtos do OB.
 * - Objeto grande vira um filho `<campo>` com os campos dele; o resto (número, booleano, texto de uma linha, lista,
 *   objeto pequeno) vai na linha como `campo=valor`, com o valor em JSON quando não é texto simples.
 * A leitura desfaz as mesmas regras: `parseObDocument(emitObDocument(d))` devolve `d` (a ordem dos campos pode mudar).
 */
import { t } from '../i18n'
import { ObSyntaxError, readValue, readWord, tokens, value, word } from './notation'
import { emitType, parseType, TypeSyntaxError, type JsonSchema } from './types'

export const OB_DOCUMENT_VERSION = 1

/** Um objeto de topo do documento: o tipo (flow, connector, env, project...) e o valor, como no JSON de hoje. */
export interface ObRoot {
  kind: string
  value: Record<string, unknown>
}

export interface ObDocument {
  name: string
  roots: ObRoot[]
}

/** Os campos de lista de objetos que viram um filho por item, e a cabeça (no singular) de cada item. */
export const ITEM_HEADS: Readonly<Record<string, string>> = {
  nodes: 'node',
  edges: 'edge',
  examples: 'example',
  scenarios: 'scenario',
  cases: 'case',
  assertions: 'assert',
  hints: 'hint',
  queryParams: 'param',
  profiles: 'profile',
  hooks: 'hook',
  targets: 'target',
  endpoints: 'endpoint',
  plugins: 'plugin'
}
const FIELD_OF_HEAD: Readonly<Record<string, string>> = Object.fromEntries(Object.entries(ITEM_HEADS).map(([f, h]) => [h, f]))

/** Os campos cujo valor é um JSON Schema: vão nos tipos curtos do OB. */
export const SCHEMA_FIELDS = new Set(['bodySchema', 'schema'])

/** Até este tamanho (em JSON), um objeto vai na própria linha. */
const INLINE_MAX = 80
const KEY = /^[A-Za-z_$][\w$-]*$/

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** O objeto pode virar linhas: toda chave é um nome de campo válido. */
const expandable = (v: Record<string, unknown>) => Object.keys(v).every((k) => KEY.test(k))
/** Texto que vai em bloco: tem quebra, não tem \r, não termina em mais de uma quebra e nenhuma linha tem espaço no fim. */
const blockText = (v: string) => v.includes('\n') && !v.includes('\r') && !/\n\n$/.test(v) && !/[ \t](\n|$)/.test(v)
const idWord = (v: unknown): v is string => typeof v === 'string' && v !== '' && v !== '|' && v !== '|+' && !v.endsWith(':') && /^[^\s"=[\]{}@#][^\s"=]*$/.test(v) && !v.includes('->') && !/^(true|false|null|-?\d[\d.eE+-]*)$/.test(v)

// ---------------------------------------------------------------------------------------------------------------------
// Escrita

export function emitObDocument(doc: ObDocument): string {
  const L: string[] = [`openbackend ${OB_DOCUMENT_VERSION} ${word(doc.name)}`]
  for (const r of doc.roots) {
    L.push('')
    emitObject(L, r.kind, r.value, 0, true)
  }
  return `${L.join('\n')}\n`
}

/** Um mapa de objetos (variáveis por nome, conectores por id): cada valor vira um filho com o nome na cabeça. */
const isMap = (v: Record<string, unknown>) => Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => KEY.test(k) && !FIELD_OF_HEAD[k] && !SCHEMA_FIELDS.has(k) && isObj(x) && expandable(x))

/** Tem texto em bloco ou schema em tipo curto lá dentro: vira linhas, para o leitor ver o código e o tipo. */
const hasRich = (v: Record<string, unknown>): boolean =>
  Object.entries(v).some(([k, x]) =>
    typeof x === 'string' ? blockText(x)
      : SCHEMA_FIELDS.has(k) ? (isObj(x) || typeof x === 'boolean') && schemaRoundTrips(x as JsonSchema)
      : isObj(x) && hasRich(x))

/** `titled`: objeto de topo ou item de lista, com o id e o nome logo depois da cabeça. */
function emitObject(L: string[], head: string, obj: Record<string, unknown>, depth: number, titled: boolean) {
  const pad = ' '.repeat(depth)
  let line = `${pad}${head}`
  const children: (() => void)[] = []
  const used = new Set<string>()
  if (titled && idWord(obj['id'])) {
    line += ` ${obj['id']}`
    used.add('id')
  }
  if (titled && typeof obj['name'] === 'string' && !obj['name'].includes('\n')) {
    line += ` ${JSON.stringify(obj['name'])}`
    used.add('name')
  }
  if (!titled && isMap(obj)) {
    L.push(line)
    for (const [k, v] of Object.entries(obj)) emitObject(L, k, v as Record<string, unknown>, depth + 2, false)
    return
  }
  for (const [k, v] of Object.entries(obj)) {
    if (used.has(k) || v === undefined) continue
    if (typeof v === 'string' && blockText(v)) {
      children.push(() => {
        const trailing = v.endsWith('\n')
        L.push(`${pad}  ${k} ${trailing ? '|+' : '|'}`)
        for (const l of (trailing ? v.slice(0, -1) : v).split('\n')) L.push(l ? `${pad}    ${l}` : '')
      })
      continue
    }
    if (Array.isArray(v) && ITEM_HEADS[k] && v.length && v.every((x) => isObj(x) && expandable(x))) {
      children.push(() => {
        for (const item of v as Record<string, unknown>[]) emitObject(L, ITEM_HEADS[k]!, item, depth + 2, true)
      })
      continue
    }
    if (SCHEMA_FIELDS.has(k) && (isObj(v) || typeof v === 'boolean') && schemaRoundTrips(v as JsonSchema)) {
      children.push(() => L.push(`${pad}  ${k}: ${emitType(v as JsonSchema)}`))
      continue
    }
    // Objeto grande que vira linhas: o nome do campo não pode ser a cabeça de um item, senão a leitura o confunde.
    if (isObj(v) && Object.keys(v).length && expandable(v) && !FIELD_OF_HEAD[k] && !SCHEMA_FIELDS.has(k) && (JSON.stringify(v).length > INLINE_MAX || isMap(v) || hasRich(v))) {
      children.push(() => emitObject(L, k, v, depth + 2, false))
      continue
    }
    line += ` ${k}=${value(v)}`
  }
  L.push(line)
  for (const c of children) c()
}

/** O tipo curto volta ao mesmo schema (o OB é sem perda, mas confere: um schema estranho fica em JSON). */
function schemaRoundTrips(s: JsonSchema): boolean {
  try {
    return JSON.stringify(canonical(parseType(emitType(s)))) === JSON.stringify(canonical(s))
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Leitura

interface Line {
  n: number
  indent: number
  body: string
}

export function parseObDocument(text: string): ObDocument {
  const raw = text.split('\n')
  let i = 0
  const skip = () => {
    while (i < raw.length && (!raw[i]!.trim() || raw[i]!.trimStart().startsWith('#'))) i++
  }
  skip()
  if (i >= raw.length) throw new ObSyntaxError(t('vazio: a primeira linha é "openbackend 1 <nome>"'), 1)
  const m = /^openbackend\s+(\d+)\s+(.+)$/.exec(raw[i]!.trim())
  if (!m) throw new ObSyntaxError(t('a primeira linha é "openbackend 1 <nome>"'), i + 1)
  if (Number(m[1]) !== OB_DOCUMENT_VERSION) throw new ObSyntaxError(t('versão {v} não suportada aqui (esta lê a {atual})', { v: m[1]!, atual: OB_DOCUMENT_VERSION }), i + 1)
  const doc: ObDocument = { name: readWord(m[2]!.trim(), i + 1), roots: [] }
  i++

  const lineAt = (): Line | null => {
    skip()
    if (i >= raw.length) return null
    const r = raw[i]!
    return { n: i + 1, indent: r.length - r.trimStart().length, body: r.trim() }
  }

  /** Lê o objeto da linha atual (já com a cabeça separada) e os filhos dele. */
  const readObject = (line: Line, rest: string[], titled: boolean): Record<string, unknown> => {
    const obj: Record<string, unknown> = {}
    let k = 0
    if (titled && rest[k] !== undefined && !rest[k]!.startsWith('"') && !rest[k]!.includes('=')) obj['id'] = readWord(rest[k++]!, line.n)
    if (titled && rest[k]?.startsWith('"')) obj['name'] = readValue(rest[k++]!, line.n)
    for (; k < rest.length; k++) {
      const tok = rest[k]!
      const eq = /^([A-Za-z_$][\w$-]*)=(.*)$/s.exec(tok)
      if (!eq) throw new ObSyntaxError(t('esperava campo=valor: {token}', { token: tok }), line.n)
      obj[eq[1]!] = readValue(eq[2]!, line.n)
    }
    i++
    for (;;) {
      const c = lineAt()
      if (!c || c.indent <= line.indent) break
      if (c.indent !== line.indent + 2) throw new ObSyntaxError(t('indentação fora do lugar'), c.n)
      const sp = c.body.indexOf(' ')
      const head = sp < 0 ? c.body : c.body.slice(0, sp)
      const after = sp < 0 ? '' : c.body.slice(sp + 1).trim()
      if (head.endsWith(':')) {
        try {
          obj[head.slice(0, -1)] = parseType(after)
        } catch (err) {
          throw new ObSyntaxError(err instanceof TypeSyntaxError ? err.message : String(err), c.n)
        }
        i++
        continue
      }
      if (after === '|' || after === '|+') {
        obj[head] = readBlock(c, after === '|+')
        continue
      }
      const toks = tokens(after, c.n)
      const field = FIELD_OF_HEAD[head]
      if (field) {
        const list = (obj[field] ??= []) as unknown[]
        if (!Array.isArray(list)) throw new ObSyntaxError(t('{campo} já tem valor na linha de cima', { campo: field }), c.n)
        list.push(readObject(c, toks, true))
      } else obj[head] = readObject(c, toks, false)
    }
    return obj
  }

  /** O bloco de texto: as linhas mais para dentro que a do campo, sem o recuo; linha em branco no meio fica. */
  const readBlock = (line: Line, trailing: boolean): string => {
    i++
    const out: string[] = []
    const cut = line.indent + 2
    while (i < raw.length) {
      const r = raw[i]!
      if (r.trim() && r.length - r.trimStart().length < cut) break
      out.push(r.trim() ? r.slice(cut) : '')
      i++
    }
    while (out.length && out[out.length - 1] === '') out.pop()
    return out.join('\n') + (trailing ? '\n' : '')
  }

  for (;;) {
    const l = lineAt()
    if (!l) break
    if (l.indent !== 0) throw new ObSyntaxError(t('indentação fora do lugar'), l.n)
    const sp = l.body.indexOf(' ')
    const kind = sp < 0 ? l.body : l.body.slice(0, sp)
    doc.roots.push({ kind, value: readObject(l, tokens(sp < 0 ? '' : l.body.slice(sp + 1), l.n), true) })
  }
  return doc
}

/** O valor com as chaves em ordem, para comparar a ida e volta sem depender da ordem dos campos. */
export function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical)
  if (isObj(v)) return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, x]) => [k, canonical(x)]))
  return v
}
