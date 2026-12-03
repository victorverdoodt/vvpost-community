import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarPedidos } from '../src/pedidos.js'
import { consumir } from '../src/fila/index.js'
import { freteFixo, agoraFixo } from './apoio.js'

test('pedido.enviado marca como enviado e guarda o código de rastreio', async () => {
  const pedidos = criarPedidos({ frete: freteFixo(), agora: agoraFixo })
  const criado = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  await consumir('pedido.enviado', { pedidoId: criado.id, codigoRastreio: 'BR123' }, { pedidos })
  const p = pedidos.obter(criado.id)
  assert.equal(p.status, 'enviado')
  assert.equal(p.codigoRastreio, 'BR123')
})
