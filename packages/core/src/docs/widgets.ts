/**
 * Blocos vivos da documentação (docs/widgets.md): HTML e JavaScript que rodam isolados na página, num iframe sem rede e
 * sem acesso ao app. Escritos na própria página num bloco ```widget, ou guardados como extensão reutilizável em
 * docs/widgets/<nome>.html e citados com {{> widget docs/widgets/<nome>.html chave=valor data=<arquivo.json>#<caminho>}}.
 * Aqui fica o que é puro: os argumentos da diretiva, o bloco que a montagem escreve e o que o lint confere.
 */

export const WIDGET_USAGE = '{{> widget <docs/widgets/arquivo.html> [chave=valor ...] [data=<arquivo.json>#<caminho>] [asset=<arquivo>] [lib=<widgets/lib/a.js>,...]}}'

/** Tamanho máximo do HTML de um bloco e dos dados que ele recebe (JSON). */
export const MAX_WIDGET_BYTES = 256 * 1024

/** O arquivo do repositório que o bloco recebe inteiro em vvpost.asset (a malha leve de um modelo, uma imagem). */
export const MAX_WIDGET_ASSET_BYTES = 4 * 1024 * 1024

/** As bibliotecas embutidas no bloco (lib=), somadas: contam à parte do teto do HTML. */
export const MAX_WIDGET_LIB_BYTES = 2 * 1024 * 1024

/** Uma biblioteca do bloco: um .js numa pasta widgets/ (do projeto, do Compartilhado ou de um plugin). */
export const WIDGET_LIB_FILE = /(?:^|\/)widgets\/(?:.+\/)?[^/]+\.js$/i

/** A linha que abre um bloco vivo escrito na página. */
export const WIDGET_FENCE = /^\s{0,3}(`{3,}|~{3,})\s*widget\s*$/i

/** Onde ficam as extensões reutilizáveis: uma pasta widgets/ dentro de docs/. */
export const ARTIFACT_FILE = /^docs\/artifacts\/[a-z0-9][a-z0-9_-]{0,79}\.html$/
export const WIDGET_FILE = /^docs\/(?:(?:.+\/)?widgets\/[^/]+|artifacts\/[a-z0-9][a-z0-9_-]{0,79})\.html$/i

export class WidgetError extends Error {}

export interface WidgetArgs {
  file: string
  params: Record<string, string>
  /** data=<arquivo.json>#<caminho>: o JSON do repositório que o bloco recebe em vvpost.data. */
  data: string | null
  /** asset=<arquivo>: o arquivo do repositório que o bloco recebe em vvpost.asset (bytes, só leitura). */
  asset: string | null
  /** lib=<a.js>,<b.js>: bibliotecas de uma pasta widgets/ embutidas antes do HTML do bloco, na ordem. */
  libs: string[]
}

/** `docs/widgets/x.html titulo="Prazo médio" meses=12 data=bench/out.json#linhas` → arquivo, parâmetros e dados. */
export function parseWidgetArgs(arg: string): WidgetArgs {
  const text = arg.trim()
  const first = /^(\S+)/.exec(text)
  if (!first) throw new WidgetError(`widget precisa do arquivo: ${WIDGET_USAGE}`)
  const file = first[1]!
  if (!/\.html$/i.test(file)) throw new WidgetError(`widget aceita só arquivos .html ("${file}")`)
  const params: Record<string, string> = {}
  let data: string | null = null
  let asset: string | null = null
  const libs: string[] = []
  let rest = text.slice(file.length)
  const pair = /^\s+([A-Za-z_][A-Za-z0-9_.-]*)=(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+))/
  while (rest.trim()) {
    const m = pair.exec(rest)
    if (!m) throw new WidgetError(`argumento inválido "${rest.trim().split(/\s+/)[0]}": use chave=valor (com aspas quando tem espaço); ${WIDGET_USAGE}`)
    const value = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : (m[3] ?? m[4]!)
    if (m[1] === 'data') data = value
    else if (m[1] === 'asset') asset = value
    else if (m[1] === 'lib') libs.push(...value.split(',').map((v) => v.trim()).filter(Boolean))
    else params[m[1]!] = value
    rest = rest.slice(m[0].length)
  }
  return { file, params, data, asset, libs }
}

/**
 * O JSON que vai dentro do bloco, num <script type="application/json" id="vvpost-input">: escapa o `<` para nenhum
 * texto dos dados fechar a tag e virar HTML.
 */
export function widgetInputTag(input: { params: Record<string, string>; data?: unknown }): string {
  const json = JSON.stringify(input.data === undefined ? { params: input.params } : input).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
  return `<script type="application/json" id="vvpost-input">${json}</script>`
}

/** O arquivo do asset= dentro do bloco, em base64: a ponte o entrega em vvpost.asset. */
export function widgetAssetTag(asset: { name: string; base64: string }): string {
  return `<script type="application/octet-stream" id="vvpost-asset" data-name="${asset.name.replace(/[^\w.@+-]/g, '_')}">${asset.base64}</script>`
}

/** Uma biblioteca do lib= como <script>, sem nada que feche a tag antes da hora. */
export function widgetLibTag(code: string): string {
  return `<script>${code.replace(/<\/(script)/gi, '<\\/$1')}</script>`
}

/** O bloco ```widget que a montagem escreve no lugar da diretiva, com uma cerca maior que qualquer uma do HTML. */
export function widgetBlock(
  html: string,
  input?: { params: Record<string, string>; data?: unknown },
  extras: { libs?: string[]; asset?: { name: string; base64: string } } = {}
): string[] {
  const head = [
    ...(input && (Object.keys(input.params).length || input.data !== undefined) ? [widgetInputTag(input)] : []),
    ...(extras.asset ? [widgetAssetTag(extras.asset)] : []),
    ...(extras.libs ?? []).map(widgetLibTag)
  ]
  const body = (head.length ? `${head.join('\n')}\n${html}` : html).replace(/\s+$/, '')
  let fence = '```'
  for (const m of body.matchAll(/^\s{0,3}(`{3,})/gm)) if (m[1]!.length >= fence.length) fence = '`'.repeat(m[1]!.length + 1)
  return ['', `${fence}widget`, ...body.split(/\r?\n/), fence, '']
}

/** O título do bloco: o <title> do HTML, sem as tags. */
export function widgetTitle(html: string): string | null {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
  const title = m?.[1]?.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
  return title || null
}

/**
 * O que o bloco tenta buscar fora: a CSP corta a rede, então isso quebra em silêncio na página. O lint avisa com o
 * trecho (src/href/url() com http(s), fetch, XMLHttpRequest, WebSocket, EventSource, import()).
 */
export function widgetNetworkUses(html: string): string[] {
  const found = new Set<string>()
  const patterns = [
    /\b(?:src|href|action)\s*=\s*["']?(https?:\/\/|\/\/)[^"'\s>]*/gi,
    /url\(\s*["']?(?:https?:)?\/\/[^)]*\)/gi,
    /@import\s+(?:url\()?["']?(?:https?:)?\/\//gi,
    /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/g,
    /\bimport\s*\(\s*["'`]/g
  ]
  for (const re of patterns) for (const m of html.matchAll(re)) found.add(m[0].slice(0, 80))
  return [...found]
}
