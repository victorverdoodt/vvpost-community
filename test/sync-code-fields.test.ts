import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'
import { removedWords } from '../src/main/mcp/code-fields'

// Spec escrita à mão: o campo renomeado no código (cep → cepEntrega) não pode sair do sync_code como "em dia".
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

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-code-fields-'))
  dirs.push(dir)
  const connector = {
    id: 'loja',
    name: 'Loja',
    version: '1.0.0',
    config: { baseUrl: 'http://localhost:3000' },
    endpoints: [
      {
        id: 'criarPedido',
        name: 'Criar pedido',
        method: 'POST',
        path: '/pedidos',
        bodySchema: { type: 'object', properties: { cep: { type: 'string' }, itens: { type: 'array' } } }
      }
    ]
  }
  write(dir, {
    'src/pedidos.js': 'export function criar(entrada) {\n  const destino = entrada.cep\n  return { cep: destino, itens: entrada.itens }\n}\n',
    'src/remover.js': 'export const itens = (e) => e.itens\n',
    'api/connectors/loja.connector.vvpost.json': JSON.stringify(connector, null, 2)
  })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

const syncCode = async (dir: string) => {
  const server = createMcpServer({ workspaceDir: join(dir, 'api'), codeRepo: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
  const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sync_code', arguments: { apply: false } } })) as { result: { content: { text: string }[] } }
  return JSON.parse(r.result.content[0]!.text) as { pending: { kind: string; name?: string; action: string; files?: string[] }[]; note: string }
}

describe('sync_code com a spec escrita à mão', () => {
  it('o campo renomeado no código fica pendente, com a troca pronta', async () => {
    const dir = repo()
    write(dir, { 'src/pedidos.js': 'export function criar(entrada) {\n  const destino = entrada.cepEntrega\n  return { cepEntrega: destino, itens: entrada.itens }\n}\n' })
    const out = await syncCode(dir)
    const p = out.pending.find((x) => x.kind === 'field')
    expect(p, JSON.stringify(out)).toMatchObject({ name: 'cep', files: ['src/pedidos.js'] })
    expect(p!.action).toContain('replaceReferences", from: "cep", to: "cepEntrega"')
  })

  it('campo que só saiu (integração removida) ou segue no arquivo não é pendência', async () => {
    const dir = repo()
    write(dir, { 'src/remover.js': 'export const nada = 1\n', 'src/pedidos.js': 'export function criar(entrada) {\n  const destino = entrada.cep\n  return { cep: destino }\n}\n' })
    const out = await syncCode(dir)
    expect(out.pending.filter((x) => x.kind === 'field')).toEqual([])
  })

  it('regressão F-série: uma variável curta nova não vira o nome novo de um campo que saiu', async () => {
    const dir = repo()
    write(dir, { 'src/pedidos.js': 'export function criar(entrada) {\n  const e = entrada.destino\n  return { e, itens: entrada.itens }\n}\n' })
    const out = await syncCode(dir)
    expect(out.pending.filter((x) => x.kind === 'field'), JSON.stringify(out)).toEqual([])
  })

  it('removedWords lê o diff -U0 por arquivo', () => {
    const d = removedWords('diff --git a/x.js b/x.js\n--- a/x.js\n+++ b/x.js\n@@ -1 +1 @@\n-a.cep\n+a.cepEntrega\n')
    expect([...d.get('x.js')!.removed]).toEqual(['a', 'cep'])
    expect([...d.get('x.js')!.added]).toEqual(['a', 'cepEntrega'])
  })
})
