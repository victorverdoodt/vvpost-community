import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarPedidos } from '../src/pedidos.js'
import { lembrarPagamento } from '../src/jobs/lembrar-pagamento.js'
import { jobs } from '../src/jobs/index.js'
import { freteFixo, agoraFixo } from './apoio.js'

const novo = () => criarPedidos({ frete: freteFixo(), agora: agoraFixo })
const criar = (pedidos) => pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })

test('lembrar-pagamento grava lembreteEnviadoEm nos pedidos com mais de 24h', async () => {
  const pedidos = novo()
  const p = await criar(pedidos)
  const agora = () => new Date('2026-03-02T13:00:00Z')
  assert.deepEqual(lembrarPagamento({ pedidos, agora }), [p.id])
  assert.equal(pedidos.obter(p.id).lembreteEnviadoEm, '2026-03-02T13:00:00.000Z')
  assert.deepEqual(lembrarPagamento({ pedidos, agora }), [])
})

test('lembrar-pagamento ignora pedido recente ou que não aguarda pagamento', async () => {
  const pedidos = novo()
  const recente = await criar(pedidos)
  const pago = await criar(pedidos)
  pago.status = 'pago'
  assert.deepEqual(lembrarPagamento({ pedidos, agora: () => new Date('2026-03-02T11:00:00Z') }), [])
  assert.equal(pedidos.obter(recente.id).lembreteEnviadoEm, undefined)
  assert.deepEqual(lembrarPagamento({ pedidos, agora: () => new Date('2026-03-02T13:00:00Z') }), [recente.id])
})

test('lembrar-pagamento roda todo dia às 9h', () => {
  assert.equal(jobs.find((j) => j.nome === 'lembrar-pagamento').cron, '0 9 * * *')
})
