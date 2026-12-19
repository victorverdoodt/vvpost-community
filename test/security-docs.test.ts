import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, expect, afterEach } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { localPluginState } from '../packages/core/src/plugins/local-state'
import { composeDocumentation } from '@vvpost/core/docs'
import { setPluginDocFolders } from '@vvpost/core/docs/plugin-folders'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'

const root = mkdtempSync(join(tmpdir(), 'vvpost-security-'))
const id = 'vvpost-security'
const ws = join(root, 'ws')
const user = join(root, 'plugins')
const deny = async () => ({ ok: false as const, error: { code: 'POLICY_DENIED', message: 'denied' } })
const fixture = {
  policy: { preset: 'recommended', threshold: 'high' },
  gate: { status: 'blocked', blocked: 1 },
  evidence: [{ source: 'Test', at: '2026-12-19', checks: [{ name: 'lock', passed: false }] }],
  findings: [
    {
      id: 'a'.repeat(24),
      rule: 'rule-1',
      category: 'code',
      severity: 'high',
      review: 'confirmed',
      job: { job: 42, status: 'running', at: '2026-12-19' },
      file: '<img>|x',
      line: 1,
      tags: ['CWE-20'],
      source: 'Test',
      secret: 'not-for-docs',
    },
  ],
  history: [{ at: '2026-12-19', event: 'Test', total: 1, added: 1, removed: 0 }],
}
async function compose(source: string) {
  mkdirSync(join(ws, 'docs'), { recursive: true })
  return composeDocumentation(await loadWorkspace(ws), await loadFlows(ws), {
    projectName: 'Test',
    source: '# Test\n\n' + source + '\n',
    config: { toc: false },
  })
}
afterEach(() => {
  setPluginDocFolders(null)
  rmSync(root, { recursive: true, force: true })
})
describe('security', () => {
  it('isolates plugin state per root and rejects outdated writes', () => {
    const a = localPluginState(user, id, ws),
      b = localPluginState(user, id, root)
    const previous = a.read()
    a.save(previous.revision, { ok: true })
    expect(() => a.save(previous.revision, {})).toThrow('CONFLICT')
    expect(() => b.save(previous.revision, {})).toThrow('CONFLICT')
    expect(b.read().data).toBeNull()
    expect(localPluginState(user, 'another', ws).read().data).toBeNull()
    expect(() => a.save(a.read().revision, 'a'.repeat(600000))).toThrow('LIMIT')
  })
  it('only reads cited metadata, preserves fences and detects stale references', async () => {
    let count = 0
    setPluginDocFolders(null, async () => {
      count++
      return fixture
    })
    const quote = '{{> security finding ' + fixture.findings[0]!.id + '}}'
    expect((await compose('~~~\n' + quote + '\n~~~')).markdown).toContain(quote)
    expect(count).toBe(0)
    const r = await compose(['{{> security}}', quote, '{{> security controls}}', '{{> security references}}'].join('\n\n'))
    expect(count).toBe(1)
    expect(r.markdown).toContain('rule-1')
    expect(r.markdown).toContain('CWE-20')
    expect(r.markdown).toContain('falhou')
    const proof = await compose('{{> security evidence ' + fixture.findings[0]!.id + '}}\n\n{{> security changes}}')
    expect(proof.markdown).toContain('running')
    expect(proof.markdown).toContain('42')
    expect(proof.markdown).toContain('Novos')
    expect(r.markdown).not.toMatch(/not-for-docs|<img>/)
    expect(
      (await compose('{{> security finding ' + 'b'.repeat(24) + '}}')).diagnostics.some((d) => d.severity === 'error'),
    ).toBe(true)
  })
  it('reads only explicit snapshot blocks without a plugin', async () => {
    mkdirSync(join(ws, 'docs'), { recursive: true })
    writeFileSync(join(ws, 'docs/security.json'), JSON.stringify(fixture))
    expect((await compose('{{> security policy snapshot}}')).markdown).toContain('blocked')
    expect((await compose('{{> security}}')).diagnostics.some((d) => d.severity === 'error')).toBe(true)
  })
  it('renders only requested governance data and invalidates expired exceptions', async () => {
    setPluginDocFolders(null, async () => ({
      ...fixture,
      gate: { status: 'passed', blocked: 0 },
      trend: [{ event: 'monitoring', active: 5, high: 3, tested: 2, total: 6 }],
      coverage: { tested: 2, total: 6, reviewed: 1, findings: 1 },
      compliance: { passed: 1, failed: 1, pending: 4 },
      requirements: [{ label: 'Lockfile', source: 'Baseline', status: 'passed' }],
      exceptions: [{ id: 'a'.repeat(24), owner: 'team42', active: true, until: '2001-01-01', reason: 'migration' }],
    }))
    const doc = await compose(
      ['summary', 'trend', 'coverage', 'compliance', 'requirements', 'exceptions', 'trace', 'triage']
        .map((x) => '{{> security ' + x + '}}')
        .join('\n\n'),
    )
    for (const k of ['monitoring', 'incomplete', 'team42', 'Lockfile', '42', 'Pendentes', 'Parecer', 'Controles medidos'])
      expect(doc.markdown).toContain(k)
    expect(doc.markdown).not.toContain('not-for-docs')
  })
  it.runIf(process.env.VVPOST_SECURITY_FIXTURE)(
    'uses the actual plugin process, Docker, command and documentation',
    async () => {
      mkdirSync(ws, { recursive: true })
      cpSync(process.env.VVPOST_SECURITY_FIXTURE!, join(user, id), { recursive: true })
      writeFileSync(join(ws, 'package.json'), JSON.stringify({ dependencies: { demo: '1.0.0' } }))
      const m = new PluginManager({
        userDir: user,
        officialDir: join(root, 'official'),
        stateFile: join(root, 'plugins.json'),
      })
      try {
        const call = (method: string, params: unknown = {}) =>
          m.invokePage(id, 'security', { method, params }, deny, undefined, ws)
        const initial = (await call('local.read')) as { revision: string }
        const data = (await call('change', { op: { type: 'baseline' } })) as Record<string, unknown>
        const snapshot = await call('snapshot', { data })
        await call('local.save', { revision: initial.revision, data: { ...data, snapshot } })
        expect(await m.invokeCommand(id, 'report', {}, deny, undefined, undefined, ws)).toMatchObject({
          findings: [{ rule: 'node-lock' }],
        })
        setPluginDocFolders(null, (dir) => m.securitySnapshot(dir))
        expect((await compose('{{> security findings}}')).markdown).toContain('node-lock')
        expect(await m.securityPortfolio(ws)).toMatchObject([{ coverage: 1 }])
        if (process.env.VVPOST_EXTERNAL_FIXTURE) {
          writeFileSync(join(ws, 'requirements.txt'), 'requests==2.32.5\n')
          writeFileSync(join(ws, 'Dockerfile'), 'FROM scratch\nUSER 1000\n')
          let latest = data
          for (const tool of ['gitleaks', 'trivy', 'osv']) {
            latest = (await call('change', { data: latest, op: { type: 'scan', tool } })) as Record<string, unknown>
            expect(latest.failures, tool).toEqual({})
          }
          expect(await call('snapshot', { data: latest })).toMatchObject({ coverage: { tested: 4 } })
        }
      } finally {
        await m.shutdown()
      }
    },
    420000,
  )
})
