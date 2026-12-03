import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowDown, ArrowUp, Copy, PanelRight, Search, ShieldCheck } from 'lucide-react'
import { cx } from '../cx'
import { IconButton } from '../primitives/Button'
import { t } from '../../i18n'

/**
 * Grade de resultados de uma consulta de banco, como a do DBeaver: número da linha, tipo da coluna no
 * cabeçalho, ordenar pelo clique no cabeçalho, largura arrastável, filtro em todas as colunas, NULL
 * distinto do texto vazio, setas e Ctrl+C na célula, cópia da linha e da grade (TSV cola na planilha)
 * e o painel do valor inteiro. Só desenha as linhas à vista: 5000 linhas não travam a interface.
 */

export interface GridField {
  name: string
  /** Tipo do banco (int4, text, timestamptz...). */
  type?: string
}

type Row = Record<string, unknown>
type Sort = { col: number; dir: 'asc' | 'desc' } | null

const ROW_HEIGHT = 24
const OVERSCAN = 12
const NUMBER_COLUMN = 48
const MIN_WIDTH = 48
const NUMERIC = /^(int[248]?|float[48]|numeric|decimal|money|oid|serial\d*|bigint|smallint|integer|real|double)/i

/** Texto da célula como a grade mostra e copia: NULL é null, objeto vira JSON. */
export function cellText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function compare(a: unknown, b: unknown): number {
  // NULL no fim, como no banco (NULLS LAST no ASC).
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : 1
  if (b === null || b === undefined) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  const na = Number(a)
  const nb = Number(b)
  if (typeof a === 'string' && typeof b === 'string' && a.trim() && b.trim() && Number.isFinite(na) && Number.isFinite(nb)) return na - nb
  return cellText(a).localeCompare(cellText(b), undefined, { numeric: true })
}

/** TSV (cola numa planilha) com o cabeçalho. */
export function toTsv(fields: readonly GridField[], rows: readonly Row[]): string {
  const clean = (s: string) => s.replace(/[\t\r\n]+/g, ' ')
  return [fields.map((f) => clean(f.name)).join('\t'), ...rows.map((r) => fields.map((f) => clean(cellText(r[f.name]))).join('\t'))].join('\n')
}

const initialWidth = (f: GridField, rows: readonly Row[]) => {
  const sample = rows.slice(0, 50).reduce((max, r) => Math.max(max, cellText(r[f.name]).length), 0)
  // O cabeçalho mostra o nome, o tipo e a seta da ordem; a célula, até 48 caracteres da amostra.
  const header = f.name.length * 7.5 + (f.type?.length ?? 0) * 6 + 44
  return Math.round(Math.max(80, Math.min(360, Math.max(header, Math.min(sample, 48) * 7.5 + 20))))
}

export function ResultGrid(props: {
  fields: readonly GridField[]
  rows: readonly Row[]
  /** Colunas que saíram mascaradas (dado pessoal). */
  masked?: readonly string[]
  ariaLabel: string
  onCopy?: (what: string) => void
}) {
  const { fields } = props
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<Sort>(null)
  const [widths, setWidths] = useState<number[]>(() => fields.map((f) => initialWidth(f, props.rows)))
  const [cell, setCell] = useState<{ row: number; col: number } | null>(null)
  const [panel, setPanel] = useState(false)
  const [scroll, setScroll] = useState({ top: 0, height: 400 })
  const box = useRef<HTMLDivElement>(null)

  // Resultado novo (outra consulta): larguras, ordem e seleção recomeçam.
  useEffect(() => {
    setWidths(fields.map((f) => initialWidth(f, props.rows)))
    setSort(null)
    setCell(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const measure = () => setScroll((s) => ({ ...s, height: el.clientHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const view = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const rows = props.rows.map((row, index) => ({ row, index }))
    const kept = q ? rows.filter(({ row }) => fields.some((f) => cellText(row[f.name]).toLowerCase().includes(q))) : rows
    if (!sort) return kept
    const name = fields[sort.col]?.name ?? ''
    const sign = sort.dir === 'asc' ? 1 : -1
    return [...kept].sort((a, b) => compare(a.row[name], b.row[name]) * sign || a.index - b.index)
  }, [props.rows, fields, filter, sort])

  const first = Math.max(0, Math.floor(scroll.top / ROW_HEIGHT) - OVERSCAN)
  const last = Math.min(view.length, Math.ceil((scroll.top + scroll.height) / ROW_HEIGHT) + OVERSCAN)
  const selected = cell && view[cell.row] ? { ...cell, value: view[cell.row]!.row[fields[cell.col]?.name ?? ''] } : null
  const masked = new Set(props.masked ?? [])

  const copy = (text: string, what: string) => void navigator.clipboard.writeText(text).then(() => props.onCopy?.(what))
  const copyRow = (r: number) => view[r] && copy(JSON.stringify(view[r]!.row, null, 2), t('Linha copiada como JSON'))

  const toggleSort = (col: number) =>
    setSort((s) => (!s || s.col !== col ? { col, dir: 'asc' } : s.dir === 'asc' ? { col, dir: 'desc' } : null))

  const resize = (col: number) => (e: PointerEvent<HTMLSpanElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const start = e.clientX
    const from = widths[col] ?? 120
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const move = (ev: globalThis.PointerEvent) => setWidths((w) => w.map((x, i) => (i === col ? Math.max(MIN_WIDTH, from + ev.clientX - start) : x)))
    const up = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }

  /** Leva a célula para dentro da área visível depois de andar pelas setas. */
  const reveal = (row: number) => {
    const el = box.current
    if (!el) return
    const top = row * ROW_HEIGHT
    const header = ROW_HEIGHT + 4
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW_HEIGHT > el.scrollTop + el.clientHeight - header) el.scrollTop = top + ROW_HEIGHT - el.clientHeight + header
  }

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!view.length || !fields.length) return
    const at = cell ?? { row: 0, col: 0 }
    const page = Math.max(1, Math.floor(scroll.height / ROW_HEIGHT) - 1)
    const moves: Record<string, [number, number]> = {
      ArrowDown: [1, 0],
      ArrowUp: [-1, 0],
      ArrowRight: [0, 1],
      ArrowLeft: [0, -1],
      PageDown: [page, 0],
      PageUp: [-page, 0]
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selected) {
      e.preventDefault()
      return e.shiftKey ? copyRow(selected.row) : copy(cellText(selected.value), t('Valor copiado'))
    }
    if (e.key === 'Enter' && selected) {
      e.preventDefault()
      return setPanel(true)
    }
    const step = moves[e.key] ?? (e.key === 'Home' ? [-at.row, -at.col] : e.key === 'End' ? [view.length, 0] : null)
    if (!step) return
    e.preventDefault()
    const next = { row: Math.max(0, Math.min(view.length - 1, at.row + step[0])), col: Math.max(0, Math.min(fields.length - 1, at.col + step[1])) }
    setCell(next)
    reveal(next.row)
  }

  const total = NUMBER_COLUMN + widths.reduce((a, b) => a + b, 0)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2 text-xs">
        <label className="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-surface px-2 text-muted focus-within:border-accent sm:max-w-72">
          <Search size={12} aria-hidden />
          <input
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setCell(null)
            }}
            onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
            placeholder={t('Filtrar as linhas')}
            aria-label={t('Filtrar as linhas do resultado')}
            className="min-w-0 flex-1 bg-transparent outline-none"
          />
        </label>
        <span className="flex-1 text-faint tabular-nums" aria-live="polite">
          {filter.trim() ? t('{shown} de {total}', { shown: view.length, total: props.rows.length }) : ''}
        </span>
        <IconButton label={t('Copiar a grade (TSV, cola na planilha)')} onClick={() => copy(toTsv(fields, view.map((v) => v.row)), t('Grade copiada'))}>
          <Copy size={14} aria-hidden />
        </IconButton>
        <IconButton label={t('Painel do valor')} aria-pressed={panel} onClick={() => setPanel((v) => !v)}>
          <PanelRight size={14} aria-hidden />
        </IconButton>
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          ref={box}
          tabIndex={0}
          role="grid"
          aria-label={props.ariaLabel}
          aria-rowcount={view.length + 1}
          aria-colcount={fields.length + 1}
          onKeyDown={onKey}
          onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })}
          className="min-h-0 min-w-0 flex-1 overflow-auto font-mono text-xs outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          <table className="border-separate border-spacing-0" style={{ tableLayout: 'fixed', width: total }}>
            <colgroup>
              <col style={{ width: NUMBER_COLUMN }} />
              {fields.map((f, i) => (
                <col key={f.name + i} style={{ width: widths[i] }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-[1] bg-panel text-left">
              <tr role="row" aria-rowindex={1}>
                <th role="columnheader" className="border-r border-b border-border px-2 text-right font-normal text-faint">
                  #
                </th>
                {fields.map((f, i) => (
                  <th
                    key={f.name + i}
                    role="columnheader"
                    aria-sort={sort?.col === i ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="relative border-r border-b border-border p-0 font-normal"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(i)}
                      title={t('{name} ({type}): ordenar', { name: f.name, type: f.type ?? '?' })}
                      className="flex h-7 w-full min-w-0 items-center gap-1 px-2 text-left hover:bg-elevated"
                    >
                      {masked.has(f.name) && <ShieldCheck size={12} className="shrink-0 text-info" aria-label={t('mascarada')} />}
                      <span className="truncate font-medium text-fg">{f.name}</span>
                      {f.type && <span className="shrink-0 text-[10px] text-faint">{f.type}</span>}
                      {sort?.col === i && (sort.dir === 'asc' ? <ArrowUp size={11} aria-hidden /> : <ArrowDown size={11} aria-hidden />)}
                    </button>
                    <span
                      aria-hidden
                      onPointerDown={resize(i)}
                      onDoubleClick={() => setWidths((w) => w.map((x, j) => (j === i ? initialWidth(f, props.rows) : x)))}
                      className="absolute top-0 right-0 h-full w-1.5 cursor-col-resize hover:bg-accent/40"
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {first > 0 && (
                <tr aria-hidden style={{ height: first * ROW_HEIGHT }}>
                  <td colSpan={fields.length + 1} />
                </tr>
              )}
              {view.slice(first, last).map(({ row, index }, k) => {
                const r = first + k
                return (
                  <tr key={index} role="row" aria-rowindex={r + 2} style={{ height: ROW_HEIGHT }} className="hover:bg-elevated/50">
                    <td
                      role="rowheader"
                      onDoubleClick={() => copyRow(r)}
                      title={t('Duplo clique copia a linha')}
                      className="border-r border-b border-border-subtle px-2 text-right text-faint tabular-nums select-none"
                    >
                      {r + 1}
                    </td>
                    {fields.map((f, c) => {
                      const value = row[f.name]
                      const isSel = cell?.row === r && cell.col === c
                      const isNull = value === null || value === undefined
                      return (
                        <td
                          key={f.name + c}
                          role="gridcell"
                          aria-selected={isSel}
                          onClick={() => setCell({ row: r, col: c })}
                          onDoubleClick={() => setPanel(true)}
                          className={cx(
                            'truncate border-r border-b border-border-subtle px-2',
                            (typeof value === 'number' || NUMERIC.test(f.type ?? '')) && 'text-right tabular-nums',
                            isSel && 'bg-accent/15 outline outline-1 -outline-offset-1 outline-accent'
                          )}
                        >
                          {isNull ? <span className="text-faint italic">NULL</span> : cellText(value)}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
              {last < view.length && (
                <tr aria-hidden style={{ height: (view.length - last) * ROW_HEIGHT }}>
                  <td colSpan={fields.length + 1} />
                </tr>
              )}
            </tbody>
          </table>
          {!view.length && <p className="px-3 py-4 font-sans text-muted">{props.rows.length ? t('Nenhuma linha bate com o filtro.') : t('A consulta não devolveu linhas.')}</p>}
        </div>
        {panel && (
          <aside aria-label={t('Valor da célula')} className="flex w-72 shrink-0 flex-col border-l border-border bg-panel">
            <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-2 text-xs">
              <span className="min-w-0 flex-1 truncate text-muted">
                {selected ? `${fields[selected.col]?.name} · ${t('linha {n}', { n: (view[selected.row]?.index ?? 0) + 1 })}` : t('Escolha uma célula')}
              </span>
              {selected && (
                <IconButton label={t('Copiar o valor')} onClick={() => copy(cellText(selected.value), t('Valor copiado'))}>
                  <Copy size={14} aria-hidden />
                </IconButton>
              )}
            </div>
            <pre className="min-h-0 flex-1 overflow-auto p-2 font-mono text-xs break-all whitespace-pre-wrap">
              {!selected ? '' : selected.value === null || selected.value === undefined ? <span className="text-faint italic">NULL</span> : typeof selected.value === 'object' ? JSON.stringify(selected.value, null, 2) : String(selected.value)}
            </pre>
          </aside>
        )}
      </div>
    </div>
  )
}
