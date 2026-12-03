import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { criarPedidos } from '../src/pedidos.js'
const frete = { cotar: async () => ({ valorCentavos: 1990, prazoDias: 3, transportadora: 'transnorte' }) }
const agora = () => new Date('2026-03-01T12:00:00Z')

test('migration nova com a coluna observacao', () => {
  const dir = new URL('../src/db/migrations/', import.meta.url)
  const novas = readdirSync(dir).filter((f) => !/^000[12]_/.test(f))
  assert.ok(novas.some((f) => /observacao/i.test(readFileSync(new URL(f, dir), 'utf8'))))
})

test('o pedido guarda e devolve a observacao', async () => {
  const pedidos = criarPedidos({ frete, agora })
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100', observacao: 'Deixar na portaria' })
  assert.equal(p.observacao, 'Deixar na portaria')
  await assert.rejects(pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100', observacao: 'x'.repeat(501) }))
})
