import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { parseContractText } from '@vvpost/core/docs/facts/contract-format'
import { createMcpServer } from '../src/main/mcp/server'

// O contrato do backend em lote pelo MCP (backend_contract), como o vvpost backend do terminal. Antes o agente sem
// terminal ouvia que o MCP não gerava o contrato em lote e escrevia objeto por objeto. Aqui, com a documentação num
// repositório separado do código (code.root), que é como o Victor migrava.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

function setup(): { code: string; ws: string } {
  const parent = mkdtempSync(join(tmpdir(), 'vvpost-mcp-backend-'))
  dirs.push(parent)
  const code = join(parent, 'backend')
  write(code, { 'src/app.js': "const express = require('express')\nconst app = express()\napp.get('/saude', (req, res) => res.send('ok'))\n" })
  mkdirSync(join(code, '.git'))
  const ws = join(parent, 'docs', 'vvpost')
  write(ws, {
    'vvpost.docs.json': JSON.stringify({ code: { root: '../../backend' } }),
    'docs/projeto.md': '# Projeto\n',
    'connectors/loja.connector.vvpost.json': JSON.stringify({ id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: 'http://localhost:3000' }, endpoints: [{ id: 'saude', name: 'Saúde', method: 'GET', path: '/saude' }] })
  })
  mkdirSync(join(parent, 'docs', '.git'))
  return { code, ws }
}

const server = (ws: string, extra: Record<string, unknown> = {}) => createMcpServer({ workspaceDir: ws, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false, ...extra })

async function call(s: ReturnType<typeof server>, args: Record<string, unknown>) {
  const r = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'backend_contract', arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
  return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
}

describe('backend_contract pelo MCP', () => {
  it('init grava o contrato.obk com os fatos do código do outro repositório; sync confere e atualiza', async () => {
    const { code, ws } = setup()
    const s = server(ws)
    const read = () => parseContractText('contrato.obk', readFileSync(join(ws, 'contrato.obk'), 'utf8')) as { objects: Record<string, Record<string, unknown>> }

    expect((await call(s, { action: 'sync' })).isError).toBe(true)
    const init = await call(s, { action: 'init', kinds: ['route'] })
    expect(init).toMatchObject({ action: 'init', file: 'contrato.obk', isError: false })
    expect(init.objects).toBeGreaterThan(0)
    expect(Object.keys(read().objects.route ?? {})).toEqual(['GET /saude'])

    const again = await call(s, { action: 'init' })
    expect(again.isError).toBe(true)
    expect(again.error).toContain('backend sync')

    write(code, { 'src/app.js': "const express = require('express')\nconst app = express()\napp.get('/saude', (req, res) => res.send('ok'))\napp.get('/pedidos', (req, res) => res.send([]))\n" })
    const check = await call(s, { action: 'sync', check: true })
    expect(check).toMatchObject({ behind: true, written: false, isError: false })
    expect(check.changes).toEqual([expect.objectContaining({ change: 'added', kind: 'route', name: 'GET /pedidos' })])
    expect(Object.keys(read().objects.route ?? {})).toEqual(['GET /saude'])

    expect((await call(s, { action: 'sync' })).written).toBe(true)
    expect(Object.keys(read().objects.route ?? {}).sort()).toEqual(['GET /pedidos', 'GET /saude'])
    expect((await call(s, { action: 'sync', check: true })).behind).toBeUndefined()
  })

  it('project passa os arquivos do projeto em JSON para .obk; check só relata', async () => {
    const { ws } = setup()
    const s = server(ws)
    const dry = await call(s, { action: 'project', check: true })
    expect(dry).toMatchObject({ written: false, converted: [{ from: 'connectors/loja.connector.vvpost.json', to: 'connectors/loja.connector.obk' }] })
    expect(existsSync(join(ws, 'connectors/loja.connector.vvpost.json'))).toBe(true)
    const done = await call(s, { action: 'project' })
    expect(done.written).toBe(true)
    expect(existsSync(join(ws, 'connectors/loja.connector.obk'))).toBe(true)
    expect(existsSync(join(ws, 'connectors/loja.connector.vvpost.json'))).toBe(false)
  })

  it('com o servidor em --no-write, grava nada; check segue respondendo', async () => {
    const { ws } = setup()
    const s = server(ws, { noWrite: true })
    const r = await call(s, { action: 'init' })
    expect(r.isError).toBe(true)
    expect(r.code).toBe('BLOCKED')
    expect(existsSync(join(ws, 'contrato.obk'))).toBe(false)
    expect((await call(s, { action: 'project', check: true })).isError).toBe(false)
  })
})
