// Sem node:*: o app, o CLI e o MCP tokenizam do mesmo jeito.

/**
 * Os termos de um texto para a busca: sem acento e em minúsculas, com os identificadores quebrados (camelCase,
 * snake_case, kebab, caminhos: `cepEntrega` vira `cep`, `entrega` e `cepentrega`), sem as palavras vazias do
 * português e do inglês, e com um radical leve (plural fora), para "pedidos" achar "pedido" e "permissões" achar
 * "permissão". Sem modelo nem dicionário: o mesmo texto dá sempre os mesmos termos.
 */

const STOP = new Set(
  (
    'a o e é os as um uma uns umas de do da dos das no na nos nas em ao aos à às por pelo pela pelos pelas para pra com sem ' + // i18n-ignore
    'que se ou mas como mais menos já não sim seu sua seus suas ele ela eles elas isso isto esse essa este esta ser são foi ' + // i18n-ignore
    'tem ter há quando onde qual quais quem cada todo toda todos todas outro outra só também então porque ' + // i18n-ignore
    'the an and or of to in on at by for with from is are was be been it its this that these those as if not no ' + // i18n-ignore
    'do does how what which who when where can will into than then there their' // i18n-ignore
  )
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(' ')
)

export const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** O radical leve de um termo já dobrado: tira o plural (pt e en). */
export function stem(t: string): string {
  if (t.length <= 3 || /\d/.test(t)) return t
  if (t.endsWith('oes') || t.endsWith('aes')) return `${t.slice(0, -3)}ao`
  if (t.endsWith('ais')) return `${t.slice(0, -2)}l`
  if (t.endsWith('eis') && t.length > 4) return `${t.slice(0, -3)}el`
  if (t.endsWith('ies') && t.length > 4) return `${t.slice(0, -3)}y`
  if (t.endsWith('ns')) return `${t.slice(0, -2)}m`
  if (t.endsWith('res') && t.length > 5) return t.slice(0, -2)
  if (t.endsWith('s') && !t.endsWith('ss') && !t.endsWith('us') && !t.endsWith('is')) return t.slice(0, -1)
  return t
}

const WORD = /[\p{L}\p{N}_]+(?:[.\-/][\p{L}\p{N}_]+)*/gu

/** Os termos do texto, na ordem, com repetição (a contagem é a frequência). */
export function tokens(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(WORD)) {
    const raw = m[0]
    const parts = raw.split(/[._\-/]+/).flatMap((p) => p.split(/(?<=[\p{Ll}\p{N}])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u))
    for (const p of parts) {
      const t = fold(p)
      if (t.length < 2 || STOP.has(t)) continue
      out.push(stem(t))
    }
    // O identificador inteiro também conta: `cepEntrega` acha o campo, não só "cep" e "entrega" soltos.
    if (parts.length > 1) {
      const whole = fold(raw).replace(/[.\-/_]+/g, '')
      if (whole.length >= 2) out.push(whole)
    }
  }
  return out
}
