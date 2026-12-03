import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { freteFixo, agoraFixo } from './apoio.js'

const novoApp = () => criarApp({ frete: freteFixo(), agora: agoraFixo })

test('GET /produtos/{id} devolve o produto com os campos da lista', async () => {
  const app = novoApp()
  const lista = await app.handle('GET', '/produtos')
  const r = await app.handle('GET', '/produtos/p-100')
  assert.equal(r.status, 200)
  assert.deepEqual(r.body, lista.body.produtos.find((p) => p.id === 'p-100'))
})

test('GET /produtos e /produtos/{id} não expõem o peso', async () => {
  const app = novoApp()
  const lista = await app.handle('GET', '/produtos')
  const r = await app.handle('GET', '/produtos/p-100')
  assert.ok(lista.body.produtos.every((p) => !('pesoGramas' in p)))
  assert.equal('pesoGramas' in r.body, false)
})

test('GET /produtos/{id} devolve 404 para produto que não existe', async () => {
  const r = await novoApp().handle('GET', '/produtos/p-999')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PRODUTO_NAO_ENCONTRADO')
})
