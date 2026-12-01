import { parseTranslation, sameLanguage } from '@vvpost/core/docs/languages'

/** Uma página (ou diagrama) com as traduções dela, como o explorador agrupa. */
export interface TranslatedFile {
  file: string
  /** `pagina.<idioma>.md` ao lado, em ordem de idioma. */
  translations: { file: string; lang: string }[]
  /** Tradução cuja página nativa não existe: aparece sozinha, com o idioma. */
  orphanLang?: string
}

/**
 * Agrupa as traduções embaixo da página nativa, como o aninhamento de arquivos do VS Code: no
 * explorador aparece `guia.md`, e `guia.en.md` fica dentro dele. A ordem da lista é mantida.
 */
export function groupTranslations(files: readonly string[]): TranslatedFile[] {
  const all = new Set(files)
  const groups = new Map<string, TranslatedFile>()
  const out: TranslatedFile[] = []
  for (const file of files) {
    const tr = parseTranslation(file)
    if (tr && all.has(tr.native)) continue
    const group: TranslatedFile = { file, translations: [], ...(tr && { orphanLang: tr.lang }) }
    groups.set(file, group)
    out.push(group)
  }
  for (const file of files) {
    const tr = parseTranslation(file)
    if (tr && all.has(tr.native)) groups.get(tr.native)?.translations.push({ file, lang: tr.lang })
  }
  for (const g of out) g.translations.sort((a, b) => a.lang.localeCompare(b.lang))
  return out
}

/**
 * O arquivo que o clique na página abre: a tradução no idioma da interface quando existe (e ele não
 * é o nativo); senão a própria página.
 */
export function preferredFile(group: TranslatedFile, interfaceLang: string, nativeLang: string): string {
  if (sameLanguage(interfaceLang, nativeLang)) return group.file
  return group.translations.find((tr) => sameLanguage(tr.lang, interfaceLang))?.file ?? group.file
}
