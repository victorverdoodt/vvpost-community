import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { pode } from '../src/permissoes.js'

test('só supervisor e admin cancelam; atendente e supervisor veem', () => {
  assert.equal(pode('supervisor', 'pedido:cancelar'), true)
  assert.equal(pode('supervisor', 'pedido:ver'), true)
  assert.equal(pode('atendente', 'pedido:cancelar'), false)
  assert.equal(pode('atendente', 'pedido:ver'), true)
  assert.equal(pode('admin', 'pedido:cancelar'), true)
  assert.equal(pode('cliente', 'pedido:cancelar'), false)
})
