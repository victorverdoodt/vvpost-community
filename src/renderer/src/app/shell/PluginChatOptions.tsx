import { t } from '../../i18n'
import type { PluginChatOption } from '@shared/ipc'
import { visibleChoices } from './plugin-chat-options'

export { optionValues } from './plugin-chat-options'

function stages(mode: string) {
  switch (mode) {
    case 'com':
    case 'executar': return [t('Planejar'), t('Implementar'), t('Verificar'), t('Revisar')]
    case 'question': return [t('Ler'), t('Responder')]
    case 'plan': return [t('Analisar'), t('Planejar'), t('Aguardar')]
    case 'review': return [t('Ler mudanças'), t('Conferir'), t('Relatar')]
    case 'docs': return [t('Ler projeto'), 'VVPost', t('Conferir')]
    case 'perguntar': return [t('Pedido'), t('Escolher fluxo')]
    case 'leitura': return [t('Ler'), t('Analisar'), t('Responder')]
    case 'conversar-aprovando': return [t('Propor'), t('Aprovar'), t('Executar')]
    default: return [t('Pedido'), t('Agente'), t('Resposta')]
  }
}

/** Os seletores acima da caixa, como o de modelo do Claude Code; um seletor com uma escolha só fica travado nela. */
function WorkflowOptions(props: { options: readonly PluginChatOption[] | undefined; values: Record<string, string>; disabled?: boolean; onChange(id: string, value: string): void }) {
  if (!props.options?.length) return null
  const active = props.options.filter(o => visibleChoices(o, props.values).length > 0)
  const flow = active.find(o => o.id === 'esteira' || o.id === 'workflow')
  const more = active.filter(o => o !== flow && !['cli', 'model', 'destino'].includes(o.id))
  const select = (o: PluginChatOption) => {
    const choices = visibleChoices(o, props.values)
    return (
      <select key={o.id} aria-label={o.label} title={o.label} value={props.values[o.id] ?? o.value}
        disabled={props.disabled || choices.length < 2} onChange={e => props.onChange(o.id, e.target.value)}
        className="h-7 min-w-0 max-w-full flex-1 rounded-md border border-border bg-panel px-1.5 text-xs text-fg focus:border-accent disabled:text-muted">
        {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    )
  }
  if (!flow) return <div className="flex flex-wrap items-center gap-1">{active.map(select)}</div>
  const mode = props.values[flow.id] ?? flow.value
  const main = active.filter(o => o !== flow && !more.includes(o))
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-surface p-1.5">
        <label className="flex min-w-0 items-center gap-2 text-xs font-medium">{flow.label}{select(flow)}</label>
        <ol aria-label={t('Etapas previstas')} className="flex flex-wrap items-center gap-1 text-[11px] text-muted">
          {stages(mode).map((step,i) => <li key={step} className="flex items-center gap-1">
            {i > 0 && <span aria-hidden className="text-faint">→</span>}
            <span className="rounded-md border border-border bg-panel px-1.5 py-0.5">{step}</span>
          </li>)}
        </ol>
      </div>
      {!!main.length && <div className="flex min-w-0 gap-1">{main.map(select)}</div>}
      {!!more.length && <details className="text-xs text-muted">
        <summary className="cursor-pointer hover:text-fg">{t('Opções do agente')} · {more.map(o => visibleChoices(o,props.values).find(c => c.value === props.values[o.id])?.label).filter(Boolean).join(' · ')}</summary>
        <div className="mt-1 grid gap-1">{more.map(o => <label key={o.id} className="grid grid-cols-[7rem_1fr] items-center gap-2">{o.label}{select(o)}</label>)}</div>
      </details>}
    </div>
  )
}

export function PluginChatOptions(props: { options: readonly PluginChatOption[] | undefined; values: Record<string, string>; disabled?: boolean; onChange(id: string, value: string): void }) {
  if (!props.options?.length) return null
  if (props.options.some(o => o.id === 'workflow')) return <WorkflowOptions {...props} />
  const active = props.options.filter(o => o.id !== 'permissions' && visibleChoices(o, props.values).length > 0)
  const primary = active.filter(o => !['destino', 'subagent'].includes(o.id))
  const extra = active.filter(o => !primary.includes(o))
  const select = (o: PluginChatOption) => {
    const choices = visibleChoices(o, props.values)
    return (
      <select key={o.id} aria-label={o.label} title={[o.label, choices.find(c => c.value === props.values[o.id])?.label].filter(Boolean).join(' · ')} value={props.values[o.id] ?? o.value}
        disabled={props.disabled || choices.length < 2} onChange={e => props.onChange(o.id, e.target.value)}
        className="h-7 min-w-0 max-w-full flex-1 truncate rounded-md border border-transparent bg-panel px-1 text-[11px] font-medium text-fg hover:bg-surface focus:border-accent disabled:text-muted">
        {choices.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1">{primary.map(select)}</div>
      {!!extra.length && <div className="flex min-w-0 items-center gap-1">{extra.map(select)}</div>}
    </div>
  )
}

export function CliPermission(props: Parameters<typeof PluginChatOptions>[0]) {
  const option = props.options?.find(o => o.id === 'permissions')
  if (!option) return null
  const choices = visibleChoices(option, props.values)
  if (!choices.length) return null
  return (
    <select aria-label={option.label} title={option.label} disabled={props.disabled}
      className="h-7 min-w-0 max-w-full rounded-md bg-panel px-1 text-[11px] text-fg hover:bg-surface"
      value={props.values.permissions ?? option.value} onChange={e => props.onChange(option.id, e.target.value)}>
      {choices.map(c => <option key={c.value} value={c.value}>{t('CLI · {mode}', { mode: c.label })}</option>)}
    </select>
  )
}
