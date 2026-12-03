import type { Connector, Endpoint, ResponseExample } from '@vvpost/schemas'

/**
 * Respostas herdadas (docs/connectors.md, Respostas comuns): `config.responses` de um conector (ou `defaults.responses`
 * de um fluxo-base) vale para todo endpoint dele e dos filhos. Cada endpoint herda as respostas cujo status ele não
 * define, e o conector mais próximo na cadeia vence. O 401 e o 403 não chegam a endpoint público (requiresAuth false).
 *
 * A leitura do workspace aplica a herança numa cópia, então o mock, a validação, a doc e o MCP veem a lista completa,
 * e o arquivo guarda a resposta uma vez só. A importação faz o caminho de volta: a resposta igual em todos os endpoints
 * de uma spec sobe para o conector-raiz.
 *
 * Módulo puro (sem disco).
 */

const AUTH_STATUSES = new Set([401, 403])

/** O endpoint recebe essa resposta herdada? Um público não recebe o 401 nem o 403. */
const applies = (e: Endpoint, status: number): boolean => !(AUTH_STATUSES.has(status) && e.requiresAuth === false)

/** As respostas comuns da cadeia de `extends`, uma por status: vence a do conector mais próximo. */
export function chainResponses(id: string, catalog: ReadonlyMap<string, Connector>): ResponseExample[] {
  const byStatus = new Map<number, ResponseExample>()
  const seen = new Set<string>()
  for (let cur = catalog.get(id); cur && !seen.has(cur.id); cur = cur.extends ? catalog.get(cur.extends) : undefined) {
    seen.add(cur.id)
    for (const r of cur.config?.responses ?? []) if (!byStatus.has(r.status)) byStatus.set(r.status, r)
  }
  return [...byStatus.values()].sort((a, b) => a.status - b.status)
}

/** Os exemplos do endpoint com os herdados que faltam (cópias), na ordem: os dele, depois os herdados por status. */
export function withInheritedResponses(e: Endpoint, inherited: readonly ResponseExample[]): Endpoint {
  if (!inherited.length) return e
  const own = e.examples ?? []
  const statuses = new Set(own.map((x) => x.status))
  const ids = new Set(own.map((x) => x.id))
  const extra = inherited.filter((r) => !statuses.has(r.status) && !ids.has(r.id) && applies(e, r.status)).map((r) => structuredClone(r))
  return extra.length ? { ...e, examples: [...own, ...extra] } : e
}

/** O conector com a herança das respostas aplicada nos endpoints, ou undefined se nada muda. */
export function inheritConnectorResponses(c: Connector, catalog: ReadonlyMap<string, Connector>): Connector | undefined {
  if (!c.endpoints?.length) return undefined
  const inherited = chainResponses(c.id, catalog)
  if (!inherited.length) return undefined
  let changed = false
  const endpoints = c.endpoints.map((e) => {
    const out = withInheritedResponses(e, inherited)
    if (out !== e) changed = true
    return out
  })
  return changed ? { ...c, endpoints } : undefined
}

const canonical = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : x
  )

/**
 * A importação: as respostas de erro (4xx e 5xx) iguais (mesmo id, nome, corpo, schema...) em todos os endpoints a que se aplicam, nos
 * conectores de uma spec, sobem para `config.responses` do conector-raiz e saem dos endpoints. Só sobe o que todo
 * endpoint tem: herdar não pode dar a um endpoint uma resposta que ele não tinha. Precisa de pelo menos dois endpoints.
 * Muda os conectores no lugar; devolve os status que subiram.
 */
export function hoistSharedResponses(root: Connector, connectors: readonly Connector[]): number[] {
  const endpoints = connectors.flatMap((c) => c.endpoints ?? [])
  if (endpoints.length < 2) return []
  // Só os erros sobem: um 200 igual em todos os endpoints é coincidência da spec, não uma regra do conector.
  const statuses = new Set(endpoints.flatMap((e) => (e.examples ?? []).map((x) => x.status)).filter((s) => s >= 400))
  const hoisted: ResponseExample[] = []
  for (const status of [...statuses].sort((a, b) => a - b)) {
    const eligible = endpoints.filter((e) => applies(e, status))
    if (eligible.length < 2) continue
    let shape: string | undefined
    let first: ResponseExample | undefined
    const same = eligible.every((e) => {
      const list = (e.examples ?? []).filter((x) => x.status === status)
      if (list.length !== 1) return false
      const c = canonical(list[0])
      if (shape === undefined) {
        shape = c
        first = list[0]
      }
      return c === shape
    })
    if (!same || !first) continue
    hoisted.push(structuredClone(first))
    for (const e of eligible) {
      e.examples = e.examples!.filter((x) => x.status !== status)
      if (!e.examples.length) delete e.examples
    }
  }
  if (hoisted.length) root.config = { ...root.config, responses: [...(root.config?.responses ?? []), ...hoisted] }
  return hoisted.map((r) => r.status)
}
