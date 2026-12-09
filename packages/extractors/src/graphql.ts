import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { citeByName } from '../../core/src/docs/facts/shared'

/**
 * Operações GraphQL do schema em SDL (`schema.graphql`, `*.graphqls`, `*.gql`): cada campo de `type Query`,
 * `type Mutation` e `type Subscription` (e dos `extend type`) é uma operação `query produtos`, `mutation criarPedido`.
 * O GraphQL fica numa rota só (`POST /graphql`), então as rotas HTTP não diziam o que a API faz. Achado na etapa 5 do
 * Open Backend (Saleor: 0 de 416 operações). As raízes renomeadas no `schema { }` do mesmo arquivo valem (a operação
 * leva o nome do campo, e o `detail` o do tipo).
 */
/**
 * As raízes que o arquivo usa: o `schema { query: Consulta }` manda; sem ele, os nomes de sempre e os que os geradores
 * usam (`QueryRoot`, `RootQueryType`, `query_root` do Hasura, `MutationType`).
 */
function rootsOf(clean: string): Map<string, string> {
  const roots = new Map<string, string>()
  const block = /\b(?:extend\s+)?schema\b[^{]*\{([^}]*)\}/.exec(clean)
  if (block) {
    for (const m of block[1]!.matchAll(/\b(query|mutation|subscription)\s*:\s*([A-Za-z_]\w*)/g)) roots.set(m[2]!, m[1]!)
    return roots
  }
  for (const m of clean.matchAll(/\b(?:extend\s+)?type\s+([A-Za-z_]\w*)/g)) {
    const op = /^(?:Root)?(Query|Mutation|Subscription)(?:Root|Type|_root)?$/i.exec(m[1]!)?.[1]
    if (op) roots.set(m[1]!, op.toLowerCase())
  }
  return roots
}

export const graphqlSource: FactSource = {
  id: 'graphql',
  kinds: ['operation'],
  matches: (file) => /\.(graphqls?|gql)$/i.test(file),
  facts(file, text) {
    const out: BackendFact[] = []
    // Descrições ("""...""" e "...") e comentários saem, com o mesmo número de linhas.
    const clean = text.replace(/"""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*"|#[^\n]*/g, (s) => s.replace(/[^\n]/g, ' '))
    const roots = rootsOf(clean)
    for (const t of clean.matchAll(/\b(?:extend\s+)?type\s+([A-Za-z_]\w*)\b[^{]*\{/g)) {
      const op = roots.get(t[1]!)
      if (!op) continue
      let i = (t.index ?? 0) + t[0].length
      let paren = 0
      let atField = true
      for (; i < clean.length; i++) {
        const c = clean[i]!
        if (c === '}' && paren === 0) break
        if (c === '(') paren++
        else if (c === ')') paren--
        else if (paren === 0 && atField && /[A-Za-z_]/.test(c)) {
          const name = /^[A-Za-z_]\w*/.exec(clean.slice(i))![0]
          out.push({ kind: 'operation', name: `${op} ${name}`, file, line: clean.slice(0, i).split('\n').length, detail: t[1] })
          i += name.length - 1
          atField = false
          continue
        }
        // O próximo campo começa depois do tipo deste: na linha seguinte, fora dos argumentos.
        if (c === '\n' && paren === 0) atField = true
      }
    }
    return out
  },
  renameable: ['operation'],
  citation: (f) => citeByName('operation', f.name)
}
