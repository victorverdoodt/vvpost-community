/** Idiomas da interface; src/shared/locale.ts resolve qual vale. */
import { setTranslator, type ObTranslator } from '@vvpost/open-backend/i18n'

export type Locale = 'pt-BR' | 'en'

/**
 * Tradução (plano de localização no vvpost-enterprise), a mesma no motor, no renderer e no main
 * (src/shared/i18n.ts reexporta este módulo). A chave é o
 * próprio texto em pt-BR, como está no código: `t('Configurações')`. Em português o `t()` devolve a
 * chave; em inglês procura no catálogo do processo (src/renderer/src/i18n/en no renderer,
 * src/main/i18n/en.ts no main). Sem tradução, cai no português (o test/i18n.test.ts não deixa isso
 * passar no CI).
 *
 * - Variáveis: `t('Abrir {nome}', { nome })`.
 * - Plural: `t('{n} arquivo', { n, plural: '{n} arquivos' })`; a chave é o singular e o catálogo dá
 *   `{ one, other }`.
 * - Contexto, quando o mesmo texto em português vira palavras diferentes em inglês:
 *   `t('Abrir', { ctx: 'arquivo' })` procura `arquivo|Abrir`.
 */
export type Message = string | { one: string; other: string }
export type Catalog = Record<string, Message>

export type Vars = { n?: number; plural?: string; ctx?: string } & Record<string, string | number | boolean | null | undefined>

let active: Locale = 'pt-BR'
let catalog: Catalog | null = null
// No main, o MCP responde sempre em português, mesmo com a interface em inglês: o idioma da chamada
// vem de um contexto (AsyncLocalStorage, em src/main/i18n), que vale mais que o da interface.
let scoped: () => Locale | undefined = () => undefined

/** O idioma em uso: o do contexto da chamada, se houver, ou o da interface. */
export function locale(): Locale {
  return scoped() ?? active
}

/** Liga o idioma e o catálogo do processo. */
export function setLocale(next: Locale, messages: Catalog | null): void {
  active = next
  catalog = messages
  // Os testes de node também importam este módulo: sem DOM, só não há <html lang>.
  const doc = (globalThis as { document?: { documentElement: { lang: string } } }).document
  if (doc) doc.documentElement.lang = next
}

/** O main troca o idioma por contexto (MCP em português); o renderer não usa. */
export function setScopedLocale(get: () => Locale | undefined): void {
  scoped = get
}

/** O texto do catálogo para o idioma em uso, antes de trocar as variáveis. */
export function message(key: string, vars: { n?: number; plural?: string; ctx?: string } | undefined): string {
  const n = vars?.n
  const many = typeof n === 'number' && n !== 1
  const hit = locale() === 'pt-BR' ? undefined : catalog?.[vars?.ctx ? `${vars.ctx}|${key}` : key]
  if (hit === undefined) return many && vars?.plural ? vars.plural : key
  if (typeof hit === 'string') return hit
  return many ? hit.other : hit.one
}

// {nome} é variável; {{nome}} é texto (os templates do VVPost).
export const PLACEHOLDER = /(?<!\{)\{(\w+)\}(?!\})/g

/** O texto no idioma em uso, com as variáveis trocadas. */
export function t(key: string, vars?: Vars): string {
  const text = message(key, vars)
  if (!vars) return text
  return text.replace(PLACEHOLDER, (all, name: string) => {
    const v = vars[name]
    return v === undefined ? all : String(v)
  })
}

// O Open Backend (@vvpost/open-backend, repositório próprio) não depende do VVPost: as mensagens de erro dele passam por este t(), com o
// catálogo do motor (as variáveis dele são só texto e número).
setTranslator(t as ObTranslator)
