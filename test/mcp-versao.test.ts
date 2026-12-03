import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'

// Subir a versão da API: o patchFlow no fluxo-base do conector funciona, e a versão do documento acompanha.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

describe('versão da API', () => {
  it('patchFlow no conector de fluxos sobe a versão, e o documento que estava na mesma versão vai junto', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-versao-'))
    dirs.push(dir)
    cpSync(join(__dirname, '../bench/agentes/vvpost/api'), dir, { recursive: true })
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'edit_project', arguments: { ops: [{ op: 'patchFlow', id: 'loja-api', set: { version: '2.0.0' } }] } } })) as {
      result: { content: { text: string }[] }
    }
    const data = JSON.parse(res.result.content[0]!.text)
    expect(data.ok, res.result.content[0]!.text).toBe(true)
    expect(data.docsVersion).toEqual({ from: '1.3.0', to: '2.0.0' })
    expect(JSON.parse(readFileSync(join(dir, 'flows/loja-api/loja-api.flow.vvpost.json'), 'utf8')).version).toBe('2.0.0')
    expect(JSON.parse(readFileSync(join(dir, 'vvpost.docs.json'), 'utf8')).version).toBe('2.0.0')
  })
})
