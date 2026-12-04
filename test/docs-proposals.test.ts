import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { affectsKey, proposalFor, proposalsDrift, proposalsOf } from '@vvpost/core/docs/proposals'
import { diffSync, diffSyncText } from '@vvpost/core/docs/diff-sync'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })
function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-prop-'))
  dirs.push(dir)
  write(dir, files)
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

const connector = {
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'http://localhost:3000' },
  endpoints: [{ id: 'listar', name: 'Lista', method: 'GET', path: '/pedidos' }]
}

const PROPOSTA = '---\ntipo: proposta\nid: prop-rastreio\nstatus: aceita\nafeta: route:GET /pedidos/{id}/rastreio, connector:loja, connector:correio\nrequisitos: req-rastreio\n---\n# Rastreio pelo Correio\n\n## Por quê\n\nO cliente pergunta onde está o pedido.\n'

describe('mudança proposta antes do código', () => {
  it('lê a proposta e casa o item do afeta: com a pendência do código, com qualquer nome de parâmetro', () => {
    const [p] = proposalsOf([{ file: 'docs/propostas/rastreio.md', text: PROPOSTA }])
    expect(p).toMatchObject({ id: 'prop-rastreio', status: 'accepted', affects: ['route:GET /pedidos/{id}/rastreio', 'connector:loja', 'connector:correio'], requirements: ['req-rastreio'] })
    expect(affectsKey('route', 'GET /Pedidos/:id/rastreio')).toBe('route GET /pedidos/{}/rastreio')
    expect(proposalFor('route', 'GET /pedidos/{}/rastreio', [p!])?.id).toBe('prop-rastreio')
    expect(proposalFor('route', 'POST /pedidos/{}/rastreio', [p!])).toBeUndefined()
    expect(proposalFor('route', 'GET /pedidos/{}/rastreio', [{ ...p!, status: 'done' }])).toBeUndefined()
  })

  it('o que falta é a lista da proposta (não referência quebrada); com tudo feito, sugere status: feita', () => {
    const pages = [{ file: 'docs/p.md', text: PROPOSTA }]
    const has = new Set(['connector:loja'])
    const pending = proposalsDrift(pages, (i) => has.has(i), () => false)
    expect(pending.map((f) => `${f.code} ${f.line} ${f.message}`)).toEqual(['doc-proposal-pending 5 a proposta prop-rastreio ainda não está no projeto: route:GET /pedidos/{id}/rastreio, connector:correio, req-rastreio sem prova'])
    expect(proposalsDrift(pages, () => true, () => true).map((f) => `${f.code} ${f.line}`)).toEqual(['doc-proposal-done 4'])
    expect(proposalsDrift([{ file: 'docs/p.md', text: PROPOSTA.replace('aceita', 'feita') }], () => false)).toEqual([])
  })

  it('no lint: a proposta aberta não vira doc-affects-missing; a feita com o afeta: que saiu, sim', async () => {
    const dir = repo({
      'api/vvpost.workspace.json': '{"version":1}',
      'api/connectors/loja.connector.vvpost.json': JSON.stringify(connector),
      'api/docs/propostas/rastreio.md': PROPOSTA,
      'api/docs/propostas/antiga.md': '---\ntipo: proposta\nid: prop-antiga\nstatus: feita\nafeta: connector:sumiu\n---\n# Antiga\n'
    })
    const found = (await lintWorkspace(join(dir, 'api'))).findings
      .filter((f) => f.code.startsWith('doc-proposal') || f.code === 'doc-affects-missing')
      .map((f) => `${f.code} ${f.severity} ${f.file} ${f.label}`)
    expect(found.sort()).toEqual(['doc-affects-missing error docs/propostas/antiga.md connector:sumiu', 'doc-proposal-pending info docs/propostas/rastreio.md prop-rastreio'])
  })

  it('o sync --code aponta a proposta que previu a rota nova, e a pendência segue', async () => {
    const dir = repo({
      'src/app.js': "app.get('/pedidos', listar)\n",
      'api/connectors/loja.connector.vvpost.json': JSON.stringify(connector),
      'api/docs/propostas/rastreio.md': PROPOSTA
    })
    write(dir, { 'src/app.js': "app.get('/pedidos', listar)\napp.get('/pedidos/:id/rastreio', rastrear)\napp.get('/pedidos/:id/notas', notas)\n" })
    const r = await diffSync(join(dir, 'api'), { apply: false })
    const routes = r.pending.filter((p) => p.kind === 'route')
    expect(routes.map((p) => `${p.name} ${p.proposal?.id ?? '-'}`).sort()).toEqual(['GET /pedidos/{}/notas -', 'GET /pedidos/{}/rastreio prop-rastreio'])
    expect(diffSyncText(r)).toContain('(previsto na proposta prop-rastreio, api/docs/propostas/rastreio.md)')
  })
})
