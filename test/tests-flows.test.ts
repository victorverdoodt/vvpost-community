import { describe, expect, it } from 'vitest'
import type { Flow, FlowRunReport } from '@shared/ipc'
import { flowChecks, flowOutcome, flowsForConnector } from '../src/renderer/src/modules/tests/flows'

const flow = (id: string, nodes: Flow['nodes'], extra: Partial<Flow> = {}): Flow => ({ id, name: id, nodes, ...extra })
const request = (id: string, connector?: string): Flow['nodes'][number] => ({
  id,
  name: id,
  type: 'request',
  request: connector ? { connector, endpoint: 'x' } : { method: 'GET', url: 'https://api.exemplo.com' }
})

describe('fluxos na lista de testes do conector', () => {
  const flows = [
    { file: 'flows/ponta.flow.vvpost.json', flow: flow('ponta', [request('a', 'v2.chatbot'), request('b', 'siebel')]) },
    { file: 'flows/outro.flow.vvpost.json', flow: flow('outro', [request('c', 'siebel')]) },
    { file: 'flows/herda.flow.vvpost.json', flow: flow('herda', [request('d')], { extends: 'v2.chatbot' }) },
    { file: 'flows/v2/solicitar.flow.vvpost.json', flow: flow('v2.chatbot.solicitar', [request('e')], { extends: 'v2.chatbot' }) },
    { file: 'flows/solto.flow.vvpost.json', flow: flow('solto', [request('f')]) }
  ]
  const compiled = ['flows/v2/solicitar.flow.vvpost.json']

  it('entram os fluxos comuns que usam o conector, por nó de requisição ou extends', () => {
    expect(flowsForConnector(flows, compiled, 'v2.chatbot').map((f) => f.flow.id)).toEqual(['ponta', 'herda'])
    expect(flowsForConnector(flows, compiled, 'siebel').map((f) => f.flow.id)).toEqual(['ponta', 'outro'])
  })

  it('fluxo de requisição (endpoint) e fluxo que não usa o conector ficam de fora', () => {
    expect(flowsForConnector(flows, compiled, 'nenhum')).toEqual([])
  })

  it('o que o fluxo confere: asserções e polling', () => {
    const f = flow('p', [
      { ...request('st', 'v2.chatbot'), request: { connector: 'v2.chatbot', endpoint: 'status', poll: { until: { target: '$nodes.st.data.statusCode', operator: 'notEquals', expected: 2 } } } },
      { id: 'fim', name: 'Fim', type: 'condition', failWhenFalse: true, condition: { target: '$nodes.st.data.statusCode', operator: 'exists' } },
      { id: 'ramo', name: 'Ramo', type: 'condition', condition: { target: '$nodes.st.status', operator: 'equals', expected: 200 } }
    ] as Flow['nodes'])
    expect(flowChecks(f).map((c) => [c.kind, c.node])).toEqual([
      ['poll', 'st'],
      ['assertion', 'Fim']
    ])
  })
})

describe('resultado do fluxo na matriz', () => {
  const report = (outcome: FlowRunReport['outcome'], code?: string, error?: string): FlowRunReport => ({
    runId: 'r',
    flowId: 'f',
    startedAt: 0,
    durationMs: 10,
    outcome,
    ...(error && { error }),
    results: code ? [{ nodeId: 'n', name: 'Status', status: 'error', durationMs: 5, error: { code: code as never, message: 'x' } }] : []
  })

  it('passou, falhou (asserção, polling, status HTTP) ou erro (rede, configuração)', () => {
    expect(flowOutcome(report('success'))).toBe('passed')
    expect(flowOutcome(report('failed', 'ASSERTION_FAILED'))).toBe('failed')
    expect(flowOutcome(report('failed', 'POLL_TIMEOUT'))).toBe('failed')
    expect(flowOutcome(report('failed', 'HTTP_STATUS'))).toBe('failed')
    expect(flowOutcome(report('failed', 'CONNECTION_REFUSED'))).toBe('error')
    expect(flowOutcome(report('failed', undefined, 'fluxo inválido'))).toBe('error')
    expect(flowOutcome(report('canceled'))).toBeUndefined()
  })
})
