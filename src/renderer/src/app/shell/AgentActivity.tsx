import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { IconButton } from '../../design-system'
import { callLine, subscribeAgentCalls, type AgentCall } from '../../lib/mcp-activity'
import { navigate } from '../../lib/navigate'
import { t } from '../../i18n'

/** Quanto a caixa fica depois da última resposta, sem chamada em andamento. */
const LINGER_MS = 10_000
/** Chamadas mostradas na caixa; o painel MCP & IA tem a lista da sessão. */
const SHOWN = 6

/** Uma chamada em duas linhas: o que o agente pediu e o que o VVPost respondeu. */
export function AgentCallLines({ call }: { call: AgentCall }) {
  return (
    <li className="flex flex-col">
      <span className="break-all">→ {callLine(call)}</span>
      {!call.done ? (
        <span className="pl-3 text-muted">{t('… em andamento')}</span>
      ) : call.error ? (
        <span className="pl-3 break-all text-danger">✗ {call.result ?? call.error}</span>
      ) : (
        <span className="pl-3 break-all text-success">✓ {call.result ?? 'ok'}</span>
      )}
    </li>
  )
}

/**
 * Caixa ao vivo com o que o agente está fazendo pelo MCP neste workspace: aparece na primeira chamada
 * (pelo servidor do app ou pelo vvpost-mcp que o cliente iniciou), some um pouco depois da última, e o
 * X esconde até a próxima chamada.
 */
export function AgentActivity() {
  const [calls, setCalls] = useState<readonly AgentCall[]>([])
  const [visible, setVisible] = useState(false)
  const [hover, setHover] = useState(false)
  const [seen, setSeen] = useState(0)

  useEffect(() => subscribeAgentCalls(setCalls), [])

  // Chamada nova (ou resposta nova) desde a última olhada: mostra.
  const signature = calls.reduce((n, c) => n + (c.done ? 2 : 1), 0)
  useEffect(() => {
    if (signature > seen) {
      setSeen(signature)
      setVisible(true)
    }
  }, [signature, seen])

  const running = calls.some((c) => !c.done)
  useEffect(() => {
    if (!visible || running || hover) return
    const timer = setTimeout(() => setVisible(false), LINGER_MS)
    return () => clearTimeout(timer)
  }, [visible, running, hover, signature])

  if (!visible || !calls.length) return null
  const last = calls.slice(-SHOWN)
  const surface = calls.at(-1)?.surface === 'app' ? t('servidor do app') : t('iniciado pelo cliente')
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={t('Atividade do agente pelo MCP')}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      className="fixed right-5 bottom-9 z-50 flex w-[440px] max-w-[calc(100vw-2.5rem)] flex-col gap-1 rounded-lg border border-accent bg-elevated/95 px-3.5 py-2.5 font-mono text-[12px] leading-relaxed text-fg shadow-lg"
    >
      <header className="flex items-center gap-2">
        <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" title={t('Abrir MCP & IA')} onClick={() => navigate({ module: 'mcp' })}>
          {t('Agente · MCP do VVPost')} <span className="text-muted">({surface})</span>
        </button>
        <IconButton label={t('Esconder até a próxima chamada')} className="h-5 w-5" onClick={() => setVisible(false)}>
          <X size={12} aria-hidden />
        </IconButton>
      </header>
      <ul className="flex flex-col gap-0.5">
        {last.map((c) => (
          <AgentCallLines key={c.call} call={c} />
        ))}
      </ul>
    </section>
  )
}
