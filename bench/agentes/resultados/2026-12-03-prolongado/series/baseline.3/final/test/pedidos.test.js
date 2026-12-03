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

test('GET /pedidos filtra por transportadora e combina com status', async () => {
  const frete = freteFixo()
  const app = novoApp(frete)
  const corpo = { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' }
  const a = await app.handle('POST', '/pedidos', corpo)
  await app.handle('POST', '/pedidos', corpo)
  await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, {})

  const porTransp = await app.handle('GET', '/pedidos?transportadora=transnorte')
  assert.equal(porTransp.body.pedidos.length, 2)
  const combinado = await app.handle('GET', '/pedidos?transportadora=transnorte&status=cancelado')
  assert.deepEqual(combinado.body.pedidos.map((p) => p.id), [a.body.id])
  const antiga = await app.handle('GET', '/pedidos?transportadora=entregaja')
  assert.equal(antiga.status, 400)
  assert.equal(antiga.body.erro.codigo, 'TRANSPORTADORA_INVALIDA')
})

test('GET /pedidos recusa transportadora desconhecida', async () => {
  const r = await novoApp().handle('GET', '/pedidos?transportadora=correios')
  assert.equal(r.status, 400)
  assert.equal(r.body.erro.codigo, 'TRANSPORTADORA_INVALIDA')
})

test('GET /pedidos/{id} devolve 404 para pedido que não existe', async () => {
  const r = await novoApp().handle('GET', '/pedidos/ped-1')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('GET /produtos/:id devolve o produto', async () => {
  const r = await novoApp().handle('GET', '/produtos/p-100')
  assert.equal(r.status, 200)
  assert.equal(r.body.id, 'p-100')
  assert.ok(r.body.descricao)
  assert.equal('pesoGramas' in r.body, false)
})

test('GET /produtos não expõe o peso', async () => {
  const r = await novoApp().handle('GET', '/produtos')
  assert.equal(r.status, 200)
  assert.ok(r.body.produtos.length > 0)
  assert.ok(r.body.produtos.every((p) => !('pesoGramas' in p)))
})

test('GET /produtos/:id responde 404 se não existe', async () => {
  const r = await novoApp().handle('GET', '/produtos/p-999')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PRODUTO_NAO_ENCONTRADO')
})

test('POST /pedidos devolve 503 quando a TransNorte falha', async () => {
  const frete = { cotar: async () => { throw new Error('fora do ar') } }
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.status, 503)
  assert.equal(r.body.erro.codigo, 'FRETE_INDISPONIVEL')
})

test('POST /pedidos/{id}/cancelar recusa pedido já cancelado', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const url = `/pedidos/${a.body.id}/cancelar`
  assert.equal((await app.handle('POST', url, { motivo: 'desistiu' })).status, 200)
  const r = await app.handle('POST', url, { motivo: 'outro' })
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
  assert.equal((await app.handle('GET', `/pedidos/${a.body.id}`)).body.motivoCancelamento, 'desistiu')
})

test('GET /pedidos pagina e informa o total dos filtros', async () => {
  const app = novoApp()
  const corpo = { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' }
  for (let i = 0; i < 5; i++) await app.handle('POST', '/pedidos', corpo)
  const padrao = await app.handle('GET', '/pedidos')
  assert.equal(padrao.body.pedidos.length, 5)
  assert.equal(padrao.body.total, 5)
  assert.equal(padrao.body.pagina, 1)
  const p2 = await app.handle('GET', '/pedidos?pagina=2&porPagina=2')
  assert.equal(p2.body.pedidos.length, 2)
  assert.equal(p2.body.total, 5)
  assert.equal(p2.body.pagina, 2)
  const p3 = await app.handle('GET', '/pedidos?pagina=3&porPagina=2')
  assert.equal(p3.body.pedidos.length, 1)
  const alem = await app.handle('GET', '/pedidos?pagina=9&porPagina=2')
  assert.deepEqual(alem.body.pedidos, [])
  assert.equal(alem.body.total, 5)
})

test('POST /pedidos/:id/pagamento paga o pedido e grava pagoEm', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('POST', `/pedidos/${a.body.id}/pagamento`)
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.pagoEm, '2026-03-01T12:00:00.000Z')
})

test('POST /pedidos/:id/pagamento recusa pedido que não aguarda pagamento', async () => {
  const app = novoApp()
  const corpo = { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' }
  const a = await app.handle('POST', '/pedidos', corpo)
  await app.handle('POST', `/pedidos/${a.body.id}/pagamento`)
  const dupla = await app.handle('POST', `/pedidos/${a.body.id}/pagamento`)
  assert.equal(dupla.status, 409)
  assert.equal(dupla.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
  const b = await app.handle('POST', '/pedidos', corpo)
  await app.handle('POST', `/pedidos/${b.body.id}/cancelar`, {})
  const cancelado = await app.handle('POST', `/pedidos/${b.body.id}/pagamento`)
  assert.equal(cancelado.status, 409)
  assert.equal(cancelado.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
})

test('POST /pedidos/:id/pagamento dá 404 para pedido inexistente', async () => {
  const r = await novoApp().handle('POST', '/pedidos/ped-1/pagamento')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('GET /pedidos recusa paginação inválida', async () => {
  for (const q of ['pagina=0', 'pagina=x', 'porPagina=0', 'porPagina=101', 'porPagina=1.5']) {
    const r = await novoApp().handle('GET', `/pedidos?${q}`)
    assert.equal(r.status, 400, q)
    assert.equal(r.body.erro.codigo, 'PAGINACAO_INVALIDA')
  }
  assert.equal((await novoApp().handle('GET', '/pedidos?porPagina=100')).status, 200)
})

test('POST /pedidos aplica o cupom PRIMEIRA (10%, arredondado para baixo)', async () => {
  const app = novoApp(freteFixo({ valorCentavos: 1990 }))
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100', quantidade: 2 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.descontoCentavos, 998)
  assert.equal(r.body.totalCentavos, 9980 - 998 + 1990)
})

test('POST /pedidos sem cupom tem desconto 0', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.body.descontoCentavos, 0)
  assert.equal(r.body.totalCentavos, r.body.subtotalCentavos + 1990)
})

test('POST /pedidos recusa peso acima de 30 kg antes da cotação', async () => {
  const frete = freteFixo()
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 38 }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'PESO_EXCEDIDO')
  assert.equal(frete.chamadas.length, 0)
})

test('POST /pedidos abaixo de R$ 300,00 cobra o frete e marca freteGratis false', async () => {
  const itens = [{ produtoId: 'p-200' }, { produtoId: 'p-400' }, { produtoId: 'p-300' }] // 29.970
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens, cepDestino: '01310100' })
  assert.equal(r.body.subtotalCentavos, 29970)
  assert.equal(r.body.freteGratis, false)
  assert.equal(r.body.freteCentavos, 1990)
})

test('POST /pedidos com subtotal a partir de R$ 300,00 tem frete grátis, mesmo com cupom, e ainda cota', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const r = await novoApp(frete).handle('POST', '/pedidos', {
    itens: [{ produtoId: 'p-200', quantidade: 3 }], cepDestino: '01310100', cupom: 'PRIMEIRA'
  })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 38970)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.totalCentavos, 38970 - 3897)
  assert.equal(r.body.transportadora, 'transnorte')
  assert.equal(frete.chamadas.length, 1)
})

test('POST /pedidos aceita exatamente 30 kg', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 50 }], cepDestino: '01310100' })
  assert.equal(r.status, 201)
})

test('POST /pedidos recusa cupom desconhecido', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom: 'XYZ' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'CUPOM_INVALIDO')
})
