import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { createMcpServer, type JsonRpcResponse, type McpServer } from '../src/main/mcp/server'
import type { McpAppSettings } from '../src/main/mcp/settings-tool'

/** A central muda as configurações do app pelo app_settings (plano do chat central, fatia 3). */
const dir = mkdtempSync(join(tmpdir(), 'vvpost-mcp-settings-'))
const http = createHttpDispatcher()
afterAll(async () => {
  await http.close()
  rmSync(dir, { recursive: true, force: true })
})
let nextId = 1
const call = async (server: McpServer, args: Record<string, unknown>) => {
  const res = (await server.handle({ jsonrpc: '2.0', id: nextId++, method: 'tools/call', params: { name: 'app_settings', arguments: args } })) as JsonRpcResponse
  const r = res.result as { content: { text: string }[]; structuredContent?: unknown; isError?: boolean }
  return { error: !!r.isError, body: r.structuredContent ?? JSON.parse(r.content[0]!.text) } as { error: boolean; body: any }
}

function fakeSettings() {
  const state: Record<string, unknown> = { history: { maxRuns: 500, maxAgeDays: 30 }, mock_server: { status: 'off' } }
  const sets: [string, unknown][] = []
  const settings: McpAppSettings = {
    list: async () => Object.entries(state).map(([key, value]) => ({ key, description: key, value })),
    set: async (key, value) => {
      sets.push([key, value])
      if (key === 'mock_server' && typeof value !== 'boolean' && typeof (value as { enabled?: unknown }).enabled !== 'boolean') throw new Error('Use true ou false.')
      state[key] = value
      return value
    }
  }
  return { settings, sets }
}

describe('app_settings', () => {
  it('lista as configurações com o valor de agora e grava mesclando o objeto', async () => {
    const { settings, sets } = fakeSettings()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), settings, profile: 'orchestrator' })
    const listed = await call(server, {})
    expect(listed.body.settings.map((s: { key: string }) => s.key)).toEqual(['history', 'mock_server'])
    const saved = await call(server, { key: 'history', value: { maxRuns: 2000 } })
    expect(saved.error).toBe(false)
    expect(sets).toEqual([['history', { maxRuns: 2000, maxAgeDays: 30 }]])
  })

  it('chave desconhecida e valor recusado voltam como erro com o que fazer', async () => {
    const { settings } = fakeSettings()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine(), settings })
    const unknown = await call(server, { key: 'proxy', value: { url: 'http://x' } })
    expect(unknown.error).toBe(true)
    expect(JSON.stringify(unknown.body)).toContain('history')
    const bad = await call(server, { key: 'mock_server', value: 'sim' })
    expect(bad.error).toBe(true)
  })

  it('sem as configurações do app (o mcp.js do terminal), a ferramenta nem aparece', async () => {
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
    const res = (await server.handle({ jsonrpc: '2.0', id: nextId++, method: 'tools/list' })) as JsonRpcResponse
    expect((res.result as { tools: { name: string }[] }).tools.map((t) => t.name)).not.toContain('app_settings')
  })
})
