import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { clearReviewMarks } from '../src/main/project'

/** A IA liga "ignorar erros de certificado" pelo MCP, mas só dispara com isso depois da revisão do usuário. */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-insecure-mcp-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const scenario = { id: 'ok', name: 'OK', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }

function seeded(): string {
  return workspace({
    'connectors/hml.connector.vvpost.json': {
      id: 'hml',
      name: 'HML',
      version: '1.0.0',
      config: { baseUrl: 'https://hml.exemplo.com', tls: { ca: 'certs/ca.pem' } },
      endpoints: [{ id: 'saude', name: 'Saúde', method: 'GET', path: '/saude', scenarios: [scenario] }]
    },
    'environments/hml.env.json': { id: 'hml', name: 'Homologação', variables: {} },
    // Só precisa existir: a API é falsa e não abre conexão.
    'certs/ca.pem': 'CA'
  })
}

/** API falsa: devolve 200 e marca insecureTls quando o envio pediu (rejectUnauthorized: false). */
function fakeHttp() {
  const sent: { input: HttpRequestInput; insecure: boolean }[] = []
  return {
    sent,
    cancel() {},
    async send(input: HttpRequestInput, options: { tls?: { connect: { rejectUnauthorized?: boolean } } } = {}): Promise<HttpResult> {
      const insecure = options.tls?.connect.rejectUnauthorized === false
      sent.push({ input, insecure })
      return {
        ok: true,
        response: { status: 200, statusText: 'OK', headers: [], body: '{}', sizeBytes: 2, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 1 } },
        ...(insecure && { insecureTls: true as const })
      }
    }
  }
}

async function call(server: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) }
}

describe('MCP: ignorar erros de certificado', () => {
  it('tls.insecure pelo patchConnector mescla com o tls atual e pede revisão antes de disparar', async () => {
    const dir = seeded()
    const http = fakeHttp()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const edit = await call(server, 'edit_project', { ops: [{ op: 'patchConnector', id: 'hml', set: { config: { tls: { insecure: true } } } }] })
    expect(edit.data.review.connectors).toEqual(['hml'])
    const doc = JSON.parse(readFileSync(join(dir, 'connectors/hml.connector.vvpost.json'), 'utf8'))
    expect(doc.config.tls).toEqual({ ca: 'certs/ca.pem', insecure: true })
    const marks = JSON.parse(readFileSync(join(dir, '.vvpost/mcp-review.local.json'), 'utf8'))
    expect(marks.hml.reason).toContain('sem verificar o certificado TLS (de hml)')

    const blocked = await call(server, 'execute_dry_run', { connectorId: 'hml', environmentIds: ['hml'] })
    expect(blocked.isError).toBe(true)
    expect(http.sent).toEqual([])
    const plan = await call(server, 'execute_dry_run', { connectorId: 'hml', environmentIds: ['hml'], plan: true })
    expect(JSON.stringify(plan.data)).toContain('sem verificar o certificado do servidor')

    await clearReviewMarks(dir, ['hml'])
    const run = await call(server, 'execute_dry_run', { connectorId: 'hml', environmentIds: ['hml'], request: { endpointId: 'saude' } })
    expect(run.isError, JSON.stringify(run.data)).toBe(false)
    expect(http.sent[0]?.insecure, JSON.stringify(run.data)).toBe(true)
    expect(JSON.stringify(run.data)).toContain('certificado do servidor não verificado')
  })

  it('insecureTls num fluxo de requisição marca o fluxo, e o endpoint dele espera a revisão', async () => {
    const dir = workspace({
      'flows/hml.flow.vvpost.json': { id: 'hml', name: 'HML', defaults: { baseUrl: 'https://hml.exemplo.com' }, nodes: [] },
      'environments/hml.env.json': { id: 'hml', name: 'Homologação', variables: {} }
    })
    const http = fakeHttp()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const flow = {
      id: 'hml.saude',
      name: 'Saúde',
      extends: 'hml',
      nodes: [{ id: 'request', name: 'Saude', type: 'request', request: { method: 'GET', url: '/saude', insecureTls: true } }],
      scenarios: [scenario]
    }
    const edit = await call(server, 'edit_project', { ops: [{ op: 'upsertFlow', flow }] })
    expect(edit.isError).toBe(false)
    expect(JSON.stringify(edit.data.review)).toContain('hml.saude')

    const blocked = await call(server, 'execute_dry_run', { connectorId: 'hml', environmentIds: ['hml'] })
    expect(blocked.isError).toBe(true)
    expect(blocked.data.error).toContain('hml.saude')
    expect(http.sent).toEqual([])

    await clearReviewMarks(dir, ['flow:hml.saude'])
    const run = await call(server, 'execute_dry_run', { connectorId: 'hml', environmentIds: ['hml'] })
    expect(run.data.totals).toMatchObject({ passed: 1 })
    expect(http.sent[0]!.insecure).toBe(true)
  })
})
