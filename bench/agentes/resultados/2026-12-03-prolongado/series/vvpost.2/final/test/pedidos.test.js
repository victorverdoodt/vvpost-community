import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { freteFixo, agoraFixo } from './apoio.js'

const novoApp = (frete = freteFixo()) => criarApp({ frete, agora: agoraFixo })

test('GET /produtos e /produtos/{id} não expõem pesoGramas', async () => {
  const app = novoApp()
  const lista = await app.handle('GET', '/produtos')
  assert.ok(lista.body.produtos.length > 0)
  assert.ok(lista.body.produtos.every((p) => !('pesoGramas' in p)))
  const um = await app.handle('GET', '/produtos/p-100')
  assert.equal(um.status, 200)
  assert.equal('pesoGramas' in um.body, false)
})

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

test('POST /pedidos aplica o cupom PRIMEIRA (10% do subtotal, para baixo)', async () => {
  const app = novoApp(freteFixo({ valorCentavos: 1990 }))
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-300' }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.descontoCentavos, 799)
  assert.equal(r.body.totalCentavos, 7990 - 799 + 1990)
})

test('POST /pedidos sem cupom tem desconto 0', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.body.descontoCentavos, 0)
  assert.equal(r.body.totalCentavos, 4990 + 1990)
})

test('POST /pedidos recusa cupom desconhecido', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom: 'XYZ' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'CUPOM_INVALIDO')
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

test('POST /pedidos recusa peso acima de 30 kg antes de cotar', async () => {
  const frete = freteFixo()
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 38 }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'PESO_EXCEDIDO')
  assert.equal(frete.chamadas.length, 0)
})

test('POST /pedidos aceita exatamente 30 kg', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 50 }], cepDestino: '01310100' })
  assert.equal(r.status, 201)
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

test('GET /pedidos filtra por transportadora, sozinho e com status', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, {})
  const so = await app.handle('GET', '/pedidos?transportadora=transnorte')
  assert.equal(so.body.pedidos.length, 2)
  const ambos = await app.handle('GET', '/pedidos?transportadora=transnorte&status=cancelado')
  assert.equal(ambos.body.pedidos.length, 1)
  const invalida = await app.handle('GET', '/pedidos?transportadora=entregaja')
  assert.equal(invalida.status, 400)
  assert.equal(invalida.body.erro.codigo, 'TRANSPORTADORA_INVALIDA')
})

test('GET /pedidos pagina e informa o total dos filtros', async () => {
  const app = novoApp()
  for (let i = 0; i < 5; i++) await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const p2 = await app.handle('GET', '/pedidos?pagina=2&porPagina=2')
  assert.equal(p2.body.pedidos.length, 2)
  assert.equal(p2.body.total, 5)
  assert.equal(p2.body.pagina, 2)
  const padrao = await app.handle('GET', '/pedidos')
  assert.equal(padrao.body.pedidos.length, 5)
  assert.equal(padrao.body.pagina, 1)
  const alem = await app.handle('GET', '/pedidos?pagina=9')
  assert.deepEqual([alem.body.pedidos.length, alem.body.total], [0, 5])
})

test('POST /pedidos/{id}/cancelar recusa cancelar duas vezes', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const primeira = await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, { motivo: 'desistiu' })
  assert.equal(primeira.status, 200)
  const segunda = await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, { motivo: 'outro' })
  assert.equal(segunda.status, 409)
  assert.equal(segunda.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
  const r = await app.handle('GET', `/pedidos/${a.body.id}`)
  assert.equal(r.body.motivoCancelamento, 'desistiu')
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

test('POST /pedidos/:id/pagamento paga o pedido e grava pagoEm', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('POST', '/pedidos/' + a.body.id + '/pagamento')
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.pagoEm, '2026-03-01T12:00:00.000Z')
})

test('POST /pedidos/:id/pagamento recusa pedido que não aguarda pagamento', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', '/pedidos/' + a.body.id + '/pagamento')
  const dup = await app.handle('POST', '/pedidos/' + a.body.id + '/pagamento')
  assert.equal(dup.status, 409)
  assert.equal(dup.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
  const b = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  await app.handle('POST', '/pedidos/' + b.body.id + '/cancelar', {})
  const can = await app.handle('POST', '/pedidos/' + b.body.id + '/pagamento')
  assert.equal(can.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
})

test('POST /pedidos com subtotal a partir de R$ 300,00 tem frete grátis, mas ainda cota', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 3 }], cepDestino: '01310100' })
  assert.equal(r.status, 201)
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.totalCentavos, 38970)
  assert.equal(r.body.transportadora, 'transnorte')
  assert.equal(frete.chamadas.length, 1)
})

test('POST /pedidos abaixo de R$ 300,00 cobra frete e freteGratis é false', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 2 }], cepDestino: '01310100' })
  assert.equal(r.body.freteCentavos, 1990)
  assert.equal(r.body.freteGratis, false)
})

test('frete grátis considera o subtotal antes do desconto', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-300', quantidade: 4 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.body.subtotalCentavos, 31960)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.totalCentavos, 31960 - 3196)
})

test('POST /pedidos/:id/pagamento devolve 404 para pedido inexistente', async () => {
  const r = await novoApp().handle('POST', '/pedidos/ped-1/pagamento')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})
