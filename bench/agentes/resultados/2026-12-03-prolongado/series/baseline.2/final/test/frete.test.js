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

test('frete cota com a TransNorte', async () => {
  const provedor = { cotar: async () => ({ valorCentavos: 1000, prazoDias: 6, transportadora: 'transnorte' }) }
  const r = await criarFrete({ provedor }).cotar({ cepDestino: '01310100', pesoGramas: 100 })
  assert.equal(r.transportadora, 'transnorte')
})

test('frete propaga a falha da TransNorte', async () => {
  const provedor = { cotar: async () => { throw new Error('timeout') } }
  await assert.rejects(criarFrete({ provedor }).cotar({}), /timeout/)
})
