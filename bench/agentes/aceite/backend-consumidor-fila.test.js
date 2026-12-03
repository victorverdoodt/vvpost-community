import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { criarPedidos } from '../src/pedidos.js'
import { consumir } from '../src/fila/index.js'
const frete = { cotar: async () => ({ valorCentavos: 1990, prazoDias: 3, transportadora: 'transnorte' }) }
const agora = () => new Date('2026-03-01T12:00:00Z')

test('pedido.enviado marca o pedido como enviado com o código de rastreio', async () => {
  const pedidos = criarPedidos({ frete, agora })
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  await consumir('pedido.enviado', { pedidoId: p.id, codigoRastreio: 'TN123BR' }, { pedidos, notificador: { enviar: async () => {} } })
  assert.equal(pedidos.obter(p.id).status, 'enviado')
  assert.equal(pedidos.obter(p.id).codigoRastreio, 'TN123BR')
})
