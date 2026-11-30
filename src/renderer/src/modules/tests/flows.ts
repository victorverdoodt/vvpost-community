import type { Flow, FlowNodeResult, FlowRunReport } from '@shared/ipc'

/** Um fluxo do workspace como o listFlows devolve: o arquivo (relativo, com "/") e o fluxo. */
export interface TestFlow {
  file: string
  flow: Flow
}

export type FlowOutcome = 'passed' | 'failed' | 'error'

/** Chave do fluxo na seleção (checkbox) e da célula fluxo × ambiente, separadas das dos cenários. */
export const flowKey = (flowId: string) => `flow:${flowId}`
export const flowCellKey = (flowId: string, environmentId: string) => `flow:${flowId}@${environmentId}`

/**
 * Os fluxos que entram na lista de testes do conector: os comuns (nem fluxo-base nem fluxo de
 * requisição, que já aparecem como conector e endpoint) que usam o conector, por um nó de
 * requisição dele ou pelo `extends`. Um fluxo que usa três conectores aparece nos três.
 */
export function flowsForConnector(flows: readonly TestFlow[], compiledFiles: readonly string[] | undefined, connectorId: string): TestFlow[] {
  const compiled = new Set(compiledFiles ?? [])
  return flows.filter(
    ({ file, flow }) =>
      !compiled.has(file) &&
      (flow.extends === connectorId || flow.nodes.some((n) => n.type === 'request' && n.request.connector === connectorId))
  )
}

/** O que o fluxo confere: as asserções (condição com failWhenFalse) e o polling, que falha com POLL_TIMEOUT. */
export function flowChecks(flow: Flow): { kind: 'assertion' | 'poll'; node: string; condition: { target: string; operator: string; expected?: unknown } }[] {
  const checks: ReturnType<typeof flowChecks> = []
  for (const n of flow.nodes) {
    if (n.type === 'condition' && n.failWhenFalse) checks.push({ kind: 'assertion', node: n.name, condition: n.condition })
    if (n.type === 'request' && n.request.poll) checks.push({ kind: 'poll', node: n.name, condition: n.request.poll.until })
  }
  return checks
}

/** O primeiro nó com erro (na ordem em que terminaram). */
export const failingNode = (report: FlowRunReport): FlowNodeResult | undefined => report.results.find((r) => r.status === 'error')

/**
 * O resultado do fluxo na linguagem da matriz: passou, falhou (o que o fluxo confere não valeu:
 * asserção, polling esgotado ou status HTTP de erro) ou erro (não deu para conferir: rede,
 * configuração, política, fluxo inválido). Cancelado não tem resultado.
 */
export function flowOutcome(report: FlowRunReport): FlowOutcome | undefined {
  if (report.outcome === 'success') return 'passed'
  if (report.outcome === 'canceled') return undefined
  if (report.error) return 'error'
  const code = failingNode(report)?.error?.code
  return !code || code === 'ASSERTION_FAILED' || code === 'POLL_TIMEOUT' || code === 'HTTP_STATUS' ? 'failed' : 'error'
}
