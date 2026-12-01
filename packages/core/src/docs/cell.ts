// Referência a uma célula de tabela: {{> cell <arquivo.md>#<seção> <chave> [coluna]}}, também no
// meio da linha (numa célula de outra tabela). Como as dicas (hints.ts), a linha é a que cita a
// chave numa célula ("1042" ou "1042 - Sem saldo"); o texto que volta é o da coluna pedida ou,
// sem coluna, o da coluna logo depois da chave. Puro: quem lê o arquivo é o compose.

/** Um {{> cell ...}} em qualquer lugar da linha. */
export const INLINE_CELL = /\{\{>\s*cell(?:\s+([^}]*?))?\s*\}\}/g

export interface CellRef {
  /** O arquivo (vazio: o próprio documento). */
  file: string
  /** A seção (pelo título ou {#id}); vazia: o arquivo inteiro. */
  section: string
  key: string
  /** O cabeçalho da coluna do texto; vazio: a coluna depois da da chave. */
  column: string
}

export const CELL_USAGE = '{{> cell <arquivo.md>#<seção> <chave> [coluna]}}'

/** O argumento do cell: a referência, a chave (entre aspas quando tem espaço) e a coluna opcional. */
export function parseCellRef(arg: string): CellRef | string {
  const m = /^(\S+)\s+(?:"([^"]+)"|(\S+))(?:\s+(.+))?$/.exec(arg.trim())
  if (!m) return `use ${CELL_USAGE}`
  const ref = m[1]!
  const hash = ref.indexOf('#')
  const file = hash < 0 ? ref : ref.slice(0, hash)
  const section = hash < 0 ? '' : ref.slice(hash + 1).trim()
  if (file && !/\.md$/i.test(file)) return `cell aceita só arquivos .md ("${file}")`
  if (!file && !section) return `use ${CELL_USAGE}`
  return { file, section, key: (m[2] ?? m[3]!).trim(), column: (m[4] ?? '').trim() }
}

const isRow = (line: string) => line.trim().startsWith('|') || /\S\s*\|\s*\S/.test(line)
const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)
const FENCE = /^\s{0,3}(`{3,}|~{3,})/

/** As células cruas da linha (o Markdown de cada uma), respeitando o \| escapado. */
export function rowCells(line: string): string[] {
  const body = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  const out: string[] = []
  let cur = ''
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!
    if (c === '\\' && body[i + 1] === '|') {
      cur += '\\|'
      i++
    } else if (c === '|') {
      out.push(cur.trim())
      cur = ''
    } else cur += c
  }
  out.push(cur.trim())
  return out
}

/** Texto da célula para comparar: sem crase, ênfase e o \ do \|. */
const plain = (cell: string) =>
  cell
    .replace(/`/g, '')
    .replace(/\\\|/g, '|')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/\*(\S(?:.*?\S)?)\*/g, '$1')
    .replace(/(^|[^\w])_(\S(?:.*?\S)?)_(?![\w])/g, '$1$2')
    .trim()
    .toLowerCase()

const norm = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const SEPARATOR = /^[\s\-–—:(·.,/]+/

/** As tabelas do texto (fora de blocos de código): cabeçalho e linhas, com as células cruas. */
function tables(text: string): { head: string[]; rows: string[][] }[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const out: { head: string[]; rows: string[][] }[] = []
  let fence: string | null = null
  for (let i = 0; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]!)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      fence = f[1]!
      continue
    }
    if (!isRow(lines[i]!) || !isSeparator(lines[i + 1] ?? '')) continue
    const table = { head: rowCells(lines[i]!), rows: [] as string[][] }
    let j = i + 2
    for (; j < lines.length && isRow(lines[j]!); j++) table.rows.push(rowCells(lines[j]!))
    out.push(table)
    i = j - 1
  }
  return out
}

/**
 * O texto da célula que a referência cita, ou a mensagem do problema. A linha é a que tem uma
 * célula igual à chave (ou começando por ela e um separador: "1042 - Sem saldo"); a igual ganha.
 */
export function lookupCell(text: string, key: string, column: string): { value: string } | { error: string } {
  const want = key.toLowerCase()
  const found = tables(text)
  if (!found.length) return { error: 'a seção não tem tabela' }
  let best: { table: { head: string[]; rows: string[][] }; row: string[]; col: number; exact: boolean } | undefined
  for (const table of found) {
    for (const row of table.rows) {
      for (let i = 0; i < row.length; i++) {
        const c = plain(row[i]!)
        const exact = c === want
        if (!exact && !(c.startsWith(want) && SEPARATOR.test(c.slice(want.length)))) continue
        if (!best || (exact && !best.exact)) best = { table, row, col: i, exact }
        break
      }
      if (best?.exact) break
    }
    if (best?.exact) break
  }
  if (!best) return { error: `nenhuma linha cita "${key}"` }
  const { table, row, col } = best
  if (column) {
    const wanted = norm(column)
    const index = table.head.findIndex((h) => norm(plain(h)) === wanted)
    if (index < 0) return { error: `a tabela não tem a coluna "${column}" (tem ${table.head.map((h) => h.replace(/[`*_]/g, '').trim() || '""').join(', ')})` }
    return { value: row[index] ?? '' }
  }
  const next = row[col + 1]
  if (next !== undefined) return { value: next }
  // "1042 - Sem saldo" na última coluna: o texto depois da chave.
  const own = row[col]!.replace(/`/g, '')
  const rest = own.slice(own.toLowerCase().indexOf(want) + want.length).replace(SEPARATOR, '').trim()
  return rest ? { value: rest } : { error: `a linha de "${key}" não tem coluna depois da chave` }
}

/** O valor pronto para ficar numa célula de tabela: numa linha só, com o | escapado. */
export function inlineCellText(value: string): string {
  return value.replace(/\s*\n\s*/g, ' ').replace(/(?<!\\)\|/g, '\\|')
}

/** As faixas de código inline (`...`) da linha, para não trocar diretiva citada em código. */
export function codeSpans(line: string): [number, number][] {
  const out: [number, number][] = []
  const re = /(`+)[\s\S]*?\1/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) out.push([m.index, m.index + m[0].length])
  return out
}
