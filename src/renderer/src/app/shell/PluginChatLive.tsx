import { useEffect, useState } from 'react'
import type { PluginChatLive as Live } from '@shared/ipc'
import { t } from '../../i18n'

/** "há 12 s", "há 3 min": quanto tempo faz a última coisa que o agente fez. */
export function ago(at: string | undefined, now: number): string | null {
  const when = at ? Date.parse(at) : NaN
  if (!Number.isFinite(when)) return null
  const s = Math.max(0, Math.floor((now - when) / 1000))
  if (s < 60) return t('há {n} s', { n: s })
  const min = Math.floor(s / 60)
  return min < 60 ? t('há {n} min', { n: min }) : t('há {n} h', { n: Math.floor(min / 60) })
}

/**
 * O que a conversa está fazendo agora (chat.thread em `live`): uma linha fixa acima das mensagens, com o ponto pulsando,
 * há quanto tempo e os arquivos que o trabalho já mexeu. Some quando o plugin para de mandar (a etapa terminou).
 */
export function PluginChatLive({ live }: { live: Live | undefined }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!live?.at) return
    const id = setInterval(() => setNow(Date.now()), 5_000)
    return () => clearInterval(id)
  }, [live?.at])
  if (!live) return null
  const when = ago(live.at, now)
  const files = live.files ?? []
  return (
    <section aria-label={t('Agora')} aria-live="polite" className="flex shrink-0 flex-col gap-1 rounded border border-info/40 bg-info/5 px-2 py-1.5 text-[12px]">
      <div className="flex items-start gap-1.5">
        <span aria-hidden className="mt-1.5 h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-info motion-reduce:animate-none" />
        <p className="min-w-0 flex-1 break-words text-fg">
          <span className="font-semibold">{t('Agora')}:</span> {live.text}
        </p>
        {when && <span className="shrink-0 text-[11px] text-muted tabular-nums">{when}</span>}
      </div>
      {files.length > 0 && (
        <details className="text-[11px] text-muted">
          <summary className="cursor-pointer select-none">{t('{n} arquivo(s) mexido(s) até aqui', { n: files.length })}</summary>
          <ul className="mt-0.5 flex flex-col gap-0.5 pl-3">
            {files.map((f) => (
              <li key={f} className="truncate font-mono text-fg" title={f}>
                {f}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}
