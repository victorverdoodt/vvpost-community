import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, lineOf, withoutComments } from '../../core/src/docs/facts/shared'

/**
 * Os estados do domínio: cada enum de estado (`StatusExame`, `SituacaoGestacao`, `OrderState`, `FaseCiclo`) vira o fato
 * `state` com os valores (`state:StatusExame`), dos enums do C#, Java, Kotlin, TypeScript (também a união de textos),
 * Python, Go, PHP, Rails, Prisma, SQL (`CREATE TYPE ... AS ENUM`) e GraphQL. Os outros enums (tipo, categoria) não são
 * estado e ficam de fora; o projeto que quer todos declara um padrão em `facts.patterns`. A cobertura conta o estado
 * como citado quando o catálogo traz todos os valores dele (o `enum` de um schema de resposta).
 */

/** O nome de um enum de estado: status, situação, estado, fase, etapa, ciclo de vida. */
export const STATE_NAME = /^(?:Status|Situacao|Situação|Estado|Fase|Etapa|State|Stage|Phase|Lifecycle)|(?:Status|Situacao|Situação|Estado|Fase|Etapa|State|Stage|Phase|Lifecycle|Statuses)(?:V\d+)?$/

const MAX_VALUES = 30

function fact(file: string, text: string, index: number, name: string, values: string[]): BackendFact | undefined {
  const clean = [...new Set(values.map((v) => v.trim()).filter((v) => /^[\w.-]+$/.test(v)))]
  if (!STATE_NAME.test(name) || clean.length < 2) return undefined
  const shown = clean.slice(0, MAX_VALUES)
  return { kind: 'state', name, file, line: lineOf(text, index), detail: shown.join(', ') + (clean.length > shown.length ? ', ...' : ''), attributes: { values: shown } }
}

/** Os valores do corpo de um enum no estilo C (`A, B = 2, [Description] C`; no Java, até o `;` e sem os argumentos). */
function cValues(body: string): string[] {
  const cut = body.split(';')[0]!
  return cut
    .replace(/\[[^\]]*\]|@\w+(?:\([^)]*\))?/g, ' ')
    .replace(/\([^)]*\)/g, '')
    .split(',')
    .map((v) => v.split('=')[0]!.trim())
}

function stateFacts(file: string, raw: string): BackendFact[] {
  const text = C_LIKE.test(file) ? withoutComments(raw) : raw
  const out: BackendFact[] = []
  const push = (f: BackendFact | undefined) => f && !out.some((x) => x.name === f.name) && out.push(f)
  if (/\.(cs|java|kt|kts|ts|tsx|scala)$/i.test(file)) {
    // enum StatusExame { Pedido, Coletado }, enum class Fase(val x: Int) { A(1), B(2); }, export enum OrderState { ... }
    for (const m of text.matchAll(/\benum\s+(?:class\s+)?(\w+)\b[^{;]*\{([^}]*)\}/g)) push(fact(file, text, m.index ?? 0, m[1]!, cValues(m[2]!)))
    // TypeScript: type StatusPedido = 'aberto' | 'pago' | 'cancelado'
    for (const m of text.matchAll(/\btype\s+(\w+)\s*=\s*((?:\s*\|?\s*['"][\w.-]+['"])+)/g)) push(fact(file, text, m.index ?? 0, m[1]!, [...m[2]!.matchAll(/['"]([\w.-]+)['"]/g)].map((v) => v[1]!)))
  } else if (/\.py$/i.test(file)) {
    for (const m of text.matchAll(/^class\s+(\w+)\(([^)]*\b(?:Enum|IntEnum|StrEnum|TextChoices|IntegerChoices)\b[^)]*)\)\s*:\s*\n((?:[ \t]+[^\n]*\n?|\s*\n)+)/gm)) {
      push(fact(file, text, m.index ?? 0, m[1]!, [...m[3]!.matchAll(/^[ \t]+([A-Za-z_]\w*)\s*=/gm)].map((v) => v[1]!)))
    }
  } else if (/\.go$/i.test(file)) {
    for (const t of text.matchAll(/^type\s+(\w+)\s+(?:string|int|int32|int64|uint8)\s*$/gm)) {
      const values = [...text.matchAll(new RegExp(`^\\s*(\\w+)\\s+${t[1]}\\s*=`, 'gm'))].map((v) => v[1]!)
      push(fact(file, text, t.index ?? 0, t[1]!, values))
    }
  } else if (/\.php$/i.test(file)) {
    for (const m of text.matchAll(/\benum\s+(\w+)(?:\s*:\s*\w+)?\s*\{([^}]*)\}/g)) push(fact(file, text, m.index ?? 0, m[1]!, [...m[2]!.matchAll(/\bcase\s+(\w+)/g)].map((v) => v[1]!)))
  } else if (/\.rb$/i.test(file)) {
    const cls = /\bclass\s+(\w+)/.exec(text)?.[1]
    for (const m of text.matchAll(/^\s*enum\s+:?(\w+)\s*(?::|,|=>)?\s*(\{[^}]*\}|\[[^\]]*\])/gm)) {
      const name = `${cls ?? ''}${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)}`
      push(fact(file, text, m.index ?? 0, name, [...m[2]!.matchAll(/:?(\w+)\s*(?::|=>|,|\]|\})/g)].map((v) => v[1]!).filter((v) => !/^\d+$/.test(v))))
    }
  } else if (/\.(prisma|graphqls?|gql)$/i.test(file)) {
    for (const m of text.matchAll(/^enum\s+(\w+)\s*\{([^}]*)\}/gm)) push(fact(file, text, m.index ?? 0, m[1]!, m[2]!.replace(/#[^\n]*|\/\/[^\n]*|"""[\s\S]*?"""|@[\w.]+(?:\([^)]*\))?/g, ' ').split(/[\s,]+/)))
  } else if (/\.sql$/i.test(file)) {
    for (const m of text.matchAll(/\bCREATE\s+TYPE\s+(?:[\w"]+\.)?"?(\w+)"?\s+AS\s+ENUM\s*\(([^)]*)\)/gi)) {
      const name = m[1]!.replace(/(^|_)(\w)/g, (_, _u: string, c: string) => c.toUpperCase())
      push(fact(file, text, m.index ?? 0, STATE_NAME.test(m[1]!) ? m[1]! : name, [...m[2]!.matchAll(/'([^']+)'/g)].map((v) => v[1]!)))
    }
  }
  return out
}

const FILES = /\.(cs|java|kt|kts|ts|tsx|scala|py|go|php|rb|prisma|graphqls?|gql|sql)$/i

export const statesSource: FactSource = {
  id: 'states',
  kinds: ['state'],
  matches: (file) => FILES.test(file) && !/\.d\.ts$/i.test(file),
  facts(file, text) {
    if (!/[Ss]tatus|[Ss]tate|[Ee]stado|[Ss]itua|[Ff]ase|[Ee]tapa|[Ss]tage|[Pp]hase|[Ll]ifecycle|STATUS|STATE/.test(text)) return []
    return stateFacts(file, text)
  },
  renameable: ['state'],
  citation: (f) => citeByName('state', f.name)
}
