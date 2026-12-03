import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

// replaceReferences { code: true } no edit_project: um campo renomeado troca no código, no catálogo e
// nas páginas numa chamada, tudo ou nada (o que um agente fazia com um script de troca em lote).

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function write(dir: string, files: Record<string, unknown>) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
}

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'vvpost-replace-code-'))
  dirs.push(root)
  const project = join(root, 'api')
  write(root, {
    'loja/pedidos.py': 'def criar(entrada):\n    cep = entrada.get("cep")\n    return {"cep": cep, "cepDestino": cep}\n',
    'tests/test_pedidos.py': 'assert criar({"cep": "01310100"})["cep"] == "01310100"\n',
    'README.md': '# Loja\n\nMande o `cep` de entrega.\n',
    'api/.vvpost/nada.txt': 'cep\n'
  })
  write(project, {
    'connectors/loja.connector.vvpost.json': {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: 'http://localhost:3000' },
      endpoints: [
        {
          id: 'criar',
          name: 'Criar pedido',
          method: 'POST',
          path: '/pedidos',
          body: { cep: '01310100' },
          examples: [{ id: 'ok', name: 'Criado', status: 201, body: { id: 'ped-1', cep: '01310100' } }]
        }
      ]
    },
    'docs/guia.md': '# Guia\n\nO campo `cep` vai no corpo.\n'
  })
  execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['add', '-A'], { cwd: root })
  return { root, project }
}

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

async function call(s: McpServer, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'edit_project', arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) }
}

describe('edit_project: replaceReferences com code', () => {
  it('troca o campo no código, no README, no catálogo e nas páginas numa chamada', async () => {
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const res = await call(s, { ops: [{ op: 'replaceReferences', from: 'cep', to: 'cepEntrega', code: true }] })
    expect(res.data.ok).toBe(true)
    expect([...res.data.code].sort()).toEqual(['README.md', 'loja/pedidos.py', 'tests/test_pedidos.py'])
    expect(readFileSync(join(root, 'loja/pedidos.py'), 'utf8')).toBe('def criar(entrada):\n    cepEntrega = entrada.get("cepEntrega")\n    return {"cepEntrega": cepEntrega, "cepDestino": cepEntrega}\n')
    expect(readFileSync(join(root, 'README.md'), 'utf8')).toContain('o `cepEntrega` de entrega')
    expect(readFileSync(join(root, 'api/.vvpost/nada.txt'), 'utf8')).toBe('cep\n')
    expect(readFileSync(join(project, 'docs/guia.md'), 'utf8')).toContain('`cepEntrega`')
    const connector = JSON.parse(readFileSync(join(project, 'connectors/loja.connector.vvpost.json'), 'utf8'))
    expect(connector.endpoints[0].body).toEqual({ cepEntrega: '01310100' })
  })

  it('sem code, o código fica como estava; o termo só no código ainda conta com code', async () => {
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    await call(s, { ops: [{ op: 'replaceReferences', from: 'cep', to: 'cepEntrega' }] })
    expect(readFileSync(join(root, 'loja/pedidos.py'), 'utf8')).toContain('entrada.get("cep")')
    const so = await call(s, { ops: [{ op: 'replaceReferences', from: 'cep', to: 'cepEntrega', code: true }] })
    expect(so.data.ok).toBe(true)
    expect(so.data.code).toContain('loja/pedidos.py')
  })

  it('code com pastas troca só nelas', async () => {
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const res = await call(s, { ops: [{ op: 'replaceReferences', from: 'cep', to: 'cepEntrega', code: ['loja/'] }] })
    expect(res.data.ok).toBe(true)
    expect(res.data.code).toEqual(['loja/pedidos.py'])
    expect(readFileSync(join(root, 'tests/test_pedidos.py'), 'utf8')).toContain('{"cep": "01310100"}')
  })

  it('setSchemaField aceita o campo com name e schema dentro', async () => {
    const { project } = repo()
    write(project, { 'schemas/Pedido.schema.json': { type: 'object', properties: { id: { type: 'string' } } } })
    const s = createMcpServer({ workspaceDir: project, http: http as never, auth: createAuthEngine() })
    const res = await call(s, { ops: [{ op: 'setSchemaField', name: 'Pedido', path: 'properties', field: { name: 'prazoEntregaDias', required: true, schema: { type: 'integer' } } }] })
    expect(res.data.ok).toBe(true)
    const doc = JSON.parse(readFileSync(join(project, 'schemas/Pedido.schema.json'), 'utf8'))
    expect(doc.properties.prazoEntregaDias).toEqual({ type: 'integer' })
    expect(doc.required).toEqual(['prazoEntregaDias'])
  })

  it('o lote recusado não grava o código', async () => {
    const { root, project } = repo()
    const s = createMcpServer({ workspaceDir: project, codeRepo: root, http: http as never, auth: createAuthEngine() })
    const res = await call(s, { ops: [{ op: 'replaceReferences', from: 'cep', to: 'cepEntrega', code: true }, { op: 'deleteEndpoint', connectorId: 'loja', endpointId: 'nao-existe' }] })
    expect(res.data.ok).toBe(false)
    expect(readFileSync(join(root, 'loja/pedidos.py'), 'utf8')).toContain('entrada.get("cep")')
  })
})
