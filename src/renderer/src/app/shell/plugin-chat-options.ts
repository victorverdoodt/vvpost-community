import type { PluginChatOption } from '@shared/ipc'

/**
 * Os valores dos seletores do chat (CLI, modelo, esforço): o que a pessoa escolheu por cima do que veio da conversa, e
 * cada seletor só com as escolhas que valem para os outros (`when`). Escolha que deixou de valer cai na primeira que vale.
 */
export function optionValues(options: readonly PluginChatOption[] | undefined, picked: Record<string, string>): Record<string, string> {
  const values: Record<string, string> = {}
  for (const o of options ?? []) values[o.id] = picked[o.id] ?? o.value
  for (const o of options ?? []) {
    const shown = visibleChoices(o, values)
    if (shown.length && !shown.some((c) => c.value === values[o.id])) values[o.id] = shown[0]!.value
  }
  return values
}

/** As escolhas de um seletor que valem com os outros valores. */
export function visibleChoices(o: PluginChatOption, values: Record<string, string>): PluginChatOption['choices'] {
  return o.choices.filter((c) => !c.when || Object.entries(c.when).every(([k, v]) => values[k] === v))
}
