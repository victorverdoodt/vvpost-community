import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'

// Os .mjs da bancada ficam fora dos projetos do tsc: importados pelo caminho, como nos outros testes da bancada.
const AGENTES = join(__dirname, '../bench/agentes')
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mod = Record<string, any>
const carregar = (f: string) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Mod>
const [orcamento, resumo, runner, realworld] = await Promise.all(['v2/orcamento.mjs', 'v2/resumir.mjs', 'v2.mjs', 'realworld/repos.mjs'].map(carregar))
const { ehInfra, gasto, podeRodar, pulada, registrar } = orcamento!
const { diferenca, intervalo, resumirCelula, resumirV2, rodadasDaCelula } = resumo!
const { celulasDaFase, comando } = runner!
const { comparar, normalizar, ROTAS } = realworld!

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
      if (['loja', 'reais', 'prolongado', 'escala'].includes(c.bancada)) expect(argv, c.id).toContain('--obk')
    }
  })

  it('as tarefas da matriz existem', () => {
    const loja = new Set(readdirSync(join(__dirname, '../bench/agentes/tarefas')).map((f: string) => f.replace(/\.md$/, '')))
    const reais = new Set(readdirSync(join(__dirname, '../bench/agentes/reais/microblog/tarefas')).map((f: string) => f.replace(/\.md$/, '')))
    for (const c of matriz.celulas) for (const t of c.tarefas ?? []) expect(c.bancada === 'reais' ? reais.has(t) : loja.has(t), `${c.id}: ${t}`).toBe(true)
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
