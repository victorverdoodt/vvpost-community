import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, createWriteStream } from 'node:fs'
import { PassThrough } from 'node:stream'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createExportWriter, type ExportFormat } from '@vvpost/core/database/export'
import { exportQuery } from '@vvpost/core/database/export-query'
import { databaseChunkMasker } from '@vvpost/core/database/gate'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { readArchive } from '@vvpost/core/plugins/archive'
import { PluginManager } from '@vvpost/core/plugins/manager'

/** O unzip do sistema confere o .xlsx por fora (não há no Windows do CI: lá, só a leitura do VVPost). */
const hasUnzip = (() => {
  try {
    execFileSync('unzip', ['-v'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

async function render(format: ExportFormat, batches: unknown[][][], options = {}): Promise<Buffer> {
  const out = new PassThrough()
  const parts: Buffer[] = []
  out.on('data', (c: Buffer) => parts.push(c))
  const w = createExportWriter(format, out, options)
  await w.fields([{ name: 'id', type: 'int4' }, { name: 'nome' }, { name: 'obs' }])
  for (const rows of batches) await w.rows(rows)
  await w.end()
  out.end()
  return Buffer.concat(parts)
}

const rows = [
  [1, 'Ana, "a"', null],
  [2, "D'Ávila", { a: 1 }],
  [3, 'linha\nnova', true]
]

describe('formatos da exportação', () => {
  it('csv com aspas só quando precisa, tsv sem quebrar a linha', async () => {
    expect((await render('csv', [rows.slice(0, 2), rows.slice(2)])).toString()).toBe(
      'id,nome,obs\r\n1,"Ana, ""a""",\r\n2,D\'Ávila,"{""a"":1}"\r\n3,"linha\nnova",true\r\n'
    )
    expect((await render('csv', [rows.slice(0, 1)], { delimiter: ';', bom: true })).toString()).toBe('\uFEFFid;nome;obs\r\n1;"Ana, ""a""";\r\n')
    expect((await render('tsv', [rows])).toString()).toBe('id\tnome\tobs\r\n1\tAna, "a"\t\r\n2\tD\'Ávila\t{"a":1}\r\n3\tlinha nova\ttrue\r\n')
  })

  it('json é uma lista válida mesmo vazia; jsonl uma linha por objeto', async () => {
    expect(JSON.parse((await render('json', [rows.slice(0, 1), rows.slice(1)])).toString())).toEqual([
      { id: 1, nome: 'Ana, "a"', obs: null },
      { id: 2, nome: "D'Ávila", obs: { a: 1 } },
      { id: 3, nome: 'linha\nnova', obs: true }
    ])
    expect(JSON.parse((await render('json', [])).toString())).toEqual([])
    expect((await render('jsonl', [rows.slice(0, 1)])).toString()).toBe('{"id":1,"nome":"Ana, \\"a\\"","obs":null}\n')
  })

  it('INSERT com literais escapados e markdown com a barra escapada', async () => {
    expect((await render('sql', [rows], { table: 'public.Clientes' })).toString()).toBe(
      [
        'INSERT INTO public."Clientes" (id, nome, obs) VALUES (1, \'Ana, "a"\', NULL);',
        "INSERT INTO public.\"Clientes\" (id, nome, obs) VALUES (2, 'D''Ávila', '{\"a\":1}');",
        "INSERT INTO public.\"Clientes\" (id, nome, obs) VALUES (3, 'linha\nnova', TRUE);",
        ''
      ].join('\n')
    )
    expect((await render('markdown', [[[1, 'a|b', null]]])).toString()).toBe('| id | nome | obs |\n| --- | --- | --- |\n| 1 | a\\|b | NULL |\n')
  })

  it('xlsx é um .zip que abre, com texto, número, vazio e a primeira linha congelada', async () => {
    const buf = await render('xlsx', [rows.slice(0, 2), rows.slice(2)])
    const files = Object.fromEntries(readArchive(buf, { maxFiles: 20, maxBytes: 10_000_000 }).map((e) => [e.path, e.data.toString('utf8')]))
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'])
    const sheet = files['xl/worksheets/sheet1.xml']!
    expect(sheet).toContain('state="frozen"')
    expect(sheet).toContain('<row><c><v>1</v></c><c t="inlineStr"><is><t xml:space="preserve">Ana, &quot;a&quot;</t></is></c><c/></row>')
    expect(sheet).toContain('<c t="b"><v>1</v></c>')
    // O unzip do sistema também lê (CRC e tamanhos no data descriptor).
    if (!hasUnzip) return
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-xlsx-'))
    try {
      writeFileSync(join(dir, 'r.xlsx'), buf)
      expect(execFileSync('unzip', ['-t', join(dir, 'r.xlsx')]).toString()).toContain('No errors detected')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('a máscara do lote troca a coluna de dado pessoal e corta a linha na largura das colunas', () => {
    const mask = databaseChunkMasker()
    expect(mask({ fields: [{ name: 'id', type: 'int4' }, { name: 'cpf' }, { name: 'email_contato' }] })).toEqual({
      fields: [{ name: 'id', type: 'int4' }, { name: 'cpf' }, { name: 'email_contato' }],
      masked: ['cpf', 'email_contato']
    })
    expect(mask({ rows: [[1, '000.000.000-00', null, 'sobra']] })).toEqual({ rows: [[1, '[REDACTED_PII:cpf]', null]] })
  })
})

/** Exportação aos poucos contra um Postgres de verdade (VVPOST_TEST_PG), pelo driver de drivers/. */
const PG = process.env['VVPOST_TEST_PG']
const DRIVERS = join(dirname(fileURLToPath(import.meta.url)), '..', 'drivers')

describe.skipIf(!PG)('exportação do Postgres', () => {
  let ws: string
  let userData: string
  let manager: PluginManager
  const http = createHttpDispatcher()

  beforeAll(() => {
    const url = new URL(PG!)
    ws = mkdtempSync(join(tmpdir(), 'vvpost-exp-ws-'))
    userData = mkdtempSync(join(tmpdir(), 'vvpost-exp-ud-'))
    manager = new PluginManager({ officialDir: DRIVERS, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    const write = (path: string, data: unknown) => {
      mkdirSync(dirname(join(ws, path)), { recursive: true })
      writeFileSync(join(ws, path), JSON.stringify(data))
    }
    write('connectors/db.connector.vvpost.json', {
      id: 'db.app',
      name: 'Banco',
      version: '1.0.0',
      config: {
        baseUrl: `postgres://{{DB_HOST}}:${url.port || 5432}${url.pathname}${url.search}`,
        auth: { type: 'basic', username: decodeURIComponent(url.username), password: '{{DB_PASSWORD}}' }
      }
    })
    write('environments/dev.env.json', {
      id: 'dev',
      name: 'Dev',
      variables: { DB_HOST: { type: 'string', value: url.hostname }, DB_PASSWORD: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } },
      // O limite de linhas e o tempo valem para a grade; a exportação passa do limite, e o tempo vale por lote.
      database: { rowLimit: 10, timeoutMs: 5000, allowWrite: true }
    })
    write('.vvpost/secrets.local.json', { dev: { DB_PASSWORD: decodeURIComponent(url.password) } })
  })

  afterAll(async () => {
    await manager.shutdown()
    rmSync(ws, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  })

  const run = async (sql: string, format: ExportFormat, file: string, params?: Record<string, unknown>) => {
    const out = createWriteStream(file)
    const progress: number[] = []
    const r = await exportQuery(
      { id: 'exp', adapter: 'postgres', connectorId: 'db.app', environmentId: 'dev', config: { sql, ...(params && { params }) } },
      { workspace: await loadWorkspace(ws), auth: createAuthEngine(), http, plugins: await manager.runner() },
      { format, out, onProgress: (n) => progress.push(n) }
    )
    await new Promise<void>((ok) => out.end(ok))
    return { r, progress }
  }

  it('passa do limite de linhas em lotes, com o cpf mascarado no arquivo', async () => {
    const file = join(userData, 'r.csv')
    const { r, progress } = await run("select g as id, 'P' || g as nome, '000.000.000-0' || (g % 10) as cpf from generate_series(1, :n::int) g", 'csv', file, { n: 50_000 })
    expect(r).toMatchObject({ ok: true, rows: 50_000, masked: ['cpf'] })
    expect(progress.length).toBeGreaterThan(10)
    const lines = readFileSync(file, 'utf8').trimEnd().split('\r\n')
    expect(lines).toHaveLength(50_001)
    expect(lines[0]).toBe('id,nome,cpf')
    expect(lines[50_000]).toBe('50000,P50000,[REDACTED_PII:cpf]')
  })

  it('xlsx de verdade, consulta vazia e erro do banco no meio', async () => {
    const xlsx = join(userData, 'r.xlsx')
    expect((await run('select g as n from generate_series(1, 3000) g', 'xlsx', xlsx)).r).toMatchObject({ ok: true, rows: 3000 })
    if (hasUnzip) expect(execFileSync('unzip', ['-t', xlsx]).toString()).toContain('No errors detected')
    expect(readArchive(readFileSync(xlsx), { maxFiles: 20, maxBytes: 50_000_000 }).find((e) => e.path === 'xl/worksheets/sheet1.xml')?.data.toString()).toContain('<v>3000</v>')
    const empty = join(userData, 'vazio.json')
    expect((await run('select 1 as n where false', 'json', empty)).r).toMatchObject({ ok: true, rows: 0 })
    expect(JSON.parse(readFileSync(empty, 'utf8'))).toEqual([])
    // Divisão por zero na linha 5000: o que já foi gravado fica, e o erro volta.
    const broken = await run('select 1 / (5000 - g) as x from generate_series(1, 6000) g', 'jsonl', join(userData, 'erro.jsonl'))
    expect(broken.r.ok).toBe(false)
    if (!broken.r.ok) expect(broken.r.error.message).toContain('division by zero')
  })

  it('exportar um comando que escreve é recusado antes do banco', async () => {
    const { r } = await run('delete from pg_temp.nada', 'csv', join(userData, 'x.csv'))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.message).toContain('exportar vale só para consulta que lê')
  })
})
