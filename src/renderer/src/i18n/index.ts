import { createElement, Fragment, type ReactNode } from 'react'
import { message, PLACEHOLDER } from '@shared/i18n'

/**
 * Tradução da interface: o `t()` é o de src/shared/i18n.ts (o mesmo do main), com o catálogo
 * inglês de src/renderer/src/i18n/en, carregado só quando o idioma é inglês, antes do primeiro
 * render (main.tsx). Aqui fica o `tr()`, para frases com elementos no meio.
 */
export { locale, setLocale, t, type Catalog, type Message } from '@shared/i18n'

/** Como o `t()`, mas as variáveis podem ser elementos (um `<code>`, um link, um `<Kbd>`). */
export function tr(key: string, vars: { n?: number; plural?: string; ctx?: string } & Record<string, ReactNode>): ReactNode {
  const text = message(key, vars)
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(PLACEHOLDER)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    const v = vars[m[1]!]
    parts.push(v === undefined ? m[0] : typeof v === 'object' && v !== null ? v : String(v))
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return createElement(Fragment, null, ...parts)
}
