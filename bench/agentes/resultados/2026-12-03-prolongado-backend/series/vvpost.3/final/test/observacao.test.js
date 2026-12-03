import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { freteFixo, agoraFixo } from './apoio.js'

const novoApp = () => criarApp({ frete: freteFixo(), agora: agoraFixo })
const pedido = (extra) => ({ itens: [{ produtoId: 'p-100' }], cep: '01310100', ...extra })

test('POST /pedidos guarda e devolve a observação', async () => {
  const r = await novoApp().handle('POST', '/pedidos', pedido({ observacao: 'Deixar na portaria' }))
  assert.equal(r.status, 201)
  assert.equal(r.body.observacao, 'Deixar na portaria')
})

test('POST /pedidos aceita 500 caracteres e recusa 501 com OBSERVACAO_LONGA', async () => {
  const app = novoApp()
  const ok = await app.handle('POST', '/pedidos', pedido({ observacao: 'a'.repeat(500) }))
  assert.equal(ok.status, 201)
  const r = await app.handle('POST', '/pedidos', pedido({ observacao: 'a'.repeat(501) }))
  assert.equal(r.status, 400)
  assert.equal(r.body.erro.codigo, 'OBSERVACAO_LONGA')
})
