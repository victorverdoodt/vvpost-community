/**
 * As variáveis {{VAR}} que um modelo usa. Módulo puro (sem Node): o motor, a prontidão e o
 * Quick Request do renderer leem as referências do mesmo jeito.
 */

const REF = /\{\{\s*([^{}]+?)\s*\}\}/g

/** Nomes de variáveis de um valor (strings, listas e objetos); dinâmicas ($uuid, $token) ficam de fora, $totp:VAR vale VAR. */
export function referencedVariables(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    for (const m of value.matchAll(REF)) {
      const name = m[1]!.trim()
      if (name.startsWith('$totp:')) into.add(name.slice('$totp:'.length).trim())
      else if (!name.startsWith('$')) into.add(name)
    }
  } else if (Array.isArray(value)) {
    for (const v of value) referencedVariables(v, into)
  } else if (value && typeof value === 'object') {
    for (const v of Object.values(value)) referencedVariables(v, into)
  }
  return into
}

/**
 * Das variáveis de um ambiente, as que um script cita pelo nome (vv.variables.get('NOME'),
 * {{NOME}} montado no código): script é código, então vale o nome como palavra inteira.
 */
export function namesInScripts(scripts: readonly (string | undefined)[], names: Iterable<string>, into = new Set<string>()): Set<string> {
  const code = scripts.filter((s): s is string => !!s?.trim()).join('\n')
  if (!code) return into
  for (const name of names) {
    if (into.has(name)) continue
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|[^\\w$])${escaped}(?![\\w$])`).test(code)) into.add(name)
  }
  return into
}
