import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// Os dados ficam fora do código e da instalação. Nenhum caminho vem do processo do plugin.
export function localPluginState(userDir: string, pluginId: string, root: string) {
  const folder = resolve(userDir) + '.state'
  const key = createHash('sha256')
    .update(JSON.stringify([pluginId, resolve(root)]))
    .digest('hex')
  const file = join(folder, key + '.json')
  function read(): { revision: string; data: unknown } {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      return { revision: key, data: null }
    }
  }
  function save(revision: string, data: unknown) {
    const next = { revision: randomUUID(), data }
    const json = JSON.stringify(next)
    if (Buffer.byteLength(json) > 512 * 1024) throw new Error('PLUGIN_STATE_LIMIT')
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const prev = read()
    if (revision !== prev.revision) throw new Error('PLUGIN_STATE_CONFLICT')
    const tmp = join(folder, next.revision + '.tmp')
    writeFileSync(tmp, json, { flag: 'wx', mode: 0o600 })
    if (pluginId === 'vvpost-security') {
      const history = (value: unknown) => (value as { history?: Record<string, unknown>[] } | null)?.history ?? []
      const before = history(prev.data)[0]
      const events = []
      for (const e of history(data).slice(0, 50)) {
        if (JSON.stringify(e) === JSON.stringify(before)) break
        const event: Record<string, string> = { revision: next.revision }
        for (const k of ['at', 'event', 'id', 'job', 'commit', 'agent', 'value', 'reason', 'total', 'added', 'removed']) {
          if (e[k] != null && /^[a-zA-Z0-9_.:# +@-]{1,120}$/.test(String(e[k]))) event[k] = String(e[k])
        }
        events.push(JSON.stringify(event))
      }
      if (events.length)
        appendFileSync(join(folder, key + '.audit.jsonl'), events.reverse().join('\n') + '\n', { mode: 0o600 })
    }
    renameSync(tmp, file)
    return next
  }
  return { read, save }
}
