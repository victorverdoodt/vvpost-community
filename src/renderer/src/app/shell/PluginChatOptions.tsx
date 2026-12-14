import type { PluginChatOption } from '@shared/ipc'
import { visibleChoices } from './plugin-chat-options'

export { optionValues } from './plugin-chat-options'

/** Os seletores acima da caixa, como o de modelo do Claude Code; um seletor com uma escolha só fica travado nela. */
export function PluginChatOptions(props: { options: readonly PluginChatOption[] | undefined; values: Record<string, string>; disabled?: boolean; onChange(id: string, value: string): void }) {
  if (!props.options?.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1">
      {props.options.map((o) => {
        const shown = visibleChoices(o, props.values)
        return (
          <select
            key={o.id}
            aria-label={o.label}
            title={o.label}
            value={props.values[o.id] ?? ''}
            disabled={props.disabled || shown.length < 2}
            onChange={(e) => props.onChange(o.id, e.target.value)}
            className="h-6 max-w-[12rem] rounded border border-border bg-surface px-1 text-[11.5px] text-fg disabled:text-muted"
          >
            {shown.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        )
      })}
    </div>
  )
}
