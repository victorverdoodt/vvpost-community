import { lazy, Suspense } from 'react'
import { Shapes } from 'lucide-react'
import { EmptyState } from '../../../../design-system'
import { diagramKind } from '../blocks'
import { t } from '../../../../i18n'

// O canvas (React Flow) só carrega quando a vista Visual abre.
const FlowchartCanvas = lazy(() => import('./FlowchartCanvas'))
const SequenceBoard = lazy(() => import('./SequenceBoard'))

/** Tipos de diagrama que a vista Visual edita; os outros seguem pelo código e pela prévia. */
export const visualKind = (code: string): 'flowchart' | 'sequence' | 'state' | 'architecture' | null => {
  const kind = diagramKind(code)
  return kind === 'flowchart' || kind === 'state' || kind === 'architecture' ? kind : kind === 'sequencediagram' ? 'sequence' : null
}

/** Vista Visual do editor de diagramas: o mesmo código, editado arrastando e soltando. */
export function VisualPane(props: { code: string; onChange(code: string): void; onReveal(text: string): void}) {
  const kind = visualKind(props.code)
  if (!kind)
    return (
      <EmptyState
        icon={<Shapes size={20} aria-hidden />}
        title={t('O modo visual edita fluxogramas e diagramas de sequência, de estados e de arquitetura')}
        description={t('Este tipo de diagrama segue pelo código e pela prévia. Comece de um modelo de fluxograma, de sequência, de estados ou de arquitetura (architecture-beta) para arrastar e soltar.')}
      />
    )
  return (
    <Suspense fallback={<p className="p-3 text-xs text-muted">{t('Abrindo o editor visual…')}</p>}>
      {kind !== 'sequence' ? (
        <FlowchartCanvas kind={kind} code={props.code} onChange={props.onChange} onReveal={props.onReveal} />
      ) : (
        <SequenceBoard code={props.code} onChange={props.onChange} onReveal={props.onReveal} />
      )}
    </Suspense>
  )
}
