import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyProjectOps } from '../src/main/project'
import { endpointAliases } from '../src/main/project/apply'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** O projeto do VVPost do benchmark de agentes, onde os chutes foram vistos (trocar-dependencia, 05/12). */
function loja(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-aliases-'))
  dirs.push(dir)
  cpSync(join(__dirname, '../bench/agentes/vvpost/api'), dir, { recursive: true })
  return dir
}

describe('endpoint: os nomes que os agentes chutam', () => {
  it('url, a URL inteira e os campos dentro de request viram o endpoint do VVPost', () => {
    const a: Record<string, unknown> = { id: 'a', name: 'A', method: 'post', url: '/v2/envios' }
    endpointAliases(a)
    expect(a).toEqual({ id: 'a', name: 'A', method: 'POST', path: '/v2/envios' })
    const b: Record<string, unknown> = { id: 'b', name: 'B', request: { method: 'GET', url: 'https://api.exemplo.com/v1/itens?ativo=1', body: { x: 1 } } }
    endpointAliases(b)
    expect(b).toEqual({ id: 'b', name: 'B', method: 'GET', path: '/v1/itens?ativo=1', body: { x: 1 } })
    const c: Record<string, unknown> = { id: 'c', name: 'C', method: 'GET', path: '/certo', url: '/outro' }
    endpointAliases(c)
    expect(c['path']).toBe('/certo')
  })

  it('regressão trocar-dependencia: upsertEndpoint com url grava num fluxo-base sem volta de validação', async () => {
    const dir = loja()
    const r = await applyProjectOps(dir, [
      {
        op: 'upsertEndpoint',
        connectorId: 'transnorte',
        endpoint: { id: 'novo', name: 'Novo', method: 'POST', url: '/v2/envios', body: { destino: '1' } }
      } as never
    ])
    expect(r.errors).toEqual([])
    const files = r.changes.map((c) => c.path)
    const file = files.find((f) => f.includes('novo'))!
    const flow = JSON.parse(readFileSync(join(dir, file), 'utf8'))
    expect(JSON.stringify(flow)).toContain('/v2/envios')
  })

  it('upsertConnector com endpoints em url também', async () => {
    const dir = loja()
    const r = await applyProjectOps(dir, [
      {
        op: 'upsertConnector',
        connector: { id: 'zap', name: 'Zap', config: { baseUrl: 'https://api.zap.example' }, endpoints: [{ id: 'enviar', name: 'Enviar', method: 'POST', url: '/v2/envios' }] }
      } as never
    ])
    expect(r.errors).toEqual([])
  })
})
