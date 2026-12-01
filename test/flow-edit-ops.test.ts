import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Flow } from '@vvpost/schemas'
import { applyProjectOps } from '../src/main/project'

// As ops que mexem num fluxo sem reenviar o arquivo inteiro: sem elas, o agente lia o JSON do disco,
// editava e gravava à mão (pulando a validação, a revisão e o histórico).

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const flow: Flow = {
  id: 'pedido',
  name: 'Pedido',
  nodes: [
    { id: 'a', name: 'Primeiro', type: 'wait', wait: { ms: 1 } },
    { id: 'b', name: 'Segundo', type: 'wait', wait: { ms: 1 } }
  ],
  edges: [{ from: 'a', to: 'b' }]
}

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-flow-ops-'))
  dirs.push(dir)
  const path = join(dir, 'flows/pedido.flow.vvpost.json')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(flow, null, 2)}\n`)
  return dir
}

const saved = (dir: string): Flow => JSON.parse(readFileSync(join(dir, 'flows/pedido.flow.vvpost.json'), 'utf8'))

describe('ops de fluxo por partes', () => {
  it('patchFlow muda o topo sem mexer nos nós; null remove; nós e casos não entram por ele', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [{ op: 'patchFlow', id: 'pedido', set: { name: 'Pedido novo', description: 'Cria e confere' } }])
    expect(r.errors).toEqual([])
    expect(saved(dir)).toMatchObject({ name: 'Pedido novo', description: 'Cria e confere', nodes: flow.nodes, edges: flow.edges })
    await applyProjectOps(dir, [{ op: 'patchFlow', id: 'pedido', set: { description: null } }])
    expect(saved(dir).description).toBeUndefined()
    const refused = await applyProjectOps(dir, [{ op: 'patchFlow', id: 'pedido', set: { nodes: [] } as never }])
    expect(refused.ok).toBe(false)
    expect(refused.errors[0]!.message).toContain('upsertFlowNode')
    const noName = await applyProjectOps(dir, [{ op: 'patchFlow', id: 'pedido', set: { name: null } as never }])
    expect(noName.ok).toBe(false)
  })

  it('upsertFlowNode cria com a aresta do after, troca pelo id e recusa after que não existe', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [{ op: 'upsertFlowNode', flowId: 'pedido', node: { id: 'c', name: 'Terceiro', type: 'wait', wait: { ms: 2 } }, after: 'b' }])
    expect(r.errors).toEqual([])
    expect(saved(dir).nodes.map((n) => n.id)).toEqual(['a', 'b', 'c'])
    expect(saved(dir).edges).toEqual([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }])
    await applyProjectOps(dir, [{ op: 'upsertFlowNode', flowId: 'pedido', node: { id: 'c', name: 'Terceiro', type: 'wait', wait: { ms: 5 } } }])
    expect(saved(dir).nodes.find((n) => n.id === 'c')).toMatchObject({ wait: { ms: 5 } })
    expect(saved(dir).nodes).toHaveLength(3)
    const bad = await applyProjectOps(dir, [{ op: 'upsertFlowNode', flowId: 'pedido', node: { id: 'd', name: 'Quarto', type: 'wait', wait: { ms: 1 } }, after: 'zz' }])
    expect(bad.ok).toBe(false)
  })

  it('o nó passa pela validação do fluxo: nó inválido não grava', async () => {
    const dir = workspace()
    const r = await applyProjectOps(dir, [{ op: 'upsertFlowNode', flowId: 'pedido', node: { id: 'x', name: 'tem espaço', type: 'wait', wait: { ms: 1 } } }])
    expect(r.ok).toBe(false)
    expect(saved(dir).nodes).toHaveLength(2)
  })

  it('deleteFlowNode sai com as arestas; setFlowEdges troca todas e recusa nó que não existe', async () => {
    const dir = workspace()
    expect((await applyProjectOps(dir, [{ op: 'deleteFlowNode', flowId: 'pedido', nodeId: 'b' }])).errors).toEqual([])
    expect(saved(dir).nodes.map((n) => n.id)).toEqual(['a'])
    expect(saved(dir).edges).toBeUndefined()
    await applyProjectOps(dir, [{ op: 'upsertFlowNode', flowId: 'pedido', node: { id: 'b', name: 'Segundo', type: 'wait', wait: { ms: 1 } } }])
    expect((await applyProjectOps(dir, [{ op: 'setFlowEdges', flowId: 'pedido', edges: [{ from: 'b', to: 'a' }] }])).errors).toEqual([])
    expect(saved(dir).edges).toEqual([{ from: 'b', to: 'a' }])
    expect((await applyProjectOps(dir, [{ op: 'setFlowEdges', flowId: 'pedido', edges: [{ from: 'a', to: 'nada' }] }])).ok).toBe(false)
    expect((await applyProjectOps(dir, [{ op: 'deleteFlowNode', flowId: 'pedido', nodeId: 'nada' }])).ok).toBe(false)
  })
})
