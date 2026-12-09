import { lazy, useEffect, useState } from 'react'
import { Activity, AppWindow, Bot, Boxes, Gauge, GitBranch, Hammer, LayoutDashboard, Rocket, Workflow, type LucideIcon } from 'lucide-react'
import type { PluginPageEntry } from '@shared/ipc'
import type { PanelDefinition } from './registry'

/** Um plugin foi instalado, ligado, desligado ou removido: barra lateral e Explorador releem as páginas. */
export const PLUGINS_CHANGED = 'vvpost:plugins-changed'

/** O id do módulo de uma página de plugin (barra lateral, abas e navigate). */
export const pluginPanelId = (pluginId: string, pageId: string): `plugin:${string}` => `plugin:${pluginId}:${pageId}`

const ICONS: Record<string, LucideIcon> = {
  'app-window': AppWindow,
  activity: Activity,
  bot: Bot,
  boxes: Boxes,
  gauge: Gauge,
  'git-branch': GitBranch,
  hammer: Hammer,
  'layout-dashboard': LayoutDashboard,
  rocket: Rocket,
  workflow: Workflow
}

// Um componente por página, criado uma vez: o App remonta o módulo se a identidade mudar.
const components = new Map<string, PanelDefinition['component']>()

function componentFor(pluginId: string, pageId: string): PanelDefinition['component'] {
  const id = pluginPanelId(pluginId, pageId)
  let c = components.get(id)
  if (!c) {
    c = lazy(() =>
      import('../modules/plugin-pages/PluginPageModule').then((m) => ({
        default: function PluginPagePanel() {
          return <m.default pluginId={pluginId} pageId={pageId} />
        }
      }))
    )
    components.set(id, c)
  }
  return c
}

/** Cada página de plugin ligado vira um módulo de Integrações, com o título e o ícone do manifesto. */
export function pluginPanels(pages: PluginPageEntry[]): PanelDefinition[] {
  return pages.map((p) => ({
    id: pluginPanelId(p.pluginId, p.id),
    label: p.title,
    description: p.description ?? p.pluginName,
    icon: ICONS[p.icon ?? ''] ?? AppWindow,
    group: 'integrations',
    phase: 8,
    component: componentFor(p.pluginId, p.id)
  }))
}

/** As páginas dos plugins ligados, relidas quando a janela volta ao foco ou um plugin muda. */
export function usePluginPages(): PluginPageEntry[] {
  const [pages, setPages] = useState<PluginPageEntry[]>([])
  useEffect(() => {
    let live = true
    const load = () =>
      void window.vvpost.listPluginPages().then((r) => {
        if (!live || !r.ok) return
        setPages((prev) => (JSON.stringify(prev) === JSON.stringify(r.value) ? prev : r.value))
      })
    load()
    for (const name of ['focus', PLUGINS_CHANGED]) window.addEventListener(name, load)
    return () => {
      live = false
      for (const name of ['focus', PLUGINS_CHANGED]) window.removeEventListener(name, load)
    }
  }, [])
  return pages
}
