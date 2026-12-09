import type { ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cx, type useContextMenu } from '../../design-system'
import { t } from '../../i18n'

/** Uma linha da árvore: o recuo diz a profundidade; o chevron, quando há filhos. */
export function Row(props: {
  depth: number
  icon: ReactNode
  label: ReactNode
  title?: string
  active?: boolean
  expanded?: boolean
  onToggle?: () => void
  onOpen: () => void
  /** Menu de contexto (botão direito, Shift+F10 ou a tecla de menu na linha focada). */
  menu?: ReturnType<ReturnType<typeof useContextMenu>['bind']>
}) {
  return (
    <div
      {...props.menu}
      role="treeitem"
      aria-level={props.depth + 1}
      aria-selected={props.active ?? false}
      {...(props.expanded !== undefined && { 'aria-expanded': props.expanded })}
      className={cx(
        'group flex h-7 items-center gap-1 rounded-[var(--radius-control)] pr-1 text-xs',
        props.active ? 'bg-accent/15 text-fg' : 'text-muted hover:bg-border/50 hover:text-fg'
      )}
      style={{ paddingLeft: 4 + props.depth * 12 }}
    >
      {props.onToggle ? (
        <button type="button" tabIndex={-1} aria-label={props.expanded ? t('Recolher') : t('Expandir')} onClick={props.onToggle} className="flex h-5 w-4 shrink-0 items-center justify-center text-faint hover:text-fg">
          {props.expanded ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
        </button>
      ) : (
        <span className="w-4 shrink-0" />
      )}
      <button
        type="button"
        onClick={props.onOpen}
        onKeyDown={(e) => {
          if (!props.onToggle) return
          if ((e.key === 'ArrowRight' && !props.expanded) || (e.key === 'ArrowLeft' && props.expanded)) {
            e.preventDefault()
            props.onToggle()
          }
        }}
        title={props.title}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span className="shrink-0">{props.icon}</span>
        <span className="min-w-0 flex-1 truncate">{props.label}</span>
      </button>
    </div>
  )
}

