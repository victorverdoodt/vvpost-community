import { useCallback, useEffect, useState } from 'react'
import { AppWindow } from 'lucide-react'
import type { PluginPageEntry } from '@shared/ipc'
import { Button, EmptyState, Tabs, controlClass } from '../../design-system'
import { useWorkspace } from '../../panels/useWorkspace'
import { navigate } from '../../lib/navigate'
import { t } from '../../i18n'
import { PluginPageFrame } from './PluginPageFrame'

const keyOf = (p: PluginPageEntry) => `${p.pluginId}/${p.id}`

/**
 * Páginas de plugins (contributes.pages): a tela que um plugin traz, como a do VVBuilder. Cada página roda isolada
 * (PluginPageFrame) e fala com a API do conector que declara, no ambiente escolhido aqui.
 */
export default function PluginPagesModule() {
  const ws = useWorkspace()
  const [pages, setPages] = useState<PluginPageEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [current, setCurrent] = useState('')
  const [doc, setDoc] = useState<{ key: string; page: PluginPageEntry; html: string } | null>(null)

  const reload = useCallback(() => {
    void window.vvpost.listPluginPages().then((r) => {
      if (!r.ok) return setError(r.message)
      setError(null)
      setPages(r.value)
    })
  }, [])
  useEffect(() => {
    reload()
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])

  const selected = pages?.find((p) => keyOf(p) === current) ?? pages?.[0] ?? null
  const selectedKey = selected ? keyOf(selected) : ''
  useEffect(() => {
    if (!selected) return setDoc(null)
    let live = true
    void window.vvpost.pluginPageDocument(selected.pluginId, selected.id).then((r) => {
      if (!live) return
      if (!r.ok) {
        setDoc(null)
        return setError(r.message)
      }
      setError(null)
      setDoc({ key: selectedKey, ...r.value })
    })
    return () => {
      live = false
    }
    // Recarrega só ao trocar de página.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey])

  if (pages && !pages.length) {
    return (
      <EmptyState
        icon={<AppWindow size={20} aria-hidden />}
        title={t('Nenhum plugin ligado traz uma página')}
        description={t('Plugins com páginas (como o do VVBuilder) aparecem aqui. Cada página roda isolada, sem rede própria, e fala com a API pelo conector do workspace que o plugin declara.')}
      >
        <Button size="sm" variant="primary" onClick={() => navigate({ module: 'extensions' })}>
          {t('Abrir Extensões e Plugins')}
        </Button>
      </EmptyState>
    )
  }

  const environments = ws.workspace?.environments ?? []
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs
        label={t('Páginas de plugins')}
        value={selectedKey}
        onChange={setCurrent}
        tabs={(pages ?? []).map((p) => ({ id: keyOf(p), label: p.title, title: p.description ?? p.pluginName }))}
        right={
          <label className="flex items-center gap-2 text-xs text-muted">
            {t('Ambiente')}
            <select className={controlClass} value={ws.selection.environmentId} onChange={(e) => ws.selectEnvironment(e.target.value)}>
              <option value="">{t('Nenhum')}</option>
              {environments.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
        }
      />
      {error && (
        <p role="alert" className="border-b border-border-subtle px-3 py-2 text-xs text-danger">
          {error}
        </p>
      )}
      {selected?.connector && ws.workspace && !ws.workspace.connectors.some((c) => c.id === selected.connector) && (
        <p role="alert" className="border-b border-border-subtle px-3 py-2 text-xs text-danger">
          {t('O workspace não tem o conector {connector}, com que esta página fala. Importe a API dele (Importar e exportar) ou abra o workspace certo.', { connector: selected.connector })}
        </p>
      )}
      {doc && doc.key === selectedKey && <PluginPageFrame key={doc.key} page={doc.page} html={doc.html} environmentId={ws.selection.environmentId || null} />}
    </div>
  )
}
