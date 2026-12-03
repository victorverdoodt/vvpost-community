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
  assert.equal(r.body.descontoCentavos, 0)
  assert.equal(r.body.totalCentavos, 11970)
  assert.equal(r.body.cepDestino, '01310100')
  assert.equal(r.body.status, 'pendente')
  assert.deepEqual(frete.chamadas[0], { cepDestino: '01310100', pesoGramas: 700 })
})

test('POST /pedidos dá frete grátis com subtotal a partir de 30.000 centavos, ainda cotando', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 4 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.body.subtotalCentavos, 35960)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.totalCentavos, 35960 - 3596)
  assert.equal(r.body.transportadora, 'transnorte')
  assert.equal(frete.chamadas.length, 1)
})

test('POST /pedidos cobra frete com subtotal abaixo de 30.000 centavos', async () => {
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.body.freteGratis, false)
  assert.equal(r.body.freteCentavos, 1990)
})

test('POST /pedidos decide o frete grátis pelo subtotal antes do desconto', async () => {
  // 3 x 4990 + 2 x 7990 = 30950; com PRIMEIRA o líquido cai abaixo de 30.000, mas o frete segue grátis
  const r = await novoApp(freteFixo({ valorCentavos: 1990 })).handle('POST', '/pedidos', {
    itens: [{ produtoId: 'p-100', quantidade: 3 }, { produtoId: 'p-300', quantidade: 2 }], cepDestino: '01310100', cupom: 'PRIMEIRA'
  })
  assert.equal(r.body.subtotalCentavos, 30950)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.totalCentavos, 30950 - 3095)
})

test('POST /pedidos aplica o cupom PRIMEIRA: 10% do subtotal, arredondado para baixo', async () => {
  const app = novoApp(freteFixo({ valorCentavos: 1990 }))
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-300' }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 7990)
  assert.equal(r.body.descontoCentavos, 799)
  assert.equal(r.body.totalCentavos, 7990 - 799 + 1990)
})

test('POST /pedidos recusa cupom desconhecido sem cotar o frete', async () => {
  const frete = freteFixo()
  for (const cupom of ['XYZ', 'primeira', 'toString', '']) {
    const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom })
    assert.equal(r.status, 422)
    assert.equal(r.body.erro.codigo, 'CUPOM_INVALIDO')
  }
  assert.equal(frete.chamadas.length, 0)
})

test('POST /pedidos recusa peso acima de 30 kg sem cotar o frete', async () => {
  const frete = freteFixo()
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 38 }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'PESO_EXCEDIDO')
  assert.equal(frete.chamadas.length, 0)
})

test('POST /pedidos aceita exatamente 30.000 g', async () => {
  const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 30 }, { produtoId: 'p-200', quantidade: 10 }], cepDestino: '01310100' })
  assert.equal(r.status, 201)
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

test('GET /pedidos filtra por transportadora e combina com status', async () => {
  const app = novoApp()
  const novo = () => app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const a = await novo()
  await novo()
  await app.handle('POST', `/pedidos/${a.body.id}/cancelar`, {})
  const lista = async (q) => (await app.handle('GET', `/pedidos${q}`)).body.pedidos
  assert.equal((await lista('?transportadora=transnorte')).length, 2)
  assert.equal((await lista('?transportadora=transnorte&status=cancelado')).length, 1)
  assert.equal((await lista('?transportadora=entregaja')).length, 0)
})

test('GET /pedidos pagina e informa o total filtrado', async () => {
  const app = novoApp()
  for (let i = 0; i < 3; i++) await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('GET', '/pedidos?porPagina=2&pagina=2')
  assert.equal(r.body.pedidos.length, 1)
  assert.equal(r.body.total, 3)
  assert.equal(r.body.pagina, 2)
  const padrao = await app.handle('GET', '/pedidos')
  assert.equal(padrao.body.pedidos.length, 3)
  assert.equal(padrao.body.pagina, 1)
})

test('GET /pedidos recusa paginação inválida', async () => {
  for (const q of ['pagina=0', 'porPagina=101', 'porPagina=abc']) {
    const r = await novoApp().handle('GET', `/pedidos?${q}`)
    assert.equal(r.status, 400)
    assert.equal(r.body.erro.codigo, 'PAGINACAO_INVALIDA')
  }
})

test('POST /pedidos/{id}/cancelar recusa cancelar duas vezes', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const url = `/pedidos/${a.body.id}/cancelar`
  assert.equal((await app.handle('POST', url, {})).status, 200)
  const r = await app.handle('POST', url, {})
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
})

test('POST pagamento paga o pedido e grava pagoEm', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const r = await app.handle('POST', `/pedidos/${a.body.id}/pagamento`)
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.pagoEm, '2026-03-01T12:00:00.000Z')
})

test('POST pagamento recusa pedido que não aguarda pagamento', async () => {
  const app = novoApp()
  const novo = () => app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const a = await novo()
  const url = `/pedidos/${a.body.id}/pagamento`
  await app.handle('POST', url)
  const dupla = await app.handle('POST', url)
  assert.equal(dupla.status, 409)
  assert.equal(dupla.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
  const b = await novo()
  await app.handle('POST', `/pedidos/${b.body.id}/cancelar`, {})
  const c = await app.handle('POST', `/pedidos/${b.body.id}/pagamento`)
  assert.equal(c.status, 409)
  assert.equal(c.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
})

test('POST pagamento devolve 404 para pedido inexistente', async () => {
  const r = await novoApp().handle('POST', '/pedidos/ped-1/pagamento')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})
