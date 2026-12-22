// i18n-ignore-file: MCP wire contract. The UI translates the status codes.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID, createHash } from 'node:crypto'
import { basename, join, resolve, sep } from 'node:path'
import { realpath } from 'node:fs/promises'
import type { McpTool } from './tools'
import { ToolError } from './tools'
import { currentConversation } from './conversation'
import type { EngineAction, EnginePanel, EngineJob } from '../../shared/engines'
import { editorCall } from './editor-client'

const run = promisify(execFile)
const markers = {
  godot: /(^|\/)project\.godot$/,
  unity: /(^|\/)ProjectSettings\/ProjectVersion\.txt$/,
  unreal: /\.uproject$/i
}
const scenes = { godot: /\.(t?scn)$/i, unity: /\.unity$/i, unreal: /\.umap$/i }
export const ops = ['inspect', 'test', 'capture', 'build', 'apply'] as const
type Engine = keyof typeof markers
type Operation = (typeof ops)[number]
const fail = (s: string): never => {
  throw new ToolError(s)
}
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const clean = (s: unknown) => (typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,96}$/.test(s) ? s : '')
export async function inventory(dir: string) {
  const git = async (...args: string[]) =>
    (
      await run('git', ['-C', dir, ...args], {
        timeout: 15000,
        maxBuffer: 16777216,
        windowsHide: true
      })
    ).stdout
  const revision = (await git('rev-parse', 'HEAD')).trim()
  const files = (await git('ls-tree', '-rz', '--name-only', revision, '--', '.')).split('\0').filter(Boolean)
  const projects = []
  for (const engine of Object.keys(markers) as Engine[])
    for (const file of files.filter((x) => markers[engine].test(x))) {
      const prefix =
        engine === 'unity' ? file.slice(0, -'ProjectSettings/ProjectVersion.txt'.length) : file.slice(0, -basename(file).length)
      if (!/^[^\x00-\x1f]*$/.test(file) || projects.length >= 64) continue
      const list = files
        .filter((x) => x.startsWith(prefix) && scenes[engine].test(x))
        .map((x) => x.slice(prefix.length))
        .filter((x) => x.length <= 360 && !/[\x00-\x1f]/.test(x))
        .slice(0, 2000)
      projects.push({ engine, file, prefix, scenes: list })
    }
  return {
    revision,
    projects,
    dirty: !!(await git('status', '--porcelain', '--untracked-files=normal', '--', '.')).trim()
  }
}
type Binding = {
  dir: string
  file: string
  port: number
  allowed: Operation[]
  token: string
  version: string
}
type Job = EngineJob & {
  binding: Binding
  owner: string
  valid: () => boolean
  abort: AbortController
  key: string
}
export class EngineHub {
  private binding?: Binding
  private jobs: Job[] = []
  private busy = false
  private replies = new Map<string, (payload: string) => Promise<void>>()
  async worker(
    dir: string,
    item: { id: string; thread?: string; text: string; question?: boolean },
    reply: (payload: string) => Promise<void>
  ) {
    if (
      !item.question ||
      !item.text.startsWith('VVPOST_EDITOR_V1 ') ||
      !/^job:[1-9]\d*$/.test(item.thread ?? '') ||
      !/^\d+$/.test(item.id) ||
      !this.binding ||
      this.binding.dir !== dir
    )
      return false
    const owner = 'builder:' + item.thread
    const input = JSON.parse(item.text.slice('VVPOST_EDITOR_V1 '.length))
    const binding = this.binding
    const job = (await this.tools(() => (binding === this.binding ? owner : undefined))[1]!.call(
      {
        operation: input.operation,
        scene: input.scene,
        revision: input.revision,
        task: item.thread + ':' + item.id
      },
      { workspaceDir: dir } as import('./tools').ToolContext
    )) as EngineJob
    this.replies.set(job.id, reply)
    return true
  }
  async flush() {
    this.expire()
    for (const j of this.jobs) {
      const reply = this.replies.get(j.id)
      if (!reply || j.status === 'pending' || j.status === 'running' || (await this.workspace()) !== j.binding.dir) continue
      this.replies.delete(j.id)
      try {
        await reply(JSON.stringify(this.view(j)))
      } catch {
        if (this.binding === j.binding) this.replies.set(j.id, reply)
      }
    }
  }
  constructor(
    private workspace: () => Promise<string | null>,
    private scan = inventory,
    private call = editorCall
  ) {}
  private expire() {
    for (const j of this.jobs) if (j.status === 'pending' && (Date.now() > j.expires || !j.valid())) j.status = 'expired'
  }
  private view({ binding, valid, abort, key, owner, ...j }: Job): EngineJob {
    return j
  }
  private check(j: Job) {
    if (j.binding !== this.binding || !j.valid() || Date.now() > j.expires || j.abort.signal.aborted) fail('Expired or revoked.')
  }
  private stop(j: Job) {
    if (j.status === 'running' || j.status === 'pending') {
      j.status = j.status === 'running' ? 'unknown' : 'cancelled'
      j.abort.abort()
    }
  }
  async panel(action: EngineAction): Promise<EnginePanel> {
    const dir = await this.workspace()
    if (!dir) return fail('Open a project.')
    this.expire()
    if (action.kind === 'disable') {
      if (this.binding && this.binding.dir !== dir) return fail('Project changed.')
      this.jobs.forEach((j) => this.stop(j))
      this.binding = undefined
      await this.flush()
      this.replies.clear()
      this.jobs = []
    }
    if (action.kind === 'cancel') {
      const job = this.jobs.find((x) => x.id === action.id && x.binding.dir === dir)
      if (job) this.stop(job)
    }
    const catalog = await this.scan(dir)
    if (dir !== (await this.workspace())) return fail('Project changed.')
    if (action.kind === 'enable') {
      if (
        !catalog.projects.some((p) => p.file === action.file) ||
        !Number.isInteger(action.port) ||
        action.port < 1024 ||
        action.port > 65535 ||
        !Array.isArray(action.allowed) ||
        !action.allowed.every((x) => ops.includes(x)) ||
        typeof action.token !== 'string' ||
        !/^[A-Za-z0-9_.-]{20,256}$/.test(action.token)
      )
        return fail('Invalid settings.')
      const project = catalog.projects.find((p) => p.file === action.file)!
      const target = await realpath(join(dir, project.prefix))
      const root = await realpath(dir)
      if (target !== root && !target.startsWith(root.endsWith(sep) ? root : root + sep)) return fail('Outside workspace.')
      const info = await this.call(action.port, action.token, 'editor_status', {}, AbortSignal.timeout(15000))
      const version = clean(info.version)
      const supported = info.operations
      if (
        !version ||
        info.engine !== project.engine ||
        info.revision !== catalog.revision ||
        typeof info.root !== 'string' ||
        resolve(info.root) !== target ||
        !Array.isArray(supported) ||
        (await this.workspace()) !== dir
      )
        return fail('Editor project mismatch.')
      const allowed = action.allowed.filter((op) => supported.includes(op))
      if (!allowed.length) return fail('No supported operations.')
      this.jobs.forEach((j) => this.stop(j))
      this.binding = undefined
      await this.flush()
      this.replies.clear()
      this.jobs = []
      if (dir !== (await this.workspace())) return fail('Project changed.')
      this.binding = {
        dir,
        file: action.file,
        port: action.port,
        token: action.token,
        allowed,
        version
      }
    }
    const b = this.binding?.dir === dir ? this.binding : undefined
    if (action.kind === 'approve') {
      const j = this.jobs.find((x) => x.id === action.id && x.binding === b)
      if (!j || j.status !== 'pending' || this.busy) return fail('Unavailable.')
      this.check(j)
      this.busy = true
      j.status = 'running'
      void this.execute(j).finally(() => {
        this.busy = false
      })
    }
    return {
      revision: catalog.revision,
      dirty: catalog.dirty,
      projects: catalog.projects.map(({ file, engine, scenes }) => ({
        file,
        engine,
        count: scenes.length
      })),
      ...(b && { file: b.file, version: b.version, allowed: b.allowed, port: b.port }),
      jobs: this.jobs.filter((x) => x.binding === b).map((j) => this.view(j))
    }
  }
  private async execute(j: Job) {
    let sent = false
    const b = j.binding
    const timer = setTimeout(() => j.abort.abort(), Math.max(1, j.expires - Date.now()))
    const watch = setInterval(() => {
      if (!j.valid() || this.binding !== b) j.abort.abort()
    }, 1000)
    try {
      this.check(j)
      const state = await this.scan(b.dir)
      const p = state.projects.find((x) => x.file === b.file)
      if (!p || state.dirty || state.revision !== j.revision || (await this.workspace()) !== b.dir) {
        j.status = 'conflict'
        return
      }
      const root = await realpath(b.dir),
        target = await realpath(join(root, p.prefix))
      if (target !== root && !target.startsWith(root.endsWith(sep) ? root : root + sep)) return fail('Outside workspace.')
      const invoke = (name: string, args: Record<string, unknown>) => this.call(b.port, b.token, name, args, j.abort.signal)
      this.check(j)
      const info = await invoke('editor_status', {})
      if (info.license === false) {
        j.status = 'license'
        return
      }
      if (
        info.engine !== p.engine ||
        info.dirty !== false ||
        info.revision !== j.revision ||
        typeof info.root !== 'string' ||
        resolve(info.root) !== target ||
        clean(info.version) !== b.version ||
        !Array.isArray(info.operations) ||
        !info.operations.includes(j.operation)
      ) {
        j.status = 'conflict'
        return
      }
      j.version = clean(info.version)
      const final = await this.scan(b.dir)
      if (final.dirty || final.revision !== j.revision || (await this.workspace()) !== b.dir) {
        j.status = 'conflict'
        return
      }
      this.check(j)
      sent = true
      const result = await invoke('editor_' + j.operation, {
        revision: j.revision,
        scene: j.scene,
        id: j.id,
        expires: j.expires,
        engine: p.engine
      })
      this.check(j)
      if (result.id !== j.id || result.revision !== j.revision || typeof result.ok !== 'boolean') return fail('Invalid receipt.')
      j.status = result.ok ? 'completed' : 'failed'
      if (typeof result.count === 'number' && Number.isSafeInteger(result.count) && result.count >= 0) j.count = result.count
      if (typeof result.artifact === 'string' && /^[a-f0-9]{64}$/.test(result.artifact)) j.artifact = result.artifact
      if (
        j.operation === 'apply' &&
        typeof result.branch === 'string' &&
        result.branch === 'vvpost/editor/' + j.id
      )
        j.branch = result.branch
    } catch {
      j.status = sent ? 'unknown' : 'unavailable'
    } finally {
      clearTimeout(timer)
      clearInterval(watch)
    }
  }
  tools(identity?: () => string | undefined): McpTool[] {
    const tools: McpTool[] = []
    for (const name of ['engine_list', 'engine_request', 'engine_result']) {
      const write = name === 'engine_request'
      tools.push({
        name,
        title: name,
        description: write
          ? 'Queue one typed editor operation for local approval. Use a stable task id, exact revision and listed scene. apply asks the editor to re-save the scene (or runs the configured apply helper) and commits the result on branch vvpost/editor/<id> for review; the checkout is never changed. Never retry an unknown outcome.'
          : name === 'engine_list'
            ? 'List the enabled game project, Git revision, scenes and allowed editor operations.'
            : 'Read the result for your ticket. Unknown means verify in the editor before retrying.',
        ...(write && { effect: 'start' as const }),
        annotations: { readOnlyHint: !write, openWorldHint: write },
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          ...(write
            ? {
                properties: {
                  task: { type: 'string' },
                  operation: { type: 'string', enum: ops },
                  revision: { type: 'string' },
                  scene: { type: 'string' }
                },
                required: ['task', 'operation', 'revision', 'scene']
              }
            : name === 'engine_result'
              ? { properties: { id: { type: 'string' } }, required: ['id'] }
              : { properties: {} })
        },
        call: async (input, ctx) => {
          const b = this.binding
          const agent = identity?.()
          const owner = identity ? 'relay:' + agent : 'local:' + (currentConversation() ?? 'direct')
          const valid = () => !identity || (!!agent && identity() === agent)
          if (!b || b.dir !== ctx.workspaceDir || !valid() || (await this.workspace()) !== b.dir || this.binding !== b)
            return fail('Enable the editor for this project in MCP.')
          this.expire()
          if (name === 'engine_result') {
            const j = this.jobs.find((j) => j.owner === owner && j.id === input.id)
            return j ? this.view(j) : fail('Unknown ticket.')
          }
          const { projects, revision, dirty } = await this.scan(b.dir)
          const p = projects.find((x) => x.file === b.file)
          if (!p || (await this.workspace()) !== b.dir || this.binding !== b || !valid()) return fail('Project changed.')
          if (!write)
            return {
              engine: p.engine,
              revision,
              dirty,
              scenes: p.scenes,
              version: b.version,
              operations: b.allowed
            }
          const task = clean(input.task),
            operation = input.operation as Operation,
            scene = input.scene
          if (
            !task ||
            !b.allowed.includes(operation) ||
            typeof scene !== 'string' ||
            !p.scenes.includes(scene) ||
            input.revision !== revision
          )
            return fail('Invalid request or stale revision.')
          const key = hash(JSON.stringify([owner, task, revision, operation, scene]))
          const old = this.jobs.find((x) => x.key === key)
          if (old) return this.view(old)
          if (dirty || this.jobs.length >= 128 || this.jobs.filter((x) => x.status === 'pending').length >= 12)
            return fail('Dirty project or queue full.')
          const j: Job = {
            id: randomUUID(),
            key,
            binding: b,
            owner,
            valid,
            abort: new AbortController(),
            task,
            operation,
            scene,
            revision,
            agent: agent ?? 'local',
            expires: Date.now() + 15 * 60000,
            status: 'pending'
          }
          this.jobs.unshift(j)
          return this.view(j)
        }
      })
    }
    return tools
  }
}
