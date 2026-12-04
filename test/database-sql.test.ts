import { describe, expect, it } from 'vitest'
import { bindParams, checkSql, compileSqlTemplates, sqlDialect } from '@vvpost/core/database/sql'
import { compileDatabaseConfig, finishDatabaseResult, prepareDatabaseCall, sensitiveColumn, DatabaseDenied } from '@vvpost/core/database/gate'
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

  it('dialeto MySQL: barra invertida escapa nas aspas, # e -- com espaço comentam, /*! */ roda, sem dollar quoting', () => {
    expect(sqlDialect('mariadb')).toBe('mysql')
    expect(sqlDialect('mssql')).toBe('sqlserver')
    expect(sqlDialect(undefined)).toBe('postgres')
    // No Postgres a aspa depois da barra fecha o texto; no MySQL, não.
    const hidden = "select '\\'' as a from t for update -- '"
    expect(checkSql(hidden, 'mysql')).toMatchObject({ kind: 'write', reason: 'FOR UPDATE' })
    expect(checkSql("select '\\''; delete from t; -- '", 'mysql').statements).toBe(2)
    expect(checkSql("select '\\''; delete from t; -- '").statements).toBe(1)
    expect(checkSql('select "\\""; delete from t; -- "', 'mysql').statements).toBe(2)
    // 1--1 é conta no MySQL: o resto da linha é comando.
    expect(checkSql('select 1--1 into outfile x\n', 'mysql')).toMatchObject({ kind: 'write', reason: 'SELECT INTO' })
    expect(checkSql('select 1--1 into outfile x\n').kind).toBe('read')
    expect(checkSql("select 1 -- ' \n, 2", 'mysql')).toMatchObject({ kind: 'read', statements: 1 })
    expect(checkSql("select 1 # ' ; \n, 2", 'mysql')).toMatchObject({ kind: 'read', statements: 1 })
    expect(checkSql('select 1 /*! for update */', 'mysql').kind).toBe('write')
    expect(checkSql('select 1 /*M!100000 for update */', 'mysql').kind).toBe('write')
    expect(checkSql('select 1 /* for update */', 'mysql').kind).toBe('read')
    // Comentário de bloco não aninha no MySQL: o que vem depois do primeiro */ é comando.
    expect(checkSql('select 1 /* /* */ for update */', 'mysql').kind).toBe('write')
    expect(checkSql('select 1 /* /* */ for update */').kind).toBe('read')
    expect(checkSql('select $a$ ; delete from t; $a$', 'mysql').statements).toBe(3)
    expect(bindParams("select * from t where a = :a and b = 'x\\':b'", { a: 1 }, 'question', 'mysql')).toEqual({ sql: "select * from t where a = ? and b = 'x\\':b'", values: [1] })
    expect(() => compileSqlTemplates("select 'a\\' {{X}}'", 'mysql')).toThrow(/dentro de aspas/)
  })

  it('dialeto SQL Server: [colchetes] são identificador, com ]] dentro', () => {
    expect(checkSql('select [delete] from [t]]; drop table x]', 'sqlserver')).toMatchObject({ kind: 'read', statements: 1 })
    expect(checkSql('select [a]; delete from t', 'sqlserver').statements).toBe(2)
    // Sem ponto e vírgula, outro comando no T-SQL: SHUTDOWN, SET, USE no meio de uma leitura são escrita.
    expect(checkSql('select 1 as a shutdown', 'sqlserver')).toMatchObject({ kind: 'write', reason: 'SHUTDOWN' })
    expect(checkSql('select 1 set identity_insert t on', 'sqlserver')).toMatchObject({ kind: 'write', reason: 'SET' })
    expect(checkSql('select * from openquery(srv, \'select 1\')', 'sqlserver')).toMatchObject({ kind: 'write', reason: 'OPENQUERY' })
    // @variavel e #temporaria são nomes: @update não é UPDATE.
    expect(checkSql('select @update, @@rowcount, x from #delete', 'sqlserver').kind).toBe('read')
    expect(bindParams('select * from t where a = :a and b = :b or a = :a', { a: 1, b: 'x' }, 'at', 'sqlserver')).toEqual({
      sql: 'select * from t where a = @p1 and b = @p2 or a = @p1',
      values: [1, 'x']
    })
    // Fora do SQL Server o colchete não esconde nada.
    expect(checkSql('select a[1]; delete from t').statements).toBe(2)
  })

  it('MongoDB: a forma do shell e o documento do comando, leitura pela lista de comandos, parâmetros como valores', () => {
    expect(sqlDialect('mongodb+srv')).toBe('mongodb')
    expect(checkSql('db.pedidos.find({ status: :status }).sort({ criado: -1 }).limit(20)', 'mongodb')).toMatchObject({ kind: 'read', verb: 'find', statements: 1, params: ['status'] })
    expect(checkSql("{ find: 'pedidos', filter: { nome: /ana/i }, } // fim", 'mongodb')).toMatchObject({ kind: 'read', verb: 'find' })
    expect(checkSql('db.getCollection("a-b").distinct("status")', 'mongodb')).toMatchObject({ kind: 'read', verb: 'distinct' })
    expect(checkSql('db.x.updateMany({}, { $set: { a: 1 } })', 'mongodb')).toMatchObject({ kind: 'write', reason: 'update' })
    expect(checkSql('db.x.aggregate([{ $facet: { a: [{ $out: "y" }] } }])', 'mongodb')).toMatchObject({ kind: 'write', reason: '$out' })
    expect(checkSql('{ explain: { delete: "x", deletes: [] } }', 'mongodb')).toMatchObject({ kind: 'write', reason: 'delete' })
    // Texto com cara de comando é só texto.
    expect(checkSql("db.x.find({ nome: 'db.x.drop(); $merge' })", 'mongodb').kind).toBe('read')
    expect(checkSql('db.x.find(); db.y.drop()', 'mongodb').error).toMatch(/um comando por consulta/)
    expect(checkSql('db.x.find({ a: })', 'mongodb').error).toMatch(/linha 1, coluna/)
    expect(JSON.parse(bindParams('db.x.find({ _id: ObjectId(:id), d: { $gte: ISODate("2026-01-01") }, n: :n })', { id: 'ab', n: 2 }, 'named', 'mongodb').sql)).toEqual({
      find: 'x',
      filter: { _id: { $oid: 'ab' }, d: { $gte: { $date: '2026-01-01' } }, n: 2 }
    })
    expect(() => bindParams('db.x.find({ a: :a })', {}, 'named', 'mongodb')).toThrow(/parâmetro sem valor: :a/)
    expect(compileSqlTemplates('db.x.find({ c: {{CLINICA}}, n: "{{ $nodes.a.b }}" })', 'mongodb')).toEqual({
      sql: 'db.x.find({ c: :CLINICA, n: :nodes_a_b })',
      templates: { CLINICA: '{{CLINICA}}', nodes_a_b: '{{ $nodes.a.b }}' }
    })
    expect(() => compileSqlTemplates('db.x.find({ n: "a{{X}}" })', 'mongodb')).toThrow(/no meio de um texto/)
  })

  it("dialeto Oracle: q'[...]' é texto, o comentário de bloco não aninha e :1, :2 na ordem", () => {
    expect(sqlDialect('oracle')).toBe('oracle')
    expect(checkSql("select q'[it's; delete from t]' as a from dual", 'oracle')).toMatchObject({ kind: 'read', statements: 1 })
    expect(checkSql("select nq'{x'}' from dual; delete from t", 'oracle').statements).toBe(2)
    // Sem o q, a aspa do meio fecha o texto e o delete fica de fora: a trava enxerga.
    expect(checkSql("select 'it's; delete from t' from dual", 'oracle').statements).toBeGreaterThan(1)
    // No Postgres /* /* */ ainda é comentário; no Oracle o primeiro */ fecha.
    expect(checkSql('select 1 /* /* */ from dual for update', 'oracle')).toMatchObject({ kind: 'write', reason: 'FOR UPDATE' })
    expect(bindParams('select * from t where a = :a and b = :b or a = :a', { a: 1, b: 'x' }, 'colon', 'oracle')).toEqual({
      sql: 'select * from t where a = :1 and b = :2 or a = :3',
      values: [1, 'x', 1]
    })
  })
})

describe('porta do driver de banco', () => {
  it('leitura sai só leitura, com o limite e o tempo do ambiente e {{VAR}} só nos parâmetros', () => {
    const { call } = prepare('select * from pacientes where clinica_id = :clinica', { clinica: '{{CLINICA}}' }, env({ database: { rowLimit: 50, timeoutMs: 3000 } }), { rowLimit: 500 })
    expect(call).toEqual({ engine: 'postgres', sql: 'select * from pacientes where clinica_id = $1', values: ['7'], readOnly: true, rowLimit: 50, timeoutMs: 3000 })
    expect(prepare('select 1').call).toMatchObject({ rowLimit: 200, timeoutMs: 10_000 })
  })

  it('{{VAR}} no SQL compila em parâmetro: o valor vai ao banco à parte, nunca no texto do comando', () => {
    const { call } = prepare('select * from pacientes where clinica_id = {{CLINICA}} and status = :s', { s: 'ativo' })
    expect(call.sql).toBe('select * from pacientes where clinica_id = $1 and status = $2')
    expect(call.values).toEqual(['7', 'ativo'])
    // Um valor que parece SQL continua sendo só um valor.
    const evil = { ...scope, values: new Map([['CLINICA', "1; drop table pacientes"]]) }
    const r = prepareDatabaseCall({ driver: { engine: 'postgres' }, config: { sql: 'select * from p where id = {{CLINICA}}' }, environment: env(), scope: evil, tainted: new Set() })
    expect(r.call).toMatchObject({ sql: 'select * from p where id = $1', values: ['1; drop table pacientes'], readOnly: true })
    expect(() => prepare('select {{CLINICA}}', [1])).toThrow(/não uma lista/)
  })

  it('compilação: mesmo {{...}} vira o mesmo parâmetro, nome sem colidir, comentário intacto, aspas recusadas', () => {
    expect(compileSqlTemplates('select 1')).toEqual({ sql: 'select 1', templates: {} })
    expect(compileSqlTemplates('select * from t where a = {{ ID }} or b = {{ID}} and c = :ID -- {{NADA}}')).toEqual({
      sql: 'select * from t where a = :ID_2 or b = :ID_2 and c = :ID -- {{NADA}}',
      templates: { ID_2: '{{ ID }}' }
    })
    expect(compileSqlTemplates('select x from t where id = {{ $nodes.Login.data.rows[0].id }}').templates).toEqual({ nodes_Login_data_rows_0_id: '{{ $nodes.Login.data.rows[0].id }}' })
    expect(compileSqlTemplates('select a={{X}}').sql).toBe('select a=:X')
    for (const sql of ["select * from t where nome like '%{{TERMO}}%'", 'select $$ {{X}} $$', 'select "{{COL}}" from t']) {
      expect(() => compileSqlTemplates(sql), sql).toThrow(/dentro de aspas/)
    }
    expect(compileDatabaseConfig({ sql: 'select {{A}}', params: '{"b": 1}' })).toEqual({ sql: 'select :A', params: { b: 1, A: '{{A}}' } })
    expect(compileDatabaseConfig({ sql: 'select 1' })).toEqual({ sql: 'select 1' })
  })

  it('{{...}} entre aspas no SQL, mais de um comando e SQL vazio são erro de configuração', () => {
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
