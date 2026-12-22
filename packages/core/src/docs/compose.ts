import { randomBytes } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { SchemaId, validateDocsConfig, type DocsConfig } from '@vvpost/schemas'
import { findFiles, type LoadedWorkspace } from '../connectors/workspace'
import { isProjectDir } from '../projects'
import { createSecretSanitizer } from '../sanitizer'
import type { FlowCatalog } from '../types'
import { DocsError, generateDocumentation, type GenerateDocsOptions } from './build'
import { renderDocFragment, slugBase, type DocFragment } from './markdown'
import { CELL_USAGE, codeSpans, INLINE_CELL, inlineCellText, lookupCell, parseCellRef } from './cell'
import { DIAGRAM_ORIGIN } from './diagram-origin'
import { DOC_HIDE_PARTS, HIDE_KINDS, splitDirectiveOptions } from './directive-options'
import { docText, type DocText } from './output-text'
import { DEFAULT_DOCS_LANGUAGE, normalizeLanguage, parseTranslation, sameLanguage, stripTranslationMark, translationPath } from './languages'
import { isStaleTranslation } from './translation-mark'
import { loadDocTypes } from './doc-types'
import { typeOutputConfig } from './type-output'
import { ExtendsError, extendsOf, extendsPath, isSharedPath, mergeExtends, PLUGIN_REF, type PageSection } from './extends'
import { isPluginPath, readPluginText } from './plugin-files'
import { blankHeader } from './page-header'
import { canonicalDirective } from './syntax-aliases'
import { ARTIFACT_FILE, MAX_WIDGET_ASSET_BYTES, MAX_WIDGET_BYTES, MAX_WIDGET_LIB_BYTES, WIDGET_FILE, WIDGET_LIB_FILE, WIDGET_USAGE, WidgetError, parseWidgetArgs, widgetBlock } from './widgets'
import type { ApiDocument } from './model'

/** Modelo da documentação do projeto, na raiz do workspace (schema docs.json). */
export const DOCS_CONFIG_FILE = 'vvpost.docs.json'
/** Documento-fonte quando o modelo não diz outro. */
export const DEFAULT_DOCS_SOURCE = 'docs/projeto.md'

const MAX_SOURCE_BYTES = 1024 * 1024
const MAX_LOGO_BYTES = 1024 * 1024
/** Inclusões dentro de inclusões: passou disso, é quase certo um ciclo longo. */
const MAX_INCLUDE_DEPTH = 8

export interface DocsProject {
  /** O modelo lido (vazio quando o arquivo não existe ou é inválido). */
  config: DocsConfig
  configExists: boolean
  /** Problemas do vvpost.docs.json: com eles, vale o modelo vazio. */
  configIssues: { file: string; message: string }[]
  /** Documento-fonte, relativo ao workspace. */
  sourceFile: string
  /** Texto do documento-fonte; null quando ainda não existe. */
  source: string | null
}

/** Lê o modelo e o documento-fonte do projeto. Nada aqui falha por arquivo ausente. */
export async function loadDocsProject(dir: string): Promise<DocsProject> {
  const configIssues: DocsProject['configIssues'] = []
  let config: DocsConfig = {}
  let configExists = false
  let text: string | null = null
  try {
    text = await readFile(resolve(dir, DOCS_CONFIG_FILE), 'utf8')
    configExists = true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') configIssues.push({ file: DOCS_CONFIG_FILE, message: (err as Error).message })
  }
  if (text !== null) {
    try {
      const result = validateDocsConfig(JSON.parse(text))
      if (result.ok) config = result.value
      else for (const i of result.issues) configIssues.push({ file: DOCS_CONFIG_FILE, message: `${i.path || '/'}: ${i.message}` })
    } catch (err) {
      configIssues.push({ file: DOCS_CONFIG_FILE, message: `JSON inválido (${(err as Error).message})` })
    }
  }
  const sourceFile = normalizeRel(config.source ?? DEFAULT_DOCS_SOURCE)
  let source: string | null = null
  try {
    source = await readWorkspaceText(dir, sourceFile)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') configIssues.push({ file: sourceFile, message: (err as Error).message })
  }
  return { config, configExists, configIssues, sourceFile, source }
}

/** Documento-fonte de partida, quando o projeto ainda não tem um (editor, vvpost docs init, MCP). */
export const DOCS_STARTER_SOURCE = `## Visão geral

Escreva aqui o que a API faz, para quem ela existe e como começar. Tudo o que está entre
\`{{> ... }}\` é montado a partir do projeto: digite \`{{>\` no editor para ver as opções, ou use **Inserir**.

{{> summary}}

{{> map}}

## Ambientes

{{> environments}}

{{> variables}}

## Referência

{{> reference}}
`

/** Modelo validado pelo schema docs.json; erro com todos os problemas. */
export function parseDocsConfig(config: unknown): DocsConfig {
  const result = validateDocsConfig(config ?? {})
  if (!result.ok) throw new DocsError(`modelo inválido: ${result.issues.map((i) => `${i.path || '/'} ${i.message}`).join('; ')}`)
  return result.value
}

/**
 * Grava num temporário ao lado e troca pelo nome final: quem lê no meio (o observador do workspace,
 * o CLI, um editor, o E2E) vê o arquivo antigo ou o novo, nunca um vazio ou cortado. O `.tmp` fica
 * fora do que o observador avisa.
 */
async function writeAtomic(path: string, text: string): Promise<void> {
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(tmp, text)
  try {
    await rename(tmp, path)
  } catch (err) {
    await rm(tmp, { force: true })
    throw err
  }
}

/**
 * Grava o modelo (vvpost.docs.json, com o $schema) e o documento-fonte, para o app, o CLI e o
 * MCP. Os dois vão para o Git: nada com valor de segredo do workspace é gravado, e nenhum
 * caminho sai do workspace.
 */
export async function writeDocsProject(ws: LoadedWorkspace, draft: { config: unknown; source: string }): Promise<{ files: string[]; config: DocsConfig }> {
  const config = parseDocsConfig(draft.config)
  if (typeof draft.source !== 'string') throw new DocsError('o documento-fonte precisa ser texto')
  if (Buffer.byteLength(draft.source) > MAX_SOURCE_BYTES) throw new DocsError('o documento passa de 1 MB')
  const { $schema: _schema, ...fields } = config
  const json = `${JSON.stringify({ $schema: SchemaId.Docs, ...fields }, null, 2)}\n`
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  if (sanitizer.leaks(draft.source) || sanitizer.leaks(json)) throw new DocsError('o documento tem o valor de um segredo do workspace; nada foi gravado')
  const sourceFile = normalizeRel(config.source ?? DEFAULT_DOCS_SOURCE)
  const [configPath, sourcePath] = await Promise.all([workspaceWritePath(ws.dir, DOCS_CONFIG_FILE), workspaceWritePath(ws.dir, sourceFile)])
  await writeAtomic(configPath, json)
  await writeAtomic(sourcePath, draft.source.endsWith('\n') ? draft.source : `${draft.source}\n`)
  return { files: [DOCS_CONFIG_FILE, sourceFile], config }
}

/**
 * Uma página de documentação do projeto (docs/**.md): visão geral, arquitetura, guias. O
 * documento do projeto junta as páginas com {{> include docs/pagina.md}}, em vez de .md soltos.
 * Texto vazio apaga a página. Recusa caminho fora de docs/, a doc dos conectores (essa é do
 * conector) e valor de segredo do workspace.
 */
export async function writeDocsPage(ws: LoadedWorkspace, file: string, markdown: string): Promise<{ file: string; deleted: boolean }> {
  const rel = normalizeRel(file)
  if (!(/^docs\/.+\.(md|mmd)$/i.test(rel) || WIDGET_FILE.test(rel)) || rel.startsWith('docs/../')) {
    throw new DocsError(`páginas ficam em docs/ e terminam em .md (ou .mmd, um diagrama, ou .html em docs/widgets/, um bloco vivo) ("${file}")`)
  }
  if (WIDGET_FILE.test(rel) && Buffer.byteLength(markdown) > MAX_WIDGET_BYTES) throw new DocsError(`o bloco vivo passa de ${MAX_WIDGET_BYTES / 1024} KB`)
  if (/\.connector\.vvpost\.md$/i.test(rel)) throw new DocsError('a documentação de um conector é escrita no próprio conector')
  if (typeof markdown !== 'string') throw new DocsError('a página precisa ser texto')
  if (Buffer.byteLength(markdown) > MAX_SOURCE_BYTES) throw new DocsError('a página passa de 1 MB')
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  if (sanitizer.leaks(markdown)) throw new DocsError('a página tem o valor de um segredo do workspace; nada foi gravado')
  const path = await workspaceWritePath(ws.dir, rel)
  if (markdown === '') {
    await rm(path, { force: true })
    return { file: rel, deleted: true }
  }
  await writeAtomic(path, markdown.endsWith('\n') ? markdown : `${markdown}\n`)
  return { file: rel, deleted: false }
}

/**
 * Caminho absoluto de um arquivo do workspace, recusando o que sai dele (absoluto, "..",
 * link simbólico para fora). O documento pode vir de um repositório qualquer.
 */
export async function resolveWorkspaceFile(dir: string, rel: string): Promise<string> {
  if (!rel || isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.includes('\0')) throw new DocsError(`caminho inválido "${rel}"`)
  const root = await realpath(dir)
  const target = resolve(root, rel)
  const inside = (path: string) => {
    const r = relative(root, path)
    return r !== '' && !r.startsWith('..') && !isAbsolute(r)
  }
  if (!inside(target)) throw new DocsError(`"${rel}" fica fora do workspace`)
  let real: string
  try {
    real = await realpath(target)
  } catch (err) {
    throw Object.assign(new DocsError(`"${rel}" não existe no workspace`), { code: (err as NodeJS.ErrnoException).code })
  }
  if (!inside(real)) throw new DocsError(`"${rel}" aponta para fora do workspace`)
  return real
}

export async function readWorkspaceText(dir: string, rel: string): Promise<string> {
  const path = await resolveWorkspaceFile(dir, rel)
  const info = await stat(path)
  if (!info.isFile()) throw new DocsError(`"${rel}" não é um arquivo`)
  if (info.size > MAX_SOURCE_BYTES) throw new DocsError(`"${rel}" passa de 1 MB`)
  return readFile(path, 'utf8')
}

/** A pasta do Compartilhado (a raiz do workspace) quando `dir` é um projeto, ou null. */
const sharedRoot = (dir: string): string | null => (isProjectDir(dir) ? dirname(resolve(dir)) : null)

/**
 * O arquivo que uma página cita, onde ele está: `/x` é do Compartilhado; o resto é do projeto e, quando o projeto não
 * tem e a página está num projeto, do Compartilhado (volta com a `/` na frente). Como o logo e os modelos de página:
 * o projeto sobrepõe o que é comum. Fora de um workspace com projetos, `/x` é `x` da raiz.
 */
export async function locateDocFile(dir: string, rel: string): Promise<string> {
  if (isPluginPath(rel)) return rel
  const shared = sharedRoot(dir)
  // Fora de um workspace com projetos, a raiz é a do workspace: `/x` é `x`, como sempre foi.
  if (!shared) return rel.replace(/^\/+/, '')
  if (isSharedPath(rel)) return rel
  try {
    await resolveWorkspaceFile(dir, rel)
    return rel
  } catch (err) {
    if ((err as { code?: string }).code !== 'ENOENT') throw err
  }
  try {
    await resolveWorkspaceFile(shared, rel)
    return `/${rel}`
  } catch {
    return rel
  }
}

/**
 * O texto de um arquivo citado por uma página: o caminho com `/` na frente é do Compartilhado (locateDocFile), o com
 * `plugin:<id>/` na frente é da pasta de documentação do plugin (plugin-files.ts).
 */
export async function readDocText(dir: string, rel: string): Promise<string> {
  if (isPluginPath(rel)) return readPluginText(rel, MAX_SOURCE_BYTES)
  if (!isSharedPath(rel)) return readWorkspaceText(dir, rel)
  const shared = sharedRoot(dir)
  if (!shared) throw new DocsError(`"${rel}" é do Compartilhado, mas a página não está num projeto; tire a / do começo`)
  return readWorkspaceText(shared, rel.slice(1))
}

const LOGO_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  gif: 'image/gif'
}

/** O logo do modelo como data: URL (a página do PDF não carrega nada de fora). */
export async function readDocsLogo(dir: string, rel: string): Promise<string> {
  const type = LOGO_TYPES[/\.([A-Za-z]+)$/.exec(rel)?.[1]?.toLowerCase() ?? '']
  if (!type) throw new DocsError(`o logo "${rel}" precisa ser PNG, JPEG, SVG, WebP ou GIF`)
  // Num projeto de um workspace, o logo que não está no projeto vem do Compartilhado (a raiz):
  // a marca fica num lugar só e vale para todos os projetos.
  const path = await resolveWorkspaceFile(dir, rel).catch(async (err: DocsError & { code?: string }) => {
    if (err.code !== 'ENOENT' || !isProjectDir(dir)) throw err
    return resolveWorkspaceFile(dirname(resolve(dir)), rel)
  })
  const info = await stat(path)
  if (!info.isFile()) throw new DocsError(`"${rel}" não é um arquivo`)
  if (info.size > MAX_LOGO_BYTES) throw new DocsError(`o logo "${rel}" passa de 1 MB`)
  return `data:${type};base64,${(await readFile(path)).toString('base64')}`
}

/**
 * Onde gravar um arquivo do workspace (o modelo ou o documento-fonte): cria a pasta e recusa o
 * que cairia fora dele, inclusive por link simbólico.
 */
export async function workspaceWritePath(dir: string, rel: string): Promise<string> {
  const clean = normalizeRel(rel)
  if (!clean || clean.startsWith('..') || isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.includes('\0')) {
    throw new DocsError(`caminho inválido "${rel}"`)
  }
  const root = await realpath(dir)
  const target = resolve(root, clean)
  await mkdir(dirname(target), { recursive: true })
  const parent = await realpath(dirname(target))
  const inside = (path: string) => {
    const r = relative(root, path)
    return r === '' || (!r.startsWith('..') && !isAbsolute(r))
  }
  if (!inside(parent)) throw new DocsError(`"${rel}" fica fora do workspace`)
  const real = await realpath(target).catch(() => target)
  if (!inside(dirname(real)) || real === root) throw new DocsError(`"${rel}" aponta para fora do workspace`)
  return target
}

const IMAGE = /\.(png|jpe?g|svg|webp|gif)$/i
/** Arquivos Markdown lidos para listar as seções; o resto aparece sem seções. */
const MAX_LISTED_MARKDOWN = 300

export interface DocsMarkdownFile {
  file: string
  /** Seções que dá para incluir com {{> include arquivo#id}}. */
  sections: { id: string; title: string; level: number }[]
  /**
   * Tradução de outra página (`pagina.en.md`): o idioma, a página nativa e se ficou para trás (a
   * nativa mudou depois dela, ou ela nunca foi marcada). `missing`: a página nativa não existe.
   */
  translationOf?: { native: string; lang: string; stale?: boolean; missing?: boolean }
  /** A base que a página estende (`extends:` no cabeçalho), já como caminho do workspace (`/docs/x.md` no Compartilhado). */
  extends?: string
}

/**
 * Arquivos do workspace que o editor oferece: os Markdown que podem ser incluídos (as docs dos
 * conectores entre eles), com as seções, e as imagens que servem de logo.
 */
export async function listDocsFiles(dir: string): Promise<{ markdown: DocsMarkdownFile[]; images: string[]; diagrams: string[]; artifacts: string[] }> {
  const root = resolve(dir)
  const all = await findFiles(root, '')
  const rel = (path: string) => relative(root, path).split(sep).join('/')
  const markdown: DocsMarkdownFile[] = []
  for (const path of all.filter((f) => /\.md$/i.test(f))) {
    let sections: DocsMarkdownFile['sections'] = []
    let base: string | undefined
    if (markdown.length < MAX_LISTED_MARKDOWN) {
      try {
        if ((await stat(path)).size <= MAX_SOURCE_BYTES) {
          const text = await readFile(path, 'utf8')
          sections = markdownSections(text)
          await loadDocTypes(text)
          const ext = extendsOf(text)
          if (ext) base = extendsPath(ext.target, rel(path))
        }
      } catch {
        // arquivo sumiu ou sem permissão: entra sem seções
      }
    }
    const tr = parseTranslation(rel(path))
    markdown.push({ file: rel(path), sections, ...(tr && { translationOf: tr }), ...(base && { extends: base }) })
  }
  // Cada tradução contra a página nativa de agora: velha, em dia ou sem nativa.
  const listed = new Set(markdown.map((m) => m.file))
  for (const m of markdown) {
    const tr = m.translationOf
    if (!tr) continue
    if (!listed.has(tr.native)) {
      tr.missing = true
      continue
    }
    try {
      const [own, native] = await Promise.all([readFile(join(root, m.file), 'utf8'), readFile(join(root, tr.native), 'utf8')])
      if (isStaleTranslation(own, native)) tr.stale = true
    } catch {
      // sumiu entre a lista e a leitura: fica sem a marca
    }
  }
  return { markdown, artifacts: all.map(rel).filter(f => ARTIFACT_FILE.test(f)).sort(), images: all.filter((f) => IMAGE.test(f)).map(rel), diagrams: all.filter((f) => /\.mmd$/i.test(f)).map(rel) }
}

/** Uma tradução do projeto (página, documento do projeto, diagrama ou doc de conector) e o estado dela. */
export interface TranslationStatus {
  file: string
  native: string
  lang: string
  /** A página nativa mudou depois da tradução (ou ela nunca foi marcada). */
  stale?: boolean
  /** A página nativa não existe. */
  missing?: boolean
}

/**
 * As traduções do projeto contra as páginas nativas de agora: o mesmo que o lint confere
 * (doc-translation-stale e doc-translation-orphan), para o MCP e o app dizerem o que ficou para trás.
 */
export async function listTranslations(dir: string, listed?: { markdown: DocsMarkdownFile[]; diagrams: string[] }): Promise<TranslationStatus[]> {
  const files = listed ?? (await listDocsFiles(dir))
  const root = resolve(dir)
  const out: TranslationStatus[] = files.markdown.flatMap((m) => (m.translationOf ? [{ file: m.file, ...m.translationOf }] : []))
  const all = new Set(files.diagrams)
  for (const file of files.diagrams) {
    const tr = parseTranslation(file)
    if (!tr) continue
    const status: TranslationStatus = { file, ...tr }
    if (!all.has(tr.native)) status.missing = true
    else {
      try {
        const [own, native] = await Promise.all([readFile(join(root, file), 'utf8'), readFile(join(root, tr.native), 'utf8')])
        if (isStaleTranslation(own, native)) status.stale = true
      } catch {
        // sumiu entre a lista e a leitura
      }
    }
    out.push(status)
  }
  return out.sort((a, b) => a.file.localeCompare(b.file))
}

/** Títulos de um Markdown com a âncora que o {{> include arquivo#âncora}} aceita. */
export function markdownSections(markdown: string): { id: string; title: string; level: number }[] {
  const slugs = new Map<string, number>()
  return headingsOf(markdown.replace(/\r\n?/g, '\n')).map((h) => {
    const base = slugBase(plainHeading(h.text))
    const n = slugs.get(base) ?? 0
    slugs.set(base, n + 1)
    return { id: h.anchor ?? (n ? `${base}-${n}` : base), title: h.text, level: h.level }
  })
}

/**
 * As seções de um Markdown com as linhas (a partir de 0): `start` é a do título, `body` vai até o próximo título de
 * qualquer nível (o texto só desta seção) e `end` até o próximo do mesmo nível ou acima (com as subseções). A âncora é
 * a mesma de markdownSections e do {{> include}}.
 */
export function sectionRanges(markdown: string): { id: string; title: string; level: number; start: number; body: number; end: number }[] {
  const text = markdown.replace(/\r\n?/g, '\n')
  const total = text.split('\n').length
  const heads = headingsOf(text)
  const slugs = new Map<string, number>()
  return heads.map((h, i) => {
    const base = slugBase(plainHeading(h.text))
    const n = slugs.get(base) ?? 0
    slugs.set(base, n + 1)
    const next = heads.slice(i + 1).find((x) => x.level <= h.level)
    return {
      id: h.anchor ?? (n ? `${base}-${n}` : base),
      title: plainHeading(h.text).trim(),
      level: h.level,
      start: h.index,
      body: heads[i + 1]?.index ?? total,
      end: next?.index ?? total
    }
  })
}

export interface DocDiagnostic {
  /** Arquivo do problema, relativo ao workspace. */
  file: string
  line: number
  severity: 'error' | 'warning'
  message: string
}

export interface ComposedDocs {
  title: string
  /** O .md completo: título, sumário e corpo. */
  markdown: string
  /** O que vai para o PDF: o mesmo, sem o bloco de título quando o modelo tem capa (a capa o traz). */
  printMarkdown: string
  diagnostics: DocDiagnostic[]
  /** Arquivos incluídos com {{> include}}. */
  includes: string[]
  /** Idioma em que o documento foi montado (o nativo, sem lang). */
  lang: string
  /** Montando noutro idioma: os arquivos que entraram no idioma nativo, por não terem tradução. */
  untranslated: string[]
  /**
   * Com a opção sourceMap: para cada linha do printMarkdown, a linha (a partir de 1) do
   * documento-fonte de onde ela veio; 0 nas linhas que a montagem cria (título, sumário). Um trecho
   * de diretiva (include, conector, endpoint) aponta a linha da diretiva. É o que liga a prévia ao
   * texto, como o data-line da prévia de Markdown do VS Code.
   */
  sourceLines?: number[]
  /**
   * O documento-fonte estende uma página-base ({{> extends base.md}}): cada seção do nível de cima com a origem
   * (herdada da base, reescrita aqui ou só desta página) e o arquivo de onde o texto veio. O app mostra no editor.
   */
  sections?: PageSection[]
  /**
   * O documento é de um tipo de plugin que traz o formato da saída (contributes.docTypes[].output): o modelo que vale
   * para a visualização, a Página paginada e o PDF, com o do tipo por baixo do vvpost.docs.json. Sem ele, o modelo
   * passado em `config`.
   */
  output?: { config: DocsConfig; type: string; fields: string[] }
}

export interface ComposeOptions extends GenerateDocsOptions {
  /** Compartilhado apenas por páginas da mesma geração e do mesmo projeto. */
  batchFacts?: { read?: Promise<import('./facts/read').RepoFacts & { root: string }> }
  /** Texto do documento-fonte (o do editor, salvo ou não). */
  source: string
  /** Onde o documento-fonte fica, para as mensagens e as inclusões relativas. */
  sourceFile?: string
  config?: DocsConfig
  /**
   * Marca cada diagrama escrito com a origem (`%% vvpost:origem arquivo:linha`, um comentário que o
   * Mermaid ignora), para o app abrir o diagrama no editor e gravar de volta no lugar certo.
   */
  diagramOrigins?: boolean
  /** Devolve o sourceLines (a linha do documento-fonte de cada linha do printMarkdown), para o editor. */
  sourceMap?: boolean
  /**
   * Só a página, como escrita, com as diretivas no lugar: sem o bloco de título, o sumário, a numeração e sem juntar
   * linhas em branco. Uma página sem diretiva sai igual ao arquivo. É o que gera os arquivos do repositório
   * (vvpost docs files), onde o .md gerado tem de ser o que a pessoa escreveu.
   */
  bare?: boolean
  /**
   * Monta noutro idioma: cada página incluída e cada diagrama entram pela tradução
   * (`pagina.<idioma>.md`) quando ela existe, e pelo nativo quando não existe (o que fica em
   * `untranslated`). Um sourceFile que já é tradução (`docs/projeto.en.md`) dá o idioma sozinho.
   */
  lang?: string
}

/**
 * Um {{> tipo argumento}} sozinho na linha. Os tipos: summary, map, environments, variables,
 * flows, reference, issues, connector <id>, endpoint <conector>/<endpoint>,
 * request <conector>/<endpoint>/<cenário> e include <arquivo.md>[#seção].
 */
const DIRECTIVE = /^\s{0,3}\{\{>\s*([A-Za-z0-9-]+)(?:\s+(.*?))?\s*\}\}\s*$/
const LOOSE_DIRECTIVE = /\{\{>/
/** Uma citação de fato do backend em código inline (`table:fila`); a lista certa dos tipos está em facts/docs. */
const MAY_CITE_FACT = /`(?:table|view|column|migration|config|queue|job|permission|database|dependency|infra|error|integration|schedule):/
const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const ANCHOR = /\s*\{#([A-Za-z0-9_][A-Za-z0-9_.-]*)\}\s*$/

const MERMAID_FENCE = /^\s{0,3}(`{3,}|~{3,})\s*mermaid\s*$/i

const SIMPLE_KINDS = new Set(['summary', 'map', 'c4', 'environments', 'variables', 'flows', 'reference', 'issues', 'deprecations'])

/** Exemplos de cada diretiva, para mensagens de erro e para o autocomplete do editor. */
export const DOC_DIRECTIVES: readonly { kind: string; usage: string; description: string }[] = [
  { kind: 'summary', usage: '{{> summary}}', description: 'Números do projeto: conectores, endpoints, requests, fluxos e ambientes' },
  { kind: 'map', usage: '{{> map}}', description: 'Mapa do projeto (herança, endpoints e fluxos)' },
  { kind: 'c4', usage: '{{> c4}}', description: 'Diagrama C4 de contexto gerado do catálogo: o projeto, os conectores por família e os fluxos que chamam cada um. {{> c4 containers}} desenha os contêineres (compose, Dockerfiles, bancos, filas e as APIs que cada um chama) e {{> c4 components <pasta>}} as áreas da pasta como componentes' },
  { kind: 'environments', usage: '{{> environments}}', description: 'Tabela de ambientes' },
  { kind: 'variables', usage: '{{> variables}}', description: 'Variáveis usadas, com o valor por ambiente (segredos só pelo nome)' },
  { kind: 'flows', usage: '{{> flows}}', description: 'Fluxos do projeto' },
  { kind: 'reference', usage: '{{> reference}}', description: 'Referência completa: todos os conectores e endpoints' },
  { kind: 'deprecations', usage: '{{> deprecations}}', description: 'Endpoints obsoletos do catálogo (deprecated), com o dia em que saem do ar (sunset) e para onde migrar (successor)' },
  { kind: 'issues', usage: '{{> issues}}', description: 'Avisos do workspace (arquivos ignorados, herança quebrada)' },
  { kind: 'connector', usage: '{{> connector <id>}}', description: 'Um conector com a herança, a auth e os endpoints' },
  { kind: 'endpoint', usage: '{{> endpoint <conector>/<endpoint>}}', description: 'Um endpoint com headers, corpo, cenários e fluxos' },
  { kind: 'request', usage: '{{> request <conector>/<endpoint>/<cenário>}}', description: 'Uma request (cenário) com overrides e asserções' },
  { kind: 'schema', usage: '{{> schema <banco>[/<tabela>]}}', description: 'O schema de um banco, de databases/<banco>.schema.json: o diagrama ER (Mermaid) do banco inteiro ou de um esquema, ou uma tabela com as colunas e as tabelas ligadas a ela' },
  { kind: 'query', usage: '{{> query <banco>/<consulta>}}', description: 'Uma consulta salva de um banco: o SQL, os parâmetros com o valor salvo, as variáveis e se lê ou escreve (na tela, com o botão Testar)' },
  { kind: 'include', usage: '{{> include <arquivo.md>#<seção>}}', description: 'Trecho de outro Markdown do workspace (a seção pelo título ou {#id})' },
  { kind: 'cell', usage: CELL_USAGE, description: 'O texto de uma linha de tabela pela chave (o id da mensagem, o código), também no meio da linha e dentro de outra tabela' },
  { kind: 'value', usage: '{{> value <arquivo.json>#<caminho> [raw|major|version|number|pt]}}', description: 'Um valor de um arquivo JSON do repositório no meio do texto (a meta do perf-budgets.json, a versão do engines do package.json), para o número da documentação não divergir do arquivo que manda nele' },
  { kind: 'table', usage: '{{> table <arquivo.json>#<caminho>}}', description: 'Uma tabela de um arquivo JSON do repositório (lista de listas com o cabeçalho na primeira, ou lista de objetos), para a tabela da documentação sair do arquivo que um script grava, como os números do benchmark' },
  { kind: 'tokens', usage: '{{> tokens <grupo>}}', description: 'Tokens da marca de brand/*.tokens.json (todos ou só o grupo, ex.: color), com os valores por modo' },
  { kind: 'contrast', usage: '{{> contrast}}', description: 'Pares de contraste da marca em cada modo, com a razão WCAG e se passam' },
  { kind: 'changes', usage: '{{> changes <versão>}}', description: 'Mudanças de contrato desde uma versão do Git (tag ou commit), tiradas do catálogo: as quebras (endpoint que saiu, caminho, campo obrigatório novo, campo que sumiu da resposta) e o resto' },
  { kind: 'codemap', usage: '{{> codemap <pasta>}}', description: 'Mapa do código: uma linha por área (cada pasta dentro da pasta do repositório) com os arquivos de código dela' },
  { kind: 'facts', usage: '{{> facts <tipo> [prefixo]}}', description: 'Fatos do backend lidos do código e do schema guardado dos bancos: table, view, column, migration, config, queue, job, permission, database, dependency, infra (Terraform e templates da AWS), error ou um tipo de facts no vvpost.docs.json, com o detalhe e o arquivo (cite um só no texto com `<tipo>:<nome>`)' },
  { kind: 'events', usage: '{{> events [channels|messages|events|webhooks]}}', description: 'Mensageria lida do código e da IaC: cada fila ou tópico com quem publica, quem consome, as mensagens e o recurso que o cria; os campos de cada mensagem; os eventos de domínio e os webhooks emitidos (cite um com `publish:<canal>`, `message:<tipo>` ou `webhook:<evento>`)' },
  { kind: 'security', usage: '{{> security [summary|trend|coverage|requirements|compliance|exceptions|trace|triage|policy|controls|history|changes|references|findings|finding <id>|evidence <id>] [snapshot]}}', description: 'Relatório do VVPost Security com revisão, política, evidências e histórico. snapshot lê docs/security.json.' },
  { kind: 'access', usage: '{{> access [prefixo]}}', description: 'Acesso por rota lido do código: os esquemas de autenticação e uma linha por rota com o que ela exige (política, papel, permissão, login, anônima), com uma coluna por papel quando o projeto tem papéis (facts.roles no vvpost.docs.json)' },
  { kind: 'integrations', usage: '{{> integrations [prefixo]}}', description: 'Integrações externas lidas do código: cada cliente HTTP tipado (AddHttpClient, Refit, Feign, axios, httpx) e SDK (S3, SMTP, push, pagamento, IA) com a tecnologia, a base (chave de configuração ou host) e o conector do catálogo que descreve a API (cite uma com `integration:<nome>`)' },
  { kind: 'jobs', usage: '{{> jobs [prefixo]}}', description: 'Jobs do código com quando rodam: o intervalo do PeriodicTimer, o cron do código (@Scheduled, Hangfire, Quartz, TimerTrigger, node-cron, Celery beat) e o da IaC que os dispara (EventBridge, Cloud Scheduler, CronJob do Kubernetes), legível e com o fuso (cite um com `job:<nome>` ou `schedule:<nome>`)' },
  { kind: 'flags', usage: '{{> flags [prefixo]}}', description: 'Feature flags lidas do código (a seção de flags da configuração, IFeatureManager, OpenFeature, LaunchDarkly, Unleash, GrowthBook, FEATURE_X) com o valor ligado ou desligado em cada ambiente (appsettings.<Ambiente>.json, application-<perfil>.yml, .env.<ambiente>, compose e Kubernetes), sem segredo (cite uma com `flag:<nome>`)' },
  { kind: 'limits', usage: '{{> limits [rate-limit|cache]}}', description: 'Políticas de limite de requisição (AddRateLimiter, express-rate-limit, Throttler, slowapi, Resilience4j) e caches (IMemoryCache, IDistributedCache, Redis, OutputCache, @Cacheable) lidos do código, com as requisições e a janela, o tempo de vida e as rotas que pedem cada um (cite com `rate-limit:<nome>` ou `cache:<chave>`)' },
  { kind: 'observability', usage: '{{> observability [metrics|spans|logs|alerts|vvcloud|dashboards|slos]}}', description: 'Observabilidade lida do código e da configuração: métricas (Meter, prom-client, Micrometer, OpenTelemetry), spans (ActivitySource, tracer), eventos de log estruturado (LoggerMessage), regras de alerta do Prometheus, dashboards do Grafana, SLOs (OpenSLO, Sloth) e os sinais do VVCloud que vigiam o app (com o limite e a ferramenta do MCP do VVCloud que os mostra ao vivo), para a página `type: runbook` (cite com `metric:<nome>`, `alert:<nome>`...)' },
  { kind: 'errors', usage: '{{> errors [prefixo]}}', description: 'Códigos de erro que o código devolve (a classe de erro, o campo de código, o type do ProblemDetails) com as respostas do catálogo que os mostram (cite um com `error:<código>`)' },
  { kind: 'states', usage: '{{> states [prefixo]}}', description: 'Estados do domínio: os enums de status, situação, estado e fase do código, do Prisma, do SQL e do GraphQL, com os valores e as respostas do catálogo que os trazem (cite um com `state:<nome>`)' },
  { kind: 'req', usage: '{{> req <id>}}', description: 'Um requisito (página de docs/ com `type: requirement` e `id` no cabeçalho): o título, o enunciado e os cenários e fluxos que o provam (`requirements: [id]` no teste)' },
  { kind: 'pages', usage: '{{> pages type=<tipo> [chave=valor ...] [sort=<chave>] [columns=<a,b>]}}', description: 'Tabela das páginas de docs/ cujo cabeçalho casa com os filtros (type=adr status=accepted, type=requirement proven=no, file=docs/services/; a|b é um ou outro, * é ter a chave, != tira), com o título e as colunas pedidas' },
  { kind: 'diagram', usage: '{{> diagram <arquivo.mmd>}}', description: 'Diagrama Mermaid guardado num arquivo .mmd do workspace (o editor de diagramas cria e edita)' },
  { kind: 'widget', usage: WIDGET_USAGE, description: 'Bloco vivo: HTML e JavaScript de docs/widgets/<nome>.html rodando isolado na página (sem rede e sem acesso ao app), com os parâmetros em vvpost.params, um JSON do repositório em vvpost.data (data=<arquivo.json>#<caminho>), um arquivo do repositório em vvpost.asset (asset=<arquivo>, até 4 MB) e bibliotecas .js de uma pasta widgets/ embutidas antes do HTML (lib=<a.js>,<b.js>, até 2 MB); /docs/widgets/... vale para todos os projetos' }
]

/**
 * Documento do projeto a partir do documento-fonte em Markdown: o texto escrito, com os
 * trechos gerados ({{> endpoint ...}}, {{> connector ...}}, {{> map}}...) e os trechos de outras
 * docs ({{> include ...}}) no lugar das diretivas, os títulos dos trechos encaixados abaixo do
 * título em que estão, numeração e sumário pelo modelo. Problemas viram diagnósticos com a
 * linha (e um aviso no próprio documento), sem derrubar o resto.
 *
 * Os trechos gerados vêm do mesmo modelo da documentação rica, já sanitizado; o texto final
 * também passa pelo Secret Sanitizer e é recusado se ainda tiver um valor conhecido.
 */
export async function composeDocumentation(
  ws: LoadedWorkspace,
  flows: FlowCatalog,
  options: ComposeOptions
): Promise<ComposedDocs> {
  // O formato que um tipo de plugin traz fica por baixo do modelo do projeto (type-output.ts); a página do repositório
  // (bare) sai como foi escrita.
  const typeOutput = options.bare ? null : await typeOutputConfig(options.config ?? {}, options.source)
  const config = typeOutput?.config ?? options.config ?? {}
  let sourceFile = normalizeRel(options.sourceFile ?? config.source ?? DEFAULT_DOCS_SOURCE)
  let source = options.source
  const nativeLang = normalizeLanguage(config.language ?? '') ?? DEFAULT_DOCS_LANGUAGE
  const asked = options.lang ?? parseTranslation(sourceFile)?.lang
  const lang = asked && !sameLanguage(asked, nativeLang) ? (normalizeLanguage(asked) ?? nativeLang) : null
  const untranslated = new Set<string>()
  /** O texto no idioma da montagem: a tradução quando existe, o nativo quando não. */
  const readLocalized = async (rel: string): Promise<string> => {
    if (lang && !parseTranslation(rel)) {
      try {
        return stripTranslationMark(await readDocText(ws.dir, translationPath(rel, lang)))
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        untranslated.add(rel)
      }
    }
    return stripTranslationMark(await readDocText(ws.dir, rel))
  }
  /** O caminho que uma página cita, já no lugar certo (projeto ou Compartilhado), recusando o que sai do workspace. */
  const citedPath = async (path: string, from: string): Promise<string> => {
    const rel = extendsPath(path, from)
    if (rel.startsWith('../') || rel === '..' || rel === '') throw new DocsError(`"${path}" fica fora do workspace`)
    return rel === sourceFile ? rel : locateDocFile(ws.dir, rel)
  }
  /** A herança com a mesma regra de caminho: a base que o projeto não tem vem do Compartilhado. */
  const readBase = async (rel: string) => {
    if (rel === sourceFile) return source
    const file = await locateDocFile(ws.dir, rel)
    return { text: await readLocalized(file), file }
  }
  // O documento-fonte também: noutro idioma, a tradução dele (o texto do editor é o do nativo).
  if (lang && !parseTranslation(sourceFile)) {
    const translated = translationPath(sourceFile, lang)
    try {
      source = stripTranslationMark(await readWorkspaceText(ws.dir, translated))
      sourceFile = translated
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      untranslated.add(sourceFile)
    }
  } else source = stripTranslationMark(source)
  // O documento gerado do projeto inteiro: todo trecho sai dele.
  const batchFacts: NonNullable<ComposeOptions['batchFacts']> = options.batchFacts ?? {}
  const loadFacts = () => (batchFacts.read ??= import('./facts/docs').then((m) => m.workspaceFacts(ws)))
  const generated = await generateDocumentation(ws, flows, { kind: 'project' }, { ...options, readFacts: loadFacts, ...(lang ? { lang } : { lang: undefined }), textLang: lang ?? nativeLang })
  const doc = generated.document
  const diagnostics: DocDiagnostic[] = []
  for (const message of typeOutput?.issues ?? []) diagnostics.push({ file: sourceFile, line: 1, severity: 'warning', message })
  const includes = new Set<string>()
  /** As seções do documento-fonte com a origem, quando ele estende uma página-base. */
  const sections: PageSection[] = []

  let brand: Promise<import('../brand/load').BrandLoad> | undefined
  const origin = (file: string, line?: number) => `${DIAGRAM_ORIGIN}${file}${line ? `:${line}` : ''}`
  /** offset: linhas antes do trecho no arquivo (uma seção incluída), para a origem dos diagramas. */
  const expand = async (
    text: string,
    file: string,
    stack: string[],
    baseLevel: number,
    offset = 0,
    track?: (index: number, line: number) => void,
    /** O nível do título de cima do trecho incluído: os títulos descem depois da herança (a base casa com a página). */
    top?: number
  ): Promise<string[]> => {
    const out: string[] = []
    let fence: string | null = null
    // Nível do último título: o trecho incluído fica abaixo dele.
    let context = baseLevel
    // Página com `extends: base.md` no cabeçalho: a base com as seções que a página reescreve; cada linha sabe de onde
    // veio. O cabeçalho (tipo, id, status...) é da página e não sai no documento.
    let map: { file: string; line: number }[] | undefined
    await loadDocTypes(text)
    const ext = extendsOf(text)
    if (ext) {
      try {
        const merged = await mergeExtends(text, file, readBase)
        text = merged.text
        map = merged.lines
        for (const b of merged.bases) includes.add(b)
        if (file === sourceFile && !offset) sections.push(...merged.sections)
      } catch (err) {
        if (!(err instanceof ExtendsError)) throw err
        problem(file, ext.line, 'error', err.message, out, true)
      }
    }
    if (!map) text = blankHeader(text)
    // Desce os títulos só agora: com a herança já resolvida, as seções da página casaram com as da base.
    if (top !== undefined) text = shiftHeadings(text, top)
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    let mermaid: { file: string; line: number; lines: string[] } | null = null
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!
      // De onde a linha veio: deste arquivo ou, numa página com extends, da base.
      const at = map?.[i]
      const lf = at?.file ?? file
      const pl = at ? at.line : i + 1
      const ol = at ? at.line : offset + i + 1
      // O que sai daqui até a próxima linha veio desta linha do documento-fonte (a herdada não tem linha nele).
      if (lf === file) track?.(out.length, pl)
      const f = FENCE.exec(line)
      if (fence) {
        if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) {
          fence = null
          // Diagrama escrito que não cabe numa página: o aviso aponta a linha dele.
          const big = mermaid && oversizedDiagram(mermaid.lines.join('\n'))
          if (big) problem(mermaid!.file, mermaid!.line, 'warning', big, out, false)
          mermaid = null
        } else mermaid?.lines.push(line)
        out.push(line)
        continue
      }
      if (f) {
        fence = f[1]!
        if (MERMAID_FENCE.test(line)) mermaid = { file: lf, line: ol, lines: [] }
        out.push(line)
        if (options.diagramOrigins && MERMAID_FENCE.test(line)) out.push(origin(lf, ol))
        continue
      }
      const h = HEADING.exec(line)
      if (h) {
        context = h[1]!.length
        out.push(/\{\{>\s*value\b/.test(line) ? await fillValues(line, lf, pl) : line)
        continue
      }
      const d = DIRECTIVE.exec(line)
      // {{> sumario}} do documento com design: o sumário das páginas sai na montagem do HTML (design-markdown).
      if (d && config.design && d[1]!.toLowerCase() === 'sumario') {
        out.push(line)
        continue
      }
      if (!d || d[1]!.toLowerCase() === 'cell' || d[1]!.toLowerCase() === 'value') {
        // {{> cell ...}} e {{> value ...}} valem no meio da linha (numa célula de tabela); fora do código inline.
        const celled = /\{\{>\s*cell\b/.test(line) ? await fillCells(line, lf, pl) : line
        const filled = /\{\{>\s*value\b/.test(celled) ? await fillValues(celled, lf, pl) : celled
        if (LOOSE_DIRECTIVE.test(filled.replace(/(`+)[\s\S]*?\1/g, ''))) {
          problem(lf, pl, 'warning', 'diretiva {{> ...}} precisa ficar sozinha na linha; o texto ficou como está', out, false)
        }
        // Nos arquivos do repositório (bare) a citação fica como escrita: a página explica a sintaxe com exemplos.
        out.push(options.bare ? filled : await citeFacts(filled, lf, pl, out))
        continue
      }
      // A sintaxe é em inglês; o nome antigo em português segue valendo (o lint doc-syntax-deprecated aponta).
      const canonical = canonicalDirective(d[1]!, d[2] ?? '')
      const kind = canonical.kind
      const extra = splitDirectiveOptions(canonical.arg)
      const arg = extra.arg
      const target = Math.min(6, Math.max(2, context + 1))
      try {
        if (extra.given) {
          if (!HIDE_KINDS.has(kind)) throw new DocsError(`${kind} não aceita hide=: só ${[...HIDE_KINDS].join(', ')}`)
          if (extra.unknown.length || !extra.hide.length) {
            throw new DocsError(
              `${extra.unknown.length ? `hide= não conhece ${extra.unknown.map((u) => `"${u}"`).join(', ')}` : 'hide= sem partes'}; use ${DOC_HIDE_PARTS.map((p) => p.part).join(', ')}, separadas por vírgula`
            )
          }
        }
        if (kind === 'extends') throw new DocsError('a herança vai no cabeçalho da página: --- / extends: <base.md> / ---')
        if (kind === 'include') {
          const piece = await include(arg, lf, stack)
          out.push(...(await expand(piece.text, piece.file, [...stack, piece.key], target - 1, piece.offset, undefined, target)))
          continue
        }
        if (kind === 'diagram') {
          const rel = await diagramPath(arg, lf)
          const code = await readDiagramText(rel)
          includes.add(rel)
          const big = oversizedDiagram(code)
          if (big) problem(rel, 1, 'warning', big, out, false)
          out.push('', '```mermaid', ...(options.diagramOrigins ? [origin(rel)] : []), code.replace(/\s+$/, ''), '```', '')
          continue
        }
        if (kind === 'widget') {
          let args
          try {
            args = parseWidgetArgs(arg)
          } catch (err) {
            if (err instanceof WidgetError) throw new DocsError(err.message)
            throw err
          }
          const rel = await citedPath(args.file, lf)
          if (!WIDGET_FILE.test(isPluginPath(rel) ? `docs/${PLUGIN_REF.exec(rel)?.[2] ?? ''}` : rel.replace(/^\/+/, ''))) throw new DocsError(`widget lê arquivos de docs/widgets/ ("${args.file}")`)
          const html = await readDiagramText(rel)
          if (Buffer.byteLength(html) > MAX_WIDGET_BYTES) throw new DocsError(`"${rel}" passa de ${MAX_WIDGET_BYTES / 1024} KB`)
          includes.add(rel)
          let data: unknown
          if (args.data !== null) {
            const { ValueError, readJsonData } = await import('./value')
            const { codeRoot } = await import('./codemap')
            const root = config.repository ? resolve(ws.dir, config.repository.root ?? '..') : codeRoot(ws.dir, ws.root)
            try {
              data = await readJsonData(root, args.data)
            } catch (err) {
              if (err instanceof ValueError) throw new DocsError(err.message)
              throw err
            }
            if (Buffer.byteLength(JSON.stringify(data) ?? '') > MAX_WIDGET_BYTES) throw new DocsError(`data=${args.data} passa de ${MAX_WIDGET_BYTES / 1024} KB`)
          }
          // lib=: bibliotecas de uma pasta widgets/ (projeto, Compartilhado ou plugin), embutidas antes do HTML, com teto
          // próprio; asset=: um arquivo do repositório inteiro, em vvpost.asset (a malha leve de um modelo).
          const libs: string[] = []
          let libBytes = 0
          for (const lib of args.libs) {
            const at = await citedPath(lib, lf)
            const inner = isPluginPath(at) ? (PLUGIN_REF.exec(at)?.[2] ?? '') : at.replace(/^\/+/, '')
            if (!WIDGET_LIB_FILE.test(inner)) throw new DocsError(`lib= lê arquivos .js de uma pasta widgets/ ("${lib}")`)
            const code = await readDiagramText(at)
            libBytes += Buffer.byteLength(code)
            if (libBytes > MAX_WIDGET_LIB_BYTES) throw new DocsError(`as bibliotecas do bloco (lib=) passam de ${MAX_WIDGET_LIB_BYTES / 1024 / 1024} MB`)
            includes.add(at)
            libs.push(code)
          }
          let asset: { name: string; base64: string } | undefined
          if (args.asset !== null) {
            const { ValueError, readAssetFile } = await import('./value')
            const { codeRoot } = await import('./codemap')
            const root = config.repository ? resolve(ws.dir, config.repository.root ?? '..') : codeRoot(ws.dir, ws.root)
            try {
              const bytes = await readAssetFile(root, args.asset, MAX_WIDGET_ASSET_BYTES)
              asset = { name: args.asset.split('/').pop()!, base64: bytes.toString('base64') }
            } catch (err) {
              if (err instanceof ValueError) throw new DocsError(err.message)
              throw err
            }
          }
          out.push(...widgetBlock(html, { params: args.params, ...(args.data !== null && { data }) }, { libs, ...(asset && { asset }) }))
          continue
        }
        if (kind === 'changes') {
          const { ChangesError, connectorsAtRef, connectorsOnDisk, contractChanges, renderChangesMarkdown } = await import('./changes')
          const { repoRoot } = await import('./codemap')
          if (!arg) throw new DocsError(`changes precisa da versão de antes: ${usage('changes')}`)
          try {
            const before = await connectorsAtRef(repoRoot(ws.root ?? ws.dir), ws.dir, arg)
            out.push('', renderChangesMarkdown(contractChanges(before, await connectorsOnDisk(ws.dir)), arg, doc.lang), '')
          } catch (err) {
            if (err instanceof ChangesError) throw new DocsError(err.message)
            throw err
          }
          continue
        }
        if (kind === 'schema') {
          const { QueryDocError, renderSchemaMarkdown } = await import('./database')
          const { readSchemaSnapshot, schemaFile } = await import('../database/schema')
          const at = arg.indexOf('/')
          const connectorId = (at < 0 ? arg : arg.slice(0, at)).trim()
          const tableArg = at < 0 ? undefined : arg.slice(at + 1).trim()
          if (!connectorId || tableArg === '') throw new DocsError(`use ${usage('schema')}`)
          if (!ws.connectors.has(connectorId)) throw new DocsError(`conector "${connectorId}" não existe no workspace`)
          let schema
          try {
            schema = await readSchemaSnapshot(ws.dir, connectorId)
          } catch (err) {
            throw new DocsError((err as Error).message)
          }
          if (!schema) throw new DocsError(`"${connectorId}" ainda não tem o schema guardado (${schemaFile(connectorId)}): rode vvpost db schema ${connectorId}, ou Atualizar o schema no editor de consultas`)
          includes.add(schemaFile(connectorId))
          try {
            out.push('', shiftHeadings(renderSchemaMarkdown(schema, tableArg, doc.lang, await schemaCodeLookup(loadFacts)), target), '')
          } catch (err) {
            if (err instanceof QueryDocError) throw new DocsError(err.message)
            throw err
          }
          continue
        }
        if (kind === 'query') {
          const { QueryDocError, renderQueryMarkdown } = await import('./database')
          try {
            out.push('', shiftHeadings(renderQueryMarkdown(ws, arg, doc.lang), target), '')
          } catch (err) {
            if (err instanceof QueryDocError) throw new DocsError(err.message)
            throw err
          }
          continue
        }
        if (kind === 'codemap') {
          const { CodeMapError, readCodeMap, renderCodeMapMarkdown, codeRoot } = await import('./codemap')
          if (!arg) throw new DocsError(`codemap precisa da pasta: ${usage('codemap')}`)
          try {
            const areas = await readCodeMap(codeRoot(ws.dir, ws.root), arg)
            if (!areas.length) throw new DocsError(`nenhuma área com código em "${arg}"`)
            out.push('', renderCodeMapMarkdown(areas), '')
          } catch (err) {
            if (err instanceof CodeMapError) throw new DocsError(err.message)
            throw err
          }
          continue
        }
        if (kind === 'table') {
          const { ValueError, readTable } = await import('./value')
          const { codeRoot } = await import('./codemap')
          if (!arg) throw new DocsError(`use ${usage('table')}`)
          const root = config.repository ? resolve(ws.dir, config.repository.root ?? '..') : codeRoot(ws.dir, ws.root)
          try {
            out.push('', await readTable(root, arg), '')
          } catch (err) {
            if (err instanceof ValueError) throw new DocsError(err.message)
            throw err
          }
          continue
        }
        if (kind === 'facts') {
          const { renderFactsMarkdown, CITABLE_KINDS } = await import('./facts/docs')
          if (!arg) throw new DocsError(`facts precisa do tipo: ${usage('facts')}`)
          const md = renderFactsMarkdown(await loadFacts(), arg, doc.lang)
          if (md === null) throw new DocsError(`facts não conhece "${arg.split(/\s+/)[0]}"; use ${[...CITABLE_KINDS, ...(await loadProjectKinds())].join(', ')}`)
          if (!md) throw new DocsError(`nenhum fato "${arg}" no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'events') {
          const { renderEventsMarkdown, EVENT_SECTIONS } = await import('./facts/channels')
          if (arg && !(EVENT_SECTIONS as readonly string[]).includes(arg)) throw new DocsError(`events não conhece "${arg}": use ${usage('events')}`)
          const { workspaceMessaging } = await import('./facts/docs')
          const { model, schemas } = await workspaceMessaging(ws, await loadFacts())
          const md = renderEventsMarkdown(model, schemas, arg || undefined)
          if (!md) throw new DocsError(`nenhuma fila, mensagem${arg ? ` (${arg})` : ''} ou webhook no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'jobs') {
          const { jobsModel, renderJobsMarkdown } = await import('./facts/schedules')
          const md = renderJobsMarkdown(jobsModel((await loadFacts()).facts), doc.lang, arg || undefined)
          if (!md) throw new DocsError(`nenhum job ou agenda${arg ? ` em "${arg}"` : ''} no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'integrations') {
          const { renderIntegrationsMarkdown } = await import('./facts/integrations')
          const { workspaceIntegrations } = await import('./facts/docs')
          const md = renderIntegrationsMarkdown((await workspaceIntegrations(ws, await loadFacts())).model, arg || undefined)
          if (!md) throw new DocsError(`nenhuma integração externa${arg ? ` em "${arg}"` : ''} no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'flags') {
          const { flagsModel, renderFlagsMarkdown } = await import('./facts/flags')
          // O valor por ambiente (flag-value) não é citável: a leitura de sempre não o traz.
          const { workspaceFacts } = await import('./facts/docs')
          const md = renderFlagsMarkdown(flagsModel((await workspaceFacts(ws, { kinds: ['flag-value'] })).facts), arg)
          if (!md) throw new DocsError(`nenhuma feature flag${arg ? ` em "${arg}"` : ''} no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'limits') {
          const { limitsModel, renderLimitsMarkdown, LIMIT_SECTIONS } = await import('./facts/limits')
          if (arg && !(LIMIT_SECTIONS as readonly string[]).includes(arg)) throw new DocsError(`limits não conhece "${arg}": use ${usage('limits')}`)
          const { workspaceAccess } = await import('./facts/docs')
          const { workspaceFacts } = await import('./facts/docs')
          const facts = await workspaceFacts(ws, { kinds: ['rate-limit-ref'] })
          const md = renderLimitsMarkdown(limitsModel(facts.facts, (await workspaceAccess(ws, facts)).routes), arg || undefined)
          if (!md) throw new DocsError(`nenhum limite ou cache${arg ? ` (${arg})` : ''} no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'observability') {
          const { renderObservabilityMarkdown, OBSERVABILITY_SECTIONS } = await import('./facts/observability')
          if (arg && !OBSERVABILITY_SECTIONS[arg]) throw new DocsError(`observability não conhece "${arg}": use ${usage('observability')}`)
          const md = renderObservabilityMarkdown((await loadFacts()).facts, arg || undefined)
          if (!md) throw new DocsError(`nenhuma métrica, span, log, alerta, dashboard ou SLO${arg ? ` (${arg})` : ''} no repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'errors' || kind === 'states') {
          const m = await import('./facts/domain')
          const facts = (await loadFacts()).facts
          const connectors = [...ws.connectors.values()] as unknown as import('./facts/domain').DomainConnector[]
          const md = kind === 'errors' ? m.renderErrorsMarkdown(m.errorsModel(facts, connectors), arg) : m.renderStatesMarkdown(m.statesModel(facts, connectors), arg)
          if (!md) throw new DocsError(`nenhum ${kind === 'errors' ? 'código de erro' : 'estado'}${arg ? ` em "${arg}"` : ''} no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'security') {
          const { securityMarkdown } = await import('./security')
          const { securityReport } = await import('./plugin-folders')
          const snapshot = /(?:^| )snapshot$/.test(arg)
          try {
            const report = snapshot
              ? await (snapshotP ??= readWorkspaceText(ws.dir, 'docs/security.json').then(s => JSON.parse(s) as unknown))
              : await (securityP ??= securityReport(ws.dir))
            if (snapshot) includes.add('docs/security.json')
            out.push('', securityMarkdown(report, arg.replace(/(?:^| )snapshot$/, '')), '')
          } catch (e) {
            throw new DocsError(e instanceof SyntaxError ? 'docs/security.json inválido' : (e as Error).message)
          }
          continue
        }
        if (kind === 'access') {
          const { renderAccessMarkdown } = await import('./facts/access')
          const { workspaceAccess } = await import('./facts/docs')
          const md = renderAccessMarkdown(await workspaceAccess(ws, await loadFacts()), arg)
          if (!md) throw new DocsError(`nenhuma rota${arg ? ` em "${arg}"` : ''} no código do repositório`)
          out.push('', md, '')
          continue
        }
        if (kind === 'pages') {
          const m = await import('./page-list')
          if (!arg) throw new DocsError(`pages precisa de um filtro: ${usage('pages')}`)
          let query
          try {
            query = m.parsePageListQuery(arg)
          } catch (err) {
            if (err instanceof m.PageListError) throw new DocsError(err.message)
            throw err
          }
          const pages = m.selectPages(m.headerPages(await loadHeaderPagesOnce()), query, await provenOnce())
          for (const p of pages) includes.add(p.file)
          out.push('', m.renderPageList(pages, query, doc.lang, await provenOnce()), '')
          continue
        }
        if (kind === 'req') {
          const m = await import('./requirements')
          if (!arg || /\s/.test(arg)) throw new DocsError(`use ${usage('req')}`)
          const reqs = await loadReqs()
          const req = reqs.find((r) => r.id === arg)
          if (!req) throw new DocsError(m.missingRequirementMessage(arg, reqs))
          includes.add(req.file)
          const { plainFlows } = await import('../flows/workspace')
          out.push('', m.renderRequirementMarkdown(req, m.requirementProofs(ws.connectors.values(), plainFlows(flows, ws.flowSources)), doc.lang), '')
          continue
        }
        if (kind === 'tokens' || kind === 'contrast') {
          const { renderContrastMarkdown, renderTokensMarkdown } = await import('../brand/markdown')
          brand ??= (await import('../brand/load')).loadBrand(ws.dir, ws.root ? { root: ws.root } : {})
          const { files } = await brand
          for (const f of files) includes.add(f.file)
          const md = kind === 'tokens' ? renderTokensMarkdown(files, arg) : renderContrastMarkdown(files)
          if (md === null) {
            throw new DocsError(
              !files.length
                ? `${kind} precisa de um arquivo brand/<nome>.tokens.json no projeto (docs/brand.md)`
                : kind === 'tokens'
                  ? `nenhum token${arg ? ` no grupo "${arg}"` : ''} nos arquivos de brand/`
                  : 'nenhum par em $extensions.vvpost.contrast nos arquivos de brand/'
            )
          }
          out.push('', md, '')
          continue
        }
        let fragmentArg = arg
        if (kind === 'c4' && arg) {
          const { c4LevelDiagram, parseC4Level } = await import('./c4-code')
          const level = parseC4Level(arg)
          if (!level) throw new DocsError(`c4 não conhece "${arg}": use {{> c4}}, {{> c4 containers}} ou {{> c4 components <pasta>}}`)
          if (level.level !== 'context') {
            const { CodeMapError } = await import('./codemap')
            try {
              const code = await c4LevelDiagram(ws, flows, level, doc.project.name, doc.lang, loadFacts)
              if (!extra.hide.includes('diagrams')) out.push('', '```mermaid', code, '```', '')
            } catch (err) {
              if (err instanceof CodeMapError) throw new DocsError(err.message)
              throw err
            }
            continue
          }
          fragmentArg = ''
        }
        const fragment = parseFragment(kind, fragmentArg)
        const md = renderDocFragment(doc, fragment, extra.hide)
        if (md === null) throw new DocsError(missing(fragment))
        if (md) out.push('', shiftHeadings(md, target), '')
      } catch (err) {
        if (!(err instanceof DocsError)) throw err
        problem(lf, pl, 'error', err.message, out, true)
      }
    }
    return out
  }

  // As páginas com cabeçalho e os requisitos de docs/, lidos só quando uma página lista ou cita.
  let headerPagesP: Promise<{ file: string; text: string }[]> | undefined
  const loadHeaderPagesOnce = () => (headerPagesP ??= import('./page-list').then((m) => m.loadHeaderPages(ws.dir)))
  const loadReqs = async () => (await import('./requirements')).requirementsOf(await loadHeaderPagesOnce())
  let provenP: Promise<(id: string) => boolean> | undefined
  const provenOnce = () =>
    (provenP ??= Promise.all([import('./requirements'), import('../flows/workspace')]).then(([m, f]) => {
      const ids = new Set(m.requirementProofs(ws.connectors.values(), f.plainFlows(flows, ws.flowSources)).map((p) => p.requirement))
      return (id: string) => ids.has(id)
    }))
  // Os fatos do backend (tabelas, configuração, filas...), lidos do código só quando uma página cita um.
  let securityP: Promise<unknown> | undefined, snapshotP: Promise<unknown> | undefined
  let projectKindsP: Promise<string[]> | undefined
  const loadProjectKinds = () => (projectKindsP ??= import('./facts/docs').then((m) => m.workspaceFactSources(ws.dir)).then((r) => r.kinds, () => []))
  /** Troca cada citação `<tipo>:<nome>` da linha pelo nome; a que não existe no código é erro (o validate quebra). */
  const citeFacts = async (line: string, file: string, lineNo: number, out: string[]): Promise<string> => {
    if (!line.includes('`')) return line
    if (!MAY_CITE_FACT.test(line)) {
      // Os tipos que o projeto declara (facts no vvpost.docs.json): `secao:Tarefas`, `flag:Atividade`.
      const kinds = await loadProjectKinds()
      if (!kinds.some((k) => line.includes(`\`${k}:`))) return line
    }
    const m = await import('./facts/docs')
    const facts = await loadFacts()
    const { text, missing } = m.renderFactCitations(line, facts)
    for (const token of missing) {
      const { message, hint } = m.missingFactMessage(token, facts)
      problem(file, lineNo, 'error', `${message}. ${hint}`, out, false)
    }
    return text
  }

  const problem = (file: string, line: number, severity: DocDiagnostic['severity'], message: string, out: string[], inline: boolean) => {
    diagnostics.push({ file, line, severity, message })
    if (inline) out.push('', `> ⚠️ **${escapeText(file)}:${line}** ${escapeText(message)}`, '')
  }

  /** Troca cada {{> cell ...}} da linha (fora do código inline) pelo texto da célula citada. */
  const fillCells = async (line: string, file: string, lineNo: number): Promise<string> => {
    const code = codeSpans(line)
    let out = ''
    let last = 0
    for (const m of line.matchAll(INLINE_CELL)) {
      const at = m.index ?? 0
      if (code.some(([a, b]) => at >= a && at < b)) continue
      let text: string
      try {
        text = inlineCellText(await cellValue(m[1] ?? '', file))
      } catch (err) {
        if (!(err instanceof DocsError)) throw err
        diagnostics.push({ file, line: lineNo, severity: 'error', message: err.message })
        text = inlineCellText(`⚠️ ${escapeText(err.message)}`)
      }
      out += line.slice(last, at) + text
      last = at + m[0].length
    }
    return out + line.slice(last)
  }

  /** Os arquivos de dados já lidos pelo {{> value}} nesta montagem. */
  const valueFiles = new Map<string, Promise<unknown>>()
  /** Troca cada {{> value ...}} da linha (fora do código inline) pelo valor do arquivo de dados do repositório. */
  const fillValues = async (line: string, file: string, lineNo: number): Promise<string> => {
    const { INLINE_VALUE, ValueError, parseValueRef, readValue } = await import('./value')
    const { codeRoot } = await import('./codemap')
    // A raiz dos arquivos do repositório (repository.root) quando o projeto gera os arquivos; senão, a do código.
    const valueRoot = () => (config.repository ? resolve(ws.dir, config.repository.root ?? '..') : codeRoot(ws.dir, ws.root))
    const code = codeSpans(line)
    let out = ''
    let last = 0
    for (const m of line.matchAll(INLINE_VALUE)) {
      const at = m.index ?? 0
      if (code.some(([a, b]) => at >= a && at < b)) continue
      let text: string
      try {
        text = inlineCellText(await readValue(valueRoot(), parseValueRef(m[1] ?? ''), valueFiles))
      } catch (err) {
        if (!(err instanceof ValueError)) throw err
        diagnostics.push({ file, line: lineNo, severity: 'error', message: err.message })
        text = inlineCellText(`⚠️ ${escapeText(err.message)}`)
      }
      out += line.slice(last, at) + text
      last = at + m[0].length
    }
    return out + line.slice(last)
  }

  const cellValue = async (arg: string, from: string): Promise<string> => {
    const ref = parseCellRef(arg)
    if (typeof ref === 'string') throw new DocsError(ref)
    const path = ref.file || from
    const rel = await citedPath(path, from)
    const read = async () => {
      try {
        return await readLocalized(rel)
      } catch (err) {
        throw new DocsError(`não deu para ler "${rel}": ${(err as Error).message}`)
      }
    }
    let text = rel === sourceFile ? source : await read()
    let body = ref.section ? sectionOf(text, ref.section) : { text, start: 0 }
    // A prévia de uma diretiva só (o hover do editor) monta sem o resto da página: vale o arquivo gravado.
    if (body === null && rel === sourceFile) {
      text = await read().catch(() => '')
      body = sectionOf(text, ref.section)
    }
    if (body === null) throw new DocsError(`seção "${ref.section}" não existe em "${rel}"`)
    if (rel !== sourceFile) includes.add(rel)
    const found = lookupCell(body.text, ref.key, ref.column)
    if ('error' in found) throw new DocsError(`cell ${ref.file}${ref.section ? `#${ref.section}` : ''} ${ref.key}: ${found.error}`)
    return found.value
  }

  const include = async (arg: string, from: string, stack: string[]) => {
    if (!arg) throw new DocsError(`include precisa do arquivo: ${usage('include')}`)
    const hash = arg.indexOf('#')
    const path = hash < 0 ? arg : arg.slice(0, hash)
    const section = hash < 0 ? '' : arg.slice(hash + 1).trim()
    if (!/\.md$/i.test(path)) throw new DocsError(`include aceita só arquivos .md ("${path}")`)
    // Relativo à raiz do workspace; "./x.md" e "../x.md" relativos ao arquivo que inclui.
    const rel = await citedPath(path, from)
    const key = `${rel}#${section}`
    if (stack.includes(key) || (rel === sourceFile && !section)) throw new DocsError(`inclusão circular de "${arg}"`)
    if (stack.length >= MAX_INCLUDE_DEPTH) throw new DocsError(`mais de ${MAX_INCLUDE_DEPTH} inclusões aninhadas`)
    let text: string
    try {
      text = rel === sourceFile ? source : await readLocalized(rel)
    } catch (err) {
      if (err instanceof DocsError) throw err
      throw new DocsError(`não deu para ler "${rel}": ${(err as Error).message}`)
    }
    includes.add(rel)
    // Uma seção de página com extends pode ser herdada: procura no texto já resolvido (a página inteira o expand resolve).
    if (section && (await loadDocTypes(text), extendsOf(text))) {
      try {
        text = (await mergeExtends(text, rel, readBase)).text
      } catch (err) {
        if (err instanceof ExtendsError) throw new DocsError(err.message)
        throw err
      }
    }
    const body = section ? sectionOf(text, section) : { text, start: 0 }
    if (body === null) throw new DocsError(`seção "${section}" não existe em "${rel}"`)
    return { text: body.text, file: rel, key, offset: body.start }
  }

  const diagramPath = async (arg: string, from: string) => {
    if (!arg) throw new DocsError(`diagram precisa do arquivo: ${usage('diagram')}`)
    if (!/\.mmd$/i.test(arg)) throw new DocsError(`diagram aceita só arquivos .mmd ("${arg}")`)
    return citedPath(arg, from)
  }
  const readDiagramText = async (rel: string) => {
    try {
      return await readLocalized(rel)
    } catch (err) {
      if (err instanceof DocsError) throw err
      throw new DocsError(`não deu para ler "${rel}": ${(err as Error).message}`)
    }
  }

  const marks: [number, number][] = []
  const pieces = await expand(source, sourceFile, [`${sourceFile}#`], 0, 0, options.sourceMap ? (index, line) => marks.push([index, line]) : undefined)
  const body = pieces.join('\n')
  if (options.bare) return finishBare(ws, body, diagnostics, includes, lang ?? nativeLang, untranslated, sourceFile)
  const numbered = config.numberHeadings ? numberHeadings(body) : body
  const T = docText(lang ?? nativeLang)
  const title = config.title || T('Documentação de {name}', { name: doc.project.name })
  const titleBlock = renderTitleBlock(title, config, doc, T)
  const withToc = (prefix: string[]) => {
    if (config.toc === false) return numbered
    const toc = renderToc(numbered, prefix, T)
    return toc ? `${toc}\n\n${numbered}` : numbered
  }
  const finish = (text: string) => `${text.replace(/\n{3,}/g, '\n\n').trim()}\n`

  const markdownRaw = finish(`${titleBlock}\n\n${withToc([title])}`)
  // Com design, o documento é diagramado em páginas (::: pagina): a capa, o sumário e o título vêm do design, não da montagem.
  const printRaw = config.design ? finish(numbered) : config.cover === false ? markdownRaw : finish(withToc([]))

  // Documentação é prosa: "Authorization: Bearer" num parágrafo não é credencial (formatos e valores do workspace seguem valendo).
  const sanitizer = createSecretSanitizer({ prose: true })
  sanitizer.addWorkspace(ws)
  const markdown = sanitizer.sanitize(markdownRaw)
  const printMarkdown = sanitizer.sanitize(printRaw)
  if (sanitizer.leaks(markdown) || sanitizer.leaks(printMarkdown)) {
    throw new DocsError('a documentação teria o valor de uma credencial; nada foi gerado')
  }
  if (markdown !== markdownRaw) {
    diagnostics.push({ file: sourceFile, line: 1, severity: 'warning', message: 'o texto tinha valores com cara de segredo; saíram mascarados no documento' })
  }
  const sourceLines = options.sourceMap ? mapSourceLines(pieces, marks, printMarkdown) : undefined
  return { title, markdown, printMarkdown, diagnostics, includes: [...includes], lang: lang ?? nativeLang, untranslated: [...untranslated], ...(sourceLines && { sourceLines }), ...(sections.length && { sections }), ...(typeOutput?.type && { output: { config, type: typeOutput.type, fields: typeOutput.fields } }) }
}

/** O fim da montagem com bare: a página como escrita (o mesmo fim de linha do arquivo), passada pelo Secret Sanitizer. */
function finishBare(ws: LoadedWorkspace, body: string, diagnostics: DocDiagnostic[], includes: Set<string>, lang: string, untranslated: Set<string>, sourceFile: string): ComposedDocs {
  // O texto é o que a pessoa escreveu e vai para o Git como está: nada é mascarado (o exemplo `Bearer abc...` de um
  // guia continua no guia), mas um valor de verdade do cofre do workspace recusa a geração inteira.
  const sanitizer = createSecretSanitizer({ prose: true })
  sanitizer.addWorkspace(ws)
  if (sanitizer.leaks(body)) throw new DocsError(`${sourceFile} teria o valor de uma credencial do cofre; nada foi gerado`)
  const title = /^#\s+(.+)$/m.exec(body)?.[1]?.trim() ?? sourceFile
  const markdown = singleBlankLines(body)
  return { title, markdown, printMarkdown: markdown, diagnostics, includes: [...includes], lang, untranslated: [...untranslated] }
}

/**
 * Uma linha em branco só entre os blocos, fora dos blocos de código: o trecho que uma diretiva gera vem com uma linha
 * em branco antes e depois, e a página já tinha a dela.
 */
function singleBlankLines(text: string): string {
  const out: string[] = []
  let fence: string | null = null
  for (const line of text.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && (!fence || (mark[0] === fence[0] && mark.length >= fence.length))) fence = fence ? null : mark
    if (!fence && line.trim() === '' && out.length && out[out.length - 1]!.trim() === '' && !mark) continue
    out.push(line)
  }
  return out.join('\n')
}

/**
 * A linha do documento-fonte de cada linha do texto final. pieces são os pedaços que a montagem
 * produziu (um pedaço pode ter várias linhas: um trecho gerado) e marks, onde começa o que cada
 * linha do fonte produziu. Depois da montagem vêm a numeração dos títulos, o sumário, a junção das
 * linhas em branco e o sanitizer: nenhum deles cria nem tira linha com texto, então as linhas com
 * texto do corpo são as últimas do texto final, na mesma ordem. As linhas em branco ficam com a
 * linha da anterior. Sem essa correspondência (não deveria acontecer), não há mapa.
 */
function mapSourceLines(pieces: string[], marks: [number, number][], final: string): number[] | undefined {
  const bodyLines: number[] = []
  let m = 0
  let current = 0
  pieces.forEach((piece, index) => {
    while (m < marks.length && marks[m]![0] <= index) current = marks[m++]![1]
    for (const line of piece.split('\n')) if (line.trim()) bodyLines.push(current)
  })
  const lines = final.split('\n')
  const filled = lines.filter((l) => l.trim()).length
  const extra = filled - bodyLines.length
  if (extra < 0) return undefined
  let seen = 0
  let last = 0
  return lines.map((line) => {
    if (!line.trim()) return last
    seen++
    last = seen <= extra ? 0 : bodyLines[seen - extra - 1]!
    return last
  })
}

/** Nós de um fluxograma a partir dos quais ele não cabe numa página do PDF sem dividir em etapas. */
const MAX_DIAGRAM_NODES = 24

/**
 * Fluxograma escrito grande demais e sem etapas: o PDF divide por subgraph de primeiro nível, um
 * diagrama por etapa; sem etapas, o diagrama é cortado entre páginas. O aviso diz como resolver.
 * Os diagramas gerados pelo VVPost (mapa, herança) não passam por aqui.
 */
function oversizedDiagram(text: string): string | null {
  if (!/^\s*(flowchart|graph)\b/m.test(text)) return null
  const nodes = new Set([...text.matchAll(/\b([A-Za-z_]\w*)\s*(?:\(\[|\[\[|\[\(|\(\(|\{\{|\[|\(|\{)/g)].map((n) => n[1]))
  nodes.delete('subgraph')
  let depth = 0
  let steps = 0
  let loose = false
  for (const line of text.split('\n')) {
    const t = line.trim()
    if (/^subgraph\b/.test(t)) {
      if (depth === 0) steps++
      depth++
    } else if (t === 'end') depth--
    else if (depth === 0 && t && !/^(flowchart|graph|classDef|class|style|linkStyle|click|%%)/.test(t)) loose = true
  }
  if (nodes.size <= MAX_DIAGRAM_NODES || (steps >= 2 && !loose)) return null
  return `fluxograma com ${nodes.size} nós não cabe numa página do PDF: divida em etapas (um subgraph de primeiro nível por etapa, sem nós fora delas), e o PDF sai com um diagrama por etapa`
}

function usage(kind: string): string {
  return DOC_DIRECTIVES.find((d) => d.kind === kind)?.usage ?? ''
}

function parseFragment(kind: string, arg: string): DocFragment {
  if (SIMPLE_KINDS.has(kind)) {
    if (arg) throw new DocsError(`${usage(kind)} não leva argumento`)
    return { kind } as DocFragment
  }
  const parts = (n: number) => {
    // Ids de conector podem ter pontos, não barras: o resto da linha separa pelas últimas barras.
    const pieces = arg.split('/')
    if (!arg || pieces.length < n || pieces.some((p) => !p.trim())) throw new DocsError(`use ${usage(kind)}`)
    const tail = pieces.slice(pieces.length - (n - 1)).map((p) => p.trim())
    return [pieces.slice(0, pieces.length - (n - 1)).join('/').trim(), ...tail]
  }
  switch (kind) {
    case 'connector':
      if (!arg) throw new DocsError(`use ${usage(kind)}`)
      return { kind, connectorId: arg }
    case 'endpoint': {
      const [connectorId, endpointId] = parts(2)
      return { kind, connectorId: connectorId!, endpointId: endpointId! }
    }
    case 'request': {
      const [connectorId, endpointId, scenarioId] = parts(3)
      return { kind, connectorId: connectorId!, endpointId: endpointId!, scenarioId: scenarioId! }
    }
    default:
      throw new DocsError(`diretiva desconhecida "${kind}"; use ${DOC_DIRECTIVES.map((d) => d.kind).join(', ')}`)
  }
}

function missing(f: DocFragment): string {
  if (f.kind === 'connector') return `conector "${f.connectorId}" não existe no workspace`
  if (f.kind === 'endpoint') return `endpoint "${f.connectorId}/${f.endpointId}" não existe no workspace`
  if (f.kind === 'request') return `request "${f.connectorId}/${f.endpointId}/${f.scenarioId}" não existe no workspace`
  return `trecho "${f.kind}" indisponível`
}

/** Junta a/./b/../c em a/c; um ".." que sobra fica no começo. */
export function normalizeRel(path: string): string {
  const out: string[] = []
  for (const part of path.replaceAll('\\', '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop()
    else out.push(part)
  }
  return out.join('/')
}

/**
 * Uma seção de um Markdown: o título com o {#id} ou com o slug pedido e tudo até o próximo
 * título do mesmo nível ou acima. null: não achou.
 */
export function extractSection(markdown: string, section: string): string | null {
  return sectionOf(markdown, section)?.text ?? null
}

/** A seção e a linha (a partir de 0) em que ela começa no arquivo. */
function sectionOf(markdown: string, section: string): { text: string; start: number } | null {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const want = section.trim().toLowerCase()
  let fence: string | null = null
  let start = -1
  let level = 0
  const slugs = new Map<string, number>()
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const f = FENCE.exec(line)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      fence = f[1]!
      continue
    }
    const h = HEADING.exec(line)
    if (!h) continue
    if (start >= 0) {
      if (h[1]!.length <= level) return { text: lines.slice(start, i).join('\n').trim(), start }
      continue
    }
    const id = ANCHOR.exec(h[2]!)?.[1]
    const base = slugBase(h[2]!.replace(ANCHOR, ''))
    const n = slugs.get(base) ?? 0
    slugs.set(base, n + 1)
    if (id?.toLowerCase() === want || (n ? `${base}-${n}` : base) === want) {
      start = i
      level = h[1]!.length
    }
  }
  return start >= 0 ? { text: lines.slice(start).join('\n').trim(), start } : null
}

/** Leva o título mais alto do trecho para `top`, os outros juntos; tira os {#id} dos títulos. */
export function shiftHeadings(markdown: string, top: number): string {
  const lines = markdown.split('\n')
  let fence: string | null = null
  const levels: number[] = []
  for (const line of lines) {
    const f = FENCE.exec(line)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) fence = f[1]!
    else {
      const h = HEADING.exec(line)
      if (h) levels.push(h[1]!.length)
    }
  }
  if (!levels.length) return markdown
  const shift = top - Math.min(...levels)
  fence = null
  return lines
    .map((line) => {
      const f = FENCE.exec(line)
      if (fence) {
        if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
        return line
      }
      if (f) {
        fence = f[1]!
        return line
      }
      const h = HEADING.exec(line)
      if (!h) return line
      const level = Math.min(6, Math.max(1, h[1]!.length + shift))
      return `${'#'.repeat(level)} ${h[2]!.replace(ANCHOR, '')}`
    })
    .join('\n')
}

/** Títulos fora de blocos de código, na ordem. */
function headingsOf(markdown: string): { level: number; text: string; index: number; anchor?: string }[] {
  const out: { level: number; text: string; index: number; anchor?: string }[] = []
  let fence: string | null = null
  markdown.split('\n').forEach((line, index) => {
    const f = FENCE.exec(line)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      return
    }
    if (f) {
      fence = f[1]!
      return
    }
    const h = HEADING.exec(line)
    if (!h) return
    const anchor = ANCHOR.exec(h[2]!)?.[1]
    out.push({ level: h[1]!.length, text: h[2]!.replace(ANCHOR, ''), index, ...(anchor && { anchor }) })
  })
  return out
}

/** Texto de um título como o leitor o vê (links e imagens pelo texto), para a âncora. */
function plainHeading(text: string): string {
  return text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
}

/** 1, 1.1, 1.1.1 nos três primeiros níveis abaixo do título do documento. */
function numberHeadings(markdown: string): string {
  const headings = headingsOf(markdown).filter((h) => h.level >= 2)
  if (!headings.length) return markdown
  const base = Math.min(...headings.map((h) => h.level))
  const counters = [0, 0, 0]
  const lines = markdown.split('\n')
  for (const h of headings) {
    const depth = h.level - base
    if (depth > 2) continue
    counters[depth]!++
    for (let d = depth + 1; d < 3; d++) counters[d] = 0
    const number = counters.slice(0, depth + 1).join('.')
    lines[h.index] = `${'#'.repeat(h.level)} ${number}${depth === 0 ? '.' : ''} ${h.text}`
  }
  return lines.join('\n')
}

/**
 * Sumário com os dois primeiros níveis de títulos e as âncoras do GitHub (as mesmas ids que a
 * prévia e o PDF dão aos títulos). `before`: títulos que vêm antes no arquivo (o do documento).
 */
function renderToc(markdown: string, before: string[], T: DocText): string {
  const headings = headingsOf(markdown).filter((h) => h.level >= 2)
  if (headings.length < 2) return ''
  const base = Math.min(...headings.map((h) => h.level))
  const slugs = new Map<string, number>()
  const slug = (text: string) => {
    const b = slugBase(plainHeading(text))
    const n = slugs.get(b) ?? 0
    slugs.set(b, n + 1)
    return n ? `${b}-${n}` : b
  }
  for (const t of before) slug(t)
  slug(T('Sumário'))
  const items: string[] = []
  for (const h of headings) {
    const anchor = slug(h.text)
    if (h.level - base > 1) continue
    items.push(`${'  '.repeat(h.level - base)}- [${plainHeading(h.text).replace(/[[\]]/g, '\\$&')}](#${anchor})`)
  }
  return [`## ${T('Sumário')}`, '', ...items].join('\n')
}

function renderTitleBlock(title: string, config: DocsConfig, doc: ApiDocument, T: DocText): string {
  const out = [`# ${escapeText(title)}`, '']
  if (config.subtitle) out.push(`_${escapeText(config.subtitle)}_`, '')
  const meta = [config.organization, config.version && T('versão {version}', { version: config.version }), doc.generatedAt.slice(0, 10)].filter(Boolean)
  out.push(`> ${meta.map((m) => escapeText(m as string)).join(' · ')}`)
  return out.join('\n')
}

function escapeText(text: string): string {
  return text.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;')).replace(/[\r\n]+/g, ' ')
}

/**
 * Onde o código declara cada tabela do snapshot do banco: os fatos `table`/`view` do código (migration, entidade,
 * DbContext), sem os que vêm do próprio snapshot. O nome casa sem diferença de maiúsculas, com ou sem o esquema.
 */
async function schemaCodeLookup(loadFacts: () => Promise<{ facts: { kind: string; name: string; file: string; line: number }[] }>): Promise<(t: { schema: string; name: string }) => { file: string; line: number } | undefined> {
  const { SCHEMA_SNAPSHOT, isContractFile } = await import('./facts/where')
  let facts: { kind: string; name: string; file: string; line: number }[] = []
  try {
    facts = (await loadFacts()).facts
  } catch {
    facts = []
  }
  const byName = new Map<string, { file: string; line: number }>()
  for (const f of facts) {
    if ((f.kind !== 'table' && f.kind !== 'view') || SCHEMA_SNAPSHOT.test(f.file) || isContractFile(f.file)) continue
    const key = f.name.toLowerCase()
    if (!byName.has(key)) byName.set(key, { file: f.file, line: f.line })
  }
  return (t) => byName.get(`${t.schema}.${t.name}`.toLowerCase()) ?? (t.schema === 'public' || t.schema === 'dbo' ? byName.get(t.name.toLowerCase()) : undefined)
}
