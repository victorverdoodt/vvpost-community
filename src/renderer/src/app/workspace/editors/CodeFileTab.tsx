import { lazy, useEffect, useState } from 'react'
import { FileCode, Puzzle } from 'lucide-react'
import type { PluginPageEntry } from '@shared/ipc'
import { Button, EmptyState } from '../../../design-system'
import { usePluginPages } from '../../../panels/plugin-panels'
import { useWorkspace } from '../../../panels/useWorkspace'
import type { DocTab } from '../docs'
import { editorFor } from './plugin-editor'
import { t } from '../../../i18n'

const FileTab = lazy(() => import('./FileTab'))
const PluginPageFrame = lazy(() => import('../../../modules/plugin-pages/PluginPageFrame').then((m) => ({ default: m.PluginPageFrame })))

/**
 * A aba de um arquivo do código: o editor da página de plugin que declara a extensão (contributes.pages[].editor) ou, sem
 * ele ou quando a pessoa pede, o editor de texto. A página lê e grava só este arquivo (vvpost.file).
 */
export default function CodeFileTab(props: { file: string; tab: DocTab }) {
  const pages = usePluginPages()
  const editor = editorFor(pages, props.file)
  const [asText, setAsText] = useState(false)
  if (!editor || asText) {
    return (
      <div className="flex h-full flex-col">
        {editor && (
          <Bar>
            <Button size="sm" variant="ghost" icon={<Puzzle size={12} />} onClick={() => setAsText(false)}>
              {t('Abrir em {title}', { title: editor.title })}
            </Button>
          </Bar>
        )}
        <div className="min-h-0 flex-1">
          <FileTab file={props.file} tab={props.tab} />
        </div>
      </div>
    )
  }
  return <PluginFile page={editor} file={props.file} onText={() => setAsText(true)} />
}

function Bar(props: { children: React.ReactNode }) {
  return <div className="flex shrink-0 items-center justify-end gap-1.5 border-b border-border px-3 py-1 text-xs text-muted">{props.children}</div>
}

function PluginFile(props: { page: PluginPageEntry; file: string; onText(): void }) {
  const ws = useWorkspace()
  const [html, setHtml] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { pluginId, id } = props.page
  useEffect(() => {
    let alive = true
    void window.vvpost.pluginPageDocument(pluginId, id).then((r) => {
      if (!alive) return
      if (r.ok) setHtml(r.value.html)
      else setError(r.message)
    })
    return () => {
      alive = false
    }
  }, [pluginId, id])
  return (
    <div className="flex h-full flex-col">
      <Bar>
        <span className="mr-auto">{t('Aberto em {title} ({plugin})', { title: props.page.title, plugin: props.page.pluginName })}</span>
        <Button size="sm" variant="ghost" icon={<FileCode size={12} />} onClick={props.onText}>
          {t('Abrir como texto')}
        </Button>
      </Bar>
      <div className="min-h-0 flex-1">
        {error ? (
          <EmptyState title={props.page.title} description={error} />
        ) : html === null ? (
          <p className="p-4 text-sm text-muted">{t('Carregando…')}</p>
        ) : (
          <PluginPageFrame page={props.page} html={html} environmentId={ws.selection.environmentId || null} file={props.file} />
        )}
      </div>
    </div>
  )
}
