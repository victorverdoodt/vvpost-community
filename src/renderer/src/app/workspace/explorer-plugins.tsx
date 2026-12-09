import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Circle, Network } from 'lucide-react'
import type { PluginExplorerItem, PluginExplorerSection } from '@shared/ipc'
import { cx } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { PLUGINS_CHANGED, pluginPanelId } from '../../panels/plugin-panels'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { t } from '../../i18n'
import { Row } from './explorer-row'

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const COLLAPSED_KEY = 'vvpost.explorer.plugins.collapsed'

const TONE: Record<NonNullable<PluginExplorerItem['tone']>, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  muted: 'text-faint'
}

function remembered(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/** As seções dos plugins, relidas ao montar, ao voltar à janela, ao trocar de ambiente e a cada refreshSeconds. */
function usePluginExplorer(environmentId: string): PluginExplorerSection[] {
  const [sections, setSections] = useState<PluginExplorerSection[]>([])
  const load = useCallback(() => {
    void window.vvpost.pluginExplorer(environmentId || undefined).then((r) => {
      if (r.ok) setSections(r.value)
    })
  }, [environmentId])
  useEffect(() => {
    load()
    const events = ['focus', WORKSPACE_CHANGED, PLUGINS_CHANGED]
    for (const name of events) window.addEventListener(name, load)
    return () => {
      for (const name of events) window.removeEventListener(name, load)
    }
  }, [load])
  const every = Math.min(...sections.map((s) => s.refreshSeconds), 600)
  useEffect(() => {
    if (!sections.length) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, every * 1000)
    return () => clearInterval(id)
  }, [every, sections.length, load])
  return sections
}

const matches = (item: PluginExplorerItem, q: string): boolean =>
  !q || [item.label, item.detail, item.badge].some((x) => x?.toLowerCase().includes(q)) || (item.items ?? []).some((c) => matches(c, q))

/**
 * As seções que os plugins põem no Explorador (contributes.pages[].explorer), ao lado de Conectores e Fluxos: a do
 * VVBuilder traz a esteira e os projetos. Cada item abre a página do plugin como módulo, já no item (vvpost.onRoute);
 * o conector da página fica na seção, para abrir no Catálogo.
 */
export function PluginSections(props: { environmentId: string; filter: string }) {
  const sections = usePluginExplorer(props.environmentId)
  const [collapsed, setCollapsed] = useState(remembered)
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const q = props.filter.trim().toLowerCase()

  const toggleSection = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      try {
        localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]))
      } catch {
        // sem armazenamento local: só não lembra
      }
      return next
    })
  const toggleItem = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })

  const rows = (s: PluginExplorerSection, items: PluginExplorerItem[], depth: number, parent: string) =>
    items.filter((i) => matches(i, q)).map((item) => {
      const key = `${parent}/${item.id}`
      const children = item.items ?? []
      const expanded = !!q || open.has(key)
      return (
        <div key={key}>
          <Row
            depth={depth}
            icon={<Circle size={8} strokeWidth={0} fill="currentColor" aria-hidden className={item.tone ? TONE[item.tone] : 'text-faint'} />}
            label={
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge && <span className={cx('shrink-0 tabular-nums', item.tone ? TONE[item.tone] : 'text-faint')}>{item.badge}</span>}
              </span>
            }
            title={item.detail ? `${item.label} · ${item.detail}` : item.label}
            expanded={children.length ? expanded : undefined}
            onToggle={children.length ? () => toggleItem(key) : undefined}
            onOpen={() => navigate({ module: pluginPanelId(s.pluginId, s.pageId), ...(item.route && { route: item.route }) })}
          />
          {children.length > 0 && expanded && rows(s, children, depth + 1, key)}
        </div>
      )
    })

  return (
    <>
      {sections.map((s) => {
        const key = `${s.pluginId}/${s.pageId}`
        const shown = s.items.filter((i) => matches(i, q))
        if (q && !shown.length) return null
        const isCollapsed = collapsed.has(key)
        const count = s.items.reduce((n, i) => n + 1 + (i.items?.length ?? 0), 0)
        return (
          <div key={key} role="group" aria-label={s.title}>
            <button
              type="button"
              onClick={() => toggleSection(key)}
              aria-expanded={!isCollapsed}
              className="flex h-7 w-full items-center gap-1 px-1 text-[11px] font-medium tracking-wide text-faint uppercase hover:text-fg"
            >
              {isCollapsed ? <ChevronRight size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
              <span className="flex-1 text-left">{s.title}</span>
              <span className="font-normal tabular-nums">{s.error ? '!' : count}</span>
            </button>
            {!isCollapsed && (
              <div className="flex flex-col pb-1">
                {s.connector && !q && (
                  <Row
                    depth={0}
                    icon={<Network {...icon} />}
                    label={t('Conector {connector}', { connector: s.connector })}
                    title={t('Abrir o conector {connector} no Catálogo', { connector: s.connector })}
                    onOpen={() => navigate({ module: 'catalog', connectorId: s.connector! })}
                  />
                )}
                {s.error && (
                  <Row
                    depth={0}
                    icon={<AlertTriangle {...icon} className="text-danger" />}
                    label={<span className="text-danger">{s.error}</span>}
                    title={s.error}
                    onOpen={() => navigate({ module: pluginPanelId(s.pluginId, s.pageId) })}
                  />
                )}
                {rows(s, s.items, 0, key)}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}
