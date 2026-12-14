import { marked } from 'marked'

// Sem node:*: o renderer (Página paginada e PDF do app) e a página de impressão do CLI e do MCP montam igual.

/**
 * O que o design do documento (campo `design` do vvpost.docs.json) entrega para montar o HTML: os ícones, a capa e a
 * moldura já lidos do workspace, os campos do cabeçalho do documento e as imagens que ele cita, já embutidas.
 */
export interface DesignMarkup {
  /** Ícones do design pelo nome (o miolo do arquivo .svg), para :icone[nome]. */
  icons: Record<string, string>
  /** HTML da capa, com os espaços ainda por preencher. */
  cover?: string
  /** HTML da moldura de cada página, com {{conteudo}}. */
  frame?: string
  /** Campos do documento: os do cabeçalho (capa-titulo: ...) e os do modelo (title, subtitle, version, date). */
  fields: Record<string, string>
  /** Imagens citadas pelo documento e pelos campos, pelo caminho como está no texto: data: URL ou, para .svg, o próprio SVG. */
  images: Record<string, string>
  /** Figuras geradas pelo renderer do documento, pela chave da diretiva (figureKey): o SVG ou o <img> pronto. */
  figures?: Record<string, string>
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** `{.classe #id chave="valor" chave=valor bandeira}`, como no Pandoc e no markdown-it-attrs. */
export function parseDesignAttrs(text: string): { classes: string[]; attrs: Record<string, string> } {
  const classes: string[] = []
  const attrs: Record<string, string> = {}
  for (const m of (text ?? '').matchAll(/\.([\w-]+)|#([\w-]+)|([\w-]+)="([^"]*)"|([\w-]+)=(\S+)|([\w-]+)/g)) {
    if (m[1]) classes.push(m[1])
    else if (m[2]) attrs['id'] = m[2]
    else if (m[3]) attrs[m[3]] = m[4]!
    else if (m[5]) attrs[m[5]] = m[6]!
    else if (m[7]) attrs[m[7]] = ''
  }
  return { classes, attrs }
}

/** Atributo que o design pode pôr num elemento: nada de on*, nada de style com url() (o DOMPurify ainda passa depois). */
const SAFE_ATTR = /^(?!on)[a-z][\w-]*$/i
const attrText = (classes: string[], attrs: Record<string, string>): string =>
  (classes.length ? ` class="${escapeHtml(classes.join(' '))}"` : '') +
  Object.entries(attrs)
    .filter(([k, v]) => SAFE_ATTR.test(k) && !(k === 'style' && /url\s*\(|expression\s*\(/i.test(v)))
    .map(([k, v]) => ` ${k}="${escapeHtml(v)}"`)
    .join('')

const openTag = (tag: string, classes: string[], attrs: Record<string, string> = {}) => `<${tag}${attrText(classes, attrs)}>`

const INLINE_DIRECTIVE = /:([a-z][a-z0-9-]*)\[((?:[^[\]]|\[[^\]]*\])*)\](?:\{([^}]*)\})?/g
/** Elementos que :nome[...] pode abrir (o resto vira span com a classe nome). */
const INLINE_TAGS = new Set(['span', 'small', 'b', 'i', 'em', 'strong', 'sup', 'sub', 'mark', 'u', 's', 'kbd', 'code'])

/** :nome[texto]{.classe} vira o elemento; o texto de dentro segue Markdown (o marked trata depois). */
function inlineDirectives(line: string, markup: DesignMarkup): string {
  return line.replace(INLINE_DIRECTIVE, (all, name: string, content: string, at: string | undefined) => {
    // "http://x" e "12:30[...]" não são diretiva: o nome começa depois de espaço, início ou pontuação.
    const { classes, attrs } = parseDesignAttrs(at ?? '')
    const inner = inlineDirectives(content, markup)
    if (name === 'folga') return '<i></i>'
    if (name === 'icone') return `<span${attrText(['ic', ...classes], {})}>${markup.icons[content.trim()] ?? ''}</span>`
    if (name === 'sig') return `<span${attrText(['sig', ...classes], attrs)}>${inner}</span>`
    if (INLINE_TAGS.has(name)) return `${openTag(name, classes, attrs)}${inner}</${name}>`
    return all
  })
}

/** Uma linha de tabela: o `{attrs}` no fim da célula vai para o começo, como ⟦attrs⟧, e o pós-processo põe na td. */
function tableCells(line: string, markup: DesignMarkup): string {
  return line
    .split(/(?<!\\)\|/)
    .map((cell) => {
      const m = /\s\{([^}]*)\}\s*$/.exec(cell)
      const moved = m && !/^\s*\{/.test(cell) ? ` ⟦${m[1]}⟧${cell.slice(0, m.index)}` : cell
      return inlineDirectives(moved, markup)
    })
    .join('|')
}

/** Números das chamadas e setas: ```chamadas com `imagem: LxA`, `"n": [x%, y%, dx%, dy%]` e `setaN: {d, classe, ponta, id, cor}`. */
export function calloutsSvg(body: string): string {
  let w = 100
  let h = 100
  const points: [string, number[]][] = []
  const arrows: Record<string, string>[] = []
  for (const raw of body.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const m = /^("([^"]*)"|'([^']*)'|[^:]+?)\s*:\s*(.*)$/.exec(line)
    if (!m) continue
    const key = m[2] ?? m[3] ?? m[1]!.trim()
    const value = m[4]!.trim()
    if (key === 'imagem' || key === 'image') {
      const size = /^"?(\d+)\s*x\s*(\d+)"?$/.exec(value)
      if (size) [w, h] = [Number(size[1]), Number(size[2])]
    } else if (/^seta/.test(key) && value.startsWith('{')) {
      const arrow: Record<string, string> = {}
      for (const p of value.slice(1, -1).matchAll(/([\w-]+)\s*:\s*("([^"]*)"|[^,}]+)/g)) arrow[p[1]!] = (p[3] ?? p[2]!).trim()
      arrows.push(arrow)
    } else if (value.startsWith('[')) {
      const nums = value
        .slice(1, -1)
        .split(',')
        .map((n) => Number(n.trim()))
      if (nums.length === 4 && nums.every(Number.isFinite)) points.push([key, nums])
    }
  }
  const f = (n: number) => n.toFixed(1)
  const out = [`<svg class="ov" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">`]
  for (const [label, [x0, y0, dx, dy]] of points) {
    const x = (x0! * w) / 100
    const y = (y0! * h) / 100
    const x2 = x + (dx! * w) / 100
    const y2 = y + (dy! * h) / 100
    out.push(
      `<line x1="${f(x)}" y1="${f(y)}" x2="${f(x2)}" y2="${f(y2)}" class="ld"/>` +
        `<circle cx="${f(x)}" cy="${f(y)}" r="${f(w / 420)}" class="dot"/>` +
        `<circle cx="${f(x2)}" cy="${f(y2)}" r="${f(w / 62)}" class="bub"/>` +
        `<text x="${f(x2)}" y="${f(y2)}" class="bt" font-size="${f(w / 52)}">${escapeHtml(label)}</text>`
    )
  }
  for (const a of arrows) {
    const id = (a['id'] ?? 'seta').replace(/[^\w-]/g, '')
    const tip = Number(a['ponta'] ?? 5) || 5
    const d = (a['d'] ?? '').replace(/[^MLHVCSQTAZmlhvcsqtaz0-9.,\s-]/g, '')
    const fill = /^#[0-9a-f]{3,8}$/i.test(a['cor'] ?? '') ? a['cor']! : 'currentColor'
    out.push(
      `<path class="${escapeHtml(a['classe'] ?? 'arrow')}" d="${d}" marker-end="url(#${id})"></path><defs><marker id="${id}" ` +
        `markerHeight="${tip}" markerWidth="${tip}" orient="auto" refX="5" refY="5" viewBox="0 0 10 10">` +
        `<path d="M0 1L10 5L0 9z" fill="${fill}"></path></marker></defs>`
    )
  }
  out.push('</svg>')
  return out.join('')
}

const FENCE = /^\s*(`{3,}|~{3,})/
const CONTAINER = /^(:{3,})\s*(.*?)\s*$/
/** Linha que começa um bloco do Markdown: o contêiner com só texto dentro sai sem parágrafo. */
const BLOCK_START = /^(#|\||-\s|\*\s|\+\s|\d+\.\s|```|~~~|>|\{|<(?:div|section|!--|svg|table|ul|ol|p|h[1-6]|figure|pre|blockquote)\b)/

interface Open {
  fence: string
  close: string
  /** Linhas do texto do contêiner até agora, para ver se ele só tem texto. */
  start: number
}

/**
 * O Markdown do design em Markdown + HTML que o marked entende: contêineres `:::` viram div (`::: pagina` vira a
 * seção da página), `{attrs}` antes de um bloco vira um marcador que o pós-processo aplica, diretivas em linha viram
 * elementos, ```chamadas vira o SVG das chamadas e `![](x){attrs}` vira img.
 */
export function preprocessDesignMarkdown(source: string, markup: DesignMarkup): string {
  const out: string[] = []
  const stack: Open[] = []
  let fence: string | null = null
  let callouts: string[] | null = null
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  for (const line of lines) {
    if (callouts) {
      if (/^\s*```\s*$/.test(line)) {
        out.push('', calloutsSvg(callouts.join('\n')), '')
        callouts = null
      } else callouts.push(line)
      continue
    }
    if (fence) {
      out.push(line)
      if (line.trim().startsWith(fence)) fence = null
      continue
    }
    if (/^\s*```chamadas\s*$/.test(line)) {
      callouts = []
      continue
    }
    const f = FENCE.exec(line)
    if (f) {
      fence = f[1]!
      out.push(line)
      continue
    }
    const c = CONTAINER.exec(line)
    if (c) {
      const [, colons, rest] = c
      const top = stack[stack.length - 1]
      if (!rest && top && top.fence === colons) {
        stack.pop()
        // Só texto dentro (sem bloco nenhum): sai sem parágrafo, como <div class="x">texto</div>.
        const body = out.slice(top.start)
        const first = body.findIndex((l) => l.trim())
        const last = body.length - 1 - [...body].reverse().findIndex((l) => l.trim())
        const text = first < 0 ? [] : body.slice(first, last + 1)
        if (text.length && text.every((l) => l.trim() && !BLOCK_START.test(l.trim()))) out.splice(top.start + first, 0, '<!--vv-attrs .vv-solto-->')
        out.push('', top.close, '')
        continue
      }
      if (rest) {
        const brace = /\{(.*)\}\s*$/.exec(rest)
        const names = (brace ? rest.slice(0, brace.index) : rest).split(/\s+/).filter(Boolean)
        const { classes, attrs } = parseDesignAttrs(brace?.[1] ?? '')
        if (names[0] === 'bloco') names.shift()
        if (names[0] === 'pagina') {
          names.shift()
          const section = attrs['secao'] ?? ''
          delete attrs['secao']
          out.push('', `<section${attrText(['page', ...names, ...classes], { ...attrs, 'data-vv-secao': section })}>`, '')
          stack.push({ fence: colons!, close: '</section>', start: out.length })
        } else {
          out.push('', openTag('div', [...names, ...classes], attrs), '')
          stack.push({ fence: colons!, close: '</div>', start: out.length })
        }
        continue
      }
    }
    const attrsLine = /^\s*\{([^{}]*)\}\s*$/.exec(line)
    if (attrsLine) {
      out.push(`<!--vv-attrs ${attrsLine[1]!.replace(/--/g, '')}-->`)
      continue
    }
    let text = line.replace(/!\[([^\]]*)\]\(([^)\s]+)\)\{([^}]*)\}/g, (_all, alt: string, src: string, at: string) => {
      const { classes, attrs } = parseDesignAttrs(at)
      return `<img${attrText(classes, { ...attrs, src, alt })}>`
    })
    text = text.trimStart().startsWith('|') ? tableCells(text, markup) : inlineDirectives(text, markup)
    out.push(text)
  }
  while (stack.length) out.push('', stack.pop()!.close, '')
  return out.join('\n')
}

/** Aplica os marcadores {attrs} ao elemento seguinte e os acertos que o marked não faz. */
export function postprocessDesignHtml(html: string, markup: DesignMarkup): string {
  let h = html.replace(/<!--vv-attrs ([^>]*?)-->\s*<([a-z][a-z0-9]*)([^>]*)>/g, (_all, at: string, tag: string, rest: string) => {
    const { classes, attrs } = parseDesignAttrs(at)
    const had = /\sclass="([^"]*)"/.exec(rest)
    const clean = rest.replace(/\sclass="[^"]*"/, '')
    return `<${tag}${attrText([...(had ? had[1]!.split(/\s+/) : []), ...classes], attrs)}${clean}>`
  })
  h = h.replace(/<!--vv-attrs [^>]*?-->/g, '')
  // Texto solto (contêiner só com texto, ou {.solto}): sem parágrafo.
  h = h.replace(/<p class="(?:vv-solto|solto)">([\s\S]*?)<\/p>/g, '$1')
  // eyebrow="..." no título: a linha pequena acima dele.
  h = h.replace(/<(h[1-6])([^>]*?) eyebrow="([^"]*)"([^>]*)>/g, (_all, tag: string, a: string, eyebrow: string, b: string) => `<div class="eyebrow">${eyebrow}</div><${tag}${a}${b}>`)
  // Células com ⟦attrs⟧ (th: célula de cabeçalho).
  h = h.replace(/<(td|th)([^>]*)>\s*⟦([^⟧]*)⟧\s*([\s\S]*?)<\/\1>/g, (_all, _tag: string, align: string, at: string, inner: string) => {
    const { classes, attrs } = parseDesignAttrs(at)
    const tag = 'th' in attrs ? 'th' : 'td'
    delete attrs['th']
    const alignAttr = /\salign="[^"]*"/.exec(align)?.[0] ?? ''
    return `<${tag}${attrText(classes, attrs)}${alignAttr}>${inner}</${tag}>`
  })
  // Tabela de dados sem cabeçalho (a primeira linha vazia do GFM) e sem tbody.
  h = h.replace(/<thead>\s*<tr>(\s*<th[^>]*>\s*<\/th>)*\s*<\/tr>\s*<\/thead>\s*/g, '')
  h = h.replace(/<\/?tbody>\s*/g, '')
  // O design estiliza b, como o HTML diagramado à mão.
  h = h.replace(/<strong>/g, '<b>').replace(/<\/strong>/g, '</b>')
  // Imagem e chamadas sozinhas não são parágrafo.
  h = h.replace(/<p>\s*((?:<img[^>]*>\s*|<svg\b[\s\S]*?<\/svg>\s*)+)<\/p>/g, '$1')
  // Imagens: o caminho do texto pelo embutido (data: URL) ou, para .svg, o próprio SVG, que o CSS do design alcança.
  h = h.replace(/<img([^>]*?)\ssrc="([^"]+)"([^>]*)>/g, (all, a: string, src: string, b: string) => {
    const found = markup.images[decodeEntities(src)]
    if (found === undefined) return all
    if (found.startsWith('<svg')) {
      const cls = /\sclass="([^"]*)"/.exec(`${a}${b}`)
      return cls && !/^<svg[^>]*\sclass=/.test(found) ? found.replace(/^<svg/, `<svg class="${cls[1]}"`) : found
    }
    return `<img${a} src="${escapeHtml(found)}"${b}>`
  })
  return h
}

const decodeEntities = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')

/** Campo do documento: `{{capa.titulo_carimbo}}` lê `capa-titulo-carimbo` do cabeçalho (o cabeçalho é plano: chave: valor). */
function field(fields: Record<string, string>, key: string): string | undefined {
  return fields[key] ?? fields[key.replace(/[._]/g, '-').toLowerCase()]
}

/**
 * Preenche um modelo do design (capa ou moldura): `{{campo}}`, `{{campo|padrão}}`, `{{#campo}}...{{/campo}}` (só com o
 * campo preenchido) e `{{> figura vista=lado}}`.
 * Os valores entram escapados; `extra` traz o HTML já pronto (o {{conteudo}} da moldura).
 */
export function fillDesignTemplate(template: string, markup: DesignMarkup, extra: Record<string, string> = {}): string {
  const has = (key: string) => (key in extra ? extra[key] !== '' : !!field(markup.fields, key))
  return template
    .replace(/<!--[\s\S]*?-->/g, '')
    // {{#campo}}...{{/campo}}: o trecho só sai com o campo preenchido.
    .replace(/\{\{#\s*([\w.-]+)\s*\}\}([\s\S]*?)\{\{\/\s*\1\s*\}\}/g, (_all, key: string, inner: string) => (has(key) ? inner : ''))
    .replace(/\{\{>\s*figura\b([^}]*)\}\}/g, (_all, args: string) => designFigure(args, markup))
    .replace(/\{\{\s*([\w.-]+)\s*(?:\|([^}]*))?\}\}/g, (all, key: string, fallback: string | undefined) => {
      if (key in extra) return extra[key]!
      const value = field(markup.fields, key)
      if (value !== undefined && value !== '') return escapeHtml(value)
      return fallback !== undefined ? escapeHtml(fallback) : ''
    })
}

/** Os atributos de {{> figura chave=valor ...}}. */
export function figureAttrs(args: string): Record<string, string> {
  return Object.fromEntries([...args.matchAll(/([\w-]+)=(\S+)/g)].map((m) => [m[1]!, m[2]!]))
}

/** A chave de uma figura: os atributos em ordem, o mesmo pedido em qualquer lugar do documento. */
export function figureKey(args: string): string {
  return Object.entries(figureAttrs(args))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join(' ')
}

/**
 * {{> figura vista=lado cotas=...}}: a vista do campo `figura-<vista>` do documento (a imagem pronta) e, com cotas=,
 * a sobreposição de `figura-<vista>-cotas`. Sem imagem pronta, a figura que o renderer do documento gerou
 * (`figuras: <plugin>/<renderer>` no cabeçalho; ex.: a vista em traço do modelo 3D).
 */
export function designFigure(args: string, markup: DesignMarkup): string {
  const options = figureAttrs(args)
  const view = options['vista'] ?? options['view'] ?? ''
  const src = field(markup.fields, `figura-${view}`)
  if (!src) return markup.figures?.[figureKey(args)] ?? ''
  const image = markup.images[src]
  let html = image?.startsWith('<svg') ? image : `<img src="${escapeHtml(image ?? src)}">`
  const dims = field(markup.fields, `figura-${view}-cotas`)
  if (dims && options['cotas'] !== undefined) html += markup.images[dims] ?? ''
  return html
}

/** O sumário ({{> sumario}} num parágrafo): um item por título grande (h2.big) das páginas, com o número da página. */
function tableOfContents(html: string): string {
  const marker = /<p([^>]*)>\{\{&gt;\s*sumario\s*\}\}<\/p>|<p([^>]*)>\{\{>\s*sumario\s*\}\}<\/p>/
  const m = marker.exec(html)
  if (!m) return html.replace(/(<h2[^>]*?) toc="[^"]*"/g, '$1')
  const items: string[] = []
  const pages = html.split(/(?=<section class="page)/)
  for (const page of pages) {
    if (page.includes(m[0])) continue
    const number = /<span class="pn">(\d+)<\/span>/.exec(page)?.[1] ?? ''
    for (const t of page.matchAll(/<h2([^>]*)>([\s\S]*?)<\/h2>/g)) {
      if (!/\sclass="[^"]*\bbig\b/.test(t[1]!)) continue
      const label = /\stoc="([^"]*)"/.exec(t[1]!)?.[1] ?? t[2]!.replace(/<[^>]+>/g, '').trim()
      items.push(`<li><span>${label}</span><i></i><b>${number}</b></li>`)
    }
  }
  const cls = /\sclass="([^"]*)"/.exec(m[1] ?? m[2] ?? '')?.[1]
  return html.replace(m[0], `<ol${cls ? ` class="${cls}"` : ''}>${items.join('')}</ol>`).replace(/(<h2[^>]*?) toc="[^"]*"/g, '$1')
}

/**
 * O HTML do documento pelo design: o Markdown do design pelo marked, a moldura em cada página (com o número), o
 * sumário e a capa na frente. Sai sem sanitizar: quem chama passa pelo DOMPurify antes de pôr no DOM ou imprimir.
 */
export function designMarkdownToHtml(source: string, markup: DesignMarkup): string {
  const body = postprocessDesignHtml(marked.parse(preprocessDesignMarkdown(source, markup), { async: false, gfm: true }) as string, markup)
  let page = markup.cover ? 1 : 0
  const framed = body.replace(/<section([^>]*)>([\s\S]*?)<\/section>/g, (_all, attrs: string, inner: string) => {
    page++
    const section = /\sdata-vv-secao="([^"]*)"/.exec(attrs)?.[1] ?? ''
    const open = attrs.replace(/\sdata-vv-secao="[^"]*"/, '')
    const isCover = /\sclass="[^"]*\bcover\b/.test(open)
    const content = inner.trim()
    if (!markup.frame || isCover) return `<section${open}>${content}</section>`
    // A moldura traz o rodapé; o conteúdo entra no {{conteudo}}, dentro da seção da página.
    const frame = fillDesignTemplate(markup.frame, markup, { conteudo: content, page: String(page).padStart(2, '0'), secao: section })
    return `<section${open}>${frame.trim()}</section>`
  })
  const cover = markup.cover ? fillDesignTemplate(markup.cover, markup).trim() : ''
  return tableOfContents(cover + framed)
}
