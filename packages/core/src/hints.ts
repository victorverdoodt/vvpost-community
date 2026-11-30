import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve } from 'node:path'
import type { Assertion, Hint } from '@vvpost/schemas'
import { evaluateAssertion, type AssertionSubject } from './scenarios/assert'
import type { HintMatch } from './types'

export type { HintMatch }

// Dicas vivas (endpoint.hints e flow.hints): o texto mora numa seção da documentação, e o
// resultado que casa mostra a dica com a prévia da seção. Numa seção com tabela, a linha certa é
// achada sozinha: a que tem uma célula igual ao status, ao código do erro ou a um valor da resposta.

/** O que a dica confere: o status e a resposta (quando houve) e o código do erro (quando houve). */
export interface HintSubject {
  status?: number
  code?: string
  response?: AssertionSubject
}

/** As seções da documentação que as dicas citam, lidas antes da execução (doc → seção). */
export type HintDocs = ReadonlyMap<string, HintSection | null>

export interface HintSection {
  /** O título da seção, sem o {#id}. */
  title: string
  text: string
  /** As tabelas da seção: o cabeçalho (linha e separador) e as linhas, com as células já limpas. */
  tables: { head: string[]; rows: { line: string; cells: string[] }[] }[]
}

const PREVIEW_CHARS = 1500
const MAX_VALUES = 200

/** Lê as seções citadas pelas dicas, dentro do workspace. Seção ou arquivo que não existe vira null. */
export async function loadHintDocs(dir: string, hints: readonly Hint[]): Promise<HintDocs> {
  const out = new Map<string, HintSection | null>()
  const docs = [...new Set(hints.map((h) => h.doc))]
  if (!docs.length) return out
  const { extractSection } = await import('./docs/compose')
  await Promise.all(
    docs.map(async (doc) => {
      const hash = doc.indexOf('#')
      const file = hash < 0 ? doc : doc.slice(0, hash)
      const section = hash < 0 ? '' : doc.slice(hash + 1)
      const path = resolve(dir, file)
      const rel = relative(dir, path)
      if (rel.startsWith('..') || isAbsolute(rel)) return void out.set(doc, null)
      const markdown = await readFile(path, 'utf8').catch(() => null)
      const text = markdown === null ? null : section ? extractSection(markdown, section) : markdown
      out.set(doc, text === null ? null : parseSection(text))
    })
  )
  return out
}

function parseSection(text: string): HintSection {
  const lines = text.split('\n')
  const heading = /^#{1,6}\s+(.*?)\s*(\{#[^}]*\})?\s*#*\s*$/.exec(lines[0] ?? '')
  const tables: HintSection['tables'] = []
  for (let i = 0; i < lines.length; i++) {
    if (!isRow(lines[i]!) || !isSeparator(lines[i + 1] ?? '')) continue
    const table = { head: [lines[i]!, lines[i + 1]!], rows: [] as { line: string; cells: string[] }[] }
    let j = i + 2
    for (; j < lines.length && isRow(lines[j]!); j++) table.rows.push({ line: lines[j]!, cells: cells(lines[j]!) })
    tables.push(table)
    i = j
  }
  return { title: heading?.[1] ?? '', text, tables }
}

const isRow = (line: string) => line.trim().startsWith('|') || /\S\s*\|\s*\S/.test(line)
const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)
// Texto da célula sem a crase e a ênfase (**x**, __x__, *x*, _x_); o _ de dentro (SALDO_INSUFICIENTE) fica.
const clean = (cell: string) =>
  cell
    .replace(/`/g, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/\*(\S(?:.*?\S)?)\*/g, '$1')
    .replace(/(^|[^\w])_(\S(?:.*?\S)?)_(?![\w])/g, '$1$2')
    .trim()

// As células na posição das colunas (vazia fica ""), para casar com o cabeçalho.
function cells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(clean)
}

/** Nome de coluna ou de campo para comparar: minúsculas, sem acento e sem separador (statusCode = Status code). */
const norm = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

/** Valor que a célula cita: igual ao valor, ou começando por ele e um separador ("8 - Saldo", "422 Unprocessable"). */
function cites(cell: string, value: string): boolean {
  const c = cell.toLowerCase()
  if (c === value) return true
  return c.startsWith(value) && /^[\s\-–—:(·.,/]/.test(c.slice(value.length))
}

/** Colunas que nomeiam o status HTTP e o código do erro. */
const HTTP_COLUMNS = new Set(['status', 'http', 'httpstatus', 'statushttp', 'codigohttp', 'httpcode'])
const CODE_COLUMNS = new Set(['codigo', 'code', 'erro', 'error', 'errorcode', 'codigodeerro', 'codigoerro'])

/** Os valores do resultado: o status, o código do erro e os campos do corpo, cada um com o nome do campo. */
function resultValues(subject: HintSubject): { key: string; value: string }[] {
  const out: { key: string; value: string }[] = []
  if (subject.status !== undefined) out.push({ key: '#http', value: String(subject.status) })
  if (subject.code) out.push({ key: '#code', value: subject.code.toLowerCase() })
  const walk = (value: unknown, key: string, depth: number) => {
    if (out.length >= MAX_VALUES) return
    if (typeof value === 'string') {
      if (value.length > 0 && value.length <= 120) out.push({ key, value: value.toLowerCase() })
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      out.push({ key, value: String(value) })
    } else if (Array.isArray(value) && depth < 4) {
      for (const v of value) walk(v, key, depth + 1)
    } else if (value && typeof value === 'object' && depth < 4) {
      for (const [k, v] of Object.entries(value)) walk(v, norm(k), depth + 1)
    }
  }
  walk(subject.response?.body, '', 0)
  return out
}

/** A coluna fala do valor: o cabeçalho nomeia o campo (statusCode, "Status interno"), o status HTTP ou o código do erro. */
function keyed(header: string, key: string): boolean {
  if (!header || !key) return false
  if (key === '#http') return HTTP_COLUMNS.has(header)
  if (key === '#code') return CODE_COLUMNS.has(header)
  if (header === key) return true
  const [short, long] = header.length <= key.length ? [header, key] : [key, header]
  return short.length >= 4 && (long.startsWith(short) || long.endsWith(short))
}

/**
 * A linha da tabela que o resultado cita. Uma célula vale 3 quando a coluna dela nomeia o campo
 * (cabeçalho statusCode e body.statusCode = 8; Status e o HTTP 422) e 1 quando só o valor bate.
 * Fica a linha de mais pontos. Num sucesso, só vale a linha citada por uma coluna com nome.
 */
function pickRow(
  section: HintSection,
  subject: HintSubject,
  fixed?: string,
  only?: { key: string; value: string }
): { head: string[]; line: string; cells: string[]; keyed: boolean } | undefined {
  const values = fixed ? [{ key: '', value: fixed.toLowerCase() }] : only ? [only] : resultValues(subject)
  let best: { head: string[]; line: string; cells: string[]; score: number; keyed: boolean } | undefined
  for (const t of section.tables) {
    const headers = cells(t.head[0]!).map(norm)
    for (const r of t.rows) {
      let score = 0
      let named = false
      r.cells.forEach((cell, i) => {
        if (!cell) return
        const hits = values.filter((v) => cites(cell, v.value))
        if (!hits.length) return
        const isKeyed = hits.some((v) => keyed(headers[i] ?? '', v.key))
        named ||= isKeyed
        score += isKeyed ? 3 : 1
      })
      if (score > 0 && (!best || score > best.score)) best = { head: t.head, line: r.line, cells: r.cells.filter(Boolean), score, keyed: named || !!fixed || !!only }
    }
  }
  return best
}

/** O valor (em texto) de body.a.b[0].c na resposta, ou undefined quando o campo não existe ou não é simples. */
function fieldValue(subject: HintSubject, path: string): { key: string; value: string } | undefined {
  let value: unknown = subject.response?.body
  for (const part of path.replace(/^body\.?/, '').match(/[^.[\]]+/g) ?? []) {
    if (value === null || typeof value !== 'object') return undefined
    value = (value as Record<string, unknown>)[part]
  }
  if (typeof value === 'string') return value ? { key: norm(fieldLabel(path)), value: value.toLowerCase() } : undefined
  if (typeof value === 'number' || typeof value === 'boolean') return { key: norm(fieldLabel(path)), value: String(value) }
  return undefined
}

/** O nome do campo no título da dica: o último trecho do caminho (body.solicitacao.statusCode → statusCode). */
const fieldLabel = (path: string) => (path.match(/[^.[\]]+/g) ?? [path]).at(-1)!

/** O resultado é um erro (status 4xx/5xx ou código de erro). */
const isFailure = (s: HintSubject) => (s.status !== undefined && s.status >= 400) || s.code !== undefined

function whenHolds(h: Hint, subject: HintSubject): boolean {
  const w = h.when
  if (!w) return false
  if (w.status === undefined && w.code === undefined && !w.assertions?.length) return false
  if (w.status !== undefined) {
    const wanted = Array.isArray(w.status) ? w.status : [w.status]
    if (subject.status === undefined || !wanted.includes(subject.status)) return false
  }
  if (w.code !== undefined && subject.code !== w.code) return false
  if (w.assertions?.length) {
    const response = subject.response
    if (!response || !w.assertions.every((a: Assertion) => evaluateAssertion(a, response).passed)) return false
  }
  return true
}

const cut = (text: string) => (text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text)

/**
 * As dicas que casam com o resultado, com a prévia. Com when, ele decide; sem when (ou só com
 * when.node), a dica vale quando uma linha da tabela da seção cita o resultado: num erro, por
 * qualquer célula; num sucesso, por uma coluna que nomeia o campo (Status, statusCode). A prévia é a linha da
 * tabela (com o cabeçalho) ou, sem tabela que case, a seção inteira (cortada).
 */
export function matchHints(hints: readonly Hint[] | undefined, subject: HintSubject, docs?: HintDocs): HintMatch[] {
  const out: HintMatch[] = []
  for (const h of hints ?? []) {
    const section = docs?.get(h.doc) ?? null
    const conditional = !!h.when && (h.when.status !== undefined || h.when.code !== undefined || !!h.when.assertions?.length)
    // field: o valor daquele campo do corpo é o que a tabela procura, com sucesso ou erro.
    const field = h.field ? fieldValue(subject, h.field) : undefined
    if (h.field && field === undefined) continue
    const row = section ? pickRow(section, subject, h.row, field) : undefined
    if (field && !row && !conditional) continue
    // Sem when: num erro, qualquer linha citada; num sucesso, só a citada por uma coluna com nome (status interno no corpo).
    if (conditional ? !whenHolds(h, subject) : !(row && (row.keyed || isFailure(subject)))) continue
    const label = field ? `${fieldLabel(h.field!)}: ` : ''
    const title = h.title ?? (row ? `${label}${row.cells.join(' · ')}` : section?.title || h.doc)
    const preview = row ? [...row.head, row.line].join('\n') : section ? cut(section.text) : undefined
    if (out.some((m) => m.doc === h.doc && m.title === title)) continue
    out.push({ title, doc: h.doc, ...(row && { row: row.cells.join(' · ') }), ...(preview !== undefined && { preview }) })
  }
  return out
}

/** A saída de um nó de requisição de um fluxo como resposta, para as asserções e a tabela da dica. */
export function outputSubject(output: { data: unknown; status?: number; headers?: Record<string, string>; durationMs?: number } | undefined): AssertionSubject | undefined {
  if (!output || output.status === undefined) return undefined
  return {
    status: output.status,
    responseTimeMs: output.durationMs ?? 0,
    headers: Object.entries(output.headers ?? {}).map(([name, value]) => ({ name, value })),
    body: output.data,
    bodyIsJson: typeof output.data !== 'string',
    truncated: false
  }
}
