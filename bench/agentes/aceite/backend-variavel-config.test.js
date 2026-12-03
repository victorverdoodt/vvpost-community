import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { lerConfig } from '../src/config.js'

test('PRAZO_PAGAMENTO_HORAS, padrão 72, no lugar de EXPIRAR_PEDIDOS_HORAS', () => {
  const padrao = lerConfig({})
  const prazo = Object.values(padrao).filter((v) => v === 72)
  assert.equal(prazo.length, 1)
  assert.ok(Object.values(lerConfig({ PRAZO_PAGAMENTO_HORAS: '10' })).includes(10))
  assert.ok(!Object.values(lerConfig({ EXPIRAR_PEDIDOS_HORAS: '10' })).includes(10))
  const src = (d) => readdirSync(new URL(d, import.meta.url), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(d + f, import.meta.url), 'utf8')).join('')
  assert.doesNotMatch(src('../src/'), /EXPIRAR_PEDIDOS_HORAS/)
})
