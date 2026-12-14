// Sem node:*: só texto. O sync pelo diff passa os arquivos e as páginas e faz o Git.

/**
 * Os nomes que a documentação cita, conferidos contra o código sem saber a linguagem. As fontes de fatos
 * (backend-facts) reconhecem padrões de framework (`process.env.X`, BullMQ, `[Authorize]`); o que o projeto faz do
 * seu jeito (um mapa de consumidores, uma lista de jobs, um objeto de papéis, um campo de DTO, um código de erro) não
 * tem padrão. Aqui o ponto de partida é o outro lado: os nomes que as páginas e o catálogo citam. Três regras, todas
 * sobre o texto das linhas, em qualquer linguagem:
 *
 * - **renomeado no lugar**: uma linha trocada por outra da mesma forma, em que o nome citado deu lugar a outro;
 * - **saiu do código**: o nome citado estava num arquivo que mudou e não está mais em arquivo de código nenhum;
 * - **novo ao lado de um citado**: uma linha nova com a mesma forma de uma vizinha que tem um nome citado (a entrada
 *   nova do mapa, da lista, do objeto), com um nome que a documentação não cita.
 */

export interface NameFile {
  /** Relativo à raiz do repositório. */
  path: string
  before: string
  after: string
}

export interface NameChange {
  change: 'added' | 'removed' | 'renamed'
  /** O nome como o código o escreve agora (no removed, o citado). */
  name: string
  /** No renamed, o nome citado de antes. */
  from?: string
  file: string
  line: number
  /** No added, o nome citado da linha vizinha. */
  beside?: string
}

/** Um nome: palavra com `.`, `:` e `-` no meio (`pedido.enviado`, `pedido:ver`, `X-Api-Key`, `env.PORTA`). */
const NAME = /[A-Za-z_][A-Za-z0-9_]*(?:[.:-][A-Za-z_][A-Za-z0-9_]*)*/g
const PLACEHOLDER = new Set(['string', 'number', 'integer', 'boolean', 'object', 'array', 'null', 'true', 'false'])
const SIBLINGS = 6
const norm = (line: string) => line.trim().replace(/[,;]+$/, '')
const MAX_CELLS = 4_000_000

/**
 * Os nomes da linha que podem ser um nome do código: fora de aspas, ou um texto entre aspas inteiro (`'pedido:ver'`).
 * A palavra de uma frase ou de um caminho entre aspas ("Informe o CEP", "contexto/indice.py") e o pedaço de palavra
 * acentuada (`voc` de "você") não contam.
 */
function tokens(line: string): string[] {
  const out: string[] = []
  const prose = [...line.matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/g)].filter((m) => /[\s/\\]/.test(m[2]!)).map((m) => [m.index!, m.index! + m[0].length])
  for (const m of line.matchAll(NAME)) {
    const at = m.index!
    const end = at + m[0].length
    if (prose.some(([a, b]) => at > a! && at < b!)) continue
    if (/[^\x00-\x7f]/.test(line[at - 1] ?? '') || /[^\x00-\x7f]/.test(line[end] ?? '')) continue
    out.push(m[0])
  }
  return out
}
/** Linha de import: o nome que ela traz não é um nome novo do sistema. */
const IMPORT = /^\s*(import|from|using|require|use|package|#include|export\s+\*|export\s*\{[^}]*\}\s*from)\b/
/** Linha de comentário em quase toda linguagem: //, #, *, /*, --, <!--. */
const COMMENT = /^\s*(\/\/|#|\*|\/\*|--|<!--)/
/** O nome como código, não como palavra solta: entre aspas ou colado num sinal (`.x`, `x:`, `x(`, `[x`). */
const asCode = (line: string, token: string) => {
  const at = line.indexOf(token)
  if (at < 0 || COMMENT.test(line)) return false
  const prev = line[at - 1] ?? ' '
  const next = line[at + token.length] ?? ' '
  return !(/\s/.test(prev) && /\s/.test(next)) || /['"`]/.test(prev)
}
/** A forma da linha: sem os nomes, os números e os espaços, com cada texto entre aspas como uma aspa só. */
export function shape(line: string): string {
  return line
    .replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '"')
    .replace(NAME, '')
    .replace(/[\d\s]+/g, '')
    .replace(/"(?:,")+/g, '"')
    .replace(/[,;]+$/, '')
}

const caseless = (name: string) => name.includes('-')
const same = (a: string, b: string) => (caseless(b) ? a.toLowerCase() === b.toLowerCase() : a === b)

/** O nome citado dentro do token do código: ele mesmo ou o fim depois de `.`/`:` (`env.PORTA` cita `PORTA`). */
function citedIn(token: string, documented: Documented): { name: string; prefix: string } | undefined {
  const own = documented.get(token)
  if (own) return { name: own, prefix: '' }
  for (let i = token.length - 1; i > 0; i--) {
    if (token[i] !== '.' && token[i] !== ':') continue
    const rest = documented.get(token.slice(i + 1))
    if (rest) return { name: rest, prefix: token.slice(0, i + 1) }
  }
  return undefined
}

/**
 * Os nomes citados, pela grafia do código (minúsculas para os com hífen) → a grafia da documentação. `subjects` são os
 * que a documentação descreve como um item: a primeira coluna de uma tabela, o começo de um item de lista ou de um
 * título, e tudo o que o catálogo declara (campo, header, enum). Um nome só mencionado numa frase não é sujeito.
 */
export type Documented = Map<string, string> & { subjects: Set<string> }

export function documentedNames(pages: readonly string[], catalog: readonly unknown[]): Documented {
  const out = Object.assign(new Map<string, string>(), { subjects: new Set<string>() })
  const add = (name: string, subject: boolean) => {
    if (name.length < 3 || PLACEHOLDER.has(name)) return
    out.set(name, name)
    if (caseless(name)) out.set(name.toLowerCase(), name)
    if (subject) out.subjects.add(name)
  }
  // Caminho de arquivo e URL não são nomes do código.
  const names = (code: string) => code.split(/\s+/).filter((piece) => !/[/\\]/.test(piece)).flatMap(tokens)
  for (const text of pages) {
    for (const line of text.split('\n')) {
      const lead = /^\s*(?:\|\s*|[-*+]\s+|\d+\.\s+|#+\s+)`([^`\n]+)`/.exec(line)
      if (lead) for (const t of names(lead[1]!)) add(t, true)
      for (const m of line.matchAll(/`([^`\n]+)`/g)) for (const t of names(m[1]!)) add(t, false)
    }
  }
  const walk = (node: unknown, inData: boolean, key?: string): void => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, inData, key))
    if (node && typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (!inData && k === 'properties' && isRecord(v)) {
          schemaProperties(v)
          continue
        }
        const data = inData || k === 'body' || k === 'headers' || k === 'enum' || k === 'required' || k === 'query' || k === 'queryParams'
        if (inData) add(k, true)
        walk(v, data, k)
      }
      return
    }
    if (inData && typeof node === 'string' && (key === 'enum' || key === 'required' || /^[A-Za-z_][\w.:-]*$/.test(node))) add(node, true)
  }
  // Num JSON Schema, o nome da propriedade é campo da API; `type`, `format`, `items` e companhia são palavras-chave do
  // schema, não nomes do sistema. Contavam como citados e o `"test"` novo ao lado do `"type": "module"` de um
  // package.json virava "novo ao lado de type" (benchmark spec-driven de 04/12).
  const schemaProperties = (props: Record<string, unknown>): void => {
    for (const [name, sub] of Object.entries(props)) {
      add(name, true)
      schema(sub)
    }
  }
  const schema = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(schema)
    if (!isRecord(node)) return
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'properties' || k === 'patternProperties') && isRecord(v)) {
        if (k === 'properties') schemaProperties(v)
        else Object.values(v).forEach(schema)
      } else if (SCHEMA_NESTED.has(k)) {
        if (k === '$defs' || k === 'definitions' || k === 'dependentSchemas') Object.values(isRecord(v) ? v : {}).forEach(schema)
        else schema(v)
      } else if (k === 'enum' || k === 'required' || k === 'const' || k === 'default' || k === 'example' || k === 'examples') walk(v, true, k)
    }
  }
  for (const c of catalog) walk(c, false)
  return out
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** Palavras-chave do JSON Schema que levam a outro schema (ou a uma lista, ou a um mapa de schemas). */
const SCHEMA_NESTED = new Set(['items', 'prefixItems', 'additionalProperties', 'unevaluatedProperties', 'allOf', 'anyOf', 'oneOf', 'not', 'if', 'then', 'else', 'contains', 'propertyNames', '$defs', 'definitions', 'dependentSchemas'])

/** As linhas que saíram e as que entraram, em blocos (o diff de linhas, com o meio pelo LCS). */
function hunks(before: string[], after: string[]): { removed: number[]; added: number[] }[] {
  let start = 0
  while (start < before.length && start < after.length && before[start] === after[start]) start++
  let endB = before.length
  let endA = after.length
  while (endB > start && endA > start && before[endB - 1] === after[endA - 1]) endB--, endA--
  const b = before.slice(start, endB)
  const a = after.slice(start, endA)
  if (b.length * a.length > MAX_CELLS) return [{ removed: b.map((_, i) => start + i), added: a.map((_, i) => start + i) }]
  const lcs = Array.from({ length: b.length + 1 }, () => new Uint32Array(a.length + 1))
  for (let i = b.length - 1; i >= 0; i--) for (let j = a.length - 1; j >= 0; j--) lcs[i]![j] = b[i] === a[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
  const out: { removed: number[]; added: number[] }[] = []
  let cur = { removed: [] as number[], added: [] as number[] }
  const flush = () => {
    if (cur.removed.length || cur.added.length) out.push(cur)
    cur = { removed: [], added: [] }
  }
  let i = 0
  let j = 0
  while (i < b.length || j < a.length) {
    if (i < b.length && j < a.length && b[i] === a[j]) flush(), i++, j++
    else if (j < a.length && (i >= b.length || lcs[i]![j + 1]! >= lcs[i + 1]![j]!)) cur.added.push(start + j++)
    else cur.removed.push(start + i++)
  }
  flush()
  return out
}

/**
 * Os pares de nomes trocados entre duas linhas: os nomes alinhados pelo LCS, e entre dois alinhados, o i-ésimo de
 * cá com o i-ésimo de lá. `x uuid` contra `visto_por uuid not null` alinha o `uuid`, sem trocar `uuid` por nada.
 */
function substitutions(a: string[], b: string[]): [string, string][] {
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
  const out: [string, string][] = []
  let i = 0
  let j = 0
  let ga: string[] = []
  let gb: string[] = []
  const flush = () => {
    for (let k = 0; k < Math.min(ga.length, gb.length); k++) out.push([ga[k]!, gb[k]!])
    ga = []
    gb = []
  }
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) flush(), i++, j++
    // No empate, sai primeiro o de cá: `"cep": cep` contra `"cepEntrega": cep` troca o primeiro, não o segundo.
    else if (i < a.length && (j >= b.length || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) ga.push(a[i++]!)
    else gb.push(b[j++]!)
  }
  flush()
  return out
}

/** A posição em que duas linhas da mesma forma diferem num nome citado: o de cá e o de lá. */
function swapped(cited: string, other: string, documented: Documented, subjectOnly = false): { from: string; to: string; beside: string } | undefined {
  const form = shape(cited)
  // Linha só de palavras (prosa, comentário, SQL solto) não tem forma: qualquer outra casaria com ela.
  if (!form || form !== shape(other) || COMMENT.test(cited) || COMMENT.test(other)) return undefined
  for (const [a, b] of substitutions(tokens(cited), tokens(other))) {
    const hit = citedIn(a, documented)
    if (!hit || !b.startsWith(hit.prefix) || (subjectOnly && !documented.subjects.has(hit.name))) continue
    const to = b.slice(hit.prefix.length)
    // `plataforma` não dá lugar a `EXCLUDED.recursos`: o nome novo tem as mesmas partes (`.`, `:`) que o citado.
    if ((to.match(/[.:]/g) ?? []).length !== (hit.name.match(/[.:]/g) ?? []).length) continue
    if (to.length < 3 || PLACEHOLDER.has(to) || documented.has(to) || documented.has(to.toLowerCase()) || same(to, hit.name)) continue
    return { from: hit.name, to, beside: hit.name }
  }
  return undefined
}

/**
 * As mudanças de nomes citados nos arquivos que mudaram. `stillInCode(nome)` diz se o nome ainda aparece em algum
 * arquivo de código do repositório (o sync pergunta ao Git); sem ela, só os arquivos passados contam.
 */
export async function nameChanges(files: readonly NameFile[], documented: Documented, stillInCode?: (name: string) => Promise<boolean>): Promise<NameChange[]> {
  const out: NameChange[] = []
  const seen = new Set<string>()
  const push = (c: NameChange) => {
    const key = `${c.change}\u0000${c.from ?? ''}\u0000${c.name}`
    if (!seen.has(key)) seen.add(key), out.push(c)
  }
  const wholeWord = (name: string) => new RegExp(`(?<![\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, caseless(name) ? 'i' : '')
  // O nome em qualquer uso, também depois de um ponto (`entrada.cep`).
  const anyUse = (name: string) => new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, caseless(name) ? 'i' : '')
  const gone = new Map<string, { file: string; line: number }>()
  const renames: (NameChange & { everywhere: boolean })[] = []
  for (const f of files) {
    const before = f.before.split('\n')
    const after = f.after.split('\n')
    const added = new Set<number>()
    // Variável local: o nome que uma linha nova atribui (`maximo = ...`, `x := ...`). Não é um nome do sistema.
    const hs = hunks(before, after)
    const newText = hs.flatMap((h) => h.added.map((n) => after[n]!)).join('\n')
    const local = (name: string) => new RegExp(`(?<![\\w.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*(:=|=(?![=>]))`).test(newText)
    for (const h of hs) {
      // Só a linha a mais do bloco é nova; as outras trocaram de lugar com as que saíram.
      h.added.slice(h.removed.length).forEach((n) => added.add(n))
      // Renomeado no lugar: cada linha que saiu com a que entrou mais parecida com ela (mesma forma, mais nomes em
      // comum). A linha que só ganhou uma vizinha (`"verify"` com `"e2e"` ao lado) casa com ela mesma, sem troca.
      const used = new Set<number>()
      for (const rm of h.removed) {
        const rt = tokens(before[rm]!)
        let best = -1
        let score = -1
        for (const ad of h.added) {
          if (used.has(ad) || shape(after[ad]!) !== shape(before[rm]!)) continue
          const sc = rt.length - substitutions(rt, tokens(after[ad]!)).length - Math.abs(rt.length - tokens(after[ad]!).length)
          if (sc > score) (score = sc), (best = ad)
        }
        if (best < 0) continue
        used.add(best)
        const s = swapped(before[rm]!, after[best]!, documented)
        // A linha que usa o nome citado tantas vezes quanto antes ganhou outro ao lado, não trocou (`'protocolos'` que
        // vira `'protocolos' | 'receitas'`); `"cep": cep` que vira `"cepEntrega": cep` perdeu um.
        const uses = (line: string) => (line.match(new RegExp(anyUse(s?.from ?? '').source, `g${caseless(s?.from ?? '') ? 'i' : ''}`)) ?? []).length
        if (s && !wholeWord(s.to).test(f.before) && uses(after[best]!) < uses(before[rm]!) && !local(s.to)) renames.push({ change: 'renamed', name: s.to, from: s.from, file: f.path, line: best + 1, everywhere: !anyUse(s.from).test(f.after) })
      }
      for (const r of h.removed) {
        for (const t of tokens(before[r]!)) {
          if (!asCode(before[r]!, t)) continue
          const hit = citedIn(t, documented)
          if (hit && !gone.has(hit.name) && !wholeWord(hit.name).test(f.after)) gone.set(hit.name, { file: f.path, line: Math.min(r + 1, after.length) })
        }
      }
    }
    // Novo ao lado de um citado: a linha nova com a forma de uma vizinha que cita um nome.
    // Só num arquivo que já existia, ao lado de uma linha que já estava lá: a entrada nova de uma lista existente.
    const existing = new Set(before.map(norm))
    for (const n of f.before ? added : []) {
      if (IMPORT.test(after[n]!)) continue
      for (let d = -SIBLINGS; d <= SIBLINGS; d++) {
        const sib = after[n + d]
        if (!d || sib === undefined || !existing.has(norm(sib)) || IMPORT.test(sib)) continue
        const s = swapped(sib, after[n]!, documented, true)
        if (s && !wholeWord(s.to).test(f.before) && !local(s.to) && !renames.some((c) => c.name === s.to)) {
          push({ change: 'added', name: s.to, beside: s.beside, file: f.path, line: n + 1 })
          break
        }
      }
    }
  }
  // O nome trocado em todo o arquivo e que segue em outro arquivo de código é um identificador local que coincide com
  // um nome citado (a variável `peso`), não o nome citado.
  for (const { everywhere, ...c } of renames) {
    if (everywhere && (files.some((f) => f.path !== c.file && wholeWord(c.from!).test(f.after)) || (stillInCode && (await stillInCode(c.from!))))) continue
    push(c)
  }
  // Saiu do código: em nenhum arquivo que mudou e, perguntado ao Git, em nenhum outro.
  const renamedFrom = new Set(out.filter((c) => c.change === 'renamed').map((c) => c.from))
  for (const [name, at] of gone) {
    if (renamedFrom.has(name) || files.some((f) => wholeWord(name).test(f.after))) continue
    if (stillInCode && (await stillInCode(name))) continue
    push({ change: 'removed', name, ...at })
  }
  return out
}
