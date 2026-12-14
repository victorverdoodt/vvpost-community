// Fora do index do design system: marked, DOMPurify e Mermaid só entram nos chunks dos
// módulos que mostram documentação (Catálogo e a documentação rica), nunca no cold start.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { blankHeader } from '@vvpost/core/docs/page-header'
import DOMPurify from 'dompurify'
import { marked } from 'marked'
import { isWorkspaceLink } from '@vvpost/core/docs/publish/blocks'
import { splitFlowchart } from '@vvpost/core/docs/mermaid-split'
import { sliceTallSvg } from '@vvpost/core/docs/svg-slices'
import { markdownWithLines } from './markdown-lines'
import {
  DIAGRAM_CACHE_LIMIT,
  estimateDiagramHeight,
  LruCache,
  predictHeight,
  svgBox,
  tableReserve,
  wrapTables,
  type MeasuredSize
} from './lazy-content'
import { keepHeight, watchDiagram } from './lazy-diagrams'
import { untangleC4 } from './c4-untangle'
import { diagramTheme } from './c4-geometry'
import { mermaidThemeVariables, parseColorTokens } from './mermaid-theme'
import { mountWidgets } from './widget-frames'
import { widgetTitle } from '@vvpost/core/docs/widgets'
import { designMarkdownToHtml, type DesignMarkup } from '@vvpost/core/docs/design-markdown'
import tokensCss from '../tokens/tokens.css?raw'

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif'
import { addInk, splitInk } from './ink'
import { t } from '../../i18n'

type MermaidApi = (typeof import('mermaid'))['default']
type IconPack = Parameters<MermaidApi['registerIconPacks']>[0][number] & {
  icons: { icons: Record<string, { body: string }> }
}

/** Miolo de SVG de um ícone pelo DOMPurify (perfil SVG): pacotes de plugin são dados de terceiros. */
export function cleanSvgBody(body: string): string {
  const svg = DOMPurify.sanitize(`<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`, {
    USE_PROFILES: { svg: true, svgFilters: true }
  })
  const template = document.createElement('template')
  template.innerHTML = svg
  return template.content.firstElementChild?.innerHTML ?? ''
}

/** Pacotes de ícones dos diagramas: o vv do VVPost e os dos plugins ligados, já sanitizados. */
let iconPacks: Promise<IconPack[]> | null = null
export function diagramIconPacks(): Promise<IconPack[]> {
  return (iconPacks ??= Promise.all([
    import('./vv-icons.json').then((m) => ({
      name: 'vv',
      icons: m.default as IconPack['icons']
    })),
    window.vvpost
      .diagramCatalog()
      .then((r) => (r.ok ? r.value.iconPacks : []))
      .catch(() => [])
  ]).then(([vv, plugins]) => [
    vv as IconPack,
    ...plugins.map(
      (p) =>
        ({
          name: p.prefix,
          icons: {
            ...p.icons,
            icons: Object.fromEntries(
              Object.entries(p.icons.icons).map(([k, icon]) => [k, { ...icon, body: cleanSvgBody(icon.body) }])
            )
          }
        }) as IconPack
    )
  ]))
}

// Mermaid é o maior pedaço do painel: só carrega quando o primeiro diagrama aparece.
let mermaid: Promise<MermaidApi> | null = null
let registered: IconPack[] | null = null
const getMermaid = async () => {
  const m = await (mermaid ??= import('mermaid').then(({ default: m }) => {
    m.initialize({
      startOnLoad: false,
      // strict: sem HTML nem cliques nos rótulos; o SVG sai sanitizado.
      securityLevel: 'strict',
      theme: 'dark',
      fontFamily: FONT
    })
    return m
  }))
  const packs = await diagramIconPacks()
  if (registered !== packs) {
    m.registerIconPacks(packs)
    registered = packs
  }
  return m
}

/** Lê de novo os ícones dos plugins (ligou ou desligou um plugin): vale a partir do próximo diagrama. */
export function reloadDiagramIcons(): void {
  iconPacks = null
  drawn.clear()
}

let diagramCount = 0

/**
 * Onde o Mermaid monta o rascunho para medir o diagrama. Sem isto ele vai solto no body, do tamanho
 * do diagrama, e a janela ganha por um instante uma barra de rolagem por cima da prévia (a piscada à
 * direita enquanto se rola). Fixo e sem tamanho, o rascunho é medido normalmente mas não ocupa lugar.
 */
function sketchArea(): HTMLElement {
  let area = document.getElementById('vvpost-mermaid-sketch')
  if (!area) {
    area = document.createElement('div')
    area.id = 'vvpost-mermaid-sketch'
    area.setAttribute('aria-hidden', 'true')
    area.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;overflow:hidden;pointer-events:none'
    document.body.append(area)
  }
  return area
}

/**
 * C4: as linhas do Mermaid cruzam caixas e rótulos (c4-untangle.ts). O SVG é montado no rascunho só
 * para medir e arrumar; se algo der errado, fica o desenho original.
 */
function tidyC4(svg: string, source: string): string {
  const holder = document.createElement('div')
  sketchArea().append(holder)
  try {
    holder.innerHTML = svg
    const el = holder.querySelector('svg')
    if (!el) return svg
    untangleC4(el, diagramTheme(source))
    return el.outerHTML
  } catch {
    return svg
  } finally {
    holder.remove()
  }
}

/**
 * Diagrama sem tema próprio sai nas cores dos tokens (auditoria R10). Vai como %%{init}%% do diagrama
 * e não no initialize: o Mermaid soma as themeVariables do initialize a qualquer tema pedido depois,
 * e o PDF e a exportação (tema claro pelo %%{init}%%) herdariam as cores escuras. O C4 tem as cores
 * dele e o acabamento do c4-untangle, e fica no tema escuro de sempre.
 */
let appInit: string | null = null
function withAppTheme(code: string): string {
  if (/^\s*(%%\{\s*init|---)/.test(code) || /^\s*C4\w+/.test(code)) return code
  appInit ??= `%%{init: ${JSON.stringify({ theme: 'base', themeVariables: mermaidThemeVariables(parseColorTokens(tokensCss), FONT) })}}%%`
  // No fim, para o erro de sintaxe apontar a mesma linha que a pessoa vê.
  return `${code}\n${appInit}`
}

/** Renderiza Mermaid em SVG; com erro de sintaxe devolve a mensagem. */
export async function renderMermaid(source: string): Promise<{ svg: string } | { error: string }> {
  const id = `vvpost-mermaid-${++diagramCount}`
  try {
    const m = await getMermaid()
    // A camada da caneta (ink.ts) não passa pelo Mermaid: os traços entram por cima do desenho.
    const { code, strokes } = splitInk(source)
    const { svg } = await m.render(id, withAppTheme(code), sketchArea())
    return { svg: addInk(svg.includes('aria-roledescription="c4"') ? tidyC4(svg, code) : svg, strokes) }
  } catch (err) {
    return { error: (err as Error).message || String(err) }
  } finally {
    // Com erro, o Mermaid deixa o rascunho do SVG para trás.
    document.getElementById(`d${id}`)?.remove()
  }
}

/** SVGs da visualização por fonte (lazy-diagrams.ts): voltar a um diagrama não roda o Mermaid de novo. */
const drawn = new LruCache<string, Promise<{ svg: string } | { error: string }>>(DIAGRAM_CACHE_LIMIT)

/** renderMermaid com o cache da visualização; um pedido igual em andamento é o mesmo. */
function drawDiagram(source: string): Promise<{ svg: string } | { error: string }> {
  const hit = drawn.get(source)
  if (hit) return hit
  const promise = renderMermaid(source)
  drawn.set(source, promise)
  // Erro não fica no cache: um ícone de plugin que faltava pode chegar depois.
  void promise.then((r) => 'error' in r && drawn.delete(source))
  return promise
}

/*
 * Alturas já vistas, por fonte (só números: bem mais que os SVGs do cache). Um diagrama ou imagem que
 * volta à tela, ou aparece de novo em outro documento, nasce com a altura que vai ter.
 */
const SIZE_MEMORY_LIMIT = 2000
const diagramSizes = new LruCache<string, MeasuredSize>(SIZE_MEMORY_LIMIT)
const imageSizes = new LruCache<string, { width: number; height: number }>(SIZE_MEMORY_LIMIT)

/** Altura a reservar para um diagrama numa caixa desta largura, antes de desenhá-lo. */
function diagramReserve(source: string, width: number): number {
  const seen = diagramSizes.get(source)
  // Sem arredondar: meio pixel por diagrama, em centenas deles, vira uma página que muda de altura.
  return seen ? predictHeight(seen, width) : estimateDiagramHeight(source, width)
}

/** Guarda a altura com que o diagrama acabou de aparecer (o min-height do lugar já saiu). */
function rememberDiagram(source: string, el: HTMLElement, svg: string): void {
  const { width, height } = el.getBoundingClientRect()
  if (width > 0 && height > 0) diagramSizes.set(source, { width, height, box: svgBox(svg) ?? undefined })
}

/**
 * Imagens do Markdown: a de tamanho já conhecido ganha width/height (o navegador reserva a proporção
 * antes de carregar); as outras ensinam o tamanho ao carregar. Tabelas fora da tela reservam a
 * altura pelas linhas, não 12rem fixos.
 */
function reserveMedia(root: HTMLElement): void {
  for (const img of root.querySelectorAll<HTMLImageElement>('img')) {
    img.decoding = 'async'
    const src = img.currentSrc || img.src
    const known = src ? imageSizes.get(src) : undefined
    if (known && !img.hasAttribute('width') && !img.hasAttribute('height')) {
      img.width = known.width
      img.height = known.height
    }
    const learn = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        imageSizes.set(img.currentSrc || img.src, { width: img.naturalWidth, height: img.naturalHeight })
      }
    }
    if (img.complete) learn()
    else img.addEventListener('load', learn, { once: true })
  }
  for (const table of root.querySelectorAll<HTMLElement>('.md-table')) {
    table.style.setProperty('contain-intrinsic-height', `auto ${tableReserve(table.querySelectorAll('tr').length)}`)
  }
}

/**
 * Quem mostra a documentação e sabe editar diagramas (o módulo Documentação) passa aqui o que
 * fazer com o código de um diagrama: cada diagrama ganha um botão Editar. Sem provedor, nada muda.
 */
export const DiagramEditContext = createContext<((code: string, label: string) => void) | null>(null)

/** Âncoras dos títulos no formato do GitHub (as do sumário do documento), na ordem do texto. */
function headingAnchors(root: ParentNode): [HTMLElement, string][] {
  const seen = new Map<string, number>()
  return [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].map((h) => {
    const base = (h.textContent ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .replace(/\s/g, '-')
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return [h, n ? `${base}-${n}` : base]
  })
}

/** Links da documentação: https abre no navegador do sistema, #âncora rola até o título; o resto não navega. */
function handleLinks(e: MouseEvent<HTMLElement>) {
  const link = (e.target as HTMLElement).closest('a')
  if (!link) return
  e.preventDefault()
  const href = link.getAttribute('href') ?? ''
  if (href.startsWith('https://')) window.open(href)
  else if (href.startsWith('#')) {
    const id = decodeURIComponent(href.slice(1))
    headingAnchors(e.currentTarget).find(([, a]) => a === id)?.[0].scrollIntoView({ block: 'start' })
  }
}

/**
 * Página A4 em retrato com as margens, em px de tela (96 por polegada): o diagrama mais alto que
 * isso é encolhido pelo CSS até caber; se precisaria encolher abaixo de MIN_DIAGRAM_SCALE do
 * tamanho natural (letra pequena demais), ele sai em faixas de uma página em vez disso.
 */
const PAGE_PX = { width: 660, height: 860 }
const MIN_DIAGRAM_SCALE = 0.6
/** A partir daqui, um fluxograma com etapas sai dividido (um diagrama por etapa) no PDF. */
const SPLIT_DIAGRAM_RATIO = 1.6

/**
 * As faixas de altura ocupadas pelos nós, grupos e textos do diagrama, nas coordenadas do viewBox:
 * o corte entre as páginas passa entre elas. Mede num nó fora da tela; sem layout (jsdom), nenhuma.
 */
function diagramBlocks(svg: string): [number, number][] {
  const host = document.createElement('div')
  host.style.cssText = 'position:absolute;left:-100000px;top:0;width:1000px;visibility:hidden'
  host.innerHTML = svg
  document.body.appendChild(host)
  try {
    const el = host.querySelector('svg')
    const box = el?.viewBox.baseVal
    const frame = el?.getBoundingClientRect()
    if (!el || !box || !frame || !frame.height || !box.height) return []
    const scale = box.height / frame.height
    return [...el.querySelectorAll('g.node, g.cluster, g.edgeLabel, g.label, text, foreignObject')]
      .map((n) => n.getBoundingClientRect())
      .filter((r) => r.height > 0)
      .map((r) => [box.y + (r.top - frame.top) * scale, box.y + (r.bottom - frame.top) * scale] as [number, number])
  } finally {
    host.remove()
  }
}

/**
 * HTML de impressão do Markdown (PDF da documentação): o mesmo marked + DOMPurify da tela e
 * os blocos ```mermaid já em SVG, no tema claro, para o papel.
 */
export async function markdownToPrintHtml(source: string, mermaidInit = '%%{init: {"theme": "default"}}%%', design?: DesignMarkup): Promise<string> {
  // Documento com design: as páginas, a capa e a moldura pelo design do modelo, pelo mesmo DOMPurify (o SVG das chamadas,
  // as setas com marker e os SVGs embutidos ficam; script e evento não).
  if (design) return DOMPurify.sanitize(designMarkdownToHtml(source, design), { ADD_TAGS: ['marker'], ADD_ATTR: ['marker-end', 'marker-start'] })
  const root = document.createElement('div')
  root.innerHTML = DOMPurify.sanitize(marked.parse(source, { async: false, gfm: true }) as string)
  // O diagrama que já traz o próprio %%{init}%% fica com ele.
  const draw = (text: string) => renderMermaid(/^\s*%%\{\s*init/.test(text) ? text : `${mermaidInit}\n${text}`)
  const ratio = (svg: string) => {
    const [, , w, h] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '').split(/\s+/).map(Number)
    return w && h ? h / w : 0
  }
  // Quanto o diagrama alto encolhe (sobre o tamanho natural) para caber numa página. O largo já
  // encolhe para a largura de qualquer jeito: dividir na altura não ajuda, então conta como 1.
  const fitScale = (svg: string) => {
    const [, , w, h] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '').split(/\s+/).map(Number)
    if (!w || !h) return 1
    const byWidth = Math.min(1, PAGE_PX.width / w)
    return h * byWidth <= PAGE_PX.height ? 1 : PAGE_PX.height / h
  }
  const figureOf = (svg: string, caption?: string) => {
    const figure = document.createElement('figure')
    figure.className = 'mermaid-diagram'
    figure.innerHTML = svg
    if (caption) {
      const label = document.createElement('figcaption')
      label.textContent = caption
      figure.prepend(label)
    }
    return figure
  }
  // Um diagrama muito alto encolhido para uma página fica ilegível, e inteiro ele não cabe numa
  // página (o Chrome não divide um SVG: a página de antes ficava em branco e o fim era cortado).
  // Ele sai em faixas da altura de uma página, cortadas no vão entre os nós (svg-slices.ts).
  const figuresOf = (svg: string): HTMLElement[] => {
    if (fitScale(svg) >= MIN_DIAGRAM_SCALE) return [figureOf(svg)]
    const slices = sliceTallSvg(svg, { blocks: diagramBlocks(svg) })
    return slices.map((slice, i) => {
      const figure = figureOf(slice)
      if (i > 0) figure.classList.add('mermaid-slice')
      return figure
    })
  }
  for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-mermaid')) {
    const text = code.textContent ?? ''
    const result = await draw(text)
    if (!('svg' in result)) {
      const figure = document.createElement('figure')
      figure.className = 'mermaid-diagram mermaid-error'
      figure.textContent = t('Diagrama Mermaid inválido: {error}', { error: result.error })
      code.parentElement!.replaceWith(figure)
      continue
    }
    // Alto demais para uma página: um diagrama por etapa (subgraph), em vez de cortar no meio.
    const parts = ratio(result.svg) > SPLIT_DIAGRAM_RATIO ? splitFlowchart(text) : null
    const drawn: Awaited<ReturnType<typeof draw>>[] = []
    // Um por vez: o Mermaid desenha num nó temporário do documento.
    for (const p of parts ?? []) drawn.push(await draw(p.source))
    if (parts && drawn.every((d) => 'svg' in d)) {
      const figures = drawn.map((d, i) => figureOf((d as { svg: string }).svg, t('Etapa {x1} de {length} · {title}', { x1: i + 1, length: parts.length, title: parts[i]!.title })))
      code.parentElement!.replaceWith(...figures)
    } else code.parentElement!.replaceWith(...figuresOf(result.svg))
  }
  // Bloco vivo no papel: um quadro com o título, porque o HTML só roda na tela (no app ou no site).
  let widgets = 0
  for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-widget')) {
    const figure = document.createElement('figure')
    figure.className = 'widget-print'
    const title = widgetTitle(code.textContent ?? '') ?? t('Bloco interativo {n}', { n: ++widgets })
    figure.textContent = t('{title}: bloco interativo, aberto na documentação do app ou do site.', { title })
    code.parentElement!.replaceWith(figure)
  }
  // No papel não dá para abrir um <details>: tudo sai aberto.
  for (const details of root.querySelectorAll('details')) details.open = true
  // Link para um arquivo do workspace (decisoes/0001.md, flows/x.flow.vvpost.json) não abre no
  // papel e expõe o caminho interno: fica só o texto. Links da web e âncoras do sumário seguem.
  for (const a of root.querySelectorAll('a[href]')) {
    if (!isWorkspaceLink(a.getAttribute('href') ?? '')) continue
    a.replaceWith(...a.childNodes)
  }
  // Ids nos títulos: os links do sumário funcionam no PDF.
  for (const [h, id] of headingAnchors(root)) h.id = id
  return root.innerHTML
}

/**
 * Markdown da documentação viva. O texto vem dos arquivos do workspace (de um
 * repositório qualquer), então o HTML passa pelo DOMPurify antes de entrar no DOM.
 * Blocos ```mermaid viram diagramas e blocos ```widget, iframes isolados (widget-frames.ts).
 */
export function Markdown({ source, className = '', lines = false, widgets = false }: { source: string; className?: string; lines?: boolean; widgets?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const edit = useContext(DiagramEditContext)
  const editRef = useRef(edit)
  editRef.current = edit
  // lines: cada bloco leva a linha do texto (data-line), para o editor ligar a prévia ao texto.
  // As tabelas vão num div.md-table, onde o content-visibility (styles.css) poupa as que estão fora da tela.
  // O cabeçalho da página (--- tipo, id, herda... ---) é do objeto, não do texto: some, sem mudar a numeração das linhas.
  const html = useMemo(() => {
    const text = blankHeader(source)
    return wrapTables(DOMPurify.sanitize(lines ? markdownWithLines(text) : (marked.parse(text, { async: false, gfm: true }) as string)))
  }, [source, lines])

  // Cada ```mermaid vira um lugar reservado que só ganha o SVG perto da tela (lazy-diagrams.ts).
  useEffect(() => {
    const root = ref.current
    if (!root) return
    // Os blocos ```widget viram iframes isolados (widget-frames.ts), só na documentação do workspace (widgets): o README
    // de um plugin do catálogo ou a descrição de um conector importado mostram o código, sem rodar.
    const stops: (() => void)[] = widgets ? [mountWidgets(root)] : []
    let n = 0
    // Uma leitura de layout só: os diagramas ocupam a largura do texto.
    const width = root.clientWidth
    reserveMedia(root)
    for (const code of root.querySelectorAll<HTMLElement>('pre > code.language-mermaid')) {
      const pre = code.parentElement!
      const text = code.textContent ?? ''
      const label = `Diagrama ${++n}`
      const figure = document.createElement('figure')
      figure.className = 'mermaid-diagram mermaid-pending'
      figure.setAttribute('aria-label', label)
      if (pre.dataset.line) figure.dataset.line = pre.dataset.line
      if (editRef.current) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'mermaid-edit'
        button.textContent = 'Editar'
        button.title = t('Abrir no editor de diagramas')
        button.setAttribute('aria-label', `Editar ${label.toLowerCase()}`)
        button.addEventListener('click', () => editRef.current?.(text, label))
        figure.append(button)
      }
      const body = document.createElement('div')
      body.className = 'mermaid-body'
      figure.append(body)
      figure.style.minHeight = `${diagramReserve(text, width)}px`
      pre.replaceWith(figure)
      let visible = false
      stops.push(
        watchDiagram(figure, {
          show() {
            if (visible) return
            visible = true
            void drawDiagram(text).then((result) => {
              if (!visible || !figure.isConnected) return
              if ('svg' in result) {
                body.innerHTML = result.svg
                figure.classList.remove('mermaid-error')
              } else {
                body.textContent = t('Diagrama Mermaid inválido: {error}', { error: result.error })
                figure.classList.add('mermaid-error')
              }
              figure.classList.remove('mermaid-pending')
              figure.style.minHeight = ''
              if ('svg' in result) rememberDiagram(text, figure, result.svg)
            })
          },
          hide() {
            if (!visible) return
            visible = false
            if (!body.firstChild) return
            keepHeight(figure)
            body.replaceChildren()
            figure.classList.add('mermaid-pending')
          }
        })
      )
    }
    return () => {
      for (const stop of stops) stop()
    }
  }, [html, widgets])

  return (
    <div
      ref={ref}
      className={`markdown ${className}`}
      onClick={handleLinks}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

/** Diagrama gerado pelo catálogo (herança, auth). */
export function MermaidDiagram({ source, label }: { source: string; label: string }) {
  const edit = useContext(DiagramEditContext)
  const [result, setResult] = useState<{ svg: string } | { error: string } | null>(null)
  const slot = useRef<HTMLDivElement>(null)
  // Só desenha perto da tela e solta o SVG longe dela, como os diagramas do Markdown (lazy-diagrams.ts).
  useEffect(() => {
    const el = slot.current
    if (!el) return
    let visible = false
    setResult(null)
    el.style.minHeight = `${diagramReserve(source, el.clientWidth)}px`
    return watchDiagram(el, {
      show() {
        if (visible) return
        visible = true
        void drawDiagram(source).then((r) => {
          if (visible) setResult(r)
        })
      },
      hide() {
        if (!visible) return
        visible = false
        keepHeight(el)
        setResult(null)
      }
    })
  }, [source])
  useLayoutEffect(() => {
    const el = slot.current
    if (!result || !el) return
    el.style.minHeight = ''
    if ('svg' in result) rememberDiagram(source, el, result.svg)
  }, [result, source])

  return (
    <div ref={slot} className={result ? 'mermaid-slot' : 'mermaid-slot mermaid-waiting'} data-diagram={label}>
      <MermaidDiagramBody result={result} source={source} label={label} edit={edit} />
    </div>
  )
}

function MermaidDiagramBody({
  result,
  source,
  label,
  edit
}: {
  result: { svg: string } | { error: string } | null
  source: string
  label: string
  edit: ((code: string, label: string) => void) | null
}) {
  if (!result) return <div className="text-xs text-muted">{t('Desenhando {label}…', { label })}</div>
  if ('error' in result) {
    return (
      <pre className="overflow-auto rounded-md border border-danger/40 p-2 text-xs text-danger">
        {result.error}
        {'\n\n'}
        {source}
      </pre>
    )
  }
  const figure = (
    <figure
      className="mermaid-diagram"
      aria-label={label}
      role="img"
      dangerouslySetInnerHTML={{ __html: result.svg }}
    />
  )
  if (!edit) return figure
  return (
    <div className="mermaid-editable">
      <button
        type="button"
        className="mermaid-edit"
        title={t('Abrir no editor de diagramas')}
        aria-label={t('Editar {label}', { label })}
        onClick={() => edit(source, label)}
      >
        {t('Editar')}
      </button>
      {figure}
    </div>
  )
}
