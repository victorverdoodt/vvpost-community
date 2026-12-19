import type { Flow } from '@shared/ipc'

/** A draft only. Running the POST twice starts two independent requests. */
export function builderFlow(mode = 'conversar'): Flow {
  const pipeline = mode === 'executar'
  const base = pipeline ? '/api/jobs' : '/api/conversas'
  const repo = '{{VVB_REPO}}'
  const prompt = '{{VVB_REQUEST}}'
  const body = pipeline
    ? { repo, title: 'Flow Studio', issue: prompt }
    : { repo, titulo: 'Flow Studio', mensagem: prompt, por: 'vvpost',
        ...(mode === 'leitura' && { modo: 'leitura' }),
        ...(mode === 'conversar-aprovando' && { aprovar_ferramentas: true }) }
  const connector = 'vvbuilder'
  const url = base + '/{{ $nodes.Start.data.id }}'
  const target = pipeline ? '$nodes.Status.data.job.status' : '$nodes.Status.data.status'
  const flow: Flow = {
    id: 'vvbuilder.' + mode,
    name: 'VVBuilder · ' + mode,
    nodes: [
      { id: 'start', name: 'Start', type: 'request', position: { x: 0, y: 0 },
        request: { connector, method: 'POST', url: base, body } },
      { id: 'status', name: 'Status', type: 'request', position: { x: 320, y: 0 },
        request: { connector, method: 'GET', url, poll: {
          until: { target, operator: 'matches', expected: '^(?!running$|queued$).+$' },
          intervalMs: 5000, timeoutMs: 300000
        } } }
    ],
    edges: [{ from: 'start', to: 'status' }]
  }
  if (pipeline) {
    flow.nodes.push({ id: 'rounds', name: 'Rounds', type: 'request', position: { x: 640, y: 0 },
      request: { connector, method: 'GET', url: url + '/rounds' } })
    flow.edges!.push({ from: 'status', to: 'rounds' })
  }
  return flow
}
