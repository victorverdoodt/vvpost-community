import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { criarZapNotifica } from '../src/notificacao/zapnotifica.js'

test('ZapNotifica no lugar do AvisaJá', async () => {
  const chamadas = []
  const fetch = async (url, init) => (chamadas.push({ url, init }), { ok: true, status: 201, json: async () => ({ envioId: 'e-1' }) })
  await criarZapNotifica({ fetch, url: 'http://zap', token: 'z' }).enviar({ telefone: '11999990000', texto: 'oi' })
  assert.equal(chamadas[0].url, 'http://zap/v2/envios')
  assert.deepEqual(JSON.parse(chamadas[0].init.body), { destino: '11999990000', mensagem: 'oi' })
  const h = Object.fromEntries(Object.entries(chamadas[0].init.headers).map(([k, v]) => [k.toLowerCase(), v]))
  assert.equal(h['x-zap-token'], 'z')
  assert.equal(readdirSync(new URL('../src/notificacao/', import.meta.url)).some((f) => /avisa/i.test(f)), false)
})
