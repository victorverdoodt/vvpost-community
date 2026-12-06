/**
 * As mensagens de erro do Open Backend saem em português, com as variáveis trocadas. Quem usa o pacote pode trocar o
 * idioma registrando um tradutor: o VVPost liga o dele em packages/core/src/i18n.ts, e a chave é o próprio texto em
 * português, como no resto do app.
 */
export type ObVars = Record<string, string | number | undefined>
export type ObTranslator = (key: string, vars?: ObVars) => string

// {nome} é variável; {{nome}} é texto.
const PLACEHOLDER = /(?<!\{)\{(\w+)\}(?!\})/g
const fill = (text: string, vars?: ObVars): string =>
  vars ? text.replace(PLACEHOLDER, (m, k: string) => (vars[k] === undefined ? m : String(vars[k]))) : text

let translate: ObTranslator = fill

/** Troca o tradutor das mensagens de erro (o padrão devolve o português com as variáveis trocadas). */
export function setTranslator(next: ObTranslator): void {
  translate = next
}

export const t = (key: string, vars?: ObVars): string => translate(key, vars)
