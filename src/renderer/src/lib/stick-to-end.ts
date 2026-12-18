/**
 * Uma lista de mensagens que fica no fim: abre embaixo, segue as mensagens novas e só para de seguir quando a pessoa
 * rola para cima de propósito. A conversa do balão volta para o fim também quando reaparece (o balão esconde a seção com
 * display: none, e o navegador zera a rolagem dela) e quando o conteúdo cresce depois da primeira pintura.
 */

export interface ScrollBox {
  scrollTop: number
  readonly scrollHeight: number
  readonly clientHeight: number
}

/** Quanto falta para o fim conta como "no fim" (uma linha de folga). */
export const END_SLACK = 24

/**
 * A rolagem diz se a pessoa está no fim. Uma lista escondida (sem altura) não diz nada: o navegador zera a rolagem dela
 * ao esconder, e isso não é a pessoa rolando para cima.
 */
export function readAtEnd(el: ScrollBox, previous: boolean): boolean {
  if (el.clientHeight <= 0) return previous
  return el.scrollHeight - el.scrollTop - el.clientHeight < END_SLACK
}

/** Vai para o fim, se a lista está visível. */
export function scrollToEnd(el: ScrollBox): void {
  if (el.clientHeight > 0) el.scrollTop = el.scrollHeight
}

/** A lista e as mensagens dela (no app, o <ol> e os <li>). */
export interface ListBox extends ScrollBox {
  readonly children: ArrayLike<object>
}
interface Observer {
  observe(target: object, opts?: { childList: true }): void
  disconnect(): void
}
export interface Observers {
  ResizeObserver?: new (cb: () => void) => Observer
  MutationObserver?: new (cb: () => void) => Observer
}

/**
 * Segue o fim enquanto atEnd() diz que a pessoa está lá: quando a lista muda de tamanho (reaparece, o balão cresce) e
 * quando uma mensagem muda de altura depois de pintada. Devolve o desligar.
 */
export function followEnd(el: ListBox, atEnd: () => boolean, o: Observers = globalThis as unknown as Observers): () => void {
  if (!o.ResizeObserver) return () => {}
  const resize = new o.ResizeObserver(() => {
    if (atEnd()) scrollToEnd(el)
  })
  const watch = () => {
    resize.observe(el)
    for (const child of Array.from(el.children)) resize.observe(child)
  }
  watch()
  const added = o.MutationObserver ? new o.MutationObserver(watch) : null
  added?.observe(el, { childList: true })
  return () => {
    resize.disconnect()
    added?.disconnect()
  }
}

/**
 * A altura de uma seção do balão. A da conversa aberta ocupa o balão e encolhe: a lista de mensagens rola por dentro,
 * começa no fim e segue as novas. Com shrink-0, a seção crescia até o tamanho da conversa, quem rolava era o balão
 * inteiro, e a conversa abria no topo. As seções da lista (sem conversa aberta) ficam com a altura delas, uma embaixo
 * da outra.
 */
export function sectionFit(hidden: boolean, open: boolean): string {
  return !hidden && open ? 'min-h-0 flex-1' : 'min-h-0 shrink-0' // i18n-ignore: classes
}
