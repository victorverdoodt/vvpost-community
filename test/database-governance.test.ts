import { afterEach, describe, expect, it } from 'vitest'
import type { Environment } from '@vvpost/schemas'
import { DatabaseDenied, prepareDatabaseCall } from '@vvpost/core/database/gate'
import {
  databaseCredential,
  DatabaseCredentialError,
  recordDatabaseQuery,
  setDatabaseCredentials,
  setDatabaseObserver,
  setDatabasePolicy,
  type DatabaseQueryEvent
} from '@vvpost/core/database/governance'
import { redactStatement } from '@vvpost/core/database/sql'
import { pluginContributionDenial, setFeaturePolicy } from '@vvpost/core/policy/features'
import type { FeaturePolicySession, FeaturePolicyState } from '../src/main/enterprise/control-plane'
import { applyFeaturePolicy, databasePolicyOf, openFeaturePolicy } from '../src/main/enterprise/features'
import type { EnterpriseSecretsModule } from '../src/main/secret-engine/backend'

const scope = { values: new Map<string, string>(), missingSecrets: new Set<string>(), environment: 'env.dev', definedIn: new Map() }
const env: Environment = { id: 'env.dev', name: 'Dev', variables: {}, database: { allowWrite: true, rowLimit: 100 } }
const prepare = (sql: string, extra: { engine?: string; connectorId?: string; savedQuery?: string; rowLimit?: number } = {}) =>
  prepareDatabaseCall({
    driver: { engine: extra.engine ?? 'postgres' },
    config: { sql, ...(extra.rowLimit && { rowLimit: extra.rowLimit }) },
    environment: env,
    scope,
    tainted: new Set(),
    ...(extra.connectorId && { connectorId: extra.connectorId }),
    ...(extra.savedQuery && { savedQuery: extra.savedQuery })
  })

afterEach(() => {
  setDatabasePolicy(null)
  setDatabaseCredentials(null)
  setDatabaseObserver(null)
  setFeaturePolicy(null)
})

describe('política central dos bancos', () => {
  it('só restringe: escrita, SQL livre, banco, conector e teto de linhas', () => {
    expect(prepare('delete from t').call.readOnly).toBe(false)
    expect(prepare('select 1').call.rowLimit).toBe(100)
    setDatabasePolicy(() => ({ allowWrite: false, maxRows: 20, source: 'política da organização (cp.test/org)' }))
    expect(() => prepare('delete from t')).toThrow(DatabaseDenied)
    expect(() => prepare('delete from t')).toThrow('DELETE escreve no banco, e a política da organização (cp.test/org) não deixa escrever em banco')
    expect(prepare('select 1').call.rowLimit).toBe(20)
    expect(prepare('select 1', { rowLimit: 5 }).call.rowLimit).toBe(5)
    expect(prepare('select 1', { rowLimit: 500 }).call.rowLimit).toBe(20)

    setDatabasePolicy(() => ({ adHoc: false, source: 'política X' }))
    expect(() => prepare('select 1')).toThrow(/só deixa rodar consultas salvas/)
    expect(prepare('select 1', { savedQuery: 'pacientes.ativos' }).call.sql).toBe('select 1')

    setDatabasePolicy(() => ({ allowedEngines: ['postgres'], deniedConnectors: ['db.fin'], source: 'política X' }))
    expect(() => prepare('select 1', { engine: 'mysql' })).toThrow('o banco mysql não está liberado pela política X')
    expect(() => prepare('select 1', { connectorId: 'db.fin' })).toThrow(/conector db\.fin não está liberado para o seu papel/)
    expect(prepare('select 1', { connectorId: 'db.app' }).call.readOnly).toBe(true)

    // Uma escrita escondida no valor de um parâmetro do MongoDB também passa pela política.
    setDatabasePolicy(() => ({ allowWrite: false, source: 'política X' }))
    expect(() =>
      prepareDatabaseCall({
        driver: { engine: 'mongodb', placeholder: 'named' },
        config: { sql: 'db.pacientes.aggregate(:etapas)', params: { etapas: [{ $merge: 'copia' }] } },
        environment: env,
        scope,
        tainted: new Set()
      })
    ).toThrow(/não deixa escrever/)
  })

  it('o recurso databases desliga os drivers de banco sem desligar os outros protocolos', () => {
    setFeaturePolicy(() => ({ disabled: ['databases'], source: 'política X' }))
    expect(pluginContributionDenial('adapter', 'postgres', 'official', true)).toMatch(/Bancos de dados/)
    expect(pluginContributionDenial('adapter', 'grpc', 'official')).toBeNull()
    setFeaturePolicy(() => ({ disabled: ['protocols'], source: 'política X' }))
    expect(pluginContributionDenial('adapter', 'postgres', 'official', true)).toBeNull()
  })

  it('a sessão do Control Plane traz a política dos bancos com a origem nas mensagens', async () => {
    const at = '2026-12-01T10:00:00Z'
    expect(databasePolicyOf({ status: 'none' })).toBeNull()
    expect(databasePolicyOf({ status: 'unavailable', reason: 'sem login' })).toBeNull()
    expect(databasePolicyOf({ status: 'active', disabled: [], source: 'cp.test/org', fetchedAt: at })).toBeNull()
    const state: FeaturePolicyState = { status: 'active', disabled: [], source: 'cp.test/org', fetchedAt: at, database: { allowWrite: false, maxRows: 50 } }
    expect(databasePolicyOf(state)).toEqual({ allowWrite: false, maxRows: 50, source: 'política da organização (cp.test/org)' })

    const events: unknown[] = []
    const session: FeaturePolicySession = { state: () => state, ready: async () => state, close: async () => {} }
    const mod = {
      apiVersion: 1,
      createBackend: async () => {
        throw new Error('não usado')
      },
      audit: async () => {},
      controlPlane: { activity: (e: unknown) => void events.push(e), features: { open: async () => session } },
      databaseCredentials: async () => ({ username: 'leitor', password: 'p'.repeat(12) })
    } as unknown as EnterpriseSecretsModule
    applyFeaturePolicy(await openFeaturePolicy({ surface: 'cli' }, async () => mod))
    expect(prepare('select 1').call.rowLimit).toBe(50)
    expect(() => prepare('update t set a = 1')).toThrow(/política da organização \(cp\.test\/org\)/)
    expect((await databaseCredential({ connectorId: 'db.app', engine: 'postgres', ref: 'vault:database/creds/leitura' })).username).toBe('leitor')
    recordDatabaseQuery(event({}))
    await new Promise((r) => setTimeout(r, 0))
    expect(events).toEqual([expect.objectContaining({ kind: 'databaseQuery', surface: 'cli', statement: 'select ?', outcome: 'ok' })])
    applyFeaturePolicy(null)
    expect(prepare('select 1').call.rowLimit).toBe(100)
  })
})

describe('credencial dinâmica', () => {
  const request = { connectorId: 'db.app', environmentId: 'env.dev', engine: 'postgres', ref: 'vault:database/creds/leitura' }

  it('sem o módulo, a referência do ambiente recusa com o motivo', async () => {
    await expect(databaseCredential(request)).rejects.toThrow(DatabaseCredentialError)
    await expect(databaseCredential(request)).rejects.toThrow(/módulo VVPost Enterprise/)
  })

  it('pede ao módulo, guarda até um minuto antes de vencer e pede de novo depois', async () => {
    let now = Date.parse('2026-12-01T10:00:00Z')
    const asked: unknown[] = []
    setDatabaseCredentials(async (r) => {
      asked.push(r)
      return { username: `v-${asked.length}`, password: 'p'.repeat(12), expiresAt: new Date(now + 10 * 60_000).toISOString() }
    })
    const clock = () => now
    expect((await databaseCredential(request, clock)).username).toBe('v-1')
    expect((await databaseCredential(request, clock)).username).toBe('v-1')
    expect((await databaseCredential({ ...request, environmentId: 'env.hml' }, clock)).username).toBe('v-2')
    now += 9 * 60_000 + 1
    expect((await databaseCredential(request, clock)).username).toBe('v-3')
    expect(asked[0]).toEqual(request)
  })

  it('sem validade, não guarda; falha e resposta sem usuário viram erro de credencial', async () => {
    let n = 0
    setDatabaseCredentials(async () => ({ username: `v-${++n}`, password: '' }))
    expect((await databaseCredential(request)).username).toBe('v-1')
    expect((await databaseCredential(request)).username).toBe('v-2')
    setDatabaseCredentials(async () => {
      throw new Error('permission denied')
    })
    await expect(databaseCredential(request)).rejects.toThrow('credencial dinâmica de db.app (vault:database/creds/leitura): permission denied')
    setDatabaseCredentials(async () => ({ username: '', password: 'x' }))
    await expect(databaseCredential(request)).rejects.toThrow(/sem usuário ou senha/)
  })
})

function event(extra: Partial<DatabaseQueryEvent>): DatabaseQueryEvent {
  return {
    connectorId: 'db.app',
    environmentId: 'env.dev',
    engine: 'postgres',
    savedQuery: null,
    verb: 'select',
    access: 'read',
    statement: 'select ?',
    rows: 1,
    truncated: false,
    export: false,
    testTransaction: false,
    outcome: 'ok',
    errorCode: null,
    durationMs: 3,
    ...extra
  }
}

describe('trilha das consultas', () => {
  it('quem observa recebe o evento; um observador que falha não derruba a consulta', () => {
    const seen: DatabaseQueryEvent[] = []
    setDatabaseObserver((e) => void seen.push(e))
    recordDatabaseQuery(event({ outcome: 'denied' }))
    expect(seen.map((e) => e.outcome)).toEqual(['denied'])
    setDatabaseObserver(() => {
      throw new Error('fora do ar')
    })
    expect(() => recordDatabaseQuery(event({}))).not.toThrow()
  })

  it('o comando vai sem valores: textos, números e comentários saem, nomes e :parâmetros ficam', () => {
    expect(redactStatement("select * from t where a = 'x''y' and b = 42 and c = :id and d = $$abc$$ and e = 1.5e3 -- cpf 123\n limit 10")).toBe(
      'select * from t where a = ? and b = ? and c = :id and d = ? and e = ? limit ?'
    )
    expect(redactStatement("select x1, t2.c from t2 where n = E'a\\'b' and h = 0xFF and f = .5 /* 'x' */")).toBe('select x1, t2.c from t2 where n = ? and h = ? and f = ?')
    expect(redactStatement('select "nome" from t where x = "texto" and y = 3', 'mysql')).toBe('select ? from t where x = ? and y = ?')
    expect(redactStatement('select "nome" from t where x = 3', 'postgres')).toBe('select "nome" from t where x = ?')
    expect(redactStatement("select N'Maria', [col1] from t where id in (1, 2)", 'sqlserver')).toBe('select ?, [col1] from t where id in (?, ?)')
    expect(redactStatement("select q'[it's]' from dual where id = :id", 'oracle')).toBe('select ? from dual where id = :id')
    expect(redactStatement("db.pacientes.find({ email: 'a@b.c', idade: { $gt: 30 }, nome: :nome, r: /ab+c/i }).limit(10)", 'mongodb')).toBe(
      'db.pacientes.find({ email: ?, idade: { $gt: ? }, nome: :nome, r: ? }).limit(?)'
    )
    expect(redactStatement(`select '${'a'.repeat(10)}', ${'x, '.repeat(3000)}y`).length).toBeLessThanOrEqual(4001)
  })
})
