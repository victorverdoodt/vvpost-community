import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, BookOpen, ChevronDown, ChevronRight, Circle, ExternalLink, FolderLock, GitBranch, Network, Play, Sparkles } from 'lucide-react'
import type { PluginDocsSection, PluginExplorerItem, PluginExplorerSection, PluginMenuInfo, PluginMenuTarget } from '@shared/ipc'
import { separator, type ContextMenuEntries } from '../../design-system/navigation/menu-entries'
import { cx, useContextMenu, useToast } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { PLUGINS_CHANGED, pluginPanelId } from '../../panels/plugin-panels'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import { noticeOf, openPluginChat } from '../shell/PluginChatPanel'
import { t } from '../../i18n'
import { Row } from './explorer-row'
import { docKey, openDoc } from './docs'

const icon = { size: 14, strokeWidth: 1.75, 'aria-hidden': true } as const
const COLLAPSED_KEY = 'vvpost.explorer.plugins.collapsed'

const TONE: Record<NonNullable<PluginExplorerItem['tone']>, string> = {
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
  muted: 'text-faint',
  running: 'text-info'
}

function remembered(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}

/** As seções dos plugins, relidas ao montar, ao voltar à janela, ao trocar de ambiente e a cada refreshSeconds. */
function usePluginExplorer(environmentId: string): { sections: PluginExplorerSection[]; reload(): void } {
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
  return { sections, reload: load }
}

const matches = (item: PluginExplorerItem, q: string): boolean =>
  !q || [item.label, item.detail, item.badge].some((x) => x?.toLowerCase().includes(q)) || (item.items ?? []).some((c) => matches(c, q))

/**
 * As seções que os plugins põem no Explorador (contributes.pages[].explorer), ao lado de Conectores e Fluxos: a do
 * VVBuilder traz a esteira e os projetos. Cada item abre a página do plugin como módulo, já no item (vvpost.onRoute);
 * o conector da página fica na seção, para abrir no Catálogo.
 */
export function PluginSections(props: { environmentId: string; filter: string }) {
  const { sections, reload } = usePluginExplorer(props.environmentId)
  const ctx = useContextMenu()
  const notify = useToast()
  // O botão do item (action): roda no processo do plugin; a resposta pode pedir que o app traga uma branch.
  const runAction = (s: PluginExplorerSection, action: NonNullable<PluginExplorerItem['action']>) =>
    void window.vvpost
      .pluginExplorerAction({ pluginId: s.pluginId, pageId: s.pageId, method: action.method, ...(action.params !== undefined && { params: action.params }), ...(props.environmentId && { environmentId: props.environmentId }) })
      .then((r) => {
        if (!r.ok) return notify(r.message, 'danger')
        if (r.value.review) navigate({ module: 'git', reviewId: r.value.review.id })
        reload()
        // O que a pessoa precisa usar depois (a linha do terminal) ou a conversa que a ação abriu vai para o chat do balão,
        // que não some como o aviso.
        if (r.value.chat || r.value.copy) return openPluginChat(s.pluginId, s.pageId, r.value.chat, { notice: noticeOf(r.value, t('{label}: feito.', { label: action.label })) })
        const branch = (r.value.received as { branch?: string } | undefined)?.branch
        notify(r.value.message ?? (branch ? t('A branch {branch} está no repositório. Troque para ela ou faça o push pelo painel Git.', { branch }) : t('{label}: feito.', { label: action.label })), r.value.tone === 'danger' ? 'danger' : 'success')
      })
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
            onOpen={() => (item.action && !item.route ? runAction(s, item.action) : navigate({ module: pluginPanelId(s.pluginId, s.pageId), ...(item.route && { route: item.route }) }))}
            menu={ctx.bind(item.label, () => [
              item.action && { id: 'action', label: item.action.label, icon: <Play size={13} aria-hidden />, run: () => runAction(s, item.action!) },
              { id: 'open', label: t('Abrir em {name}', { name: s.title }), icon: <ExternalLink size={13} aria-hidden />, run: () => navigate({ module: pluginPanelId(s.pluginId, s.pageId), ...(item.route && { route: item.route }) }) }
            ])}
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
                {s.synced && !q && (
                  <Row
                    depth={0}
                    icon={<GitBranch {...icon} className="text-success" />}
                    label={<span className="text-muted">{t('Commits enviados até {head}', { head: s.synced.head.slice(0, 10) })}</span>}
                    title={t('O VVPost mandou sozinho os commits novos do repositório ao {name}.', { name: s.title })}
                    onOpen={() => navigate({ module: 'git' })}
                  />
                )}
                {s.syncError && !q && (
                  <Row
                    depth={0}
                    icon={<AlertTriangle {...icon} className="text-warning" />}
                    label={<span className="text-warning">{t('Os commits não foram enviados')}</span>}
                    title={s.syncError}
                    onOpen={() => navigate({ module: 'git' })}
                  />
                )}
                {rows(s, s.items, 0, key)}
              </div>
            )}
          </div>
        )
      })}
      {ctx.menu}
    </>
  )
}

/** As páginas só leitura dos plugins em Documentos (contributes.pages[].docs), relidas ao voltar à janela. */
export function usePluginDocs(environmentId: string): PluginDocsSection[] {
  const [sections, setSections] = useState<PluginDocsSection[]>([])
  useEffect(() => {
    const load = () =>
      void window.vvpost.pluginDocs(environmentId || undefined).then((r) => {
        if (r.ok) setSections(r.value)
      })
    load()
    const events = ['focus', WORKSPACE_CHANGED, PLUGINS_CHANGED]
    for (const name of events) window.addEventListener(name, load)
    return () => {
      for (const name of events) window.removeEventListener(name, load)
    }
  }, [environmentId])
  return sections
}

export const pluginDocCount = (sections: PluginDocsSection[]) => sections.reduce((n, s) => n + s.pages.length, 0)

/** As linhas das páginas de plugin dentro de Documentos: um grupo por plugin (e por group da página), só leitura. */
export function PluginDocRows(props: { sections: PluginDocsSection[]; filter: string; activeKey: string | null }) {
  const q = props.filter.trim().toLowerCase()
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string) =>
    setClosed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  return (
    <>
      {props.sections.map((s) => {
        const pages = s.pages.filter((p) => !q || p.title.toLowerCase().includes(q) || (p.group ?? '').toLowerCase().includes(q))
        if (!pages.length && !s.error) return null
        const key = `${s.pluginId}/${s.pageId}`
        const groups = [...new Set(pages.map((p) => p.group ?? ''))]
        const open = !!q || !closed.has(key)
        return (
          <div key={key}>
            <Row
              depth={0}
              icon={<FolderLock {...icon} />}
              label={<span>{s.title}</span>}
              title={s.error ?? t('Páginas só leitura de {name}', { name: s.title })}
              expanded={open}
              onToggle={() => toggle(key)}
              onOpen={() => toggle(key)}
            />
            {open && s.error && <Row depth={1} icon={<AlertTriangle {...icon} className="text-danger" />} label={<span className="text-danger">{s.error}</span>} title={s.error} onOpen={() => undefined} />}
            {open &&
              groups.map((g) => (
                <div key={g}>
                  {g && <Row depth={1} icon={<FolderLock {...icon} />} label={<span className="text-muted">{g}</span>} title={g} onOpen={() => undefined} />}
                  {pages
                    .filter((p) => (p.group ?? '') === g)
                    .map((p) => {
                      const ref = { kind: 'plugin-doc' as const, pluginId: s.pluginId, pageId: s.pageId, docId: p.id, title: p.title }
                      return (
                        <Row
                          key={p.id}
                          depth={g ? 2 : 1}
                          icon={<BookOpen {...icon} />}
                          label={p.title}
                          title={t('{title} · só leitura, de {name}', { title: p.title, name: s.title })}
                          active={props.activeKey === docKey(ref)}
                          onOpen={() => openDoc(ref)}
                        />
                      )
                    })}
                </div>
              ))}
          </div>
        )
      })}
    </>
  )
}

/**
 * Os itens dos plugins no menu de contexto do Explorador (contributes.pages[].menu, como o "Pedir ao VVBuilder"): a
 * função devolve as entradas para um alvo, já com o separador; vazia quando nenhum plugin quer aquele tipo.
 */
export function usePluginMenus(environmentId: string): (target: PluginMenuTarget) => ContextMenuEntries {
  const [menus, setMenus] = useState<PluginMenuInfo[]>([])
  const notify = useToast()
  useEffect(() => {
    const load = () => void window.vvpost.pluginMenus().then((r) => r.ok && setMenus(r.value))
    load()
    window.addEventListener(PLUGINS_CHANGED, load)
    return () => window.removeEventListener(PLUGINS_CHANGED, load)
  }, [])
  return (target) => {
    const mine = menus.filter((m) => m.targets.includes(target.kind))
    if (!mine.length) return []
    return [
      separator,
      ...mine.map((m) => ({
        id: `plugin:${m.pluginId}:${m.pageId}`,
        label: m.label,
        icon: <Sparkles size={13} aria-hidden />,
        run: () => {
          void window.vvpost.pluginMenuRun({ pluginId: m.pluginId, pageId: m.pageId, target, ...(environmentId && { environmentId }) }).then((r) => {
            if (!r.ok) return notify(r.message, 'danger')
            if (r.value.review) navigate({ module: 'git', reviewId: r.value.review.id })
            // O pedido sugerido vai à caixa do balão, para a pessoa dizer o que quer antes de mandar (chat.create com o alvo).
            if (r.value.draft !== undefined) return openPluginChat(m.pluginId, m.pageId, undefined, { draft: r.value.draft, target, notice: r.value.message ? noticeOf(r.value) : null })
            if (r.value.chat || r.value.copy) return openPluginChat(m.pluginId, m.pageId, r.value.chat, { notice: noticeOf(r.value, t('{label}: feito.', { label: m.label })) })
            notify(r.value.message ?? t('{label}: feito.', { label: m.label }), r.value.tone === 'danger' ? 'danger' : 'success')
          })
        }
      }))
    ]
  }
}
