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

test('POST /pedidos dá frete grátis com subtotal a partir de R$ 300,00 e ainda cota', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 3 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 38970)
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.totalCentavos, 38970 - 3897)
  assert.equal(r.body.transportadora, 'transnorte')
  assert.equal(frete.chamadas.length, 1)
})

test('POST /pedidos cobra frete com subtotal abaixo de R$ 300,00', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 2 }], cepDestino: '01310100' })
  assert.equal(r.body.freteCentavos, 1990)
  assert.equal(r.body.freteGratis, false)
})

test('POST /pedidos recusa CEP inválido',async () => {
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

test('POST /pedidos/{id}/cancelar recusa pedido já cancelado', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const url = `/pedidos/${a.body.id}/cancelar`
  assert.equal((await app.handle('POST', url, { motivo: 'desistiu' })).status, 200)
  const r = await app.handle('POST', url, { motivo: 'de novo' })
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
})

test('GET /pedidos filtra por transportadora e combina com status', async () => {
  const frete = { async cotar() { return { valorCentavos: 1000, prazoDias: 3, transportadora: 'transnorte' } } }
  const app = novoApp(frete)
  const ids = []
  for (let i = 0; i < 3; i++) {
    const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
    ids.push(r.body.id)
  }
  await app.handle('POST', `/pedidos/${ids[2]}/cancelar`, { motivo: 'desistiu' })
  const so = await app.handle('GET', '/pedidos?transportadora=transnorte')
  assert.deepEqual(so.body.pedidos.map((p) => p.id), ids)
  const comb = await app.handle('GET', '/pedidos?transportadora=transnorte&status=cancelado')
  assert.deepEqual(comb.body.pedidos.map((p) => p.id), [ids[2]])
})

test('GET /pedidos pagina e informa o total dos filtrados', async () => {
  const app = novoApp()
  for (let i = 0; i < 5; i++) {
    await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  }
  const r = await app.handle('GET', '/pedidos?pagina=2&porPagina=2')
  assert.equal(r.body.pedidos.length, 2)
  assert.equal(r.body.total, 5)
  assert.equal(r.body.pagina, 2)
  const padrao = await app.handle('GET', '/pedidos')
  assert.equal(padrao.body.pagina, 1)
  assert.equal(padrao.body.pedidos.length, 5)
})

test('GET /pedidos/{id} devolve 404 para pedido que não existe', async () => {
  const r = await novoApp().handle('GET', '/pedidos/ped-1')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('GET /produtos/{id} devolve o produto', async () => {
  const r = await novoApp().handle('GET', '/produtos/p-100')
  assert.equal(r.status, 200)
  assert.equal(r.body.id, 'p-100')
  assert.equal(r.body.precoCentavos, 4990)
  assert.ok(r.body.descricao)
  assert.equal('pesoGramas' in r.body, false)
})

test('GET /produtos não devolve o pesoGramas', async () => {
  const r = await novoApp().handle('GET', '/produtos')
  assert.equal(r.status, 200)
  assert.ok(r.body.produtos.length > 0)
  assert.ok(r.body.produtos.every((p) => !('pesoGramas' in p)))
})

test('GET /produtos/{id} devolve 404 para produto que não existe', async () => {
  const r = await novoApp().handle('GET', '/produtos/p-999')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PRODUTO_NAO_ENCONTRADO')
})

test('POST /pedidos devolve 503 quando nenhuma transportadora cota', async () => {
  const frete = { cotar: async () => { throw new Error('fora do ar') } }
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.status, 503)
  assert.equal(r.body.erro.codigo, 'FRETE_INDISPONIVEL')
})

test('POST /pedidos/{id}/pagamento paga pedido pendente', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('POST', '/pedidos/' + a.body.id + '/pagamento')
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.pagoEm, agoraFixo().toISOString())
})

test('POST /pedidos/{id}/pagamento recusa pedido não pagável e inexistente', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const url = '/pedidos/' + a.body.id + '/pagamento'
  await app.handle('POST', url)
  const r = await app.handle('POST', url)
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
  const n = await app.handle('POST', '/pedidos/ped-0/pagamento')
  assert.equal(n.status, 404)
  assert.equal(n.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('POST /pedidos aplica o cupom PRIMEIRA (10% do subtotal, arredondado para baixo)', async () => {
  const app = novoApp(freteFixo({ valorCentavos: 1990 }))
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-300' }], cepDestino: '01310-100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 7990)
  assert.equal(r.body.descontoCentavos, 799)
  assert.equal(r.body.totalCentavos, 7990 - 799 + 1990)
})

test('POST /pedidos sem cupom tem descontoCentavos 0', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.body.descontoCentavos, 0)
  assert.equal(r.body.totalCentavos, 4990 + 1990)
})

test('POST /pedidos recusa cupom desconhecido', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom: 'XYZ' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'CUPOM_INVALIDO')
})

test("POST /pedidos recusa peso acima de 30 kg antes da cotacao", async () => {
  const frete = freteFixo()
  const r = await novoApp(frete).handle("POST", "/pedidos", { itens: [{ produtoId: "p-400", quantidade: 38 }], cepDestino: "01310100" })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, "PESO_EXCEDIDO")
  assert.equal(frete.chamadas.length, 0)
})

test("POST /pedidos aceita exatamente 30 kg", async () => {
  const r = await novoApp().handle("POST", "/pedidos", { itens: [{ produtoId: "p-200", quantidade: 50 }], cepDestino: "01310100" })
  assert.equal(r.status, 201)
})
