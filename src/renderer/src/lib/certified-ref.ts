import type { CatalogConnector } from '@shared/ipc'

/**
 * O endpoint (<conector>/<endpoint>) que um fluxo de requisição define, pelo arquivo do fluxo: é o mesmo item que a
 * aba do endpoint certifica, e o Quick Request mostra o selo dele quando abre o fluxo na visão Simples. null quando o
 * arquivo não é o fluxo de um endpoint (um fluxo solto, uma requisição nova).
 */
export function endpointRefOfFlowFile(connectors: readonly Pick<CatalogConnector, 'id' | 'endpoints'>[], file: string): string | null {
  for (const c of connectors) {
    const e = c.endpoints.find((x) => x.flowFile === file)
    if (e) return `${c.id}/${e.id}`
  }
  return null
}
