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
  for (const cupom of ['XYZ', 'primeira', 'toString']) {
    const r = await novoApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100', cupom })
    assert.equal(r.status, 422)
    assert.equal(r.body.erro.codigo, 'CUPOM_INVALIDO')
  }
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
  const app = novoApp(frete)
  const r = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 51 }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'PESO_EXCEDIDO')
  assert.equal(frete.chamadas.length, 0)
  const ok = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 50 }], cepDestino: '01310100' })
  assert.equal(ok.status, 201)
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

test('GET /pedidos filtra por transportadora, sozinho e combinado com status', async () => {
  const transportadoras = ['transnorte', 'transnorte', 'transnorte']
  const frete = { async cotar() { return { valorCentavos: 2500, prazoDias: 4, transportadora: transportadoras.shift() } } }
  const app = novoApp(frete)
  for (const p of ['p-100', 'p-200', 'p-100']) {
    await app.handle('POST', '/pedidos', { itens: [{ produtoId: p }], cepDestino: '01310100' })
  }
  const [, segundo] = (await app.handle('GET', '/pedidos')).body.pedidos
  await app.handle('POST', `/pedidos/${segundo.id}/cancelar`, { motivo: 'desistiu' })

  const so = await app.handle('GET', '/pedidos?transportadora=transnorte')
  assert.equal(so.body.pedidos.length, 3)
  const comb = await app.handle('GET', '/pedidos?transportadora=transnorte&status=cancelado')
  assert.deepEqual(comb.body.pedidos.map((p) => p.id), [segundo.id])
  const invalida = await app.handle('GET', '/pedidos?transportadora=entregaja')
  assert.equal(invalida.status, 400)
  assert.equal(invalida.body.erro.codigo, 'TRANSPORTADORA_INVALIDA')
})

test('GET /pedidos pagina e informa total e pagina', async () => {
  const app = novoApp()
  for (let i = 0; i < 5; i++) {
    await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  }
  const r = await app.handle('GET', '/pedidos?pagina=2&porPagina=2')
  assert.equal(r.body.pedidos.length, 2)
  assert.equal(r.body.total, 5)
  assert.equal(r.body.pagina, 2)
  const ultima = await app.handle('GET', '/pedidos?pagina=3&porPagina=2')
  assert.equal(ultima.body.pedidos.length, 1)
  const padrao = await app.handle('GET', '/pedidos')
  assert.equal(padrao.body.pedidos.length, 5)
  assert.equal(padrao.body.pagina, 1)
  const alem = await app.handle('GET', '/pedidos?pagina=9')
  assert.deepEqual([alem.body.pedidos.length, alem.body.total], [0, 5])
})

test('GET /pedidos recusa paginação inválida', async () => {
  const app = novoApp()
  for (const q of ['pagina=0', 'porPagina=0', 'pagina=abc', 'porPagina=-1']) {
    const r = await app.handle('GET', `/pedidos?${q}`)
    assert.equal(r.status, 400)
    assert.equal(r.body.erro.codigo, 'PAGINACAO_INVALIDA')
  }
})

test('GET /pedidos recusa transportadora desconhecida', async () => {
  const r = await novoApp().handle('GET', '/pedidos?transportadora=xyz')
  assert.equal(r.status, 400)
  assert.equal(r.body.erro?.codigo ?? r.body.codigo, 'TRANSPORTADORA_INVALIDA')
})

test('GET /pedidos/{id} devolve 404 para pedido que não existe', async () => {
  const r = await novoApp().handle('GET', '/pedidos/ped-1')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('POST /pedidos/{id}/cancelar recusa cancelar duas vezes', async () => {
  const app = novoApp()
  const a = await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  const url = `/pedidos/${a.body.id}/cancelar`
  assert.equal((await app.handle('POST', url, { motivo: 'desistiu' })).status, 200)
  const r = await app.handle('POST', url, { motivo: 'de novo' })
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
})

const novoPedido = (app) => app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })

test('POST /pedidos/{id}/pagamento marca como pago e grava pagoEm', async () => {
  const app = novoApp()
  const c = await novoPedido(app)
  const r = await app.handle('POST', `/pedidos/${c.body.id}/pagamento`)
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.pagoEm, '2026-03-01T12:00:00.000Z')
})

test('POST /pedidos/{id}/pagamento recusa pedido que não aguarda pagamento', async () => {
  const app = novoApp()
  const c = await novoPedido(app)
  await app.handle('POST', `/pedidos/${c.body.id}/pagamento`)
  const dup = await app.handle('POST', `/pedidos/${c.body.id}/pagamento`)
  assert.equal(dup.status, 409)
  assert.equal(dup.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
  const d = await novoPedido(app)
  await app.handle('POST', `/pedidos/${d.body.id}/cancelar`, {})
  const canc = await app.handle('POST', `/pedidos/${d.body.id}/pagamento`)
  assert.equal(canc.status, 409)
  assert.equal(canc.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
})

test('POST /pedidos/{id}/pagamento devolve 404 para pedido inexistente', async () => {
  const r = await novoApp().handle('POST', '/pedidos/ped-0/pagamento')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PEDIDO_NAO_ENCONTRADO')
})

test('POST /pedidos devolve 503 quando nenhuma transportadora cota', async () => {
  const frete = { cotar: async () => { throw new Error('fora do ar') } }
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '01310100' })
  assert.equal(r.status, 503)
  assert.equal(r.body.erro.codigo, 'FRETE_INDISPONIVEL')
})

test('POST /pedidos com subtotal a partir de R$ 300,00 tem frete grátis e ainda cota', async () => {
  const frete = freteFixo({ valorCentavos: 1990 })
  const itens = [{ produtoId: 'p-300', quantidade: 4 }, { produtoId: 'p-100' }]
  const r = await novoApp(frete).handle('POST', '/pedidos', { itens, cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.status, 201)
  assert.equal(r.body.subtotalCentavos, 36950)
  assert.equal(r.body.freteGratis, true)
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.totalCentavos, 36950 - 3695)
  assert.equal(r.body.transportadora, 'transnorte')
  assert.equal(frete.chamadas.length, 1)
})

test('POST /pedidos com subtotal abaixo de R$ 300,00 cobra o frete', async () => {
  const itens = [{ produtoId: 'p-200' }, { produtoId: 'p-400' }, { produtoId: 'p-300' }]
  const r = await novoApp().handle('POST', '/pedidos', { itens, cepDestino: '01310100' })
  assert.equal(r.body.subtotalCentavos, 29970)
  assert.equal(r.body.freteGratis, false)
  assert.equal(r.body.freteCentavos, 2500)
})
