import { describe, expect, it } from 'vitest'
import { GUARDS, plan } from '../scripts/check-changed.mjs'

type Plan = { format: boolean; docs: string; types: string[]; tests: 'all' | string[]; guards: string[] }
const p = (files: string[], o: { hasBuild?: boolean } = {}) => plan(files, o) as Plan

describe('check:changed: o plano pelos arquivos alterados', () => {
  it('um arquivo do CLI: só o tsc do node, os testes que o importam e a guarda da tradução', () => {
    expect(p(['src/main/cli/plugin-dev.ts'])).toMatchObject({ format: true, docs: 'skip', types: ['node'], tests: ['src/main/cli/plugin-dev.ts', 'test/i18n.test.ts'] })
  })

  it('o renderer passa pelo tsc web e pelo node, com as guardas da tradução e dos tokens', () => {
    const plan = p(['src/renderer/src/modules/plugin-pages/PluginPageFrame.tsx'])
    expect(plan.types).toEqual(['node', 'web'])
    expect(plan.tests).toEqual(['src/renderer/src/modules/plugin-pages/PluginPageFrame.tsx', 'test/i18n.test.ts', 'test/design-tokens.test.ts'])
  })

  it('o motor confere o próprio tsconfig e a fronteira (sem Electron nem renderer)', () => {
    const plan = p(['packages/core/src/plugins/probe.ts'])
    expect(plan.types).toEqual(['node', 'core'])
    expect(plan.guards).toEqual(['test/i18n.test.ts', 'test/core-boundary.test.ts'])
  })

  it('um teste alterado roda ele mesmo; dependência, tsconfig ou a configuração do Vitest rodam tudo', () => {
    expect(p(['test/plugin-dev.test.ts'])).toMatchObject({ types: ['node'], tests: ['test/plugin-dev.test.ts'] })
    for (const f of ['package-lock.json', 'tsconfig.web.json', 'vitest.config.mts', 'test/setup-vault.ts']) {
      expect(p([f])).toMatchObject({ types: ['node', 'web', 'core'], tests: 'all' })
    }
  })

  it('só documentação: formato e docs:check (com o build), sem tsc nem testes', () => {
    expect(p(['vvpost/docs/repo/docs/plugins.md', 'docs/plugins.md'], { hasBuild: true })).toMatchObject({ docs: 'run', types: [], tests: [] })
    expect(p(['README.md']).docs).toBe('no-build')
    expect(p([])).toMatchObject({ format: false, docs: 'skip', types: [], tests: [] })
  })

  it('cada guarda aponta para um teste que existe', async () => {
    const { existsSync } = await import('node:fs')
    for (const g of GUARDS as { test: string }[]) expect(existsSync(g.test), g.test).toBe(true)
  })
})
