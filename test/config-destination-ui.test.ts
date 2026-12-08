import { describe, expect, it } from 'vitest'
import { configDestination } from '../src/renderer/src/design-system/feedback/config-destination'

/**
 * O botão do erro de configuração (ErrorNotice): para onde cada erro leva. O motor diz onde
 * (test/config-destination.test.ts); aqui, a tela de destino e o texto do botão.
 */

describe('configDestination', () => {
  it('o banco que não libera escrita leva às configurações do ambiente, no campo', () => {
    const d = configDestination('POLICY_DENIED', 'UPDATE escreve no banco e o ambiente não libera escrita', { kind: 'environment', environmentId: 'env.hml', field: 'database.allowWrite' })
    expect(d?.target).toEqual({ module: 'secrets', environmentId: 'env.hml', section: 'settings', field: 'database.allowWrite' })
    expect(d?.label).toBe('Liberar escrita no ambiente')
  })

  it('cada destino do motor vai ao seu módulo', () => {
    expect(configDestination('POLICY_DENIED', 'x', { kind: 'policy' })?.target).toEqual({ module: 'settings' })
    expect(configDestination('CONFIG_ERROR', 'x', { kind: 'connector', connectorId: 'billing', field: 'baseUrl' })?.target).toEqual({ module: 'catalog', connectorId: 'billing' })
    expect(configDestination('POLICY_DENIED', 'x', { kind: 'plugins' })?.target).toEqual({ module: 'extensions' })
    expect(configDestination('CONFIG_ERROR', 'x', { kind: 'variable', name: 'API_KEY', secret: true }, 'env.dev')).toMatchObject({
      target: { module: 'secrets', environmentId: 'env.dev', variable: 'API_KEY' },
      label: 'Abrir no cofre'
    })
  })

  it('sem fix, o código e a mensagem ainda apontam; erro que não é de configuração não leva a lugar nenhum', () => {
    expect(configDestination('CONFIG_ERROR', 'segredo {{TOKEN}} sem valor no cofre local', undefined, 'env.dev')?.target).toEqual({ module: 'secrets', environmentId: 'env.dev', variable: 'TOKEN' })
    expect(configDestination('PLUGIN_UNAVAILABLE', 'nenhum plugin fala x')?.target).toEqual({ module: 'extensions' })
    expect(configDestination('MCP_ERROR', 'porta em uso')?.target).toEqual({ module: 'mcp' })
    expect(configDestination('CONFIG_ERROR', 'herança circular', undefined, 'env.dev')?.target).toEqual({ module: 'secrets', environmentId: 'env.dev' })
    for (const code of ['TIMEOUT', 'HTTP_STATUS', 'ABORTED', 'ASSERTION_FAILED']) expect(configDestination(code, 'x', undefined, 'env.dev'), code).toBeNull()
  })
})
