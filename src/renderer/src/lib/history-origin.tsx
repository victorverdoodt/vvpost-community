import { useEffect, useState } from 'react'
import { ExternalLink, MessageSquare, Workflow } from 'lucide-react'
import type { HistoryOrigin, HistoryOriginInfo } from '@shared/ipc'
import { Badge } from '../design-system'
import { navigate } from './navigate'
import { openPluginChat } from '../app/shell/PluginChatPanel'
import { PLUGINS_CHANGED, pluginPanelId } from '../panels/plugin-panels'
import { t } from '../i18n'

/**
 * As origens de plugin do Histórico (contributes.pages[].history), como o VVBuilder: o filtro, o selo de cada execução
 * e o link que leva de volta à conversa no chat do balão ou à página do plugin.
 */
export function useHistoryOrigins(): HistoryOriginInfo[] {
  const [origins, setOrigins] = useState<HistoryOriginInfo[]>([])
  useEffect(() => {
    const load = () => void window.vvpost.listHistoryOrigins().then(setOrigins, () => setOrigins([]))
    load()
    window.addEventListener(PLUGINS_CHANGED, load)
    return () => window.removeEventListener(PLUGINS_CHANGED, load)
  }, [])
  return origins
}

/** "Rodado pelo VVBuilder, job #12". */
export const originSentence = (o: Pick<HistoryOrigin, 'label' | 'ref'>) => t('Rodado pelo {label}, {ref}', { label: o.label, ref: o.ref.label })

export function OriginBadge({ origin }: { origin: HistoryOrigin }) {
  return (
    <Badge tone="cyan" title={originSentence(origin) + (origin.ref.detail ? ` · ${origin.ref.detail}` : '')}>
      <Workflow size={11} aria-hidden /> {origin.label}
    </Badge>
  )
}

/** Abre a origem: a conversa no chat do balão (ref.chat) ou a página do plugin na rota (ref.route). */
export function openOrigin(o: { pluginId: string; pageId: string; chat?: string; route?: string }): void {
  if (o.chat) openPluginChat(o.pluginId, o.pageId, o.chat)
  else navigate({ module: pluginPanelId(o.pluginId, o.pageId), ...(o.route && { route: o.route }) })
}

/** Os botões que levam à origem: o chat (com a conversa) e a página (com a rota), o que o plugin deu. */
export function OriginLinks({ origin, className }: { origin: { pluginId: string; pageId: string; label: string; chat?: string; route?: string }; className?: string }) {
  if (!origin.chat && !origin.route) return null
  return (
    <span className={className ?? 'inline-flex flex-wrap gap-2'}>
      {origin.chat && (
        <button type="button" className="inline-flex items-center gap-1 text-cyan hover:underline" onClick={() => openPluginChat(origin.pluginId, origin.pageId, origin.chat)}>
          <MessageSquare size={12} aria-hidden /> {t('Abrir no chat do {label}', { label: origin.label })}
        </button>
      )}
      {origin.route && (
        <button
          type="button"
          className="inline-flex items-center gap-1 text-cyan hover:underline"
          onClick={() => navigate({ module: pluginPanelId(origin.pluginId, origin.pageId), route: origin.route! })}
        >
          <ExternalLink size={12} aria-hidden /> {t('Abrir no {label}', { label: origin.label })}
        </button>
      )}
    </span>
  )
}
