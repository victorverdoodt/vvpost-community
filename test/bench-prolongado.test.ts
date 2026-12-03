import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
    writeFileSync(frete, readFileSync(frete, 'utf8').split('\n').filter((l) => !/entregaj|ENTREGAJA/i.test(l)).join('\n') + '\nA EntregaJá foi removida na 2.0.0.\n')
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
