import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'

// Rodada cheia do v2 (escala-erros-exames): os códigos de erro só estavam em docs/exames.md, e o agente que leu só o
// get_api_catalog do conector respondeu "o contrato não enumera códigos". A visão do conector aponta as páginas.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function seeded(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-cita-docs-'))
  dirs.push(dir)
  const files: Record<string, string> = {
    'connectors/exames.connector.vvpost.json': JSON.stringify({ id: 'exames', name: 'Exames', version: '1.0.0', config: { baseUrl: 'https://x.exemplo.com' }, endpoints: [{ id: 'listar', name: 'Listar', method: 'GET', path: '/exames' }] }),
    'docs/exames.md': '# Exames\n\nErros: DADOS_INVALIDOS, EXAME_NAO_ENCONTRADO.\n',
    'docs/geral.md': '# Geral\n\nUsa {{> endpoint exames.listar}}.\n',
    'docs/outro.md': '# Outro\n\nNada sobre examesantigos aqui.\n'
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

describe('get_api_catalog de um conector cita as páginas de docs', () => {
  it('lista as páginas que citam o id, e só elas', async () => {
    const server = createMcpServer({ workspaceDir: seeded(), http: { cancel() {}, async send() { throw new Error('sem rede') } }, auth: createAuthEngine() })
    const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_api_catalog', arguments: { connectorId: 'exames' } } })) as {
      result: { isError: boolean; content: { text: string }[] }
    }
    const data = JSON.parse(res.result.content[0]!.text)
    expect(data.docs.pages).toEqual(['docs/exames.md', 'docs/geral.md'])
    expect(data.docs.read).toContain('search_docs')
  })
})
