import { useEffect, useState, type ReactNode } from 'react'
import type { PluginPageEntry } from '@shared/ipc'
import { controlClass } from '../../design-system'
import { useWorkspace } from '../../panels/useWorkspace'
import { t } from '../../i18n'
import { PluginPageFrame } from './PluginPageFrame'

/** O seletor de ambiente das páginas de plugin: o conector da página responde no ambiente escolhido aqui. */
export function EnvironmentSelect() {
  const ws = useWorkspace()
  const environments = ws.workspace?.environments ?? []
  return (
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
  )
}

/**
 * Uma página de plugin aberta: lê o HTML, avisa quando o workspace não tem o conector dela e monta o iframe isolado
 * (PluginPageFrame) no ambiente escolhido. `route` é o item do Explorador que a pessoa clicou (n muda a cada clique).
 */
export function PluginPageView(props: { page: PluginPageEntry; route?: { path: string; n: number } | null; header?: ReactNode }) {
  const { page } = props
  const ws = useWorkspace()
  // Com a versão na chave, a página aberta lê o HTML novo e remonta quando o plugin é atualizado.
  const key = `${page.pluginId}/${page.id}@${page.pluginVersion ?? ''}`
  const [doc, setDoc] = useState<{ key: string; page: PluginPageEntry; html: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void window.vvpost.pluginPageDocument(page.pluginId, page.id).then((r) => {
      if (!live) return
      if (!r.ok) {
        setDoc(null)
        return setError(r.message)
      }
      setError(null)
      setDoc({ key, ...r.value })
    })
    return () => {
      live = false
    }
    // Recarrega só ao trocar de página ou de versão do plugin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return (
    <>
      {props.header}
      {error && (
        <p role="alert" className="border-b border-border-subtle px-3 py-2 text-xs text-danger">
          {error}
        </p>
      )}
      {page.connector && ws.workspace && !ws.workspace.connectors.some((c) => c.id === page.connector) && (
        <p role="alert" className="border-b border-border-subtle px-3 py-2 text-xs text-danger">
          {t('O workspace não tem o conector {connector}, com que esta página fala. Importe a API dele (Importar e exportar) ou abra o workspace certo.', { connector: page.connector })}
        </p>
      )}
      {doc && doc.key === key && <PluginPageFrame key={doc.key} page={doc.page} html={doc.html} environmentId={ws.selection.environmentId || null} route={props.route ?? null} />}
    </>
  )
}
