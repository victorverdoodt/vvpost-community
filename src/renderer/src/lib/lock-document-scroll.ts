/**
 * A janela do app nunca rola: o layout ocupa a tela inteira e cada painel rola por dentro. Sem isto, a roda do mouse
 * numa caixa flutuante (o balão do VVBuilder) que chega ao fim passava a rolagem para o documento, e qualquer
 * scrollIntoView de um filho podia rolar o html, o body ou o #root mesmo com overflow: hidden, deixando um buraco
 * embaixo da barra de status. O CSS (styles.css) tira a rolagem da roda; isto desfaz a que chega por código.
 */
export interface ScrollTarget {
  scrollTop: number
  scrollLeft: number
}

export interface ScrollLockHost {
  addEventListener(type: 'scroll', listener: (e: { target: unknown }) => void, capture: boolean): void
  removeEventListener(type: 'scroll', listener: (e: { target: unknown }) => void, capture: boolean): void
}

/** Volta a zero o que rolou entre as raízes dadas (o documento, o html, o body, o #root); o resto rola à vontade. */
export function lockDocumentScroll(host: ScrollLockHost, roots: () => Array<ScrollTarget | null | undefined>, reset: () => void): () => void {
  const listener = (e: { target: unknown }) => {
    const list = roots()
    const hit = list.some((r) => r && r === e.target) || e.target === host
    if (!hit) return
    let moved = false
    for (const r of list) {
      if (r && (r.scrollTop !== 0 || r.scrollLeft !== 0)) {
        r.scrollTop = 0
        r.scrollLeft = 0
        moved = true
      }
    }
    if (moved || e.target === host) reset()
  }
  host.addEventListener('scroll', listener, true)
  return () => host.removeEventListener('scroll', listener, true)
}
