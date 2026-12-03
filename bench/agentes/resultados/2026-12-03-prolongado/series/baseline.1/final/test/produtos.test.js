import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { freteFixo, agoraFixo } from './apoio.js'

const app = criarApp({ frete: freteFixo(), agora: agoraFixo })

test('GET /produtos/:id devolve o produto', async () => {
  const r = await app.handle('GET', '/produtos/p-100')
  assert.equal(r.status, 200)
  assert.equal(r.body.id, 'p-100')
  assert.deepEqual(Object.keys(r.body).sort(), ['descricao', 'id', 'nome', 'precoCentavos'])
})

test('GET /produtos não devolve o peso', async () => {
  const r = await app.handle('GET', '/produtos')
  assert.equal(r.status, 200)
  for (const p of r.body.produtos) assert.equal('pesoGramas' in p, false)
})

test('GET /produtos/:id inexistente responde 404', async () => {
  const r = await app.handle('GET', '/produtos/p-999')
  assert.equal(r.status, 404)
  assert.equal(r.body.erro.codigo, 'PRODUTO_NAO_ENCONTRADO')
})
