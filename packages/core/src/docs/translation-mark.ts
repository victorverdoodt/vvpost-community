import { createHash } from 'node:crypto'
import { stripTranslationMark, translationSource } from './languages'

/** O carimbo da tradução: precisa do hash (node:crypto), por isso fica fora de languages.ts, que o renderer importa. */

/** Hash curto do texto nativo, sem diferença de fim de linha nem de espaço no fim. */
export function contentHash(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\s+$/, '')
  return createHash('sha256').update(normalized).digest('hex').slice(0, 12)
}

/**
 * Grava (ou troca) a marca com o hash do texto nativo atual. `file` diz o formato: num .mmd, a
 * marca é um comentário do Mermaid.
 */
export function stampTranslation(translated: string, nativeText: string, file?: string): string {
  const hash = contentHash(nativeText)
  const mark = file && /\.mmd$/i.test(file) ? `%% vvpost:translation-of ${hash}` : `<!-- vvpost:translation-of ${hash} -->`
  return `${mark}\n${stripTranslationMark(translated)}`
}

/** A tradução ficou para trás: o nativo mudou depois dela (ou ela nunca foi marcada). */
export function isStaleTranslation(translated: string, nativeText: string): boolean {
  return translationSource(translated) !== contentHash(nativeText)
}
