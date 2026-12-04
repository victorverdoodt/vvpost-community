import { once } from 'node:events'
import type { Writable } from 'node:stream'
import { createDeflateRaw, crc32 } from 'node:zlib'
import { t } from '../i18n'

/**
 * Exportação do resultado de uma consulta, lote a lote (docs/databases.md, "Exportar"): cada
 * formato escreve as linhas no destino assim que chegam e espera o destino escoar, então um
 * resultado de milhões de linhas passa com a memória de um lote.
 */

export const EXPORT_FORMATS = ['csv', 'tsv', 'json', 'jsonl', 'xlsx', 'sql', 'markdown'] as const
export type ExportFormat = (typeof EXPORT_FORMATS)[number]

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = {
  csv: 'csv',
  tsv: 'tsv',
  json: 'json',
  jsonl: 'jsonl',
  xlsx: 'xlsx',
  sql: 'sql',
  markdown: 'md'
}

export interface ExportOptions {
  /** INSERT INTO <tabela> no formato sql (padrão: resultado). */
  table?: string
  /** Separador do csv (padrão: vírgula; o Excel em português costuma pedir ponto e vírgula). */
  delimiter?: string
  /** BOM do UTF-8 no início do csv e do tsv, para o Excel reconhecer acentos. */
  bom?: boolean
}

export interface ExportField {
  name: string
  type?: string
}

export interface ExportWriter {
  fields(fields: ExportField[]): Promise<void>
  rows(rows: unknown[][]): Promise<void>
  end(): Promise<void>
}

export function isExportFormat(value: unknown): value is ExportFormat {
  return typeof value === 'string' && (EXPORT_FORMATS as readonly string[]).includes(value)
}

/** Escreve e espera o destino escoar quando o buffer dele enche (a pressão volta até o banco). */
async function put(out: Writable, text: string | Buffer): Promise<void> {
  if (!out.write(text)) await once(out, 'drain')
}

const textOf = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v))

export function createExportWriter(format: ExportFormat, out: Writable, options: ExportOptions = {}): ExportWriter {
  switch (format) {
    case 'csv':
    case 'tsv':
      return delimited(out, format === 'tsv' ? '\t' : (options.delimiter ?? ','), !!options.bom)
    case 'json':
      return jsonArray(out)
    case 'jsonl':
      return jsonLines(out)
    case 'sql':
      return sqlInserts(out, options.table ?? 'resultado')
    case 'markdown':
      return markdown(out)
    case 'xlsx':
      return xlsx(out)
  }
}

function delimited(out: Writable, sep: string, bom: boolean): ExportWriter {
  const tsv = sep === '\t'
  // TSV não tem aspas: tabulação e quebra de linha dentro do valor viram espaço (o mesmo da cópia da grade).
  const cell = (v: unknown) => {
    const text = textOf(v)
    if (tsv) return text.replace(/[\t\r\n]+/g, ' ')
    return text.includes(sep) || /["\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const line = (cells: unknown[]) => `${cells.map(cell).join(sep)}\r\n`
  return {
    fields: (fields) => put(out, `${bom ? '\uFEFF' : ''}${line(fields.map((f) => f.name))}`),
    rows: (rows) => put(out, rows.map(line).join('')),
    end: async () => {}
  }
}

function objects(fields: ExportField[], rows: unknown[][]): Record<string, unknown>[] {
  return rows.map((row) => Object.fromEntries(fields.map((f, i) => [f.name, row[i] ?? null])))
}

function jsonArray(out: Writable): ExportWriter {
  let fields: ExportField[] = []
  let first = true
  return {
    fields: async (f) => {
      fields = f
      await put(out, '[')
    },
    rows: async (rows) => {
      if (!rows.length) return
      const text = objects(fields, rows).map((o) => JSON.stringify(o)).join(',\n')
      await put(out, `${first ? '\n' : ',\n'}${text}`)
      first = false
    },
    // Sem colunas (nenhum lote chegou): uma lista vazia, ainda JSON válido.
    end: () => put(out, fields.length || !first ? '\n]\n' : '[]\n')
  }
}

function jsonLines(out: Writable): ExportWriter {
  let fields: ExportField[] = []
  return {
    fields: async (f) => {
      fields = f
    },
    rows: (rows) => put(out, objects(fields, rows).map((o) => `${JSON.stringify(o)}\n`).join('')),
    end: async () => {}
  }
}

/** Identificador do SQL entre aspas duplas quando não é um nome simples em minúsculas. */
function ident(name: string): string {
  return /^[a-z_][a-z0-9_]*$/.test(name) ? name : `"${name.replace(/"/g, '""')}"`
}

function sqlLiteral(v: unknown): string {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : `'${String(v)}'`
  if (typeof v === 'bigint') return String(v)
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return `'${textOf(v).replace(/'/g, "''")}'`
}

function sqlInserts(out: Writable, table: string): ExportWriter {
  let head = ''
  const target = table.split('.').map(ident).join('.')
  return {
    fields: async (fields) => {
      head = `INSERT INTO ${target} (${fields.map((f) => ident(f.name)).join(', ')}) VALUES `
    },
    rows: (rows) => put(out, rows.map((row) => `${head}(${row.map(sqlLiteral).join(', ')});\n`).join('')),
    end: async () => {}
  }
}

function markdown(out: Writable): ExportWriter {
  const cell = (v: unknown) => (v === null || v === undefined ? 'NULL' : textOf(v)).replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ')
  return {
    fields: (fields) => put(out, `| ${fields.map((f) => cell(f.name)).join(' | ')} |\n|${fields.map(() => ' --- ').join('|')}|\n`),
    rows: (rows) => put(out, rows.map((row) => `| ${row.map(cell).join(' | ')} |\n`).join('')),
    end: async () => {}
  }
}

// --- XLSX: um .zip escrito aos poucos (deflate com data descriptor), uma planilha por 1.048.575 linhas ---

const XLSX_MAX_ROWS = 1_048_575
const ZIP_LIMIT = 0xffffffff

interface ZipEntry {
  name: Buffer
  offset: number
  crc: number
  compressed: number
  size: number
}

/** .zip em streaming: cada arquivo vai comprimido logo atrás do cabeçalho, com o CRC e os tamanhos no fim. */
class ZipStream {
  private offset = 0
  private readonly entries: ZipEntry[] = []
  constructor(private readonly out: Writable) {}

  private async raw(data: Buffer): Promise<void> {
    this.offset += data.length
    if (this.offset > ZIP_LIMIT) throw new Error(t('o .xlsx passou de 4 GB: exporte em CSV ou JSONL'))
    await put(this.out, data)
  }

  /** Abre um arquivo do .zip; o que for escrito vai comprimido até o close. */
  async open(path: string): Promise<{ write(text: string): Promise<void>; close(): Promise<void> }> {
    const name = Buffer.from(path, 'utf8')
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(0x0808, 6) // UTF-8 e data descriptor
    header.writeUInt16LE(8, 8)
    header.writeUInt16LE(0x21, 12)
    header.writeUInt16LE(name.length, 26)
    const entry: ZipEntry = { name, offset: this.offset, crc: 0, compressed: 0, size: 0 }
    await this.raw(Buffer.concat([header, name]))
    const deflate = createDeflateRaw({ level: 6 })
    const pending: Buffer[] = []
    deflate.on('data', (chunk: Buffer) => pending.push(chunk))
    const flush = async () => {
      while (pending.length) {
        const chunk = pending.shift()!
        entry.compressed += chunk.length
        await this.raw(chunk)
      }
    }
    return {
      write: async (text) => {
        const data = Buffer.from(text, 'utf8')
        entry.crc = crc32(data, entry.crc)
        entry.size += data.length
        if (entry.size > ZIP_LIMIT) throw new Error(t('o .xlsx passou de 4 GB: exporte em CSV ou JSONL'))
        await new Promise<void>((ok, ko) => deflate.write(data, (err) => (err ? ko(err) : ok())))
        await flush()
      },
      close: async () => {
        const ended = once(deflate, 'end')
        deflate.end()
        await ended
        await flush()
        const descriptor = Buffer.alloc(16)
        descriptor.writeUInt32LE(0x08074b50, 0)
        descriptor.writeUInt32LE(entry.crc >>> 0, 4)
        descriptor.writeUInt32LE(entry.compressed, 8)
        descriptor.writeUInt32LE(entry.size, 12)
        await this.raw(descriptor)
        this.entries.push(entry)
      }
    }
  }

  async file(path: string, text: string): Promise<void> {
    const f = await this.open(path)
    await f.write(text)
    await f.close()
  }

  async finish(): Promise<void> {
    const start = this.offset
    const central = this.entries.flatMap((e) => {
      const head = Buffer.alloc(46)
      head.writeUInt32LE(0x02014b50, 0)
      head.writeUInt16LE((3 << 8) | 20, 4)
      head.writeUInt16LE(20, 6)
      head.writeUInt16LE(0x0808, 8)
      head.writeUInt16LE(8, 10)
      head.writeUInt16LE(0x21, 14)
      head.writeUInt32LE(e.crc >>> 0, 16)
      head.writeUInt32LE(e.compressed, 20)
      head.writeUInt32LE(e.size, 24)
      head.writeUInt16LE(e.name.length, 28)
      head.writeUInt32LE((0o100644 << 16) >>> 0, 38)
      head.writeUInt32LE(e.offset, 42)
      return [head, e.name]
    })
    const cd = Buffer.concat(central)
    await this.raw(cd)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(this.entries.length, 8)
    end.writeUInt16LE(this.entries.length, 10)
    end.writeUInt32LE(cd.length, 12)
    end.writeUInt32LE(start, 16)
    await this.raw(end)
  }
}

const xml = (text: string) =>
  text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

function xlsxCell(v: unknown): string {
  if (v === null || v === undefined || v === '') return '<c/>'
  if (typeof v === 'number' && Number.isFinite(v)) return `<c><v>${v}</v></c>`
  if (typeof v === 'boolean') return `<c t="b"><v>${v ? 1 : 0}</v></c>`
  // Texto com até 32.767 caracteres por célula (limite do Excel).
  // i18n-ignore-next-line: XML da planilha, não texto da interface.
  return `<c t="inlineStr"><is><t xml:space="preserve">${xml(textOf(v).slice(0, 32767))}</t></is></c>`
}

const SHEET_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>'
const SHEET_TAIL = '</sheetData></worksheet>'

function xlsx(out: Writable): ExportWriter {
  const zip = new ZipStream(out)
  let header = ''
  let sheets = 0
  let sheet: Awaited<ReturnType<ZipStream['open']>> | null = null
  let used = 0
  const nextSheet = async () => {
    if (sheet) {
      await sheet.write(SHEET_TAIL)
      await sheet.close()
    }
    sheets++
    sheet = await zip.open(`xl/worksheets/sheet${sheets}.xml`)
    await sheet.write(`${SHEET_HEAD}<row>${header}</row>`)
    used = 0
  }
  return {
    fields: async (fields) => {
      header = fields.map((f) => xlsxCell(f.name)).join('')
      await nextSheet()
    },
    rows: async (rows) => {
      if (!sheet) {
        header = ''
        await nextSheet()
      }
      let start = 0
      while (start < rows.length) {
        if (used >= XLSX_MAX_ROWS) await nextSheet()
        const take = rows.slice(start, start + (XLSX_MAX_ROWS - used))
        await sheet!.write(take.map((row) => `<row>${row.map(xlsxCell).join('')}</row>`).join(''))
        used += take.length
        start += take.length
      }
    },
    end: async () => {
      if (!sheet) await nextSheet()
      await sheet!.write(SHEET_TAIL)
      await sheet!.close()
      const names = Array.from({ length: sheets }, (_, i) => i + 1)
      await zip.file(
        '[Content_Types].xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${names.map((n) => `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`
      )
      await zip.file(
        '_rels/.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
      )
      await zip.file(
        'xl/workbook.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n) => `<sheet name="${n === 1 ? 'Resultado' : `Resultado ${n}`}" sheetId="${n}" r:id="rId${n}"/>`).join('')}</sheets></workbook>`
      )
      await zip.file(
        'xl/_rels/workbook.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${names.map((n) => `<Relationship Id="rId${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/>`).join('')}</Relationships>`
      )
      await zip.finish()
    }
  }
}
