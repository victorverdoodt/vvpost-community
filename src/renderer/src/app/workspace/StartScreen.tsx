import { History } from 'lucide-react'
import { Button, cx, formatShortcut, Shortcut } from '../../design-system'
import { useWorkspace } from '../../panels/useWorkspace'
import { showNewItemStep } from './NewItem'
import { createDirect, isStep, needsWorkspace, NEW_ITEM_OPTIONS } from './new-items'
import { t } from '../../i18n'

/**
 * A área de trabalho sem nenhuma aba aberta: os atalhos do modal Novo, no meio da tela. O que
 * pede um nome ou um conector abre o modal já no passo do tipo.
 */
export function StartScreen(props: { onNewRequest: () => void; onReopen?: () => void }) {
  const ws = useWorkspace()
  const noWorkspace = !ws.workspace
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-8" data-start-screen>
      <div className="flex w-[min(40rem,100%)] flex-col gap-4">
        <div className="space-y-1 text-center">
          <h2 className="text-sm font-semibold text-fg">{t('Nada aberto')}</h2>
          <p className="text-xs text-muted">{t('Crie algo novo ou abra um item pelo explorador.')}</p>
        </div>
        <div role="list" aria-label={t('O que criar')} className="grid gap-1 sm:grid-cols-2">
          {NEW_ITEM_OPTIONS.map((o) => {
            const disabled = noWorkspace && needsWorkspace(o.kind)
            return (
              <div role="listitem" key={o.kind} className="flex">
                <button
                  type="button"
                  data-new-item={o.kind}
                  disabled={disabled}
                  title={disabled ? t('Abra um workspace antes') : undefined}
                  onClick={() => (isStep(o.kind) ? showNewItemStep(o.kind) : createDirect(o.kind, props.onNewRequest))}
                  className={cx(
                    'flex flex-1 items-start gap-2.5 rounded-[var(--radius-control)] border border-transparent p-2.5 text-left text-xs',
                    'hover:border-border hover:bg-elevated focus-visible:border-accent focus-visible:outline-none disabled:opacity-40'
                  )}
                >
                  <span className="mt-0.5 shrink-0 text-accent">{o.icon}</span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-center gap-2 text-[13px] font-medium text-fg">
                      {o.label}
                      {o.hint && <span className="text-[11px] font-normal text-faint">{formatShortcut(o.hint)}</span>}
                    </span>
                    <span className="text-muted">{o.description}</span>
                  </span>
                </button>
              </div>
            )
          })}
        </div>
        {props.onReopen && (
          <div className="flex justify-center">
            <Button size="sm" variant="ghost" icon={<History size={14} aria-hidden />} onClick={props.onReopen}>
              {t('Reabrir aba fechada')} <span className="text-faint">{formatShortcut(Shortcut.reopenTab)}</span>
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
