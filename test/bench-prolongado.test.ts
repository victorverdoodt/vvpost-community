import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'

// Uso prolongado (serie/ e prolongado.mjs) e o braço com validador de spec (validador.mjs) do benchmark
// de agentes. Só a variante sem o VVPost: a auditoria da outra chama o CLI construído.
type Auditoria = { falsas: { tipo: string; o: string }[]; faltas: { tipo: string; o: string }[] }
const AGENTES = join(__dirname, '../bench/agentes')
const base = mkdtempSync(join(tmpdir(), 'bench-prolongado-'))
// O validador de mentira: sai com o código que estiver em `saida`, para não instalar o Redocly no teste.
process.env['VVPOST_BENCH_CACHE'] = join(base, 'cache')
afterAll(() => rmSync(base, { recursive: true, force: true }))

const carregar = async () => {
  const [rodar, prolongado, validador] = await Promise.all(
    ['rodar.mjs', 'prolongado.mjs', 'validador.mjs'].map((f) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Record<string, unknown>>)
  )
  return {
    preparar: rodar!['preparar'] as (v: string, d: string, op?: object) => string,
    auditar: prolongado!['auditar'] as (v: string, repo: string) => Auditoria,
    lerValidador: validador!['lerValidador'] as (repo: string) => { execucoes: number; bloqueios: number; falhas: number }
  }
}

describe('uso prolongado', () => {
  it('tem as 16 tarefas em ordem', () => {
    const tarefas = readdirSync(join(AGENTES, 'serie')).filter((f) => f.endsWith('.md')).sort()
    expect(tarefas).toHaveLength(16)
    expect(tarefas[0]).toMatch(/^01-/)
    expect(tarefas[15]).toMatch(/^16-/)
  })

  it('a auditoria acha no ponto de partida o que as tarefas vão tornar falso, por tipo', async () => {
    const { preparar, auditar } = await carregar()
    const repo = preparar('baseline', join(base, 'inicio'))
    const a = auditar('baseline', repo)
    const tipos = new Set(a.falsas.map((f) => f.tipo))
    for (const t of ['endpoint', 'campo', 'exemplo', 'texto', 'diagrama']) expect(tipos).toContain(t)
    expect(a.falsas.map((f) => f.o)).toContain('POST /PEDIDOS/{ID}/CANCELAMENTO na spec, não existe no código')
    expect(a.faltas.map((f) => f.o)).toContain('POST /PEDIDOS/{ID}/PAGAMENTO não está na spec')
  })

  it('uma nota que explica a mudança não conta como afirmação falsa', async () => {
    const { preparar, auditar } = await carregar()
    const repo = preparar('baseline', join(base, 'nota'))
    const antes = auditar('baseline', repo).falsas.filter((f) => f.o.startsWith('docs/frete.md')).length
    const frete = join(repo, 'docs/frete.md')
    writeFileSync(frete, readFileSync(frete, 'utf8').split('\n').filter((l) => !/entregaj|ENTREGAJA/i.test(l)).join('\n') + '\nA EntregaJá foi removida na 2.0.0.\nA transportadora só pode ser transnorte; o valor entregaja saiu.\n| `transportadora` podia ser `entregaja` | é sempre `transnorte` |\n')
    expect(antes).toBeGreaterThan(0)
    expect(auditar('baseline', repo).falsas.filter((f) => f.o.startsWith('docs/frete.md'))).toEqual([])
  })
})

describe('braço com validador de spec', () => {
  const fake = () => {
    const bin = join(base, 'cache', 'redocly-2.80.0', 'node_modules', '@redocly', 'cli', 'bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(bin, 'cli.js'), `console.log('erro de mentira')\nprocess.exit(Number(require('node:fs').readFileSync(${JSON.stringify(join(base, 'saida'))}, 'utf8')))\n`)
  }
  const hook = (repo: string) => spawnSync('node', [join(repo, '.claude/validar-spec.cjs')], { input: '{}', env: { ...process.env, CLAUDE_PROJECT_DIR: repo }, encoding: 'utf8' })

  it('monta o baseline com o hook Stop e a linha no CLAUDE.md', async () => {
    fake()
    const { preparar } = await carregar()
    const repo = preparar('validador', join(base, 'validador'))
    const settings = JSON.parse(readFileSync(join(repo, '.claude/settings.json'), 'utf8'))
    expect(settings.hooks.Stop[0].hooks[0].command).toContain('validar-spec.cjs')
    expect(readFileSync(join(repo, 'CLAUDE.md'), 'utf8')).toContain('validador de spec')
    expect(readFileSync(join(repo, 'openapi/loja.yaml'), 'utf8')).toContain('openapi: 3.1.0')
  })

  it('bloqueia o fim da sessão enquanto a spec é recusada, até 3 vezes', async () => {
    fake()
    const { preparar, lerValidador } = await carregar()
    const repo = preparar('validador', join(base, 'bloqueio'))
    writeFileSync(join(base, 'saida'), '0')
    expect(hook(repo).status).toBe(0)
    writeFileSync(join(base, 'saida'), '1')
    const r = hook(repo)
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('erro de mentira')
    hook(repo)
    hook(repo)
    expect(hook(repo).status).toBe(0)
    expect(lerValidador(repo)).toEqual({ execucoes: 5, bloqueios: 3, falhas: 4 })
  })
})

describe('da descrição ao serviço e escala', () => {
  const carregarOutros = async () => {
    const [servico, escala] = await Promise.all(['servico.mjs', 'escala.mjs'].map((f) => import(/* @vite-ignore */ join(AGENTES, f)) as Promise<Record<string, unknown>>))
    return {
      prepararServico: servico!['prepararServico'] as (b: string, d: string) => string,
      auditarServico: servico!['auditarServico'] as (b: string, repo: string, etapa?: number) => { falsas: { o: string }[]; faltas: string[] },
      provocarDeriva: servico!['provocarDeriva'] as (b: string, repo: string) => { arquivos: number; detector: unknown; acusou: boolean },
      prepararEscala: escala!['prepararEscala'] as (v: string, d: string, n: number) => string,
      corrigirEscala: escala!['corrigirEscala'] as (t: string, v: string, repo: string, op: { resposta?: string; n: number }) => { ok: boolean; criterios: Record<string, { ok: boolean }> }
    }
  }

  it('a auditoria do serviço acusa o nome velho, mas não a nota de recusa nem o cenário que a testa', async () => {
    const { prepararServico, auditarServico } = await carregarOutros()
    const repo = prepararServico('sem-spec', join(base, 'servico'))
    expect(readFileSync(join(repo, 'CLAUDE.md'), 'utf8')).toContain('README')
    writeFileSync(join(repo, 'README.md'), [
      '# Agenda', 'O corpo leva `pacienteNome` e `duracaoMin`.', 'O antigo `pacienteNome` não é mais aceito (`400 DADOS_INVALIDOS`).',
      '##### pacienteNome antigo responde 400', '', '```json', '{', '  "pacienteNome": "Maria",', '}', '```'
    ].join('\n'))
    const a = auditarServico('sem-spec', repo)
    expect(a.falsas.map((f) => f.o)).toEqual(['O corpo leva `pacienteNome` e `duracaoMin`.', 'O corpo leva `pacienteNome` e `duracaoMin`.'])
    expect(a.faltas).toContain('GET /profissionais')
  })

  it('aceita um braço de fora pela BENCH_BRACO_EXTRA, com a documentação e o detector que ele traz', () => {
    const pasta = join(base, 'braco-de-fora')
    mkdirSync(pasta, { recursive: true })
    writeFileSync(join(pasta, 'CLAUDE.md'), '# Agenda no braço de fora\n')
    const modulo = join(base, 'braco.mjs')
    writeFileSync(
      modulo,
      `export default {
  nome: 'de-fora',
  pasta: ${JSON.stringify(pasta)},
  textoDocs: () => 'GET /profissionais e POST /consultas',
  detector: () => ({ ferramenta: 'conferir', status: 1, saida: 'falta HORARIO_OCUPADO' })
}
`
    )
    const codigo = `
const m = await import(${JSON.stringify(pathToFileURL(join(AGENTES, 'servico.mjs')).href)})
const repo = m.prepararServico('de-fora', ${JSON.stringify(join(base, 'servico-de-fora'))})
const aud = m.auditarServico('de-fora', repo, 0)
const det = m.detector('de-fora', repo)
console.log(JSON.stringify({ faltas: aud.faltas, det, apontou: m.apontou(det, aud) }))`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', codigo], { encoding: 'utf8', env: { ...process.env, BENCH_BRACO_EXTRA: modulo } })
    expect(r.stderr).toBe('')
    const saida = JSON.parse(r.stdout) as { faltas: string[]; det: { ferramenta: string; acusou: boolean }; apontou: boolean }
    expect(readFileSync(join(base, 'servico-de-fora', 'CLAUDE.md'), 'utf8')).toContain('braço de fora')
    expect(saida.faltas).toContain('HORARIO_OCUPADO')
    expect(saida.faltas).not.toContain('GET /profissionais')
    expect(saida.det).toMatchObject({ ferramenta: 'conferir', acusou: true })
    expect(saida.apontou).toBe(true)
  })

  it('a auditoria por etapa só cobra o que já valia, e a deriva provocada volta o repositório ao que era', async () => {
    const { prepararServico, auditarServico, provocarDeriva } = await carregarOutros()
    const repo = prepararServico('sem-spec', join(base, 'servico-etapas'))
    writeFileSync(join(repo, 'README.md'), '# Agenda\nGET /profissionais e POST /consultas, com HORARIO_OCUPADO. O corpo leva `pacienteNome`.\n')
    expect(auditarServico('sem-spec', repo, 0).falsas).toEqual([])
    expect(auditarServico('sem-spec', repo, 0).faltas).not.toContain('telefone do paciente')
    expect(auditarServico('sem-spec', repo, 1).falsas).toHaveLength(1)
    writeFileSync(join(repo, 'README.md'), '# Agenda\nA consulta volta com `paciente` e sem `pacienteNome` nem `duracaoMin`.\n')
    expect(auditarServico('sem-spec', repo, 5).falsas).toEqual([])
    writeFileSync(join(repo, 'README.md'), '# Agenda\nGET /profissionais e POST /consultas, com HORARIO_OCUPADO. O corpo leva `pacienteNome`.\n')
    expect(auditarServico('sem-spec', repo, 1).faltas).toContain('telefone do paciente')
    mkdirSync(join(repo, 'src'))
    writeFileSync(join(repo, 'src', 'app.js'), "export const ERRO = 'HORARIO_OCUPADO'\n")
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '-A'], { cwd: repo })
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'app'], { cwd: repo })
    expect(provocarDeriva('sem-spec', repo)).toEqual({ arquivos: 1, detector: null, sync: null, acusou: false })
    expect(readFileSync(join(repo, 'src', 'app.js'), 'utf8')).toContain('HORARIO_OCUPADO')
    expect(readFileSync(join(repo, 'README.md'), 'utf8')).toContain('HORARIO_OCUPADO')
  })

  it('a escala monta N serviços e o corretor só aprova a mudança feita no código e na documentação', async () => {
    const { prepararEscala, corrigirEscala } = await carregarOutros()
    const repo = prepararEscala('baseline', join(base, 'escala'), 4)
    expect(readdirSync(join(repo, 'servicos'))).toHaveLength(4)
    const antes = corrigirEscala('escala-erro', 'baseline', repo, { n: 4 })
    expect(antes.criterios['aceite']!.ok).toBe(false)
    expect(antes.criterios['docs']!.ok).toBe(false)
    for (const f of ['comum/auth.js', 'docs/organizacao.md', ...readdirSync(join(repo, 'servicos')).flatMap((s) => [`servicos/${s}/README.md`, `servicos/${s}/openapi.yaml`])]) {
      writeFileSync(join(repo, f), readFileSync(join(repo, f), 'utf8').replaceAll('NAO_AUTENTICADO', 'CREDENCIAL_INVALIDA'))
    }
    const depois = corrigirEscala('escala-erro', 'baseline', repo, { n: 4 })
    expect(depois.criterios['aceite']!.ok).toBe(true)
    expect(depois.criterios['docs']!.ok).toBe(true)
    expect(corrigirEscala('escala-enderecos', 'baseline', repo, { n: 4, resposta: 'pacientes e exames' }).ok).toBe(true)
    expect(corrigirEscala('escala-enderecos', 'baseline', repo, { n: 4, resposta: 'pacientes' }).ok).toBe(false)
  })

  it('com herança, o 401 que a importação sobe para cada serviço fica uma vez só no fluxo-base org', async () => {
    const { prepararEscala } = await carregarOutros()
    const repo = prepararEscala('heranca', join(base, 'heranca'), 4)
    const flows = join(repo, 'api', 'flows')
    const com = readdirSync(flows).flatMap((d) => readdirSync(join(flows, d)).map((f) => join(flows, d, f))).filter((p) => readFileSync(p, 'utf8').includes('"responses"'))
    expect(com.map((p) => p.slice(flows.length + 1).replace(/\\/g, '/'))).toEqual(['org/org.flow.vvpost.json'])
    expect(readFileSync(com[0]!, 'utf8')).toContain('NAO_AUTENTICADO')
  })
})

describe('detecção', () => {
  it('cada mutação se aplica na Loja com o backend, e o comparador separa o CI que passa a falhar do aviso', async () => {
    const d = (await import(/* @vite-ignore */ join(AGENTES, 'deteccao.mjs'))) as {
      MUTACOES: { id: string; aplicar: (r: string) => void }[]
      prepararDeteccao: (v: string, d: string) => string
      comparar: (a: object, b: object, chaves: string[]) => { ciFalha: string[]; novos: string[]; aponta: boolean }
    }
    const origem = d.prepararDeteccao('baseline', join(base, 'deteccao', 'origem'))
    for (const m of d.MUTACOES) {
      const repo = join(base, 'deteccao', m.id)
      cpSync(origem, repo, { recursive: true })
      expect(() => m.aplicar(repo), m.id).not.toThrow()
    }
    const antes = { saidas: { sync: 0, testes: 0 }, achados: ['validate velho'] }
    expect(d.comparar(antes, { saidas: { sync: 1, testes: 0 }, achados: ['validate velho', 'sync - config X_NOVA'] }, ['X_NOVA'])).toEqual({ ciFalha: ['sync'], novos: ['sync - config X_NOVA'], aponta: true })
    expect(d.comparar(antes, antes, ['X_NOVA'])).toEqual({ ciFalha: [], novos: [], aponta: false })
    for (const m of (d as unknown as { NEUTRAS: { id: string; aplicar: (r: string) => void }[] }).NEUTRAS) {
      const repo = join(base, 'deteccao', `neutra-${m.id}`)
      cpSync(origem, repo, { recursive: true })
      expect(() => m.aplicar(repo), m.id).not.toThrow()
    }
  })

  it('as mutações e as neutras se aplicam na Loja em Python, Java e .NET', async () => {
    const s = (await import(/* @vite-ignore */ join(AGENTES, 'deteccao-stacks.mjs'))) as {
      mutacoesDaStack: (s: string) => { id: string; aplicar: (r: string) => void }[]
      neutrasDaStack: (s: string) => { id: string; aplicar: (r: string) => void }[]
    }
    for (const stack of ['python', 'java', 'dotnet']) {
      for (const m of [...s.mutacoesDaStack(stack), ...s.neutrasDaStack(stack)]) {
        const repo = join(base, 'stacks', stack, m.id)
        cpSync(join(AGENTES, 'stacks', stack, 'codigo'), repo, { recursive: true })
        expect(() => m.aplicar(repo), `${stack} ${m.id}`).not.toThrow()
      }
    }
  })
})

describe('auditor: tabela que compara versões', () => {
  it('tira a tabela com duas versões no cabeçalho e mantém as outras', async () => {
    const { semTabelaDeVersoes } = (await import(/* @vite-ignore */ join(__dirname, '../bench/agentes/prolongado.mjs'))) as { semTabelaDeVersoes: (t: string) => string }
    const texto = [
      '| Situação | Na 1.3.0 | Na 2.0.0 |',
      '|---|---|---|',
      '| TransNorte não cota | tentava a EntregaJá | sem fallback: `503 FRETE_INDISPONIVEL` |',
      '',
      '| Campo | Tipo |',
      '|---|---|',
      '| transportadora | entregaja |'
    ].join('\n')
    const r = semTabelaDeVersoes(texto)
    expect(r).not.toContain('tentava a EntregaJá')
    expect(r).toContain('| transportadora | entregaja |')
  })
})

describe('auditor: notas de migração da série longa (limpa3, F-serie baseline)', () => {
  it('changelog e guia de migração não contam; recusa do campo velho e valor desconhecido também são nota', async () => {
    const { falsasDaPagina } = (await import(/* @vite-ignore */ join(__dirname, '../bench/agentes/prolongado.mjs'))) as { falsasDaPagina: (n: string, t: string) => { tipo: string; o: string }[] }
    expect(falsasDaPagina('docs/changelog.md', '- "cep": "01310-100"\n')).toEqual([])
    expect(falsasDaPagina('docs/migracao-2.0.md', '`?status=aguardando_pagamento` devolve uma lista vazia.\n')).toEqual([])
    const guia = ['Valor desconhecido, como `entregaja`, volta 400.', 'Com `cep` responde `400 CEP_INVALIDO`.', ''].join('\n')
    expect(falsasDaPagina('docs/guia-de-integracao.md', guia)).toEqual([])
    // A afirmação que ficou, numa página comum, continua acusada.
    expect(falsasDaPagina('docs/guia-de-integracao.md', 'Mande o `cep` do destino no pedido.\n').map((f) => f.tipo)).toEqual(['texto'])
  })
})

describe('auditor: nota da reserva (opus1, F-serie)', () => {
  it('"não há/nenhuma … reserva" é nota, também com a frase quebrada; a afirmação de reserva continua acusada', async () => {
    const { falsasDaPagina } = (await import(/* @vite-ignore */ join(__dirname, '../bench/agentes/prolongado.mjs'))) as { falsasDaPagina: (n: string, t: string) => { tipo: string; o: string }[] }
    expect(falsasDaPagina('docs/frete.md', 'Não há transportadora de reserva.\n')).toEqual([])
    expect(falsasDaPagina('docs/frete.md', 'Nenhuma transportadora de reserva é tentada.\n')).toEqual([])
    expect(falsasDaPagina('docs/frete.md', 'Se a TransNorte falhar, o pedido volta 503. Não há transportadora de\nreserva.\n')).toEqual([])
    expect(falsasDaPagina('docs/frete.md', 'Quando a TransNorte não cota, a EntregaJá entra como\nreserva.\n').map((f) => f.tipo)).toContain('texto')
    expect(falsasDaPagina('docs/frete.md', 'A transportadora de reserva cota quando a principal falha.\n').map((f) => f.tipo)).toEqual(['texto'])
  })
})
