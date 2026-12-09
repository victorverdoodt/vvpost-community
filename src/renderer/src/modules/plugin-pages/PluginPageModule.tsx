import { useState } from 'react'
import { useNavigation } from '../../lib/navigate'
import { pluginPanelId, usePluginPages } from '../../panels/plugin-panels'
import { EnvironmentSelect, PluginPageView } from './PluginPageView'

/**
 * Uma página de plugin como módulo próprio (barra lateral, aba e Explorador), não dentro de Páginas de plugins. O item
 * do Explorador que abriu chega por navigate com route e vai para a página (vvpost.onRoute).
 */
export default function PluginPageModule(props: { pluginId: string; pageId: string }) {
  const pages = usePluginPages()
  const page = pages.find((p) => p.pluginId === props.pluginId && p.id === props.pageId)
  const [route, setRoute] = useState<{ path: string; n: number } | null>(null)
  useNavigation(pluginPanelId(props.pluginId, props.pageId), (target) => {
    if (target.route) setRoute((prev) => ({ path: target.route!, n: (prev?.n ?? 0) + 1 }))
  })
  if (!page) return null
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PluginPageView
        page={page}
        route={route}
        header={
          <div className="flex h-9 shrink-0 items-center justify-end border-b border-border-subtle px-3">
            <EnvironmentSelect />
          </div>
        }
      />
    </div>
  )
}
