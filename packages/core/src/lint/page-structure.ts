// Sem node:*: o lint e quem mais quiser ler a página do mesmo jeito.
import { pageHeader } from '../docs/page-header'
import { splitDirectiveOptions } from '../docs/directive-options'
import { canonicalDirective } from '../docs/syntax-aliases'
import { resolveDocType, type PluginDocType } from '../docs/doc-types'

/**
 * A página como as regras do time leem (`given` sobre `$.docs[*]`): o cabeçalho, as seções, as citações ({{> ...}}) e os
 * números com unidade escritos à mão. Com isso o ruleset confere a forma de um documento (seção obrigatória, status
 * permitido, número técnico só por {{> value}}) sem função em JavaScript.
 */
export interface LintPageSection {
  /** O título sem o `{#id}`. */
  title: string
  /** A âncora `{#id}` do título, quando tem. */
  id?: string
  level: number
  line: number
  /** O texto da seção até o próximo título do mesmo nível ou de nível acima (as subseções entram). */
  text: string
}

export interface LintPageCitation {
  /** A diretiva com o nome de hoje (value, figura, endpoint...). */
  directive: string
  /** O que ela cita (o primeiro argumento, sem as opções de ocultar). */
  arg: string
  line: number
  /** A seção em que está (o título), quando tem. */
  section?: string
}

export interface LintPageNumber {
  /** O número lido (1.234,5 e 1234.5 viram 1234.5). */
  value: number
  unit: string
  /** Como está escrito: "775 mm". */
  text: string
  line: number
  section?: string
}

export interface LintPageStructure {
  /** Os campos do cabeçalho com a chave normalizada (tipo → type...). Sem cabeçalho, vazio. */
  header: Record<string, string>
  /** O `type:` do cabeçalho em minúsculas, como escrito. */
  type?: string
  /** O tipo de plugin resolvido (`<plugin>/<id>`), quando o `type:` é de um plugin ligado. */
  docType?: string
  sections: LintPageSection[]
  citations: LintPageCitation[]
  numbers: LintPageNumber[]
}

/**
 * As unidades que o lint reconhece num número escrito à mão, da mais longa para a mais curta (o "mm" antes do "m").
 * Só as que não se confundem com texto: nada de "l", "t" ou "K" soltos.
 */
const UNITS = [
  'km/h', 'm/s', 'N·m', 'N.m', 'kWh', 'mAh', 'mbar', 'kPa', 'MPa', 'GPa', 'kHz', 'MHz', 'GHz', 'rpm', 'fps', 'psi',
  'mm²', 'cm²', 'm²', 'mm³', 'cm³', 'm³', 'µm', 'μm', 'mm', 'cm', 'km', 'mg', 'kg', 'kN', 'Nm', 'kJ', 'kW', 'Wh',
  'mA', 'kV', 'mL', 'ml', 'ms', 'min', 'bar', 'Pa', 'Hz', 'dB', '°C', 'ºC', '°F', 'KB', 'MB', 'GB', 'TB', 'px',
  'in', 'ft', 'lb', 'oz', 'g', 'N', 'J', 'W', 'V', 'A', 'Ω', 'm', 's', 'h', 'L', '%', '°'
]
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
/** Número (com milhar e decimal em pt-BR ou em inglês) seguido da unidade, sem letra colada dos dois lados. */
const NUMBER = new RegExp(
  `(?<![\\p{L}\\p{N}_.,/-])(\\d{1,3}(?:[.\\u00a0 ]\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?)[\\u00a0 ]?(${UNITS.map(escape).join('|')})(?![\\p{L}\\p{N}_²³/])`,
  'gu'
)
const DIRECTIVE = /\{\{>\s*([a-z0-9]+)\b\s*([^}]*)\}\}/g
const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/
const ANCHOR = /\s*\{#([\w-]+)\}\s*$/
const MAX_NUMBERS = 2000

/** Lê "1.234,5", "1 234" e "1234.5" como número. */
function parseNumber(raw: string): number {
  const s = raw.replace(/[\u00a0 ]/g, '')
  if (s.includes(',')) return Number(s.replace(/\./g, '').replace(',', '.'))
  // "1.234" com grupos de 3 é milhar; "1.5" é decimal.
  if (/^\d{1,3}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ''))
  return Number(s)
}

/** O que sobra da linha para procurar número: sem código entre crases, diretivas, links e tags HTML. */
function plainLine(line: string): string {
  const blank = (m: string) => ' '.repeat(m.length)
  return line
    .replace(/`[^`]*`/g, blank)
    .replace(/\{\{[^}]*\}\}/g, blank)
    .replace(/\]\([^)]*\)/g, blank)
    .replace(/<[^>]+>/g, blank)
    .replace(/\bhttps?:\/\/\S+/g, blank)
}

export function pageStructure(text: string, types?: readonly PluginDocType[]): LintPageStructure {
  const header = pageHeader(text)
  const lines = text.split('\n')
  const sections: LintPageSection[] = []
  const citations: LintPageCitation[] = []
  const numbers: LintPageNumber[] = []
  const open: { section: LintPageSection; start: number }[] = []
  const close = (level: number, end: number) => {
    while (open.length && open.at(-1)!.section.level >= level) {
      const o = open.pop()!
      o.section.text = lines.slice(o.start, end).join('\n').trim()
    }
  }
  let fence: string | null = null
  let current: string | undefined
  for (let i = header ? header.end : 0; i < lines.length; i++) {
    const line = lines[i]!
    const fenceMark = /^\s*(```+|~~~+)/.exec(line)?.[1]
    if (fence) {
      if (fenceMark && fenceMark[0] === fence[0] && fenceMark.length >= fence.length && !line.trim().slice(fenceMark.length).trim()) fence = null
      continue
    }
    if (fenceMark) {
      fence = fenceMark
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      const level = h[1]!.length
      close(level, i)
      const id = ANCHOR.exec(h[2]!)?.[1]
      const section: LintPageSection = { title: h[2]!.replace(ANCHOR, '').trim(), ...(id && { id }), level, line: i + 1, text: '' }
      sections.push(section)
      open.push({ section, start: i + 1 })
      current = section.title
      continue
    }
    for (const m of line.matchAll(DIRECTIVE)) {
      const canonical = canonicalDirective(m[1]!, m[2]!)
      citations.push({ directive: canonical.kind, arg: splitDirectiveOptions(canonical.arg).arg.trim(), line: i + 1, ...(current !== undefined && { section: current }) })
    }
    if (numbers.length >= MAX_NUMBERS) continue
    for (const m of plainLine(line).matchAll(NUMBER)) {
      const value = parseNumber(m[1]!)
      if (!Number.isFinite(value)) continue
      numbers.push({ value, unit: m[2]!, text: m[0]!, line: i + 1, ...(current !== undefined && { section: current }) })
    }
  }
  close(0, lines.length)
  const type = header?.fields['type']?.trim().toLowerCase() || undefined
  const resolved = type ? resolveDocType(type, types).type : undefined
  return {
    header: header ? { ...header.fields } : {},
    ...(type && { type }),
    ...(resolved && { docType: `${resolved.pluginId}/${resolved.id}` }),
    sections,
    citations,
    numbers
  }
}
