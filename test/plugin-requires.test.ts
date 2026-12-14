import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { validatePluginManifest } from '@vvpost/schemas'
import { missingRequires, PluginManager } from '@vvpost/core/plugins/manager'
import type { PluginCatalogListing, PluginInfo, PluginInstallPreview } from '@vvpost/core/types'
import { previewPluginList } from '../src/main/plugin-install-list'

/**
 * Ferramentas e kits que as estendem (pedido do Victor, 14/12): requires (as dependências entre plugins, instaladas
 * antes pelo catálogo), contributes.extensionPoints (os pontos que uma ferramenta abre) e contributes.extends (o que um
 * kit contribui neles).
 */

const OFFICIAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins')
const base = { name: 'X', version: '1.0.0', main: 'index.js', apiVersion: 1 }

describe('manifesto', () => {
  it('aceita a ferramenta com pontos e o kit que a estende', () => {
    expect(validatePluginManifest({ ...base, id: 'ferramenta-re', contributes: { extensionPoints: [{ id: 'emuladores', description: 'Emuladores do oráculo.' }] } }).ok).toBe(true)
    expect(validatePluginManifest({ ...base, id: 'kit-ps1', requires: { 'ferramenta-re': '^1.0.0' }, contributes: { extends: { 'ferramenta-re': { emuladores: { ps1: 'pcsx-redux' } } } } }).ok).toBe(true)
  })

  it('recusa estender sem requires, depender de si, ponto repetido e faixa inválida', () => {
    const issues = (m: object) => {
      const r = validatePluginManifest({ ...base, ...m })
      return r.ok ? [] : r.issues.map((i) => i.message)
    }
    expect(issues({ id: 'kit-ps1', contributes: { extends: { 'ferramenta-re': { emuladores: {} } } } })).toEqual([expect.stringMatching(/sem tê-lo em requires/)])
    expect(issues({ id: 'kit-ps1', requires: { 'kit-ps1': '*' }, contributes: { kits: { plugin: 'vvpost-vvbuilder' } } })).toEqual([expect.stringMatching(/dele mesmo/)])
    expect(issues({ id: 're', contributes: { extensionPoints: [{ id: 'a', description: 'a' }, { id: 'a', description: 'b' }] } })).toEqual([expect.stringMatching(/repetido/)])
    expect(issues({ id: 'kit', requires: { re: 'qualquer' }, contributes: { kits: { plugin: 'vvpost-vvbuilder' } } }).length).toBeGreaterThan(0)
  })
})

describe('dependências que faltam', () => {
  const info = (id: string, version: string, extra: Partial<PluginInfo> = {}): PluginInfo =>
    ({ id, name: id, version, source: 'user', dir: '', enabled: true, state: 'stopped', contributions: [], permissions: { network: [], summary: [] }, ...extra }) as PluginInfo

  it('aponta o que não está ligado na faixa', () => {
    const plugins = [
      info('re', '1.2.0'),
      info('midia', '2.0.0', { enabled: false }),
      info('kit-ps1', '1.0.0', { requires: { re: '^1.0.0' } }),
      info('kit-video', '1.0.0', { requires: { midia: '*', remotion: '*', re: '^2.0.0' } })
    ]
    expect([...missingRequires(plugins)]).toEqual([['kit-video', ['midia *', 'remotion *', 're ^2.0.0']]])
  })
})

describe('instalar pelo catálogo', () => {
  const listing = (name: string, ids: string[]): PluginCatalogListing =>
    ({ source: { name, url: `https://${name}/index.json`, builtin: false }, plugins: ids.map((id) => ({ id, latest: '1.0.0' })) }) as unknown as PluginCatalogListing
  const fake = (listings: PluginCatalogListing[], requires: Record<string, Record<string, string>>, installed: Record<string, string> = {}, versions: Record<string, string> = {}) => {
    const asked: string[] = []
    return {
      asked,
      manager: {
        browseCatalog: async () => listings,
        catalog: async () => ({ plugins: Object.entries(installed).map(([id, version]) => ({ id, version })) }) as never,
        install: async () => ({}) as never,
        previewFromCatalog: async (url: string, id: string): Promise<PluginInstallPreview> => {
          asked.push(`${id}@${new URL(url).host}`)
          return { id: `p-${id}`, canInstall: true, problems: [], origin: {}, plugin: { id, version: versions[id] ?? '1.0.0', ...(requires[id] && { requires: requires[id] }) } } as unknown as PluginInstallPreview
        }
      }
    }
  }

  it('as dependências entram antes, da fonte do kit ou da única fonte que as tem', async () => {
    const { manager, asked } = fake([listing('privado', ['kit-ps1']), listing('comunidade', ['re', 'midia'])], { 'kit-ps1': { re: '^1.0.0', midia: '*' }, re: { midia: '*' } })
    const items = await previewPluginList(manager, ['kit-ps1'])
    expect(items.map((i) => [i.id, i.status, i.source, i.requiredBy])).toEqual([
      ['midia', 'ready', 'comunidade', 're'],
      ['re', 'ready', 'comunidade', 'kit-ps1'],
      ['kit-ps1', 'ready', 'privado', undefined]
    ])
    expect(asked).toEqual(['kit-ps1@privado', 're@comunidade', 'midia@comunidade'])
  })

  it('a dependência instalada na faixa fica; fora da faixa ou ausente, a lista falha com o motivo', async () => {
    const ok = fake([listing('privado', ['kit-ps1', 're'])], { 'kit-ps1': { re: '^1.0.0' } }, { re: '1.4.0' })
    expect((await previewPluginList(ok.manager, ['kit-ps1'])).map((i) => i.id)).toEqual(['kit-ps1'])
    const velha = fake([listing('privado', ['kit-ps1', 're'])], { 'kit-ps1': { re: '^2.0.0' } }, { re: '1.4.0' })
    expect((await previewPluginList(velha.manager, ['kit-ps1'])).find((i) => i.id === 're')).toMatchObject({ status: 'failed', reason: expect.stringMatching(/pede re \^2\.0\.0/) })
    const sem = fake([listing('privado', ['kit-ps1'])], { 'kit-ps1': { re: '*' } })
    expect((await previewPluginList(sem.manager, ['kit-ps1'])).find((i) => i.id === 're')).toMatchObject({ status: 'failed', reason: expect.stringMatching(/kit-ps1 depende de re/) })
  })

  it('ciclo entre plugins não trava a lista', async () => {
    const { manager } = fake([listing('a', ['x', 'y'])], { x: { y: '*' }, y: { x: '*' } })
    expect((await previewPluginList(manager, ['x'])).map((i) => i.id)).toEqual(['y', 'x'])
  })
})

describe('pontos de extensão no gerenciador', () => {
  let userData: string
  let manager: PluginManager
  beforeEach(() => {
    userData = mkdtempSync(join(tmpdir(), 'vvpost-requires-'))
    manager = new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200 })
  })
  afterEach(async () => {
    await manager.shutdown()
    rmSync(userData, { recursive: true, force: true })
  })
  const plugin = (manifest: Record<string, unknown>) => {
    const root = join(userData, 'plugins', manifest['id'] as string)
    mkdirSync(root, { recursive: true })
    writeFileSync(join(root, 'vvpost-plugin.json'), JSON.stringify({ ...base, name: manifest['id'], ...manifest }))
    writeFileSync(join(root, 'index.js'), 'module.exports = {}')
  }

  it('entrega à ferramenta o que os kits ligados contribuem nos pontos dela, e avisa a dependência que falta', async () => {
    plugin({ id: 'ferramenta-re', version: '1.1.0', contributes: { extensionPoints: [{ id: 'emuladores', description: 'Emuladores.' }] } })
    plugin({ id: 'kit-ps1', requires: { 'ferramenta-re': '^1.0.0' }, contributes: { kits: { plugin: 'vvpost-vvbuilder' }, extends: { 'ferramenta-re': { emuladores: { ps1: 'pcsx-redux' }, inexistente: 1 } } } })
    plugin({ id: 'kit-n64', requires: { 'ferramenta-re': '^2.0.0' }, contributes: { kits: { plugin: 'vvpost-vvbuilder' }, extends: { 'ferramenta-re': { emuladores: { n64: 'mupen' } } } } })
    expect(await manager.extensionsFor('ferramenta-re')).toEqual({
      emuladores: [
        { pluginId: 'kit-n64', value: { n64: 'mupen' } },
        { pluginId: 'kit-ps1', value: { ps1: 'pcsx-redux' } }
      ]
    })
    const plugins = (await manager.catalog()).plugins
    expect(plugins.find((p) => p.id === 'kit-ps1')).toMatchObject({ requires: { 'ferramenta-re': '^1.0.0' }, extends: ['ferramenta-re'] })
    expect(plugins.find((p) => p.id === 'kit-ps1')!.missingRequires).toBeUndefined()
    expect(plugins.find((p) => p.id === 'kit-n64')!.missingRequires).toEqual(['ferramenta-re ^2.0.0'])
    expect(plugins.find((p) => p.id === 'ferramenta-re')!.extensionPoints).toEqual([{ id: 'emuladores', description: 'Emuladores.' }])
    await manager.setEnabled('ferramenta-re', false)
    expect(await manager.extensionsFor('ferramenta-re')).toEqual({})
  })
})
