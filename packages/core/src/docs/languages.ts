/**
 * Documentação em vários idiomas: `docs/pagina.md` é a página no idioma nativo do projeto
 * (`language` no vvpost.docs.json) e `docs/pagina.<idioma>.md` é a tradução (`pagina.en.md`,
 * `pagina.pt-BR.md`). Vale para o documento do projeto, as páginas incluídas, os diagramas
 * (`contexto.en.mmd`) e a documentação escrita dos conectores (`x.connector.vvpost.en.md`). Sem
 * nenhum arquivo traduzido, o projeto é de um idioma só e nada muda.
 */

/** Idioma nativo quando o vvpost.docs.json não diz: os projetos de antes da etapa 8 são em português. */
export const DEFAULT_DOCS_LANGUAGE = 'pt-BR'

/** Código BCP 47 curto (en, pt-BR, es-419): a língua e, opcional, a região. */
const LANG = /^([a-z]{2,3})(?:-([a-z]{2}|\d{3}))?$/i
/** O sufixo de idioma antes da extensão: pagina.en.md, contexto.pt-br.mmd. */
const SUFFIX = /^(.*)\.([a-z]{2,3}(?:-(?:[a-z]{2}|\d{3}))?)\.(md|mmd)$/i

const names = new Intl.DisplayNames(['en'], { type: 'language' })

/**
 * O código no formato de sempre (pt-br → pt-BR, EN → en); null quando não é um idioma que o Intl
 * conhece (`db`, `api`), para um `notas.db.md` não virar tradução.
 */
export function normalizeLanguage(tag: string): string | null {
  const m = LANG.exec(tag.trim())
  if (!m) return null
  const lang = m[1]!.toLowerCase()
  if (names.of(lang) === lang) return null
  return m[2] ? `${lang}-${m[2].toUpperCase()}` : lang
}

/** Nome do idioma no próprio idioma (en → English, pt-BR → português (Brasil)), para o seletor. */
export function languageName(tag: string): string {
  const code = normalizeLanguage(tag) ?? tag
  try {
    const own = new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code
    return own.charAt(0).toLocaleUpperCase(code) + own.slice(1)
  } catch {
    return code
  }
}

/** Mesmo idioma, sem diferenciar maiúsculas (pt-br e pt-BR). */
export function sameLanguage(a: string, b: string): boolean {
  return normalizeLanguage(a) === normalizeLanguage(b)
}

/**
 * O arquivo nativo e o idioma de uma tradução (`docs/a.en.md` → `docs/a.md`, `en`); null quando o
 * arquivo é nativo. Um sufixo que não é código de idioma (`v1.2.md`, `x.connector.vvpost.md`) não conta.
 */
export function parseTranslation(rel: string): { native: string; lang: string } | null {
  const m = SUFFIX.exec(rel)
  if (!m) return null
  const lang = normalizeLanguage(m[2]!)
  if (!lang) return null
  return { native: `${m[1]}.${m[3]}`, lang }
}

/** O caminho da tradução de um arquivo nativo (`docs/a.md`, `en` → `docs/a.en.md`). */
export function translationPath(rel: string, lang: string): string {
  const code = normalizeLanguage(lang)
  if (!code) throw new Error(`"${lang}" não é um código de idioma (use en, pt-BR...)`) // i18n-ignore
  const dot = rel.lastIndexOf('.')
  return `${rel.slice(0, dot)}.${code}${rel.slice(dot)}`
}

/** Os idiomas traduzidos que aparecem numa lista de arquivos (sem o nativo), em ordem. */
export function translatedLanguages(files: readonly string[], native: string): string[] {
  const langs = new Set<string>()
  for (const f of files) {
    const t = parseTranslation(f)
    if (t && !sameLanguage(t.lang, native)) langs.add(t.lang)
  }
  return [...langs].sort()
}

/**
 * A marca que a tradução guarda: o hash da página nativa de quando foi traduzida, na primeira
 * linha. No Markdown é um comentário HTML, que nem o GitHub mostra; no diagrama (.mmd), um
 * comentário do Mermaid (`%%`).
 */
export const TRANSLATION_MARK = /^(?:<!--\s*vvpost:translation-of\s+([0-9a-f]{12})\s*-->|%%\s*vvpost:translation-of\s+([0-9a-f]{12})[ \t]*)\r?\n?/

/** O hash que a tradução guarda, ou null quando ela não tem a marca. */
export function translationSource(translated: string): string | null {
  const m = TRANSLATION_MARK.exec(translated)
  return m?.[1] ?? m?.[2] ?? null
}

/** A tradução sem a marca (para mostrar ou comparar). */
export function stripTranslationMark(translated: string): string {
  return translated.replace(TRANSLATION_MARK, '')
}
