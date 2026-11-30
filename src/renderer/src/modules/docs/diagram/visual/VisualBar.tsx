import { useEffect, useState, type ReactNode } from 'react'
import { controlClass } from '../../../../design-system'
import { t } from '../../../../i18n'

/** Tipo do arraste de uma forma da barra do visual para o canvas. */
export const SHAPE_MIME = 'application/x-vvpost-mermaid-shape'

/** Barra do editor visual: a paleta de formas sem seleção, o que dá para mudar no item escolhido com ela. */
export function VisualBar({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1 text-xs" aria-label={t('Barra do editor visual')}>
      {children}
    </div>
  )
}

/** Campo que grava ao sair ou com Enter (Esc volta ao valor atual). */
export function InlineText(props: { label: string; value: string; onCommit(value: string): void }) {
  const [text, setText] = useState(props.value)
  useEffect(() => setText(props.value), [props.value])
  const commit = () => text !== props.value && props.onCommit(text)
  return (
    <input
      aria-label={props.label}
      className={`w-48 ${controlClass}`}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') commit()
        if (e.key === 'Escape') setText(props.value)
      }}
    />
  )
}
