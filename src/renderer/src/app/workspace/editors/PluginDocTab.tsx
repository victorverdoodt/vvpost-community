import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import type { PluginDocPage } from '@shared/ipc'
import { EmptyState } from '../../../design-system'
import { Markdown } from '../../../design-system/content/Markdown'
import { useWorkspace } from '../../../panels/useWorkspace'
import { t } from '../../../i18n'

/**
 * Página só leitura de um plugin (contributes.pages[].docs): o texto vem do processo do plugin a cada abertura e passa
 * pelo mesmo leitor das páginas do workspace (sanitizado). Não tem arquivo: não se edita nem se salva.
 */
export default function PluginDocTab(props: { pluginId: string; pageId: string; docId: string; title: string }) {
  const ws = useWorkspace()
  const environmentId = ws.selection.environmentId
  const [page, setPage] = useState<PluginDocPage | null>(null)
  const [source, setSource] = useState('')
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    void window.vvpost.pluginDocs(environmentId || undefined).then((r) => {
      if (!alive) return
      if (!r.ok) return setError(r.message)
      const section = r.value.find((s) => s.pluginId === props.pluginId && s.pageId === props.pageId)
      const found = section?.pages.find((p) => p.id === props.docId) ?? null
      setSource(section?.title ?? props.pluginId)
      setPage(found)
      setError(found ? null : (section?.error ?? t('O plugin não tem mais esta página.')))
    })
    return () => {
      alive = false
    }
  }, [props.pluginId, props.pageId, props.docId, environmentId])
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-4 py-1.5 text-xs text-muted">
        <Lock size={12} aria-hidden />
        {t('Só leitura · vem de {name}', { name: source || props.pluginId })}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-6 py-4">
        {error ? <EmptyState title={props.title} description={error} /> : page ? <Markdown source={page.markdown} /> : <p className="text-sm text-muted">{t('Carregando…')}</p>}
      </div>
    </div>
  )
}
