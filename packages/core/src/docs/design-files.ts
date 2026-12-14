import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, join, posix, resolve, sep } from 'node:path'
import type { DocsConfig, DocsDesign } from '@vvpost/schemas'
import { isProjectDir } from '../projects'
import { DocsError } from './build'
import { resolveWorkspaceFile } from './compose'
import { figureAttrs, figureKey, type DesignMarkup } from './design-markdown'
import { isSharedPath } from './extends'
import { pageHeader } from './page-header'

// O design do documento (campo `design` do vvpost.docs.json) lido do workspace: a folha de estilo conferida, as fontes
// e as imagens embutidas, a capa, a moldura e os ícones. Nada de fora entra: a página de impressão não tem rede.

const MAX_CSS_BYTES = 512 * 1024
const MAX_TEMPLATE_BYTES = 256 * 1024
const MAX_FONT_BYTES = 2 * 1024 * 1024
const MAX_FONTS_BYTES = 8 * 1024 * 1024
const MAX_ICON_BYTES = 64 * 1024
const MAX_ICONS = 300
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_IMAGES_BYTES = 20 * 1024 * 1024

const FONT_TYPES: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }
const FONT_FORMATS: Record<string, string> = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' }
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' }

const extension = (rel: string) => /\.([A-Za-z0-9]+)$/.exec(rel)?.[1]?.toLowerCase() ?? ''

/** De onde vêm os arquivos do design além do workspace: as pastas dos plugins ligados (contributes.docFiles), por id. */
export interface DesignSources {
  plugins?: Record<string, string>
  /** Os renderers de figura dos plugins ligados (contributes.renderers), para o {{> figura}} sem imagem pronta. */
  figures?: DesignFigures
}

/** Quem gera as figuras: o app ou a CLI, pelo gerenciador de plugins. */
export interface DesignFigures {
  /** Os renderers ligados (`<plugin>/<id>`) e a versão do plugin de cada um: mudar a versão refaz a figura. */
  versions: Record<string, string>
  /** Chama o renderer no processo do plugin; devolve { svg } ou { png } (base64) e inputs. */
  render(name: string, request: { attrs: Record<string, string>; fields: Record<string, string> }): Promise<unknown>
  /** Pasta do cache das figuras, fora do workspace (dados do app). */
  cacheDir: string
}

const PLUGIN_REF = /^plugin:([a-z0-9]+(?:-[a-z0-9]+)*)\/(.+)$/

/** O arquivo de um plugin: dentro da pasta que ele traz, pelo caminho real (link para fora não vale). */
async function pluginFile(rel: string, sources: DesignSources): Promise<string> {
  const [, id, inner] = PLUGIN_REF.exec(rel) ?? []
  if (!id || !inner) throw new DocsError(`"${rel}": use plugin:<id do plugin>/<caminho>`)
  const root = sources.plugins?.[id]
  if (!root) throw new DocsError(`"${rel}": o plugin ${id} não está instalado e ligado, ou não traz arquivos de documentação (contributes.docFiles)`)
  const parts = inner.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) throw new DocsError(`"${rel}": caminho inválido dentro do plugin`)
  const path = await realpath(join(root, ...parts)).catch(() => null)
  if (!path) throw new DocsError(`"${rel}" não existe no plugin ${id}`)
  if (path !== root && !path.startsWith(root + sep)) throw new DocsError(`"${rel}" sai da pasta do plugin ${id}`)
  return path
}

/**
 * O arquivo do design: relativo ao workspace, ao Compartilhado com / na frente (o design vale para todos os projetos) ou
 * à pasta de um plugin com plugin:<id>/ na frente.
 */
async function designFile(dir: string, rel: string, sources: DesignSources = {}): Promise<string> {
  if (rel.startsWith('plugin:')) return pluginFile(rel, sources)
  if (!isSharedPath(rel)) return resolveWorkspaceFile(dir, rel)
  if (!isProjectDir(dir)) throw new DocsError(`"${rel}" é do Compartilhado, mas o documento não está num projeto; tire a / do começo`)
  return resolveWorkspaceFile(dirname(resolve(dir)), rel.slice(1))
}

async function readCapped(path: string, rel: string, max: number): Promise<Buffer> {
  const info = await stat(path)
  if (!info.isFile()) throw new DocsError(`"${rel}" não é um arquivo`)
  if (info.size > max) throw new DocsError(`"${rel}" passa de ${Math.round(max / 1024)} KB`)
  return readFile(path)
}

/**
 * A folha de estilo do design, conferida: sem @import, sem url() (as fontes entram pelo `fonts`, as imagens pelo
 * documento), sem expressão e sem HTML. O que passa vai para a página como está; a CSP da página também barra rede.
 */
export function checkDesignCss(css: string, file = 'design.css'): string {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const forbidden: [RegExp, string][] = [
    [/@import\b/i, '@import'],
    [/@font-face\b/i, '@font-face (as fontes vão em design.fonts)'],
    [/@namespace\b/i, '@namespace'],
    [/url\s*\(/i, 'url() (fontes em design.fonts, imagens no documento)'],
    [/image-set\s*\(/i, 'image-set()'],
    [/expression\s*\(/i, 'expression()'],
    [/-moz-binding|behavior\s*:/i, 'binding'],
    [/<\/?[a-z!]/i, 'HTML'],
    [/\\/, 'escape com barra invertida']
  ]
  for (const [re, what] of forbidden) if (re.test(clean)) throw new DocsError(`${file}: a folha de estilo do design não pode ter ${what}`)
  return clean
}

/** As fontes do design como @font-face com data: URL. */
async function fontFaces(dir: string, fonts: NonNullable<DocsDesign['fonts']>, sources: DesignSources): Promise<string> {
  const faces: string[] = []
  let total = 0
  for (const font of fonts) {
    const ext = extension(font.file)
    if (!FONT_TYPES[ext]) throw new DocsError(`a fonte "${font.file}" precisa ser .woff2, .woff, .ttf ou .otf`)
    const bytes = await readCapped(await designFile(dir, font.file, sources), font.file, MAX_FONT_BYTES)
    total += bytes.length
    if (total > MAX_FONTS_BYTES) throw new DocsError('as fontes do design passam de 8 MB juntas')
    faces.push(
      `@font-face{font-family:"${font.family}";src:url(data:${FONT_TYPES[ext]};base64,${bytes.toString('base64')}) format("${FONT_FORMATS[ext]}");` +
        `font-weight:${font.weight ?? '400'};font-style:${font.style ?? 'normal'};font-display:block}`
    )
  }
  return faces.join('\n')
}

/** O CSS do design para a página de impressão: as fontes embutidas e a folha de estilo conferida. */
export async function loadDesignCss(dir: string, design: DocsDesign, sources: DesignSources = {}): Promise<string> {
  const parts: string[] = []
  if (design.fonts?.length) parts.push(await fontFaces(dir, design.fonts, sources))
  if (design.css) parts.push(checkDesignCss((await readCapped(await designFile(dir, design.css, sources), design.css, MAX_CSS_BYTES)).toString('utf8'), design.css))
  return parts.join('\n')
}

const svgText = (text: string) => text.replace(/^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!DOCTYPE[^>]*>\s*)?/i, '').replace(/\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"/, '').trim()

async function readIcons(dir: string, folder: string, sources: DesignSources): Promise<Record<string, string>> {
  const path = await designFile(dir, folder, sources)
  const icons: Record<string, string> = {}
  const names = (await readdir(path)).filter((n) => n.toLowerCase().endsWith('.svg')).sort()
  if (names.length > MAX_ICONS) throw new DocsError(`a pasta de ícones "${folder}" tem mais de ${MAX_ICONS} arquivos .svg`)
  for (const name of names) {
    const bytes = await readCapped(join(path, name), `${folder}/${name}`, MAX_ICON_BYTES)
    icons[name.replace(/\.svg$/i, '')] = svgText(bytes.toString('utf8'))
  }
  return icons
}

/** Caminhos de imagem do documento: ![](x), <img src="x"> e os campos figura-* do cabeçalho. Só os locais. */
export function designImageRefs(markdown: string, fields: Record<string, string>): string[] {
  const refs = new Set<string>()
  for (const m of markdown.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) refs.add(m[1]!)
  for (const m of markdown.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/gi)) refs.add(m[1]!)
  for (const [k, v] of Object.entries(fields)) if (/^figura-/.test(k) && v) refs.add(v)
  return [...refs].filter((r) => !/^[a-z][a-z0-9+.-]*:/i.test(r) && !r.startsWith('#') && IMAGE_TYPES[extension(r)])
}

/**
 * As imagens que o documento cita, embutidas: data: URL, ou o próprio SVG (o CSS do design alcança as linhas dele).
 * O caminho é relativo à pasta do documento-fonte; o que não existe fica como está (o lint de imagem aponta).
 */
async function readImages(dir: string, refs: string[], sourceFile: string, problems: string[]): Promise<Record<string, string>> {
  const images: Record<string, string> = {}
  let total = 0
  const base = posix.dirname(sourceFile.split('\\').join('/'))
  for (const ref of refs) {
    const rel = isSharedPath(ref) ? ref : posix.normalize(posix.join(base, decodeURI(ref)))
    try {
      const bytes = await readCapped(await designFile(dir, rel), ref, MAX_IMAGE_BYTES)
      total += bytes.length
      if (total > MAX_IMAGES_BYTES) throw new DocsError('as imagens do documento passam de 20 MB juntas')
      const ext = extension(ref)
      images[ref] = ext === 'svg' ? svgText(bytes.toString('utf8')) : `data:${IMAGE_TYPES[ext]};base64,${bytes.toString('base64')}`
    } catch (err) {
      problems.push(`imagem ${ref}: ${(err as Error).message}`)
    }
  }
  return images
}

const MAX_FIGURE_BYTES = 8 * 1024 * 1024
const MAX_FIGURE_INPUTS = 500
const FIGURE = /\{\{>\s*figura\b([^}]*)\}\}/g
/** Figuras em geração, por chave do cache: a prévia pede de novo a cada tecla, e a mesma figura sai uma vez só. */
const rendering = new Map<string, Promise<string>>()

const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')

/** O hash dos arquivos que o renderer leu, pelo caminho no workspace; o que sumiu entra como ausente. */
async function inputsHash(dir: string, inputs: string[]): Promise<string> {
  const parts: string[] = []
  for (const rel of [...inputs].sort()) {
    const bytes = await resolveWorkspaceFile(dir, rel)
      .then((p) => readFile(p))
      .catch(() => null)
    parts.push(`${rel}\0${bytes ? sha256(bytes) : '-'}`)
  }
  return sha256(parts.join('\n'))
}

/** A resposta do renderer como figura: o SVG (sem script, conferido de novo pelo DOMPurify na montagem) ou a PNG em data: URL. */
function figureMarkup(value: unknown): { html: string; inputs: string[] } {
  const v = (value ?? {}) as { svg?: unknown; png?: unknown; inputs?: unknown }
  const inputs = Array.isArray(v.inputs) ? v.inputs.filter((i): i is string => typeof i === 'string' && !i.startsWith('/') && !i.split('/').includes('..')).slice(0, MAX_FIGURE_INPUTS) : []
  if (typeof v.svg === 'string' && /<svg[\s>]/i.test(v.svg)) {
    if (v.svg.length > MAX_FIGURE_BYTES) throw new DocsError('a figura passa de 8 MB')
    return { html: svgText(v.svg), inputs }
  }
  if (typeof v.png === 'string' && /^[A-Za-z0-9+/=\s]+$/.test(v.png)) {
    if (v.png.length > (MAX_FIGURE_BYTES * 4) / 3) throw new DocsError('a figura passa de 8 MB')
    return { html: `<img src="data:image/png;base64,${v.png.replace(/\s/g, '')}">`, inputs }
  }
  throw new DocsError('o renderer não devolveu { svg } nem { png }')
}

/**
 * As figuras que o documento pede ({{> figura ...}} na capa, na moldura e no texto) sem imagem pronta no campo
 * figura-<vista>: geradas pelo renderer do cabeçalho (figuras: <plugin>/<renderer>), guardadas pelo hash do pedido e
 * conferidas pelo hash dos arquivos que o renderer leu. Problemas vêm à parte: a figura fica vazia e o resto sai.
 */
async function renderFigures(dir: string, texts: string[], fields: Record<string, string>, sources: DesignSources, problems: string[]): Promise<Record<string, string>> {
  const name = fields['figuras']
  if (!name) return {}
  const wanted = new Map<string, Record<string, string>>()
  for (const text of texts) {
    for (const m of text.matchAll(FIGURE)) {
      const attrs = figureAttrs(m[1]!)
      const view = attrs['vista'] ?? attrs['view'] ?? ''
      // Sem atributo é o exemplo num comentário ({{> figura ...}}); com imagem pronta, vale a imagem.
      if (!Object.keys(attrs).length || fields[`figura-${view}`]) continue
      wanted.set(figureKey(m[1]!), attrs)
    }
  }
  if (!wanted.size) return {}
  const figures = sources.figures
  const version = figures?.versions[name]
  if (!figures || version === undefined) {
    problems.push(`figuras: o renderer ${name} não está instalado e ligado (contributes.renderers de um plugin)`)
    return {}
  }
  const { date: _date, ...stable } = fields
  const root = await realpath(dir).catch(() => resolve(dir))
  const out: Record<string, string> = {}
  // As figuras saem ao mesmo tempo (cada uma é um contêiner da ferramenta).
  const one = async (key: string, attrs: Record<string, string>): Promise<void> => {
    const id = sha256(JSON.stringify({ root, name, version, attrs, fields: stable }))
    const file = join(figures.cacheDir, `${id}.json`)
    try {
      const cached = await readFile(file, 'utf8')
        .then((t) => JSON.parse(t) as { html: string; inputs: string[]; hash: string })
        .catch(() => null)
      if (cached && cached.hash === (await inputsHash(dir, cached.inputs))) {
        out[key] = cached.html
        return
      }
      let job = rendering.get(id)
      if (!job) {
        job = (async () => {
          const { html, inputs } = figureMarkup(await figures.render(name, { attrs, fields: stable }))
          await mkdir(figures.cacheDir, { recursive: true })
          const tmp = `${file}.${process.pid}.tmp`
          await writeFile(tmp, JSON.stringify({ html, inputs, hash: await inputsHash(dir, inputs) }))
          await rename(tmp, file)
          return html
        })().finally(() => rendering.delete(id))
        rendering.set(id, job)
      }
      out[key] = await job
    } catch (err) {
      problems.push(`figura ${key}: ${(err as Error).message}`)
    }
  }
  await Promise.all([...wanted].map(([key, attrs]) => one(key, attrs)))
  return out
}

/** O que a montagem do HTML pelo design precisa, lido do workspace. Problemas de imagem vêm à parte, sem parar. */
export async function loadDesignMarkup(
  dir: string,
  config: DocsConfig,
  source: string,
  sourceFile: string,
  extra: Record<string, string> = {},
  sources: DesignSources = {}
): Promise<{ markup: DesignMarkup; problems: string[] }> {
  const design = config.design
  if (!design) throw new DocsError('o modelo não tem design')
  const problems: string[] = []
  const header = pageHeader(source)?.fields ?? {}
  const fields: Record<string, string> = {
    ...(config.title && { title: config.title }),
    ...(config.subtitle && { subtitle: config.subtitle }),
    ...(config.version && { version: config.version }),
    ...(config.organization && { organization: config.organization }),
    ...extra,
    ...header
  }
  const text = async (rel: string | undefined) => (rel ? (await readCapped(await designFile(dir, rel, sources), rel, MAX_TEMPLATE_BYTES)).toString('utf8') : undefined)
  const [cover, frame, icons] = await Promise.all([text(design.cover), text(design.frame), design.icons ? readIcons(dir, design.icons, sources) : Promise.resolve({})])
  const images = await readImages(dir, designImageRefs(source, fields), sourceFile, problems)
  const figures = await renderFigures(dir, [cover ?? '', frame ?? '', source], fields, sources, problems)
  return { markup: { icons, fields, images, ...(Object.keys(figures).length && { figures }), ...(cover && { cover }), ...(frame && { frame }) }, problems }
}
