import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { MCP_TOOL_SUMMARIES } from '../src/shared/mcp-tools'
import { CLI_MCP_PARITY, CLI_TOOL_COMMANDS } from '../src/main/mcp/cli-tool'
import { createMcpServer } from '../src/main/mcp/server'

// O core é um só para o terminal e o MCP (decisão do Victor, 07/12): todo comando do vvpost tem a ferramenta do MCP
// que faz o mesmo, ou o porquê de ficar com a pessoa. Comando novo no CLI sem entrada no mapa falha aqui.

/** Os comandos que o CLI atende, lidos do despachante (src/main/cli/index.ts). */
function cliCommands(): string[] {
  const text = readFileSync(join(__dirname, '../src/main/cli/index.ts'), 'utf8')
  const found = new Set<string>()
  const list = /if \(!\[([^\]]+)\]\.includes\(command\)\)/.exec(text)
  expect(list, 'a lista de comandos do despachante mudou de forma: ajuste este teste').not.toBeNull()
  for (const m of list![1]!.matchAll(/'([a-z-]+)'/g)) found.add(m[1]!)
  for (const m of text.matchAll(/argv\[0\] === '([a-z-]+)' && argv\[1\] === '([a-z-]+)'/g)) found.add(`${m[1]} ${m[2]}`)
  for (const m of text.matchAll(/argv\[0\] === '([a-z-]+)'\)/g)) found.add(m[1]!)
  for (const m of text.matchAll(/command === '([a-z-]+)'\)(?: return| \{)/g)) found.add(m[1]!)
  for (const m of text.matchAll(/if \(positionals\[1\] === '([a-z-]+)'\)/g)) found.add(`docs ${m[1]}`)
  found.delete('help')
  return [...found].sort()
}

describe('paridade entre o CLI e o MCP', () => {
  it('todo comando do CLI tem ferramenta no MCP ou o motivo de ficar com a pessoa', () => {
    const commands = cliCommands()
    expect(commands.length).toBeGreaterThan(25)
    expect(commands.filter((c) => !(c in CLI_MCP_PARITY)), 'comando do CLI sem caminho pelo MCP: exponha (vvpost_cli ou ferramenta própria) e ponha em CLI_MCP_PARITY').toEqual([])
    expect(Object.keys(CLI_MCP_PARITY).filter((c) => !commands.includes(c)), 'entrada do mapa sem comando no CLI').toEqual([])
  })

  it('as ferramentas do mapa existem no MCP', () => {
    const tools = new Set(MCP_TOOL_SUMMARIES.map(([name]) => name))
    for (const [command, entry] of Object.entries(CLI_MCP_PARITY)) if ('tools' in entry) for (const t of entry.tools) expect(tools.has(t), `${command} → ${t}`).toBe(true)
    expect(CLI_TOOL_COMMANDS).toEqual(expect.arrayContaining(['docs coverage', 'validate', 'guard', 'docs files']))
  })
})

describe('vvpost_cli', () => {
  const dirs: string[] = []
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  })
  const write = (dir: string, files: Record<string, string>) => {
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, p)), { recursive: true })
      writeFileSync(join(dir, p), t)
    }
  }
  function setup(extra: Record<string, unknown> = {}) {
    const root = mkdtempSync(join(tmpdir(), 'vvpost-cli-mcp-'))
    dirs.push(root)
    write(root, {
      'src/app.js': "const express = require('express')\nconst app = express()\napp.get('/saude', (req, res) => res.send('ok'))\n",
      'package.json': JSON.stringify({ dependencies: { express: '4.21.0' } }),
      'vvpost/docs/projeto.md': '# Projeto\n\nO servidor usa o `dependency:express`.\n',
      'vvpost/connectors/loja.connector.vvpost.json': JSON.stringify({ id: 'loja', name: 'Loja', version: '1.0.0', config: { baseUrl: 'http://localhost:3000' }, endpoints: [{ id: 'saude', name: 'Saúde', method: 'GET', path: '/saude' }] })
    })
    mkdirSync(join(root, '.git'))
    const ws = join(root, 'vvpost')
    const server = createMcpServer({ workspaceDir: ws, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false, ...extra })
    const call = async (args: string[]) => {
      const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'vvpost_cli', arguments: { args } } })) as { result: { content: { text: string }[]; isError?: boolean } }
      return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
    }
    return { ws, root, call }
  }

  it('docs coverage pelo MCP é o mesmo JSON do terminal', async () => {
    const { call, ws } = setup()
    const r = await call(['docs', 'coverage', '--json', '-'])
    expect(r).toMatchObject({ command: 'docs coverage', exitCode: 0, isError: false })
    const { main } = await import('../src/main/cli')
    let out = ''
    await main(['docs', 'coverage', '--json', '-', '--workspace', ws], { stdout: (s: string) => void (out += s), stderr: () => {}, env: { VVPOST_NO_PLUGINS: '1' }, cwd: ws, isTTY: false, appDir: '' } as never)
    expect(r.json).toEqual(JSON.parse(out))
    expect(r.json.kinds.find((k: { kind: string }) => k.kind === 'dependency')).toMatchObject({ cited: 1 })
  })

  it('validate e guard rodam; o comando com ferramenta própria aponta para ela; o da pessoa diz por quê', async () => {
    const { call } = setup()
    expect(await call(['validate'])).toMatchObject({ command: 'validate', isError: false })
    expect((await call(['lint'])).error).toContain('lint_project')
    expect((await call(['secrets', 'list'])).error).toContain('fica com a pessoa')
    expect((await call(['docs', 'coverage', '--workspace', '/tmp'])).error).toContain('projeto é o da sessão')
    expect((await call(['docs', 'agents', '--out', '/tmp/fora.md'])).error).toContain('dentro do projeto')
  })

  it('com o servidor em --no-write, só o que lê roda', async () => {
    const { call } = setup({ noWrite: true })
    expect((await call(['docs', 'coverage'])).isError).toBe(false)
    expect((await call(['migrate', '--dry-run'])).isError).toBe(false)
    const r = await call(['migrate'])
    expect(r).toMatchObject({ isError: true, code: 'BLOCKED' })
  })
})
