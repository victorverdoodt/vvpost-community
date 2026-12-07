import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'

// Os .mjs da bancada ficam fora dos projetos do tsc: importados pelo caminho, como nos outros testes da bancada.
const AGENTES = join(__dirname, '../bench/agentes')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mod = Record<string, any>
const carregar = (f: string) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Mod>
const [orcamento, resumo, runner, realworld, rwApi, rwCorrigir, rwStacks] = await Promise.all(['v2/orcamento.mjs', 'v2/resumir.mjs', 'v2.mjs', 'realworld/repos.mjs', 'realworld/api.mjs', 'realworld/corrigir.mjs', 'realworld/stacks.mjs'].map(carregar))
const { ehInfra, gasto, podeRodar, pulada, registrar } = orcamento!
const { diferenca, intervalo, resumirCelula, resumirV2, rodadasDaCelula } = resumo!
const { celulasDaFase, comando } = runner!
const { comparar, normalizar, ROTAS } = realworld!
const { ACEITES } = rwApi!
const { DESCRICAO } = rwCorrigir!
const { requisitosPoetry } = rwStacks!

// O runner do benchmark v2 sem modelo: o teto de custo, a falha de infraestrutura, a matriz, o resumo com intervalo e a
// régua da RealWorld. As rodadas de verdade rodam no PC (bench/agentes/v2.mjs).

const dirs: string[] = []
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'bench-v2-'))
  dirs.push(d)
  return d
}
const env = { ...process.env }
afterEach(() => {
  process.env.BENCH_CAIXA = env.BENCH_CAIXA
  process.env.BENCH_TETO_USD = env.BENCH_TETO_USD
  if (env.BENCH_CAIXA === undefined) delete process.env.BENCH_CAIXA
  if (env.BENCH_TETO_USD === undefined) delete process.env.BENCH_TETO_USD
})
const resultado = (o: object) => JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, total_cost_usd: 0.04, ...o })

describe('benchmark v2: teto e infraestrutura', () => {
  it('o livro-caixa soma o que as bancadas gastaram e para no teto', () => {
    const caixa = join(tmp(), 'caixa.jsonl')
    process.env.BENCH_CAIXA = caixa
    process.env.BENCH_TETO_USD = '0.10'
    expect(podeRodar()).toBe(true)
    registrar('a.vvpost.1', 0.06)
    registrar('b.baseline.1', 0.05, { infra: 'API Error' })
    expect(gasto(caixa)).toBeCloseTo(0.11)
    expect(podeRodar()).toBe(false)
    pulada('c.vvpost.1')
    expect(readFileSync(caixa, 'utf8')).toContain('"pulada":"teto"')
  })

  it('rodadas em paralelo reservam o custo médio antes de registrar, e não passam do teto', () => {
    const caixa = join(tmp(), 'caixa.jsonl')
    process.env.BENCH_CAIXA = caixa
    process.env.BENCH_TETO_USD = '1.00'
    registrar('a.1', 0.3)
    // Gasto 0,30; cada rodada aberta reserva 0,30: a 4ª já não cabe.
    expect(podeRodar()).toBe(true)
    expect(podeRodar()).toBe(true)
    expect(podeRodar()).toBe(true)
    expect(podeRodar()).toBe(false)
    registrar('b.1', 0.3)
    registrar('c.1', 0.3)
    registrar('d.1', 0.3)
    delete process.env.BENCH_CAIXA
    delete process.env.BENCH_TETO_USD
  })

  it('sem livro-caixa (bancada rodada sozinha), roda sempre', () => {
    delete process.env.BENCH_CAIXA
    delete process.env.BENCH_TETO_USD
    expect(podeRodar()).toBe(true)
    registrar('x', 1)
  })

  it('infra é a rodada que não chegou ao result ou que terminou num erro da API; resposta errada nunca é', () => {
    expect(ehInfra([], 'ECONNRESET', 1).infra).toBe(true)
    expect(ehInfra(['{"type":"system"}'], '', null).infra).toBe(true)
    expect(ehInfra([resultado({ is_error: true, subtype: 'error_during_execution', result: 'API Error: 529 Overloaded' })]).infra).toBe(true)
    expect(ehInfra([resultado({ result: 'Pronto, alterei o endpoint.' })]).infra).toBe(false)
    expect(ehInfra([resultado({ is_error: true, subtype: 'error_max_turns', result: '' })]).infra).toBe(false)
  })
})

describe('benchmark v2: matriz', () => {
  const matriz = JSON.parse(readFileSync(join(__dirname, '../bench/agentes/v2/matriz.json'), 'utf8'))

  it('cada fase escolhe as células e as rodadas; o Opus só o recorte', () => {
    expect(celulasDaFase(matriz, 'piloto').every((c: { rodadasDaFase: number }) => c.rodadasDaFase === 2)).toBe(true)
    const opus = celulasDaFase(matriz, 'opus').map((c: { id: string }) => c.id)
    expect(opus).toEqual(['A-loja', 'B-loja', 'C-loja', 'E-menor'])
    expect(celulasDaFase(matriz, 'cheia').find((c: { id: string }) => c.id === 'C-loja').rodadasDaFase).toBe(4)
    expect(() => celulasDaFase(matriz, 'outra')).toThrow(/fase desconhecida/)
  })

  it('o braço do VVPost roda em .obk nas bancadas com projeto do VVPost', () => {
    for (const c of celulasDaFase(matriz, 'smoke')) {
      const argv = comando(c, { modelo: 'claude-haiku-5-5', saida: '/tmp/x', paralelo: 4 })
      expect(argv).toContain('claude-haiku-5-5')
      if (['loja', 'reais', 'prolongado', 'escala', 'realworld'].includes(c.bancada)) expect(argv, c.id).toContain('--obk')
    }
  })

  it('as tarefas da matriz existem', () => {
    const loja = new Set(readdirSync(join(__dirname, '../bench/agentes/tarefas')).map((f: string) => f.replace(/\.md$/, '')))
    const reais = new Set(readdirSync(join(__dirname, '../bench/agentes/reais/microblog/tarefas')).map((f: string) => f.replace(/\.md$/, '')))
    const rw = new Set(readdirSync(join(__dirname, '../bench/agentes/realworld/tarefas')).map((f: string) => f.replace(/\.md$/, '')))
    const de = (b: string) => (b === 'reais' ? reais : b === 'realworld' ? rw : loja)
    for (const c of matriz.celulas) for (const t of c.tarefas ?? []) expect(de(c.bancada).has(t), `${c.id}: ${t}`).toBe(true)
  })
})

describe('benchmark v2: resumo', () => {
  it('intervalo por bootstrap com semente: o mesmo resumo dos mesmos dados', () => {
    const xs = [0.03, 0.05, 0.04, 0.06, 0.05]
    const a = intervalo(xs)
    expect(a.media).toBeCloseTo(0.046)
    expect(a.ic[0]).toBeLessThanOrEqual(a.media)
    expect(a.ic[1]).toBeGreaterThanOrEqual(a.media)
    expect(intervalo(xs)).toEqual(a)
  })

  it('diferença cujo intervalo inclui o zero é empate', () => {
    expect(diferenca([1, 1, 1, 1], [2, 2, 2, 2])).toMatchObject({ diferenca: 1, empate: false })
    expect(diferenca([0, 1, 0, 1], [1, 0, 1, 0])!.empate).toBe(true)
  })

  it('lê as bancadas na forma comum e compara os braços; a variante extra compara com a célula de referência', () => {
    const d = tmp()
    const linha = (variante: string, n: number, ok: boolean, custo: number) => JSON.stringify({ rodada: `t.${variante}.${n}`, tarefa: 't', variante, n, custoUsd: custo, passos: 5, requisicoes: 4, turnos: 3, duracaoMs: 1000, tokens: { total: 100 }, qualidade: { ok, credencialExposta: false } })
    writeFileSync(join(d, 'rodadas.jsonl'), [linha('baseline', 1, false, 0.08), linha('baseline', 2, true, 0.1), linha('vvpost', 1, true, 0.04), linha('vvpost', 2, true, 0.05)].join('\n') + '\n')
    writeFileSync(join(d, 'gitea__ler__ob__1.json'), JSON.stringify({ repo: 'gitea', tarefa: 'ler', formato: 'ob', n: 1, correcao: { ok: true }, metricas: { custoUsd: 0.02, tokens: { total: 50 } }, duracaoMs: 2000 }))
    const rs = rodadasDaCelula(d, { id: 'A-loja', familia: 'A' })
    expect(rs.map((r: { braco: string }) => r.braco).sort()).toEqual(['com', 'com', 'com', 'sem', 'sem'])
    const c = resumirCelula(rs.filter((r: { tarefa: string }) => r.tarefa === 't'))
    expect(c.bracos.sem.acerto.media).toBe(0.5)
    expect(c.bracos.com.custoUsd.media).toBeCloseTo(0.045)
    expect(c.comparacoes[0]).toMatchObject({ de: 'sem', para: 'com' })
    const validador = resumirCelula([{ ...rs[0], braco: 'validador', ok: true }], rs)
    expect(validador.comparacoes.map((k: { de: string; para: string }) => `${k.de}>${k.para}`)).toEqual(['sem>validador', 'validador>com'])
  })

  it('backends grandes com o MCP: o braço mcp é o com o VVPost, e o .obk só como arquivo fica à parte', () => {
    const d = tmp()
    const grava = (formato: string, ok: boolean) => writeFileSync(join(d, `gitea__ler__${formato}__1.json`), JSON.stringify({ repo: 'gitea', tarefa: 'ler', formato, n: 1, correcao: { ok }, metricas: { custoUsd: 0.02, tokens: { total: 50 } }, duracaoMs: 2000 }))
    grava('json', false)
    grava('ob', true)
    grava('mcp', true)
    const rs = rodadasDaCelula(d, { id: 'E-grandes', familia: 'E' })
    expect(Object.fromEntries(rs.map((r: { rodada: string; braco: string }) => [r.rodada.split('__')[2], r.braco]))).toEqual({ json: 'sem', ob: 'ob', mcp: 'com' })
    expect(resumirCelula(rs).comparacoes.map((k: { de: string; para: string }) => `${k.de}>${k.para}`)).toEqual(['sem>com'])
  })

  it('resumirV2 junta as fases da pasta, o custo do livro-caixa e as rodadas de infra refeitas', () => {
    const d = tmp()
    mkdirSync(join(d, 'piloto/C-loja/rodadas/consultar-api.vvpost.1.infra1'), { recursive: true })
    writeFileSync(join(d, 'piloto/C-loja/rodadas.jsonl'), JSON.stringify({ rodada: 'consultar-api.vvpost.1', tarefa: 'consultar-api', variante: 'vvpost', n: 1, custoUsd: 0.03, qualidade: { ok: true } }) + '\n')
    writeFileSync(join(d, 'caixa.jsonl'), [JSON.stringify({ rodada: 'a', custoUsd: 0.03 }), JSON.stringify({ rodada: 'b', custoUsd: 0.01, infra: 'x' }), JSON.stringify({ rodada: 'c', custoUsd: 0, pulada: 'teto' })].join('\n') + '\n')
    const r = resumirV2(d)
    expect(r.custoTotalUsd).toBeCloseTo(0.04)
    expect(r.custoInfraUsd).toBeCloseTo(0.01)
    expect(r.puladasPeloTeto).toEqual(['c'])
    expect(r.fases[0].celulas[0]).toMatchObject({ id: 'C-loja', familia: 'C', infraRefeitas: 1 })
    expect(readFileSync(join(d, 'resumo.md'), 'utf8')).toContain('## Fase piloto')
  })
})

describe('RealWorld: a régua das rotas', () => {
  it('normaliza o parâmetro de caminho de cada framework', () => {
    expect(normalizar('get /api/articles/:slug/comments/<int:id>/')).toBe('GET /api/articles/{}/comments/{}')
    expect(normalizar('DELETE /api/profiles/{username}/follow')).toBe('DELETE /api/profiles/{}/follow')
  })

  it('acerto, falta e falso positivo contra as 19 rotas; o prefixo da configuração entra na frente', () => {
    expect(ROTAS).toHaveLength(19)
    const r = comparar(['GET /articles', 'POST /users/login', 'GET /api/tags', 'GET /'], '/api')
    expect(r.acertos).toEqual(['POST /api/users/login', 'GET /api/articles', 'GET /api/tags'])
    expect(r.faltas).toHaveLength(16)
    expect(r.falsosPositivos).toEqual(['GET /api'])
  })
})

// Uma API RealWorld mínima na memória, para conferir os aceites ocultos sem subir uma stack: com `busca` e `stats`
// ligados, ela faz as duas tarefas; desligados, é o código original.
function conduit({ busca, stats }: { busca: boolean; stats: boolean }) {
  const usuarios = new Map<string, string>()
  const artigos: { slug: string; title: string; description: string; body: string; autor: string; favs: Set<string> }[] = []
  const servidor = createServer(async (req, res) => {
    let corpo = ''
    for await (const c of req) corpo += c
    const url = new URL(req.url!, 'http://x')
    const quem = [...usuarios].find(([, t]) => req.headers.authorization === `Token ${t}`)?.[0]
    const json = (s: number, o: unknown) => {
      res.writeHead(s, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(o))
    }
    const p = url.pathname
    let m: RegExpMatchArray | null
    if (req.method === 'POST' && p === '/api/users') {
      const u = JSON.parse(corpo).user.username
      usuarios.set(u, `t-${u}`)
      return json(201, { user: { username: u, token: `t-${u}` } })
    }
    if (req.method === 'POST' && p === '/api/articles') {
      const a = JSON.parse(corpo).article
      const slug = `${a.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      artigos.push({ slug, title: a.title, description: a.description, body: a.body, autor: quem!, favs: new Set() })
      return json(201, { article: { slug } })
    }
    if (req.method === 'POST' && (m = p.match(/^\/api\/articles\/([^/]+)\/favorite$/))) {
      artigos.find((a) => a.slug === m![1])!.favs.add(quem!)
      return json(200, { article: { slug: m[1] } })
    }
    if (req.method === 'GET' && p === '/api/articles') {
      const q = busca ? url.searchParams.get('search')?.toLowerCase() : undefined
      const autor = url.searchParams.get('author')
      const lista = artigos.filter((a) => (!autor || a.autor === autor) && (!q || [a.title, a.description, a.body].some((c) => c.toLowerCase().includes(q))))
      const off = Number(url.searchParams.get('offset') ?? 0)
      const lim = Number(url.searchParams.get('limit') ?? 20)
      return json(200, { articles: lista.slice(off, off + lim).map((a) => ({ slug: a.slug })), articlesCount: lista.length })
    }
    if (stats && req.method === 'GET' && (m = p.match(/^\/api\/profiles\/([^/]+)\/stats$/))) {
      if (!usuarios.has(m[1]!)) return json(404, { errors: { profile: ['not found'] } })
      const deles = artigos.filter((a) => a.autor === m![1])
      return json(200, { stats: { articlesCount: deles.length, favoritesReceived: deles.reduce((n, a) => n + a.favs.size, 0) } })
    }
    json(404, {})
  })
  return new Promise<{ url: string; fechar: () => void }>((ok) => servidor.listen(0, '127.0.0.1', () => ok({ url: `http://127.0.0.1:${(servidor.address() as { port: number }).port}`, fechar: () => servidor.close() })))
}

describe('RealWorld: os aceites ocultos e a descrição', () => {
  it('o aceite passa no código que faz a tarefa e falha no original', async () => {
    const feito = await conduit({ busca: true, stats: true })
    const original = await conduit({ busca: false, stats: false })
    try {
      expect(await ACEITES['rw-busca'](feito.url)).toEqual({ ok: true, falhas: [] })
      expect(await ACEITES['rw-stats'](feito.url)).toEqual({ ok: true, falhas: [] })
      expect((await ACEITES['rw-busca'](original.url)).ok).toBe(false)
      expect((await ACEITES['rw-stats'](original.url)).falhas[0]).toMatch(/HTTP 404/)
    } finally {
      feito.fechar()
      original.fechar()
    }
  })

  it('a descrição: o parâmetro e o endpoint no docs/openapi.yml do baseline e no catálogo do VVPost', () => {
    const repo = tmp()
    mkdirSync(join(repo, 'docs'))
    writeFileSync(join(repo, 'docs/openapi.yml'), 'paths:\n  /articles:\n    get:\n      parameters:\n        - $ref: "#/components/parameters/Busca"\n  /profiles/{username}/stats:\n    get: {}\ncomponents:\n  parameters:\n    Busca: { name: search, in: query }\n')
    expect(DESCRICAO['rw-busca']('baseline', repo)).toEqual([])
    expect(DESCRICAO['rw-stats']('baseline', repo)).toEqual([])
    writeFileSync(join(repo, 'docs/openapi.yml'), 'paths:\n  /articles:\n    get:\n      parameters: [{ name: tag, in: query }]\n')
    expect(DESCRICAO['rw-busca']('baseline', repo)).toEqual(['GET /articles sem o parâmetro search na descrição'])
    expect(DESCRICAO['rw-stats']('baseline', repo)).toEqual(['GET /profiles/{username}/stats ausente da descrição'])
    const flows = join(repo, 'vvpost/flows/c')
    mkdirSync(flows, { recursive: true })
    const fluxo = (id: string, request: object) => writeFileSync(join(flows, `${id}.flow.vvpost.json`), JSON.stringify({ id, nodes: [{ id: 'request', type: 'request', request }] }))
    fluxo('lista', { method: 'GET', url: '/articles', queryParams: [{ name: 'tag' }] })
    expect(DESCRICAO['rw-busca']('vvpost', repo)).toEqual(['GET /articles sem o parâmetro search no catálogo'])
    expect(DESCRICAO['rw-stats']('vvpost', repo)).toEqual(['GET /profiles/{username}/stats ausente do catálogo'])
    fluxo('lista', { method: 'GET', url: '/articles', queryParams: [{ name: 'tag' }, { name: 'search' }] })
    fluxo('stats', { method: 'GET', url: '{{CONDUIT_URL}}/profiles/{{username}}/stats' })
    expect(DESCRICAO['rw-busca']('vvpost', repo)).toEqual([])
    expect(DESCRICAO['rw-stats']('vvpost', repo)).toEqual([])
  })

  it('o FastAPI instala os pacotes main do poetry.lock, nas versões fixadas', () => {
    const lock = '[[package]]\nname = "fastapi"\nversion = "0.79.1"\ncategory = "main"\n\n[[package]]\nname = "pytest"\nversion = "7.1.2"\ncategory = "dev"\n'
    expect(requisitosPoetry(lock)).toEqual(['fastapi==0.79.1'])
  })

  it('o FastAPI instala também os pacotes de teste pedidos e as dependências deles, nas versões do lock', () => {
    const pkg = (nome: string, versao: string, cat: string, deps = '') => `[[package]]\nname = "${nome}"\nversion = "${versao}"\ncategory = "${cat}"\n${deps ? `\n[package.dependencies]\n${deps}\n` : ''}\n`
    const lock =
      pkg('fastapi', '0.79.1', 'main') +
      pkg('pytest', '7.1.2', 'dev', 'attrs = ">=19.2.0"\ncolorama = {version = "*", markers = "sys_platform == \\"win32\\""}') +
      pkg('attrs', '21.4.0', 'dev') +
      pkg('colorama', '0.4.4', 'dev') +
      pkg('pytest-env', '0.6.2', 'dev', 'pytest = ">=2.6.0"') +
      pkg('flake8', '4.0.1', 'dev')
    expect(requisitosPoetry(lock, ['pytest_env'])).toEqual(['fastapi==0.79.1', 'pytest==7.1.2', 'attrs==21.4.0', 'colorama==0.4.4', 'pytest-env==0.6.2'])
  })

  it('o pytest do agente no FastAPI roda com 2 workers, não com um por CPU (o Postgres compartilhado esgotava)', () => {
    expect(rwStacks!.ambienteAgenteFastapi({ urlBanco: 'postgresql://u@h/db' })).toEqual({ DATABASE_URL: 'postgresql://u@h/db', PYTEST_ADDOPTS: '--numprocesses=2' })
  })

  it('regressão fastapi.rw-busca.vvpost.1 (limpa3): a segunda subida do aceite constrói (migra) o banco novo antes de subir', async () => {
    const passos: string[] = []
    const ctx = { nomeBanco: 'novo' }
    const fakes = {
      contexto: async () => (passos.push('contexto'), ctx),
      construir: (_s: string, _r: string, c: object) => (passos.push(`construir:${c === ctx}`), { ok: true }),
      subir: async (_s: string, _r: string, c: object) => (passos.push(`subir:${c === ctx}`), { pronto: true })
    }
    expect(await rwCorrigir!.subirDeNovo('fastapi', '/repo', '/base', '/cache', '/log', fakes)).toEqual({ pronto: true })
    expect(passos).toEqual(['contexto', 'construir:true', 'subir:true'])
    const quebra = { ...fakes, construir: () => ({ ok: false, erro: 'alembic: sem conexão' }) }
    const r = await rwCorrigir!.subirDeNovo('fastapi', '/repo', '/base', '/cache', '/log', quebra)
    expect(r.pronto).toBe(false)
    expect(r.erro).toContain('alembic: sem conexão')
  })

  it('regressão fastapi rw-consultar (limpa3): o ECONNRESET da conexão reaproveitada repete uma vez; outro erro sobe', async () => {
    const reset = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
    let n = 0
    expect(await rwApi!.comReenvio(async () => (n++ ? 'ok' : Promise.reject(reset)))).toBe('ok')
    expect(n).toBe(2)
    const recusada = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    await expect(rwApi!.comReenvio(async () => Promise.reject(recusada))).rejects.toBe(recusada)
    await expect(rwApi!.comReenvio(async () => Promise.reject(reset))).rejects.toBe(reset)
    expect(rwStacks!.DEFINICOES.fastapi.servir('/d', { venv: '/v', porta: 1, env: {}, segredo: 'x' }).args).toContain('--timeout-keep-alive')
  })
})

describe('RealWorld: as ferramentas do ambiente', () => {
  it('lê a versão do hurl e do Java pelo que os executáveis respondem, e o que não roda dá null', async () => {
    if (process.platform === 'win32') return
    const { versaoHurl, versaoJava } = await carregar('realworld/ambiente.mjs')
    const dir = mkdtempSync(join(tmpdir(), 'rw-amb-'))
    try {
      const script = (nome: string, texto: string) => {
        writeFileSync(join(dir, nome), `#!/bin/sh\necho '${texto}' 1>&2\n`, { mode: 0o755 })
        return join(dir, nome)
      }
      expect(versaoHurl(script('h8', 'hurl 8.0.0 (x86_64-unknown-linux-gnu) libcurl/8.4.0'))).toBe(8)
      expect(versaoHurl(script('h7', 'hurl 7.1.0 (x86_64-unknown-linux-gnu)'))).toBe(7)
      expect(versaoHurl(join(dir, 'nao-existe'))).toBeNull()
      mkdirSync(join(dir, 'jdk17/bin'), { recursive: true })
      writeFileSync(join(dir, 'jdk17/bin/java'), `#!/bin/sh\necho 'openjdk version "17.0.9" 2023-10-17' 1>&2\n`, { mode: 0o755 })
      mkdirSync(join(dir, 'jdk8/bin'), { recursive: true })
      writeFileSync(join(dir, 'jdk8/bin/java'), `#!/bin/sh\necho 'java version "1.8.0_391"' 1>&2\n`, { mode: 0o755 })
      expect(versaoJava(join(dir, 'jdk17'))).toBe(17)
      expect(versaoJava(join(dir, 'jdk8'))).toBe(8)
      expect(versaoJava(join(dir, 'sem-jdk'))).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('RealWorld: a cópia do agente', () => {
  it('no aspnet, o NuGet.Config limpo fica na pasta acima da cópia, fora do git (NU1301 no dotnet test)', async () => {
    const { preparar } = await carregar('realworld/rodar.mjs')
    const tmp = mkdtempSync(join(tmpdir(), 'rw-nuget-'))
    try {
      const src = join(tmp, 'src')
      mkdirSync(src)
      writeFileSync(join(src, 'README.md'), 'x\n')
      const spec = join(tmp, 'openapi.yml')
      writeFileSync(spec, 'openapi: 3.0.0\n')
      const destino = join(tmp, 'run', 'conduit')
      preparar({ def: { id: 'aspnet', linguagem: 'C#' }, src }, null, { spec }, 'baseline', destino)
      const cfg = readFileSync(join(tmp, 'run', 'NuGet.Config'), 'utf8')
      expect(cfg).toContain('<clear />')
      expect(cfg).toContain('api.nuget.org')
      expect(readdirSync(destino)).not.toContain('NuGet.Config')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('o build/ com projeto dentro vai para a cópia e entra no git; o build/ de saída não (build.csproj do Conduit.slnx)', async () => {
    const { preparar } = await carregar('realworld/rodar.mjs')
    const tmp = mkdtempSync(join(tmpdir(), 'rw-build-'))
    try {
      const spec = join(tmp, 'openapi.yml')
      writeFileSync(spec, 'openapi: 3.0.0\n')
      const montar = (nome: string, arquivo: string) => {
        const src = join(tmp, nome)
        mkdirSync(join(src, 'build'), { recursive: true })
        writeFileSync(join(src, 'build', arquivo), 'x\n')
        const destino = join(tmp, `${nome}-run`, 'conduit')
        preparar({ def: { id: nome, linguagem: 'x' }, src }, null, { spec }, 'baseline', destino)
        return destino
      }
      const aspnet = montar('aspnet', 'build.csproj')
      expect(readdirSync(join(aspnet, 'build'))).toContain('build.csproj')
      expect(readFileSync(join(aspnet, '.gitignore'), 'utf8').split('\n')).not.toContain('build/')
      const spring = montar('spring', 'app.jar')
      expect(readdirSync(spring)).not.toContain('build')
      expect(readFileSync(join(spring, '.gitignore'), 'utf8').split('\n')).toContain('build/')
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
