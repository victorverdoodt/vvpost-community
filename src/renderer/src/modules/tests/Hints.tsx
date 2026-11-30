import { BookOpen, Lightbulb } from 'lucide-react'
import type { Hint } from '@vvpost/schemas'
import type { HintMatch } from '@shared/ipc'
import { Button, InspectorSection } from '../../design-system'
import { Markdown } from '../../design-system/content/Markdown'
import { openDoc } from '../../app/workspace/docs'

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
    <div role="list" aria-label="Dicas da documentação" className={`flex flex-col gap-1.5 ${className ?? ''}`}>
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
                title={`Abrir ${h.doc}`}
                onClick={() => openDoc({ kind: 'markdown', file: target.file, ...(target.section && { section: target.section }) })}
              >
                Abrir na doc
              </Button>
            </div>
            {h.preview && (
              <div aria-label={`Prévia de ${h.doc}`} className="mt-1 max-h-48 overflow-auto">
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

/** Quando a dica aparece, em palavras: o que o when pede ou, sem ele, um erro citado na tabela. */
export function hintWhen(h: Hint): string {
  const w = h.when
  const parts: string[] = []
  if (w?.node) parts.push(`nó ${w.node}`)
  if (w?.status !== undefined) parts.push(`status ${(Array.isArray(w.status) ? w.status : [w.status]).join(' ou ')}`)
  if (w?.code) parts.push(`erro ${w.code}`)
  if (w?.assertions?.length) parts.push(w.assertions.length === 1 ? '1 asserção' : `${w.assertions.length} asserções`)
  const conditional = w?.status !== undefined || !!w?.code || !!w?.assertions?.length
  if (h.field) parts.push(`o valor de ${h.field} na tabela`)
  else if (!conditional) parts.push(h.row ? `erro na linha ${h.row}` : 'linha da tabela que cita o resultado')
  return `aparece com ${parts.join(', ')}`
}

/**
 * As dicas configuradas (endpoint.hints, flow.hints), antes e depois de rodar: dá para abrir a
 * seção da doc mesmo quando nenhum resultado casou. A que casou vem marcada.
 */
export function ConfiguredHints({ hints, matched }: { hints: readonly (Hint & { from?: string })[]; matched?: readonly HintMatch[] }) {
  if (!hints.length) return null
  const hit = new Set((matched ?? []).map((m) => m.doc))
  return (
    <InspectorSection title="Dicas da documentação" count={hints.length}>
      <ul aria-label="Dicas configuradas" className="flex flex-col gap-1.5 text-xs">
        {hints.map((h, i) => {
          const target = hintTarget(h.doc)
          const label = h.title ?? target.section ?? target.file
          return (
            <li key={`${h.doc}|${i}`} className="flex min-w-0 items-start gap-2">
              <Lightbulb size={13} aria-hidden className={`mt-0.5 shrink-0 ${hit.has(h.doc) ? 'text-accent' : 'text-muted'}`} />
              <div className="min-w-0 flex-1">
                <div className="break-words text-fg">
                  {label}
                  {hit.has(h.doc) && <span className="ml-1.5 text-accent">· casou na execução</span>}
                </div>
                <div className="truncate text-muted" title={`${h.doc} · ${hintWhen(h)}`}>
                  {h.from ? `${h.from} · ` : ''}
                  {hintWhen(h)}
                </div>
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={<BookOpen size={13} aria-hidden />}
                title={`Abrir ${h.doc}`}
                onClick={() => openDoc({ kind: 'markdown', file: target.file, ...(target.section && { section: target.section }) })}
              >
                Abrir na doc
              </Button>
            </li>
          )
        })}
      </ul>
    </InspectorSection>
  )
}
