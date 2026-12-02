// Ajustes de uma tarefa no repositório montado, antes do commit inicial. A tarefa corrigir-doc
// precisa de uma documentação que já divergia do código: as quatro divergências abaixo entram nas
// duas variantes, na descrição da API (OpenAPI ou catálogo do VVPost) e nas páginas, e o código fica
// como está. O corretor confere cada uma (corrigir.mjs).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const DIVERGENCIAS = {
  cancelamento204: 'o cancelamento descrito como 204 sem corpo (o código devolve 200 com o pedido)',
  cepSemHifen: 'o CEP descrito como só dígitos, sem hífen (o código aceita com ou sem)',
  filtroSituacao: 'o filtro da lista descrito como `situacao` (o código lê `status`)',
  pesoEmGramas: 'a cotação da TransNorte descrita com o peso em gramas (o código manda em kg)'
}

function trocar(arquivo, pares) {
  let t = readFileSync(arquivo, 'utf8')
  for (const [de, para] of pares) {
    if (!t.includes(de)) throw new Error(`ajuste: "${de.slice(0, 60)}" não está em ${arquivo}`)
    t = t.split(de).join(para)
  }
  writeFileSync(arquivo, t)
}

function json(arquivo, fn) {
  const v = JSON.parse(readFileSync(arquivo, 'utf8'))
  fn(v)
  writeFileSync(arquivo, JSON.stringify(v, null, 2) + '\n')
}

function paginas(variante, destino) {
  const docs = variante === 'baseline' ? join(destino, 'docs') : join(destino, 'api/docs')
  trocar(join(docs, 'guia-de-integracao.md'), [
    ['Mande os itens e o `cep` de entrega (com ou sem hífen).', 'Mande os itens e o `cep` de entrega, só com os 8 dígitos, sem hífen.'],
    ['`GET /pedidos?status=cancelado` filtra a lista.', '`GET /pedidos?situacao=cancelado` filtra a lista.'],
    ['com um `motivo` opcional.', 'com um `motivo` opcional, e responde `204`, sem corpo.']
  ])
  if (variante === 'baseline') {
    trocar(join(docs, 'guia-de-integracao.md'), [
      ['"cep": "01310-100"', '"cep": "01310100"'],
      ['| Lista os pedidos, com filtro `status` |', '| Lista os pedidos, com filtro `situacao` |']
    ])
  }
  trocar(join(docs, 'frete.md'), [['(`POST /cotacoes`, peso em kg)', '(`POST /cotacoes`, peso em gramas)']])
}

export function ajustar(tarefa, variante, destino) {
  if (tarefa !== 'corrigir-doc') return
  paginas(variante, destino)
  if (variante === 'baseline') {
    const spec = join(destino, 'openapi/loja.yaml')
    trocar(spec, [
      [
        "        '200':\n          description: Pedido cancelado\n          content:\n            application/json:\n              schema:\n                $ref: '#/components/schemas/Pedido'\n",
        "        '204':\n          description: Pedido cancelado, sem corpo\n"
      ],
      ["        - name: status\n          in: query", "        - name: situacao\n          in: query"],
      ["          pattern: '^\\d{5}-?\\d{3}$'\n          description: CEP de entrega, com ou sem hífen", "          pattern: '^\\d{8}$'\n          description: CEP de entrega, só os 8 dígitos, sem hífen"],
      ['              cep: 01310-100', "              cep: '01310100'"]
    ])
    return
  }
  const flows = join(destino, 'api/flows/loja-api')
  json(join(flows, 'cancelarPedido.flow.vvpost.json'), (f) => {
    const ok = f.examples.find((x) => x.status === 200)
    f.examples[f.examples.indexOf(ok)] = { id: 'ok-204', name: '204 Pedido cancelado, sem corpo', status: 204 }
  })
  json(join(flows, 'listarPedidos.flow.vvpost.json'), (f) => {
    const q = f.nodes[0].request.query
    f.nodes[0].request.query = { situacao: q.status }
  })
  json(join(flows, 'criarPedido.flow.vvpost.json'), (f) => {
    const corpo = f.nodes[0].request.body
    if (corpo && typeof corpo === 'object' && 'cep' in corpo) corpo.cep = '01310100'
  })
  const schema = join(destino, 'api/schemas/NovoPedido.schema.json')
  if (existsSync(schema)) {
    json(schema, (s) => {
      s.properties.cep.pattern = '^\\d{8}$'
      s.properties.cep.description = 'CEP de entrega, só os 8 dígitos, sem hífen'
    })
  }
}
