import { dashboardHtml } from './log-dashboard'
import { filesChanged, openDoc } from '../docs'
import { usePromptDialog } from '../../../design-system'
import { useEffect, useState, useRef } from 'react'
import { Pause, Play, Trash2, Radio } from 'lucide-react'
import type { LogEndpoint, LogView } from '@shared/live-logs'
import { useWorkspace } from '../../../panels/useWorkspace'
import { Button } from '../../../design-system'
import { t } from '../../../i18n'

type Props = { connectorId: string; endpointId: LogEndpoint; active: boolean }
export default function LogTab(props: Props) {
  const ws = useWorkspace()
  const workspace = ws.workspace?.dir ?? ''
  const environmentId = ws.selection.environmentId || undefined
  return (
    <Stream
      key={JSON.stringify([workspace, environmentId, props.connectorId, props.endpointId])}
      {...props}
      workspace={workspace}
      environmentId={environmentId}
    />
  )
}
const field = 'h-7 min-w-0 rounded border border-border bg-panel px-2 text-xs text-fg'
function Stream({
  connectorId,
  endpointId,
  active,
  workspace,
  environmentId,
}: Props & { workspace: string; environmentId?: string }) {
  const dialog = usePromptDialog()
  async function dashboard() {
    const name = await dialog.prompt({
      title: t('Criar painel'),
      label: t('Identificador'),
      initial: ('logs-' + connectorId.replace(/^logs\./, ''))
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
        .slice(0, 80),
      message: t('O painel salva a referência ao stream. Os eventos ficam na memória.'),
      confirmLabel: t('Criar'),
      validate: (v) => (/^[a-z0-9][a-z0-9_-]{0,79}$/.test(v) ? undefined : t('Identificador inválido')),
    })
    if (!name) return
    const file = 'docs/artifacts/' + name + '.html'
    const saved = await window.vvpost.artifact({ file, save: { text: dashboardHtml(connectorId, endpointId) } })
    if (!saved.ok) {
      setError(saved.message)
      return
    }
    filesChanged()
    openDoc({ kind: 'artifact', file })
  }
  const [id, setId] = useState('')
  const [text, setText] = useState('')
  const [service, setService] = useState('')
  const [traceId, setTrace] = useState('')
  const [level, setLevel] = useState('')
  const [minutes, setMinutes] = useState(0)
  const [paused, pause] = useState(false)
  const [error, setError] = useState('')
  const [view, setView] = useState<LogView>()
  const [busy, setBusy] = useState(false)
  const current = useRef('')
  const stop = () => {
    const old = current.current
    current.current = ''
    if (old) void window.vvpost.logControl({ id: old, op: 'stop' })
  }
  useEffect(() => () => stop(), [])
  async function connect() {
    stop()
    setView(undefined)
    setId('')
    setError('')
    pause(false)
    setBusy(true)
    const next = 'logs-' + crypto.randomUUID()
    current.current = next
    try {
      const result = await window.vvpost.logControl({
        id: next,
        op: 'start',
        workspace,
        connectorId,
        endpointId,
        ...(environmentId && { environmentId }),
      })
      if (current.current !== next) {
        if (result.ok) void window.vvpost.logControl({ op: 'stop', id: next })
        return
      }
      if (result.ok) {
        setId(next)
        setView(result.value)
      } else setError(result.message)
    } catch {
      setError(t('Falha ao abrir o stream. Confira o conector e o ambiente.'))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (!active || !id || paused || busy) return
    let done = false,
      timer = 0
    async function read() {
      try {
        const reply = await window.vvpost.logControl({ id, op: 'read', filter: { text, level, service, traceId, minutes } })
        if (done || current.current !== id) return
        if (!reply.ok) {
          setError(reply.message)
          setId('')
          setView(undefined)
          return
        }
        setView(reply.value)
        timer = window.setTimeout(read, 1000)
      } catch {
        if (!done) setError(t('Falha ao ler o stream.'))
      }
    }
    timer = window.setTimeout(read, 120)
    return () => {
      done = true
      clearTimeout(timer)
    }
  }, [id, active, text, level, service, traceId, minutes, paused, busy])
  async function change(op: 'share' | 'clear') {
    setBusy(true)
    try {
      const result = await window.vvpost.logControl(op === 'share' ? { op, id, enabled: !view?.shared } : { op, id })
      if (result.ok && current.current === id)
        setView((old) => (op === 'clear' ? result.value : old && { ...old, shared: result.value.shared }))
      if (!result.ok) setError(result.message)
    } finally {
      setBusy(false)
    }
  }
  const status = view?.status
  const label =
    status === 'open'
      ? t('Conectado')
      : status === 'connecting'
        ? t('Conectando…')
        : status === 'error'
          ? t('Falha ao abrir o stream. Confira o conector e o ambiente.')
          : t('Desconectado')
  const filter = (value: string, set: (v: string) => void, title: string) => (
    <input
      className={field + ' w-36 grow'}
      type="search"
      aria-label={title}
      placeholder={title}
      value={value}
      onChange={(e) => {
        pause(false)
        set(e.target.value)
      }}
    />
  )
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 bg-panel p-3 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <Radio size={16} className={status === 'open' ? 'text-success' : 'text-muted'} />
        {dialog.element}
        <strong>{connectorId}</strong>
        <Button size="sm" onClick={() => openDoc({ kind: 'endpoint', connectorId, endpointId })}>
          {t('Editar endpoint')}
        </Button>
        <span className="text-muted">
          {environmentId || t('Sem ambiente')} · {endpointId === 'logs-sse' ? 'SSE' : 'WebSocket'}
        </span>
        <span className={'mr-auto ' + (status === 'error' ? 'text-danger' : 'text-muted')}>{label}</span>
        {id && (
          <>
            <Button size="sm" onClick={() => void dashboard()}>
              {t('Criar painel')}
            </Button>
            <Button size="sm" icon={paused ? <Play size={13} /> : <Pause size={13} />} onClick={() => pause(!paused)}>
              {paused ? t('Retomar tela') : t('Pausar tela')}
            </Button>
            <Button size="sm" disabled={busy} icon={<Trash2 size={13} />} onClick={() => void change('clear')}>
              {t('Limpar')}
            </Button>
          </>
        )}
        <Button
          size="sm"
          disabled={busy || !workspace}
          onClick={() => {
            if (id) {
              stop()
              setId('')
              setView(undefined)
              pause(false)
            } else void connect()
          }}
        >
          {id ? t('Desconectar e limpar') : t('Conectar')}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {filter(text, setText, t('Filtrar mensagens'))}
        {filter(service, setService, t('Serviço exato'))}
        {filter(traceId, setTrace, t('Trace ID'))}
        <select
          aria-label={t('Nível')}
          value={level}
          onChange={(e) => {
            pause(false)
            setLevel(e.target.value)
          }}
          className={field}
        >
          <option value="">{t('Todos os níveis')}</option>
          {['error', 'warn', 'info', 'debug', 'unknown'].map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <select
          aria-label={t('Janela de tempo')}
          value={minutes}
          onChange={(e) => {
            pause(false)
            setMinutes(Number(e.target.value))
          }}
          className={field}
        >
          <option value={0}>{t('Todo o buffer')}</option>
          {[5, 15, 60].map((n) => (
            <option key={n} value={n}>
              {t('{n} min', { n })}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {view && (
        <div className="flex flex-wrap items-center gap-3 text-muted">
          <span>{t('{shown} de {total} eventos filtrados', { shown: view.rows.length, total: view.matching })}</span>
          <button
            type="button"
            className="text-danger"
            onClick={() => {
              pause(false)
              setLevel('error')
            }}
          >
            {t('{n} erros no buffer', { n: view.errors })}
          </button>
          <span>{t('{n} descartados', { n: view.discarded })}</span>
          <label className="ml-auto flex items-center gap-2">
            <input type="checkbox" checked={view.shared} disabled={busy} onChange={() => void change('share')} />
            {t('Compartilhar todo o buffer com agentes MCP')}
          </label>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto rounded border border-border bg-surface">
        {!view?.rows.length ? (
          <div className="mx-auto max-w-md p-8 text-center text-muted">
            {id
              ? t('Nenhum evento para estes filtros.')
              : t('Conecte para acompanhar os logs. Até 1500 eventos em memória. O acesso por MCP começa desligado.')}
          </div>
        ) : (
          view.rows.map((r) => (
            <div
              key={r.seq}
              className="flex flex-wrap items-baseline gap-x-3 border-b border-border px-3 py-1.5 font-mono text-xs"
            >
              <time className="text-faint" title={r.at}>
                {new Date(r.at).toLocaleTimeString()}
              </time>
              <span className={r.level === 'error' ? 'text-danger' : r.level === 'warn' ? 'text-warning' : 'text-muted'}>
                {r.level}
              </span>
              {r.service && (
                <button
                  className="break-all text-accent"
                  onClick={() => {
                    pause(false)
                    setService(r.service)
                  }}
                >
                  {r.service}
                </button>
              )}
              <span className="min-w-40 flex-1 whitespace-pre-wrap break-words">{r.message}</span>
              {r.traceId && (
                <button
                  title={r.traceId}
                  className="max-w-40 truncate text-accent"
                  onClick={() => {
                    pause(false)
                    setTrace(r.traceId)
                  }}
                >
                  {r.traceId}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
