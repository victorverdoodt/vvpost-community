import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import { renderDiagramsInSubprocess } from '../src/main/docs/print-spawn'

const launch = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: launch
}))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return {
    ...fs,
    existsSync: (p: string) => String(p).endsWith('index.js') || fs.existsSync(p)
  }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

it.each([false, true])('limits startup and rendering separately, ready=%s', async (ready) => {
  vi.stubEnv('VVPOST_ELECTRON', 'mock')
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const child = Object.assign(new EventEmitter(), {
    stderr: new EventEmitter(),
    exitCode: null,
    signalCode: null,
    kill: vi.fn(() => true)
  })
  let started!: () => void
  const spawned = new Promise<void>((resolve) => {
    started = resolve
  })
  launch.mockImplementationOnce(() => {
    started()
    return child
  })
  const job = renderDiagramsInSubprocess([{ id: 'a', source: 'graph TD\n A-->B' }], 'svg')
  await spawned
  vi.advanceTimersByTime(179000)
  if (ready) {
    child.stderr.emit('data', Buffer.from('VVPOST_PRINT_'))
    child.stderr.emit('data', Buffer.from('READY\n'))
    vi.advanceTimersByTime(179000)
    child.stderr.emit('data', Buffer.from('VVPOST_PRINT_READY\n'))
  }
  expect(child.kill).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(child.kill).toHaveBeenCalledTimes(1)
  child.emit('close', null, 'SIGTERM')
  await expect(job).rejects.toThrow(ready ? /render/i : /Electron/)
})
