import { it, expect } from 'vitest'
import { EngineHub, inventory } from '../src/main/mcp/engines'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const dir = realpathSync(process.cwd())
const revision = 'a'.repeat(40)
const info = {
  engine: 'godot' as const,
  root: dir,
  revision,
  version: '4.4',
  dirty: false,
  operations: ['test']
}
const state = {
  revision,
  dirty: false,
  projects: [
    {
      engine: 'godot' as const,
      file: 'project.godot',
      prefix: '',
      scenes: ['game.tscn']
    }
  ]
}
const input = {
  operation: 'test',
  scene: 'game.tscn',
  task: 'ticket1',
  revision
}
async function setup() {
  let agent: string | undefined = 'muse'
  let workspace = dir
  let calls = 0
  let lost = false
  const status = { ...info, license: true }
  const hub = new EngineHub(
    async () => workspace,
    async () => state,
    async (_port, _token, name, args) => {
      if (name === 'editor_status') return status
      calls++
      if (lost) throw Error()
      return { ok: true, revision, id: args.id, raw: 'secret', count: 3 }
    }
  )
  await hub.panel({
    kind: 'enable',
    file: 'project.godot',
    allowed: ['test'],
    port: 48731,
    token: 'a'.repeat(24)
  })
  const tools = hub.tools(() => agent)
  const ask = (args: Record<string, unknown> = input) =>
    tools[1]!.call(args, { workspaceDir: dir } as never) as Promise<{
      id: string
    }>
  const result = (id: string) => tools[2]!.call({ id }, { workspaceDir: dir } as never)
  const approve = (id: string) => hub.panel({ kind: 'approve', id })
  return {
    ask,
    hub,
    approve,
    result,
    status,
    calls: () => calls,
    disconnect: () => {
      lost = true
    },
    switch: () => {
      workspace = 'other'
    },
    revoke: () => {
      agent = undefined
    }
  }
}
it('limits approval to the current binding, agent, operation and commit', async () => {
  const r = await setup()
  for (const change of [{ operation: 'apply' }, { scene: '../game.tscn' }, { revision: 'b'.repeat(40) }])
    await expect(r.ask({ ...input, ...change })).rejects.toThrow()
  const { id } = await r.ask()
  expect(await r.ask()).toMatchObject({ id, status: 'pending' })
  expect(r.calls()).toBe(0)
  await r.approve(id)
  await expect.poll(() => r.result(id)).toMatchObject({ status: 'completed', count: 3 })
  expect(JSON.stringify(await r.result(id))).not.toContain('secret')
  await expect(r.approve(id)).rejects.toThrow()
  expect(r.calls()).toBe(1)
  r.revoke()
  await expect(r.result(id)).rejects.toThrow()
})
it('checks license, project, dirty editor, revocation and uncertain outcomes', async () => {
  for (const change of [{ license: false }, { dirty: true }, { revision: 'other' }, { root: join(dir, 'wrong') }]) {
    const r = await setup()
    Object.assign(r.status, change)
    const { id } = await r.ask()
    await r.approve(id)
    await expect.poll(() => r.result(id)).toMatchObject({ status: 'license' in change ? 'license' : 'conflict' })
    expect(r.calls()).toBe(0)
  }
  const r = await setup()
  const { id } = await r.ask()
  r.disconnect()
  await r.approve(id)
  await expect.poll(() => r.ask()).toMatchObject({ id, status: 'unknown' })
  expect(r.calls()).toBe(1)
  r.switch()
  await expect(r.ask()).rejects.toThrow()
  const s = await setup()
  const job = await s.ask()
  s.revoke()
  await expect(s.approve(job.id)).rejects.toThrow()
})
it('routes a worker receipt to the original question once', async () => {
  const { hub, approve } = await setup()
  const received: string[] = []
  await hub.worker(
    dir,
    {
      thread: 'job:14',
      id: '2',
      question: true,
      text: 'VVPOST_EDITOR_V1 ' + JSON.stringify(input)
    },
    async (x) => {
      received.push(x)
    }
  )
  const [ticket] = (await hub.panel({ kind: 'list' })).jobs
  await approve(ticket!.id)
  await expect
    .poll(async () => {
      await hub.flush()
      return received.length
    })
    .toBe(1)
  await hub.flush()
  expect(received).toHaveLength(1)
  expect(JSON.parse(received[0]!)).toMatchObject({
    task: 'job:14:2',
    status: 'completed'
  })
})
it('indexes tracked scenes for the three engines without running their code', async () => {
  const root = mkdtempSync(join(tmpdir(), 'vv-engine-'))
  try {
    mkdirSync(join(root, 'u/ProjectSettings'), { recursive: true })
    for (const path of [
      'u/ProjectSettings/ProjectVersion.txt',
      'u/scene.unity',
      'project.godot',
      'demo.tscn',
      'demo.uproject',
      'test.umap'
    ])
      writeFileSync(join(root, path), '')
    const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { windowsHide: true })
    git('init', '-q')
    git('add', '.')
    git('-c', 'user.name=unit', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture')
    writeFileSync(join(root, 'other.tscn'), '')
    const data = await inventory(root)
    expect(data.dirty).toBe(true)
    expect(data.projects.map((x) => x.scenes)).toEqual([['demo.tscn'], ['scene.unity'], ['test.umap']])
  } finally {
    rmSync(root, { force: true, recursive: true })
  }
})

// Optional full integration with a verified local Godot binary and Python.
it.skipIf(!process.env.VVPOST_TEST_GODOT)(
  'runs actual Godot scenes through the authenticated editor endpoint',
  async () => {
    const { spawn } = await import('node:child_process')
    const root = mkdtempSync(join(tmpdir(), 'vv-engine-e2e-'))
    const repo = join(root, 'repo')
    mkdirSync(repo)
    writeFileSync(join(repo, 'project.godot'), 'config_version=5\n[application]\nconfig/name="VVPostTest"\n')
    for (const code of [0, 13]) {
      writeFileSync(
        join(repo, 'scene' + code + '.tscn'),
        '[gd_scene load_steps=2 format=3]\n\n[ext_resource type="Script" path="res://run' +
          code +
          '.gd" id="1"]\n\n[node name="Probe" type="Node"]\nscript = ExtResource("1")\n'
      )
      writeFileSync(join(repo, 'run' + code + '.gd'), 'extends Node\nfunc _ready():\n    get_tree().quit(' + code + ')\n')
    }
    const git = (...args: string[]) => execFileSync('git', ['-C', repo, ...args], { windowsHide: true })
    git('init', '-q')
    git('add', '.')
    git('-c', 'user.name=unit', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture')
    const child = spawn(
      'python',
      [
        '-B',
        'scripts/editor_adapter.py',
        'godot',
        repo,
        '--version',
        '4.4.1',
        '--output',
        join(root, 'receipts'),
        '--binary',
        process.env.VVPOST_TEST_GODOT!,
        '--port',
        '0'
      ],
      { windowsHide: true }
    )
    try {
      const data = await new Promise<Buffer>((resolve, reject) => {
        child.stdout.once('data', resolve)
        child.once('exit', () => reject(new Error('Adapter stopped')))
        child.once('error', reject)
      })
      const [, port, token] = String(data).trim().split(' ')
      const hub = new EngineHub(async () => repo)
      const panel = await hub.panel({
        kind: 'enable',
        file: 'project.godot',
        allowed: ['test'],
        port: Number(port),
        token: token!
      })
      const tools = hub.tools()
      for (const code of [0, 13]) {
        const ticket = (await tools[1]!.call(
          {
            ...input,
            revision: panel.revision,
            scene: 'scene' + code + '.tscn'
          },
          { workspaceDir: repo } as never
        )) as { id: string }
        await hub.panel({ kind: 'approve', id: ticket.id })
        await expect
          .poll(
            () =>
              tools[2]!.call({ id: ticket.id }, {
                workspaceDir: repo
              } as never),
            { timeout: 100000, interval: 400 }
          )
          .toMatchObject({
            status: code ? 'failed' : 'completed',
            version: '4.4.1'
          })
      }
    } finally {
      child.kill()
      rmSync(root, { recursive: true, force: true, maxRetries: 3 })
    }
  },
  240000
)

it('cancels pending jobs and refuses overlapping approvals', async () => {
  const { hub, ask, approve, result } = await setup()
  const a = await ask(),
    b = await ask({ ...input, task: 'second' })
  const decisions = await Promise.allSettled([approve(a.id), approve(b.id)])
  expect(decisions.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
  await hub.panel({ kind: 'cancel', id: b.id })
  expect(await result(b.id)).toMatchObject({ status: 'cancelled' })
  await expect(approve(b.id)).rejects.toThrow()
  await hub.panel({ kind: 'disable' })
  await expect(result(a.id)).rejects.toThrow()
})

it('keeps the apply branch only when it names the ticket', async () => {
  for (const forged of [false, true]) {
    const hub = new EngineHub(
      async () => dir,
      async () => state,
      async (_port, _token, name, args) =>
        name === 'editor_status'
          ? { ...info, license: true, operations: ['apply'] }
          : {
              ok: true,
              revision,
              id: args.id,
              count: 1,
              branch: forged ? 'main' : 'vvpost/editor/' + String(args.id)
            }
    )
    await hub.panel({ kind: 'enable', file: 'project.godot', allowed: ['apply'], port: 48731, token: 'a'.repeat(24) })
    const tools = hub.tools()
    const { id } = (await tools[1]!.call({ ...input, operation: 'apply' }, { workspaceDir: dir } as never)) as {
      id: string
    }
    await hub.panel({ kind: 'approve', id })
    await expect
      .poll(() => tools[2]!.call({ id }, { workspaceDir: dir } as never))
      .toMatchObject({ status: 'completed', count: 1 })
    const job = (await tools[2]!.call({ id }, { workspaceDir: dir } as never)) as { branch?: string }
    expect(job.branch).toBe(forged ? undefined : 'vvpost/editor/' + id)
  }
})

// The local adapter's own suite (scripts/test_editor_adapter.py): snapshot, bridges for Unity and Unreal with
// stand-in executables, and the branch that apply creates. Real editors are not installed in CI.
it('passes the Python suite of the local editor adapter', () => {
  const python = process.platform === 'win32' ? 'python' : 'python3'
  const out = execFileSync(python, ['-B', '-m', 'unittest', 'test_editor_adapter'], {
    cwd: join(dir, 'scripts'),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 180000,
    windowsHide: true
  })
  expect(out).toBeDefined()
}, 200000)
