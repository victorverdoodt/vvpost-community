import { ChevronLeft, ChevronRight } from 'lucide-react'
import { formatShortcut } from '../../../design-system'

/**
 * Setinha na borda direita de um painel do editor de diagramas (paleta, código): aberto, a seta
 * fica sobre a borda e recolhe o painel; recolhido, sobra uma faixa fina com a seta para abrir.
 */
export function PanelEdge(props: { open: boolean; hide: string; show: string; shortcut: string; keys: string; onToggle(): void }) {
  const label = props.open ? props.hide : props.show
  const common = {
    type: 'button' as const,
    'aria-label': label,
    'aria-expanded': props.open,
    'aria-keyshortcuts': props.keys,
    title: `${label} (${formatShortcut(props.shortcut)})`,
    onClick: props.onToggle
  }
  if (props.open)
    return (
      <button
        {...common}
        className="absolute top-1/2 right-0 z-10 flex h-8 w-3.5 before:absolute before:inset-y-0 before:-inset-x-1.5 before:content-[''] translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-elevated text-muted shadow-sm hover:bg-border hover:text-fg"
      >
        <ChevronLeft size={10} aria-hidden />
      </button>
    )
  return (
    <button {...common} className="flex min-h-0 items-center justify-center border-r border-border text-muted hover:bg-border/50 hover:text-fg">
      <ChevronRight size={12} aria-hidden />
    </button>
  )
}
