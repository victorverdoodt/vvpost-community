import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { applyBackendObjectOp, contractChanges, contractDraft, ContractEditError } from '@vvpost/core/docs/facts/contract-edit'
import { searchWorkspace } from '@vvpost/core/search'
import { applyProjectOps } from '../src/main/project'

// O contrato do backend pelo MCP (pedido do Victor em 06/12, família E do benchmark v2): o edit_project muda um objeto
// do contrato.obk sem reescrever o arquivo à mão, e o search_docs acha os objetos do contrato mesmo sem o código ao lado.

const CONTRATO = [
  'openbackend 0 contrato',
  '',
  'route "GET /pedidos" "Lista os pedidos" usa->table:pedidos @src/pedidos/rotas.ts:14',
  'route "POST /pedidos" @src/pedidos/rotas.ts:30',
  'table clientes @src/db/schema.ts:40',
  'table pedidos "Os pedidos da loja" @src/db/schema.ts:8',
  ''
].join('\n')

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function projeto(texto = CONTRATO) {
  const dir = mkdtempSync(join(tmpdir(), 'contrato-edit-'))
  dirs.push(dir)
  writeFileSync(join(dir, 'contrato.obk'), texto)
  return dir
}

describe('contrato do backend: edição por objeto', () => {
  const rascunho = () => contractDraft([{ file: 'contrato.obk', text: CONTRATO }])

  it('o que o lote não tocou volta igual', () => {
    const d = rascunho()
    applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'table', name: 'clientes', summary: 'Quem compra' }, 0)
    const { changes, errors } = contractChanges(d)
    expect(errors).toEqual([])
    const antes = CONTRATO.split('\n')
    const depois = changes[0]!.text.split('\n')
    expect(depois.filter((l) => !antes.includes(l))).toEqual(['table clientes "Quem compra" @src/db/schema.ts:40'])
  })

  it('cria, mescla atributos, acrescenta e tira ligações', () => {
    const d = rascunho()
    applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'queue', name: 'auditoria', summary: 'Eventos de auditoria', attributes: { broker: 'rabbitmq' }, addLinks: [{ rel: 'produtor', to: 'route:POST /pedidos' }], source: [{ file: 'src/auditoria/fila.ts', line: 12 }] }, 0)
    applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'queue', name: 'auditoria', attributes: { durable: true, broker: null } }, 1)
    applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'route', name: 'GET /pedidos', removeLinks: [{ rel: 'usa', to: 'table:pedidos' }], addLinks: [{ rel: 'usa', to: 'table:clientes' }] }, 2)
    const fila = d.files[0]!.contract.objects!['queue']!['auditoria']!
    expect(fila).toMatchObject({ summary: 'Eventos de auditoria', attributes: { durable: true }, links: [{ rel: 'produtor', to: 'route:POST /pedidos' }], source: [{ file: 'src/auditoria/fila.ts', line: 12 }], origin: 'declared' })
    expect(d.files[0]!.contract.objects!['route']!['GET /pedidos']!.links).toEqual([{ rel: 'usa', to: 'table:clientes' }])
    expect(contractChanges(d).errors).toEqual([])
  })

  it('regressão E-grandes saleor link (limpa3): kind errado para um objeto que existe não cria outro em silêncio', () => {
    const texto = ['openbackend 0 contrato', '', 'operation "mutation orderLineDiscountRemove" @api/mutations.py:10', 'table payment_transactionevent @db/models.py:3', ''].join('\n')
    const d = contractDraft([{ file: 'contrato.obk', text: texto }])
    const erro = (() => {
      try {
        applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'mutation', name: 'orderLineDiscountRemove', addLinks: [{ rel: 'usa', to: 'table:payment_transactionevent' }] }, 0)
      } catch (e) {
        return e
      }
      return null
    })()
    expect(erro).toBeInstanceOf(ContractEditError)
    expect((erro as Error).message).toContain('operation:"mutation orderLineDiscountRemove"')
    expect(contractChanges(d).changes).toEqual([])
    // Com create: true cria mesmo, e avisa.
    const avisos = applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'mutation', name: 'orderLineDiscountRemove', create: true }, 1)
    expect(avisos.join(' ')).toContain('criou mutation:orderLineDiscountRemove')
    expect(avisos.join(' ')).toContain('tipo novo')
  })

  it('o objeto novo vem com aviso de que foi criado', () => {
    const avisos = applyBackendObjectOp(rascunho(), { op: 'upsertBackend', kind: 'table', name: 'faturas' }, 0)
    expect(avisos).toEqual(['criou table:faturas, que não estava no contrato'])
  })

  it('renomear leva as ligações junto; tirar avisa de quem ainda liga', () => {
    const d = rascunho()
    applyBackendObjectOp(d, { op: 'renameBackend', kind: 'table', name: 'pedidos', newName: 'pedidos_v2' }, 0)
    expect(d.files[0]!.contract.objects!['route']!['GET /pedidos']!.links).toEqual([{ rel: 'usa', to: 'table:pedidos_v2' }])
    expect(d.files[0]!.contract.objects!['table']!['pedidos_v2']!.source).toEqual([{ file: 'src/db/schema.ts', line: 8 }])
    expect(applyBackendObjectOp(d, { op: 'deleteBackend', kind: 'table', name: 'pedidos_v2' }, 1)).toEqual(['table:pedidos_v2 saiu, e ainda há ligação para ele em route:GET /pedidos'])
    expect(() => applyBackendObjectOp(d, { op: 'renameBackend', kind: 'table', name: 'nada', newName: 'x' }, 2)).toThrow(ContractEditError)
    expect(() => applyBackendObjectOp(d, { op: 'renameBackend', kind: 'route', name: 'GET /pedidos', newName: 'POST /pedidos' }, 3)).toThrow(/já existe/)
  })

  it('arquivo que não dá para ler recusa a edição, em vez de gravar por cima', () => {
    const d = contractDraft([{ file: 'contrato.obk', text: 'isto não é open backend\n' }])
    expect(() => applyBackendObjectOp(d, { op: 'upsertBackend', kind: 'table', name: 'x' }, 0)).toThrow(/corrija o arquivo/)
  })
})

describe('contrato do backend pelo edit_project', () => {
  it('grava o contrato.obk no lote, com dryRun e erro sem gravar', async () => {
    const dir = projeto()
    const seco = await applyProjectOps(dir, [{ op: 'upsertBackend', kind: 'table', name: 'pedidos', summary: 'Usado pela auditoria de acesso' }], { dryRun: true })
    expect(seco.ok).toBe(true)
    expect(seco.changes.map((c) => `${c.action} ${c.path}`)).toEqual(['update contrato.obk'])
    expect(readFileSync(join(dir, 'contrato.obk'), 'utf8')).toBe(CONTRATO)
    const r = await applyProjectOps(dir, [
      { op: 'upsertBackend', kind: 'table', name: 'pedidos', summary: 'Usado pela auditoria de acesso' },
      { op: 'renameBackend', kind: 'table', name: 'clientes', newName: 'clientes_v2' }
    ])
    expect(r.errors).toEqual([])
    const texto = readFileSync(join(dir, 'contrato.obk'), 'utf8')
    expect(texto).toContain('table pedidos "Usado pela auditoria de acesso" @src/db/schema.ts:8')
    expect(texto).toContain('table clientes_v2 @src/db/schema.ts:40')
    const ruim = await applyProjectOps(dir, [
      { op: 'upsertBackend', kind: 'table', name: 'novo' },
      { op: 'deleteBackend', kind: 'table', name: 'nao-existe' }
    ])
    expect(ruim.errors).toEqual([{ op: 1, message: 'table:nao-existe não está no contrato' }])
    expect(readFileSync(join(dir, 'contrato.obk'), 'utf8')).toBe(texto)
  })

  it('sem contrato, o primeiro objeto cria o contrato.obk', async () => {
    const dir = projeto()
    rmSync(join(dir, 'contrato.obk'))
    const r = await applyProjectOps(dir, [{ op: 'upsertBackend', kind: 'job', name: 'RelatorioDiario', summary: 'Fecha o dia' }])
    expect(r.changes.map((c) => `${c.action} ${c.path}`)).toEqual(['create contrato.obk'])
    expect(readFileSync(join(dir, 'contrato.obk'), 'utf8')).toContain('job RelatorioDiario "Fecha o dia" origin=declared')
  })
})

describe('contrato do backend no search_docs', () => {
  it('acha a rota e a tabela do contrato sem o código ao lado, no lugar do código (nunca no contrato)', async () => {
    const dir = projeto()
    const ws = await loadWorkspace(dir)
    const rota = (await searchWorkspace(dir, ws, 'GET /pedidos')).hits[0]!
    expect(rota).toMatchObject({ id: 'route:GET /pedidos', kind: 'fact', file: 'src/pedidos/rotas.ts', line: 14 })
    expect(rota.snippet).toContain('src/pedidos/rotas.ts:14')
    expect((await searchWorkspace(dir, ws, 'pedidos da loja')).hits.map((h) => h.id)).toContain('table:pedidos')
    expect((await searchWorkspace(dir, ws, 'src/db/schema.ts')).hits.map((h) => h.id).slice(0, 2).sort()).toEqual(['table:clientes', 'table:pedidos'])
  })
})
