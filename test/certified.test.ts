import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import {
  CERTIFIED_FILE,
  certifiedStatuses,
  certify,
  endpointHash,
  pageHash,
  parseCertifiedRef,
  uncertify
} from '@vvpost/core/docs/certified'
import { lintWorkspace } from '../src/main/lint'
import { createMcpServer } from '../src/main/mcp/server'

// Status "certificado" (ideia 3 do Auto-Ontology): a pessoa certifica página, endpoint ou cenário; o que muda depois
// aparece no lint até alguém revisar de novo; o agente lê o estado e nunca certifica.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const PAGE = '# Pagamentos\n\nO pedido só é cobrado depois da reserva do estoque.\n'

const connector = (path = '/pedidos', expected = 201) => ({
  id: 'loja',
  name: 'Loja',
  version: '1.0.0',
  config: { baseUrl: 'http://localhost' },
  endpoints: [
    {
      id: 'criar-pedido',
      name: 'Criar pedido',
      method: 'POST',
      path,
      scenarios: [{ id: 'ok', name: 'Cria', assertions: [{ target: 'status', operator: 'equals', expected }] }]
    }
  ]
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-cert-'))
  dirs.push(dir)
  write(dir, files)
  return dir
}

function write(dir: string, files: Record<string, unknown>) {
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
}

const CONNECTOR_FILE = 'connectors/loja.connector.vvpost.json'

describe('certificação de página, endpoint e cenário', () => {
  it('lê a referência pelo formato e recusa o que não é item', () => {
    expect(parseCertifiedRef('docs/x.md')).toEqual({ kind: 'page', id: 'docs/x.md', key: 'page:docs/x.md' })
    expect(parseCertifiedRef('./docs//x.md')?.id).toBe('docs/x.md')
    expect(parseCertifiedRef('loja/criar-pedido')).toMatchObject({ kind: 'endpoint', key: 'endpoint:loja/criar-pedido' })
    expect(parseCertifiedRef('loja/criar-pedido/ok')).toMatchObject({ kind: 'scenario' })
    expect(parseCertifiedRef('scenario:loja/criar-pedido/ok')?.key).toBe('scenario:loja/criar-pedido/ok')
    expect(parseCertifiedRef('loja')).toBeNull()
    expect(parseCertifiedRef('../fora.md')).toBeNull()
    expect(parseCertifiedRef('endpoint:loja/a/b')).toBeNull()
  })

  it('o hash não muda com CRLF nem com a ordem das chaves, e o endpoint ignora os cenários', () => {
    expect(pageHash('# A\r\nb\r\n')).toBe(pageHash('# A\nb\n\n'))
    const a = { id: 'e', name: 'E', method: 'GET' as const, path: '/x', headers: { a: '1', b: '2' } }
    const b = { path: '/x', method: 'GET' as const, headers: { b: '2', a: '1' }, name: 'E', id: 'e' }
    expect(endpointHash(a)).toBe(endpointHash(b))
    expect(endpointHash({ ...a, scenarios: [{ id: 's', name: 'S', assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }] })).toBe(endpointHash(a))
    expect(endpointHash({ ...a, path: '/y' })).not.toBe(endpointHash(a))
  })

  it('certifica, acusa no lint o que mudou e o que sumiu, e certificar de novo limpa', async () => {
    const dir = workspace({ 'docs/pagamentos.md': PAGE, [CONNECTOR_FILE]: connector() })
    let ws = await loadWorkspace(dir)
    const refs = ['docs/pagamentos.md', 'loja/criar-pedido', 'loja/criar-pedido/ok'].map((r) => parseCertifiedRef(r)!)
    await certify(ws, { refs, by: 'Ana', at: '2026-12-14' })
    const saved = JSON.parse(readFileSync(join(dir, CERTIFIED_FILE), 'utf8'))
    expect(Object.keys(saved.items)).toEqual(['endpoint:loja/criar-pedido', 'page:docs/pagamentos.md', 'scenario:loja/criar-pedido/ok'])
    expect(saved.items['page:docs/pagamentos.md']).toMatchObject({ by: 'Ana', at: '2026-12-14' })
    expect((await certifiedStatuses(ws)).map((s) => s.state)).toEqual(['certified', 'certified', 'certified'])
    expect((await lintWorkspace(dir)).findings.filter((f) => f.code.startsWith('doc-certified'))).toEqual([])

    // O agente (ou outra pessoa) muda a página e o caminho do endpoint; o cenário fica igual.
    write(dir, { 'docs/pagamentos.md': `${PAGE}\nAgora cobra antes.\n`, [CONNECTOR_FILE]: connector('/orders') })
    ws = await loadWorkspace(dir)
    expect((await certifiedStatuses(ws)).map((s) => `${s.kind} ${s.state}`)).toEqual(['endpoint changed', 'page changed', 'scenario certified'])
    const found = (await lintWorkspace(dir)).findings.filter((f) => f.code.startsWith('doc-certified'))
    expect(found.map((f) => `${f.code} ${f.severity} ${f.file}:${f.line ?? ''} ${f.label}`).sort()).toEqual([
      `doc-certified-changed warn ${CONNECTOR_FILE}:${readFileSync(join(dir, CONNECTOR_FILE), 'utf8').split('\n').findIndex((l) => l.includes('"criar-pedido"')) + 1} endpoint:loja/criar-pedido`,
      'doc-certified-changed warn docs/pagamentos.md:1 page:docs/pagamentos.md'
    ])
    expect(found[0]!.message).toContain('Ana')
    expect(found[0]!.hint).toContain('vvpost certify')

    // A pessoa revisou: certifica de novo.
    await certify(ws, { refs: refs.slice(0, 2), by: 'Bia', at: '2026-12-15' })
    expect((await lintWorkspace(dir)).findings.filter((f) => f.code.startsWith('doc-certified'))).toEqual([])

    // O cenário renomeado some: a certificação fica sem item.
    const renamed = connector('/orders')
    renamed.endpoints[0]!.scenarios[0]!.id = 'cria'
    write(dir, { [CONNECTOR_FILE]: renamed })
    const missing = (await lintWorkspace(dir)).findings.filter((f) => f.code === 'doc-certified-missing')
    expect(missing.map((f) => `${f.file} ${f.label}`)).toEqual([`${CERTIFIED_FILE} scenario:loja/criar-pedido/ok`])
    expect(await uncertify(dir, [refs[2]!])).toEqual(['scenario:loja/criar-pedido/ok'])
    expect((await lintWorkspace(dir)).findings.filter((f) => f.code.startsWith('doc-certified'))).toEqual([])
  })

  it('recusa certificar o que não existe e não grava por cima de um arquivo ilegível', async () => {
    const dir = workspace({ [CONNECTOR_FILE]: connector() })
    const ws = await loadWorkspace(dir)
    await expect(certify(ws, { refs: [parseCertifiedRef('loja/sumiu')!], by: 'Ana' })).rejects.toThrow(/não existe/)
    writeFileSync(join(dir, CERTIFIED_FILE), '{ quebrado')
    await expect(certify(ws, { refs: [parseCertifiedRef('loja/criar-pedido')!], by: 'Ana' })).rejects.toThrow(/items/)
    expect(readFileSync(join(dir, CERTIFIED_FILE), 'utf8')).toBe('{ quebrado')
  })
})

describe('vvpost certify', () => {
  const run = async (dir: string, args: string[]) => {
    const { main } = await import('../src/main/cli')
    let out = ''
    let err = ''
    const code = await main(['certify', ...args, '--workspace', dir], {
      stdout: (s: string) => void (out += s),
      stderr: (s: string) => void (err += s),
      env: { VVPOST_NO_PLUGINS: '1', VVPOST_LOCALE: 'pt-BR' },
      cwd: dir,
      isTTY: false,
      appDir: ''
    } as never)
    return { code, out, err }
  }

  it('certifica com --by, lista o estado, sai com 1 quando algo mudou e --remove volta a rascunho', async () => {
    const dir = workspace({ 'docs/pagamentos.md': PAGE, [CONNECTOR_FILE]: connector() })
    expect((await run(dir, [])).out).toContain('nenhum item certificado')
    const done = await run(dir, ['docs/pagamentos.md', 'loja/criar-pedido', '--by', 'Ana'])
    expect(done).toMatchObject({ code: 0 })
    expect(done.out).toContain('certificado: docs/pagamentos.md (Ana,')
    expect((await run(dir, [])).out).toMatch(/certificado\s+page\s+docs\/pagamentos\.md\s+Ana/)
    write(dir, { 'docs/pagamentos.md': `${PAGE}mais\n` })
    const listed = await run(dir, ['--changed', '--json', '-'])
    expect(listed.code).toBe(1)
    expect(JSON.parse(listed.out).items).toEqual([expect.objectContaining({ key: 'page:docs/pagamentos.md', state: 'changed' })])
    expect((await run(dir, ['--remove', 'docs/pagamentos.md'])).out).toContain('rascunho de novo: docs/pagamentos.md')
    expect((await run(dir, [])).code).toBe(0)
    expect((await run(dir, ['loja'])).code).toBe(2)
  })
})

describe('certificação no MCP', () => {
  it('get_source traz quem certificou e se mudou; o agente não tem como certificar', async () => {
    const dir = workspace({ 'docs/pagamentos.md': PAGE, [CONNECTOR_FILE]: connector() })
    const server = createMcpServer({ workspaceDir: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
      return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
    }
    expect((await call('get_source', { kind: 'page', id: 'docs/pagamentos.md' })).certified).toBeUndefined()
    await certify(await loadWorkspace(dir), { refs: ['docs/pagamentos.md', 'loja/criar-pedido/ok'].map((r) => parseCertifiedRef(r)!), by: 'Ana', at: '2026-12-14' })
    expect((await call('get_source', { kind: 'page', id: 'docs/pagamentos.md' })).certified).toEqual({ by: 'Ana', at: '2026-12-14' })
    write(dir, { 'docs/pagamentos.md': `${PAGE}mais\n` })
    expect((await call('get_source', { kind: 'page', id: 'pagamentos' })).certified).toEqual({ by: 'Ana', at: '2026-12-14', changed: true })
    expect((await call('get_source', { kind: 'connector', id: 'loja' })).certified).toEqual({ 'loja/criar-pedido/ok': { by: 'Ana', at: '2026-12-14' } })
    expect((await call('vvpost_cli', { args: ['certify', 'docs/pagamentos.md'] })).error).toContain('nunca certifica')
  })
})
