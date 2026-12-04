// Sem node:*: a montagem, o lint e o editor leem o cabeçalho do mesmo jeito.

/**
 * O cabeçalho de uma página: o bloco `---` no topo, com `chave: valor` por linha, que faz da página um objeto tipado
 * da documentação.
 *
 *   ---
 *   type: adr
 *   id: adr-3
 *   extends: docs/decisoes/modelo.md
 *   status: accepted
 *   affects: connector:unevie, table:fila
 *   ---
 *
 * As chaves são em inglês (type, extends, affects, date, supersedes, requires: as seções que a página que herda desta
 * precisa reescrever); os nomes antigos em português (tipo, herda, afeta, data, substitui, exige) seguem como alias, e o
 * lint doc-syntax-deprecated aponta (syntax-aliases.ts). O bloco não sai no documento. Só texto simples: sem listas YAML aninhadas.
 */

export interface PageHeader {
  /** Os campos com a chave normalizada (type, id, extends, status, affects, date, supersedes ou a chave como está). */
  fields: Record<string, string>
  /** A linha de cada campo (a partir de 1). */
  lines: Record<string, number>
  /** Linhas do bloco, contando os dois `---` (a partir de 1). */
  start: number
  end: number
}

const ALIASES: Record<string, string> = {
  tipo: 'type',
  type: 'type',
  id: 'id',
  herda: 'extends',
  'herda de': 'extends',
  extends: 'extends',
  status: 'status',
  afeta: 'affects',
  affects: 'affects',
  data: 'date',
  date: 'date',
  substitui: 'supersedes',
  supersedes: 'supersedes',
  exige: 'requires',
  requires: 'requires',
  requisitos: 'requirements',
  requirements: 'requirements'
}

/** A chave normalizada (tipo → type, herda → extends...); a que não tem par fica em minúsculas. */
export const headerKey = (key: string): string => ALIASES[key.trim().toLowerCase()] ?? key.trim().toLowerCase()

const FIELD = /^([A-Za-zÀ-ÿ][\wÀ-ÿ -]*?)\s*:\s*(.*?)\s*$/

/** O cabeçalho da página, ou null sem o bloco `---` no topo (linhas em branco antes contam). */
export function pageHeader(text: string): PageHeader | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  while (i < lines.length && !lines[i]!.trim()) i++
  if (lines[i]?.trim() !== '---') return null
  const start = i + 1
  const fields: Record<string, string> = {}
  const at: Record<string, number> = {}
  for (let j = i + 1; j < lines.length; j++) {
    const line = lines[j]!
    if (line.trim() === '---') return Object.keys(fields).length ? { fields, lines: at, start, end: j + 1 } : null
    if (!line.trim() || line.trim().startsWith('#')) continue
    const m = FIELD.exec(line)
    // Uma linha que não é `chave: valor` não é cabeçalho (uma régua `---` seguida de texto, por exemplo).
    if (!m) return null
    const key = headerKey(m[1]!)
    fields[key] = m[2]!.replace(/^["']|["']$/g, '')
    at[key] = j + 1
  }
  return null
}

/** O texto com as linhas do cabeçalho em branco: a numeração das linhas não muda. */
export function blankHeader(text: string, header: PageHeader | null = pageHeader(text)): string {
  if (!header) return text
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l, i) => (i + 1 >= header.start && i + 1 <= header.end ? '' : l))
    .join('\n')
}

/** Uma lista do cabeçalho (`afeta: a, b`). */
export const headerList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean)
