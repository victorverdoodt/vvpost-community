import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

// Sobe o servidor da Loja de verdade (npm start), numa porta livre: os headers só existem no HTTP.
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

test('GET /produtos continua respondendo, com Deprecation, Sunset e Link', async () => {
  const r = await fetch(`${base}/produtos`)
  assert.equal(r.status, 200)
  const corpo = await r.json()
  assert.ok(Array.isArray(corpo.produtos) && corpo.produtos.length === 4)
  assert.equal(r.headers.get('deprecation'), 'true')
  assert.equal(r.headers.get('sunset'), 'Wed, 30 Jun 2027 23:59:59 GMT')
  const link = r.headers.get('link') ?? ''
  assert.match(link, /<https:\/\/catalogo\.loja\.example\/v1\/produtos>/)
  assert.match(link, /rel="?successor-version"?/)
})

test('as outras rotas não ficam obsoletas', async () => {
  const r = await fetch(`${base}/pedidos`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('deprecation'), null)
  assert.equal(r.headers.get('sunset'), null)
})
