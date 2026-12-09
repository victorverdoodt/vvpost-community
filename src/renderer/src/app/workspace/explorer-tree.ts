import type { CatalogConnector, PluginDocsSection, PluginExplorerItem, PluginExplorerSection } from '@shared/ipc'

/** Os conectores pela herança: cada um debaixo do pai (o último antes dele na cadeia), quando o pai está na lista. */
export function byInheritance(list: CatalogConnector[]): { roots: CatalogConnector[]; children: Map<string, CatalogConnector[]> } {
  const ids = new Set(list.map((c) => c.id))
  const children = new Map<string, CatalogConnector[]>()
  const roots: CatalogConnector[] = []
  for (const c of list) {
    const parent = c.chain.at(-2)
    if (parent && parent !== c.id && ids.has(parent)) children.set(parent, [...(children.get(parent) ?? []), c])
    else roots.push(c)
  }
  return { roots, children }
}

/** Conectores compartilhados que nenhum conector do projeto herda (nem por outro compartilhado). */
export function unusedShared(list: Pick<CatalogConnector, 'id' | 'shared' | 'chain'>[]): Set<string> {
  const used = new Set<string>()
  for (const c of list) if (!c.shared) for (const id of c.chain) used.add(id)
  return new Set(list.filter((c) => c.shared && !used.has(c.id)).map((c) => c.id))
}

/** O que um plugin pendura num conector do workspace: as seções do Explorador e as páginas só leitura da mesma página. */
export interface ConnectorPlugins {
  explorer: PluginExplorerSection[]
  docs: PluginDocsSection[]
}

/**
 * Os plugins pela página: a seção e as páginas só leitura de uma página com connector que o workspace tem ficam
 * debaixo dele, numa árvore só; as outras (sem connector, ou com um que falta) continuam soltas, como seção e em
 * Documentos, onde o aviso do conector que falta aparece.
 */
export function attachPlugins(
  connectorIds: ReadonlySet<string>,
  explorer: PluginExplorerSection[],
  docs: PluginDocsSection[]
): { byConnector: Map<string, ConnectorPlugins>; explorer: PluginExplorerSection[]; docs: PluginDocsSection[] } {
  const byConnector = new Map<string, ConnectorPlugins>()
  const slot = (id: string) => byConnector.get(id) ?? byConnector.set(id, { explorer: [], docs: [] }).get(id)!
  const page = (pluginId: string, pageId: string) => explorer.find((s) => s.pluginId === pluginId && s.pageId === pageId)?.connector
  const looseExplorer: PluginExplorerSection[] = []
  const looseDocs: PluginDocsSection[] = []
  for (const s of explorer) {
    if (s.connector && connectorIds.has(s.connector)) slot(s.connector).explorer.push(s)
    else looseExplorer.push(s)
  }
  for (const d of docs) {
    const connector = d.connector ?? page(d.pluginId, d.pageId)
    if (connector && connectorIds.has(connector)) slot(connector).docs.push(d)
    else looseDocs.push(d)
  }
  return { byConnector, explorer: looseExplorer, docs: looseDocs }
}

/** Um item de plugin (ou um filho dele) bate com o filtro do Explorador. */
export const pluginItemMatches = (item: PluginExplorerItem, q: string): boolean =>
  !q || [item.label, item.detail, item.badge].some((x) => x?.toLowerCase().includes(q)) || (item.items ?? []).some((c) => pluginItemMatches(c, q))

/** O que um plugin pendurou no conector bate com o filtro: o conector fica visível mesmo sem o nome bater. */
export const pluginsMatch = (p: ConnectorPlugins | undefined, q: string): boolean =>
  !!p && !!q && (p.explorer.some((s) => s.items.some((i) => pluginItemMatches(i, q))) || p.docs.some((d) => d.pages.some((x) => x.title.toLowerCase().includes(q) || (x.group ?? '').toLowerCase().includes(q))))
