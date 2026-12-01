import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DEFAULT_DOCS_LANGUAGE, normalizeLanguage } from './languages'

/**
 * O idioma nativo da documentação do projeto: o `language` do vvpost.docs.json, ou pt-BR sem ele
 * (sem arquivo, com JSON inválido ou com um código que não é idioma).
 */
export async function projectDocsLanguage(dir: string): Promise<string> {
  try {
    const config = JSON.parse(await readFile(join(dir, 'vvpost.docs.json'), 'utf8')) as { language?: unknown }
    if (typeof config.language === 'string') return normalizeLanguage(config.language) ?? DEFAULT_DOCS_LANGUAGE
  } catch {
    // Sem documento do projeto: o idioma padrão.
  }
  return DEFAULT_DOCS_LANGUAGE
}
