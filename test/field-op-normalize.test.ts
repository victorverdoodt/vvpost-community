import { describe, expect, it } from 'vitest'
import { normalizeFieldOp, setBodyField } from '@vvpost/core/connectors/body-schema'

// Os formatos que os agentes mandavam primeiro no setSchemaField (benchmark em Python: duas chamadas recusadas
// por rodada) viram o formato da op, em vez de erro.

const base = { type: 'object', properties: { id: { type: 'string' } } }
const esperado = { name: 'prazoEntregaDias', schema: { type: 'integer', description: 'Prazo' } }

describe('normalizeFieldOp', () => {
  it('path "properties" com { name, schema } vira o caminho do campo', () => {
    const n = normalizeFieldOp('properties', { ...esperado, required: true })
    expect(n).toEqual({ path: 'prazoEntregaDias', field: { type: 'integer', description: 'Prazo', required: true } })
    const out = setBodyField(base, n.path, n.field) as Record<string, any>
    expect(out.properties.prazoEntregaDias).toEqual({ type: 'integer', description: 'Prazo' })
    expect(out.required).toEqual(['prazoEntregaDias'])
  })

  it('path vazio com { name, type } e caminho aninhado com .properties', () => {
    expect(normalizeFieldOp('', { name: 'x', type: 'string' })).toEqual({ path: 'x', field: { type: 'string' } })
    expect(normalizeFieldOp('endereco.properties', { name: 'cep', type: 'string' })).toEqual({ path: 'endereco.cep', field: { type: 'string' } })
  })

  it('o formato certo passa como veio, com o name repetido tirado', () => {
    expect(normalizeFieldOp('a.b', { type: 'string' })).toEqual({ path: 'a.b', field: { type: 'string' } })
    expect(normalizeFieldOp('b', { name: 'b', type: 'string' })).toEqual({ path: 'b', field: { type: 'string' } })
    expect(normalizeFieldOp('a', null)).toEqual({ path: 'a', field: null })
  })

  it('schema com examples e items de JSON Schema', () => {
    expect(normalizeFieldOp('', { name: 'tags', schema: { type: 'array', items: { type: 'integer' }, examples: [[1]] } })).toEqual({
      path: 'tags',
      field: { type: 'array', items: 'integer', example: [1] }
    })
  })
})

// Rodada de backend de 4/12: os chutes que custavam uma volta de validação cada.
describe('normalizeFieldOp: os chutes do benchmark de backend', () => {
  it('type: ["string", "null"] vira nullable e volta como a união no schema', () => {
    const n = normalizeFieldOp('codigoRastreio', { type: ['string', 'null'], description: 'Rastreio' })
    expect(n).toEqual({ path: 'codigoRastreio', field: { type: 'string', nullable: true, description: 'Rastreio' } })
    const out = setBodyField(base, n.path, n.field) as Record<string, any>
    expect(out.properties.codigoRastreio).toEqual({ type: ['string', 'null'], description: 'Rastreio' })
  })

  it('o caminho do JSON Schema (properties.a.properties.b) vira o curto', () => {
    expect(normalizeFieldOp('properties.observacao', { type: 'string' }).path).toBe('observacao')
    expect(normalizeFieldOp('properties.endereco.properties.cep', { type: 'string' }).path).toBe('endereco.cep')
  })

  it('examples direto no campo vira o example e fica no schema (teste de aceite da central)', () => {
    const n = normalizeFieldOp('telefone', { type: 'string', examples: ['+55 11 3456-7890'] })
    expect(n.field).toEqual({ type: 'string', example: '+55 11 3456-7890' })
    const out = setBodyField(base, n.path, n.field) as Record<string, any>
    expect(out.properties.telefone.examples).toEqual(['+55 11 3456-7890'])
  })
})
