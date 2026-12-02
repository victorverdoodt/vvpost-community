import type { Flow } from '@vvpost/schemas'
import { flowRowId, planFlowRows, rowsOfFlow, type FlowRow } from '../flows/dependencies'
import { t } from '../i18n'

// Grupos de testes (tags) e o filtro da execução, como as categorias do NUnit e os traits do xUnit.
// O mesmo filtro serve ao vvpost run (--tag, --exclude-tag, --skip, --filter) e ao MCP
// (execute_dry_run e execute_flow, argumento filter). Sem Node: o renderer pode usar.
//
// Escolher e tirar são coisas diferentes por causa do dependsOn (docs/tests.md, Grupos e filtros):
// - Escolher (tags, expression): o que não casa não é escolhido, mas uma dependência de um teste
//   escolhido entra mesmo assim, como já entrava fora do --scenario e do --flow.
// - Tirar (excludeTags, skip): o teste tirado nunca roda, e quem depende dele (direta ou
//   indiretamente) também não roda. Os dois saem no relatório como excluídos, sem contar como falha.

/** Um teste que o filtro olha: um cenário de endpoint ou um fluxo (um caso dele, num fluxo com casos). */
export interface TestItem {
  kind: 'scenario' | 'flow'
  name: string
  /** As tags do teste; um caso soma as do fluxo. */
  tags: readonly string[]
  connector?: string
  endpoint?: string
  scenario?: string
  flow?: string
  case?: string
}

export interface TestFilter {
  /** Só os testes com alguma destas tags (ou). */
  tags?: readonly string[]
  /** Testes com alguma destas tags nunca rodam, nem quem depende deles. */
  excludeTags?: readonly string[]
  /** Testes que nunca rodam, nem quem depende deles: "<endpoint>/<cenário>", "<conector>/<endpoint>/<cenário>", "<fluxo>" ou "<fluxo>#<caso>"; * casa qualquer trecho. */
  skip?: readonly string[]
  /** Expressão como a do dotnet test --filter: tag=smoke & !(tag=lento | id~pagamento). */
  expression?: string
}

/** Erro na expressão do filtro ou num item dele: uso errado, antes de qualquer requisição. */
export class TestFilterError extends Error {}

export interface CompiledFilter {
  /** Tem tags ou expressão: só o que casa é escolhido. */
  readonly chooses: boolean
  /** Tem excludeTags ou skip. */
  readonly removes: boolean
  /** O teste é escolhido (sempre true sem tags nem expressão). */
  chosen(item: TestItem): boolean
  /** Por que o teste nunca roda, ou undefined. */
  removed(item: TestItem): string | undefined
}

export const TEST_TAG = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/

/** As tags de um teste sem repetição (as do caso depois das do fluxo). */
export function testTags(...lists: (readonly string[] | undefined)[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const tag of lists.flatMap((l) => l ?? [])) {
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(tag)
  }
  return out
}

/** "<endpoint>/<cenário>" e "<conector>/<endpoint>/<cenário>", ou "<fluxo>" e "<fluxo>#<caso>". */
export function testIds(item: TestItem): string[] {
  if (item.kind === 'scenario') return [`${item.endpoint}/${item.scenario}`, ...(item.connector ? [`${item.connector}/${item.endpoint}/${item.scenario}`] : [])]
  return item.case === undefined ? [item.flow!] : [`${item.flow}#${item.case}`, item.flow!]
}

/** Glob com * (qualquer trecho), sem diferenciar maiúsculas quando `fold`. */
function glob(pattern: string, fold: boolean): RegExp {
  const body = pattern
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${body}$`, fold ? 'i' : '')
}

/**
 * Um item de skip (ou id= no filtro) casa o teste? Com "/" é cenário, sem "/" é fluxo; "<fluxo>"
 * casa todos os casos do fluxo, "<fluxo>#<caso>" só um.
 */
export function refMatches(ref: string, item: TestItem): boolean {
  const scenarioRef = ref.includes('/')
  if (scenarioRef !== (item.kind === 'scenario')) return false
  const re = glob(ref, false)
  if (item.kind === 'scenario') return testIds(item).some((id) => re.test(id))
  if (ref.includes('#')) return item.case !== undefined && re.test(`${item.flow}#${item.case}`)
  return re.test(item.flow!)
}

function checkTags(list: readonly string[] | undefined, option: string): string[] {
  const out = (list ?? []).map((tag) => tag.trim()).filter(Boolean)
  for (const tag of out) {
    if (!TEST_TAG.test(tag.replaceAll('*', 'a'))) throw new TestFilterError(t('{option} "{tag}": tag usa letras, números e . _ : - (e * para qualquer trecho)', { option, tag }))
  }
  return out
}

const hasTag = (item: TestItem, pattern: string) => {
  const re = glob(pattern, true)
  return item.tags.some((tag) => re.test(tag))
}

export function compileFilter(filter: TestFilter | undefined): CompiledFilter {
  const include = checkTags(filter?.tags, '--tag')
  const exclude = checkTags(filter?.excludeTags, '--exclude-tag')
  const skip = (filter?.skip ?? []).map((s) => s.trim()).filter(Boolean)
  const expression = filter?.expression?.trim() ? parseFilterExpression(filter.expression) : undefined
  return {
    chooses: include.length > 0 || !!expression,
    removes: exclude.length > 0 || skip.length > 0,
    chosen: (item) => (!include.length || include.some((tag) => hasTag(item, tag))) && (!expression || expression(item)),
    removed: (item) => {
      const tag = exclude.find((pattern) => hasTag(item, pattern))
      if (tag) return t('tag {tag} excluída', { tag })
      const ref = skip.find((r) => refMatches(r, item))
      if (ref) return t('pulado por {ref}', { ref })
      return undefined
    }
  }
}

/** Quem não roda: os tirados pelo filtro e, em cascata, quem depende deles. */
export interface Exclusion {
  id: string
  reason: string
  /** Só quando saiu por depender de um tirado: o teste tirado na ponta da cadeia. */
  dependency?: string
}

/**
 * Aplica o filtro a um grafo de testes. `deps(id)` são os ids de que o teste depende (no mesmo
 * conjunto). Devolve os escolhidos que rodam (as dependências deles entram depois, pelo motor) e os
 * que não rodam por exclusão, com o motivo. `base` é a seleção de antes (--scenario, --flow).
 */
export function applyFilter(
  items: ReadonlyMap<string, TestItem>,
  deps: (id: string) => readonly string[],
  filter: CompiledFilter,
  base: (id: string) => boolean = () => true
): { chosen: string[]; excluded: Exclusion[] } {
  // Os tirados pelo próprio filtro e, em cascata, quem depende (direta ou indiretamente) deles.
  const own = new Map<string, string>()
  const removed = new Map<string, Exclusion>()
  if (filter.removes) {
    for (const [id, item] of items) {
      const reason = filter.removed(item)
      if (reason) own.set(id, reason)
    }
    const memo = new Map<string, string | null>()
    const visiting = new Set<string>()
    // O tirado na ponta da cadeia de dependências de id, ou null.
    const root = (id: string): string | null => {
      if (own.has(id)) return id
      const known = memo.get(id)
      if (known !== undefined) return known
      if (visiting.has(id)) return null
      visiting.add(id)
      let found: string | null = null
      for (const dep of deps(id)) if ((found = root(dep))) break
      visiting.delete(id)
      memo.set(id, found)
      return found
    }
    for (const id of items.keys()) {
      const hit = root(id)
      if (!hit) continue
      removed.set(id, hit === id ? { id, reason: own.get(id)! } : { id, dependency: hit, reason: t('depende de {dependency}: {reason}', { dependency: hit, reason: own.get(hit)! }) })
    }
  }
  const chosen: string[] = []
  const excluded: Exclusion[] = []
  for (const [id, item] of items) {
    if (!base(id) || !filter.chosen(item)) continue
    const out = removed.get(id)
    if (out) excluded.push(out)
    else chosen.push(id)
  }
  return { chosen, excluded }
}

/** O teste que o filtro olha num cenário de endpoint. */
export function scenarioItem(connectorId: string, endpointId: string, scenario: { id: string; name: string; tags?: readonly string[] }): TestItem {
  return { kind: 'scenario', name: scenario.name, tags: testTags(scenario.tags), connector: connectorId, endpoint: endpointId, scenario: scenario.id }
}

/** O teste que o filtro olha numa linha de fluxo (o caso soma as tags do fluxo). */
export function flowItem(row: FlowRow): TestItem {
  return {
    kind: 'flow',
    name: row.case ? `${row.flow.name} · ${row.case.name}` : row.flow.name,
    tags: testTags(row.flow.tags, row.case?.tags),
    flow: row.flow.id,
    ...(row.case && { case: row.case.id })
  }
}

/** As linhas de fluxo que o filtro escolhe, e as tiradas; a cascata segue o dependsOn entre fluxos e casos. */
export function filterFlowRows(rows: FlowRow[], catalog: readonly Flow[], filter: CompiledFilter): { chosen: FlowRow[]; excluded: { id: string; reason: string; dependency?: string }[] } {
  const all = new Map<string, FlowRow>()
  for (const flow of catalog) for (const row of rowsOfFlow(flow)) all.set(flowRowId(row.flow.id, row.case?.id), row)
  for (const row of rows) all.set(flowRowId(row.flow.id, row.case?.id), row)
  // As dependências resolvidas de toda linha (uma com dependência quebrada fica sem: o plano mostra o erro).
  const { deps } = planFlowRows([...all.values()], [...catalog, ...rows.map((r) => r.flow)])
  const wanted = new Set(rows.map((r) => flowRowId(r.flow.id, r.case?.id)))
  const items = new Map([...all].map(([id, row]) => [id, flowItem(row)]))
  const picked = applyFilter(items, (id) => deps.get(id) ?? [], filter, (id) => wanted.has(id))
  return { chosen: picked.chosen.map((id) => all.get(id)!), excluded: picked.excluded }
}

// ---------------------------------------------------------------------------------------------
// Expressão do --filter, no espírito do dotnet test --filter e do NUnit --where:
//
//   expr  := or
//   or    := and (("|" | "||" | "or") and)*
//   and   := unary (("&" | "&&" | "and") unary)*
//   unary := ("!" | "not") unary | "(" expr ")" | cond
//   cond  := campo op valor | valor            (valor sozinho = tag=valor)
//   campo := tag (ou category, trait) | id | name | kind | connector | endpoint | flow
//   op    := "=" | "==" | "!=" | "~" | "!~"    (= casa com * como qualquer trecho; ~ contém)
//
// Valor com espaço ou com ( ) & | ! vai entre aspas simples ou duplas.
// ---------------------------------------------------------------------------------------------

type Predicate = (item: TestItem) => boolean
type Token = { kind: 'op' | 'word' | 'quoted' | 'punct'; text: string; at: number }

const FIELDS: Record<string, 'tag' | 'id' | 'name' | 'kind' | 'connector' | 'endpoint' | 'flow'> = {
  tag: 'tag',
  tags: 'tag',
  category: 'tag',
  categoria: 'tag',
  trait: 'tag',
  grupo: 'tag',
  id: 'id',
  name: 'name',
  nome: 'name',
  kind: 'kind',
  tipo: 'kind',
  connector: 'connector',
  conector: 'connector',
  endpoint: 'endpoint',
  flow: 'flow',
  fluxo: 'flow'
}

const KINDS: Record<string, TestItem['kind']> = { scenario: 'scenario', cenario: 'scenario', cenário: 'scenario', flow: 'flow', fluxo: 'flow' }

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  while (i < text.length) {
    const c = text[i]!
    if (/\s/.test(c)) {
      i++
      continue
    }
    const two = text.slice(i, i + 2)
    if (two === '&&' || two === '||' || two === '==' || two === '!=' || two === '!~') {
      tokens.push({ kind: two === '==' || two === '!=' || two === '!~' ? 'op' : 'punct', text: two, at: i })
      i += 2
      continue
    }
    if ('()&|!'.includes(c)) {
      tokens.push({ kind: 'punct', text: c, at: i })
      i++
      continue
    }
    if (c === '=' || c === '~') {
      tokens.push({ kind: 'op', text: c, at: i })
      i++
      continue
    }
    if (c === '"' || c === "'") {
      const end = text.indexOf(c, i + 1)
      if (end < 0) throw new TestFilterError(t('--filter: aspas abertas na posição {at} sem fechar', { at: i + 1 }))
      tokens.push({ kind: 'quoted', text: text.slice(i + 1, end), at: i })
      i = end + 1
      continue
    }
    const start = i
    while (i < text.length && !/\s/.test(text[i]!) && !'()&|=~"\''.includes(text[i]!) && !(text[i] === '!' && '=~'.includes(text[i + 1] ?? ''))) i++
    tokens.push({ kind: 'word', text: text.slice(start, i), at: start })
  }
  return tokens
}

/** Compila a expressão do --filter (e do filter.expression do MCP) num predicado. */
export function parseFilterExpression(text: string): Predicate {
  const tokens = tokenize(text)
  let pos = 0
  const peek = () => tokens[pos]
  const fail = (message: string, token = peek()): never => {
    throw new TestFilterError(t('--filter: {message} (posição {at})', { message, at: (token?.at ?? text.length) + 1 }))
  }
  const isWord = (tok: Token | undefined, ...words: string[]) => tok?.kind === 'word' && words.includes(tok.text.toLowerCase())
  const isPunct = (tok: Token | undefined, ...texts: string[]) => tok?.kind === 'punct' && texts.includes(tok.text)

  const or = (): Predicate => {
    let left = and()
    while (isPunct(peek(), '|', '||') || isWord(peek(), 'or')) {
      pos++
      const l = left
      const r = and()
      left = (item) => l(item) || r(item)
    }
    return left
  }
  const and = (): Predicate => {
    let left = unary()
    while (isPunct(peek(), '&', '&&') || isWord(peek(), 'and')) {
      pos++
      const l = left
      const r = unary()
      left = (item) => l(item) && r(item)
    }
    return left
  }
  const unary = (): Predicate => {
    const tok = peek()
    if (!tok) return fail(t('esperava uma condição no fim da expressão'))
    if (isPunct(tok, '!') || isWord(tok, 'not')) {
      pos++
      const inner = unary()
      return (item) => !inner(item)
    }
    if (isPunct(tok, '(')) {
      pos++
      const inner = or()
      if (!isPunct(peek(), ')')) fail(t('esperava ")"'))
      pos++
      return inner
    }
    return condition()
  }
  const value = (): string => {
    const tok = peek()
    if (!tok || (tok.kind !== 'word' && tok.kind !== 'quoted')) return fail(t('esperava um valor'))
    pos++
    return tok.text
  }
  const condition = (): Predicate => {
    const first = peek()!
    if (first.kind !== 'word' && first.kind !== 'quoted') return fail(t('esperava uma condição, como tag=smoke'))
    pos++
    const op = peek()
    if (op?.kind !== 'op') {
      // Valor sozinho: uma tag.
      return compare('tag', '=', first.text, first)
    }
    const field = first.kind === 'word' ? FIELDS[first.text.toLowerCase()] : undefined
    if (!field) fail(t('campo "{field}" não existe (use {fields})', { field: first.text, fields: 'tag, id, name, kind, connector, endpoint, flow' }), first)
    pos++
    return compare(field!, op.text === '==' ? '=' : op.text, value(), first)
  }
  const compare = (field: (typeof FIELDS)[string], op: string, raw: string, at: Token): Predicate => {
    const negate = op.startsWith('!')
    const contains = op.endsWith('~')
    let test: Predicate
    if (field === 'tag') {
      if (!contains && !TEST_TAG.test(raw.replaceAll('*', 'a'))) fail(t('"{tag}" não é uma tag válida (letras, números e . _ : -)', { tag: raw }), at)
      const needle = raw.toLowerCase()
      test = contains ? (item) => item.tags.some((tag) => tag.toLowerCase().includes(needle)) : (item) => hasTag(item, raw)
    } else if (field === 'kind') {
      const kind = KINDS[raw.toLowerCase()]
      if (!kind) fail(t('kind "{kind}" não existe (use scenario ou flow)', { kind: raw }), at)
      test = (item) => item.kind === kind
    } else if (field === 'id') {
      test = contains ? (item) => testIds(item).some((id) => id.includes(raw)) : (item) => refMatches(raw, item)
    } else {
      const read = (item: TestItem) => (field === 'name' ? item.name : item[field])
      const re = glob(raw, field === 'name')
      const needle = raw.toLowerCase()
      test = contains ? (item) => (read(item) ?? '').toLowerCase().includes(needle) : (item) => read(item) !== undefined && re.test(read(item)!)
    }
    return negate ? (item) => !test(item) : test
  }

  if (!tokens.length) fail(t('expressão vazia'))
  const predicate = or()
  if (pos < tokens.length) fail(t('"{text}" sobrando; junte as condições com & ou |', { text: tokens[pos]!.text }))
  return predicate
}
