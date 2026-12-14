import { describe, expect, it } from 'vitest'
import { endpointRefOfFlowFile } from '../src/renderer/src/lib/certified-ref'

// O endpoint guardado como fluxo de requisição abre no Quick Request: o selo de certificação precisa achar o
// mesmo item (<conector>/<endpoint>) que a aba do endpoint certifica.
describe('certificar pelo Quick Request', () => {
  const connectors = [
    { id: 'connector.cep', endpoints: [{ id: 'buscar' }] },
    {
      id: 'connector.payments.v1',
      endpoints: [{ id: 'list_charges' }, { id: 'create_charge', flowFile: 'flows/connector.payments.v1/create_charge.flow.obk' }]
    }
  ] as unknown as Parameters<typeof endpointRefOfFlowFile>[0]

  it('o arquivo do fluxo de requisição leva ao endpoint que ele define', () => {
    expect(endpointRefOfFlowFile(connectors, 'flows/connector.payments.v1/create_charge.flow.obk')).toBe('connector.payments.v1/create_charge')
  })

  it('um fluxo solto (sem endpoint) não mostra o selo', () => {
    expect(endpointRefOfFlowFile(connectors, 'flows/checkout.flow.obk')).toBeNull()
    expect(endpointRefOfFlowFile([], 'flows/connector.payments.v1/create_charge.flow.obk')).toBeNull()
  })
})
