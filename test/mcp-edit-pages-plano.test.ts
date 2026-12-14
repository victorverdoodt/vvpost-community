import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

// Eficiência para agentes (plano de 05/12, item 2, escritas sem tentativa): o lote do edit_project com páginas
// (writePage, replaceReferences, rename) não virava planId, e a recusa de uma op pedia o lote inteiro de novo.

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

function vazio(): { dir: string; s: McpServer } {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-pages-plano-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'environments'), { recursive: true })
  writeFileSync(join(dir, 'environments/local.env.json'), JSON.stringify({ id: 'local', name: 'Local', variables: { AGENDA_URL: { type: 'string', value: 'http://localhost:3000' } } }))
  return { dir, s: createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() }) }
}

const conector = { op: 'upsertConnector', connector: { id: 'agenda', name: 'Agenda', version: '0.1.0', config: { baseUrl: '{{AGENDA_URL}}' } } }
const endpoint = { op: 'upsertEndpoint', connectorId: 'agenda', endpoint: { id: 'listar', name: 'Listar', method: 'GET', path: '/consultas' } }
const pagina = { op: 'writePage', file: 'docs/agenda.md', markdown: '# Agenda\n\n{{> connector agenda}}\n' }

describe('edit_project com páginas: planId e fix', () => {
  it('a op recusada no lote com página vira plano, e o fix troca só ela', async () => {
    const { dir, s } = vazio()
    const ruim = { op: 'upsertEndpoint', connectorId: 'agenda', endpoint: { id: 'quebrado', name: 'Quebrado', method: 'GET' } }
    const recusado = await call(s, 'edit_project', { ops: [pagina, conector, ruim] })
    expect(recusado).toMatchObject({ ok: false, planId: expect.any(String) })
    expect(JSON.stringify(recusado.errors)).toMatch(/ops\[2\]/)
    expect(recusado.note).toMatch(/fix/)
    expect(existsSync(join(dir, 'docs/agenda.md'))).toBe(false)

    const certo = await call(s, 'edit_project', { planId: recusado.planId, fix: [{ at: 2, op: endpoint }] })
    expect(certo.ok).toBe(true)
    expect(certo.pages).toEqual([{ file: 'docs/agenda.md' }])
    expect(readFileSync(join(dir, 'docs/agenda.md'), 'utf8')).toContain('{{> connector agenda}}')
    expect(readdirSync(join(dir, 'flows/agenda')).sort()).toEqual(['agenda.flow.vvpost.json', 'listar.flow.vvpost.json'])
    // Usado, o plano acaba.
    expect((await call(s, 'edit_project', { planId: recusado.planId })).code).toBe('NOT_FOUND')
  })

  it('o writePage recusado (find que não existe) também devolve planId, e o fix conserta a página', async () => {
    const { dir, s } = vazio()
    expect((await call(s, 'edit_project', { ops: [conector, endpoint, pagina] })).ok).toBe(true)
    const errado = { op: 'writePage', file: 'docs/agenda.md', edits: [{ find: 'não está na página', replace: 'x' }] }
    const recusado = await call(s, 'edit_project', { ops: [{ ...endpoint, endpoint: { ...endpoint.endpoint, description: 'Lista as consultas.' } }, errado] })
    expect(recusado).toMatchObject({ code: 'VALIDATION', planId: expect.any(String) })
    expect(recusado.error).toMatch(/^ops\[1\] \(writePage\)/)
    const certo = await call(s, 'edit_project', { planId: recusado.planId, fix: [{ at: 1, op: { ...errado, edits: [{ find: '# Agenda', replace: '# Agenda da clínica' }] } }] })
    expect(certo.ok).toBe(true)
    expect(readFileSync(join(dir, 'docs/agenda.md'), 'utf8')).toMatch(/^# Agenda da clínica/)
  })

  it('o dryRun com página devolve planId; aplicar não reenvia as ops e recusa se a página mudou no meio', async () => {
    const { dir, s } = vazio()
    const dry = await call(s, 'edit_project', { ops: [conector, endpoint, pagina], dryRun: true })
    expect(dry).toMatchObject({ ok: true, dryRun: true, planId: expect.any(String) })
    expect(existsSync(join(dir, 'docs/agenda.md'))).toBe(false)
    const aplicado = await call(s, 'edit_project', { planId: dry.planId })
    expect(aplicado).toMatchObject({ ok: true })
    expect(existsSync(join(dir, 'docs/agenda.md'))).toBe(true)

    const troca = { op: 'writePage', file: 'docs/agenda.md', edits: [{ find: '# Agenda', replace: '# Consultas' }] }
    const dry2 = await call(s, 'edit_project', { ops: [troca], dryRun: true })
    writeFileSync(join(dir, 'docs/agenda.md'), '# Agenda\n\nA pessoa escreveu no meio.\n')
    expect((await call(s, 'edit_project', { planId: dry2.planId })).code).toBe('CONFLICT')
    expect(readFileSync(join(dir, 'docs/agenda.md'), 'utf8')).toContain('A pessoa escreveu no meio.')
  })

  it('o planId do lote com página só existe no projeto em que nasceu', async () => {
    const a = vazio()
    const b = vazio()
    const dry = await call(a.s, 'edit_project', { ops: [conector, pagina], dryRun: true })
    expect((await call(b.s, 'edit_project', { planId: dry.planId })).code).toBe('NOT_FOUND')
  })
})
