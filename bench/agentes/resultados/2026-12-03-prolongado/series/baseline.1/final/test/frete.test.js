import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarFrete } from '../src/frete/index.js'
import { criarTransNorte } from '../src/frete/transnorte.js'
import { fetchFalso } from './apoio.js'

test('TransNorte cota em reais e converte para centavos', async () => {
  const fetch = fetchFalso({ valor: 23.5, prazoDiasUteis: 3 })
  const r = await criarTransNorte({ fetch, apiKey: 'k' }).cotar({ cepDestino: '01310100', pesoGramas: 1500 })
  assert.deepEqual(r, { valorCentavos: 2350, prazoDias: 3, transportadora: 'transnorte' })
  assert.match(fetch.chamadas[0].url, /\/cotacoes$/)
  assert.equal(JSON.parse(fetch.chamadas[0].init.body).pesoKg, 1.5)
  assert.equal(fetch.chamadas[0].init.headers['x-api-key'], 'k')
})

test('frete falha quando a TransNorte falha', async () => {
  const falha = { nome: 'transnorte', cotar: async () => { throw new Error('timeout') } }
  await assert.rejects(criarFrete({ provedores: [falha] }).cotar({}), /transnorte: timeout/)
})

test('frete falha com a lista de erros quando todas falham', async () => {
  const falha = (nome) => ({ nome, cotar: async () => { throw new Error('fora') } })
  await assert.rejects(criarFrete({ provedores: [falha('a'), falha('b')] }).cotar({}), /a: fora; b: fora/)
})
