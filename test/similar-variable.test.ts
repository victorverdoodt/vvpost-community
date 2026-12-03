import { describe, expect, it } from 'vitest'
import { interpolate, missingVariableMessage, similarVariable } from '@vvpost/core/connectors/template'

// A variável que falta com um nome parecido no ambiente (LOJA_APIKEY × {{LOJA_API_KEY}}): o erro aponta
// o nome, para o agente corrigir a configuração em vez de ir atrás do valor (benchmark, consultar-chave-errada).
describe('variável de nome parecido', () => {
  it('acha o nome sem caixa, _ e -, ou a até 2 letras, e nunca a própria', () => {
    expect(similarVariable('LOJA_API_KEY', ['LOJA_URL', 'LOJA_APIKEY'])).toBe('LOJA_APIKEY')
    expect(similarVariable('LOJA_API_KEY', ['loja-api-key'])).toBe('loja-api-key')
    expect(similarVariable('API_TOKEN', ['API_TOKN'])).toBe('API_TOKN')
    expect(similarVariable('LOJA_API_KEY', ['LOJA_URL', 'TRANSNORTE_API_KEY'])).toBeUndefined()
    expect(similarVariable('URL', ['URI'])).toBeUndefined()
    expect(similarVariable('X', ['$uuid'])).toBeUndefined()
  })

  it('a mensagem diz o nome parecido só com ambiente ativo', () => {
    expect(missingVariableMessage('LOJA_API_KEY', 'homolog', [], 'LOJA_APIKEY')).toBe(
      'variável {{LOJA_API_KEY}} não definida no ambiente "homolog"; o ambiente tem {{LOJA_APIKEY}}, de nome parecido: corrija a referência no conector ou o nome no ambiente'
    )
    expect(missingVariableMessage('LOJA_API_KEY', undefined, [], 'LOJA_APIKEY')).not.toContain('parecido')
  })

  it('o envio aponta o segredo de nome parecido, sem o valor', () => {
    const scope = { values: new Map([['LOJA_APIKEY', 'hk-segredo']]), environment: 'homolog', definedIn: new Map([['LOJA_API_KEY', ['producao']]]) }
    let message = ''
    try {
      interpolate('{{LOJA_API_KEY}}', scope)
    } catch (e) {
      message = (e as Error).message
    }
    expect(message).toContain('(definida em "producao"); o ambiente tem {{LOJA_APIKEY}}')
    expect(message).not.toContain('hk-segredo')
  })
})
