import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { markCodeSynced, readiness, searchDocs, syncCode } from '../src/main/terminal-parity'
import { asyncApiText } from '../src/main/cli/docs-asyncapi'

// Paridade CLI × app: o que só o terminal e o MCP faziam (vvpost doctor, search, sync --code/--done e docs asyncapi)
// agora tem tela, pelo mesmo núcleo. Aqui, as funções do main que as telas chamam.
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

/** Uma loja com o projeto do VVPost em api/, como no diff-sync.test. */
function loja(): { root: string; dir: string } {
  const root = mkdtempSync(join(tmpdir(), 'vvpost-paridade-app-'))
  dirs.push(root)
  write(root, {
    'src/app.js': "app.get('/pedidos', listar)\n",
    'package.json': JSON.stringify({ dependencies: { express: '4.21.0', 'entregaja-sdk': '1.0.0' } }),
    'api/connectors/loja.connector.vvpost.json': JSON.stringify({
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}', auth: { type: 'bearer', token: '{{API_TOKEN}}' } },
      endpoints: [{ id: 'listar', name: 'Lista de pedidos', method: 'GET', path: '/pedidos' }]
    }),
    'api/environments/dev.env.json': JSON.stringify({
      id: 'dev',
      name: 'Dev',
      variables: { BASE_URL: { type: 'string', value: 'http://127.0.0.1:9' }, API_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } }
    }),
    'api/docs/frete.md': '# Frete\n\n## Reserva da entrega\n\nA reserva da transportadora usa o `entregaja-sdk`.\n'
  })
  git(root, 'init', '-q')
  git(root, 'add', '-A')
  git(root, 'commit', '-qm', 'inicio')
  return { root, dir: join(root, 'api') }
}

describe('paridade CLI × app: o main das telas novas', () => {
  it('prontidão (vvpost doctor): o segredo sem valor bloqueia o ambiente, sem sondar', async () => {
    const { dir } = loja()
    const report = await readiness(await loadWorkspace(dir), { probe: false })
    expect(report.ready).toBe(false)
    const dev = report.environments.find((e) => e.id === 'dev')!
    expect(dev.canExecute).toBe(false)
    expect(dev.probes).toBeUndefined()
    expect(dev.findings.map((f) => `${f.severity}:${f.code}:${f.variable}`)).toContain('blocker:missing-secret:API_TOKEN')
  })

  it('busca (vvpost search): a seção da página e o endpoint do catálogo, com o arquivo para abrir a aba', async () => {
    const { dir } = loja()
    const ws = await loadWorkspace(dir)
    const r = await searchDocs(dir, ws, (await loadFlows(dir)).flows, 'reserva da transportadora')
    expect(r.hits[0]).toMatchObject({ kind: 'section', file: 'docs/frete.md', id: expect.stringContaining('docs/frete.md#') })
    expect(r.hits[0]!.snippet).toContain('entregaja-sdk')
    const e = await searchDocs(dir, ws, [], 'lista de pedidos')
    expect(e.hits.some((h) => h.kind === 'endpoint' && h.id === 'endpoint:loja/listar')).toBe(true)
  })

  it('sync pelo código (--code e --done): a pendência traz a página no projeto, e marcar em dia zera a comparação', async () => {
    const { root, dir } = loja()
    write(root, { 'package.json': JSON.stringify({ dependencies: { express: '4.21.0' } }) })
    const ws = await loadWorkspace(dir)
    const r = await syncCode(dir, false, ws)
    const dep = r.pending.find((p) => p.kind === 'dependency' && p.name === 'entregaja-sdk')
    expect(dep, JSON.stringify(r.pending)).toBeDefined()
    // A citação vem relativa ao repositório (api/docs/frete.md); a aba abre pela página no projeto.
    expect(dep!.cites).toEqual([expect.objectContaining({ file: 'api/docs/frete.md', page: 'docs/frete.md' })])
    expect(readFileSync(join(dir, 'docs/frete.md'), 'utf8')).toContain('entregaja-sdk')

    git(root, 'commit', '-qam', 'sem o sdk')
    const done = await markCodeSynced(dir)
    expect(done.commit).toMatch(/^[0-9a-f]{40}$/)
    expect((await syncCode(dir, false, ws)).pending).toEqual([])
  })

  it('marcar em dia sem Git diz o que falta', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-paridade-sem-git-'))
    dirs.push(dir)
    await expect(markCodeSynced(dir)).rejects.toThrow(/Git/)
  })

  it('AsyncAPI (vvpost docs asyncapi): sem fila nem tópico no código, nada a exportar', async () => {
    const { dir } = loja()
    expect(await asyncApiText(dir)).toBeNull()
  })
})
