import { Fragment, useMemo, type ReactNode } from 'react'
import type { FileDiff } from '@shared/ipc'
import { jsonSideBySide, type DiffCell, type DiffRow } from '@shared/json-diff'
import { t } from '../../i18n'

const tone: Record<'removed' | 'added' | 'none', string> = {
  removed: 'bg-danger/15 text-danger',
  added: 'bg-success/15 text-success',
  none: ''
}

/** O lado de uma linha do diff: base (esquerda) ou o novo (direita). */
export type DiffSide = 'base' | 'head'

/**
 * Diff JSON lado a lado: HEAD à esquerda, o que vai para o commit à direita. Com `onLine`, o número de cada linha vira um
 * botão (anotar a linha), e `after` põe o que for daquela linha logo abaixo dela (as notas da revisão).
 */
export function DiffView({
  diff,
  labels,
  onLine,
  after
}: {
  diff: FileDiff
  labels?: [string, string]
  onLine?: (side: DiffSide, cell: DiffCell) => void
  after?: (row: DiffRow) => ReactNode
}) {
  const rows = useMemo(() => (diff.tooLarge ? [] : jsonSideBySide(diff.before, diff.after)), [diff])

  if (diff.tooLarge) {
    return <div className="p-4 text-sm text-muted">{t('Arquivo grande ou binário: sem diff visual.')}</div>
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto font-mono text-xs" aria-label={t('Diff de {path}', { path: diff.path })}>
      <div className="sticky top-0 grid grid-cols-2 border-b border-border bg-panel text-muted">
        <div className="px-3 py-1.5">{labels?.[0] ?? (diff.before === null ? t('Arquivo novo') : 'HEAD')}</div>
        <div className="border-l border-border px-3 py-1.5">{labels?.[1] ?? (diff.after === null ? t('Apagado') : t('Para o commit'))}</div>
      </div>
      <table className="w-full table-fixed border-collapse">
        <colgroup>
          <col className="w-10" />
          <col />
          <col className="w-10" />
          <col />
        </colgroup>
        <tbody>
          {rows.map((row, i) => {
            const extra = after?.(row)
            return (
              <Fragment key={i}>
                <Row row={row} onLine={onLine} />
                {extra ? (
                  <tr>
                    <td colSpan={4} className="border-y border-border bg-panel px-3 py-1.5 font-sans">
                      {extra}
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Row({ row, onLine }: { row: DiffRow; onLine?: (side: DiffSide, cell: DiffCell) => void }) {
  if (row.kind === 'gap') {
    return (
      <tr>
        <td colSpan={4} className="bg-border/30 px-3 py-0.5 text-center text-muted">
          {t('⋯ {hidden} linha(s) iguais', { hidden: row.hidden })}
        </td>
      </tr>
    )
  }
  const changed = row.kind !== 'same'
  return (
    <tr data-kind={row.kind}>
      <Cell cell={row.left} tone={changed && row.left ? 'removed' : 'none'} onLine={onLine && ((c) => onLine('base', c))} />
      <Cell cell={row.right} tone={changed && row.right ? 'added' : 'none'} border onLine={onLine && ((c) => onLine('head', c))} />
    </tr>
  )
}

function Cell({ cell, tone: tn, border, onLine }: { cell?: DiffCell; tone: keyof typeof tone; border?: boolean; onLine?: (cell: DiffCell) => void }) {
  return (
    <>
      <td
        className={`select-none px-2 text-right align-top text-muted/70 ${border ? 'border-l border-border' : ''} ${cell ? tone[tn] : 'bg-border/20'}`}
      >
        {cell && onLine ? (
          <button
            type="button"
            className="w-full text-right hover:text-accent hover:underline"
            title={t('Anotar a linha {line}', { line: cell.line })}
            aria-label={t('Anotar a linha {line}', { line: cell.line })}
            onClick={() => onLine(cell)}
          >
            {cell.line}
          </button>
        ) : (
          cell?.line
        )}
      </td>
      <td className={`px-2 align-top break-all whitespace-pre-wrap ${cell ? tone[tn] : 'bg-border/20'}`}>
        {cell?.text}
      </td>
    </>
  )
}
