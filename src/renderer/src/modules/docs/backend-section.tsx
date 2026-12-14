import type { ReactNode } from 'react'

/** Uma seção da aba Backend: título, a linha que explica e as ações à direita. */
export function Section(props: { title: string; description: string; actions?: ReactNode; children: ReactNode; label: string }) {
  return (
    <section aria-label={props.label} className="flex flex-col gap-3">
      <div className="flex items-start gap-3 border-b border-border pb-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="font-medium">{props.title}</h3>
          <p className="text-xs text-muted">{props.description}</p>
        </div>
        {props.actions}
      </div>
      {props.children}
    </section>
  )
}
