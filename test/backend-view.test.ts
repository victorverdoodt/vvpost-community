import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { backendApply, backendOverview } from '../src/main/backend-view'

// A aba Backend da Documentação (contrato do backend, etapa 6): a cobertura do backend e o contrato pelo app, com os
// mesmos passos do vvpost backend do terminal. Antes, ver o que faltava citar e pôr o contrato em dia só pelo CLI.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function write(dir: string, files: Record<string, string>) {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), text)
  }
}

const JOBS = (names: string[]) => names.map((n) => `agendar('${n}')`).join('\n') + '\n'

function setup(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-backend-view-'))
  dirs.push(dir)
  mkdirSync(join(dir, '.git'))
  write(dir, {
    'vvpost.docs.json': JSON.stringify({ facts: { patterns: [{ kind: 'tarefa', regex: "agendar\\('([\\w-]+)'\\)", files: 'src/**/*.js' }] } }),
    'src/tarefas.js': JOBS(['limpeza', 'relatorio']),
    'docs/projeto.md': '# Projeto\n\nA `tarefa:limpeza` roda à noite. O relatorio sai de manhã.\n'
  })
  return dir
}

describe('aba Backend', () => {
  it('cobertura por tipo de fato, com o citado, o só mencionado e o ausente', async () => {
    const dir = setup()
    write(dir, { 'src/tarefas.js': JOBS(['limpeza', 'relatorio', 'backup']) })
    const o = await backendOverview(dir, await loadWorkspace(dir))
    const k = o.coverage.kinds.find((x) => x.kind === 'tarefa')
    expect(k).toMatchObject({ total: 3, cited: 1, mentioned: 1, missing: 1 })
    expect(k!.uncovered.map((f) => [f.name, f.state])).toEqual([
      ['backup', 'missing'],
      ['relatorio', 'mentioned']
    ])
    expect(k!.uncovered[0]).toMatchObject({ file: 'src/tarefas.js', line: 3 })
    expect(o.coverage.pages).toBe(1)
    expect(o.contract).toBeNull()
    expect(o.sync).toBeNull()
  })

  it('cria o contrato com o código, mostra o que o código mudou e põe em dia sem tocar no escrito à mão', async () => {
    const dir = setup()
    const init = await backendApply(dir, 'init')
    expect(init).toMatchObject({ action: 'init', objects: 2 })
    const contract = readFileSync(join(dir, 'contrato.obk'), 'utf8')
    expect(contract).toContain('tarefa limpeza')

    // Uma pessoa escreve por cima: um objeto declarado à mão, que o sync nunca tira.
    writeFileSync(join(dir, 'contrato.obk'), `${contract.trimEnd()}\ntarefa fila-de-outro-time "A fila do time de pagamentos" origin=declared\n`)
    let o = await backendOverview(dir, await loadWorkspace(dir))
    expect(o.contract?.files).toEqual(['contrato.obk'])
    expect(o.contract?.kinds).toEqual([expect.objectContaining({ kind: 'tarefa', total: 3, extracted: 2, declared: 1 })])
    const declared = o.contract!.kinds[0]!.objects.find((x) => x.name === 'fila-de-outro-time')
    expect(declared).toMatchObject({ origin: 'declared', summary: 'A fila do time de pagamentos' })
    expect(o.contract!.kinds[0]!.objects.find((x) => x.name === 'limpeza')).toMatchObject({ origin: 'extracted', source: { file: 'src/tarefas.js', line: 1 } })
    expect(o.sync).toEqual({ changes: [], warnings: [] })

    // O código troca uma tarefa por duas: o sync aponta sem gravar.
    write(dir, { 'src/tarefas.js': JOBS(['limpeza', 'backup', 'arquivo']) })
    o = await backendOverview(dir, await loadWorkspace(dir))
    expect(o.sync?.changes.map((c) => [c.change, c.name])).toEqual([
      ['stale', 'relatorio'],
      ['added', 'backup'],
      ['added', 'arquivo']
    ])
    expect(readFileSync(join(dir, 'contrato.obk'), 'utf8')).not.toContain('backup')

    const sync = await backendApply(dir, 'sync')
    expect(sync.changes.map((c) => c.change)).toEqual(['stale', 'added', 'added'])
    const after = readFileSync(join(dir, 'contrato.obk'), 'utf8')
    expect(after).toContain('tarefa backup')
    expect(after).toContain('tarefa arquivo')
    expect(after).toContain('fila-de-outro-time "A fila do time de pagamentos"')
    // O que sumiu do código só é apontado: a pessoa decide tirar ou declarar.
    expect(after).toContain('tarefa relatorio')
    expect((await backendOverview(dir, await loadWorkspace(dir))).sync?.changes).toEqual([{ change: 'stale', kind: 'tarefa', name: 'relatorio', file: 'contrato.obk' }])
  })

  it('o contrato que não abre vira aviso do arquivo, sem o sync', async () => {
    const dir = setup()
    write(dir, { 'contrato.obk': 'isto não é open backend\n' })
    const o = await backendOverview(dir, await loadWorkspace(dir))
    expect(o.contract?.issues).toEqual([expect.objectContaining({ file: 'contrato.obk' })])
    expect(o.sync).toBeNull()
  })

  it('recusa ação que não existe e init sobre um contrato que já existe', async () => {
    const dir = setup()
    await expect(backendApply(dir, 'apagar' as never)).rejects.toThrow(/inválida/)
    await backendApply(dir, 'init')
    await expect(backendApply(dir, 'init')).rejects.toThrow(/backend sync/)
  })
})
