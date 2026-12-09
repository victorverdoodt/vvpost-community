import { useCallback, useEffect, useState } from 'react'
import { AppWindow } from 'lucide-react'
import type { PluginPageEntry } from '@shared/ipc'
import { Button, EmptyState, Tabs } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { t } from '../../i18n'
import { EnvironmentSelect, PluginPageView } from './PluginPageView'

const keyOf = (p: PluginPageEntry) => `${p.pluginId}/${p.id}`

/**
 * Páginas de plugins (contributes.pages), todas numa aba só. Cada página também é um módulo próprio na barra lateral
 * (plugin-panels.ts); esta lista fica para a paleta e para quando nenhum plugin traz página.
 */
export default function PluginPagesModule() {
  const [pages, setPages] = useState<PluginPageEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [current, setCurrent] = useState('')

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

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Tabs
        label={t('Páginas de plugins')}
        value={selected ? keyOf(selected) : ''}
        onChange={setCurrent}
        tabs={(pages ?? []).map((p) => ({ id: keyOf(p), label: p.title, title: p.description ?? p.pluginName }))}
        right={<EnvironmentSelect />}
      />
      {error && (
        <p role="alert" className="border-b border-border-subtle px-3 py-2 text-xs text-danger">
          {error}
        </p>
      )}
      {selected && <PluginPageView key={keyOf(selected)} page={selected} />}
    </div>
  )
}
