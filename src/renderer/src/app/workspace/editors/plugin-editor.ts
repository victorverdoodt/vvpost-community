import type { PluginPageEntry } from '@shared/ipc'

/** A extensão do arquivo que casa com o editor (a mais longa ganha: .tar.gz antes de .gz), sem diferenciar caixa. */
function matchLength(file: string, extensions: readonly string[]): number {
  const name = file.slice(file.lastIndexOf('/') + 1).toLowerCase()
  return Math.max(0, ...extensions.filter((e) => name.endsWith(e.toLowerCase()) && name.length > e.length).map((e) => e.length))
}

/** A página de plugin que edita o arquivo (contributes.pages[].editor), ou null: o arquivo abre como texto. */
export function editorFor(pages: readonly PluginPageEntry[], file: string): PluginPageEntry | null {
  let best: PluginPageEntry | null = null
  let size = 0
  for (const page of pages) {
    const n = page.editor ? matchLength(file, page.editor.extensions) : 0
    if (n > size) {
      best = page
      size = n
    }
  }
  return best
}

/** O texto com que um arquivo novo nasce: o modelo do editor que abre a extensão dele, ou vazio. */
export function templateFor(pages: readonly PluginPageEntry[], file: string): string {
  return editorFor(pages, file)?.editor?.newFile?.template ?? ''
}
