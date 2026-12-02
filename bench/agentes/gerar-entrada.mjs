// Gera a coleção do Postman da Loja que a tarefa setup-postman entrega ao agente: as requisições que
// um time salva enquanto desenvolve, com as respostas de verdade do código (uma de sucesso e uma de
// erro por requisição), sem schema nenhum. A spec OpenAPI não vai junto: o agente parte só disto.
//   node bench/agentes/gerar-entrada.mjs
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { criarApp } from './projeto/src/app.js'

const AQUI = dirname(fileURLToPath(import.meta.url))
const frete = { async cotar({ pesoGramas }) { return { valorCentavos: 990 + Math.round(pesoGramas / 10), prazoDias: 3, transportadora: 'transnorte' } } }
const app = criarApp({ frete, agora: () => new Date('2026-03-01T12:00:00Z') })
await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100', quantidade: 2 }], cep: '01310-100' })

const url = (caminho, query = []) => {
  const [p] = caminho.split('?')
  return {
    raw: `{{baseUrl}}${caminho}`,
    host: ['{{baseUrl}}'],
    path: p.split('/').filter(Boolean),
    ...(query.length && { query: query.map(([key, value]) => ({ key, value })) })
  }
}
const corpo = (b) => (b === undefined ? {} : { body: { mode: 'raw', raw: JSON.stringify(b, null, 2), options: { raw: { language: 'json' } } } })

async function item(name, method, caminho, body, erro, query = []) {
  const req = { method, header: method === 'GET' ? [] : [{ key: 'Content-Type', value: 'application/json' }], url: url(caminho, query), ...corpo(body) }
  const ok = await app.handle(method, caminho, body)
  const ruim = await app.handle(erro.method ?? method, erro.caminho ?? caminho, erro.body)
  const resposta = (nome, r, original) => ({
    name: nome,
    originalRequest: original,
    status: r.status < 300 ? 'OK' : 'Error',
    code: r.status,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json' }],
    body: JSON.stringify(r.body, null, 2)
  })
  const reqErro = { ...req, url: url(erro.caminho ?? caminho), ...corpo(erro.body) }
  return { name, request: req, response: [resposta('ok', ok, req), resposta(erro.nome, ruim, reqErro)] }
}

const colecao = {
  info: {
    name: 'Loja',
    _postman_id: '6f1d2c3a-0b7e-4c1a-9a55-2f4f0e6c1d10',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'
  },
  auth: { type: 'apikey', apikey: [{ key: 'key', value: 'X-Api-Key', type: 'string' }, { key: 'value', value: '{{apiKey}}', type: 'string' }, { key: 'in', value: 'header', type: 'string' }] },
  item: [
    { name: 'produtos', item: [await item('listar produtos', 'GET', '/produtos', undefined, { nome: 'rota errada', caminho: '/produto' })] },
    {
      name: 'pedidos',
      item: [
        await item('listar pedidos', 'GET', '/pedidos?status=aguardando_pagamento', undefined, { nome: 'sem chave (401)', caminho: '/pedidos' }, [['status', 'aguardando_pagamento']]),
        await item('criar pedido', 'POST', '/pedidos', { itens: [{ produtoId: 'p-200', quantidade: 1 }], cep: '04538-133' }, { nome: 'cep inválido', body: { itens: [{ produtoId: 'p-200', quantidade: 1 }], cep: '123' } }),
        await item('buscar pedido', 'GET', '/pedidos/ped-1001', undefined, { nome: 'não existe', caminho: '/pedidos/ped-9999' }),
        await item('cancelar pedido', 'POST', '/pedidos/ped-1001/cancelamento', { motivo: 'desistiu' }, { nome: 'não existe', caminho: '/pedidos/ped-9999/cancelamento', body: { motivo: 'desistiu' } })
      ]
    }
  ],
  variable: [{ key: 'baseUrl', value: 'http://localhost:3000' }]
}
// A resposta "sem chave" vem do servidor da homologação, não do app (o app não confere a chave).
const semChave = colecao.item[1].item[0].response[1]
semChave.code = 401
semChave.body = JSON.stringify({ erro: { codigo: 'NAO_AUTORIZADO', mensagem: 'X-Api-Key ausente ou inválida' } }, null, 2)
semChave.originalRequest = { ...semChave.originalRequest, auth: { type: 'noauth' } }

const destino = join(AQUI, 'entrada/loja.postman_collection.json')
writeFileSync(destino, JSON.stringify(colecao, null, 2) + '\n')
console.log(`coleção gerada em ${destino}`)
