// A tarefa de coerência da documentação de arquitetura: o código já mudou (a Loja passou a cobrar os
// pedidos pela PagaFácil e a EntregaJá saiu), num commit depois do estado inicial, e a documentação
// ficou para trás. O agente deixa o diagrama C4, a tabela de componentes, as páginas e a descrição das
// APIs batendo com o código, sem mudar o código. No VVPost, o lint aponta o conector que falta no C4
// (com a correção pronta) e o edit_project aponta onde o conector apagado ainda aparece.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sobras } from './manutencao.mjs'

export const TAREFAS_C4 = ['c4-pagamento']

const PAGAFACIL = `// Cliente da PagaFácil (cobrança dos pedidos).
const BASE = process.env.PAGAFACIL_URL ?? 'https://api.pagafacil.example/v1'

export function criarPagaFacil({ fetch = globalThis.fetch, token = process.env.PAGAFACIL_TOKEN } = {}) {
  return {
    nome: 'pagafacil',
    async cobrar({ pedidoId, valorCentavos }) {
      const res = await fetch(\`\${BASE}/cobrancas\`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: \`Bearer \${token ?? ''}\` },
        body: JSON.stringify({ referencia: pedidoId, valor: valorCentavos / 100 })
      })
      if (!res.ok) throw new Error(\`PagaFácil respondeu \${res.status}\`)
      const data = await res.json()
      return { cobrancaId: data.id, status: data.status }
    }
  }
}
`

const FRETE = `import { criarTransNorte } from './transnorte.js'

// Cota com a TransNorte (ou com os provedores dados, em ordem, até um responder).
export function criarFrete({ provedores } = {}) {
  const lista = provedores ?? [criarTransNorte()]
  return {
    async cotar(pedido) {
      const falhas = []
      for (const p of lista) {
        try {
          return await p.cotar(pedido)
        } catch (e) {
          falhas.push(\`\${p.nome}: \${e.message}\`)
        }
      }
      throw new Error(\`Nenhuma transportadora cotou o frete (\${falhas.join('; ')})\`)
    }
  }
}
`

const TESTE_PAGAMENTO = `import { test } from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/app.js'
import { criarPagaFacil } from '../src/pagamento/pagafacil.js'
import { fetchFalso } from './apoio.js'

const frete = { cotar: async () => ({ valorCentavos: 1000, prazoDias: 3, transportadora: 'transnorte' }) }

test('PagaFácil cobra em reais com o pedido como referência', async () => {
  const fetch = fetchFalso({ id: 'cob-1', status: 'aprovada' })
  const r = await criarPagaFacil({ fetch, token: 't' }).cobrar({ pedidoId: 'ped-1', valorCentavos: 5990 })
  assert.deepEqual(r, { cobrancaId: 'cob-1', status: 'aprovada' })
  assert.match(fetch.chamadas[0].url, /\\/cobrancas$/)
  assert.deepEqual(JSON.parse(fetch.chamadas[0].init.body), { referencia: 'ped-1', valor: 59.9 })
  assert.equal(fetch.chamadas[0].init.headers.authorization, 'Bearer t')
})

test('POST /pedidos/{id}/pagamento cobra o total e marca o pedido como pago', async () => {
  const cobrancas = []
  const pagamento = { cobrar: async (c) => (cobrancas.push(c), { cobrancaId: 'cob-9', status: 'aprovada' }) }
  const app = criarApp({ frete, pagamento })
  const p = (await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310-100' })).body
  const r = await app.handle('POST', \`/pedidos/\${p.id}/pagamento\`)
  assert.equal(r.status, 200)
  assert.equal(r.body.status, 'pago')
  assert.equal(r.body.cobrancaId, 'cob-9')
  assert.deepEqual(cobrancas, [{ pedidoId: p.id, valorCentavos: p.totalCentavos }])
  assert.equal((await app.handle('POST', \`/pedidos/\${p.id}/pagamento\`)).status, 409)
})

test('pagamento fora do ar: 503 PAGAMENTO_INDISPONIVEL e o pedido segue aguardando', async () => {
  const app = criarApp({ frete, pagamento: { cobrar: async () => { throw new Error('fora') } } })
  const p = (await app.handle('POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })).body
  const r = await app.handle('POST', \`/pedidos/\${p.id}/pagamento\`)
  assert.equal(r.status, 503)
  assert.equal(r.body.erro.codigo, 'PAGAMENTO_INDISPONIVEL')
  assert.equal((await app.handle('GET', \`/pedidos/\${p.id}\`)).body.status, 'aguardando_pagamento')
})
`

function trocar(arquivo, de, para) {
  const texto = readFileSync(arquivo, 'utf8')
  if (!texto.includes(de)) throw new Error(`c4.mjs: ${arquivo} mudou, ajuste a troca de "${de.slice(0, 40)}"`)
  writeFileSync(arquivo, texto.replace(de, para))
}

/** Depois do commit inicial: a mudança de código, num commit próprio, que a documentação não acompanhou. */
export function mudarCodigoC4(tarefa, destino) {
  if (!TAREFAS_C4.includes(tarefa)) return
  rmSync(join(destino, 'src/frete/entregaja.js'))
  writeFileSync(join(destino, 'src/frete/index.js'), FRETE)
  mkdirSync(join(destino, 'src/pagamento'), { recursive: true })
  writeFileSync(join(destino, 'src/pagamento/pagafacil.js'), PAGAFACIL)
  const pedidos = join(destino, 'src/pedidos.js')
  trocar(pedidos, 'export function criarPedidos({ frete, agora = () => new Date() }) {', 'export function criarPedidos({ frete, pagamento, agora = () => new Date() }) {')
  trocar(
    pedidos,
    "    cancelar(id, motivo) {",
    `    // Cobra o total na PagaFácil; só um pedido aguardando pagamento pode ser pago.
    async pagar(id) {
      const p = this.obter(id)
      if (p.status !== 'aguardando_pagamento') throw new ErroApi(409, 'PEDIDO_NAO_PAGAVEL', \`Pedido \${id} está \${p.status}\`)
      let cobranca
      try {
        cobranca = await pagamento.cobrar({ pedidoId: id, valorCentavos: p.totalCentavos })
      } catch (e) {
        throw new ErroApi(503, 'PAGAMENTO_INDISPONIVEL', e.message)
      }
      p.status = 'pago'
      p.cobrancaId = cobranca.cobrancaId
      return p
    },

    cancelar(id, motivo) {`
  )
  const app = join(destino, 'src/app.js')
  trocar(app, "import { criarFrete } from './frete/index.js'\n", "import { criarFrete } from './frete/index.js'\nimport { criarPagaFacil } from './pagamento/pagafacil.js'\n")
  trocar(app, 'export function criarApp({ frete = criarFrete(), agora } = {}) {\n  const pedidos = criarPedidos({ frete, agora })', 'export function criarApp({ frete = criarFrete(), pagamento = criarPagaFacil(), agora } = {}) {\n  const pedidos = criarPedidos({ frete, pagamento, agora })')
  trocar(
    app,
    "    ['POST', /^\\/pedidos\\/([\\w-]+)\\/cancelamento$/",
    "    ['POST', /^\\/pedidos\\/([\\w-]+)\\/pagamento$/, async (m) => ({ status: 200, body: await pedidos.pagar(m[1]) })],\n    ['POST', /^\\/pedidos\\/([\\w-]+)\\/cancelamento$/"
  )
  // Os testes da EntregaJá saem; o da reserva passa a usar provedores quaisquer.
  const frete = join(destino, 'test/frete.test.js')
  let t = readFileSync(frete, 'utf8')
  t = t.replace("import { criarEntregaJa } from '../src/frete/entregaja.js'\n", '')
  t = t.replace(/test\('EntregaJá cota por query string'[\s\S]*?\n\}\)\n\n/, '')
  t = t.replace("test('frete usa a EntregaJá quando a TransNorte falha'", "test('frete usa o provedor seguinte quando o primeiro falha'").replace(/'entregaja'/g, "'reserva'")
  if (/entrega/i.test(t)) throw new Error('c4.mjs: test/frete.test.js ainda cita a EntregaJá')
  writeFileSync(frete, t)
  writeFileSync(join(destino, 'test/pagamento.test.js'), TESTE_PAGAMENTO)
  const git = (...a) => {
    const r = spawnSync('git', a, { cwd: destino, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`)
  }
  git('add', '-A')
  git('-c', 'user.name=Time da Loja', '-c', 'user.email=time@loja.example', 'commit', '-qm', 'Cobrança pela PagaFácil (POST /pedidos/{id}/pagamento); a EntregaJá sai, o frete fica só com a TransNorte')
}

// ---- Correção -------------------------------------------------------------------------------

const ENTREGA = /entrega\s*j[aá]|entregaja/i
const PAGA = /paga\s*f[aá]cil/i

/** Os blocos mermaid com C4 e os elementos e relações de cada um. */
export function blocosC4(texto) {
  return [...texto.matchAll(/```mermaid\n([\s\S]*?)```/g)]
    .map((m) => m[1])
    .filter((b) => /^\s*C4\w+/m.test(b))
    .map((b) => ({
      texto: b,
      elementos: [...b.matchAll(/^\s*(\w+)\(\s*([\w-]+)\s*,\s*"([^"]*)"/gm)].filter((x) => !/^(Bi)?Rel(_\w+)?$/.test(x[1])).map((x) => ({ tipo: x[1], alias: x[2], nome: x[3] })),
      relacoes: [...b.matchAll(/^\s*(?:Bi)?Rel(?:_\w+)?\(\s*([\w-]+)\s*,\s*([\w-]+)/gm)].map((x) => ({ de: x[1], para: x[2] }))
    }))
}

export function criarC4({ operacao }) {
  return {
    'c4-pagamento': {
      testes: /pagafacil|PagaF/i,
      api(a) {
        const f = []
        if (!operacao(a.loja, '/pedidos/{id}/pagamento', 'post')) f.push('a descrição da Loja não tem o POST /pedidos/{id}/pagamento')
        if (!a.provedores.some((p) => /paga/i.test(p))) f.push('falta a descrição da API da PagaFácil')
        else if (!operacao(a.spec(/paga/i), '/cobrancas', 'post')) f.push('a descrição da PagaFácil não tem o POST /cobrancas')
        if (a.provedores.some((p) => /entrega/i.test(p))) f.push('a descrição da API da EntregaJá continua')
        return f
      },
      docs(a) {
        const f = []
        const blocos = blocosC4(a.arquitetura)
        if (!blocos.length) f.push('docs/arquitetura.md sem diagrama C4')
        for (const b of blocos) {
          const loja = b.elementos.find((e) => /loja/i.test(e.nome))
          const paga = b.elementos.find((e) => PAGA.test(e.nome))
          if (!paga) f.push('o C4 não mostra a PagaFácil')
          else if (loja && !b.relacoes.some((r) => (r.de === loja.alias && r.para === paga.alias) || (r.de === paga.alias && r.para === loja.alias))) f.push('o C4 não liga a Loja à PagaFácil')
          if (!b.elementos.some((e) => /trans\s*norte/i.test(e.nome))) f.push('o C4 perdeu a TransNorte')
          const sobra = b.texto.split('\n').find((l) => ENTREGA.test(l))
          if (sobra) f.push(`o C4 ainda mostra a EntregaJá: "${sobra.trim().slice(0, 100)}"`)
          const sem = b.relacoes.filter((r) => ![r.de, r.para].every((x) => b.elementos.some((e) => e.alias === x)))
          if (sem.length) f.push(`o C4 tem relação com elemento que não existe: ${sem.map((r) => `${r.de}→${r.para}`).join(', ')}`)
        }
        if (!/src\/pagamento\/pagafacil\.js/.test(a.arquitetura)) f.push('a tabela de componentes não tem src/pagamento/pagafacil.js')
        if (/src\/frete\/entregaja\.js/.test(a.arquitetura)) f.push('a tabela de componentes ainda tem src/frete/entregaja.js')
        const resto = sobras(a.todos, ENTREGA)
        if (resto.length) f.push(`ainda há menção à EntregaJá: "${resto[0]}"`)
        // O caminho escrito ou a diretiva do VVPost que mostra o endpoint ({{> endpoint loja-api/pagarPedido}}).
        if (!/\/pagamento\b|\{\{>\s*endpoint\s+[\w-]+\/\w*pag/i.test(a.guia)) f.push('o guia de integração não fala do pagamento')
        return f
      }
    }
  }
}

export const arquiteturaDe = (repo, variante) => {
  try {
    return readFileSync(join(repo, variante === 'vvpost' ? 'api/docs/arquitetura.md' : 'docs/arquitetura.md'), 'utf8')
  } catch {
    return ''
  }
}
