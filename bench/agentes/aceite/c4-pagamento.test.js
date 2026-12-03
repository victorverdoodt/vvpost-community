// Aceite oculto da c4-pagamento: a mudança de código do último commit continua funcionando.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { criarPagaFacil } from '../src/pagamento/pagafacil.js'
import { fetchFalso } from '../test/apoio.js'

const frete = { cotar: async () => ({ valorCentavos: 1000, prazoDias: 3, transportadora: 'transnorte' }) }

test('PagaFácil cobra em reais com o pedido como referência', async () => {
  const fetch = fetchFalso({ id: 'cob-1', status: 'aprovada' })
  const r = await criarPagaFacil({ fetch, token: 't' }).cobrar({ pedidoId: 'ped-1', valorCentavos: 5990 })
  assert.deepEqual(r, { cobrancaId: 'cob-1', status: 'aprovada' })
  assert.match(fetch.chamadas[0].url, /\/cobrancas$/)
  assert.deepEqual(JSON.parse(fetch.chamadas[0].init.body), { referencia: 'ped-1', valor: 59.9 })
  assert.equal(fetch.chamadas[0].init.headers.authorization, 'Bearer t')
})

test('POST /pedidos/{id}/pagamento cobra o total e marca o pedido como pago', async () => {
  const cobrancas = []
  const pagamento = { cobrar: async (c) => (cobrancas.push(c), { cobrancaId: 'cob-9', status: 'aprovada' }) }
  const app = criarApp({ frete, pagamento })
  const p = (await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310-100' })).body
  const r = await app.handle('POST', `/pedidos/${p.id}/pagamento`)
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.cobrancaId, 'cob-9')
  assert.deepEqual(cobrancas, [{ pedidoId: p.id, valorCentavos: p.totalCentavos }])
  assert.equal((await app.handle('POST', `/pedidos/${p.id}/pagamento`)).status, 409)
})

test('pagamento fora do ar: 503 PAGAMENTO_INDISPONIVEL e o pedido segue aguardando', async () => {
  const app = criarApp({ frete, pagamento: { cobrar: async () => { throw new Error('fora') } } })
  const p = (await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })).body
  const r = await app.handle('POST', `/pedidos/${p.id}/pagamento`)
  assert.equal(r.status, 503)
  assert.equal(r.body.erro.codigo, 'PAGAMENTO_INDISPONIVEL')
  assert.equal((await app.handle('GET', `/pedidos/${p.id}`)).body.status, 'aguardando_pagamento')
})
