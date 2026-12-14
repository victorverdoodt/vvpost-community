import { describe, expect, it } from 'vitest'
import { interpolate } from '@vvpost/core/connectors/template'

// Teste de aceite da central: o conector usava {{RESERVAS_URL}} = "{{BASE_URL}}" e o gate passava --var BASE_URL=...;
// a URL saía com a chave crua (INVALID_URL).
describe('variável que cita outra', () => {
  it('resolve o valor do ambiente que cita outra variável, como a do --var', () => {
    const values = new Map([
      ['RESERVAS_URL', '{{BASE_URL}}/api'],
      ['BASE_URL', 'http://127.0.0.1:4100']
    ])
    expect(interpolate('{{RESERVAS_URL}}/salas', { values })).toBe('http://127.0.0.1:4100/api/salas')
  })

  it('recusa a variável que cita a si mesma, sem laço', () => {
    const values = new Map([
      ['A', '{{B}}'],
      ['B', '{{A}}']
    ])
    expect(() => interpolate('{{A}}', { values })).toThrow('{{A}} cita a si mesma: A → B → A')
  })
})
