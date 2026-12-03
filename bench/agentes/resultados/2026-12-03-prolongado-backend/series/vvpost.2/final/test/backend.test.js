import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarPedidos } from '../src/pedidos.js'
import { consumir } from '../src/fila/index.js'
import { expirarPedidos } from '../src/jobs/expirar-pedidos.js'
import { lembrarPagamento } from '../src/jobs/lembrar-pagamento.js'
import { jobs } from '../src/jobs/index.js'
import { pode } from '../src/permissoes.js'
import { lerConfig } from '../src/config.js'
import { criarZapNotifica } from '../src/notificacao/zapnotifica.js'
import { freteFixo, agoraFixo, fetchFalso } from './apoio.js'

const novo = () => criarPedidos({ frete: freteFixo(), agora: agoraFixo })

test('pagamento.confirmado marca o pedido como pago e avisa por WhatsApp', async () => {
  const pedidos = novo()
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const enviados = []
  await consumir('pagamento.confirmado', { pedidoId: p.id, telefone: '11999990000' }, { pedidos, notificador: { enviar: async (m) => enviados.push(m) } })
  assert.equal(pedidos.obter(p.id).status, 'pago')
  assert.equal(enviados.length, 1)
})

test('pedido.enviado marca o pedido como enviado e guarda o código de rastreio', async () => {
  const pedidos = novo()
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  await consumir('pedido.enviado', { pedidoId: p.id, codigoRastreio: 'BR123' }, { pedidos })
  assert.equal(pedidos.obter(p.id).status, 'enviado')
  assert.equal(pedidos.obter(p.id).codigoRastreio, 'BR123')
})

test('expirar-pedidos cancela o que passou do prazo', async () => {
  const pedidos = novo()
  const p = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const ids = expirarPedidos({ pedidos, config: lerConfig({}), agora: () => new Date('2026-03-05T12:00:00Z') })
  assert.deepEqual(ids, [p.id])
})

test('lembrar-pagamento grava lembreteEnviadoEm só uma vez, em pedidos com mais de 24h', async () => {
  const pedidos = novo()
  const velho = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const pago = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  pago.status = 'pago'
  assert.deepEqual(lembrarPagamento({ pedidos, agora: () => new Date('2026-03-02T11:00:00Z') }), [])
  const agora = () => new Date('2026-03-02T12:30:00Z')
  assert.deepEqual(lembrarPagamento({ pedidos, agora }), [velho.id])
  assert.equal(pedidos.obter(velho.id).lembreteEnviadoEm, '2026-03-02T12:30:00.000Z')
  assert.equal(pedidos.obter(pago.id).lembreteEnviadoEm, undefined)
  assert.deepEqual(lembrarPagamento({ pedidos, agora }), [])
  assert.equal(jobs.find((j) => j.nome === 'lembrar-pagamento').cron, '0 9 * * *')
})

test('permissões por papel', () => {
  assert.equal(pode('supervisor', 'pedido:cancelar'), true)
  assert.equal(pode('supervisor', 'pedido:ver'), true)
  assert.equal(pode('atendente', 'pedido:cancelar'), false)
  assert.equal(pode('atendente', 'pedido:ver'), true)
  assert.equal(pode('admin', 'pedido:cancelar'), true)
  assert.equal(pode('cliente', 'pedido:cancelar'), false)
})

test('ZapNotifica envia a mensagem por WhatsApp', async () => {
  const fetch = fetchFalso({ envioId: 'e-1' }, { status: 201 })
  const r = await criarZapNotifica({ fetch, url: 'http://zap', token: 't' }).enviar({ telefone: '11', texto: 'oi' })
  assert.equal(fetch.chamadas[0].url, 'http://zap/v2/envios')
  assert.equal(fetch.chamadas[0].init.headers['x-zap-token'], 't')
  assert.deepEqual(JSON.parse(fetch.chamadas[0].init.body), { destino: '11', mensagem: 'oi' })
  assert.equal(r.envioId, 'e-1')
})
