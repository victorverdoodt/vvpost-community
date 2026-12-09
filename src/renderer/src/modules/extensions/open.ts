/**
 * O que a Command Palette pede à aba Extensões e Plugins: buscar (Explorar com o foco na busca) ou instalar (pede o id
 * e abre a prévia). A aba é carregada sob demanda, então o pedido fica guardado até ela montar e lê-lo.
 */
export type PluginsIntent = { kind: 'search' } | { kind: 'install' }

export const OPEN_PLUGINS = 'vvpost:open-plugins'

let pending: PluginsIntent | null = null

export function openPlugins(intent: PluginsIntent): void {
  pending = intent
  window.dispatchEvent(new CustomEvent<PluginsIntent>(OPEN_PLUGINS, { detail: intent }))
}

/** O pedido ainda não atendido (e o esquece). */
export function takePluginsIntent(): PluginsIntent | null {
  const intent = pending
  pending = null
  return intent
}
