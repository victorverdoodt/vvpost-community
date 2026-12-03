import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarPedidos } from '../src/pedidos.js'
import { consumir } from '../src/fila/index.js'
import { expirarPedidos } from '../src/jobs/expirar-pedidos.js'
import { pode } from '../src/permissoes.js'
import { lerConfig } from '../src/config.js'
import { criarAvisaJa } from '../src/notificacao/avisaja.js'
import { freteFixo, agoraFixo, fetchFalso } from './apoio.js'

const novo = () => criarPedidos({ frete: freteFixo(), agora: agoraFixo })

test('pagamento.confirmado marca o pedido como pago e avisa por SMS', async () => {
  const pedidos = novo()
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const enviados = []
  await consumir('pagamento.confirmado', { pedidoId: p.id, telefone: '11999990000' }, { pedidos, notificador: { enviar: async (m) => enviados.push(m) } })
  assert.equal(pedidos.obter(p.id).status, 'pago')
  assert.equal(enviados.length, 1)
})

test('expirar-pedidos cancela o que passou do prazo', async () => {
  const pedidos = novo()
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const ids = expirarPedidos({ pedidos, config: lerConfig({}), agora: () => new Date('2026-03-04T12:00:00Z') })
  assert.deepEqual(ids, [p.id])
})

test('permissões por papel', () => {
  assert.equal(pode('atendente', 'pedido:cancelar'), true)
  assert.equal(pode('cliente', 'pedido:cancelar'), false)
})

test('AvisaJá envia o SMS', async () => {
  const fetch = fetchFalso({ id: 'm-1' })
  await criarAvisaJa({ fetch, url: 'http://sms', token: 't' }).enviar({ telefone: '11', texto: 'oi' })
  assert.equal(fetch.chamadas[0].url, 'http://sms/v1/mensagens')
})
