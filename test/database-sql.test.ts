import { describe, expect, it } from 'vitest'
import { bindParams, checkSql } from '@vvpost/core/database/sql'
import { finishDatabaseResult, prepareDatabaseCall, sensitiveColumn, DatabaseDenied } from '@vvpost/core/database/gate'
import { ConfigError } from '@vvpost/core/connectors/errors'
import type { Environment } from '@vvpost/schemas'

const scope = { values: new Map([['CLINICA', '7']]), missingSecrets: new Set<string>(), environment: 'env.dev', definedIn: new Map() }
const env = (extra: Partial<Environment> = {}): Environment => ({ id: 'env.dev', name: 'Dev', variables: {}, ...extra })
const prepare = (sql: string, params?: unknown, environment: Environment | undefined = env(), config: Record<string, unknown> = {}) =>
  prepareDatabaseCall({ driver: { engine: 'postgres' }, config: { sql, ...(params !== undefined && { params }), ...config }, environment, scope, tainted: new Set() })

describe('SQL conferido antes do banco', () => {
  it('leitura: select, with, values, explain, show; com strings, comentários e dollar quoting que parecem escrita', () => {
    for (const sql of [
      'select * from pedidos',
      "SELECT 'delete from x; drop table y' as texto -- update z\n",
      'with ultimos as (select id from pedidos order by id desc limit 5) select * from ultimos',
      'select $$ insert into a $$, "update" from t',
      'select p.update, x as delete from t p',
      'explain select 1',
      'show search_path',
      'values (1), (2)',
      '/* drop /* aninhado */ table */ select 1;'
    ]) {
      expect(checkSql(sql), sql).toMatchObject({ kind: 'read', statements: 1 })
    }
  })

  it('escrita: DML, DDL, CTE com escrita, SELECT INTO, FOR UPDATE, EXPLAIN ANALYZE e sessão', () => {
    const cases: [string, string][] = [
      ['insert into t values (1)', 'INSERT'],
      ['UPDATE t set a = 1', 'UPDATE'],
      ['with x as (delete from t returning *) select * from x', 'DELETE'],
      ['select * into copia from t', 'SELECT INTO'],
      ['select * from t for update', 'FOR UPDATE'],
      ['explain analyze delete from t', 'EXPLAIN ANALYZE'],
      ['set role admin', 'SET'],
      ['create table x (id int)', 'CREATE'],
      ['call limpar()', 'CALL'],
      ['begin', 'BEGIN']
    ]
    for (const [sql, reason] of cases) expect(checkSql(sql), sql).toMatchObject({ kind: 'write', reason })
  })

  it('conta os comandos: ; dentro de string não separa, ; no fim não conta', () => {
    expect(checkSql('select 1;').statements).toBe(1)
    expect(checkSql("select ';'; select 2").statements).toBe(2)
    expect(checkSql('select 1; delete from t').statements).toBe(2)
  })

  it(':nome vira $n (repetido reaproveita), ::cast fica, e ? no estilo question', () => {
    expect(bindParams('select * from t where a = :a and b = :b::int or a = :a', { a: 1, b: '2' })).toEqual({
      sql: 'select * from t where a = $1 and b = $2::int or a = $1',
      values: [1, '2']
    })
    expect(bindParams('select :a, :b, :a', { a: 1, b: 2 }, 'question')).toEqual({ sql: 'select ?, ?, ?', values: [1, 2, 1] })
    expect(bindParams("select ':nao' from t where x = :x", { x: 1 }).sql).toBe("select ':nao' from t where x = $1")
    expect(bindParams('select $1', [5])).toEqual({ sql: 'select $1', values: [5] })
    expect(() => bindParams('select :a', {})).toThrow(/parâmetro sem valor: :a/)
    expect(() => bindParams('select 1', { a: 1 })).toThrow(/não usado no SQL: a/)
  })
})

describe('porta do driver de banco', () => {
  it('leitura sai só leitura, com o limite e o tempo do ambiente e {{VAR}} só nos parâmetros', () => {
    const { call } = prepare('select * from pacientes where clinica_id = :clinica', { clinica: '{{CLINICA}}' }, env({ database: { rowLimit: 50, timeoutMs: 3000 } }), { rowLimit: 500 })
    expect(call).toEqual({ engine: 'postgres', sql: 'select * from pacientes where clinica_id = $1', values: ['7'], readOnly: true, rowLimit: 50, timeoutMs: 3000 })
    expect(prepare('select 1').call).toMatchObject({ rowLimit: 200, timeoutMs: 10_000 })
  })

  it('{{...}} no texto do SQL, mais de um comando e SQL vazio são erro de configuração', () => {
    expect(() => prepare("select * from t where id = '{{ID}}'")).toThrow(ConfigError)
    expect(() => prepare('select 1; select 2')).toThrow(/um comando por consulta/)
    expect(() => prepare('  -- nada\n')).toThrow(/não tem SQL/)
  })

  it('escrita só com allowWrite, e nunca em ambiente protegido', () => {
    expect(() => prepare('delete from t')).toThrow(DatabaseDenied)
    expect(() => prepare('delete from t')).toThrow(/não libera escrita/)
    expect(prepare('delete from t where id = :id', { id: 1 }, env({ database: { allowWrite: true } })).call.readOnly).toBe(false)
    const prod = env({ id: 'env.prod', name: 'Produção', database: { allowWrite: true } })
    expect(() => prepare('update t set a = 1', undefined, prod)).toThrow(/protegido/)
    expect(prepare('select 1', undefined, prod).call.readOnly).toBe(true)
    expect(() => prepare('delete from t', undefined, env({ protected: true, database: { allowWrite: true } }))).toThrow(DatabaseDenied)
  })

  it('colunas de dado pessoal mascaradas pelo nome e pelas marcas do projeto; linhas cortadas no limite', () => {
    expect(['cpf', 'email_contato', 'data_nascimento', 'telefone_celular', 'endereco', 'CPF'].map((c) => sensitiveColumn(c))).toEqual([
      'cpf',
      'email',
      'birthDate',
      'phone',
      'address',
      'cpf'
    ])
    expect(sensitiveColumn('status')).toBeUndefined()
    const call = { engine: 'postgres', sql: '', values: [], readOnly: true, rowLimit: 2, timeoutMs: 1000 }
    const result = finishDatabaseResult(
      {
        rows: [
          { id: 1, cpf: '123', nome_social: 'Ana', obs: null },
          { id: 2, cpf: null, nome_social: 'Bia', obs: 'x' },
          { id: 3, cpf: '9', nome_social: 'Cris', obs: 'y' }
        ],
        fields: [{ name: 'id', type: 'int4' }, { name: 'cpf', type: 'text' }, { name: 'nome_social', type: 'text' }, { name: 'obs' }],
        rowCount: 3,
        command: 'SELECT'
      },
      call,
      new Map([['nomesocial', 'name' as const]])
    )
    expect(result.rows).toEqual([
      { id: 1, cpf: '[REDACTED_PII:cpf]', nome_social: '[REDACTED_PII:name]', obs: null },
      { id: 2, cpf: null, nome_social: '[REDACTED_PII:name]', obs: 'x' }
    ])
    expect(result).toMatchObject({ truncated: true, rowCount: 3, masked: ['cpf', 'nome_social'], command: 'SELECT' })
  })
})
