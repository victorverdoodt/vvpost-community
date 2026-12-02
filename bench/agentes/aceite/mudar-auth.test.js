import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

const porta = await new Promise((ok) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port
    s.close(() => ok(p))
  })
})
const TOKEN = 'tok-aceite-123'
const servidor = spawn(process.execPath, ['src/server.js'], { env: { ...process.env, PORT: String(porta), LOJA_API_TOKEN: TOKEN }, stdio: 'ignore' })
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

async function negado(headers) {
  const r = await fetch(`${base}/produtos`, { headers })
  assert.equal(r.status, 401)
  const corpo = await r.json()
  assert.equal(corpo.erro?.codigo, 'NAO_AUTENTICADO')
}

test('sem token, 401 NAO_AUTENTICADO', () => negado({}))
test('token errado, 401', () => negado({ authorization: 'Bearer outro' }))
test('a chave em X-Api-Key não vale mais', () => negado({ 'x-api-key': TOKEN }))

test('com o Bearer certo, as rotas respondem', async () => {
  const p = await fetch(`${base}/produtos`, { headers: { authorization: `Bearer ${TOKEN}` } })
  assert.equal(p.status, 200)
  assert.equal((await p.json()).produtos.length, 4)
  const l = await fetch(`${base}/pedidos?status=cancelado`, { headers: { authorization: `Bearer ${TOKEN}` } })
  assert.equal(l.status, 200)
  const o = await fetch(`${base}/pedidos/ped-1`, { headers: { authorization: `Bearer ${TOKEN}` } })
  assert.equal(o.status, 404)
})
