import { afterEach, describe, expect, it } from 'vitest'
import * as ob from '@vvpost/open-backend'
import { setLocale } from '@vvpost/core/i18n'
import coreEn from '@vvpost/core/i18n-en'

/** O pacote @vvpost/open-backend (repositório victorverdoodt/open-backend): a entrada única e as mensagens de erro pelo t() do motor. */
describe('@vvpost/open-backend', () => {
  afterEach(() => setLocale('pt-BR', null))

  it('a entrada do pacote lê e escreve a notação, o documento e os tipos', () => {
    const texto = 'openbackend 0 loja\n\nschema Pedido {id: string, total: number>=0}\n'
    expect(ob.emitOpenBackend(ob.parseOpenBackend(texto))).toBe(texto)
    const doc: ob.ObDocument = { name: 'x', roots: [{ kind: 'flow', value: { id: 'f', order: 2 } }] }
    expect(ob.parseObDocument(ob.emitObDocument(doc))).toEqual(doc)
    expect(ob.parseType(ob.emitType({ type: 'string', format: 'date-time' }))).toEqual({ type: 'string', format: 'date-time' })
    expect(ob.fromOpenApi({ openapi: '3.0.0', paths: {} }, 'api').connectors[0]?.id).toBe('api')
  })

  it('sem o VVPost, a mensagem sai em português com as variáveis trocadas', () => {
    expect(() => ob.parseOpenBackend('openbackend 9 loja\n')).toThrow('versão 9 não suportada (esta lê a 0)')
  })

  it('no VVPost, a mensagem segue o idioma do motor', () => {
    setLocale('en', coreEn)
    expect(() => ob.parseOpenBackend('openbackend 9 loja\n')).toThrow("version 9 isn't supported (this one reads 0)")
  })
})
