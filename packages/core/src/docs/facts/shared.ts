import type { BackendFact } from '../backend-facts'

/** A linha (a partir de 1) de um índice do texto. */
// As quebras de linha do último texto: num arquivo de 3 MB com mil tabelas (o structure.sql do GitLab), contar as
// linhas desde o começo a cada fato era quadrático.
let lastText = ''
let breaks: number[] = []

/** A linha (de 1) de uma posição do texto. */
export function lineOf(text: string, index: number): number {
  if (text !== lastText) {
    lastText = text
    breaks = []
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) breaks.push(i)
  }
  let lo = 0
  let hi = breaks.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (breaks[mid]! < index) lo = mid + 1
    else hi = mid
  }
  return lo + 1
}

export const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A citação de um fato: o nome com o tipo na frente (`table:fila`, a forma que o validate confere) ou sozinho, como
 * palavra inteira. `alt` são outras grafias do mesmo nome (a chave `Smtp:Host` como variável `Smtp__Host`).
 */
export function citeByName(kind: string, name: string, alt: string[] = []): RegExp {
  const names = [name, ...alt].map(esc).join('|')
  return new RegExp(`(?<![\\w.:-])(?:${esc(kind)}:)?(?:${names})(?![\\w-]|[.:]\\w)`)
}

/** Extensões de arquivo de migration: a página cita a migration pelo arquivo (`0003_x.sql`) tanto quanto pelo nome. */
export const MIGRATION_EXTENSIONS = ['cs', 'sql', 'js', 'ts', 'mjs', 'cjs', 'py', 'rb', 'go', 'java', 'kt']

/** A rota casa com qualquer nome de parâmetro: `/pedidos/{}` acha `/pedidos/{id}`, `/pedidos/:id` e `/pedidos/<id>`. */
export function routeCitation(name: string): RegExp {
  const path = name.includes(' ') ? name.slice(name.indexOf(' ') + 1) : name
  const parts = path.split('{}').map(esc)
  return new RegExp(`(?<![\\w/{}:-])${parts.join('(?:\\{[^}/\\s]*\\}|:[A-Za-z_]\\w*|<[^>/\\s]*>)')}(?![\\w/-])`, 'i')
}

/**
 * A citação dos tipos que têm forma própria, seja quem for o extrator (o embutido, o oficial do vvpost-plugins ou o
 * padrão do projeto): a rota e a chamada com o parâmetro de qualquer nome, a migration pelo arquivo. Antes o extrator de
 * plugin citava só pelo nome exato, e `GET /x/{id}` ou `0003_x.sql` na página não fechavam a pendência do sync_code.
 */
export function kindCitation(fact: Pick<BackendFact, 'kind' | 'name'>): RegExp | undefined {
  if (fact.kind === 'route' || fact.kind === 'call') return routeCitation(fact.name)
  if (fact.kind === 'migration') return citeByName('migration', fact.name, MIGRATION_EXTENSIONS.map((ext) => `${fact.name}.${ext}`))
  return undefined
}

/** Arquivos de código que as fontes embutidas leem. */
/** Os arquivos do .NET, onde os padrões de classe (`class X : BackgroundService`) fazem sentido. */
export const DOTNET = /\.(cs|vb|fs)$/i
export const CODE = /\.(cs|fs|vb|ts|tsx|js|jsx|mjs|cjs|py|go|java|kt|kts|rb|php|scala)$/i
/** Pasta de migrations (EF, Alembic, Knex, Rails, Flyway, golang-migrate). */
export const MIGRATIONS_DIR = /(^|\/)(migrations?|db\/migrate|alembic\/versions|db\/migration)\//i
export const EF_GENERATED = /(\.Designer\.cs|ModelSnapshot\.cs)$/i

/** Um fato por casamento de cada padrão; `name` null pula. */
export function scan(
  file: string,
  text: string,
  kind: string,
  patterns: readonly {
    re: RegExp
    name: (m: RegExpExecArray) => string | null | undefined
    detail?: (m: RegExpExecArray) => string | undefined
    /** Só nestes arquivos (um padrão do C# não precisa varrer 28 mil arquivos Ruby). */
    files?: RegExp
    /** Só no texto que tem uma destas palavras (o teste barato antes da expressão cara). */
    when?: readonly string[]
  }[]
): BackendFact[] {
  const out: BackendFact[] = []
  for (const p of patterns) {
    if (p.files && !p.files.test(file)) continue
    if (p.when && !p.when.some((w) => text.includes(w))) continue
    for (const m of text.matchAll(p.re)) {
      const name = p.name(m as RegExpExecArray)?.trim()
      if (!name) continue
      const detail = p.detail?.(m as RegExpExecArray)
      out.push({ kind, name, file, line: lineOf(text, m.index ?? 0), ...(detail && { detail }) })
    }
  }
  return out
}

/** Linguagens com comentário de linha (barra dupla) e de bloco (barra e asterisco). */
export const C_LIKE = /\.(cs|fs|ts|tsx|js|jsx|mjs|cjs|go|java|kt|kts|scala|php)$/i

/**
 * O texto com os comentários de linha e de bloco trocados por espaços, do mesmo tamanho (as linhas e as posições ficam):
 * código comentado não é fato. Não mexe no que está dentro de uma string (`"http://x"`).
 */
export function withoutComments(text: string): string {
  if (!text.includes('//') && !text.includes('/*')) return text
  const out = text.split('')
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') i++
      else if (c === quote || (c === '\n' && quote !== '`')) quote = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') quote = c
    else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') out[i++] = ' '
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      const stop = end < 0 ? text.length : end + 2
      for (; i < stop; i++) if (text[i] !== '\n') out[i] = ' '
      i--
    }
  }
  return out.join('')
}

/** O nome do arquivo sem pasta e sem extensão. */
export const baseName = (file: string): string => file.split('/').pop()!.replace(/\.[^.]+$/, '')
