import { useMemo, useState } from 'react'
import type { PluginCatalogItem, PluginCatalogListing, PluginCatalogSource, PluginCatalogStep, PluginRegistryListing } from '@shared/ipc'
import { ExternalLink, Search } from 'lucide-react'
import { Badge, buttonClass as buttonClassFor, EmptyState, type Tone } from '../../design-system'
import { t } from '../../i18n'

const buttonClass = buttonClassFor('secondary', 'sm')

/** Categorias do índice (plugin-index-entry.json), com o rótulo da aba. */
export const CATEGORY_LABEL: Record<string, string> = {
  protocolo: t('Protocolo'),
  no: t('Nó do Flow Studio'),
  documentacao: t('Documentação'),
  diagramas: t('Diagramas'),
  'banco-de-dados': t('Banco de dados'),
  outro: t('Outro')
}

const STEPS: { id: PluginCatalogStep; label: string }[] = [
  { id: 'index', label: t('Lendo o índice da fonte') },
  { id: 'fetch', label: t('Baixando a fonte no commit fixado') },
  { id: 'build', label: t('Montando o plugin (dependências sem scripts)') },
  { id: 'verify', label: t('Conferindo o hash do índice e a assinatura') }
]

/** Etapas da instalação pelo catálogo, no lugar de um spinner. */
export function CatalogSteps({ name, step }: { name: string; step: PluginCatalogStep | null }) {
  const current = step ? STEPS.findIndex((s) => s.id === step) : -1
  return (
    <section role="status" aria-label={t('Preparando {name}', { name })} className="mt-4 max-w-3xl rounded-md border border-accent/60 bg-panel p-4 text-xs">
      <h2 className="text-sm font-semibold">{t('Preparando {name}', { name })}</h2>
      <ol className="mt-2 flex flex-col gap-1">
        {STEPS.map((s, i) => (
          <li key={s.id} className={i < current ? 'text-success' : i === current ? 'font-medium text-fg' : 'text-muted'}>
            <span aria-hidden className="mr-2 inline-block w-3">{i < current ? '✓' : i === current ? '•' : ''}</span>
            {s.label}
          </li>
        ))}
      </ol>
    </section>
  )
}

/** A tag da fonte: a Comunidade com a cor de destaque, as outras com o nome delas. */
export function SourceTag({ source }: { source: { name: string; builtin: boolean } }) {
  return (
    <Badge tone={source.builtin ? 'accent' : 'info'} title={t('Fonte {name}', { name: source.name })}>
      {source.name}
    </Badge>
  )
}

/** As permissões em uma linha: sem rede, só para o conector, alguns hosts ou rede livre. */
export function networkLine(item: { network: string[]; connectorCredentials: boolean }): { text: string; tone: Tone } {
  const extra = item.connectorCredentials ? ` · ${t('recebe as credenciais do conector')}` : ''
  if (!item.network.length) return { text: t('sem rede própria') + extra, tone: item.connectorCredentials ? 'warning' : 'success' }
  if (item.network.includes('*')) return { text: t('rede livre') + extra, tone: 'danger' }
  if (item.network.every((n) => n === 'connector' || n === 'config')) return { text: t('rede só para o conector') + extra, tone: item.connectorCredentials ? 'warning' : 'neutral' }
  return { text: t('rede: {hosts}', { hosts: item.network.join(', ') }) + extra, tone: 'warning' }
}

function matches(item: PluginCatalogItem, words: string[]): boolean {
  if (!words.length) return true
  const hay = [item.id, item.name, item.summary, item.author.name, ...item.categories, ...Object.values(item.contributes).flat()].join(' ').toLowerCase()
  return words.every((w) => hay.includes(w))
}

export function ExploreView({
  listings,
  busy,
  onInstall,
  onReload
}: {
  listings: PluginCatalogListing[] | null
  busy: boolean
  onInstall(item: PluginCatalogItem, version?: string): void
  onReload(): void
}) {
  const [query, setQuery] = useState('')
  const [source, setSource] = useState('')
  const [category, setCategory] = useState('')
  const items = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return (listings ?? [])
      .filter((l) => !source || l.source.url === source)
      .flatMap((l) => l.plugins)
      .filter((i) => (!category || i.categories.includes(category)) && matches(i, words))
      .sort((a, b) => Number(!!b.team) - Number(!!a.team))
  }, [listings, query, source, category])

  if (!listings) return <p className="mt-4 text-sm text-muted">{t('Lendo as fontes…')}</p>
  return (
    <section aria-label={t('Explorar')} className="mt-4">
      <div className="flex max-w-4xl flex-wrap items-center gap-2">
        <label className="flex min-w-60 flex-1 items-center gap-2 rounded border border-border bg-surface px-2">
          <Search size={14} aria-hidden className="text-muted" />
          <input
            type="search"
            aria-label={t('Buscar plugins')}
            placeholder={t('Buscar por nome, descrição ou o que o plugin traz')}
            className="min-w-0 flex-1 bg-transparent py-1 text-xs outline-none"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <select aria-label={t('Fonte')} className="rounded border border-border bg-surface px-2 py-1 text-xs" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">{t('Todas as fontes')}</option>
          {listings.map((l) => (
            <option key={l.source.url} value={l.source.url}>
              {l.source.name}
            </option>
          ))}
        </select>
        <select aria-label={t('Categoria')} className="rounded border border-border bg-surface px-2 py-1 text-xs" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t('Todas as categorias')}</option>
          {Object.entries(CATEGORY_LABEL).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <button type="button" className={buttonClass} disabled={busy} onClick={onReload}>
          {t('Atualizar')}
        </button>
      </div>
      {listings
        .filter((l) => l.error)
        .map((l) => (
          <p key={l.source.url} role="alert" className="mt-2 text-xs text-warning">
            {t('Fonte {name}: {error}', { name: l.source.name, error: l.error })}
          </p>
        ))}
      {!listings.length && <EmptyState title={t('Nenhuma fonte ligada')} description={t('Ligue a Comunidade ou acrescente uma fonte na aba Fontes.')} />}
      {!!listings.length && !items.length && (
        <EmptyState title={query || category ? t('Nenhum plugin encontrado') : t('As fontes ainda não têm plugins')} description={t('Plugins entram no índice da Comunidade por pull request no vvpost-plugins.')} />
      )}
      <div className="mt-3 grid gap-3 xl:grid-cols-2">
        {items.map((item) => (
          <CatalogCard key={`${item.source.url}:${item.id}`} item={item} busy={busy} onInstall={(v) => onInstall(item, v)} />
        ))}
      </div>
    </section>
  )
}

function CatalogCard({ item, busy, onInstall }: { item: PluginCatalogItem; busy: boolean; onInstall(version?: string): void }) {
  const [version, setVersion] = useState('')
  const net = networkLine(item)
  const upToDate = !!item.installed && item.installed === item.latest
  const otherSource = !!item.installed && !item.installedFromHere
  const label = item.official
    ? t('Vem com o app')
    : otherSource
      ? t('Instalado de outra origem')
      : upToDate
        ? t('Instalado')
        : item.installed && item.latest
          ? t('Atualizar para {latest}', { latest: item.latest })
          : t('Instalar')
  const contributes = Object.entries(item.contributes).flatMap(([kind, names]) => names.map((n) => `${kind === 'nodes' ? t('nó') : kind === 'adapters' ? t('protocolo') : kind === 'exporters' ? t('exportador') : kind === 'publishers' ? t('publicador') : t('ícones')} ${n}`))
  return (
    <article aria-label={t('{name} em {source}', { name: item.name, source: item.source.name })} className="rounded-md border border-border bg-panel p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{item.name}</h3>
            {item.latest && <span className="text-xs text-muted">{item.latest}</span>}
            <SourceTag source={item.source} />
            {item.team && (
              <Badge tone="accent" title={t('Mantido pela equipe do VVPost e assinado pela curadoria da Comunidade')}>
                {t('oficial')}
              </Badge>
            )}
            {item.signed && !item.team && <Badge tone="success">{t('autor assina')}</Badge>}
            {item.unmaintained && <Badge tone="warning">{t('sem manutenção')}</Badge>}
            {item.revoked && <Badge tone="danger">{t('versão instalada revogada')}</Badge>}
          </div>
          <p className="font-mono text-[11px] text-muted">
            {item.id} · {item.author.name} · {item.license}
          </p>
          <p className="mt-1 text-xs">{item.summary}</p>
        </div>
        <button
          type="button"
          className={buttonClass}
          aria-label={`${label}: ${item.name}`}
          disabled={busy || item.official || otherSource || !item.latest || (upToDate && !version)}
          onClick={() => onInstall(version || undefined)}
        >
          {version && version !== item.latest ? t('Instalar {version}', { version }) : label}
        </button>
      </div>
      <p aria-label={t('Permissões de rede')} className="mt-2 text-xs">
        <Badge tone={net.tone}>{net.text}</Badge>
      </p>
      {!!contributes.length && <p className="mt-1 text-[11px] text-muted">{contributes.join(' · ')}</p>}
      {item.incompatible && <p className="mt-1 text-xs text-warning">{t('Não roda neste VVPost: {reason}', { reason: item.incompatible })}</p>}
      {item.revoked && <p className="mt-1 text-xs text-danger">{t('A fonte revogou a versão instalada ({version}): {reason}', { version: item.installed, reason: item.revoked })}</p>}
      {otherSource && <p className="mt-1 text-xs text-muted">{t('A versão instalada ({version}) veio de outra origem: só ela atualiza o plugin.', { version: item.installed })}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-muted">
        {item.categories.map((c) => (
          <span key={c}>{CATEGORY_LABEL[c] ?? c}</span>
        ))}
        <a href={item.homepage ?? item.repository} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
          <ExternalLink size={12} aria-hidden />
          {t('Repositório')}
        </a>
        {item.versions.length > 1 && (
          <select aria-label={t('Versão de {name}', { name: item.name })} className="ml-auto rounded border border-border bg-surface px-1 py-0.5" value={version} onChange={(e) => setVersion(e.target.value)}>
            <option value="">{t('Versão recomendada')}</option>
            {item.versions.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        )}
      </div>
    </article>
  )
}

const SIGNATURE_TEXT: Record<PluginCatalogListing['indexSignature'], { text: string; tone: Tone }> = {
  pinned: { text: t('índice assinado pela curadoria'), tone: 'success' },
  valid: { text: t('índice assinado (chave não fixada no app)'), tone: 'neutral' },
  unsigned: { text: t('índice sem assinatura'), tone: 'neutral' }
}

export function SourcesView({
  sources,
  listings,
  registries,
  busy,
  onAdd,
  onRemove,
  onToggle,
  registrySlot
}: {
  sources: PluginCatalogSource[]
  listings: PluginCatalogListing[] | null
  registries: PluginRegistryListing[] | null
  busy: boolean
  onAdd(url: string, name: string): Promise<boolean>
  onRemove(source: PluginCatalogSource): void
  onToggle(source: PluginCatalogSource, enabled: boolean): void
  registrySlot: React.ReactNode
}) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  return (
    <section aria-label={t('Fontes')} className="mt-4 max-w-3xl">
      <p className="text-sm text-muted">
        {t('Uma fonte é um índice de plugins: o index.json publicado (https) ou o repositório Git de um índice, privado ou não, que o app lê com as credenciais do seu git. Cada plugin é montado da fonte, no commit que o índice fixa, e precisa bater com o hash dele.')}
      </p>
      <ul className="mt-3 flex flex-col gap-2">
        {sources.map((s) => {
          const listing = listings?.find((l) => l.source.url === s.url)
          const sig = listing && !listing.error ? SIGNATURE_TEXT[listing.indexSignature] : null
          return (
            <li key={s.url} aria-label={t('Fonte {name}', { name: s.name })} className="rounded-md border border-border bg-panel p-3 text-xs">
              <div className="flex items-center gap-2">
                <SourceTag source={s} />
                {s.builtin && <span className="text-muted">{t('vem com o VVPost')}</span>}
                {sig && <Badge tone={sig.tone}>{sig.text}</Badge>}
                {listing && !listing.error && <span className="text-muted">{t('{n} plugin', { n: listing.plugins.length, plural: '{n} plugins' })}</span>}
                <label className="ml-auto flex items-center gap-1">
                  <input type="checkbox" aria-label={t('Ligar a fonte {name}', { name: s.name })} checked={s.enabled} disabled={busy} onChange={(e) => onToggle(s, e.target.checked)} />
                  {t('Ligada')}
                </label>
                {!s.builtin && (
                  <button type="button" className="text-danger hover:underline disabled:opacity-40" disabled={busy} onClick={() => onRemove(s)}>
                    {t('Remover')}
                  </button>
                )}
              </div>
              <p className="mt-1 break-all font-mono text-[11px] text-muted">{s.url}</p>
              {listing?.error && <p className="mt-1 text-warning">{listing.error}</p>}
            </li>
          )
        })}
      </ul>
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void onAdd(url.trim(), name.trim()).then((ok) => {
            if (ok) {
              setUrl('')
              setName('')
            }
          })
        }}
      >
        <input
          aria-label={t('URL da fonte')}
          className="min-w-0 flex-[3] rounded border border-border bg-surface px-2 py-1 text-xs"
          placeholder="https://github.com/acme/vvpost-plugins-acme"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <input
          aria-label={t('Nome da fonte')}
          className="min-w-0 flex-1 rounded border border-border bg-surface px-2 py-1 text-xs"
          placeholder={t('Nome (opcional)')}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className={buttonClass} disabled={busy || !url.trim()}>
          {t('Adicionar fonte')}
        </button>
      </form>
      {registries !== null && registrySlot}
    </section>
  )
}
