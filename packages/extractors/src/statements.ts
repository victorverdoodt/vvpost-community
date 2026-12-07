/** A instrução a partir de `from`, até o `;` fora de parênteses, chaves e textos (a cadeia `.MapGet(...).RequireAuthorization()`). */
export function statementAt(text: string, from: number): string {
  let depth = 0
  let quote = ''
  for (let i = from; i < text.length && i < from + 6000; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '(' || c === '{' || c === '[') depth++
    else if (c === ')' || c === '}' || c === ']') {
      if (--depth < 0) return text.slice(from, i)
    } else if (c === ';' && depth === 0) return text.slice(from, i)
  }
  return text.slice(from, from + 6000)
}

/** O que vem depois da chamada que abre em `open` (o parêntese): a cadeia `.RequireAuthorization().WithName(...)`. */
export function chainAfterCall(stmt: string, open: number): string {
  let depth = 0
  for (let i = open; i < stmt.length; i++) {
    if (stmt[i] === '(') depth++
    else if (stmt[i] === ')' && --depth === 0) return stmt.slice(i + 1)
  }
  return ''
}
