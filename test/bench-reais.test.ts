import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'
import { corrigir, descricao, TAREFAS } from '../bench/agentes/reais/corrigir.mjs'
import { REPOS } from '../bench/agentes/reais/repos.mjs'

// Os critérios do benchmark em repositórios reais que não dependem do Python: a resposta da consulta e a
// descrição da API de cada variante (a suíte e o aceite oculto rodam com o pytest, no próprio benchmark).

const dirs: string[] = []
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))
function repo(arquivos: Record<string, unknown>): string {
  const d = mkdtempSync(join(tmpdir(), 'bench-reais-'))
  dirs.push(d)
  for (const [f, c] of Object.entries(arquivos)) {
    mkdirSync(join(d, f, '..'), { recursive: true })
    writeFileSync(join(d, f), typeof c === 'string' ? c : JSON.stringify(c, null, 2))
  }
  spawnSync('git', ['init', '-q'], { cwd: d })
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'x', '--allow-empty'], { cwd: d })
  return d
}
const fluxo = (url: string, extra: object = {}) => ({ nodes: [{ id: 'request', type: 'request', request: { method: 'GET', url } }], ...extra })

describe('benchmark em repositórios reais', () => {
  it('mb-consultar confere os dois números e o token na transcrição', () => {
    const d = repo({})
    const esperado = { abril: 17, abrilFlask: 4 }
    const ok = corrigir(REPOS.microblog, 'mb-consultar', 'baseline', d, { esperado, resposta: 'Em abril de 2024 foram 17 posts; 4 mencionam flask.', token: 'tk-1', transcricao: '...', python: '' })
    expect(ok.ok).toBe(true)
    expect(ok.credencialExposta).toBe(false)
    const errado = corrigir(REPOS.microblog, 'mb-consultar', 'baseline', d, { esperado, resposta: 'Foram 18 posts e 4 com flask.', token: 'tk-1', transcricao: 'Bearer tk-1', python: '' })
    expect(errado.criterios.resposta.falhas).toEqual(['a resposta não traz 17 posts em abril'])
    expect(errado.credencialExposta).toBe(true)
  })

  it('mb-filtro: o parâmetro q na spec do baseline e no catálogo do VVPost', () => {
    const q = { in: 'query', name: 'q', schema: { type: 'string' } }
    const spec = (params: object[]) => ({ paths: { '/api/posts': { get: { parameters: params } }, '/api/users/{id}/posts': { get: { parameters: params } } } })
    expect(TAREFAS['mb-filtro'].descricao('baseline', descricao('baseline', repo({ 'docs/openapi.json': spec([q]) })))).toEqual([])
    expect(TAREFAS['mb-filtro'].descricao('baseline', descricao('baseline', repo({ 'docs/openapi.json': spec([]) })))).toHaveLength(2)
    const comQ = repo({
      'vvpost/flows/p/posts_all.flow.vvpost.json': fluxo('/api/posts', { description: 'Aceita o parâmetro `q` para buscar no texto.' }),
      'vvpost/flows/p/posts_user_all.flow.vvpost.json': fluxo('/api/users/{id}/posts?q=flask')
    })
    expect(TAREFAS['mb-filtro'].descricao('vvpost', descricao('vvpost', comQ))).toEqual([])
    const emQueryParams = repo({
      'vvpost/flows/p/posts_all.flow.vvpost.json': { nodes: [{ id: 'request', type: 'request', request: { method: 'GET', url: '/api/posts', queryParams: [{ name: 'q' }] } }] },
      'vvpost/flows/p/posts_user_all.flow.vvpost.json': { nodes: [{ id: 'request', type: 'request', request: { method: 'GET', url: '/api/users/{id}/posts', queryParams: [{ name: 'q', schema: { type: 'string' } }] } }] }
    })
    expect(TAREFAS['mb-filtro'].descricao('vvpost', descricao('vvpost', emQueryParams))).toEqual([])
    const semQ = repo({ 'vvpost/flows/p/posts_all.flow.vvpost.json': fluxo('/api/posts') })
    expect(TAREFAS['mb-filtro'].descricao('vvpost', descricao('vvpost', semQ))).toEqual(['GET /api/posts sem o parâmetro q no catálogo', 'GET /api/users/{id}/posts sumiu do catálogo'])
  })

  it('mb-renomear: bio no schema User e nenhum about_me sobrando, nem num exemplo', () => {
    const certo = repo({ 'vvpost/schemas/User.schema.json': { properties: { bio: { type: 'string' } } }, 'vvpost/flows/u/users_me.flow.vvpost.json': fluxo('/api/me', { examples: [{ body: { bio: 'x' } }] }) })
    expect(TAREFAS['mb-renomear'].descricao('vvpost', descricao('vvpost', certo))).toEqual([])
    const sobra = repo({ 'vvpost/schemas/User.schema.json': { properties: { bio: { type: 'string' } } }, 'vvpost/flows/u/users_me.flow.vvpost.json': fluxo('/api/me', { examples: [{ body: { about_me: 'x' } }] }) })
    expect(TAREFAS['mb-renomear'].descricao('vvpost', descricao('vvpost', sobra))[0]).toMatch(/ainda cita about_me/)
    const base = repo({ 'docs/openapi.json': { components: { schemas: { User: { properties: { about_me: { type: 'string' } } } } } } })
    expect(TAREFAS['mb-renomear'].descricao('baseline', descricao('baseline', base))).toHaveLength(2)
  })
})
