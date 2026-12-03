import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { freteFixo, agoraFixo } from './apoio.js'

const novoApp = (frete = freteFixo()) => criarApp({ frete, agora: agoraFixo })

test('POST /pedidos cria o pedido com frete e total', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const app = novoApp(frete)
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100', quantidade: 2 }], cepDestino: '01310-100' })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 9980)
  assert.equal(r.body.freteCentavos, 1990)
  assert.equal(r.body.totalCentavos, 11970)
  assert.equal(r.body.cepDestino, '01310100')
  assert.equal(r.body.status, 'pendente')
  assert.deepEqual(frete.chamadas[0], { cepDestino: '01310100', pesoGramas: 700 })
})

test('POST /pedidos recusa CEP inválido', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '123' })
  assert.equal(r.status, 400)
  assert.equal(r.body.erro.codigo, 'CEP_INVALIDO')
  assert.equal(r.body.erro.campo, 'cepDestino')
})

test('POST /pedidos recusa pedido sem itens', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [], cepDestino: '01310100' })
  assert.equal(r.status, 400)
  assert.equal(r.body.erro.codigo, 'ITENS_OBRIGATORIOS')
  assert.equal(r.body.erro.campo, 'itens')
})

test('POST /pedidos recusa produto inexistente', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-999' }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
})

test('GET /pedidos filtra por status', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200' }], cepDestino: '01310100' })
  await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, { motivo: 'desistiu' })
  const r = await app.handle('GET', '/pedidos?status=cancelado')
  assert.equal(r.body.pedidos.length, 1)
  assert.equal(r.body.pedidos[0].motivoCancelamento, 'desistiu')
})

test('POST /pedidos/{id}/cancelar recusa cancelar duas vezes', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal((await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, {})).status, 200)
  const r = await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, {})
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
})

test('GET /pedidos filtra por transportadora e combina com status', async () => {
  const app = novoApp(freteFixo({ transportadora: 'transnorte' }))
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200' }], cepDestino: '01310100' })
  await app.handle('POST', '/pedidos/' + a.body.id + '/cancelar', {})
  assert.equal((await app.handle('GET', '/pedidos?transportadora=transnorte')).body.pedidos.length, 2)
  assert.equal((await app.handle('GET', '/pedidos?transportadora=entregaja')).status, 400)
  const r = await app.handle('GET', '/pedidos?transportadora=transnorte&status=cancelado')
  assert.equal(r.body.pedidos.length, 1)
  assert.equal(r.body.pedidos[0].id, a.body.id)
})

test('GET /pedidos/{id} devolve 404 para pedido que não existe', async () => {
  const r = await novoApp().handle('GET', '/pedidos/ped-1')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('POST /pedidos devolve 503 quando nenhuma transportadora cota', async () => {
  const frete = { cotar: async () => { throw new Error('fora do ar') } }
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.status, 503)
  assert.equal(r.body.erro.codigo, 'FRETE_INDISPONIVEL')
})

test('GET /pedidos pagina e informa o total', async () => {
  const app = novoApp()
  for (let i = 0; i < 3; i++) await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('GET', '/pedidos?pagina=2&porPagina=2')
  assert.equal(r.body.pedidos.length, 1)
  assert.equal(r.body.total, 3)
  assert.equal(r.body.pagina, 2)
  const d = await app.handle('GET', '/pedidos')
  assert.equal(d.body.pedidos.length, 3)
  assert.equal(d.body.pagina, 1)
})

test('GET /pedidos recusa paginação inválida', async () => {
  const app = novoApp()
  assert.equal((await app.handle('GET', '/pedidos?porPagina=101')).status, 400)
  assert.equal((await app.handle('GET', '/pedidos?pagina=0')).status, 400)
})

test('POST /pedidos/{id}/pagamento marca o pedido como pago e grava pagoEm', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('POST', `/pedidos/${a.body.id}/pagamento`)
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.pagoEm, '2026-03-01T12:00:00.000Z')
  assert.equal((await app.handle('GET', `/pedidos/${a.body.id}`)).body.pagoEm, r.body.pagoEm)
})

test('POST /pedidos/{id}/pagamento recusa pedido que não aguarda pagamento', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const b = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', `/pedidos/${a.body.id}/pagamento`)
  await app.handle('POST', `/pedidos/${b.body.id}/cancelar`, {})
  for (const id of [a.body.id, b.body.id]) {
    const r = await app.handle('POST', `/pedidos/${id}/pagamento`)
    assert.equal(r.status, 409)
    assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
  }
})

test('POST /pedidos sem cupom tem descontoCentavos 0', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.body.descontoCentavos, 0)
})

test('POST /pedidos com cupom PRIMEIRA dá 10% no subtotal, arredondado para baixo', async () => {
  const app = novoApp(freteFixo({ valorCentavos: 1990 }))
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100', quantidade: 2 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 9980)
  assert.equal(r.body.descontoCentavos, 998)
  assert.equal(r.body.totalCentavos, 9980 - 998 + 1990)
  const um = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(um.body.descontoCentavos, 499)
})

test('POST /pedidos recusa cupom desconhecido com 422', async () => {
  const frete = freteFixo()
  for (const cupom of ['XPTO', 'primeira', 42, '']) {
    const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom })
    assert.equal(r.status, 422)
    assert.equal(r.body.erro.codigo, 'CUPOM_INVALIDO')
  }
  assert.equal(frete.chamadas.length, 0)
})

test('POST /pedidos/{id}/pagamento devolve 404 para pedido inexistente', async () => {
  const r = await novoApp().handle('POST', '/pedidos/ped-1/pagamento')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('POST /pedidos recusa peso acima de 30 kg antes de cotar', async () => {
  const frete = freteFixo()
  const app = novoApp(frete)
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 38 }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'PESO_EXCEDIDO')
  assert.equal(frete.chamadas.length, 0)
})

test('POST /pedidos dá frete grátis com subtotal de 30.000 centavos ou mais e mantém a cotação', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 3 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.totalCentavos, 38970 - 3897)
  assert.equal(r.body.transportadora, 'transnorte')
  assert.equal(frete.chamadas.length, 1)
})

test('POST /pedidos cobra frete com subtotal abaixo de 30.000 centavos', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.body.freteGratis, false)
  assert.equal(r.body.freteCentavos, 1990)
})

test('POST /pedidos aceita peso de exatamente 30 kg', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 50 }], cepDestino: '01310100' })
  assert.equal(r.status, 201)
})
