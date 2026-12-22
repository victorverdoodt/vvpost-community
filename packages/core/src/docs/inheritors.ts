import { readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { findFiles } from '../connectors/workspace'
import { projectLayout } from '../projects'
import { locateDocFile, readDocText } from './compose'
import { loadDocTypes } from './doc-types'
import { ExtendsError, extendsOf, mergeExtends } from './extends'
import { parseTranslation } from './languages'

/** Páginas por projeto lidas para achar quem herda: passou disso, a lista para (a resposta diz que é parcial). */
const MAX_PAGES = 300

export interface Inheritor {
  /** O id do projeto. */
  project: string
  /** A página que herda, relativa à pasta do projeto. */
  page: string
}

/**
 * As páginas dos projetos que herdam (direto ou por uma cadeia) as páginas `files` do Compartilhado. `dir` é a raiz de
 * um workspace com projetos; em outra pasta, nada. Para quem edita uma base comum ver o alcance antes de seguir.
 */
export async function sharedInheritors(dir: string, files: readonly string[]): Promise<{ byFile: Map<string, Inheritor[]>; partial: boolean }> {
  const byFile = new Map<string, Inheritor[]>()
  const layout = projectLayout(dir)
  if (layout.current || !layout.projects.length || !files.length) return { byFile, partial: false }
  const wanted = new Set(files.map((f) => `/${f.replace(/^\/+/, '')}`))
  let partial = false
  for (const project of layout.projects) {
    const pdir = join(layout.root, project.folder)
    const pages = (await findFiles(join(pdir, 'docs'), '.md').catch(() => [] as string[]))
      .map((p) => relative(pdir, p).split(sep).join('/'))
      .filter((p) => !parseTranslation(p))
    if (pages.length > MAX_PAGES) partial = true
    for (const page of pages.slice(0, MAX_PAGES)) {
      const text = await readFile(join(pdir, page), 'utf8').catch(() => '')
      await loadDocTypes(text)
      if (!extendsOf(text)) continue
      try {
        const merged = await mergeExtends(text, page, async (rel) => {
          const file = await locateDocFile(pdir, rel)
          return { text: await readDocText(pdir, file), file }
        })
        for (const base of merged.bases) {
          if (!wanted.has(base)) continue
          const key = base.slice(1)
          byFile.set(key, [...(byFile.get(key) ?? []), { project: project.id, page }])
        }
      } catch (err) {
        // Base quebrada: o lint do projeto acusa; aqui só não conta.
        if (!(err instanceof ExtendsError)) throw err
      }
    }
  }
  return { byFile, partial }
}
