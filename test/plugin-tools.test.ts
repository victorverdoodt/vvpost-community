import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { checkToolArgs, dockerRunArgs, PluginToolRunner, type ToolExec } from '@vvpost/core/plugins/tools'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vvpost-tools-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function write(base: string, path: string, data: unknown): void {
  const file = join(base, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data))
}

/** Um docker de mentira: image inspect falha até o build, e o run grava em /out o que o teste pedir. */
function fakeDocker(onRun: (args: string[], out: string) => void | Promise<void> = () => undefined) {
  const calls: string[][] = []
  const built = new Set<string>()
  const exec: ToolExec = async (_file, args) => {
    calls.push(args)
    if (args[0] === 'image') return { code: built.has(args.at(-1)!) ? 0 : 1, stdout: '', stderr: 'No such image' }
    if (args[0] === 'build') {
      built.add(args[2]!)
      return { code: 0, stdout: 'ok', stderr: '' }
    }
    const mount = args.find((a) => a.endsWith(',target=/out'))!
    const out = mount.slice('type=bind,source='.length, -',target=/out'.length)
    await onRun(args, out)
    return { code: 0, stdout: 'feito', stderr: '' }
  }
  return { exec, calls }
}

function pluginDir(): string {
  const dir = join(root, 'plugin')
  write(dir, 'tools/scad/Dockerfile', 'FROM debian:trixie-slim\n')
  write(dir, 'tools/scad/run.sh', 'echo oi\n')
  return dir
}

const tool = { id: 'scad', dockerfile: 'tools/scad/Dockerfile' }

describe('ferramentas de plugin (contributes.tools)', () => {
  it('monta a imagem uma vez pelo hash do contexto e roda sem rede, com o workspace só leitura e a saída de /out', async () => {
    const ws = join(root, 'ws')
    write(ws, 'models/peca.scad', 'cube(10);')
    const { exec, calls } = fakeDocker((_args, out) => {
      write(out, 'peca.stl', 'solid x')
      write(out, 'sub/info.json', '{"ok":true}')
    })
    const runner = new PluginToolRunner({ exec, docker: 'docker' })
    const run = () => runner.run({ pluginId: 'p', pluginDir: pluginDir(), tool, request: { tool: 'scad', args: ['openscad', '-o', '/out/peca.stl', 'models/peca.scad'] }, workspaceDir: ws, signal: new AbortController().signal })
    const first = await run()
    expect(first).toMatchObject({ ok: true, result: { code: 0, stdout: 'feito', truncated: false } })
    if (!first.ok) throw new Error('falhou')
    expect(first.result.files.map((f) => [f.path, Buffer.from(f.data, 'base64').toString()])).toEqual([
      ['peca.stl', 'solid x'],
      ['sub/info.json', '{"ok":true}']
    ])
    await run()
    expect(calls.filter((c) => c[0] === 'build')).toHaveLength(1)
    const runArgs = calls.find((c) => c[0] === 'run')!
    expect(runArgs).toEqual(expect.arrayContaining(['--network', 'none', '--read-only', '--cap-drop', 'ALL']))
    expect(runArgs.some((a) => a.endsWith(',target=/work,readonly'))).toBe(true)
    expect(runArgs.slice(-4)).toEqual(['openscad', '-o', '/out/peca.stl', 'models/peca.scad'])
    expect(runArgs.find((a) => a.startsWith('vvpost-tool-p-scad:'))).toMatch(/^vvpost-tool-p-scad:[0-9a-f]{16}$/)
  })

  it('mudar o contexto do build muda a tag e monta de novo', async () => {
    const ws = join(root, 'ws')
    mkdirSync(ws)
    const { exec, calls } = fakeDocker()
    const runner = new PluginToolRunner({ exec })
    const dir = pluginDir()
    const go = () => runner.run({ pluginId: 'p', pluginDir: dir, tool, request: { tool: 'scad', args: [] }, workspaceDir: ws, signal: new AbortController().signal })
    await go()
    write(dir, 'tools/scad/run.sh', 'echo outro\n')
    await go()
    const tags = calls.filter((c) => c[0] === 'build').map((c) => c[2])
    expect(tags).toHaveLength(2)
    expect(tags[0]).not.toBe(tags[1])
  })

  it('recusa argumentos ruins, Dockerfile fora da pasta e execução sem workspace', async () => {
    expect(checkToolArgs(['a', 1])).toMatch(/texto/)
    expect(checkToolArgs(Array(65).fill('a'))).toMatch(/64/)
    expect(checkToolArgs(['a\0b'])).toMatch(/nulo/)
    const { exec } = fakeDocker()
    const runner = new PluginToolRunner({ exec })
    const signal = new AbortController().signal
    const dir = pluginDir()
    write(root, 'fora/Dockerfile', 'FROM x')
    expect(await runner.run({ pluginId: 'p', pluginDir: dir, tool: { id: 'x', dockerfile: '../fora/Dockerfile' }, request: { tool: 'x', args: [] }, workspaceDir: root, signal })).toMatchObject({ ok: false, error: { code: 'TOOL_UNAVAILABLE' } })
    expect(await runner.run({ pluginId: 'p', pluginDir: dir, tool, request: { tool: 'scad', args: [] }, signal })).toMatchObject({ ok: false, error: { code: 'NO_WORKSPACE' } })
  })

  it('estoura o teto de tempo da ferramenta', async () => {
    const ws = join(root, 'ws')
    mkdirSync(ws)
    const exec: ToolExec = (_f, args, signal) =>
      args[0] === 'run'
        ? new Promise((resolve) => signal.addEventListener('abort', () => resolve({ code: 137, stdout: '', stderr: '' })))
        : Promise.resolve({ code: 0, stdout: '', stderr: '' })
    const runner = new PluginToolRunner({ exec })
    const res = await runner.run({ pluginId: 'p', pluginDir: pluginDir(), tool: { ...tool, timeoutMs: 1000 }, request: { tool: 'scad', args: [], timeoutMs: 50 }, workspaceDir: ws, signal: new AbortController().signal })
    expect(res).toMatchObject({ ok: false, error: { code: 'TIMEOUT' } })
  })

  it('dockerRunArgs põe a imagem antes dos argumentos do plugin', () => {
    const args = dockerRunArgs('img:1', '/w', '/o', ['--rm-me'])
    expect(args.indexOf('img:1')).toBe(args.length - 2)
  })
})

describe('ctx.tools.run no processo do plugin', () => {
  let userData: string
  let manager: PluginManager
  beforeEach(() => {
    userData = join(root, 'ud')
  })
  afterEach(async () => manager?.shutdown())

  const install = (id: string, contributes: Record<string, unknown>) => {
    const dir = join(userData, 'plugins', id)
    write(dir, 'vvpost-plugin.json', { id, name: id, version: '1.0.0', main: 'index.js', apiVersion: 1, contributes })
    write(dir, 'tools/scad/Dockerfile', 'FROM x\n')
    write(
      dir,
      'index.js',
      `module.exports = { pages: { inicio: { call: async (ctx) => {
        try {
          const r = await ctx.tools.run(ctx.params.tool, ['gera', 'models/a.scad'])
          return { code: r.code, files: r.files.map((f) => [f.path, f.text()]) }
        } catch (e) { return { erro: e.code } }
      } } } }`
    )
  }

  it('roda a ferramenta declarada com a pasta do workspace; sem declarar, é recusada', async () => {
    const ws = join(root, 'ws')
    mkdirSync(ws, { recursive: true })
    const { exec } = fakeDocker((_a, out) => write(out, 'a.stl', 'solid a'))
    install('com-ferramenta', { pages: [{ id: 'inicio', title: 'Início', file: 'ui.html' }], tools: [{ id: 'scad', dockerfile: 'tools/scad/Dockerfile' }] })
    install('sem-ferramenta', { pages: [{ id: 'inicio', title: 'Início', file: 'ui.html' }] })
    manager = new PluginManager({ officialDir: join(root, 'oficiais'), userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), toolRunner: new PluginToolRunner({ exec }) })
    const deny = async () => ({ ok: false as const, error: { code: 'POLICY_DENIED', message: 'não' } })
    expect(await manager.invokePage('com-ferramenta', 'inicio', { method: 'x', params: { tool: 'scad' } }, deny, undefined, ws)).toEqual({ code: 0, files: [['a.stl', 'solid a']] })
    expect(await manager.invokePage('com-ferramenta', 'inicio', { method: 'x', params: { tool: 'outra' } }, deny, undefined, ws)).toEqual({ erro: 'TOOL_UNAVAILABLE' })
    expect(await manager.invokePage('com-ferramenta', 'inicio', { method: 'x', params: { tool: 'scad' } }, deny)).toEqual({ erro: 'NO_WORKSPACE' })
    expect(await manager.invokePage('sem-ferramenta', 'inicio', { method: 'x', params: { tool: 'scad' } }, deny, undefined, ws)).toEqual({ erro: 'POLICY_DENIED' })
    const info = (await manager.catalog()).plugins.find((p) => p.id === 'com-ferramenta')!
    expect(info.tools).toEqual([{ id: 'scad' }])
    expect(info.permissions.summary).toEqual(expect.arrayContaining([expect.stringMatching(/ferramenta scad no Docker.*sem rede/)]))
  })
})

describe('arquivos de entrada (input)', () => {
  it('monta /in só leitura com os textos e recusa nome com pasta', async () => {
    const ws = join(root, 'ws')
    mkdirSync(ws)
    let seen = ''
    const exec: ToolExec = async (_f, args) => {
      if (args[0] === 'image') return { code: 0, stdout: '', stderr: '' }
      const mount = args.find((a) => a.endsWith(',target=/in,readonly'))!
      const { readFileSync } = await import('node:fs')
      seen = readFileSync(join(mount.slice('type=bind,source='.length, -',target=/in,readonly'.length), 'peca.scad'), 'utf8')
      return { code: 0, stdout: '', stderr: '' }
    }
    const runner = new PluginToolRunner({ exec })
    const signal = new AbortController().signal
    expect(await runner.run({ pluginId: 'p', pluginDir: pluginDir(), tool, request: { tool: 'scad', args: [], input: { 'peca.scad': 'cube(3);' } }, workspaceDir: ws, signal })).toMatchObject({ ok: true })
    expect(seen).toBe('cube(3);')
    expect(await runner.run({ pluginId: 'p', pluginDir: pluginDir(), tool, request: { tool: 'scad', args: [], input: { '../x': 'a' } }, workspaceDir: ws, signal })).toMatchObject({ ok: false, error: { code: 'INVALID_ARGS' } })
  })
})
