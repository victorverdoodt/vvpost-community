import { useEffect, useState } from 'react'
import type { LogView } from '@shared/live-logs'
import { t } from '../../i18n'

export function CorrelatedLogs({ workspace, environmentId, ids }: { workspace: string; environmentId: string; ids: string[] }) {
  const [view, setView] = useState<LogView>()
  const [failed, setFailed] = useState(false)
  const key = JSON.stringify(ids)
  useEffect(() => {
    let done = false,
      timer = 0
    setView(undefined)
    setFailed(false)
    async function read() {
      try {
        if (!document.hidden) {
          const result = await window.vvpost.logControl({ op: 'correlate', workspace, environmentId, ids: JSON.parse(key) })
          if (done) return
          if (!result.ok) {
            setFailed(true)
            return
          }
          setView(result.value)
        }
        if (!done) timer = window.setTimeout(read, 2500)
      } catch {
        if (!done) setFailed(true)
      }
    }
    void read()
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [key, workspace, environmentId])
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3 text-xs">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-muted">
        <strong>{environmentId || t('Sem ambiente')}</strong>
        {ids.map((id) => (
          <code className="break-all rounded bg-elevated px-2 py-1" key={id}>
            {id}
          </code>
        ))}
        {view && <span>{t('{shown} de {total} eventos filtrados', { shown: view.rows.length, total: view.matching })}</span>}
      </div>
      {failed ? (
        <p>{t('Falha ao ler o stream.')}</p>
      ) : view && !view.rows.length ? (
        <p className="text-muted">
          {t('Nenhum evento correspondente. Conecte o stream deste ambiente antes de enviar a requisição.')}
        </p>
      ) : (
        view?.rows.map((row, i) => (
          <div key={i} className="flex flex-wrap gap-2 border-b border-border py-2 font-mono">
            <time className="text-faint">{new Date(row.at).toLocaleTimeString()}</time>
            <span className="text-accent">
              {row.source} {row.service}
            </span>
            <span className={row.level === 'error' ? 'text-danger' : 'text-muted'}>{row.level}</span>
            <span className="min-w-40 flex-1 break-words whitespace-pre-wrap">{row.message}</span>
          </div>
        ))
      )}
    </div>
  )
}
