// O produto sem o modo legado da suíte (test/setup-legacy-json.ts): o projeto é só .obk. O JSON de conector, fluxo,
// ambiente e schema fica fora do catálogo, com um aviso que aponta a conversão, e todo arquivo novo nasce em .obk.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows, saveFlow } from '@vvpost/core/flows/workspace'
import { saveConnector } from '@vvpost/core/connectors/edit'
import { applyProjectOps } from '../src/main/project/apply'
import { migrateToObk } from '../src/main/project/migrate-obk'

let dir: string
let legacy: string | undefined

const put = (path: string, data: unknown) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

const connector = { id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: '{{BASE_URL}}' }, endpoints: [{ id: 'ping', name: 'Ping', method: 'GET', path: '/ping' }] }
const environment = { id: 'dev', name: 'Dev', variables: { BASE_URL: { type: 'string', value: 'http://localhost' } } }
const flow = { id: 'flow.total', name: 'Total', nodes: [{ id: 'a', name: 'A', type: 'request', request: { connector: 'loja', endpoint: 'ping' } }] }

beforeEach(() => {
  legacy = process.env['VVPOST_LEGACY_JSON']
  delete process.env['VVPOST_LEGACY_JSON']
  dir = mkdtempSync(join(tmpdir(), 'vvpost-obk-only-'))
})
afterEach(() => {
  if (legacy === undefined) delete process.env['VVPOST_LEGACY_JSON']
  else process.env['VVPOST_LEGACY_JSON'] = legacy
  rmSync(dir, { recursive: true, force: true })
})

describe('projeto só em .obk', () => {
  it('não abre o JSON do projeto: fica fora do catálogo, com um aviso só que aponta a conversão', async () => {
    put('connectors/loja.connector.vvpost.json', connector)
    put('environments/dev.env.json', environment)
    put('flows/total.flow.vvpost.json', flow)
    const ws = await loadWorkspace(dir)
    expect(ws.connectors.size).toBe(0)
    expect(ws.environments.size).toBe(0)
    expect(ws.retiredJson?.sort()).toEqual(['connectors/loja.connector.vvpost.json', 'environments/dev.env.json', 'flows/total.flow.vvpost.json'])
    const notices = ws.issues.filter((i) => /migrate --obk/.test(i.message))
    expect(notices).toHaveLength(1)
    expect(notices[0]!.message).toMatch(/^3 /)
    expect((await loadFlows(dir)).flows).toHaveLength(0)
  })

  it('migrate --obk traz o projeto de volta ao catálogo, sem perda', async () => {
    put('connectors/loja.connector.vvpost.json', connector)
    put('environments/dev.env.json', environment)
    put('flows/total.flow.vvpost.json', flow)
    const result = await migrateToObk(dir)
    expect(result.skipped).toEqual([])
    const ws = await loadWorkspace(dir)
    expect(ws.retiredJson ?? []).toEqual([])
    expect(ws.connectors.get('loja')?.endpoints?.[0]?.path).toBe('/ping')
    expect(ws.environments.get('dev')?.variables['BASE_URL']?.value).toBe('http://localhost')
    expect((await loadFlows(dir)).flows.map((f) => f.file)).toEqual(['flows/total.flow.obk'])
    expect(existsSync(join(dir, 'connectors/loja.connector.vvpost.json'))).toBe(false)
  })

  it('o arquivo novo nasce em .obk: pelo app (saveFlow, saveConnector) e pelo lote do MCP', async () => {
    expect((await saveFlow(dir, flow as never)).file).toMatch(/\.flow\.obk$/)
    expect((await saveConnector(dir, connector as never)).file).toMatch(/\.connector\.obk$/)
    const r = await applyProjectOps(dir, [{ op: 'upsertEnvironment', environment: { id: 'hml', name: 'Homologação' } }])
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(existsSync(join(dir, 'environments/hml.env.obk'))).toBe(true)
    expect(existsSync(join(dir, 'environments/hml.env.json'))).toBe(false)
    expect(readFileSync(join(dir, 'environments/hml.env.obk'), 'utf8')).toMatch(/^openbackend 1/)
  })

  it('recusa gravar por cima de um JSON do projeto', async () => {
    await expect(saveFlow(dir, flow as never, 'flows/total.flow.vvpost.json')).rejects.toThrow(/migrate --obk/)
    await expect(saveConnector(dir, connector as never, 'connectors/loja.connector.vvpost.json')).rejects.toThrow(/migrate --obk/)
  })
})
