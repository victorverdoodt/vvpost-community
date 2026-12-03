import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

// Benchmark #127: num workspace vazio, o lote do edit_project que cria o conector e escreve uma página gravava o
// conector no formato antigo (connectors/), embora o mesmo lote sem a página nascesse em flows/.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return JSON.parse(res.result.content[0]!.text)
}

function vazio(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-pages-flows-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'environments'), { recursive: true })
  writeFileSync(join(dir, 'environments/local.env.json'), JSON.stringify({ id: 'local', name: 'Local', variables: { AGENDA_URL: { type: 'string', value: 'http://localhost:3000' } } }))
  return dir
}

const conector = { op: 'upsertConnector', connector: { id: 'agenda', name: 'Agenda', version: '0.1.0', config: { baseUrl: '{{AGENDA_URL}}' } } }
const endpoint = { op: 'upsertEndpoint', connectorId: 'agenda', endpoint: { id: 'listar', name: 'Listar', method: 'GET', path: '/consultas' } }

describe('edit_project com páginas num workspace em fluxos', () => {
  it('o conector novo nasce como fluxo-base também quando o lote escreve uma página', async () => {
    const dir = vazio()
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const res = await call(s, 'edit_project', { ops: [conector, endpoint, { op: 'writePage', file: 'docs/agenda.md', markdown: '# Agenda\n\n{{> connector agenda}}\n' }] })
    expect(res.ok).toBe(true)
    expect(existsSync(join(dir, 'connectors'))).toBe(false)
    expect(readdirSync(join(dir, 'flows/agenda')).sort()).toEqual(['agenda.flow.vvpost.json', 'listar.flow.vvpost.json'])
    expect(existsSync(join(dir, 'docs/agenda.md'))).toBe(true)
  })

  it('o erro de uma op aponta a op que o agente mandou, mesmo com a conversão', async () => {
    const dir = vazio()
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const ruim = { op: 'upsertEndpoint', connectorId: 'agenda', endpoint: { id: 'quebrado', name: 'Quebrado', method: 'GET' } }
    const res = await call(s, 'edit_project', { ops: [{ op: 'writePage', file: 'docs/agenda.md', markdown: '# Agenda\n' }, conector, ruim] })
    expect(res.ok).toBe(false)
    expect(JSON.stringify(res.errors)).toMatch(/ops\[2\]/)
    expect(existsSync(join(dir, 'docs/agenda.md'))).toBe(false)
  })
})
