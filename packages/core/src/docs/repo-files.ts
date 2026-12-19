import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { isAbsolute, join, posix, relative, resolve, sep } from 'node:path'
import type { DocsConfig } from '@vvpost/schemas'
import type { LoadedWorkspace } from '../connectors/workspace'
import type { FlowCatalog } from '../types'
import { DocsError } from './build'
import { composeDocumentation, normalizeRel, type DocDiagnostic } from './compose'
import { parseTranslation } from './languages'

/**
 * Os arquivos do repositório gerados pelo projeto (vvpost docs files): a pasta `repository.pages` do workspace
 * tem as páginas-fonte no mesmo desenho do repositório (`docs/repo/README.md` → `README.md`), e cada uma sai com
 * as diretivas no lugar e os diagramas Mermaid como imagem. Uma página sem diretiva nem diagrama sai igual ao que
 * foi escrito, mais a linha que diz de onde veio. Assim o README, os guias e as tabelas do repositório têm uma
 * fonte só, que o VVPost confere (validate, lint) e o CI regenera.
 */

export type RepoDiagramFormat = 'svg' | 'png' | 'code'

export interface RepoFilesSettings {
  /** A pasta das páginas-fonte, relativa ao workspace (com "/"). */
  pages: string
  /** A raiz do repositório, absoluta. */
  root: string
  diagrams: RepoDiagramFormat
  /** A pasta das imagens dos diagramas, relativa à raiz (com "/"). */
  assets: string
  banner: boolean
}

/** Um arquivo que o projeto gera no repositório. */
export interface RepoFile {
  /** Caminho relativo à raiz do repositório, com "/". */
  path: string
  kind: 'page' | 'diagram'
  /** O texto da página. Num diagrama, ausente: a imagem sai do código (diagram) só quando o arquivo ainda não existe. */
  text?: string
  /** A página-fonte, relativa ao workspace. */
  source: string
  /** Num diagrama: o código Mermaid, para desenhar. */
  diagram?: string
}

export interface RepoFilesPlan {
  settings: RepoFilesSettings
  files: RepoFile[]
  diagnostics: DocDiagnostic[]
}

/** O nome do arquivo que guarda o que o projeto gerou da última vez, na pasta das imagens. */
export const REPO_FILES_MANIFEST = 'vvpost-files.json'

/** As opções de repository no vvpost.docs.json, com os padrões e os caminhos conferidos. null quando não há. */
export function repoFilesSettings(wsDir: string, config: DocsConfig): RepoFilesSettings | null {
  const r = config.repository
  if (!r) return null
  const pages = normalizeRel(r.pages)
  if (!pages || pages.startsWith('..') || isAbsolute(r.pages)) throw new DocsError(`repository.pages "${r.pages}" tem de ser uma pasta dentro do workspace`)
  const root = resolve(wsDir, r.root ?? '..')
  const inside = relative(root, wsDir)
  if (inside.startsWith('..') || isAbsolute(inside)) throw new DocsError(`repository.root "${r.root ?? '..'}" tem de conter o workspace`)
  const assets = normalizeRel(r.assets ?? 'docs/assets/diagrams')
  if (!assets || assets.startsWith('..') || isAbsolute(r.assets ?? '')) throw new DocsError(`repository.assets "${r.assets}" tem de ficar dentro do repositório`)
  const ws = inside.split(sep).join('/')
  if (ws && (assets === ws || assets.startsWith(`${ws}/`) || ws.startsWith(`${assets}/`))) throw new DocsError(`repository.assets "${assets}" não pode ficar dentro do workspace nem conter ele`)
  return { pages, root, diagrams: r.diagrams ?? 'svg', assets, banner: r.banner ?? true }
}

/** As páginas-fonte (.md) da pasta, em ordem, relativas ao workspace. */
async function sourcePages(wsDir: string, pages: string): Promise<string[]> {
  const out: string[] = []
  const walk = async (rel: string) => {
    let entries
    try {
      entries = await readdir(join(wsDir, rel), { withFileTypes: true })
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT' && rel === pages) throw new DocsError(`repository.pages "${pages}" não existe no workspace`)
      throw err
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const child = `${rel}/${e.name}`
      if (e.isDirectory()) await walk(child)
      else if (e.isFile() && e.name.toLowerCase().endsWith('.md')) out.push(child)
    }
  }
  await walk(pages)
  return out
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})(.*)$/
const MERMAID = /^\s*mermaid\s*$/i

/** O nome curto de uma página para o nome das imagens: docs/architecture.pt-BR.md → docs-architecture-pt-br. */
function slug(path: string): string {
  return path
    .replace(/\.md$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** O título do diagrama (a linha `title` do Mermaid, ou o do front matter), para o texto alternativo da imagem. */
function diagramTitle(code: string): string | null {
  const m = /^\s*title\s*:?\s*(.+?)\s*$/m.exec(code)
  return m ? m[1]!.replace(/^["']|["']$/g, '') : null
}

/**
 * Troca cada bloco ```mermaid da página pela imagem (com o código numa seção recolhida, para quem quer ler ou
 * copiar) e devolve as imagens a gerar. Os nomes levam o hash do código: diagrama igual, arquivo igual.
 */
function placeDiagrams(text: string, page: string, settings: RepoFilesSettings): { text: string; images: { path: string; code: string }[] } {
  if (settings.diagrams === 'code') return { text, images: [] }
  const lines = text.split('\n')
  const out: string[] = []
  const images: { path: string; code: string }[] = []
  const dir = posix.dirname(page)
  const pt = /\.pt(-br)?\.md$/i.test(page)
  for (let i = 0; i < lines.length; i++) {
    const open = FENCE.exec(lines[i]!)
    if (!open) {
      out.push(lines[i]!)
      continue
    }
    const mark = open[1]!
    let end = i + 1
    while (end < lines.length) {
      const close = FENCE.exec(lines[end]!)
      if (close && close[1]![0] === mark[0] && close[1]!.length >= mark.length && !close[2]!.trim()) break
      end++
    }
    const block = lines.slice(i, Math.min(end + 1, lines.length))
    if (!MERMAID.test(open[2]!) || end >= lines.length) {
      out.push(...block)
      i = end
      continue
    }
    const code = lines.slice(i + 1, end).join('\n')
    const hash = createHash('sha256').update(`${settings.diagrams}\n${code}`).digest('hex').slice(0, 10)
    // O nome vem da página nativa: o mesmo diagrama na tradução é o mesmo arquivo.
    const path = `${settings.assets}/${slug(parseTranslation(page)?.native ?? page)}-${hash}.${settings.diagrams}`
    images.push({ path, code })
    const link = posix.relative(dir === '.' ? '' : dir, path) || path
    const alt = (diagramTitle(code) ?? (pt ? 'Diagrama' : 'Diagram')).replace(/[[\]]/g, '')
    out.push(`![${alt}](${link})`, '', '<details>', `<summary>${pt ? 'Código do diagrama' : 'Diagram code'}</summary>`, '', ...block, '', '</details>')
    i = end
  }
  return { text: out.join('\n'), images }
}

/**
 * O que o projeto gera no repositório: o texto de cada página (montado como escrito, com as diretivas no lugar) e
 * as imagens dos diagramas que ela usa. Não grava nada: quem grava (e desenha as imagens que faltam) é o CLI.
 */
export async function planRepoFiles(ws: LoadedWorkspace, flows: FlowCatalog, config: DocsConfig, options: { projectName: string; now?: Date }): Promise<RepoFilesPlan> {
  const settings = repoFilesSettings(ws.dir, config)
  if (!settings) throw new DocsError('o vvpost.docs.json não tem repository: diga a pasta das páginas-fonte (ex.: "repository": { "pages": "docs/repo" })')
  const files: RepoFile[] = []
  const diagnostics: DocDiagnostic[] = []
  const seen = new Set<string>()
  const batchFacts = {}
  for (const source of await sourcePages(ws.dir, settings.pages)) {
    const page = source.slice(settings.pages.length + 1)
    const text = (await readFile(join(ws.dir, source), 'utf8')).replace(/\r\n?/g, '\n')
    const composed = await composeDocumentation(ws, flows, { projectName: options.projectName, ...(options.now && { now: options.now }), source: text, sourceFile: source, config, bare: true, batchFacts })
    diagnostics.push(...composed.diagnostics)
    const { text: placed, images } = placeDiagrams(composed.markdown, page, settings)
    const banner = settings.banner ? `<!-- Generated by VVPost from ${relRoot(settings, ws.dir)}/${source}: edit the source, not this file. -->\n` : ''
    files.push({ path: page, kind: 'page', text: banner + placed, source })
    seen.add(page)
    for (const img of images) {
      if (seen.has(img.path)) continue
      seen.add(img.path)
      files.push({ path: img.path, kind: 'diagram', source, diagram: img.code })
    }
  }
  return { settings, files, diagnostics }
}

/** O workspace visto da raiz do repositório (vvpost), para a linha de origem das páginas. */
function relRoot(settings: RepoFilesSettings, wsDir: string): string {
  return relative(settings.root, wsDir).split(sep).join('/') || '.'
}

/** O manifesto: as páginas e imagens geradas da última vez, para tirar as que a fonte não gera mais. */
export interface RepoFilesManifest {
  generator: 'VVPost'
  version: 1
  files: string[]
}

export function repoFilesManifest(files: readonly RepoFile[]): RepoFilesManifest {
  return { generator: 'VVPost', version: 1, files: files.map((f) => f.path).sort() }
}
