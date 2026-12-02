import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { scenarioRefIssues } from '@vvpost/core/connectors/scenario-refs'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { applyProjectOps } from '../src/main/project'

// Erros que o vvpost run só acharia rodando: o agente que monta cenários sem poder rodá-los (conector
// ainda não revisado) recebe o erro na escrita. Vieram do benchmark de setup.
const ok = { target: 'status', operator: 'equals', expected: 200 } as const
const loja = (scenarios: Record<string, object[]>) => ({
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'http://x' },
  endpoints: [
    { id: 'criarPedido', name: 'Criar', method: 'POST', path: '/pedidos', scenarios: scenarios['criarPedido'] ?? [] },
    { id: 'obterPedido', name: 'Obter', method: 'GET', path: '/pedidos/{id}', requiresAuth: true, scenarios: scenarios['obterPedido'] ?? [] }
  ]
})

describe('scenarioRefIssues', () => {
  const criar = { id: 'ok', name: 'ok', capture: { pedidoId: 'body.id' }, assertions: [ok] }
  it('acusa dependsOn sem endpoint ou sem cenário, e aceita o do mesmo conector e o gate de acesso', () => {
    const c = loja({
      criarPedido: [criar],
      obterPedido: [
        { id: 'a', name: 'a', dependsOn: ['loja/criarPedido'], assertions: [ok] },
        { id: 'b', name: 'b', dependsOn: ['criarPedido/sucesso'], assertions: [ok] },
        { id: 'c', name: 'c', dependsOn: ['criarPedido/ok', 'obterPedido/$sem-credencial'], overrides: { pathParams: { id: '{{$capture.pedidoId}}' } }, assertions: [ok] }
      ]
    })
    expect(scenarioRefIssues([c as never], []).map((i) => i.message)).toEqual([
      'cenário obterPedido/a: dependsOn "loja/criarPedido" cita o endpoint "loja", que não existe em "loja" (é <endpoint>/<cenário> do mesmo conector)',
      'cenário obterPedido/b: dependsOn "criarPedido/sucesso" cita o cenário "sucesso", que não existe no endpoint "criarPedido"'
    ])
  })

  it('o nome de uma capture escrito como variável aponta o {{$capture.nome}}, a menos que um ambiente tenha a variável', () => {
    const c = loja({ criarPedido: [criar], obterPedido: [{ id: 'd', name: 'd', dependsOn: ['criarPedido/ok'], overrides: { pathParams: { id: '{{pedidoId}}' } }, assertions: [ok] }] })
    expect(scenarioRefIssues([c as never], []).map((i) => i.message)).toEqual([
      'cenário obterPedido/d: {{pedidoId}} não é variável de nenhum ambiente; o valor capturado se lê com {{$capture.pedidoId}}'
    ])
    expect(scenarioRefIssues([c as never], [{ id: 'h', name: 'h', variables: { pedidoId: { type: 'string', value: 'p' } } } as never])).toEqual([])
  })
})

describe('na escrita', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-scenario-refs-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))
  it('o edit_project recusa o dependsOn quebrado e o loadWorkspace aponta o arquivo', async () => {
    expect((await applyProjectOps(dir, [{ op: 'upsertConnector', connector: loja({}) as never }])).errors).toEqual([])
    const r = await applyProjectOps(dir, [{ op: 'upsertScenario', connectorId: 'loja', endpointId: 'obterPedido', scenario: { id: 'a', name: 'a', dependsOn: ['loja/criarPedido'], assertions: [ok] } } as never])
    expect(r.errors.map((e) => e.message)).toEqual([expect.stringContaining('dependsOn "loja/criarPedido" cita o endpoint "loja"')])
    expect((await loadWorkspace(dir)).issues).toEqual([])
  })
})
