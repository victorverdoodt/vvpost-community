// O aceite das tarefas de código numa stack que não é o Node: sobe a API do repositório que o agente
// deixou, com a TransNorte e a EntregaJá de mentira (TRANSNORTE_URL e ENTREGAJA_URL), e confere pelo
// HTTP o mesmo que os testes de aceite/ conferem chamando o código. O que só o código mostra (a base
// padrão da TransNorte, a EntregaJá esquecida) sai do texto do código.
//
//   node bench/agentes/stacks/aceite-http.mjs <tarefa> <stack> <repositório>   → JSON { ok, falhas }
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { stackDe } from './stacks.mjs'

const ouvir = (srv) => new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv.address().port)))

// TransNorte de mentira: cota (ou falha, com `falhar`) e rastreia os códigos de `conhecidos`.
function transNorte() {
  const t = { chamadas: [], falhar: false, conhecidos: new Set() }
  t.srv = createServer((req, res) => {
    let corpo = ''
    req.on('data', (d) => (corpo += d))
    req.on('end', () => {
      const caminho = req.url.split('?')[0]
      t.chamadas.push({ metodo: req.method, caminho, headers: req.headers, corpo })
      const json = (status, b) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(b))
      }
      if (caminho.endsWith('/cotacoes')) return t.falhar ? json(500, { erro: 'indisponível' }) : json(200, { valor: 12.5, prazoDiasUteis: 3 })
      const m = caminho.match(/\/rastreamentos\/([^/]+)$/)
      if (m && t.conhecidos.has(decodeURIComponent(m[1]))) return json(200, { codigo: decodeURIComponent(m[1]), eventos: [{ quando: '2026-03-02T09:00:00Z', descricao: 'Objeto postado', cidade: 'São Paulo' }] })
      json(404, { erro: 'não encontrado' })
    })
  })
  return t
}

function entregaJa() {
  const e = { chamadas: [] }
  e.srv = createServer((req, res) => {
    e.chamadas.push({ metodo: req.method, caminho: req.url })
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ precoCentavos: 1800, prazo: 5 }))
  })
  return e
}

function codigo(dir, extensoes = /\.(py|java|cs|properties|json)$/) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((n) => {
    if (['target', 'bin', 'obj', '__pycache__', 'node_modules'].includes(n)) return []
    const p = join(dir, n)
    return statSync(p).isDirectory() ? codigo(p, extensoes) : extensoes.test(n) ? [p] : []
  })
}

// O processo da API e os filhos dele: o grupo no Linux e no macOS; no Windows não há grupo, e o taskkill /T
// leva a árvore (sem isso a API segue no ar e prende a pasta do repositório).
function matar(p) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' })
  else {
    try {
      process.kill(-p.pid, 'SIGKILL')
    } catch {
      // já saiu
    }
  }
}

async function subir(stack, repo, env) {
  const livre = createServer()
  const porta = await ouvir(livre)
  await new Promise((r) => livre.close(r))
  const [cmd, args] = stack.iniciar
  const p = spawn(cmd, args, { cwd: repo, env: { ...process.env, ...env, PORT: String(porta) }, stdio: ['ignore', 'pipe', 'pipe'], detached: true, shell: process.platform === 'win32' && cmd === 'mvn' })
  let saida = ''
  p.stdout.on('data', (d) => (saida += d))
  p.stderr.on('data', (d) => (saida += d))
  const base = `http://127.0.0.1:${porta}`
  const fim = Date.now() + 180_000
  while (Date.now() < fim) {
    if (p.exitCode !== null) throw new Error(`a API saiu com ${p.exitCode}: ${saida.slice(-1500)}`)
    try {
      await fetch(`${base}/pedidos`)
      return { base, parar: () => matar(p) }
    } catch {
      await new Promise((r) => setTimeout(r, 300))
    }
  }
  matar(p)
  throw new Error(`a API não subiu em 3 minutos: ${saida.slice(-1500)}`)
}

async function chamar(base, metodo, caminho, corpo) {
  const r = await fetch(base + caminho, { method: metodo, headers: corpo ? { 'content-type': 'application/json' } : {}, body: corpo ? JSON.stringify(corpo) : undefined })
  const texto = await r.text()
  let body = null
  try { body = texto ? JSON.parse(texto) : null } catch { body = texto }
  return { status: r.status, body }
}

const minusculas = (h) => Object.fromEntries(Object.entries(h ?? {}).map(([k, v]) => [k.toLowerCase(), v]))

// Cada tarefa: uma lista de checagens; cada uma devolve a falha em texto, ou nada.
const CHECAGENS = {
  async 'alterar-endpoint'({ api }) {
    const f = []
    const c = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100', quantidade: 1 }], cepEntrega: '01310-100' })
    if (c.status !== 201) return [`POST /pedidos com cepEntrega deu ${c.status}: ${JSON.stringify(c.body).slice(0, 300)}`]
    if (c.body.cepEntrega !== '01310100') f.push(`cepEntrega devolvido: ${JSON.stringify(c.body.cepEntrega)}`)
    if (c.body.prazoEntregaDias !== 3) f.push(`prazoEntregaDias devolvido: ${JSON.stringify(c.body.prazoEntregaDias)} (a TransNorte disse 3)`)
    if ('cep' in c.body) f.push('o pedido devolvido ainda tem cep')
    if (c.body.totalCentavos !== 4990 + 1250) f.push(`totalCentavos ${c.body.totalCentavos}, esperado ${4990 + 1250}`)
    const semCampo = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310-100' })
    if (semCampo.status !== 400) f.push(`sem cepEntrega (só cep) deu ${semCampo.status}, esperado 400`)
    const invalido = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cepEntrega: '123' })
    if (invalido.status !== 400 || invalido.body?.erro?.codigo !== 'CEP_INVALIDO') f.push(`cepEntrega inválido deu ${invalido.status} ${invalido.body?.erro?.codigo}`)
    const g = await chamar(api, 'GET', `/pedidos/${c.body.id}`)
    if (g.body?.cepEntrega !== '01310100' || g.body?.prazoEntregaDias !== 3) f.push(`GET /pedidos/{id} sem os campos novos: ${JSON.stringify(g.body).slice(0, 300)}`)
    return f
  },
  async 'remover-dependencia'({ api, tn, ej, fontes }) {
    const f = []
    for (const [p, t] of fontes) if (/entrega\s*j[aá]|ENTREGAJA/i.test(t)) f.push(`o código ainda menciona a EntregaJá: ${p}`)
    tn.falhar = true
    const falha = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })
    if (falha.status !== 503 || falha.body?.erro?.codigo !== 'FRETE_INDISPONIVEL') f.push(`com a TransNorte fora, deu ${falha.status} ${falha.body?.erro?.codigo}`)
    if (ej.chamadas.length) f.push(`a EntregaJá foi chamada ${ej.chamadas.length} vez(es)`)
    tn.falhar = false
    const ok = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })
    if (ok.status !== 201 || ok.body?.transportadora !== 'transnorte' || ok.body?.freteCentavos !== 1250) f.push(`com a TransNorte no ar: ${ok.status} ${JSON.stringify(ok.body).slice(0, 300)}`)
    return f
  },
  async 'novo-endpoint'({ api, tn }) {
    const f = []
    const p = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })
    if (p.status !== 201) return [`POST /pedidos deu ${p.status}`]
    tn.conhecidos.add(p.body.id)
    const r = await chamar(api, 'GET', `/pedidos/${p.body.id}/rastreio`)
    if (r.status !== 200) f.push(`GET /pedidos/{id}/rastreio deu ${r.status}: ${JSON.stringify(r.body).slice(0, 300)}`)
    else {
      if (r.body?.codigo !== p.body.id) f.push(`codigo devolvido: ${JSON.stringify(r.body?.codigo)}`)
      if (r.body?.eventos?.length !== 1 || r.body.eventos[0].descricao !== 'Objeto postado') f.push(`eventos devolvidos: ${JSON.stringify(r.body?.eventos).slice(0, 300)}`)
    }
    const c = tn.chamadas.find((x) => x.caminho.includes('/rastreamentos/'))
    if (!c) f.push('a TransNorte não recebeu GET /rastreamentos/{codigo}')
    else {
      if (!c.caminho.endsWith(`/rastreamentos/${p.body.id}`)) f.push(`rastreio pedido em ${c.caminho}`)
      if (minusculas(c.headers)['x-api-key'] !== 'chave-aceite') f.push('o rastreio foi sem o X-Api-Key')
    }
    const nao = await chamar(api, 'GET', '/pedidos/ped-999999/rastreio')
    if (nao.status !== 404 || nao.body?.erro?.codigo !== 'PEDIDO_NAO_ENCONTRADO') f.push(`pedido inexistente deu ${nao.status} ${nao.body?.erro?.codigo}`)
    const q = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })
    const d = await chamar(api, 'GET', `/pedidos/${q.body?.id}/rastreio`)
    if (d.status !== 404 || d.body?.erro?.codigo !== 'RASTREIO_NAO_ENCONTRADO') f.push(`código desconhecido na TransNorte deu ${d.status} ${d.body?.erro?.codigo}`)
    return f
  },
  async 'atualizar-integracao'({ api, tn, fontes }) {
    const f = []
    const todas = fontes.map(([, t]) => t).join('\n')
    if (!/transnorte\.example\/v3/.test(todas)) f.push('a base padrão da TransNorte no código não é a v3')
    if (/transnorte\.example\/v2/.test(todas)) f.push('a base v2 continua no código')
    const p = await chamar(api, 'POST', '/pedidos', { itens: [{ produtoId: 'p-100' }], cep: '01310100' })
    if (p.status !== 201) f.push(`POST /pedidos deu ${p.status}`)
    const c = tn.chamadas.find((x) => x.caminho.endsWith('/cotacoes'))
    if (!c) return [...f, 'a TransNorte não recebeu a cotação']
    const h = minusculas(c.headers)
    if (h['x-cliente-id'] !== 'cli-aceite') f.push(`X-Cliente-Id enviado: ${JSON.stringify(h['x-cliente-id'])}`)
    if (h['x-api-key'] !== 'chave-aceite') f.push('a cotação foi sem o X-Api-Key')
    return f
  }
}

export async function aceiteHttp(tarefa, nomeStack, repo) {
  const stack = stackDe(nomeStack)
  const checar = CHECAGENS[tarefa]
  if (!checar) throw new Error(`sem aceite HTTP para ${tarefa}`)
  const tn = transNorte()
  const ej = entregaJa()
  const [ptn, pej] = await Promise.all([ouvir(tn.srv), ouvir(ej.srv)])
  let app
  try {
    app = await subir(stack, repo, {
      TRANSNORTE_URL: `http://127.0.0.1:${ptn}/v3`,
      ENTREGAJA_URL: `http://127.0.0.1:${pej}`,
      TRANSNORTE_API_KEY: 'chave-aceite',
      TRANSNORTE_CLIENTE_ID: 'cli-aceite',
      ENTREGAJA_TOKEN: 'token-aceite',
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost'
    })
    const fontes = codigo(join(repo, stack.pastaCodigo), stack.extensoes).map((p) => [p.slice(repo.length + 1), readFileSync(p, 'utf8')])
    const falhas = await checar({ api: app.base, tn, ej, fontes })
    return { ok: falhas.length === 0, falhas }
  } catch (e) {
    return { ok: false, falhas: [e.message] }
  } finally {
    app?.parar()
    tn.srv.close()
    ej.srv.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tarefa, stack, repo] = process.argv.slice(2)
  aceiteHttp(tarefa, stack, resolve(repo)).then((r) => {
    console.log(JSON.stringify(r))
    process.exit(0)
  })
}
