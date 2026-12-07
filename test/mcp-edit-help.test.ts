import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'
import { EDIT_TOOLS } from '../src/main/mcp/edit-tools'

// A descrição do edit_project traz os nomes das ops e o formato das comuns; o resto vem pelo help ou no erro.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

async function call(args: Record<string, unknown>) {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-help-'))
  dirs.push(dir)
  cpSync(join(__dirname, '../bench/agentes/vvpost/api'), dir, { recursive: true })
  const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'edit_project', arguments: args } })) as { result: { content: { text: string }[] } }
  return JSON.parse(res.result.content[0]!.text)
}

describe('edit_project: formato das ops', () => {
  it('a descrição cabe no corte de 4.096 do Claude Code e cita todas as ops', () => {
    const d = EDIT_TOOLS.find((t) => t.name === 'edit_project')!.description
    expect(d.length).toBeLessThan(2500)
    for (const op of ['deprecateEndpoint', 'renameVariable', 'upsertFlowNode', 'writePage', 'rename']) expect(d).toContain(op)
    expect(d).toContain('target: status | responseTimeMs')
  })

  it('help devolve os campos das ops sem gravar', async () => {
    const data = await call({ help: ['deprecateEndpoint', 'naoExiste'] })
    expect(data.formats.deprecateEndpoint).toContain('sunset: AAAA-MM-DD')
    expect(data.formats.naoExiste).toContain('op desconhecida')
  })

  it('nome parecido com uma op (addEndpoint, removeScenario) traz o formato da op certa', async () => {
    // Benchmark de 07/12: help com addFlow, addEndpoint, addExample... só recebia a lista de nomes e pedia de novo.
    const data = await call({ help: ['addEndpoint', 'createExample', 'removeScenario', 'UPSERTSCENARIO'] })
    expect(data.formats.addEndpoint).toMatch(/^a op é upsertEndpoint: /)
    expect(data.formats.createExample).toMatch(/^a op é upsertExample: /)
    expect(data.formats.removeScenario).toMatch(/^a op é deleteScenario: /)
    expect(data.formats.UPSERTSCENARIO).toMatch(/^a op é upsertScenario: /)
  })

  it('regressão E-grandes (limpa3): ligar objetos ou dar resumo no contrato.obk leva ao upsertBackend', async () => {
    const data = await call({ help: ['link', 'upsertLink', 'addLink', 'upsertRelation', 'setSummary', 'naoExiste'] })
    for (const n of ['link', 'upsertLink', 'addLink', 'upsertRelation', 'setSummary']) expect(data.formats[n], n).toMatch(/^a op é upsertBackend: .*addLinks/)
    expect(data.formats.naoExiste).toContain('contrato.obk')
    expect(data.formats.naoExiste).toContain('upsertBackend')
  })

  it('o erro de validação traz o formato da op errada', async () => {
    const data = await call({ ops: [{ op: 'upsertScenario', connectorId: 'loja-api', endpointId: 'nao-existe', scenario: { id: 'x', name: 'x', assertions: [] } }] })
    expect(data.ok).toBe(false)
    expect(data.formats.upsertScenario).toContain('assertions')
  })
})
