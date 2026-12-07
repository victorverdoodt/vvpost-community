import type { SchemaTable } from '../database/schema'

/**
 * Agrupa as tabelas de um banco grande para o diagrama caber numa página: um diagrama com todas as
 * tabelas de um backend real (dezenas ou centenas) sai tão largo que, na largura da página, a letra
 * fica com menos de 1 px. Os grupos saem das chaves estrangeiras:
 *
 * 1. as tabelas centrais (citadas por muitas, como `usuarios` ou `empresas`) ficam num grupo só delas,
 *    senão puxam todo o resto para um grupo único;
 * 2. o resto se junta pela modularidade (Clauset-Newman-Moore): liga primeiro os pares de grupos com
 *    mais chaves entre si do que o acaso daria, sem passar de `maxTables` por grupo;
 * 3. grupo de uma ou duas tabelas entra no vizinho com mais ligações, se couber;
 * 4. as tabelas sem nenhuma ligação ficam juntas, em ordem alfabética, em grupos de até `maxTables`.
 *
 * Determinístico: a mesma lista de tabelas, em qualquer ordem, dá os mesmos grupos.
 */

export interface SchemaGroup {
  /** As tabelas do grupo (ids `esquema.nome`), em ordem alfabética. */
  tables: string[]
  /** A tabela mais ligada dentro do grupo: dá o nome ao grupo. */
  center: string
  kind: 'core' | 'related' | 'loose'
}

export interface GroupOptions {
  /** Tabelas por grupo (padrão 10). */
  maxTables?: number
}

export const DEFAULT_GROUP_TABLES = 10

export function tableId(t: { schema: string; name: string }): string {
  return `${t.schema}.${t.name}`
}

/** As ligações entre tabelas diferentes do conjunto, sem repetir o par (a direção não importa aqui). */
export function tableLinks(tables: SchemaTable[]): Map<string, Map<string, number>> {
  const ids = new Set(tables.map(tableId))
  const adj = new Map<string, Map<string, number>>()
  for (const id of ids) adj.set(id, new Map())
  for (const t of tables) {
    const from = tableId(t)
    for (const fk of t.foreignKeys ?? []) {
      const to = `${fk.references.schema}.${fk.references.table}`
      if (to === from || !ids.has(to)) continue
      adj.get(from)!.set(to, (adj.get(from)!.get(to) ?? 0) + 1)
      adj.get(to)!.set(from, (adj.get(to)!.get(from) ?? 0) + 1)
    }
  }
  return adj
}

export function groupTables(tables: SchemaTable[], options: GroupOptions = {}): SchemaGroup[] {
  const max = Math.max(2, options.maxTables ?? DEFAULT_GROUP_TABLES)
  const adj = tableLinks(tables)
  const ids = [...adj.keys()].sort()
  const degree = (id: string) => adj.get(id)!.size

  // 1. Centrais: citadas (ou citando) por pelo menos 5 tabelas e por mais de 15% delas.
  const coreLimit = Math.max(5, Math.ceil(ids.length * 0.15))
  const core = ids.filter((id) => degree(id) >= coreLimit).sort((a, b) => degree(b) - degree(a) || a.localeCompare(b))
  const coreSet = new Set(core.slice(0, max))
  const rest = ids.filter((id) => !coreSet.has(id))

  // 2. Modularidade gulosa sobre o grafo sem as centrais.
  const restSet = new Set(rest)
  const edges = new Map<string, Map<string, number>>()
  let m = 0
  for (const id of rest) {
    const row = new Map<string, number>()
    for (const [to, w] of adj.get(id)!) if (restSet.has(to)) row.set(to, w)
    edges.set(id, row)
    for (const w of row.values()) m += w
  }
  m /= 2
  const members = new Map<string, string[]>(rest.map((id) => [id, [id]]))
  if (m > 0) {
    // e: peso entre comunidades; a: soma dos graus da comunidade (as duas sobre 2m).
    const e = new Map<string, Map<string, number>>()
    const a = new Map<string, number>()
    for (const id of rest) {
      const row = new Map<string, number>()
      let deg = 0
      for (const [to, w] of edges.get(id)!) {
        row.set(to, w / (2 * m))
        deg += w
      }
      e.set(id, row)
      a.set(id, deg / (2 * m))
    }
    for (;;) {
      let best: [string, string] | undefined
      let bestGain = 0
      for (const i of [...e.keys()].sort()) {
        for (const [j, eij] of e.get(i)!) {
          if (j <= i) continue
          if (members.get(i)!.length + members.get(j)!.length > max) continue
          const gain = 2 * (eij - a.get(i)! * a.get(j)!)
          if (gain > bestGain + 1e-12) {
            bestGain = gain
            best = [i, j]
          }
        }
      }
      if (!best) break
      const [keep, drop] = best
      members.set(keep, [...members.get(keep)!, ...members.get(drop)!])
      members.delete(drop)
      const rowKeep = e.get(keep)!
      for (const [k, w] of e.get(drop)!) {
        if (k === keep) continue
        rowKeep.set(k, (rowKeep.get(k) ?? 0) + w)
        const rowK = e.get(k)!
        rowK.set(keep, (rowK.get(keep) ?? 0) + w)
        rowK.delete(drop)
      }
      rowKeep.delete(drop)
      e.delete(drop)
      a.set(keep, a.get(keep)! + a.get(drop)!)
      a.delete(drop)
    }
  }

  // 3. Grupo pequeno com ligação entra no vizinho com mais ligações, se couber.
  const groupOf = new Map<string, string>()
  const refresh = () => {
    groupOf.clear()
    for (const [g, list] of members) for (const id of list) groupOf.set(id, g)
  }
  refresh()
  const linkedSmall = () =>
    [...members.entries()]
      .filter(([, list]) => list.length <= 2 && list.some((id) => [...edges.get(id)!.keys()].length > 0))
      .sort(([a], [b]) => a.localeCompare(b))
  for (const [g, list] of linkedSmall()) {
    if (!members.has(g)) continue
    const weight = new Map<string, number>()
    for (const id of list) for (const [to, w] of edges.get(id)!) {
      const other = groupOf.get(to)!
      if (other !== g) weight.set(other, (weight.get(other) ?? 0) + w)
    }
    const target = [...weight.entries()]
      .filter(([other]) => members.get(other)!.length + list.length <= max)
      .sort(([x, wx], [y, wy]) => wy - wx || members.get(x)!.length - members.get(y)!.length || x.localeCompare(y))[0]
    if (!target) continue
    members.set(target[0], [...members.get(target[0])!, ...list])
    members.delete(g)
    refresh()
  }

  const groups: SchemaGroup[] = []
  const center = (list: string[]) => {
    const inner = new Set(list)
    const score = (id: string) => [...adj.get(id)!.keys()].filter((x) => inner.has(x)).length
    return [...list].sort((x, y) => score(y) - score(x) || degree(y) - degree(x) || x.localeCompare(y))[0]!
  }
  if (coreSet.size) {
    const list = [...coreSet].sort()
    groups.push({ tables: list, center: core[0]!, kind: 'core' })
  }
  const loose: string[] = []
  const related: SchemaGroup[] = []
  for (const list of members.values()) {
    if (list.length === 1 && degree(list[0]!) === 0) loose.push(list[0]!)
    else if (list.length === 1) {
      // Só se liga às centrais: junta com as outras do mesmo jeito, pelo nome.
      loose.push(list[0]!)
    } else related.push({ tables: [...list].sort(), center: center(list), kind: 'related' })
  }
  related.sort((x, y) => y.tables.length - x.tables.length || x.center.localeCompare(y.center))
  groups.push(...related)

  // 4. As soltas: as que só falam com as centrais primeiro, depois as sem ligação, em blocos de até max.
  const byCore = loose.filter((id) => degree(id) > 0).sort()
  const none = loose.filter((id) => degree(id) === 0).sort()
  for (const [list, kind] of [[byCore, 'related'], [none, 'loose']] as const) {
    for (let i = 0; i < list.length; i += max) {
      const chunk = list.slice(i, i + max)
      groups.push({ tables: chunk, center: kind === 'loose' ? chunk[0]! : center(chunk), kind })
    }
  }
  return groups
}
