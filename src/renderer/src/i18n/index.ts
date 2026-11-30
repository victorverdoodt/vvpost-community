import { createElement, Fragment, type ReactNode } from 'react'
import type { Locale } from '@shared/locale'

/**
 * Tradução da interface (plano de localização no vvpost-enterprise). A chave é o próprio texto em
 * pt-BR, como está no código: `t('Configurações')`. Em português o `t()` devolve a chave; em inglês
 * procura no catálogo de src/renderer/src/i18n/en, carregado só quando o idioma é inglês, antes do
 * primeiro render (main.tsx). Sem tradução, cai no português (o test/i18n.test.ts não deixa isso
 * passar no CI).
 *
 * - Variáveis: `t('Abrir {nome}', { nome })`.
 * - Plural: `t('{n} arquivo', { n, plural: '{n} arquivos' })`; a chave é o singular e o catálogo dá
 *   `{ one, other }`.
 * - Contexto, quando o mesmo texto em português vira palavras diferentes em inglês:
 *   `t('Abrir', { ctx: 'arquivo' })` procura `arquivo|Abrir`.
 * - Com elementos no meio: `tr('Liga com {flag}', { flag: <code>--x</code> })` devolve nós do React.
 */
export type Message = string | { one: string; other: string }
export type Catalog = Record<string, Message>

type Vars = { n?: number; plural?: string; ctx?: string } & Record<string, string | number | boolean | null | undefined>

let active: Locale = 'pt-BR'
let catalog: Catalog | null = null

/** O idioma da interface nesta janela. */
export function locale(): Locale {
  return active
}

/** Liga o idioma e o catálogo (main.tsx, antes do primeiro render; e os testes). */
export function setLocale(next: Locale, messages: Catalog | null): void {
  active = next
  catalog = next === 'pt-BR' ? null : messages
  // Os testes de node também importam este módulo: sem DOM, só não há <html lang>.
  const doc = (globalThis as { document?: { documentElement: { lang: string } } }).document
  if (doc) doc.documentElement.lang = next
}

function pick(key: string, vars: { n?: number; plural?: string; ctx?: string } | undefined): string {
  const n = vars?.n
  const many = typeof n === 'number' && n !== 1
  const hit = catalog?.[vars?.ctx ? `${vars.ctx}|${key}` : key]
  if (hit === undefined) return many && vars?.plural ? vars.plural : key
  if (typeof hit === 'string') return hit
  return many ? hit.other : hit.one
}

// {nome} é variável; {{nome}} é texto (os templates do VVPost).
const PLACEHOLDER = /(?<!\{)\{(\w+)\}(?!\})/g

/** O texto no idioma ativo, com as variáveis trocadas. */
export function t(key: string, vars?: Vars): string {
  const text = pick(key, vars)
  if (!vars) return text
  return text.replace(PLACEHOLDER, (all, name: string) => {
    const v = vars[name]
    return v === undefined ? all : String(v)
  })
}

/** Como o `t()`, mas as variáveis podem ser elementos (um `<code>`, um link, um `<Kbd>`). */
export function tr(key: string, vars: { n?: number; plural?: string; ctx?: string } & Record<string, ReactNode>): ReactNode {
  const text = pick(key, vars)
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
