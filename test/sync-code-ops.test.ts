import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Rodada de backend de 4/12 (segunda análise): com o VVPost o agente gastava de 2 a 4 chamadas a mais por tarefa para
// fechar a documentação: sync_code (pendência), ler a página para achar onde escrever, buscar o edit_project, gravar e
// outro sync_code para conferir. Agora a pendência traz a linha do vizinho, e o sync_code grava e confere numa chamada.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })

function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

const VIZINHA = '| `0002_criar_itens_pedido.sql` | Cria a tabela `itens_pedido` |'

function loja(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-sync-ops-'))
  dirs.push(dir)
  write(dir, {
    'src/db/migrations/0001_criar_pedidos.sql': 'CREATE TABLE pedidos (id text primary key);\n',
    'src/db/migrations/0002_criar_itens_pedido.sql': 'CREATE TABLE itens_pedido (id text primary key);\n',
    'api/connectors/loja.connector.vvpost.json': JSON.stringify({ id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: 'http://localhost:3000' }, endpoints: [{ id: 'listar', name: 'Lista', method: 'GET', path: '/pedidos' }] }),
    'api/schemas/Pedido.schema.json': JSON.stringify({ type: 'object', properties: { id: { type: 'string' } } }),
    'api/docs/dados.md': `# Dados\n\n| Migration | O que faz |\n| --- | --- |\n| \`0001_criar_pedidos.sql\` | Cria a tabela \`pedidos\` |\n${VIZINHA}\n`
  })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

async function mcp(dir: string) {
  const { createMcpServer } = await import('../src/main/mcp/server')
  const { createAuthEngine } = await import('@vvpost/core/connectors/auth')
  const server = createMcpServer({ workspaceDir: join(dir, 'api'), codeRepo: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
  return async (name: string, args: Record<string, unknown>) => {
    const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
    return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
  }
}

const novaMigration = (dir: string) => write(dir, { 'src/db/migrations/0003_codigo_rastreio.sql': 'ALTER TABLE pedidos ADD COLUMN codigo_rastreio text;\n' })
const linhaNova = { find: VIZINHA, replace: `${VIZINHA}\n| \`0003_codigo_rastreio.sql\` | Adiciona \`codigo_rastreio\` em \`pedidos\` |` }

describe('sync_code que grava e confere numa chamada', () => {
  it('since vazio é o mesmo que não mandar (o agente preenchia o campo e levava INVALID_REQUEST)', async () => {
    const dir = loja()
    novaMigration(dir)
    const call = await mcp(dir)
    const sem = await call('sync_code', { apply: false })
    const vazio = await call('sync_code', { apply: false, since: '' })
    expect(vazio.isError).toBe(false)
    expect(vazio.pending).toEqual(sem.pending)
    expect((await call('sync_code', { since: 3 })).isError).toBe(true)
  })

  it('a migration nova vem com a linha da página que cita a de antes (beside)', async () => {
    const dir = loja()
    novaMigration(dir)
    const r = await (await mcp(dir))('sync_code', {})
    expect(r.pending).toEqual([expect.objectContaining({ kind: 'migration', name: '0003_codigo_rastreio', beside: { file: 'api/docs/dados.md', line: 6, text: VIZINHA } })])
    expect(r.note).toContain('sync_code { ops:')
  })

  it('ops grava a página (pelo caminho que a pendência cita) e o schema, e a mesma resposta diz que terminou', async () => {
    const dir = loja()
    novaMigration(dir)
    const call = await mcp(dir)
    const r = await call('sync_code', {
      ops: [
        { op: 'writePage', path: 'api/docs/dados.md', edits: [linhaNova] },
        { op: 'setSchemaField', schema: 'Pedido', path: 'codigoRastreio', set: { type: ['string', 'null'], description: 'Código de rastreio' } }
      ]
    })
    expect(r.isError, JSON.stringify(r)).toBe(false)
    expect(r.pending).toEqual([])
    expect(r.wrote.pages).toEqual([{ file: 'docs/dados.md' }])
    expect(r.wrote.changes).toEqual([expect.objectContaining({ path: 'schemas/Pedido.schema.json', action: 'update' })])
    expect(readFileSync(join(dir, 'api/docs/dados.md'), 'utf8')).toContain('0003_codigo_rastreio.sql')
    expect(JSON.parse(readFileSync(join(dir, 'api/schemas/Pedido.schema.json'), 'utf8')).properties.codigoRastreio).toBeDefined()
  })

  it('ops com erro: nada é gravado e nada é conferido', async () => {
    const dir = loja()
    novaMigration(dir)
    const call = await mcp(dir)
    const r = await call('sync_code', { ops: [{ op: 'writePage', file: 'docs/dados.md', edits: [{ find: 'não existe na página', replace: 'x' }] }] })
    expect(r.isError).toBe(true)
    expect(r.pending).toBeUndefined()
    expect(readFileSync(join(dir, 'api/docs/dados.md'), 'utf8')).not.toContain('0003')
  })

  it('depois de um sync com pendência, a escrita pelo edit_project já diz que não sobrou nada', async () => {
    const dir = loja()
    novaMigration(dir)
    const call = await mcp(dir)
    expect((await call('sync_code', {})).pending).toHaveLength(1)
    const r = await call('edit_project', { ops: [{ op: 'writePage', file: 'dados.md', edits: [linhaNova] }] })
    expect(r.sync).toEqual({ pending: [], note: expect.stringContaining('sem outro sync_code') })
    // Sem sync aberto, a escrita não fala de sync.
    const outra = await call('edit_project', { ops: [{ op: 'writePage', file: 'dados.md', edits: [{ find: '# Dados', replace: '# Dados da Loja' }] }] })
    expect(outra.sync).toBeUndefined()
  })
})

describe('edit_project: os pedidos de ajuda e os nomes que os agentes mandam', () => {
  it('op "help", op sem op com help, op só com o nome: devolve o formato, sem erro', async () => {
    const call = await mcp(loja())
    expect(Object.keys((await call('edit_project', { ops: [{ help: ['writePage'] }] })).formats)).toEqual(['writePage'])
    expect(Object.keys((await call('edit_project', { ops: [{ op: 'setSchemaField', help: true }] })).formats)).toEqual(['setSchemaField'])
    expect(Object.keys((await call('edit_project', { help: ['patchConnector'], ops: [{ op: 'patchConnector' }] })).formats)).toEqual(['patchConnector'])
    const todas = await call('edit_project', { ops: [{ op: 'help' }] })
    expect(todas.isError).toBe(false)
    expect(todas.ops).toContain('writePage')
  })

  it('op sem um campo obrigatório é erro de validação com o formato, não INTERNAL', async () => {
    const r = await (await mcp(loja()))('edit_project', { ops: [{ op: 'patchConnector' }] })
    expect(r.code).toBe('VALIDATION')
    expect(r.formats.patchConnector).toContain('patchConnector {id, set')
  })

  it('get_source lê a página pelo nome, sem docs/ e sem .md', async () => {
    const r = await (await mcp(loja()))('get_source', { kind: 'page', id: 'dados' })
    expect(r.file).toBe('docs/dados.md')
    expect(r.markdown).toContain('# Dados')
  })
})

describe('avisos do lote com páginas (regressão F-série)', () => {
  const renome = [
    { op: 'writePage', file: 'docs/dados.md', edits: [{ find: '# Dados', replace: '# Dados da loja' }] },
    { op: 'setSchemaField', name: 'Pedido', path: 'cep', field: { type: 'string', required: true } },
    { op: 'setSchemaField', name: 'Pedido', path: 'cepEntrega', field: { type: 'string' } },
    { op: 'setSchemaField', name: 'Pedido', path: 'cep', field: null }
  ]
  const aviso = (r: { warnings?: { message: string }[] }) => (r.warnings ?? []).map((w) => w.message).join('\n')

  it('o dryRun do edit_project com writePage traz os avisos, como a gravação', async () => {
    const call = await mcp(loja())
    const dry = await call('edit_project', { dryRun: true, ops: renome })
    expect(dry.dryRun).toBe(true)
    expect(aviso(dry)).toContain('se é um renome')
  })

  it('o sync_code com ops devolve os avisos em wrote', async () => {
    const call = await mcp(loja())
    const r = await call('sync_code', { ops: renome })
    expect(aviso(r.wrote ?? {}), JSON.stringify(r)).toContain('se é um renome')
  })
})
