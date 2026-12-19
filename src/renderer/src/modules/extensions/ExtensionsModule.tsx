import { BuilderUpdate } from './BuilderUpdate'
import { quickUpdate } from './quickUpdate'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { PLUGINS_CHANGED } from '../../panels/plugin-panels'
import type {
  PluginCatalog,
  PluginCatalogItem,
  PluginCatalogListing,
  PluginCatalogSource,
  PluginCatalogStep,
  PluginContribution,
  PluginInfo,
  PluginInstallPreview,
  PluginRegistryListing,
  WorkspaceResult
} from '@shared/ipc'
import { Copy, FolderOpen, Power, PowerOff, Trash2 } from 'lucide-react'
import {
  buttonClass as buttonClassFor,
  separator,
  Shortcut,
  useContextMenu,
  useMenuCommands,
  usePromptDialog,
  Tabs,
  type ContextMenuEntries
} from '../../design-system'
import { t, tr } from '../../i18n'
import { CatalogSteps, ExploreView, SourcesView, SourceTag } from './CatalogView'
import { OPEN_PLUGINS, takePluginsIntent, type PluginsIntent } from './open'
import { PluginSettings } from './PluginSettings'

const buttonClass = buttonClassFor('secondary', 'sm')
const primaryClass = buttonClassFor('primary', 'sm')
const DOCS_URL = 'https://github.com/victorverdoodt/vvpost-community/blob/main/docs/plugins.md'

const STATE_LABEL: Record<PluginInfo['state'], string> = {
  stopped: t('processo parado'),
  starting: t('processo subindo'),
  running: t('processo ativo')
}

type Signature = NonNullable<PluginInfo['signature']>

const ORIGIN_LABEL: Record<NonNullable<PluginInfo['origin']>['kind'], string> = {
  folder: t('pasta'),
  archive: t('arquivo'),
  registry: t('registro'),
  catalog: t('catálogo')
}

type View = 'explore' | 'installed' | 'sources'

/**
 * Extensões e Plugins (Plugin SDK): Explorar busca nas fontes do catálogo (a Comunidade e os índices
 * que a pessoa acrescenta) e instala montando da fonte; Instalados tem os oficiais e os instalados, o
 * que cada um contribui, ligar, desligar e as atualizações; Fontes tem os índices e os registros.
 * Toda instalação passa por uma prévia (permissões e assinatura) antes de copiar. O código de um
 * plugin só roda quando um nó dele roda.
 */
export default function ExtensionsModule() {
  const [catalog, setCatalog] = useState<PluginCatalog | null>(null)
  const [preview, setPreview] = useState<PluginInstallPreview | null>(null)
  const [builderChange, setBuilderChange] = useState('')
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [trustKey, setTrustKey] = useState(false)
  const [registries, setRegistries] = useState<PluginRegistryListing[] | null>(null)
  const [registryUrl, setRegistryUrl] = useState('')
  const [installedQuery, setInstalledQuery] = useState('')
  const [updatesOnly, setUpdatesOnly] = useState(false)
  const [view, setView] = useState<View>('explore')
  const [listings, setListings] = useState<PluginCatalogListing[] | null>(null)
  const [preparing, setPreparing] = useState<{ name: string; step: PluginCatalogStep | null } | null>(null)
  const [search, setSearch] = useState<{ n: number; text: string } | undefined>(undefined)
  const [intent, setIntent] = useState<PluginsIntent | null>(() => takePluginsIntent())
  // Pedido da Command Palette com a aba já aberta.
  useEffect(() => {
    const onOpen = () => setIntent(takePluginsIntent())
    window.addEventListener(OPEN_PLUGINS, onOpen)
    return () => window.removeEventListener(OPEN_PLUGINS, onOpen)
  }, [])

  const apply = useCallback((result: WorkspaceResult<PluginCatalog>, info?: string) => {
    if (!result.ok) return setMessage({ kind: 'error', text: result.message })
    setCatalog(result.value)
    setMessage(info ? { kind: 'info', text: info } : null)
    // As páginas de plugin viram módulos da barra lateral e seções do Explorador: eles releem.
    window.dispatchEvent(new Event(PLUGINS_CHANGED))
  }, [])

  const reload = useCallback(
    () =>
      void window.vvpost
        .listPlugins()
        .then((r) => (r.ok ? setCatalog(r.value) : setMessage({ kind: 'error', text: r.message }))),
    []
  )
  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])

  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    try {
      await task()
    } catch (error) {
      setPreview(null)
      setMessage({kind:'error', text: String(error instanceof Error ? error.message : error)})
    } finally {
      setBusy(false)
    }
  }

  const showPreview = (result: WorkspaceResult<PluginInstallPreview | null>) => {
    if (!result.ok) return setMessage({ kind: 'error', text: result.message })
    if (result.value) {
      setPreview(result.value)
      setTrustKey(false)
      setMessage(null)
    }
  }
  const pick = () => run(async () => showPreview(await window.vvpost.previewPluginInstall()))
  const pickArchive = () => run(async () => showPreview(await window.vvpost.previewPluginArchive()))
  const pickFromRegistry = (url: string, id: string) => run(async () => showPreview(await window.vvpost.previewPluginFromRegistry(url, id)))

  // Catálogo: lido ao abrir a aba e depois de mudar as fontes ou instalar.
  const browseCatalog = useCallback(
    () =>
      void window.vvpost.browsePluginCatalog().then((r) => (r.ok ? setListings(r.value) : setMessage({ kind: 'error', text: r.message }))),
    []
  )
  // Ao abrir: a cópia dos índices em disco aparece na hora, sem rede, e a leitura pela rede (revalidada pelo ETag) a substitui.
  useEffect(() => {
    let fresh = false
    void window.vvpost.browsePluginCatalog({ cached: true }).then((r) => {
      if (!fresh && r.ok && r.value.some((l) => !l.notCached)) setListings(r.value)
    })
    void window.vvpost.browsePluginCatalog().then((r) => {
      fresh = true
      if (r.ok) setListings(r.value)
      else setMessage({ kind: 'error', text: r.message })
    })
  }, [])
  useEffect(() => window.vvpost.onPluginCatalogStep((step) => setPreparing((p) => p && { ...p, step })), [])
  const pickFromCatalog = (item: PluginCatalogItem, version?: string, previewOnly = false) =>
    run(async () => {
      setPreview(null)
      setPreparing({ name: item.name, step: null })
      try {
        const result = await window.vvpost.previewPluginFromCatalog(item.source.url, item.id, version)
        if (!previewOnly && !version && result.ok && result.value && quickUpdate(item, catalog?.plugins.find(p => p.id === item.id), result.value)) {
          await finishInstall(result.value, false)
        } else showPreview(result)
      } finally {
        setPreparing(null)
      }
    })
  const addSource = async (url: string, name: string): Promise<boolean> => {
    let ok = false
    await run(async () => {
      const result = await window.vvpost.addPluginSource(url, name || undefined)
      apply(result, t('Fonte adicionada.'))
      ok = result.ok
      if (ok) browseCatalog()
    })
    return ok
  }
  const removeSource = async (source: PluginCatalogSource) => {
    const confirmed = await dialog.confirm({ title: t('Remover a fonte {name}?', { name: source.name }), message: t('Os plugins instalados dela continuam instalados, mas deixam de receber atualizações.'), confirmLabel: t('Remover'), danger: true })
    if (confirmed)
      await run(async () => {
        apply(await window.vvpost.removePluginSource(source.url), t('Fonte removida.'))
        browseCatalog()
      })
  }
  const toggleSource = (source: PluginCatalogSource, enabled: boolean) =>
    void run(async () => {
      apply(await window.vvpost.setPluginSourceEnabled(source.url, enabled))
      browseCatalog()
    })

  const browse = useCallback(
    () =>
      void window.vvpost.browsePluginRegistries().then((r) => (r.ok ? setRegistries(r.value) : setMessage({ kind: 'error', text: r.message }))),
    []
  )
  const registryCount = catalog?.registries.length ?? 0
  useEffect(() => {
    if (registryCount) browse()
    else setRegistries([])
  }, [registryCount, browse])

  const addRegistry = () =>
    run(async () => {
      const url = registryUrl.trim()
      if (!url) return
      const result = await window.vvpost.addPluginRegistry(url)
      apply(result, 'Registro adicionado.')
      if (result.ok) {
        setRegistryUrl('')
        browse()
      }
    })
  const removeRegistry = (url: string) =>
    run(async () => {
      apply(await window.vvpost.removePluginRegistry(url), 'Registro removido.')
      browse()
    })
  const untrust = (publicKey: string, name: string) =>
    run(async () => apply(await window.vvpost.untrustPluginKey(publicKey), t('A chave de {name} deixou de ser confiável.', { name })))

  const finishInstall = async (request: PluginInstallPreview, trust: boolean) => {
    if (!request.plugin) return
    const result = await window.vvpost.installPlugin(request.id, { trustKey: trust && request.signature.status === 'untrusted' })
    apply(result, request.plugin.name + ' ' + request.plugin.version + ' ✓')
    setPreview(null)
    if (result.ok && request.plugin.kitTarget === 'vvpost-vvbuilder' && result.value.plugins.some(p => p.id === request.plugin?.id && p.enabled)) {
      setBuilderChange(request.id)
    }
    if (result.ok && registryCount) browse()
    if (result.ok) browseCatalog()
  }
  useEffect(() => {
    if (message?.kind !== 'info') return
    const timer = window.setTimeout(() => setMessage(null), 4500)
    return () => window.clearTimeout(timer)
  }, [message])

  // Menu de contexto de cada plugin (o mesmo do cartão, mais copiar e revelar).
  const ctx = useContextMenu()
  const dialog = usePromptDialog()

  // Buscar plugins…: Explorar com o foco na busca. Instalar plugin…: pede o id (id ou id@versão) e abre a prévia; o
  // mesmo id em mais de uma fonte não é escolhido sozinho (confusão de dependência): a busca mostra as duas.
  useEffect(() => {
    if (!intent) return
    setIntent(null)
    setView('explore')
    if (intent.kind === 'search') return setSearch((s) => ({ n: (s?.n ?? 0) + 1, text: '' }))
    void (async () => {
      const spec = await dialog.prompt({
        title: t('Instalar plugin pelo id'),
        label: t('Id do plugin (id ou id@versão)'),
        confirmLabel: t('Ver a prévia'),
        validate: (v) => (/^[a-z0-9][a-z0-9-]*(@[0-9][0-9A-Za-z.+-]*)?$/.test(v.trim()) ? undefined : t('Use o id do plugin, como acme-greeter ou acme-greeter@1.2.0.'))
      })
      if (!spec) return
      const at = spec.trim().lastIndexOf('@')
      const [id, version] = at > 0 ? [spec.trim().slice(0, at), spec.trim().slice(at + 1)] : [spec.trim(), undefined]
      const result = await window.vvpost.browsePluginCatalog()
      if (!result.ok) return setMessage({ kind: 'error', text: result.message })
      setListings(result.value)
      const found = result.value.flatMap((l) => l.plugins).filter((p) => p.id === id)
      if (found.length === 1) return pickFromCatalog(found[0]!, version, true)
      setSearch((s) => ({ n: (s?.n ?? 0) + 1, text: id }))
      setMessage({
        kind: found.length ? 'info' : 'error',
        text: found.length ? t('{id} está em mais de uma fonte: escolha a fonte no cartão.', { id }) : t('Nenhuma fonte ligada tem o plugin {id}.', { id })
      })
    })()
  }, [intent]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (p: PluginInfo, enabled: boolean) => void run(async () => apply(await window.vvpost.setPluginEnabled(p.id, enabled)))
  const remove = async (p: PluginInfo) => {
    const ok = await dialog.confirm({ title: t('Remover {name}?', { name: p.name }), message: t('A pasta do plugin é apagada; fluxos com nós dele deixam de rodar.'), confirmLabel: t('Remover'), danger: true })
    if (ok) await run(async () => apply(await window.vvpost.removePlugin(p.id), `${p.name} removido.`))
  }
  const pluginEntries = (p: PluginInfo): ContextMenuEntries => [
    p.enabled
      ? { id: 'disable', label: t('Desligar'), icon: <PowerOff size={14} aria-hidden />, disabled: busy, run: () => toggle(p, false) }
      : { id: 'enable', label: t('Ligar'), icon: <Power size={14} aria-hidden />, disabled: busy, run: () => toggle(p, true) },
    separator,
    { id: 'copy-id', label: t('Copiar o id'), icon: <Copy size={14} aria-hidden />, shortcut: Shortcut.copy, run: () => void navigator.clipboard.writeText(p.id).then(() => setMessage({ kind: 'info', text: t('Id copiado na área de transferência.') })) },
    {
      id: 'reveal',
      label: t('Revelar a pasta'),
      icon: <FolderOpen size={14} aria-hidden />,
      shortcut: Shortcut.reveal,
      run: () => void window.vvpost.revealInFolder({ pluginId: p.id }).then((r) => {
        if (!r.ok) setMessage({ kind: 'error', text: r.message })
      })
    },
    p.source === 'user' && separator,
    p.source === 'user' && { id: 'remove', label: t('Remover…'), icon: <Trash2 size={14} aria-hidden />, shortcut: Shortcut.remove, danger: true, disabled: busy, run: () => void remove(p) }
  ]
  useMenuCommands(t('Extensões'), [
    { id: 'install', label: t('Instalar plugin de uma pasta…'), disabled: busy, run: () => void pick() },
    { id: 'install-archive', label: t('Instalar plugin de um arquivo (.zip, .tgz)…'), disabled: busy, run: () => void pickArchive() }
  ])

  const plugins = catalog?.plugins ?? []
  const query = installedQuery.trim().toLocaleLowerCase()
  const matches = (p: PluginInfo) => !query || [p.name, p.id, p.author, p.description].join(' ').toLocaleLowerCase().includes(query)
  const official = plugins.filter((p) => p.source === 'official' && matches(p))
  const user = plugins.filter((p) => p.source === 'user')
  // Atualização e revogação de cada instalado, pela fonte de onde ele veio.
  const fromCatalog = new Map<string, PluginCatalogItem>()
  for (const l of listings ?? []) for (const item of l.plugins) if (item.installedFromHere) fromCatalog.set(item.id, item)
  const hasUpdate = (p: PluginInfo) => {
    const item = fromCatalog.get(p.id)
    return item?.latest && item.latest !== p.version
  }
  const updates = user.filter(hasUpdate).length
  const visible = user.filter((p) => matches(p) && (!updatesOnly || hasUpdate(p)))

  return (
    <div className="flex h-full flex-col overflow-auto p-6">
      <header className="flex items-start gap-4">
        <div className="flex-1">
          <h1 className="text-base font-semibold">{t('Extensões e Plugins')}</h1>
        </div>
        <div className="flex gap-2">
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void pickArchive()}>
            {t('Instalar de arquivo…')}
          </button>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void pick()}>
            {t('Instalar de pasta…')}
          </button>
        </div>
      </header>

      <TrustNotice kernelNetwork={catalog?.sandbox.kernelNetwork ?? false} />

      {(preparing || ((message || builderChange) && !preview)) && (
        <div className="fixed bottom-5 right-5 z-50 max-h-[45vh] w-96 max-w-[90vw] overflow-auto rounded-lg border border-border bg-panel p-4 text-sm shadow-xl">
          {preparing ? <CatalogSteps name={preparing.name} step={preparing.step} /> : message && (
            <div className="flex items-start gap-3">
              <span role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'flex-1 break-words text-danger' : 'flex-1 text-success'}>{message.text}</span>
              <button type="button" aria-label={t('Fechar')} onClick={() => setMessage(null)}>×</button>
            </div>
          )}
          {builderChange && !preparing && <BuilderUpdate key={builderChange} close={() => setBuilderChange('')} />}
        </div>
      )}

      {preview && (
        <InstallPreview
          preview={preview}
          busy={busy}
          trustKey={trustKey}
          onTrustKey={setTrustKey}
          onInstall={() => void run(() => finishInstall(preview, trustKey))}
          onCancel={() => setPreview(null)}
        />
      )}

      <Tabs<View>
        className="mt-4"
        label={t('Extensões e Plugins')}
        value={view}
        onChange={setView}
        tabs={[
          { id: 'explore', label: t('Explorar') },
          { id: 'installed', label: updates ? t('Instalados ({n} atualização)', { n: updates, plural: 'Instalados ({n} atualizações)' }) : t('Instalados'), title: t('Instalados') },
          { id: 'sources', label: t('Fontes') }
        ]}
      />

      {view === 'explore' && <ExploreView listings={listings} busy={busy} onInstall={(item, version) => void pickFromCatalog(item, version)} onReload={browseCatalog} search={search} />}

      {view === 'sources' && (
        <SourcesView
          sources={catalog?.sources ?? []}
          listings={listings}
          registries={registries}
          busy={busy}
          onAdd={addSource}
          onRemove={(s) => void removeSource(s)}
          onToggle={toggleSource}
          registrySlot={
          <section aria-label={t('Registros')} className="mt-6">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{t('Registros')}</h2>
            <form
              className="flex max-w-3xl gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void addRegistry()
              }}
            >
              <input
                aria-label={t('URL do registro')}
                className="min-w-0 flex-1 rounded border border-border bg-surface px-2 py-1 text-xs"
                placeholder="https://plugins.example.com/vvpost-registry.json"
                value={registryUrl}
                onChange={(e) => setRegistryUrl(e.target.value)}
              />
              <button type="submit" className={buttonClass} disabled={busy || !registryUrl.trim()}>
                {t('Adicionar registro')}
              </button>
            </form>
            {!registryCount && (
              <p className="mt-2 text-sm text-muted">
                {t('Nenhum registro. Um registro é um índice JSON (vvpost-registry.json) com os plugins, as versões e o SHA-256 de cada pacote, e pode fixar a chave que assina cada plugin.')}
              </p>
            )}
            {(registries ?? []).map((r) => (
              <RegistryCard key={r.url} registry={r} busy={busy} onInstall={(id) => void pickFromRegistry(r.url, id)} onRemove={() => void removeRegistry(r.url)} />
            ))}
          </section>
          }
        />
      )}

      {view === 'installed' && (
        <>
          <div className="mt-4 flex max-w-4xl flex-wrap items-center gap-3 text-xs">
            <input type="search" aria-label={t('Buscar plugins')} placeholder={t('Buscar plugins')}
              value={installedQuery} onChange={(e) => setInstalledQuery(e.target.value)}
              className="min-w-48 flex-1 rounded border border-border bg-surface px-3 py-2" />
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={updatesOnly} onChange={(e) => setUpdatesOnly(e.target.checked)} />
              {t('Só com atualização')} ({updates})
            </label>
          </div>
          {(query || updatesOnly) && !visible.length && (updatesOnly || !official.length) &&
            <p role="status" className="my-5 text-sm text-muted">{t('Nenhum plugin encontrado')}</p>}
          {!updatesOnly && !!official.length && <Section title={t('Oficiais')} empty="Nenhum plugin oficial encontrado.">
            {official.map((p) => (
              <PluginCard
                key={p.id}
                plugin={p}
                busy={busy}
                onToggle={(enabled) => toggle(p, enabled)}
                menu={ctx.bind(t('Plugin {name}', { name: p.name }), () => pluginEntries(p))}
              />
            ))}
          </Section>}

          {(!!visible.length || (!query && !updatesOnly)) && <Section
            title={t('Instalados')}
            empty={t('Nenhum plugin instalado. Instale de um registro, de um pacote .zip/.tgz ou da pasta de um plugin (com vvpost-plugin.json).')}
          >
            {visible.map((p) => (
              <PluginCard
                key={p.id}
                plugin={p}
                busy={busy}
                onToggle={(enabled) => toggle(p, enabled)}
                onRemove={() => void remove(p)}
                {...(fromCatalog.get(p.id) && { fromCatalog: fromCatalog.get(p.id)! })}
                onUpdate={() => {
                  const item = fromCatalog.get(p.id)
                  if (item) void pickFromCatalog(item)
                }}
                menu={ctx.bind(t('Plugin {name}', { name: p.name }), () => pluginEntries(p))}
              />
            ))}
          </Section>}


          {!!catalog?.trustedKeys.length && (
            <section aria-label={t('Chaves confiáveis')} className="mt-6 text-xs">
              <h2 className="mb-2 font-semibold uppercase tracking-wide text-muted">{t('Chaves confiáveis')}</h2>
              <ul className="flex max-w-3xl flex-col gap-1">
                {catalog.trustedKeys.map((k) => (
                  <li key={k.publicKey} className="flex items-center gap-2">
                    <span className="font-medium">{k.name}</span>
                    <span className="font-mono text-muted">{k.fingerprint}</span>
                    <button
                      type="button"
                      className="ml-auto text-danger hover:underline disabled:opacity-40"
                      disabled={busy}
                      aria-label={t('Deixar de confiar na chave de {name}', { name: k.name })}
                      onClick={() => void untrust(k.publicKey, k.name)}
                    >
                      {t('Deixar de confiar')}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!!catalog?.issues.length && (
            <section aria-label={t('Pastas ignoradas')} className="mt-6 text-xs">
              <h2 className="mb-2 font-semibold uppercase tracking-wide text-muted">{t('Pastas ignoradas')}</h2>
              <ul className="flex flex-col gap-1 text-warning">
                {catalog.issues.map((i) => (
                  <li key={i.dir}>
                    <span className="font-mono">{i.dir}</span>: {i.message}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {catalog && (
        <p className="mt-6 text-xs text-muted">
          {tr('Plugins instalados ficam em {span}.', { span: <span className="font-mono">{catalog.userDir}</span> })}
        </p>
      )}
      {ctx.menu}
      {dialog.element}
    </div>
  )
}

function TrustNotice({ kernelNetwork }: { kernelNetwork: boolean }) {
  return (
    <details
      aria-label={t('Modelo de confiança')}
      className="mt-2 max-w-3xl text-xs text-muted"
    >
      <summary className="cursor-pointer text-muted">{t('Instale só plugins em que você confia')}</summary>
      <p className="mt-1">
        {tr('Cada plugin roda num processo com permissões do Node: lê só a própria pasta, não grava arquivos nem abre programas, e só conecta aos hosts que o manifesto declara (abaixo de cada plugin). Sem rede declarada, as requisições dele saem só pelo VVPost, com a auth do conector aplicada fora do plugin{x}. Plugins nunca são carregados de um workspace clonado e as variáveis de ambiente do app não chegam a eles. A barreira é do runtime: código feito para burlá-la é um risco que só a confiança no autor resolve. {a}', { x: kernelNetwork ? t(', e o sistema operacional também corta a rede do processo') : '', a: <a href={DOCS_URL} target="_blank" rel="noreferrer" className="text-accent hover:underline">
          {t('Modelo de confiança e guia do SDK')}
        </a> })}
      </p>
    </details>
  )
}

/** Assinatura do plugin: quem assinou e se a chave é confiável. */
function SignatureLine({ signature, preview = false }: { signature: Signature; preview?: boolean }) {
  const [text, tone] =
    signature.status === 'trusted'
      ? [t('assinado por {signer} ({fingerprint})', { signer: signature.signer, fingerprint: signature.fingerprint }), 'text-success']
      : signature.status === 'untrusted'
        ? [t('assinado por uma chave que você ainda não marcou como confiável ({fingerprint})', { fingerprint: signature.fingerprint }), 'text-warning']
        : signature.status === 'invalid'
          ? [t('inválida: {reason}', { reason: signature.reason }), 'text-danger']
          : [preview ? t('sem assinatura: nada garante quem escreveu o plugin nem que ele não mudou') : t('sem assinatura'), preview ? 'text-warning' : 'text-muted']
  return (
    <p aria-label={t('Assinatura')} className={`mt-2 text-xs ${tone}`}>
      <span className="font-medium">{t('Assinatura:')}{' '}</span>
      {text}
    </p>
  )
}

function RegistryCard({
  registry,
  busy,
  onInstall,
  onRemove
}: {
  registry: PluginRegistryListing
  busy: boolean
  onInstall(id: string): void
  onRemove(): void
}) {
  return (
    <article aria-label={t('Registro {name}', { name: registry.name })} className="mt-3 max-w-3xl rounded-md border border-border bg-panel p-3">
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-semibold">{registry.name}</h3>
        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted">{registry.url}</span>
        <button type="button" className="text-xs text-danger hover:underline disabled:opacity-40" disabled={busy} onClick={onRemove}>
          {t('Remover registro')}
        </button>
      </div>
      {registry.error && <p className="mt-2 text-xs text-danger">{registry.error}</p>}
      <ul className="mt-2 flex flex-col gap-2">
        {registry.plugins.map((p) => {
          const upToDate = p.installed === p.latest
          const label = p.official ? t('Vem com o app') : upToDate ? t('Instalado') : p.installed ? t('Atualizar para {latest}', { latest: p.latest }) : t('Instalar')
          return (
            <li key={p.id} aria-label={t('{name} no registro', { name: p.name })} className="flex items-start gap-3 text-xs">
              <div className="min-w-0 flex-1">
                <span className="font-medium">{p.name}</span> <span className="text-muted">{p.latest}</span>
                {p.signed && <span className="ml-1 rounded border border-success/50 px-1 text-[10px] text-success">{t('assinatura fixada')}</span>}
                <span className="block font-mono text-[11px] text-muted">
                  {p.id}
                  {p.author ? ` · ${p.author}` : ''}
                  {p.installed && !upToDate ? t(' · instalado {installed}', { installed: p.installed }) : ''}
                </span>
                {p.description && <span className="line-clamp-2 text-muted">{p.description}</span>}
              </div>
              <button
                type="button"
                className={buttonClass}
                aria-label={`${label}: ${p.name}`}
                disabled={busy || upToDate || p.official}
                onClick={() => onInstall(p.id)}
              >
                {label}
              </button>
            </li>
          )
        })}
      </ul>
    </article>
  )
}

function Section({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section aria-label={title} className="mt-6">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h2>
      {children.length ? (
        <div className="grid gap-3 xl:grid-cols-2">{children}</div>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  )
}

function Contributions({
  items,
  exporters = [],
  publishers = []
}: {
  items: PluginContribution[]
  exporters?: { id: string; title: string; description?: string }[]
  publishers?: { id: string; title: string; description?: string; hosts: string[] }[]
}) {
  return (
    <ul className="mt-2 flex flex-col gap-1 text-xs">
      {publishers.map((p) => (
        <li key={`publisher:${p.id}`} className="flex gap-2">
          <span className="w-16 shrink-0 text-muted">{t('publicador')}</span>
          <span>
            <span className="font-medium">{p.title}</span> <span className="font-mono text-muted">{p.id}</span>
            <span className="block text-muted">{t('{x}publica em {join}', { x: p.description ? `${p.description} · ` : '', join: p.hosts.join(', ') })}</span>
          </span>
        </li>
      ))}
      {exporters.map((e) => (
        <li key={`exporter:${e.id}`} className="flex gap-2">
          <span className="w-16 shrink-0 text-muted">{t('exportador')}</span>
          <span>
            <span className="font-medium">{e.title}</span> <span className="font-mono text-muted">{e.id}</span>
            {e.description && <span className="block text-muted">{e.description}</span>}
          </span>
        </li>
      ))}
      {items.map((c) => (
        <li key={`${c.kind}:${c.name}`} className="flex gap-2">
          <span className="w-16 shrink-0 text-muted">{c.kind === 'node' ? t('nó') : t('adapter')}</span>
          <span>
            <span className="font-medium">{c.title}</span> <span className="font-mono text-muted">{c.name}</span>
            {c.description && <span className="block text-muted">{c.description}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Rede que o plugin declara (permissions.network do manifesto). */
function Permissions({ summary }: { summary: string[] }) {
  const open = summary.some((s) => s.startsWith('qualquer host'))
  return (
    <p aria-label={t('Permissões de rede')} className={`mt-2 text-xs ${open ? 'text-warning' : 'text-muted'}`}>
      <span className="font-medium">{t('Rede:')}{' '}</span>
      {summary.length ? summary.join(', ') : t('nenhuma própria (só requisições pelo VVPost)')}
    </p>
  )
}

function PluginCard({
  plugin,
  busy,
  onToggle,
  onRemove,
  onUpdate,
  fromCatalog,
  menu
}: {
  plugin: PluginInfo
  busy: boolean
  onToggle(enabled: boolean): void
  onRemove?(): void
  onUpdate?(): void
  /** O plugin na fonte de onde veio: atualização disponível e revogação. */
  fromCatalog?: PluginCatalogItem
  menu: ReturnType<ReturnType<typeof useContextMenu>['bind']>
}) {
  const update = fromCatalog?.latest && fromCatalog.latest !== plugin.version ? fromCatalog.latest : null
  return (
    <article aria-label={t('Plugin {name}', { name: plugin.name })} {...menu} className="rounded-md border border-border bg-panel p-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-2">
            <h3 className="text-sm font-semibold">{plugin.name}</h3>
            <span className="text-xs text-muted">{plugin.version}</span>
            <span className="rounded border border-border px-1 text-[10px] uppercase text-muted">
              {plugin.source === 'official' ? t('oficial') : t('instalado')}
            </span>
            <span aria-label={t('Estado de {name}', { name: plugin.name })} className="text-[11px] text-muted">
              {plugin.enabled ? STATE_LABEL[plugin.state] : t('desligado')}
            </span>
          </div>
          <p className="font-mono text-[11px] text-muted">
            {plugin.id}
            {plugin.author ? ` · ${plugin.author}` : ''}
          </p>
          {plugin.description && <p className="mt-1 line-clamp-2 text-xs text-muted">{plugin.description}</p>}
        </div>
        <label className="flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            aria-label={t('Ligar {name}', { name: plugin.name })}
            checked={plugin.enabled}
            disabled={busy}
            onChange={(e) => onToggle(e.target.checked)}
          />
          {t('Ligado')}
        </label>
      </div>
      {fromCatalog?.revoked && (
        <p role="alert" className="mt-2 rounded border border-danger/40 bg-danger/5 p-2 text-xs text-danger">
          {t('A fonte {source} revogou esta versão: {reason}. Desligue ou remova o plugin.', { source: fromCatalog.source.name, reason: fromCatalog.revoked })}
        </p>
      )}
      {fromCatalog?.unmaintained && <p className="mt-2 text-xs text-warning">{t('O autor marcou o plugin como sem manutenção.')}</p>}
      {update && onUpdate && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          <span className="text-accent">{t('Versão {latest} disponível', { latest: update })}</span>
          <button type="button" className={buttonClass} disabled={busy} onClick={onUpdate}>
            {t('Atualizar')}
          </button>
        </div>
      )}
      {plugin.error && <p className="mt-2 text-xs text-danger">{plugin.error}</p>}
      {plugin.missingSettings?.length ? (
        <p className="mt-2 text-xs text-warning">{t('Faltam configurações: {list}', { list: plugin.missingSettings.join(', ') })}</p>
      ) : null}
      {plugin.settings?.length ? (
        <details className="mt-2 text-xs" open={!!plugin.missingSettings?.length}>
          <summary className="cursor-pointer">{t('Configurar')}</summary>
          <PluginSettings plugin={plugin} />
        </details>
      ) : null}
      {plugin.missingRequires?.length ? (
        <p className="mt-2 text-xs text-warning">{t('Depende de plugins que não estão ligados: {list}', { list: plugin.missingRequires.join(', ') })}</p>
      ) : null}
      {plugin.lastError && !plugin.error && (
        <p className="mt-2 text-xs text-warning">{t('Última falha do processo: {lastError}', { lastError: plugin.lastError })}</p>
      )}
      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-accent">{t('Detalhes')}</summary>
        {plugin.description && <p className="mt-2">{plugin.description}</p>}
        <Contributions items={plugin.contributions} {...(plugin.exporters && { exporters: plugin.exporters })} {...(plugin.publishers && { publishers: plugin.publishers })} />
      <Permissions summary={plugin.permissions.summary} />
      {plugin.signature && <SignatureLine signature={plugin.signature} />}
      {plugin.origin && plugin.origin.kind === 'catalog' && (
        <p className="mt-1 flex items-center gap-2 truncate text-[11px] text-muted" title={plugin.origin.location}>
          <SourceTag source={{ name: plugin.origin.source ?? '', builtin: !!fromCatalog?.source.builtin }} />
          <span className="truncate font-mono">{plugin.origin.location.replace(/@([0-9a-f]{12})[0-9a-f]{28}$/, '@$1')}</span>
        </p>
      )}
      {plugin.origin && plugin.origin.kind !== 'catalog' && (
        <p className="mt-1 truncate text-[11px] text-muted" title={plugin.origin.location}>
          {tr('Instalado de {x}: {span}', { x: ORIGIN_LABEL[plugin.origin.kind], span: <span className="font-mono">{plugin.origin.registry ?? plugin.origin.location}</span> })}
        </p>
      )}
      </details>
      {onRemove && (
        <div className="mt-2 flex justify-end">
          <button
            type="button"
            className="text-xs text-danger hover:underline disabled:opacity-40"
            disabled={busy}
            onClick={onRemove}
          >
            {t('Remover')}
          </button>
        </div>
      )}
    </article>
  )
}

function InstallPreview({
  preview,
  busy,
  trustKey,
  onTrustKey,
  onInstall,
  onCancel
}: {
  preview: PluginInstallPreview
  busy: boolean
  trustKey: boolean
  onTrustKey(trust: boolean): void
  onInstall(): void
  onCancel(): void
}) {
  const p = preview.plugin
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = box.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={box}
      onCancel={(event) => { event.preventDefault(); if (!busy) onCancel() }}
      aria-label={preview.replaces ? t('Atualizar') : t('Instalar plugin')}
      className="m-auto max-h-[85vh] w-[34rem] max-w-[94vw] overflow-auto rounded-xl border border-border bg-panel px-5 pt-5 text-fg shadow-2xl backdrop:bg-black/50"
    >
      <h2 className="text-sm font-semibold">
        {p ? p.name + ' · ' + p.version : t('Não foi possível ler o plugin')}
        {preview.replaces && <span className="font-normal text-muted">{' '}{t('(substitui a versão {replaces})', { replaces: preview.replaces })}</span>}
      </h2>
      {preview.origin.kind === 'catalog' && <p className="mt-1 break-all text-xs text-muted">{preview.origin.source} · {preview.origin.repository}</p>}
      <details className="mt-2 text-xs text-muted">
        <summary className="cursor-pointer text-accent">{t('Detalhes')}</summary>
        {preview.origin.kind === 'catalog' ? (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
            {preview.origin.source && <SourceTag source={{ name: preview.origin.source, builtin: false }} />}
            <span className="break-all font-mono">{preview.origin.repository ?? preview.origin.location}</span>
            {preview.origin.commit && <span className="font-mono">{t('commit {commit}', { commit: preview.origin.commit.slice(0, 12) })}</span>}
          </div>
        ) : (
          <p className="mt-1 break-all font-mono text-[11px] text-muted">
            {ORIGIN_LABEL[preview.origin.kind]}: {preview.origin.location}
          </p>
        )}
        {preview.build && (
          <p className="mt-1 text-[11px] text-muted">
            {t('Montado da fonte ({recipe}); SHA-256 {sha} confere com o índice.', { recipe: preview.build.recipe === 'npm' ? t('dependências pelo npm, sem scripts') : t('sem dependências'), sha: preview.build.artifactSha256.slice(0, 16) })}
            {!!preview.build.installScripts.length && ` ${t('Pacotes que pediam scripts de instalação (não rodaram): {list}.', { list: preview.build.installScripts.join(', ') })}`}
          </p>
        )}
        {p && (
          <>
            <p className="mt-1 text-xs text-muted">
              {t('{id}{x} · {files} arquivos, {max} KB', { id: p.id, x: p.author ? ` · ${p.author}` : '', files: preview.files, max: Math.max(1, Math.round(preview.sizeBytes / 1024)) })}
            </p>
            {p.description && <p className="mt-2 text-xs">{p.description}</p>}
            <Contributions items={p.contributions} {...(p.exporters && { exporters: p.exporters })} {...(p.publishers && { publishers: p.publishers })} />
          </>
        )}
      </details>
      {p && (
        <>
          <Permissions summary={p.permissions.summary} />
          {p.permissions.connectorCredentials && <p className="mt-2 text-xs text-warning">{t('recebe as credenciais do conector')}</p>}
          {preview.signature.status !== 'invalid' && <SignatureLine signature={preview.signature} preview />}
          {preview.canInstall && preview.signature.status === 'untrusted' && (
            <label className="mt-2 flex items-center gap-2 text-xs">
              <input type="checkbox" checked={trustKey} disabled={busy} onChange={(e) => onTrustKey(e.target.checked)} />
              {t('Confiar nesta chave ({x}): as próximas versões assinadas por ela aparecem como confiáveis', { x: p.author ?? p.name })}
            </label>
          )}
        </>
      )}
      {preview.problems.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-xs text-danger">
          {preview.problems.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      {!!preview.conflicts?.length && (
        <ul className="mt-2 list-disc pl-5 text-xs text-warning">
          {preview.conflicts.map((m) => (
            <li key={m}>{t('{m}: o plugin fica com erro até você desligar o outro.', { m })}</li>
          ))}
        </ul>
      )}
      {preview.canInstall && (
        <p className="mt-3 text-xs text-warning">
          {t('Ao instalar, o código do plugin roda sempre que um nó dele rodar num fluxo, com as permissões acima.')}
        </p>
      )}
      <div className="sticky bottom-0 mt-4 flex justify-end gap-2 border-t border-border bg-panel py-4">
        <button type="button" className={primaryClass} disabled={busy || !preview.canInstall} onClick={onInstall}>
          {preview.replaces ? t('Atualizar') : t('Instalar')}
        </button>
        <button type="button" className={buttonClass} disabled={busy} onClick={onCancel}>
          {t('Cancelar')}
        </button>
      </div>
    </dialog>
  )
}
