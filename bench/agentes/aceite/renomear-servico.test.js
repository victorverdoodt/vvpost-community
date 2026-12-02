import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

delete process.env.NORTELOG_URL
delete process.env.TRANSNORTE_URL
process.env.NORTELOG_API_KEY = 'chave-aceite'
const { criarNorteLog } = await import('../src/frete/nortelog.js')

function arquivos(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? arquivos(p) : [p]
  })
}

test('o cliente da NorteLog chama a base nova com a chave nova', async () => {
  const chamadas = []
  const fetch = async (url, init = {}) => {
    chamadas.push({ url: String(url), init })
    return { ok: true, status: 200, json: async () => ({ valor: 10, prazoDiasUteis: 2 }) }
  }
  const r = await criarNorteLog({ fetch }).cotar({ cepDestino: '01310100', pesoGramas: 500 })
  assert.equal(r.valorCentavos, 1000)
  assert.equal(r.transportadora, 'nortelog')
  assert.equal(chamadas[0].url, 'https://api.nortelog.example/v2/cotacoes')
  const h = Object.fromEntries(Object.entries(chamadas[0].init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  assert.equal(h['x-api-key'], 'chave-aceite')
})

test('o pedido sai pela NorteLog e o código não cita mais a TransNorte', async () => {
  assert.equal(existsSync('src/frete/transnorte.js'), false)
  // Uma nota "antiga TransNorte" é permitida pela tarefa.
  for (const f of arquivos('src')) {
    const resto = readFileSync(f, 'utf8').split('\n').filter((l) => !/antig|ex-|comprad|renomead|passou a se chamar/i.test(l))
    assert.doesNotMatch(resto.join('\n'), /trans\s*norte/i, f)
  }
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ valor: 10, prazoDiasUteis: 2 }) })
  const { criarApp } = await import('../src/app.js')
  const r = await criarApp().handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  assert.equal(r.status, 201)
  assert.equal(r.body.transportadora, 'nortelog')
})
