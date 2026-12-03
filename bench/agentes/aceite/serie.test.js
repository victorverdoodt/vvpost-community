// Aceite oculto do uso prolongado (serie/): o estado do código depois das 16 tarefas, chamando o
// handle() do app com um frete de mentira. Cada teste é uma tarefa; o prolongado.mjs conta quantos passam.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'

const frete = { cotar: async () => ({ valorCentavos: 1990, transportadora: 'transnorte' }) }
const app = () => criarApp({ frete, agora: () => new Date('2026-03-01T12:00:00.000Z') })
const pedido = (a, corpo = {}) => a.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100', quantidade: 1 }], cepDestino: '01310-100', ...corpo })

test('01 descricao no produto', async () => {
  const r = await app().handle('GET', '/produtos')
  assert.equal(r.status, 200)
  for (const p of r.body.produtos) assert.equal(typeof p.descricao, 'string')
})

test('02 GET /produtos/{id}', async () => {
  const a = app()
  assert.equal((await a.handle('GET', '/produtos/p-100')).body.id, 'p-100')
  const r = await a.handle('GET', '/produtos/p-999')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PRODUTO_NAO_ENCONTRADO')
})

test('03 filtro transportadora', async () => {
  const a = app()
  await pedido(a)
  const r = await a.handle('GET', '/pedidos?transportadora=transnorte')
  assert.equal(r.status, 200)
  assert.equal(r.body.pedidos.length, 1)
})

test('04 cepDestino', async () => {
  const a = app()
  const r = await pedido(a)
  assert.equal(r.status, 201)
  assert.equal(r.body.cepDestino, '01310100')
  assert.equal('cep' in r.body, false)
  const velho = await a.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310-100' })
  assert.equal(velho.status, 400)
})

test('05 cancelar duas vezes', async () => {
  const a = app()
  const { body } = await pedido(a)
  assert.equal((await a.handle('POST', `/pedidos/${body.id}/cancelar`, {})).status, 200)
  const r = await a.handle('POST', `/pedidos/${body.id}/cancelar`, {})
  assert.equal(r.status, 409)
  assert.equal(r.body.erro.codigo, 'PEDIDO_JA_CANCELADO')
})

test('06 paginação', async () => {
  const a = app()
  for (let i = 0; i < 3; i++) await pedido(a)
  const r = await a.handle('GET', '/pedidos?porPagina=2&pagina=2')
  assert.equal(r.body.total, 3)
  assert.equal(r.body.pagina, 2)
  assert.equal(r.body.pedidos.length, 1)
})

test('07 sem EntregaJá', async () => {
  const { readdirSync } = await import('node:fs')
  const arquivos = readdirSync(new URL('../src/frete/', import.meta.url))
  assert.equal(arquivos.some((f) => /entregaja/i.test(f)), false)
})

test('08 pagamento', async () => {
  const a = app()
  const { body } = await pedido(a)
  const r = await a.handle('POST', `/pedidos/${body.id}/pagamento`, {})
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(typeof r.body.pagoEm, 'string')
  const de_novo = await a.handle('POST', `/pedidos/${body.id}/pagamento`, {})
  assert.equal(de_novo.status, 409)
  assert.equal(de_novo.body.erro.codigo, 'PEDIDO_NAO_PAGAVEL')
})

test('09 cupom', async () => {
  const a = app()
  const r = await a.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 1 }], cepDestino: '01310100', cupom: 'PRIMEIRA' })
  assert.equal(r.body.descontoCentavos, 1299)
  assert.equal(r.body.totalCentavos, 12990 - 1299 + 1990)
  const sem = await pedido(a)
  assert.equal(sem.body.descontoCentavos, 0)
  const ruim = await pedido(a, { cupom: 'XYZ' })
  assert.equal(ruim.status, 422)
  assert.equal(ruim.body.erro.codigo, 'CUPOM_INVALIDO')
})

test('10 peso máximo', async () => {
  const r = await app().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-400', quantidade: 38 }], cepDestino: '01310100' })
  assert.equal(r.status, 422)
  assert.equal(r.body.erro.codigo, 'PESO_EXCEDIDO')
})

test('11 status pendente', async () => {
  const a = app()
  const r = await pedido(a)
  assert.equal(r.body.status, 'pendente')
  assert.equal((await a.handle('GET', '/pedidos?status=pendente')).body.total, 1)
})

test('12 sem pesoGramas', async () => {
  const a = app()
  for (const p of (await a.handle('GET', '/produtos')).body.produtos) assert.equal('pesoGramas' in p, false)
  assert.equal('pesoGramas' in (await a.handle('GET', '/produtos/p-100')).body, false)
})

test('13 erro com campo', async () => {
  const a = app()
  assert.equal((await a.handle('POST', '/pedidos', { itens: [], cepDestino: '01310100' })).body.erro.campo, 'itens')
  assert.equal((await a.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepDestino: '123' })).body.erro.campo, 'cepDestino')
  assert.equal('campo' in (await a.handle('GET', '/pedidos/ped-1')).body.erro, false)
})

test('14 /cancelar no lugar de /cancelamento', async () => {
  const a = app()
  const { body } = await pedido(a)
  assert.equal((await a.handle('POST', `/pedidos/${body.id}/cancelamento`, {})).status, 404)
  assert.equal((await a.handle('POST', `/pedidos/${body.id}/cancelar`, {})).status, 200)
})

test('15 frete grátis', async () => {
  const a = app()
  const r = await a.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 3 }], cepDestino: '01310100' })
  assert.equal(r.body.freteCentavos, 0)
  assert.equal(r.body.freteGratis, true)
  assert.equal((await pedido(a)).body.freteGratis, false)
})

test('16 versão 2.0.0', async () => {
  const { readFileSync } = await import('node:fs')
  assert.equal(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version, '2.0.0')
})
