import { BookOpen, Lightbulb } from 'lucide-react'
import type { HintMatch } from '@shared/ipc'
import { Button } from '../../design-system'
import { Markdown } from '../../design-system/content/Markdown'
import { openDoc } from '../../app/workspace/docs'
import { t } from '../../i18n'

/** A seção da dica no formato do openDoc: arquivo e, com #, a seção. */
export function hintTarget(doc: string): { file: string; section?: string } {
  const hash = doc.indexOf('#')
  return hash < 0 ? { file: doc } : { file: doc.slice(0, hash), section: doc.slice(hash + 1) }
}

/**
 * Dicas vivas de um resultado (endpoint.hints e flow.hints): o título, a prévia da seção da
 * documentação (numa tabela, o cabeçalho e a linha que casou) e o botão que abre o .md na seção.
 */
export function HintList({ hints, className }: { hints?: readonly HintMatch[]; className?: string }) {
  if (!hints?.length) return null
  return (
    <div role="list" aria-label={t('Dicas da documentação')} className={`flex flex-col gap-1.5 ${className ?? ''}`}>
      {hints.map((h) => {
        const target = hintTarget(h.doc)
        return (
          <div role="listitem" key={`${h.doc}|${h.row ?? ''}`} className="rounded border border-accent/40 bg-accent/5 p-2 text-xs">
            <div className="flex min-w-0 items-start gap-2">
              <Lightbulb size={13} aria-hidden className="mt-0.5 shrink-0 text-accent" />
              <span className="min-w-0 flex-1 break-words font-medium text-fg">
                {h.title}
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon={<BookOpen size={13} aria-hidden />}
                title={t('Abrir {doc}', { doc: h.doc })}
                onClick={() => openDoc({ kind: 'markdown', file: target.file, ...(target.section && { section: target.section }) })}
              >
                {t('Abrir na doc')}
              </Button>
            </div>
            {h.preview && (
              <div aria-label={t('Prévia de {doc}', { doc: h.doc })} className="mt-1 max-h-48 overflow-auto">
                <Markdown source={h.preview} className="text-xs" />
              </div>
            )}
            <div className="mt-1 truncate font-mono text-muted" title={h.doc}>
              {h.doc}
            </div>
          </div>
        )
      })}
    </div>
  )
}
