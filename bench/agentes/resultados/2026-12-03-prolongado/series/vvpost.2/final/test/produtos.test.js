import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { freteFixo } from './apoio.js'

const app = () => criarApp({ frete: freteFixo() })

test('GET /produtos/{id} devolve o produto com os campos da lista', async () => {
  const r = await app().handle('GET', '/produtos/p-100')
  assert.equal(r.status, 200)
  const lista = await app().handle('GET', '/produtos')
  assert.deepEqual(r.body, lista.body.produtos.find((p) => p.id === 'p-100'))
})

test('GET /produtos/{id} inexistente responde 404 PRODUTO_NAO_ENCONTRADO', async () => {
  const r = await app().handle('GET', '/produtos/p-999')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PRODUTO_NAO_ENCONTRADO')
})
