import type { BackendFact } from '../backend-facts'

/** A linha (a partir de 1) de um índice do texto. */
export const lineOf = (text: string, index: number): number => text.slice(0, index).split('\n').length

export const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A citação de um fato: o nome com o tipo na frente (`table:fila`, a forma que o validate confere) ou sozinho, como
 * palavra inteira. `alt` são outras grafias do mesmo nome (a chave `Smtp:Host` como variável `Smtp__Host`).
 */
export function citeByName(kind: string, name: string, alt: string[] = []): RegExp {
  const names = [name, ...alt].map(esc).join('|')
  return new RegExp(`(?<![\\w.:-])(?:${esc(kind)}:)?(?:${names})(?![\\w-]|[.:]\\w)`)
}

/** Arquivos de código que as fontes embutidas leem. */
export const CODE = /\.(cs|fs|vb|ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|kts|rb|php|scala)$/i
/** Pasta de migrations (EF, Alembic, Knex, Rails, Flyway, golang-migrate). */
export const MIGRATIONS_DIR = /(^|\/)(migrations?|db\/migrate|alembic\/versions|db\/migration)\//i
export const EF_GENERATED = /(\.Designer\.cs|ModelSnapshot\.cs)$/i

/** Um fato por casamento de cada padrão; `name` null pula. */
export function scan(
  file: string,
  text: string,
  kind: string,
  patterns: readonly { re: RegExp; name: (m: RegExpExecArray) => string | null | undefined; detail?: (m: RegExpExecArray) => string | undefined }[]
): BackendFact[] {
  const out: BackendFact[] = []
  for (const p of patterns) {
    for (const m of text.matchAll(p.re)) {
      const name = p.name(m as RegExpExecArray)?.trim()
      if (!name) continue
      const detail = p.detail?.(m as RegExpExecArray)
      out.push({ kind, name, file, line: lineOf(text, m.index ?? 0), ...(detail && { detail }) })
    }
  }
  return out
}

/** O nome do arquivo sem pasta e sem extensão. */
export const baseName = (file: string): string => file.split('/').pop()!.replace(/\.[^.]+$/, '')
