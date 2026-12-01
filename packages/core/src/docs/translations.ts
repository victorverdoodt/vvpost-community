import type { LoadedWorkspace } from '../connectors/workspace'
import { DocsError } from './build'
import { readDiagram, writeDiagram } from './diagram-files'
import { normalizeLanguage, parseTranslation, sameLanguage, translationPath } from './languages'
import { readMarkdownFile, writeMarkdownFile } from './markdown-files'
import { isStaleTranslation, stampTranslation } from './translation-mark'

/**
 * Criar e pôr em dia as traduções (`pagina.en.md`, `contexto.en.mmd`) pelo app e pelo MCP. A
 * gravação passa pelo mesmo caminho dos outros .md e .mmd: dentro do workspace, sem segredo.
 */

const isDiagram = (file: string) => /\.mmd$/i.test(file)
const readDoc = (ws: LoadedWorkspace, file: string) => (isDiagram(file) ? readDiagram(ws, file) : readMarkdownFile(ws, file))
const writeDoc = (ws: LoadedWorkspace, file: string, text: string, opts: { create?: boolean; previous?: string }) =>
  isDiagram(file)
    ? writeDiagram(ws, { file, code: text, ...opts }).then((r) => ({ file: r.file }))
    : writeMarkdownFile(ws, { file, text, ...opts })

export interface CreateTranslationInput {
  /** A página ou diagrama nativo (`docs/guia.md`). */
  file: string
  lang: string
  /** O idioma nativo do projeto (`language` do vvpost.docs.json): traduzir para ele não faz sentido. */
  nativeLanguage?: string
  /**
   * O texto já traduzido: grava com a marca da nativa de agora (em dia). Sem ele, a tradução nasce
   * com o texto nativo, para traduzir no lugar, e fica velha até ser marcada.
   */
  text?: string
}

/** Cria `pagina.<idioma>.md` ao lado da nativa. Recusa quando ela já existe. */
export async function createTranslation(ws: LoadedWorkspace, input: CreateTranslationInput): Promise<{ file: string; lang: string; stale: boolean }> {
  if (parseTranslation(input.file)) throw new DocsError(`"${input.file}" já é uma tradução; traduza a página nativa`)
  const lang = normalizeLanguage(input.lang)
  if (!lang) throw new DocsError(`"${input.lang}" não é um código de idioma (use en, pt-BR, es...)`)
  if (input.nativeLanguage && sameLanguage(lang, input.nativeLanguage)) throw new DocsError(`${lang} é o idioma nativo do projeto: a página nativa já é ${input.file}`)
  const native = await readDoc(ws, input.file)
  const file = translationPath(input.file, lang)
  const text = input.text === undefined ? native : stampTranslation(input.text, native, file)
  await writeDoc(ws, file, text, { create: true })
  return { file, lang, stale: input.text === undefined }
}

/** Marca a tradução como em dia com a página nativa de agora (a pessoa conferiu o texto). */
export async function markTranslationCurrent(ws: LoadedWorkspace, file: string): Promise<{ file: string; native: string }> {
  const tr = parseTranslation(file)
  if (!tr) throw new DocsError(`"${file}" não é uma tradução (pagina.<idioma>.md)`)
  const [own, native] = await Promise.all([readDoc(ws, file), readDoc(ws, tr.native)])
  if (isStaleTranslation(own, native)) await writeDoc(ws, file, stampTranslation(own, native, file), { previous: own })
  return { file, native: tr.native }
}
