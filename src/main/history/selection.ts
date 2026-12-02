/**
 * "A mesma execução" de outro dia (histórico comparado): a chave que liga uma execução à referência
 * dela. Fica fora do store para o MCP e o CLI montarem a chave sem abrir o banco.
 */
export interface SelectionInput {
  source: string
  title?: string
  connectorId?: string | null
  flowId?: string | null
  profileId?: string | null
  selection?: string | null
}

/**
 * O perfil, mais o recorte quando a execução é uma parte dele (no app, cada fluxo, caso e ambiente é
 * uma execução); sem perfil, o recorte ou a origem e o alvo.
 */
export function runSelection(run: SelectionInput): string {
  const own = run.selection ?? (run.profileId ? undefined : `${run.source}:${run.connectorId ?? run.flowId ?? run.title ?? ''}`)
  return run.profileId ? `profile:${run.profileId}${own ? `|${own}` : ''}` : own!
}

/** Um lote de cenários de um conector, nos ambientes dele. */
export const scenarioSelection = (connectorId: string, environmentIds: readonly string[]) =>
  `scenarios:${connectorId}@${[...new Set(environmentIds.filter(Boolean))].sort().join(',')}`

/** Um fluxo (ou um caso dele) num ambiente. */
export const flowSelection = (flowId: string, caseId: string | undefined, environmentId: string) =>
  `flow:${flowId}${caseId ? `#${caseId}` : ''}@${environmentId}`
