import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Code2, Play, RefreshCw, Save } from 'lucide-react'
import type { ArtifactView } from '@shared/ipc'
import { Button } from '../../../design-system'
import { appColorScheme, pageTheme } from '../../../design-system/content/app-theme'
import { t } from '../../../i18n'
import { useWorkspace, WORKSPACE_CHANGED } from '../../../panels/useWorkspace'
import { FILES_CHANGED, filesChanged, type DocTab } from '../docs'

function Preview({ view }: { view: ArtifactView }) {
  const frame = useRef<HTMLIFrameElement>(null)
  useLayoutEffect(() => {
    const receive = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.type !== 'vvpost-widget-ready') return
      window.removeEventListener('message', receive)
      frame.current.contentWindow?.postMessage(
        {
          type: 'vvpost-widget-html',
          html: view.html,
          artifact: true,
          data: view.data ?? {},
          theme: pageTheme(),
          colorScheme: appColorScheme(),
        },
        '*',
      )
    }
    window.addEventListener('message', receive)
    return () => window.removeEventListener('message', receive)
  }, [view])
  return (
    <iframe
      title={t('Prévia do artefato')}
      className="min-h-0 w-full flex-1 border-0 bg-panel"
      ref={frame}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      src="./docs-widget.html?artifact"
    />
  )
}
export default function ArtifactTab({ file, tab }: { file: string; tab: DocTab }) {
  const ws = useWorkspace()
  const environmentId = ws.selection.environmentId || undefined
  return <Editor key={JSON.stringify([file, ws.workspace?.dir])} file={file} tab={tab} environmentId={environmentId} />
}
function Editor({ file, tab, environmentId }: { file: string; tab: DocTab; environmentId?: string }) {
  const [view, setView] = useState<ArtifactView>()
  const [code, setCode] = useState('')
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [generation, setGeneration] = useState(0)
  const [loaded, setLoaded] = useState('')
  const [automatic, setAutomatic] = useState(false)
  const [scope, setScope] = useState(environmentId)
  const seq = useRef(0)
  const dirty = !!view && code !== view.html
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const current = useRef(view)
  current.current = view
  useEffect(() => tab.setDirty(dirty), [tab, dirty])
  const request = useCallback(
    async (action: 'read' | 'save' | 'run', text?: string) => {
      const n = ++seq.current
      const existing = current.current
      setBusy(true)
      setError('')
      try {
        const res = await window.vvpost.artifact({
          file,
          environmentId,
          ...(action === 'save' && { save: { text: text!, previous: existing?.html } }),
          ...(action === 'run' && { run: existing!.revision }),
        })
        if (seq.current !== n) return
        if (!res.ok) throw Error(res.message)
        if (action === 'read' && dirtyRef.current && existing) {
          if (existing.html !== res.value.html) throw Error('ARTIFACT_CONFLICT')
          setView(res.value)
        } else {
          setView(res.value)
          setCode(res.value.html)
        }
        setScope(environmentId)
        setGeneration(n)
        setLoaded(action === 'run' ? new Date().toLocaleTimeString() : '')
        if (action === 'save') {
          dirtyRef.current = false
          current.current = res.value
          setEditing(false)
          filesChanged()
        }
      } catch (e) {
        if (seq.current !== n) return
        setAutomatic(false)
        setError(
          String(e).includes('ARTIFACT_LOG_UNAVAILABLE')
            ? t('Conecte o stream no conector deste ambiente e recarregue o painel.')
            : String(e).includes('CONFLICT')
            ? t('O arquivo mudou. Copie suas alterações antes de recarregar.')
            : t('Não foi possível abrir ou atualizar o artefato. Confira o JSON, o ambiente e as permissões das fontes.'),
        )
      } finally {
        if (seq.current === n) setBusy(false)
      }
    },
    [file, environmentId],
  )
  useLayoutEffect(() => {
    setAutomatic(false)
    setLoaded('')
    void request('read')
    const reload = () => {
      setAutomatic(false)
      void request('read')
    }
    window.addEventListener(WORKSPACE_CHANGED, reload)
    window.addEventListener(FILES_CHANGED, reload)
    return () => {
      ++seq.current
      window.removeEventListener(WORKSPACE_CHANGED, reload)
      window.removeEventListener(FILES_CHANGED, reload)
    }
  }, [request])
  useEffect(() => {
    if (!view?.repeatable || !automatic || editing || busy || !tab.active || !loaded) return
    const id = window.setTimeout(() => {
      if (!document.hidden) void request('run')
      else setAutomatic(false)
    }, view.live ? 5000 : 60000)
    return () => clearTimeout(id)
  }, [view?.live, view?.repeatable, automatic, editing, busy, tab.active, request, loaded, generation])
  const canRepeat = view?.repeatable
  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2 text-xs">
        <span className="mr-auto truncate text-muted">
          {file} · {environmentId || t('Sem ambiente')}
        </span>
        {loaded && <span className="text-success">{loaded}</span>}
        {view && (
          <Button
            size="sm"
            disabled={busy}
            icon={<Code2 size={14} />}
            onClick={() => {
              setEditing(!editing)
              setAutomatic(false)
            }}
          >
            {editing ? t('Prévia salva') : t('Código')}
          </Button>
        )}
        {editing && (
          <Button size="sm" icon={<Save size={14} />} disabled={!dirty || busy} onClick={() => void request('save', code)}>
            {t('Salvar')}
          </Button>
        )}
        <Button
          size="sm"
          disabled={busy || (dirty && !error)}
          icon={<RefreshCw size={14} />}
          onClick={() => {
            dirtyRef.current = false
            setAutomatic(false)
            void request('read')
          }}
        >
          {t('Recarregar')}
        </Button>
      </div>
      {error && (
        <div role="alert" className="p-3 text-xs text-danger">
          {error}
        </div>
      )}
      {editing ? (
        <textarea
          className="min-h-0 flex-1 resize-none p-4 font-mono text-sm"
          aria-label={t('Código HTML')}
          spellCheck={false}
          readOnly={busy}
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      ) : (
        view &&
        scope === environmentId && (
          <>
            {view.sources.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface p-3 text-xs">
                <div className="max-h-32 min-w-0 flex-1 overflow-auto">
                  <strong>{t('Fontes do artefato')}</strong>
                  {view.sources.map((s) => (
                    <div key={s} className="break-all font-mono text-muted">
                      {s}
                    </div>
                  ))}
                </div>
                {canRepeat && loaded && (
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={automatic} onChange={(e) => setAutomatic(e.target.checked)} />
                    {view.live ? t('Atualizar a cada 5 segundos') : t('Atualizar a cada minuto')}
                  </label>
                )}
                <Button size="sm" icon={<Play size={14} />} disabled={busy || dirty} onClick={() => void request('run')}>
                  {busy ? t('Carregando…') : t('Autorizar e executar')}
                </Button>
              </div>
            )}
            {!view.sources.length || view.data ? (
              <Preview key={generation} view={view} />
            ) : (
              <div className="m-auto max-w-sm p-5 text-center text-sm text-muted">
                {t(
                  'Confira as fontes e o ambiente acima. A execução pode chamar APIs e enviar dados. O HTML recebe apenas os resultados filtrados.',
                )}
              </div>
            )}
          </>
        )
      )}
    </div>
  )
}
