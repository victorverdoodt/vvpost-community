import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { CODE, lineOf, withoutComments, C_LIKE } from '../../core/src/docs/facts/shared'
import type { MessageField, MessageSchema } from '../../core/src/docs/facts/channels'

/**
 * A declaração dos tipos de mensagem que passam pelos canais (a classe, o record, a interface, o dataclass), lida do
 * código para o `{{> events}}` e o AsyncAPI. Os nomes pedidos chegam pela config do extrator (`config.messages`).
 */

const CS_PROP = /\bpublic\s+(?:required\s+)?([\w<>?,[\]. ]+?)\s+(\w+)\s*\{\s*(?:get|init)/g
const TS_PROP = /^\s*(?:readonly\s+|public\s+)?(\w+)(\?)?\s*:\s*([^;,\n]+?)\s*[;,]?\s*$/gm
const PY_PROP = /^\s+(\w+)\s*:\s*([^=\n]+?)\s*(?:=.*)?$/gm

/** O corpo entre chaves (ou parênteses) a partir da posição do abre, com o aninhamento. */
function block(text: string, open: number): string {
  const [o, c] = text[open] === '(' ? ['(', ')'] : ['{', '}']
  let depth = 0
  for (let i = open; i < text.length && i < open + 20000; i++) {
    if (text[i] === o) depth++
    else if (text[i] === c && --depth === 0) return text.slice(open + 1, i)
  }
  return ''
}

/** Os parâmetros de um record posicional (`record X(Guid Id, string? Nome)`, `record X(String id, int n)`). */
function positional(params: string): MessageField[] {
  const out: MessageField[] = []
  let depth = 0
  let cur = ''
  for (const ch of `${params},`) {
    if (ch === '<' || ch === '(' || ch === '[') depth++
    if (ch === '>' || ch === ')' || ch === ']') depth--
    if (ch === ',' && depth === 0) {
      const m = /(?:\[[^\]]*\]\s*)*([\w<>?,[\]. ]+?)\s+(\w+)\s*(?:=.*)?$/.exec(cur.trim())
      if (m) out.push({ name: m[2]!, type: m[1]!.replace(/\?$/, ''), ...(m[1]!.endsWith('?') && { optional: true }) })
      cur = ''
    } else cur += ch
  }
  return out
}

/** A declaração de um tipo de mensagem num arquivo: record, classe, interface ou tipo com os campos. */
export function messageSchemaInText(file: string, raw: string, name: string): MessageSchema | undefined {
  if (!raw.includes(name)) return undefined
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const re = new RegExp(String.raw`\b(?:record(?:\s+class|\s+struct)?|class|struct|interface|type)\s+${name}\b(?:\s*<[^>]*>)?`, 'g')
  for (const m of text.matchAll(re)) {
    const after = (m.index ?? 0) + m[0].length
    const rest = text.slice(after, after + 2000)
    const line = lineOf(text, m.index ?? 0)
    if (/^\s*\(/.test(rest) && !/\.py$/i.test(file)) {
      return { name, file, line, fields: positional(block(text, after + rest.indexOf('('))) }
    }
    if (/\.py$/i.test(file)) {
      const body = /^[^\n]*:\s*\n((?:[ \t]+[^\n]*\n?)*)/.exec(rest)?.[1] ?? ''
      return { name, file, line, fields: [...body.matchAll(PY_PROP)].filter((p) => !/^(def|class|return)$/.test(p[1]!)).map((p) => ({ name: p[1]!, type: p[2]!.trim() })) }
    }
    const open = rest.search(/[{=]/)
    if (open < 0) continue
    const brace = rest.indexOf('{', open)
    if (brace < 0) continue
    const body = block(text, after + brace)
    if (/\.(cs|vb|fs)$/i.test(file)) return { name, file, line, fields: [...body.matchAll(CS_PROP)].map((p) => ({ name: p[2]!, type: p[1]!.trim().replace(/\?$/, ''), ...(p[1]!.trim().endsWith('?') && { optional: true }) })) }
    if (/\.(java|kt)$/i.test(file)) return { name, file, line, fields: [...body.matchAll(/\b(?:private|protected|public)\s+(?:final\s+)?([\w<>?,[\]. ]+?)\s+(\w+)\s*[;=]/g)].map((p) => ({ name: p[2]!, type: p[1]!.trim() })) }
    // TypeScript: só o primeiro nível (os métodos e os objetos de dentro ficam de fora).
    const top = body.replace(/\{[^{}]*\}/g, '{}')
    return { name, file, line, fields: [...top.matchAll(TS_PROP)].filter((p) => !p[3]!.includes('=>')).map((p) => ({ name: p[1]!, type: p[3]!.trim(), ...(p[2] && { optional: true }) })) }
  }
  return undefined
}

/** A declaração dos tipos de mensagem pedidos em `config.messages` (sob demanda: só quando a leitura pede o tipo). */
export const messageSchemaSource: FactSource = {
  id: 'message-schemas',
  kinds: ['message-schema'],
  onDemand: true,
  matches: (file) => CODE.test(file),
  facts(file, text, config) {
    const out: BackendFact[] = []
    for (const name of [...new Set(config?.messages ?? [])].sort()) {
      const s = messageSchemaInText(file, text, name)
      if (s) out.push({ kind: 'message-schema', name, file, line: s.line, detail: JSON.stringify(s.fields) })
    }
    return out
  }
}
