import type { PluginManager } from '@vvpost/core/plugins/manager'
import type { PluginCatalogListing, PluginCatalogStep, PluginInstallPreview } from '@vvpost/core/types'
import { satisfiesVersion } from '@vvpost/core/plugins/requirements'
import { t } from './i18n'

/**
 * Instalar uma lista de plugins do catálogo de uma vez (vvpost plugin install a b c, --file, e o install_plugins do MCP):
 * primeiro a prévia de todos (montar da fonte, conferir o hash do índice e a assinatura), e só se todos servirem a
 * instalação, um por um. O gerenciador guarda uma prévia por vez, então cada plugin é montado de novo antes de instalar,
 * e o commit e o SHA-256 precisam ser os da prévia que a pessoa viu. O que já está instalado na versão pedida fica.
 */

export type PluginListStatus = 'ok' | 'ready' | 'installed' | 'failed'

export interface PluginListItem {
  /** Como veio na lista (id ou id@versão). */
  spec: string
  id: string
  version?: string
  source?: string
  status: PluginListStatus
  reason?: string
  /** Entrou na lista porque este plugin depende dele (requires). */
  requiredBy?: string
  preview?: PluginInstallPreview
}

const ID = /^[a-z0-9][a-z0-9._-]{0,99}$/

/** Os ids da lista: um por linha (# comenta), um array JSON, { "plugins": [...] } ou { "plugins": { "id": "versão" } }. */
export function parsePluginList(text: string): string[] {
  const trimmed = text.trim()
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let doc: unknown
    try {
      doc = JSON.parse(trimmed)
    } catch (err) {
      throw new Error(t('a lista não é um JSON válido: {message}', { message: (err as Error).message }))
    }
    const list = Array.isArray(doc) ? doc : doc && typeof doc === 'object' ? (doc as Record<string, unknown>)['plugins'] : undefined
    if (Array.isArray(list)) return list.map((x) => String(typeof x === 'object' && x ? ((x as Record<string, unknown>)['id'] ?? '') + ((x as Record<string, unknown>)['version'] ? `@${(x as Record<string, unknown>)['version']}` : '') : x).trim()).filter(Boolean)
    if (list && typeof list === 'object') return Object.entries(list as Record<string, unknown>).map(([id, v]) => (typeof v === 'string' && v && v !== '*' ? `${id}@${v}` : id))
    throw new Error(t('a lista precisa ser um array de ids ou {"plugins": [...]}'))
  }
  return trimmed
    .split(/\r?\n/)
    .map((line) => line.replace(/#.*$/, '').trim())
    .flatMap((line) => line.split(/[\s,]+/))
    .filter(Boolean)
}

/** id@versão → { id, version }; recusa o que não é um id de plugin. */
export function parseSpec(spec: string): { id: string; version?: string } {
  const at = spec.lastIndexOf('@')
  const [id, version] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, undefined]
  if (!ID.test(id)) throw new Error(t('{spec} não é um id de plugin', { spec }))
  return { id, ...(version && { version }) }
}

export interface PluginListOptions {
  /** A fonte de todos (nome ou URL); sem ela, a única fonte ligada que tem o plugin. */
  source?: string
  onStep?: (id: string, step: PluginCatalogStep) => void
}

type Manager = Pick<PluginManager, 'browseCatalog' | 'previewFromCatalog' | 'install' | 'catalog'>

function sourceFor(listings: PluginCatalogListing[], id: string, source: string | undefined): { url: string; name: string } | string {
  const wanted = source?.toLowerCase()
  const offering = listings.filter((l) => (!wanted || l.source.name.toLowerCase() === wanted || l.source.url === source) && l.plugins.some((p) => p.id === id))
  if (!offering.length) return source ? t('a fonte {name} não tem o plugin {id}', { name: source, id }) : t('nenhuma fonte ligada tem o plugin {id}', { id })
  if (offering.length > 1) return t('{id} está em mais de uma fonte ({list}): escolha com --source', { id, list: offering.map((l) => l.source.name).join(', ') })
  return { url: offering[0]!.source.url, name: offering[0]!.source.name }
}

/**
 * A prévia de cada plugin da lista, sem instalar nada. Um id repetido conta uma vez. Os plugins de que um item depende
 * (requires) e que não estão instalados na faixa entram antes dele (da fonte dele ou da única fonte ligada que os tem),
 * com o motivo em requiredBy.
 */
export async function previewPluginList(manager: Manager, specs: readonly string[], options: PluginListOptions = {}): Promise<PluginListItem[]> {
  if (!specs.length) throw new Error(t('a lista de plugins está vazia'))
  const listings = await manager.browseCatalog()
  const installed = new Map((await manager.catalog()).plugins.map((p) => [p.id, p.version]))
  const items: PluginListItem[] = []
  const done = new Set<string>()
  const visit = async (spec: string, source: string | undefined, requiredBy?: { id: string; range: string }): Promise<void> => {
    let parsed: { id: string; version?: string }
    try {
      parsed = parseSpec(spec)
    } catch (err) {
      items.push({ spec, id: spec, status: 'failed', reason: (err as Error).message })
      return
    }
    if (done.has(parsed.id)) return
    done.add(parsed.id)
    const base = { spec, id: parsed.id, ...(parsed.version && { version: parsed.version }), ...(requiredBy && { requiredBy: requiredBy.id }) }
    // A dependência vem da fonte do plugin que a pede ou, sem ela lá, da única fonte ligada que a tem (o kit privado
    // que estende uma ferramenta da Comunidade, por exemplo).
    let src = sourceFor(listings, parsed.id, source)
    if (typeof src === 'string' && requiredBy && source && !options.source) src = sourceFor(listings, parsed.id, undefined)
    if (typeof src === 'string') {
      items.push({ ...base, status: 'failed', reason: requiredBy ? t('{id} depende de {dep} {range}: {reason}', { id: requiredBy.id, dep: parsed.id, range: requiredBy.range, reason: src }) : src })
      return
    }
    const item = listings.find((l) => l.source.url === src.url)?.plugins.find((p) => p.id === parsed.id)
    const wanted = parsed.version ?? item?.latest
    if (item?.installed && wanted && item.installed === wanted && item.installedFromHere !== false) {
      items.push({ ...base, version: wanted, source: src.name, status: 'ok' })
      return
    }
    let preview: PluginInstallPreview
    try {
      preview = await manager.previewFromCatalog(src.url, parsed.id, parsed.version, (step) => options.onStep?.(parsed.id, step))
    } catch (err) {
      items.push({ ...base, source: src.name, status: 'failed', reason: (err as Error).message })
      return
    }
    const version = preview.plugin?.version ?? wanted
    if (requiredBy && version && !satisfiesVersion(version, requiredBy.range)) {
      items.push({ ...base, version, source: src.name, preview, status: 'failed', reason: t('{id} pede {dep} {range}, e a fonte {source} só tem a {version}', { id: requiredBy.id, dep: parsed.id, range: requiredBy.range, source: src.name, version }) })
      return
    }
    // As dependências primeiro: a lista instala na ordem.
    for (const [dep, range] of Object.entries(preview.plugin?.requires ?? {})) {
      const have = installed.get(dep)
      if (have && satisfiesVersion(have, range)) continue
      await visit(dep, src.name, { id: parsed.id, range })
    }
    items.push({ ...base, version, source: src.name, preview, status: preview.canInstall ? 'ready' : 'failed', ...(!preview.canInstall && { reason: preview.problems.join('; ') || t('não pode ser instalado') }) })
  }
  for (const spec of specs) await visit(spec, options.source)
  return items
}

/**
 * Instala os itens prontos da prévia, na ordem: monta cada um de novo e só instala se o commit e o SHA-256 forem os da
 * prévia. Com algum item falho na prévia, não instala nenhum (a lista é uma decisão só).
 */
export async function installPluginList(manager: Manager, items: PluginListItem[], options: PluginListOptions = {}): Promise<PluginListItem[]> {
  if (items.some((i) => i.status === 'failed')) return items
  const listings = await manager.browseCatalog()
  const out: PluginListItem[] = []
  let stopped = false
  for (const item of items) {
    if (item.status !== 'ready' || !item.preview) {
      out.push(item)
      continue
    }
    if (stopped) {
      out.push({ ...item, status: 'failed', reason: t('não instalado: um plugin antes dele falhou') })
      continue
    }
    const src = sourceFor(listings, item.id, options.source)
    try {
      if (typeof src === 'string') throw new Error(src)
      const again = await manager.previewFromCatalog(src.url, item.id, item.version, (step) => options.onStep?.(item.id, step))
      const before = item.preview.origin
      if (!again.canInstall || again.plugin?.version !== item.preview.plugin?.version || again.origin.commit !== before.commit || again.origin.artifactSha256 !== before.artifactSha256) {
        throw new Error(t('a fonte mudou depois da prévia ({id}): rode de novo', { id: item.id }))
      }
      await manager.install(again.id)
      out.push({ ...item, preview: again, status: 'installed' })
    } catch (err) {
      stopped = true
      out.push({ ...item, status: 'failed', reason: (err as Error).message })
    }
  }
  return out
}

/** O resumo de um item para o agente e o --json: sem a pasta de staging, com o que a pessoa precisa ver. */
export function listItemSummary(item: PluginListItem): Record<string, unknown> {
  const p = item.preview
  const perms = p?.plugin?.permissions
  return {
    id: item.id,
    ...(item.version && { version: item.version }),
    ...(item.source && { source: item.source }),
    status: item.status,
    ...(item.requiredBy && { requiredBy: item.requiredBy }),
    ...(item.reason && { reason: item.reason }),
    ...(p?.replaces && { replaces: p.replaces }),
    ...(p && { signature: p.signature.status === 'trusted' ? (p.signature.signer ?? 'trusted') : p.signature.status }),
    ...(perms && { network: perms.network.length ? perms.network : 'nenhuma', ...(perms.connectorCredentials && { connectorCredentials: true }), permissions: perms.summary }),
    ...(p?.plugin?.contributions.length && { contributes: p.plugin.contributions.map((c) => `${c.kind} ${c.name}`) }),
    ...(p?.origin.commit && { commit: p.origin.commit.slice(0, 12) })
  }
}
