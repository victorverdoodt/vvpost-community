import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { AGENT_EDIT_MARK, AGENT_SNIPPET_MARK, installAgentSnippet } from '@vvpost/core/docs'
import { recordWrite, writtenByVvpost, writtenVersions } from '@vvpost/core/write-ledger'
import { createMcpServer, type JsonRpcResponse } from '../src/main/mcp/server'
import { projectFileText } from '@vvpost/core/open-backend/files'
import { createExternalEditTracker, externallyEdited, problemsIn } from '../src/main/workspace/external-edits'

// O agente passou a editar o JSON dos fluxos no disco em vez de usar o MCP. O VVPost anota o que ele mesmo
// grava (write-ledger); o resto é edição de fora, que o app avisa e a resposta seguinte do MCP aponta.

const dirs: string[] = []
const ledgerDir = mkdtempSync(join(tmpdir(), 'vvpost-ledger-'))
const previous = process.env['VVPOST_WRITE_LEDGER']
beforeAll(() => {
  process.env['VVPOST_WRITE_LEDGER'] = join(ledgerDir, 'writes.jsonl')
})
afterAll(() => {
  if (previous === undefined) delete process.env['VVPOST_WRITE_LEDGER']
  else process.env['VVPOST_WRITE_LEDGER'] = previous
  rmSync(ledgerDir, { recursive: true, force: true })
})
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const flow = {
  id: 'pedido',
  name: 'Pedido',
  nodes: [{ id: 'a', name: 'Espera', type: 'wait', wait: { ms: 1 } }]
}
const FILE = 'flows/pedido.flow.vvpost.json'

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-external-'))
  dirs.push(dir)
  put(dir, FILE, `${JSON.stringify(flow, null, 2)}\n`)
  return dir
}
function put(dir: string, rel: string, text: string): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true })
  writeFileSync(join(dir, rel), text)
}
// mtime com resolução de segundos em alguns sistemas: a regravação precisa parecer mudança.
const later = () => new Promise((r) => setTimeout(r, 30))

describe('registro de gravações do VVPost', () => {
  it('anota só fluxos e conectores e reconhece o texto gravado', () => {
    const dir = workspace()
    const path = join(dir, FILE)
    recordWrite(path, 'um texto')
    recordWrite(join(dir, 'docs/guia.md'), 'fora do registro')
    expect(writtenByVvpost(path, 'um texto')).toBe(true)
    expect(writtenByVvpost(path, 'outro texto')).toBe(false)
    expect([...writtenVersions().keys()].some((k) => k.endsWith('guia.md'))).toBe(false)
  })
})

describe('edição de fora', () => {
  it('o que o VVPost gravou não conta; o JSON escrito à mão conta, com o que o validate reprova', async () => {
    const dir = workspace()
    const ours = `${JSON.stringify({ ...flow, name: 'Pelo VVPost' }, null, 2)}\n`
    recordWrite(join(dir, FILE), ours)
    put(dir, FILE, ours)
    expect(await externallyEdited(dir, [FILE])).toEqual([])
    put(dir, FILE, `${JSON.stringify({ ...flow, name: 'À mão' }, null, 2)}\n`)
    expect(await externallyEdited(dir, [FILE, 'docs/guia.md'])).toEqual([FILE])
    expect((await problemsIn(dir, [FILE]))[0]!.problems).toEqual([])
    put(dir, FILE, `${JSON.stringify({ ...flow, dependsOn: ['nao.existe'] }, null, 2)}\n`)
    const [edit] = await problemsIn(dir, await externallyEdited(dir, [FILE]))
    expect(edit!.file).toBe(FILE)
    expect(edit!.problems.join(' ')).toContain('nao.existe')
  })

  it('voltar ao último texto conhecido (um desfazer) não conta', async () => {
    const dir = workspace()
    const known = new Map<string, string | null>()
    const original = readFileSync(join(dir, FILE), 'utf8')
    put(dir, FILE, original.replace('Pedido', 'Mudado'))
    expect(await externallyEdited(dir, [FILE], known)).toEqual([FILE])
    put(dir, FILE, original.replace('Pedido', 'Mudado'))
    expect(await externallyEdited(dir, [FILE], known)).toEqual([])
  })

  it('o rastreador do MCP guarda o estado na primeira olhada e avisa cada versão uma vez', async () => {
    const dir = workspace()
    const tracker = createExternalEditTracker(dir)
    expect(await tracker.check()).toEqual([])
    await later()
    put(dir, FILE, `${JSON.stringify({ ...flow, name: 'À mão' }, null, 2)}\n`)
    expect((await tracker.check()).map((e) => e.file)).toEqual([FILE])
    expect(await tracker.check()).toEqual([])
  })

  it('a resposta seguinte do MCP aponta o fluxo editado à mão; o edit_project não', async () => {
    const dir = workspace()
    const http = createHttpDispatcher()
    try {
      const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })
      let id = 1
      const call = async (name: string, args: Record<string, unknown>) =>
        ((await server.handle({ jsonrpc: '2.0', id: id++, method: 'tools/call', params: { name, arguments: args } })) as JsonRpcResponse).result as {
          structuredContent?: Record<string, any>
        }
      expect((await call('get_source', { kind: 'flow', id: 'pedido' })).structuredContent?.['externalEdits']).toBeUndefined()
      const edited = await call('edit_project', { ops: [{ op: 'patchFlow', id: 'pedido', set: { description: 'pelo MCP' } }] })
      expect(edited.structuredContent?.['ok']).toBe(true)
      await later()
      expect((await call('get_source', { kind: 'flow', id: 'pedido' })).structuredContent?.['externalEdits']).toBeUndefined()
      put(dir, FILE, `${JSON.stringify({ ...flow, dependsOn: ['nao.existe'] }, null, 2)}\n`)
      const next = (await call('get_source', { kind: 'flow', id: 'pedido' })).structuredContent?.['externalEdits']
      expect(next.files[0].file).toBe(FILE)
      expect(next.files[0].problems.join(' ')).toContain('nao.existe')
      expect(next.hint).toContain('edit_project')
    } finally {
      await http.close()
    }
  })
})

describe('edição de fora num projeto em .obk', () => {
  const OBK = 'flows/pedido.flow.obk'
  function obkWorkspace(): string {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-external-obk-'))
    dirs.push(dir)
    put(dir, OBK, projectFileText(OBK, flow))
    return dir
  }

  it('regressão: o rastreador do MCP vê o .obk editado à mão (antes só olhava os .json)', async () => {
    const dir = obkWorkspace()
    const tracker = createExternalEditTracker(dir)
    expect(await tracker.check()).toEqual([])
    await later()
    put(dir, OBK, projectFileText(OBK, { ...flow, dependsOn: ['nao.existe'] }))
    const [edit] = await tracker.check()
    expect(edit!.file).toBe(OBK)
    expect(edit!.problems.join(' ')).toContain('nao.existe')
  })

  it('o aviso ao agente fala do arquivo do projeto, não só do JSON', async () => {
    const { EXTERNAL_EDIT_HINT } = await import('../src/main/mcp/server')
    expect(EXTERNAL_EDIT_HINT).toContain('.obk')
  })
})

describe('regra no AGENTS.md', () => {
  it('o trecho novo traz a regra; o antigo ganha só ela, sem perder o que a pessoa escreveu', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-rule-'))
    dirs.push(dir)
    const fresh = join(dir, 'novo.md')
    await installAgentSnippet(fresh)
    expect(readFileSync(fresh, 'utf8')).toContain(AGENT_EDIT_MARK)
    const old = join(dir, 'AGENTS.md')
    writeFileSync(old, `# Regras\n\n${AGENT_SNIPPET_MARK}\n## Documentação (VVPost)\n\nTexto ajustado à mão.\n`)
    expect((await installAgentSnippet(old)).action).toBe('updated')
    const text = readFileSync(old, 'utf8')
    expect(text).toContain('Texto ajustado à mão.')
    expect(text.indexOf(AGENT_EDIT_MARK)).toBeGreaterThan(text.indexOf('## Documentação (VVPost)'))
    expect((await installAgentSnippet(old)).action).toBe('unchanged')
  })
})
