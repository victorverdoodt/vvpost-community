import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { detectRuntime, dockerGet } from '../src/main/containers/runtime'
import { ContainerSetup, execFile } from '../src/main/containers/setup'

/**
 * De ponta a ponta com um Docker de verdade: VVPOST_E2E_DOCKER=<pasta com compose.yml e manifesto.json> (do
 * scripts/compose_vvpost.py do vvbuilder-community). Sobe, espera o orquestrador responder, para e remove.
 */
const dir = process.env['VVPOST_E2E_DOCKER']

describe.skipIf(!dir)('vvpost.containers com Docker de verdade', () => {
  it('detecta, sobe o VVBuilder, responde na porta e remove', { timeout: 900_000 }, async () => {
    const spec = JSON.parse(await readFile(join(dir!, 'manifesto.json'), 'utf8'))
    const compose = await readFile(join(dir!, 'compose.yml'), 'utf8')
    const { access } = await import('node:fs/promises')
    const detect = () =>
      detectRuntime({
        platform: process.platform,
        env: process.env,
        home: process.env['HOME'] ?? '/root',
        exists: (p) => access(p).then(() => true, () => false),
        readText: (p) => readFile(p, 'utf8').catch(() => null),
        get: (h, p) => dockerGet(h, p),
        run: async (f, a, e) => {
          const o = await execFile(f, a, e)
          return o.code === 0 ? o.stdout : null
        }
      })
    const report = await detect()
    expect(report.problem).toBeNull()
    const state = await mkdtemp(join(tmpdir(), 'vvpost-e2e-'))
    const setup = new ContainerSetup({ stateDir: state, detect })
    try {
      await setup.up(spec, compose)
      const op = await (async () => {
        for (let i = 0; i < 1200; i++) {
          const s = await setup.status(spec)
          if (!s.op?.running) return s.op
          await new Promise((r) => setTimeout(r, 500))
        }
        return null
      })()
      expect(op?.error, op?.lines.slice(-20).join('\n')).toBeUndefined()
      const status = await setup.status(spec)
      expect(status.services.map((s) => s.name).sort()).toEqual(['db', 'orchestrator', 'worker'])
      let ok = 0
      for (let i = 0; i < 120 && !ok; i++) {
        ok = await fetch(`${status.url}/api/jobs/page?page=0`).then((r) => (r.status < 500 ? r.status : 0), () => 0)
        if (!ok) await new Promise((r) => setTimeout(r, 1000))
      }
      console.log('runtime', report.runtime?.name, 'url', status.url, 'status', ok, 'services', JSON.stringify(status.services))
      expect(ok).toBeGreaterThan(0)
    } finally {
      await setup.reset(spec)
      expect((await setup.settle(spec.project, 300_000))?.error).toBeUndefined()
      await rm(state, { recursive: true, force: true })
    }
  })
})
