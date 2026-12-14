/**
 * O tema do app como as páginas isoladas o recebem (páginas de plugin e blocos vivos da documentação): os tokens do
 * design system e o esquema de cores, para o conteúdo do iframe ficar com a cara do VVPost.
 */

/** O esquema do app (o body do VVPost diz color-scheme), não o do sistema: a página acompanha o que a pessoa vê. */
export const appColorScheme = (): 'light' | 'dark' => (getComputedStyle(document.body).colorScheme.includes('light') ? 'light' : 'dark')

const TOKENS = ['surface', 'panel', 'elevated', 'fg', 'muted', 'faint', 'border', 'border-subtle', 'accent', 'accent-hover', 'success', 'warning', 'danger', 'info'] as const

/** Os tokens do design system como a página os recebe: surface, fg, accent... e font-sans, font-mono, radius-control, radius-card. */
export function pageTheme(): Record<string, string> {
  const css = getComputedStyle(document.documentElement)
  const theme: Record<string, string> = {}
  for (const name of TOKENS) {
    const value = css.getPropertyValue(`--color-${name}`).trim()
    if (value) theme[name] = value
  }
  for (const name of ['font-sans', 'font-mono', 'radius-control', 'radius-card']) {
    const value = css.getPropertyValue(`--${name}`).trim()
    if (value) theme[name] = value
  }
  return theme
}
