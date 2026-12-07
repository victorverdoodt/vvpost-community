import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyProjectOps, type ProjectOp } from '../src/main/project'

// Rodada cheia do v2 (java.alterar-endpoint): o agente trocou cep por cepEntrega com setSchemaField sem required e
// removeu cep. O VVPost tirou cep do required, que é o certo, mas não avisava que o renome perdeu o obrigatório.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

async function seeded(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-renome-'))
  dirs.push(dir)
  const r = await applyProjectOps(dir, [
    { op: 'upsertSchema', name: 'Pedido', schema: { type: 'object', properties: { cep: { type: 'string' }, obs: { type: 'string' } }, required: ['cep'] } }
  ])
  expect(r.errors).toEqual([])
  return dir
}

const MSG = 'o campo obrigatório cep saiu de "Pedido" e cepEntrega entrou sem required: se é um renome, mande required: true no setSchemaField de cepEntrega'

describe('renome de campo obrigatório em duas ops', () => {
  it('avisa quando o novo entra antes ou depois do obrigatório sair', async () => {
    for (const order of [0, 1]) {
      const dir = await seeded()
      const add: ProjectOp = { op: 'setSchemaField', name: 'Pedido', path: 'cepEntrega', field: { type: 'string' } }
      const del: ProjectOp = { op: 'setSchemaField', name: 'Pedido', path: 'cep', field: null }
      const r = await applyProjectOps(dir, order ? [del, add] : [add, del])
      expect(r.errors).toEqual([])
      expect(r.warnings.map((w) => w.message)).toContain(MSG)
    }
  })

  it('não avisa com required: true, nem quando o campo removido era opcional', async () => {
    for (const ops of <ProjectOp[][]>[
      [
        { op: 'setSchemaField', name: 'Pedido', path: 'cepEntrega', field: { type: 'string', required: true } },
        { op: 'setSchemaField', name: 'Pedido', path: 'cep', field: null }
      ],
      [
        { op: 'setSchemaField', name: 'Pedido', path: 'nota', field: { type: 'string' } },
        { op: 'setSchemaField', name: 'Pedido', path: 'obs', field: null }
      ]
    ]) {
      const r = await applyProjectOps(await seeded(), ops)
      expect(r.errors).toEqual([])
      expect(r.warnings.map((w) => w.message).join('\n')).not.toContain('se é um renome')
    }
  })
})
