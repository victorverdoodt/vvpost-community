import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { registerFactSource, type FactSource } from '@vvpost/core/docs/backend-facts'
import { diffSync, diffSyncText, markDocsSynced } from '@vvpost/core/docs/diff-sync'

// O sync pelo diff: do que mudou no código desde a base, o VVPost aplica o mecânico (o nome trocado nas páginas) e
// devolve só o que sobrou, com onde mexer. Os tipos de fato vêm das fontes (aqui, uma de teste para configuração).
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-diff-'))
  dirs.push(dir)
  write(dir, files)
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

const connector = {
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'http://localhost:3000' },
  endpoints: [
    { id: 'listar', name: 'Lista', method: 'GET', path: '/pedidos' },
    { id: 'obter', name: 'Um', method: 'GET', path: '/pedidos/{id}' }
  ]
}

const ENV_FACTS: FactSource = {
  id: 'teste-env',
  kinds: ['config'],
  matches: (f) => f.endsWith('.js'),
  facts: (file, text) => [...text.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => ({ kind: 'config', name: m[1]!, file, line: 1 })),
  renameable: ['config']
}

function loja(): string {
  return repo({
    'src/app.js': "app.get('/pedidos', listar)\napp.get('/pedidos/:id', obter)\nconst url = process.env.TRANSNORTE_URL\n",
    'package.json': JSON.stringify({ dependencies: { express: '4.21.0', 'entregaja-sdk': '1.0.0' } }),
    'api/connectors/loja.connector.vvpost.json': JSON.stringify(connector),
    'api/docs/frete.md': '# Frete\n\nA cotação usa `TRANSNORTE_URL`.\n\nO pedido sai em `GET /pedidos/{id}`.\n',
    'api/docs/arquitetura.mmd': 'flowchart LR\n  loja -->|TRANSNORTE_URL| tn\n',
    'test/app.test.js': "app.get('/so-no-teste', x)\n"
  })
}

describe('sync pelo diff', () => {
  it('sem mudança: nada pendente', async () => {
    const dir = loja()
    const r = await diffSync(join(dir, 'api'))
    expect(r.changes).toEqual([])
    expect(diffSyncText(r)).toContain('Nada pendente')
  })

  it('variável renomeada: troca nas páginas e no diagrama sozinho; nada sobra', async () => {
    const dir = loja()
    const off = registerFactSource(ENV_FACTS)
    try {
      write(dir, { 'src/app.js': "app.get('/pedidos', listar)\napp.get('/pedidos/:id', obter)\nconst url = process.env.TRANSNORTE_BASE_URL\n" })
      const r = await diffSync(join(dir, 'api'))
      expect(r.applied).toEqual([{ kind: 'config', from: 'TRANSNORTE_URL', to: 'TRANSNORTE_BASE_URL', files: [{ file: 'api/docs/arquitetura.mmd', count: 1 }, { file: 'api/docs/frete.md', count: 1 }] }])
      expect(readFileSync(join(dir, 'api/docs/frete.md'), 'utf8')).toContain('`TRANSNORTE_BASE_URL`')
      expect(r.pending).toEqual([])
    } finally {
      off()
    }
  })

  it('rota renomeada: a página guarda o nome do parâmetro, e o catálogo com o caminho velho fica pendente', async () => {
    const dir = loja()
    write(dir, { 'src/app.js': "app.get('/pedidos', listar)\napp.get('/encomendas/:id', obter)\nconst url = process.env.TRANSNORTE_URL\n" })
    const r = await diffSync(join(dir, 'api'))
    expect(readFileSync(join(dir, 'api/docs/frete.md'), 'utf8')).toContain('`GET /encomendas/{id}`')
    expect(r.pending.map((p) => p.action)).toEqual([expect.stringContaining('corrija o path do endpoint')])
    expect(diffSyncText(r)).toContain('loja/obter')
  })

  it('rota nova fora do catálogo, chamada nova, módulo novo e dependência que saiu e a página cita', async () => {
    const dir = loja()
    write(dir, {
      'src/rastreio/rotas.js': "app.get('/pedidos/:id/rastreio', h)\nfetch(`${TN}/rastreamentos/${id}`)\n",
      'package.json': JSON.stringify({ dependencies: { express: '4.21.0' } }),
      'api/docs/frete.md': '# Frete\n\nA cotação usa `TRANSNORTE_URL`; a reserva é o `entregaja-sdk`.\n'
    })
    const r = await diffSync(join(dir, 'api'))
    const text = diffSyncText(r)
    expect(text).toContain('route GET /pedidos/{}/rastreio [src/rastreio/rotas.js:1]: rota nova fora do catálogo')
    expect(text).toContain('call GET /rastreamentos/{}')
    expect(text).toContain('module src/rastreio')
    expect(text).toContain('dependency entregaja-sdk [package.json')
    expect(text).toContain('api/docs/frete.md:3')
    // A rota do teste não conta.
    expect(text).not.toContain('so-no-teste')
  })

  it('pacote novo de produção que nenhuma página cita fica pendente; o de desenvolvimento e o citado não', async () => {
    const dir = loja()
    write(dir, {
      'package.json': JSON.stringify({ dependencies: { express: '4.21.0', 'entregaja-sdk': '1.0.0', pg: '8.13.0', zod: '3.23.0' }, devDependencies: { vitest: '3.0.0' } }),
      'api/docs/validacao.md': '# Validação\n\nO corpo é conferido pelo `dependency:zod`.\n'
    })
    const r = await diffSync(join(dir, 'api'))
    expect(r.pending.map((p) => `${p.kind} ${p.name}: ${p.action}`)).toEqual([expect.stringMatching(/^dependency pg: pacote novo e nenhuma página cita: diga para que ele serve \(`dependency:pg`/)])
    expect(r.pending[0]!.code).toEqual({ file: 'package.json', line: 1 })
  })

  it('rota de um APIRouter montado em outro arquivo: o prefixo do include_router entra, e o endpoint do catálogo a acha', async () => {
    const perfil = (stats: boolean) => `from fastapi import APIRouter\nrouter = APIRouter()\n@router.get('/{username}')\ndef obter(username: str): ...\n${stats ? "@router.get('/{username}/stats')\ndef stats(username: str): ...\n" : ''}`
    const dir = repo({
      'app/api/routes/profiles.py': perfil(false),
      'app/api/routes/api.py': "from fastapi import APIRouter\nfrom app.api.routes import profiles\nrouter = APIRouter()\nrouter.include_router(profiles.router, prefix='/profiles')\n",
      'app/main.py': "from fastapi import FastAPI\nfrom app.api.routes.api import router as api_router\napp = FastAPI()\napp.include_router(api_router, prefix='/api')\n",
      'api/connectors/conduit.connector.vvpost.json': JSON.stringify({ ...connector, id: 'conduit', endpoints: [{ id: 'perfil', name: 'Perfil', method: 'GET', path: '/api/profiles/{username}' }] }),
      'api/docs/perfis.md': '# Perfis\n\n`GET /api/profiles/{username}` devolve o perfil.\n'
    })
    write(dir, { 'app/api/routes/profiles.py': perfil(true) })
    const r = await diffSync(join(dir, 'api'), { apply: false })
    // Antes saía `GET /{}/stats`, que nenhum endpoint nem citação achava, e a pendência não fechava.
    expect(r.pending).toEqual([expect.objectContaining({ kind: 'route', name: 'GET /api/profiles/{}/stats', action: expect.stringContaining('fora do catálogo') })])
    write(dir, {
      'api/connectors/conduit.connector.vvpost.json': JSON.stringify({ ...connector, id: 'conduit', endpoints: [{ id: 'perfil', name: 'Perfil', method: 'GET', path: '/api/profiles/{username}' }, { id: 'stats', name: 'Números', method: 'GET', path: '/api/profiles/{username}/stats' }] }),
      'api/docs/perfis.md': '# Perfis\n\n`GET /api/profiles/{username}` devolve o perfil e `GET /api/profiles/{username}/stats` os números.\n'
    })
    expect((await diffSync(join(dir, 'api'), { apply: false })).pending).toEqual([])
  })

  it('depois de marcar o sync como concluído, a comparação parte do commit novo', async () => {
    const dir = loja()
    write(dir, { 'src/novo.js': "app.get('/novidade', h)\n" })
    expect((await diffSync(join(dir, 'api'))).pending).toHaveLength(1)
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'novidade')
    expect(await markDocsSynced(join(dir, 'api'))).toMatch(/^[0-9a-f]{40}$/)
    expect((await diffSync(join(dir, 'api'))).changes).toEqual([])
  })
})

describe('o mesmo sync no terminal, no MCP e no lint do app', () => {
  const cli = async (dir: string, ...args: string[]) => {
    const { main } = await import('../src/main/cli')
    let out = ''
    const io = { stdout: (s: string) => void (out += s), stderr: (s: string) => void (out += s), env: { LANG: 'pt_BR.UTF-8' }, cwd: dir, isTTY: false, appDir: dir }
    const code = await main(['sync', '--workspace', join(dir, 'api'), ...args], io as never)
    return { code, out }
  }
  const renameRoute = (dir: string) => write(dir, { 'src/app.js': "app.get('/pedidos', listar)\napp.get('/encomendas/:id', obter)\nconst url = process.env.TRANSNORTE_URL\n" })

  it('vvpost sync sem opção aplica e lista; --code --check sai com 1 enquanto sobra algo; --done zera', async () => {
    const dir = loja()
    renameRoute(dir)
    const dry = await cli(dir, '--code', '--check')
    expect(dry.code).toBe(1)
    expect(readFileSync(join(dir, 'api/docs/frete.md'), 'utf8')).toContain('/pedidos/{id}')
    const r = await cli(dir)
    expect(r.code, r.out).toBe(0)
    expect(r.out).toContain('Trocado: route GET /pedidos/{} → GET /encomendas/{}')
    expect(r.out).toContain('corrija o path do endpoint')
    expect(readFileSync(join(dir, 'api/docs/frete.md'), 'utf8')).toContain('`GET /encomendas/{id}`')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'encomendas')
    expect((await cli(dir, '--done')).out).toContain('Sync concluído')
    expect((await cli(dir, '--code', '--check')).code).toBe(0)
  })

  it('sync_code pelo MCP: uma chamada aplica e devolve o pendente; done marca', async () => {
    const dir = loja()
    renameRoute(dir)
    const { createMcpServer } = await import('../src/main/mcp/server')
    const { createAuthEngine } = await import('@vvpost/core/connectors/auth')
    const server = createMcpServer({ workspaceDir: join(dir, 'api'), http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const call = async (args: Record<string, unknown>) => {
      const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sync_code', arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
      return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
    }
    const r = await call({})
    expect(r.applied[0]).toMatchObject({ kind: 'route', from: 'GET /pedidos/{}', to: 'GET /encomendas/{}' })
    expect(r.pending).toEqual([expect.objectContaining({ kind: 'route', action: expect.stringContaining('loja/obter') })])
    expect(readFileSync(join(dir, 'api/docs/frete.md'), 'utf8')).toContain('`GET /encomendas/{id}`')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'encomendas')
    expect((await call({ done: true })).done).toBe(true)
    expect((await call({ apply: false })).pending).toEqual([])
  })

  it('o lint (o painel do app) mostra o pendente como doc-code-pending, sem trocar nada', async () => {
    const dir = loja()
    write(dir, { 'package.json': JSON.stringify({ dependencies: { express: '4.21.0' } }), 'api/docs/frete.md': '# Frete\n\nA reserva é o `entregaja-sdk`.\n' })
    const { lintWorkspace } = await import('../src/main/lint')
    const { drift } = await lintWorkspace(join(dir, 'api'))
    expect(drift.filter((d) => d.code === 'doc-code-pending')).toEqual([
      expect.objectContaining({ file: 'docs/frete.md', line: 3, label: 'dependency entregaja-sdk', message: expect.stringContaining('as páginas ainda citam') })
    ])
  })
})
