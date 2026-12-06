import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { fromCatalog, pickConnector } from '@vvpost/core/open-backend/catalog'
import { emitOpenBackend } from '@vvpost/core/open-backend/notation'
import { obToOps, ObWriteError } from '@vvpost/core/open-backend/to-ops'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { applyProjectOps } from '../src/main/project/apply'
import { createMcpServer } from '../src/main/mcp/server'
import type { ProjectOp } from '../src/main/project/ops'

// Open Backend v1: o agente escreve o trecho do contrato na notação e ele vira as ops de hoje, nos arquivos de hoje.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function projeto(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-ob-'))
  dirs.push(dir)
  cpSync(join(__dirname, '..', 'bench', 'agentes', 'vvpost', 'api'), dir, { recursive: true })
  return dir
}

const visao = async (dir: string, id: string) => emitOpenBackend(pickConnector(fromCatalog(await loadWorkspace(dir), 'loja'), id)!)
const gravar = async (dir: string, texto: string) => {
  const ops = obToOps(await loadWorkspace(dir), texto)
  const r = await applyProjectOps(dir, ops as unknown as ProjectOp[], { actor: 'ai' })
  expect(r.ok, JSON.stringify(r)).toBe(true)
  return r
}

describe('Open Backend: escrita pela notação', () => {
  it('a visão gravada de volta não muda nada', async () => {
    const dir = projeto()
    for (const id of ['loja-api', 'transnorte', 'entregaja']) {
      const antes = await visao(dir, id)
      const r = await gravar(dir, antes)
      expect(r.changes, id).toEqual([])
      expect(await visao(dir, id)).toBe(antes)
    }
  })

  it('a mudança no trecho é o que muda na visão', async () => {
    const dir = projeto()
    const antes = await visao(dir, 'loja-api')
    const linha = antes.split('\n').find((l) => /^ {4}200 \{/.test(l))!
    expect(linha).toBeDefined()
    const nova = linha.replace(/^( {4}200 \{)/, '$1codigoRastreio?: string|null, ')
    // Só o conector e o endpoint mudado: o resto do conector fica como está.
    const linhas = antes.split('\n')
    const i = linhas.indexOf(linha)
    let ini = i
    while (!/^ {2}\S/.test(linhas[ini]!)) ini--
    let fim = i + 1
    while (fim < linhas.length && /^ {4}/.test(linhas[fim]!)) fim++
    const conector = linhas.find((l) => l.startsWith('connector loja-api'))!
    const trecho = [conector, ...linhas.slice(ini, fim).map((l) => (l === linha ? nova : l))].join('\n')
    await gravar(dir, trecho)
    expect(await visao(dir, 'loja-api')).toBe(antes.replace(linha, nova))
  })

  it('conector que não existe e atributo do conector mudado apontam a op certa', async () => {
    const dir = projeto()
    const ws = await loadWorkspace(dir)
    expect(() => obToOps(ws, 'connector nada\n  GET /x x')).toThrow(ObWriteError)
    const conector = (await visao(dir, 'transnorte')).split('\n').find((l) => l.startsWith('connector transnorte'))!
    expect(conector).toMatch(/base=/)
    try {
      obToOps(ws, conector.replace(/base=\S+/, 'base=https://outro.example'))
      expect.unreachable()
    } catch (e) {
      expect((e as ObWriteError).hint).toBe('patchConnector')
    }
  })

  it('edit_project { op: "ob" } grava pelo MCP, e o erro aponta a op e a linha do trecho', async () => {
    const dir = projeto()
    const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const call = async (args: Record<string, unknown>) => {
      const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'edit_project', arguments: args } })) as {
        result: { isError: boolean; content: { text: string }[] }
      }
      return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) as Record<string, unknown> }
    }
    const ruim = await call({ ops: [{ op: 'ob', text: 'connector loja-api\n  GET /x x\n    200 {a: ' }] })
    expect(ruim.isError).toBe(true)
    expect(JSON.stringify(ruim.data)).toMatch(/ops\[0\] \(ob\): linha 3/)
    const ok = await call({ ops: [{ op: 'ob', text: 'connector loja-api\n  GET /saude saude-nova "Saúde"\n    200 {ok: boolean}' }] })
    expect(ok.isError, JSON.stringify(ok.data)).toBe(false)
    expect(await visao(dir, 'loja-api')).toMatch(/GET \/saude saude-nova/)
  })
})
