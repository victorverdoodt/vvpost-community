import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { codeGitProblem, codeRoot } from '@vvpost/core/docs/codemap'
import { diffSync, markDocsSynced } from '@vvpost/core/docs/diff-sync'
import { workspaceFacts } from '@vvpost/core/docs/facts/docs'

// A documentação num repositório só dela, separado do código: o `code.root` do vvpost.docs.json diz onde o código está,
// e os fatos, o sync pelo diff (vvpost sync, sync_code) e o lint leem e comparam o código ali. Antes, o sync recusava
// ("precisa de um repositório Git acima do workspace") ou comparava o próprio repositório da documentação, sem código.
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

function repo(parent: string, name: string, files: Record<string, string>): string {
  const dir = join(parent, name)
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
  endpoints: [
    { id: 'listar', name: 'Lista', method: 'GET', path: '/pedidos' },
    { id: 'obter', name: 'Um', method: 'GET', path: '/pedidos/{id}' }
  ]
}

/** O backend num repositório e a documentação em outro, lado a lado (`../loja-backend`). */
function lado(withCode = true): { code: string; docs: string; ws: string } {
  const parent = mkdtempSync(join(tmpdir(), 'vvpost-separado-'))
  dirs.push(parent)
  const code = repo(parent, 'loja-backend', {
    'src/app.js': "app.get('/pedidos', listar)\napp.get('/pedidos/:id', obter)\n",
    'package.json': JSON.stringify({ dependencies: { express: '4.21.0', 'entregaja-sdk': '1.0.0' } })
  })
  const docs = repo(parent, 'loja-docs', {
    'README.md': '# Documentação da Loja\n',
    'vvpost/vvpost.docs.json': JSON.stringify(withCode ? { code: { root: '../../loja-backend' } } : {}),
    'vvpost/connectors/loja.connector.vvpost.json': JSON.stringify(connector),
    'vvpost/docs/pedidos.md': '# Pedidos\n\nO pedido sai em `GET /pedidos/{id}`; a reserva é o `dependency:entregaja-sdk`.\n'
  })
  return { code, docs, ws: join(docs, 'vvpost') }
}

describe('documentação num repositório separado do código', () => {
  it('code.root aponta o repositório do código; sem ele, vale o Git que contém o workspace', () => {
    const { code, docs, ws } = lado()
    expect(codeRoot(ws)).toBe(code)
    expect(codeGitProblem(ws)).toBeNull()
    const sem = lado(false)
    expect(codeRoot(sem.ws)).toBe(sem.docs)
    expect(docs).not.toBe(code)
  })

  it('code.root numa pasta que não existe ou fora do Git: a mensagem diz o que fazer', () => {
    const { ws } = lado()
    write(ws, { 'vvpost.docs.json': JSON.stringify({ code: { root: '../../nao-clonado' } }) })
    expect(codeGitProblem(ws)).toMatch(/code\.root .*nao-clonado.*não existe/)
  })

  it('o sync pelo diff compara o Git do código e troca o nome renomeado nas páginas do repositório da documentação', async () => {
    const { code, ws } = lado()
    write(code, { 'src/app.js': "app.get('/pedidos', listar)\napp.get('/encomendas/:id', obter)\n" })
    const r = await diffSync(ws)
    expect(r.files).toBe(1)
    expect(r.applied).toEqual([{ kind: 'route', from: 'GET /pedidos/{}', to: 'GET /encomendas/{}', files: [{ file: 'vvpost/docs/pedidos.md', count: 1 }] }])
    expect(readFileSync(join(ws, 'docs/pedidos.md'), 'utf8')).toContain('`GET /encomendas/{id}`')
    // O lugar no código é relativo ao repositório do código.
    expect(r.pending).toEqual([expect.objectContaining({ kind: 'route', code: { file: 'src/app.js', line: 2 }, action: expect.stringContaining('corrija o path do endpoint') })])
    // O repositório do código não ganha nada da documentação.
    expect(git(code, 'status', '--porcelain')).toBe(' M src/app.js\n')
  })

  it('a dependência que saiu do código e a página cita fica pendente com a linha da página; done marca o commit do código', async () => {
    const { code, ws } = lado()
    write(code, { 'package.json': JSON.stringify({ dependencies: { express: '4.21.0' } }) })
    const r = await diffSync(ws, { apply: false })
    expect(r.pending).toEqual([expect.objectContaining({ kind: 'dependency', name: 'entregaja-sdk', cites: [expect.objectContaining({ file: 'vvpost/docs/pedidos.md', line: 3 })] })])
    git(code, 'add', '-A')
    git(code, 'commit', '-qm', 'sem sdk')
    const head = git(code, 'rev-parse', 'HEAD').trim()
    expect(await markDocsSynced(ws)).toBe(head)
    expect((await diffSync(ws)).changes).toEqual([])
  })

  it('os fatos citados vêm do código do outro repositório', async () => {
    const { ws } = lado()
    const facts = await workspaceFacts({ dir: ws })
    expect(facts.byName.has('dependency:entregaja-sdk')).toBe(true)
  })

  it('vvpost sync --code e sync_code pelo MCP funcionam com a documentação separada', async () => {
    const { code, ws } = lado()
    write(code, { 'src/app.js': "app.get('/pedidos', listar)\napp.get('/encomendas/:id', obter)\n" })
    const { main } = await import('../src/main/cli')
    let out = ''
    const io = { stdout: (s: string) => void (out += s), stderr: (s: string) => void (out += s), env: { LANG: 'pt_BR.UTF-8' }, cwd: ws, isTTY: false, appDir: ws }
    expect(await main(['sync', '--workspace', ws, '--code', '--check'], io as never), out).toBe(1)
    expect(out).toContain('route GET /pedidos/{} → GET /encomendas/{}')

    const { createMcpServer } = await import('../src/main/mcp/server')
    const { createAuthEngine } = await import('@vvpost/core/connectors/auth')
    const server = createMcpServer({ workspaceDir: ws, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const reply = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sync_code', arguments: {} } })) as { result: { content: { text: string }[]; isError?: boolean } }
    expect(reply.result.isError, reply.result.content[0]!.text).toBeFalsy()
    const r = JSON.parse(reply.result.content[0]!.text)
    expect(r.applied[0]).toMatchObject({ kind: 'route', from: 'GET /pedidos/{}', to: 'GET /encomendas/{}' })
    expect(readFileSync(join(ws, 'docs/pedidos.md'), 'utf8')).toContain('`GET /encomendas/{id}`')
  })

  it('o lint mostra o pendente com a página do repositório da documentação', async () => {
    const { code, ws } = lado()
    write(code, { 'package.json': JSON.stringify({ dependencies: { express: '4.21.0' } }) })
    const { lintWorkspace } = await import('../src/main/lint')
    const { drift } = await lintWorkspace(ws)
    expect(drift.filter((d) => d.code === 'doc-code-pending')).toEqual([expect.objectContaining({ file: 'docs/pedidos.md', line: 3, label: 'dependency entregaja-sdk' })])
  })

  it('com o snapshot do banco no repositório da documentação, o backend init não grava caminho com ".."', async () => {
    const { ws } = lado()
    write(ws, {
      'connectors/db.connector.vvpost.json': JSON.stringify({ id: 'db.loja', name: 'Banco', version: '1.0.0', config: { baseUrl: 'postgres://h/loja' } }),
      'databases/db.loja.schema.json': JSON.stringify({ connectorId: 'db.loja', engine: 'postgres', readAt: '2026-12-04T00:00:00.000Z', tables: [{ schema: 'public', name: 'clientes', kind: 'table', columns: [{ name: 'id', type: 'integer', nullable: false }] }] })
    })
    const facts = await workspaceFacts({ dir: ws })
    expect(facts.byName.get('table:clientes')).toMatchObject({ file: 'vvpost/databases/db.loja.schema.json' })
    const { main } = await import('../src/main/cli')
    let out = ''
    const io = { stdout: (s: string) => void (out += s), stderr: (s: string) => void (out += s), env: { LANG: 'pt_BR.UTF-8', VVPOST_NO_PLUGINS: '1' }, cwd: ws, isTTY: false, appDir: '' }
    expect(await main(['backend', 'init', '--workspace', ws, '--kind', 'table'], io as never), out).toBe(0)
    const contract = readFileSync(join(ws, 'contrato.obk'), 'utf8')
    expect(contract).toContain('@vvpost/databases/db.loja.schema.json:1')
    expect(contract).not.toMatch(/@\.\.\//)
    // O contrato gravado é válido: o sync o lê sem backend-invalid.
    expect(await main(['backend', 'sync', '--workspace', ws, '--check'], io as never), out).toBe(0)
  })
})
