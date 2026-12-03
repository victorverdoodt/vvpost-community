import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { ArrowUpToLine } from 'lucide-react'
import { cx, DockablePane, IconButton } from '../../design-system'
import { t } from '../../i18n'

interface Item {
  el: HTMLElement
  text: string
  level: number
}

/** Abaixo disto o documento cabe em pouco mais de uma tela: sem sumário no texto, a barra não aparece. */
const LONG_DOCUMENT = 2
/** Distância do topo da área de leitura a partir da qual um título conta como a seção atual. */
const READING_LINE = 96

/** Texto de um título sem os botões que a tela acrescenta (o "Testar" dos endpoints). */
const headingText = (h: Element) =>
  [...h.childNodes]
    .filter((n) => !(n instanceof HTMLButtonElement))
    .map((n) => n.textContent)
    .join('')
    .trim()

/**
 * O primeiro bloco do documento que começa na área de leitura e a distância dele até o topo,
 * medidos antes da barra entrar ou sair, para a rolagem voltar a mostrá-lo no mesmo lugar.
 */
function readingBlock(root: HTMLElement | null, content: HTMLElement | null): { el: Element; top: number } | null {
  if (!root || !content || root.scrollTop === 0) return null
  const top = root.getBoundingClientRect().top
  for (const el of content.querySelectorAll('.markdown > *')) {
    const box = el.getBoundingClientRect()
    if (box.top >= top) return { el, top: box.top - top }
  }
  return null
}

const isSummary = (h: Element) => /^(\d+(\.\d+)*\.?\s+)?sumário$/i.test(headingText(h))

/**
 * Sumário fixo ao lado do documento do projeto: aparece quando o sumário escrito no texto sai da
 * área visível (ou o documento é longo e não tem sumário), com os títulos de seção e a seção em
 * leitura destacada. Fica no mesmo lugar e largura do sumário da referência gerada.
 */
export function DocsOutline({ scroller, content, source }: { scroller: RefObject<HTMLElement>; content: RefObject<HTMLElement>; source: string }) {
  const [items, setItems] = useState<Item[]>([])
  const [summary, setSummary] = useState<HTMLElement | null>(null)
  // Até o observador responder, o sumário do texto conta como visível: a barra não pisca ao abrir.
  const [summaryVisible, setSummaryVisible] = useState(true)
  const [long, setLong] = useState(false)
  const [active, setActive] = useState(-1)

  // Títulos do documento: relidos quando o Markdown monta (diagramas e botões mudam o DOM depois).
  useEffect(() => {
    const root = content.current
    if (!root) return
    let frame = 0
    const read = () => {
      frame = 0
      const headings = [...root.querySelectorAll<HTMLElement>('.markdown h2, .markdown h3')]
      const found = headings.find(isSummary) ?? null
      setSummary(found)
      setItems(
        headings
          .filter((h) => h !== found && !h.closest('figure'))
          .map((el) => ({ el, text: headingText(el), level: el.tagName === 'H2' ? 2 : 3 }))
          .filter((i) => i.text)
      )
      const s = scroller.current
      setLong(!!s && s.scrollHeight > s.clientHeight * LONG_DOCUMENT)
    }
    read()
    const observer = new MutationObserver(() => {
      frame ||= requestAnimationFrame(read)
    })
    observer.observe(root, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [content, scroller, source])

  // O sumário do texto (o título e a lista logo abaixo) na área visível.
  useEffect(() => {
    const root = scroller.current
    if (!summary || !root) return
    const parts = [summary, summary.nextElementSibling].filter((e): e is Element => !!e)
    const shown = new Set<Element>()
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) shown.add(e.target)
          else shown.delete(e.target)
        }
        setSummaryVisible(shown.size > 0)
      },
      { root }
    )
    for (const p of parts) observer.observe(p)
    return () => observer.disconnect()
  }, [summary, scroller])

  // A seção em leitura: o último título que já passou da linha de leitura. No fim do documento as
  // últimas seções não sobem até a linha: ali vale o último título que aparece na tela.
  useEffect(() => {
    const root = scroller.current
    if (!root || !items.length) return
    let frame = 0
    const update = () => {
      frame = 0
      const box = root.getBoundingClientRect()
      const end = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2
      const line = end ? box.bottom : box.top + READING_LINE
      let current = -1
      for (const [i, item] of items.entries()) {
        if (item.el.getBoundingClientRect().top <= line) current = i
        else break
      }
      setActive(current)
    }
    update()
    const onScroll = () => {
      frame ||= requestAnimationFrame(update)
    }
    root.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      root.removeEventListener('scroll', onScroll)
      cancelAnimationFrame(frame)
    }
  }, [items, scroller])

  const go = useCallback((el: Element) => el.scrollIntoView({ block: 'start' }), [])

  const show = items.length >= 2 && (summary ? !summaryVisible : long)
  // O item da seção em leitura fica à vista na barra: num documento longo a lista do sumário passa da
  // altura da tela, e o destaque descia (ou subia) para fora dela enquanto o texto rolava.
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const button = list.current?.querySelector<HTMLElement>('[aria-current]')
    const nav = list.current?.closest('nav')
    if (!button || !nav) return
    const box = nav.getBoundingClientRect()
    const item = button.getBoundingClientRect()
    const margin = item.height * 2
    if (item.top < box.top + margin) nav.scrollTop -= box.top + margin - item.top
    else if (item.bottom > box.bottom - margin) nav.scrollTop += item.bottom - (box.bottom - margin)
  }, [active, items, show])

  // A barra entra (ou sai) no meio da rolagem quando o sumário do texto sai (ou volta) da tela: a
  // coluna do texto muda de largura e a página se refaz. Não há espaço reservado para ela (ficava um
  // vão vazio ao lado do texto enquanto o sumário estava na tela); em vez disso, o bloco que estava no
  // alto da tela volta para o mesmo lugar antes do quadro ser pintado, e o texto não pula.
  const anchor = useRef<{ el: Element; top: number } | null>(null)
  const shown = useRef(show)
  if (shown.current !== show) {
    shown.current = show
    anchor.current = readingBlock(scroller.current, content.current)
  }
  useLayoutEffect(() => {
    const a = anchor.current
    const root = scroller.current
    anchor.current = null
    if (!a || !root || !a.el.isConnected) return
    const delta = a.el.getBoundingClientRect().top - root.getBoundingClientRect().top - a.top
    if (Math.abs(delta) >= 1) root.scrollTop += delta
  }, [show, scroller])

  if (!show) return null
  return (
    <DockablePane
      as="nav"
      id="docs.toc"
      title={t('Sumário')}
      dockLabel={t('o sumário')}
      label={t('Largura do sumário')}
      defaultSize={256}
      min={180}
      max={560}
      className="overflow-auto border-r border-border-subtle p-2 text-xs"
      aria-label={t('Sumário fixo do documento')}
      actions={
        summary && (
          <IconButton label={t('Ir para o sumário do texto')} onClick={() => go(summary)}>
            <ArrowUpToLine size={14} aria-hidden />
          </IconButton>
        )
      }
    >
      <ul ref={list} className="flex flex-col gap-0.5">
        {items.map((item, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => go(item.el)}
              aria-current={i === active ? 'location' : undefined}
              title={item.text}
              style={{ paddingLeft: `${0.5 + (item.level - 2) * 0.75}rem` }}
              className={cx(
                'flex w-full items-center rounded-[var(--radius-control)] py-1 pr-2 text-left hover:bg-elevated hover:text-fg',
                i === active ? 'bg-elevated font-medium text-fg' : item.level === 2 ? 'text-fg' : 'text-muted'
              )}
            >
              <span className="truncate">{item.text}</span>
            </button>
          </li>
        ))}
      </ul>
    </DockablePane>
  )
}
