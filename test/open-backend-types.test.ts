import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { emitType, parseType, type JsonSchema } from '@vvpost/core/open-backend/types'

/** Os $ref do OpenAPI viram citações do VVPost, como no contrato. */
const cite = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(cite)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v).map(([k, x]) => [k, k === '$ref' && typeof x === 'string' ? x.replace('#/components/schemas/', 'schema:') : cite(x)])
        )
      : v

const roundTrip = (s: JsonSchema) => expect(parseType(emitType(s)), emitType(s)).toEqual(s)

describe('Open Backend: tipos', () => {
  it('escreve curto o que é comum', () => {
    expect(
      emitType({
        type: 'object',
        properties: {
          id: { type: 'string' },
          total: { type: 'number', minimum: 0 },
          obs: { type: ['string', 'null'] }
        },
        required: ['id', 'total']
      })
    ).toBe('{id: string, total: number>=0, obs?: string|null}')
    expect(emitType({ type: 'string', enum: ['aberto', 'pago'] })).toBe('"aberto"|"pago"')
    expect(emitType({ type: 'array', items: { $ref: 'schema:Pedido' } })).toBe('Pedido[]')
    expect(
      emitType({
        type: 'string',
        format: 'date-time',
        maxLength: 30,
        description: 'Quando'
      })
    ).toBe('string<date-time>(..30) "Quando"')
    expect(emitType({ type: 'integer', minimum: 1, additionalProperties: false })).toBe('integer>=1 json{"additionalProperties":false}')
  })

  it('ida e volta sem perda em casos difíceis', () => {
    const casos: JsonSchema[] = [
      {},
      true,
      false,
      { type: 'object' },
      { type: 'object', properties: {} },
      { type: 'object', properties: { a: { type: 'string' } }, required: [] },
      {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: 'string' } },
        required: ['b', 'a']
      },
      {
        type: 'object',
        properties: { 'com espaço': { type: 'string' } },
        required: ['com espaço']
      },
      { type: ['object', 'null'], properties: { a: { type: 'integer' } } },
      { type: ['array', 'null'], items: { type: 'string' } },
      { type: 'array' },
      {
        type: 'array',
        items: { anyOf: [{ $ref: 'schema:A' }, { $ref: 'schema:B' }] }
      },
      { type: 'array', items: { type: 'string', description: 'x' } },
      { enum: [1, 2] },
      { enum: ['a'] },
      { type: 'integer', enum: [1, 2] },
      { anyOf: [{ type: 'string' }, { type: 'integer' }] },
      { anyOf: [{ $ref: 'schema:A' }, { type: 'null' }] },
      { oneOf: [{ $ref: 'schema:A' }, { $ref: 'schema:B' }] },
      { $ref: '#/$defs/x', $defs: { x: { type: 'string' } } },
      { $ref: 'schema:string' },
      { type: 'string', pattern: '^[a-z]+$', default: 'x' },
      { type: 'number', exclusiveMinimum: 0, maximum: 1.5 },
      { type: ['string', 'integer', 'null'] },
      {
        type: 'object',
        properties: {
          a: {
            type: 'object',
            properties: {
              b: {
                type: 'array',
                items: { type: ['string', 'null'], format: 'uuid' }
              }
            }
          }
        }
      }
    ]
    for (const c of casos) roundTrip(c)
  })

  it('ida e volta sem perda em todos os schemas do OpenAPI da Unevie e da Loja', () => {
    const specs = [
      // A spec do Une Vie só existe com o backend ao lado (máquina de quem desenvolve); no CI, só as do bench.
      ...[join(__dirname, '../../pl-unevie-backend/vvpost/openapi/unevie.json')].filter((f) => existsSync(f)).map((f) => JSON.parse(readFileSync(f, 'utf8'))),
      ...['loja', 'entregaja', 'transnorte'].map((n) => parse(readFileSync(join(__dirname, `../bench/agentes/baseline/openapi/${n}.yaml`), 'utf8'))),
      parse(readFileSync(join(__dirname, '../bench/agentes/baseline/openapi/loja.yaml'), 'utf8'))
    ].filter(Boolean)
    let n = 0
    for (const spec of specs) for (const s of Object.values(spec.components?.schemas ?? {})) (roundTrip(cite(s) as JsonSchema), n++)
    expect(n).toBeGreaterThan(5)
  })
})
