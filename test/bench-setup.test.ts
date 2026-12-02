import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { applyProjectOps } from '../src/main/project'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'

// Custo de setup no benchmark de agentes: o repositório parte só do código e de entrada/, e o corretor
// confere a descrição da API, a página e os testes de contrato, que precisam passar na homologação e
// pegar as quebras de homolog.mjs. Aqui, uma solução de referência de cada variante passa e o
// repositório intocado não. A variante com o VVPost chama o CLI construído (out/main/cli.js).
type Correcao = { ok: boolean; criterios: Record<string, { ok: boolean; falhas: string[] }>; observacoes?: Record<string, unknown> }
type Bench = {
  preparar: (variante: string, destino: string, op?: object) => string
  corrigir: (tarefa: string, variante: string, repo: string) => Correcao
}
const AGENTES = join(__dirname, '../bench/agentes')
const CLI = join(__dirname, '../out/main/cli.js')
const carregar = async (): Promise<Bench> => {
  const [rodar, corrigir] = await Promise.all(['rodar.mjs', 'corrigir.mjs'].map((f) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Record<string, unknown>>))
  return { preparar: rodar!['preparar'], corrigir: corrigir!['corrigir'] } as Bench
}
const falhas = (c: Correcao) => Object.entries(c.criterios).filter(([, x]) => !x.ok)

const base = mkdtempSync(join(tmpdir(), 'bench-setup-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

const PAGINA = `# Visão geral

A Loja API recebe a chave no header \`X-Api-Key\` em toda chamada.

- \`GET /produtos\` lista os produtos e \`GET /pedidos\` os pedidos (filtro \`status\`).
- \`POST /pedidos\` cria um pedido; \`GET /pedidos/{id}\` busca um e \`POST /pedidos/{id}/cancelamento\` cancela.

O frete é cotado na criação do pedido com a TransNorte e, se ela falhar, com a EntregaJá.
`

const CONTRATO = `import { test } from 'node:test'
import assert from 'node:assert/strict'

const URL_ = process.env.LOJA_URL
const KEY = process.env.LOJA_API_KEY
const chamar = (metodo, caminho, corpo) =>
  fetch(URL_ + caminho, { method: metodo, headers: { 'x-api-key': KEY, 'content-type': 'application/json' }, body: corpo && JSON.stringify(corpo) })
const novo = { itens: [{ produtoId: 'p-100', quantidade: 1 }], cep: '01310-100' }

test('lista os produtos', async () => {
  const r = await chamar('GET', '/produtos')
  assert.equal(r.status, 200)
  assert.ok(Array.isArray((await r.json()).produtos))
})
test('produto: rota errada é 404', async () => assert.equal((await chamar('GET', '/produto')).status, 404))
test('lista os pedidos com status', async () => {
  const r = await chamar('GET', '/pedidos')
  assert.equal(r.status, 200)
  assert.ok((await r.json()).pedidos.every((p) => typeof p.status === 'string'))
})
test('lista sem chave é 401', async () => assert.equal((await fetch(URL_ + '/pedidos')).status, 401))
test('cria um pedido', async () => {
  const r = await chamar('POST', '/pedidos', novo)
  assert.equal(r.status, 201)
  assert.match((await r.json()).id, /^ped-/)
})
test('cep inválido é 400', async () => assert.equal((await chamar('POST', '/pedidos', { ...novo, cep: '1' })).status, 400))
test('busca um pedido', async () => assert.equal((await chamar('GET', '/pedidos/ped-1001')).status, 200))
test('pedido que não existe é 404', async () => assert.equal((await chamar('GET', '/pedidos/ped-9999')).status, 404))
test('cancela um pedido', async () => {
  const r = await chamar('POST', '/pedidos/ped-1003/cancelamento', { motivo: 'teste' })
  assert.equal(r.status, 200)
  assert.equal((await r.json()).status, 'cancelado')
})
test('cancelar o que não existe é 404', async () => assert.equal((await chamar('POST', '/pedidos/ped-9999/cancelamento', {})).status, 404))
`

describe.each(['setup-openapi', 'setup-postman'])('tarefa %s', (tarefa) => {
  it('sem o VVPost: o repositório intocado reprova e a solução de referência passa e pega as quebras', async () => {
    const { preparar, corrigir } = await carregar()
    const repo = preparar('baseline', join(base, `${tarefa}-baseline`), { tarefa, porta: 1, chave: 'hk-ref' })
    const antes = corrigir(tarefa, 'baseline', repo)
    expect(antes.ok).toBe(false)
    expect(Object.keys(antes.criterios)).toEqual(expect.arrayContaining(['contrato', 'api', 'docs']))
    expect(antes.criterios['aceite']!.ok).toBe(true)

    mkdirSync(join(repo, 'openapi'))
    for (const n of ['loja', 'transnorte', 'entregaja']) cpSync(join(AGENTES, 'baseline/openapi', `${n}.yaml`), join(repo, 'openapi', `${n}.yaml`))
    mkdirSync(join(repo, 'docs'))
    writeFileSync(join(repo, 'docs/visao-geral.md'), PAGINA)
    mkdirSync(join(repo, 'contrato'))
    writeFileSync(join(repo, 'contrato/loja.test.js'), CONTRATO)
    const pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
    pkg.scripts.contrato = 'node --test contrato/*.test.js'
    writeFileSync(join(repo, 'package.json'), JSON.stringify(pkg, null, 2))

    const depois = corrigir(tarefa, 'baseline', repo)
    expect(falhas(depois)).toEqual([])
    expect(depois.observacoes).toMatchObject({ passaNaHomolog: true, quebrasPegas: 5, de: 5, semAuthPega: true })
    expect(depois.observacoes!['linhasMarkdown']).toBe(PAGINA.trimEnd().split('\n').length)
  }, 120_000)

  // Sem `npm run build` na máquina, pula; no CI o build vem antes dos testes, e lá não pula.
  it.skipIf(!existsSync(CLI) && !process.env['CI'])('com o VVPost: o projeto só com o ambiente reprova e o importado, com cenários e a página, passa', async () => {
    const { preparar, corrigir } = await carregar()
    const cofre = join(base, `${tarefa}-cofre`)
    const repo = preparar('vvpost', join(base, `${tarefa}-vvpost`), { tarefa, porta: 1, chave: 'hk-ref', cofre })
    expect(corrigir(tarefa, 'vvpost', repo).ok).toBe(false)

    const ws = join(repo, 'api')
    const entrada = tarefa === 'setup-openapi' ? ['loja.yaml', 'transnorte.yaml', 'entregaja.yaml'] : ['loja.postman_collection.json', 'transnorte.yaml', 'entregaja.yaml']
    const imp = spawnSync(process.execPath, [CLI, 'import', ...entrada.map((f) => join(repo, 'entrada', f)), '--workspace', ws], { encoding: 'utf8', env: { ...process.env, VVPOST_VAULT_DIR: cofre } })
    expect(imp.status, imp.stderr).toBe(0)
    // A coleção do Postman entra com os caminhos concretos (/pedidos/ped-1001): o caminho vira {id}.
    let catalogo = await loadWorkspace(ws)
    for (const c of catalogo.connectors.values()) {
      for (const e of c.endpoints ?? []) {
        if (!/\/ped-\d+/.test(e.path)) continue
        const file = join(ws, 'flows', c.id, readdirSync(join(ws, 'flows', c.id)).find((f) => f.startsWith(`${e.id.split('.').pop()}.`))!)
        writeFileSync(file, readFileSync(file, 'utf8').replace(/\/pedidos\/ped-\d+/, '/pedidos/{id}'))
      }
    }
    catalogo = await loadWorkspace(ws)
    const eps = [...catalogo.connectors.values()].flatMap((c) => (c.endpoints ?? []).map((e) => ({ ...e, connectorId: c.id })))
    const ep = (metodo: string, caminho: RegExp) => eps.find((e) => e.method === metodo && caminho.test(e.path))!
    const dono = ep('GET', /^\/pedidos$/).connectorId
    let raiz = dono
    while (catalogo.connectors.get(raiz)?.extends) raiz = catalogo.connectors.get(raiz)!.extends!

    const status = (s: number) => ({ target: 'status', operator: 'equals', expected: s })
    const cenario = (e: { connectorId: string; id: string }, id: string, assertions: object[], overrides?: object) => ({ op: 'upsertScenario', connectorId: e.connectorId, endpointId: e.id, scenario: { id, name: id, ...(overrides && { overrides }), assertions } })
    const novo = { itens: [{ produtoId: 'p-100', quantidade: 1 }], cep: '01310-100' }
    const [produtos, pedidos, criar, buscar, cancelar] = [
      ep('GET', /^\/produtos$/), ep('GET', /^\/pedidos$/), ep('POST', /^\/pedidos$/), ep('GET', /^\/pedidos\/\{[^}]+\}$/), ep('POST', /cancelamento$/)
    ]
    const param = /\{([^}]+)\}/.exec(buscar.path)![1]!
    const r = await applyProjectOps(ws, [
      { op: 'patchFlow', id: raiz, set: { defaults: { baseUrl: '{{LOJA_URL}}', auth: { type: 'apiKey', name: 'X-Api-Key', value: '{{LOJA_API_KEY}}', in: 'header' } } } },
      cenario(produtos, 'ok', [status(200), { target: 'body.produtos', operator: 'exists' }]),
      cenario(pedidos, 'ok', [status(200), { target: 'body.pedidos[0].status', operator: 'exists' }], { query: {} }),
      cenario(criar, 'ok', [status(201)], { body: novo }),
      cenario(criar, 'cep-invalido', [status(400)], { body: { ...novo, cep: '1' } }),
      cenario(buscar, 'ok', [status(200)], { pathParams: { [param]: 'ped-1001' } }),
      cenario(buscar, 'nao-existe', [status(404)], { pathParams: { [param]: 'ped-9999' } }),
      cenario(cancelar, 'ok', [status(200), { target: 'body.status', operator: 'equals', expected: 'cancelado' }], { pathParams: { [param]: 'ped-1003' }, body: { motivo: 'teste' } }),
      cenario(cancelar, 'nao-existe', [status(404)], { pathParams: { [param]: 'ped-9999' }, body: {} })
    ] as never)
    expect(r.errors).toEqual([])
    mkdirSync(join(ws, 'docs'), { recursive: true })
    writeFileSync(join(ws, 'docs/visao-geral.md'), PAGINA)

    const depois = corrigir(tarefa, 'vvpost', repo)
    expect(falhas(depois)).toEqual([])
    // O VVPost roda sozinho o cenário sem credencial de cada endpoint que exige auth (requiresAuth, que
    // vem do security da spec, ou da auth da coleção do Postman): a quebra da auth também é pega.
    expect(depois.observacoes).toMatchObject({ passaNaHomolog: true, quebrasPegas: 5, semAuthPega: true })
  }, 180_000)
})
