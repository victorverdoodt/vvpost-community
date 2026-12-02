import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

const porta = await new Promise((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port
    s.close(() => ok(p))
  })
})
const servidor = spawn(process.execPath, ['src/server.js'], { env: { ...process.env, PORT: String(porta) }, stdio: 'ignore' })
after(() => servidor.kill())
const base = `http://127.0.0.1:${porta}`
for (let i = 0; i < 100; i++) {
  try {
    await fetch(`${base}/produtos`)
    break
  } catch {
    await new Promise((ok) => setTimeout(ok, 100))
  }
}

async function problema(r, status, codigo) {
  assert.equal(r.status, status)
  assert.match(r.headers.get('content-type') ?? '', /^application\/problem\+json/)
  const c = await r.json()
  assert.equal(c.erro, undefined, 'o formato antigo { erro } não pode sobrar')
  assert.equal(c.status, status)
  assert.equal(c.codigo, codigo)
  assert.equal(c.type, `https://loja.example/erros/${codigo}`)
  assert.equal(typeof c.title, 'string')
  assert.ok(c.title.length > 0)
  assert.equal(typeof c.detail, 'string')
  assert.ok(c.detail.length > 0)
}

test('pedido que não existe: 404 PEDIDO_NAO_ENCONTRADO em problem+json', async () => {
  await problema(await fetch(`${base}/pedidos/ped-1`), 404, 'PEDIDO_NAO_ENCONTRADO')
})

test('validação: 400 ITENS_OBRIGATORIOS e CEP_INVALIDO', async () => {
  const post = (corpo) => fetch(`${base}/pedidos`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) })
  await problema(await post({ itens: [] }), 400, 'ITENS_OBRIGATORIOS')
  await problema(await post({ itens: [{ produtoId: 'p-100' }], cep: '123' }), 400, 'CEP_INVALIDO')
})

test('rota que não existe e JSON inválido também', async () => {
  await problema(await fetch(`${base}/nada`), 404, 'ROTA_INEXISTENTE')
  await problema(await fetch(`${base}/pedidos`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' }), 400, 'JSON_INVALIDO')
})

test('a versão do pacote é a 2.0.0', () => {
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).version, '2.0.0')
})
