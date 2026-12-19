import { afterEach, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer } from '../src/main/mcp/server'
import { skillMessage, stageSkills } from '../src/main/project-skills'
import { groupOfFile } from '../src/renderer/src/app/workspace/explorer-status'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const file = 'docs/skills/review.md'
async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'vv-skills-'))
  dirs.push(dir)
  for (const f of ['connectors', 'environments', 'docs/skills', '.vvpost']) mkdirSync(join(dir, f), { recursive: true })
  writeFileSync(
    join(dir, 'environments/dev.env.json'),
    JSON.stringify({
      id: 'dev',
      name: 'Dev',
      variables: { KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } },
    }),
  )
  writeFileSync(join(dir, '.vvpost/secrets.local.json'), JSON.stringify({ dev: { KEY: 'protected-value' } }))
  return loadWorkspace(dir)
}

it('creates, discovers and reads a project skill in MCP and selects the right Explorer group', async () => {
  const ws = await fixture()
  const http = {
    async send(): Promise<never> {
      throw Error('unexpected')
    },
    cancel() {},
    async close() {},
  }
  const server = createMcpServer({ workspaceDir: ws.dir, http, auth: createAuthEngine() })
  const call = (name: string, args: Record<string, unknown>) =>
    server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
  expect(await call('write_docs_page', { file, markdown: '# Review\nCheck accessibility' })).toMatchObject({
    result: { structuredContent: { ok: true } },
  })
  expect(await call('get_docs_project', {})).toMatchObject({ result: { structuredContent: { skills: [file] } } })
  expect(JSON.stringify(await call('get_source', { kind: 'page', id: file }))).toContain('Check accessibility')
  expect(groupOfFile(file, new Set())).toBe('skills')
  expect(groupOfFile('docs/other.md', new Set())).toBe('docs')
  expect(await skillMessage(ws.dir, '/skill review inspect checkout')).toContain('Check accessibility')
  expect(await skillMessage(ws.dir, 'ordinary message')).toBe('ordinary message')
})

it('only sends the selected revision and rejects secrets, oversized skills and path traversal', async () => {
  const ws = await fixture()
  const path = join(ws.dir, file)
  writeFileSync(path, 'first version')
  const list = await stageSkills(ws, {})
  expect(JSON.stringify(list)).not.toContain('first version')
  const selected = Array.isArray(list) && list[0]!
  if (!selected) throw Error('missing')
  expect(await stageSkills(ws, selected)).toMatchObject({ file, text: 'first version' })
  writeFileSync(path, 'second version')
  await expect(stageSkills(ws, selected)).rejects.toThrow('SKILL_CHANGED')
  await expect(skillMessage(ws.dir, '/skill ../other')).rejects.toThrow()
  await expect(stageSkills(ws, { file: 'docs/skills/../other.md' })).rejects.toThrow()
  for (const text of ['protected-value', 'x'.repeat(8001), ' ']) {
    writeFileSync(path, text)
    await expect(skillMessage(ws.dir, '/skill review')).rejects.toThrow()
    expect(await stageSkills(ws, {})).toEqual([{ file, invalid: true }])
  }
})
