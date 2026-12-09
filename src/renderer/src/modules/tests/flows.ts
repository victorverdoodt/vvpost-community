import type { Flow, FlowCase, FlowNodeResult, FlowRunReport } from '@shared/ipc'

/** Um fluxo do workspace como o listFlows devolve: o arquivo (relativo, com "/") e o fluxo. */
export interface TestFlow {
  file: string
  flow: Flow
  /** Numa linha da matriz: o caso do fluxo (flow.cases) que ela roda. */
  case?: FlowCase
}

/** Id da linha: o do fluxo, ou fluxo#caso num fluxo com casos. */
export const rowId = (f: TestFlow) => (f.case ? `${f.flow.id}#${f.case.id}` : f.flow.id)
export const rowName = (f: TestFlow) => (f.case ? `${f.flow.name} · ${f.case.name}` : f.flow.name)
/** A linha de um relatório (o fluxo e, num caso, o caso). */
export const reportRowId = (r: FlowRunReport) => (r.case ? `${r.flowId}#${r.case.id}` : r.flowId)

/** As linhas da matriz: um fluxo com casos vira uma linha por caso; sem casos, uma linha. */
export function flowRows(flows: readonly TestFlow[]): TestFlow[] {
  return flows.flatMap((f) => (f.flow.cases?.length ? f.flow.cases.map((c) => ({ ...f, case: c })) : [f]))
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

/**
 * O que o fluxo confere: as asserções (condição com failWhenFalse) e o polling, que falha com
 * POLL_TIMEOUT; num caso, também o erro esperado e as asserções do caso.
 */
export function flowChecks(
  flow: Flow,
  c?: FlowCase
): { kind: 'assertion' | 'poll' | 'case' | 'expectError'; node: string; condition: { target: string; operator: string; expected?: unknown } }[] {
  const checks: ReturnType<typeof flowChecks> = []
  if (c?.expectError) checks.push({ kind: 'expectError', node: c.expectError.node, condition: { target: `$nodes.${c.expectError.node}`, operator: 'exists' } })
  for (const n of flow.nodes) {
    if (n.type === 'condition' && n.failWhenFalse) checks.push({ kind: 'assertion', node: n.name, condition: n.condition })
    if (n.type === 'request' && n.request.poll) checks.push({ kind: 'poll', node: n.name, condition: n.request.poll.until })
  }
  for (const a of c?.assertions ?? []) checks.push({ kind: 'case', node: '', condition: a })
  return checks
}

/** O primeiro nó com erro (na ordem em que terminaram), fora o erro que o caso esperava. */
export const failingNode = (report: FlowRunReport): FlowNodeResult | undefined =>
  report.results.find((r) => r.status === 'error' && r.name !== report.case?.expectedError)

/**
 * O resultado do fluxo na linguagem da matriz: passou, falhou (o que o fluxo confere não valeu:
 * asserção, polling esgotado ou status HTTP de erro) ou erro (não deu para conferir: rede,
 * configuração, política, fluxo inválido). Cancelado não tem resultado.
 */
export function flowOutcome(report: FlowRunReport): FlowOutcome | undefined {
  if (report.outcome === 'success') return 'passed'
  if (report.outcome === 'canceled') return undefined
  // Pulado porque um fluxo do dependsOn não passou: como o DEPENDENCY_FAILED de um cenário.
  if (report.error || report.skipped) return 'error'
  const node = failingNode(report)
  // Num caso, o que o caso confere e não valeu (asserção, erro esperado que não veio) é falha.
  if (!node && report.case?.failures.length) return 'failed'
  const code = node?.error?.code
  return !code || code === 'ASSERTION_FAILED' || code === 'POLL_TIMEOUT' || code === 'HTTP_STATUS' || code === 'UNEXPECTED_STATUS' ? 'failed' : 'error'
}
