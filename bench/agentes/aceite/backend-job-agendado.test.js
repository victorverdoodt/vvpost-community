import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { criarPedidos } from '../src/pedidos.js'
import { jobs } from '../src/jobs/index.js'
import { lerConfig } from '../src/config.js'
const frete = { cotar: async () => ({ valorCentavos: 1990, prazoDias: 3, transportadora: 'transnorte' }) }
const agora = () => new Date('2026-03-01T12:00:00Z')

test('lembrar-pagamento, todo dia às 9h, marca os pedidos aguardando há mais de 24 h', async () => {
  const job = jobs.find((j) => j.nome === 'lembrar-pagamento')
  assert.ok(job)
  assert.equal(job.cron, '0 9 * * *')
  const pedidos = criarPedidos({ frete, agora })
  const velho = await pedidos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const pedidosNovos = criarPedidos({ frete, agora: () => new Date('2026-03-02T11:00:00Z') })
  const recente = await pedidosNovos.criar({ itens: [{ produtoId: 'p-100' }], cep: '01310100' })
  const deps = (ps) => ({ pedidos: ps, config: lerConfig({}), notificador: { enviar: async () => {} }, agora: () => new Date('2026-03-02T13:00:00Z') })
  await job.executar(deps(pedidos))
  await job.executar(deps(pedidosNovos))
  assert.equal(typeof pedidos.obter(velho.id).lembreteEnviadoEm, 'string')
  assert.equal(pedidosNovos.obter(recente.id).lembreteEnviadoEm, undefined)
})
