export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Viewport {
  x: number
  y: number
  zoom: number
}

/** Menor zoom com que um fluxo abre: abaixo disso o texto dos nós não se lê (achado do QA de UI). */
export const OPENING_MIN_ZOOM = 0.6

/**
 * Viewport com que um fluxo abre no canvas. Cabe na tela com até 100% de zoom, como o "Ajustar à tela";
 * quando caber pediria menos que `minZoom` (fluxo largo ou alto), abre em `minZoom` mostrando o começo
 * do fluxo (a borda esquerda, e o topo se também não couber na altura), que é onde a leitura começa.
 * O "Ajustar à tela" continua mostrando o fluxo inteiro.
 */
export function openingViewport(
  bounds: Rect,
  size: { width: number; height: number },
  { padding = 0.1, maxZoom = 1, minZoom = OPENING_MIN_ZOOM }: { padding?: number; maxZoom?: number; minZoom?: number } = {}
): Viewport {
  const padX = size.width * padding
  const padY = size.height * padding
  const fit = Math.min(
    (size.width - 2 * padX) / Math.max(bounds.width, 1),
    (size.height - 2 * padY) / Math.max(bounds.height, 1)
  )
  const zoom = Math.max(Math.min(fit, maxZoom), Math.min(minZoom, maxZoom))
  const w = bounds.width * zoom
  const h = bounds.height * zoom
  const x = w <= size.width - 2 * padX ? (size.width - w) / 2 - bounds.x * zoom : padX - bounds.x * zoom
  const y = h <= size.height - 2 * padY ? (size.height - h) / 2 - bounds.y * zoom : padY - bounds.y * zoom
  return { x, y, zoom }
}
