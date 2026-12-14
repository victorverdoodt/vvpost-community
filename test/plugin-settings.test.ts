import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'yaml'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { validatePluginManifest } from '@vvpost/schemas'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { settingEnvName, settingMountPath } from '@vvpost/core/plugins/settings'
import { withKitConfig } from '../src/main/containers/kits'

/**
 * Configurações de plugin (contributes.settings): o que a pessoa escolhe nesta máquina, como a BIOS, a ISO e a ROM do
 * kit de PS1, e que chega ao contêiner da imagem dos kits só leitura, com a variável de cada uma.
 */

const base = { name: 'Kit PS1', version: '1.0.0', main: 'index.js', apiVersion: 1 }
const settings = [
  { id: 'bios', title: 'BIOS', type: 'file', required: true },
  { id: 'iso', title: 'ISO', type: 'file' },
  { id: 'regiao', title: 'Região', type: 'select', options: ['ntsc-u', 'ntsc-j', 'pal'], default: 'ntsc-u' },
  { id: 'debug', title: 'Depurar', type: 'boolean' },
  { id: 'jogos', title: 'Jogos', type: 'folder' }
]

describe('manifesto', () => {
  const issues = (s: unknown[]) => {
    const r = validatePluginManifest({ ...base, id: 'kit-ps1', contributes: { kits: { plugin: 'vvpost-vvbuilder' }, settings: s } })
    return r.ok ? [] : r.issues.map((i) => i.message)
  }
  it('aceita os tipos', () => expect(issues(settings)).toEqual([]))
  it('recusa id repetido, select sem opções e default do tipo errado', () => {
    expect(issues([{ id: 'a', title: 'A', type: 'text' }, { id: 'a', title: 'A', type: 'text' }])).toEqual([expect.stringMatching(/repetid/)])
    expect(issues([{ id: 'a', title: 'A', type: 'select' }]).length).toBeGreaterThan(0)
    expect(issues([{ id: 'a', title: 'A', type: 'boolean', default: 'sim' }]).length).toBeGreaterThan(0)
  })
})

describe('no gerenciador', () => {
  let userData: string
  let manager: PluginManager
  let bios: string
  beforeEach(() => {
    userData = mkdtempSync(join(tmpdir(), 'vvpost-settings-'))
    manager = new PluginManager({ officialDir: join(userData, 'nenhum'), userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
    const root = join(userData, 'plugins', 'kit-ps1')
    mkdirSync(join(root, 'kits', 'ps1'), { recursive: true })
    writeFileSync(join(root, 'vvpost-plugin.json'), JSON.stringify({ ...base, id: 'kit-ps1', contributes: { kits: { plugin: 'vvpost-vvbuilder' }, settings } }))
    writeFileSync(join(root, 'index.js'), 'module.exports = {}')
    writeFileSync(join(root, 'kits', 'ps1', 'kit.json'), '{"id":"ps1"}')
    bios = join(userData, 'SCPH1001.BIN')
    writeFileSync(bios, 'x')
  })
  afterEach(async () => {
    await manager.shutdown()
    rmSync(userData, { recursive: true, force: true })
  })

  it('mostra o default e a obrigatória sem valor', async () => {
    expect(await manager.settingsOf('kit-ps1')).toEqual({ fields: expect.any(Array), values: { regiao: 'ntsc-u' }, missing: ['bios'] })
    expect((await manager.catalog()).plugins.find((p) => p.id === 'kit-ps1')!.missingSettings).toEqual(['bios'])
  })

  it('grava fora do workspace, só para o dono, e confere cada valor', async () => {
    const r = await manager.setSettings('kit-ps1', { bios, debug: true, regiao: 'pal' })
    expect(r).toMatchObject({ values: { bios, debug: true, regiao: 'pal' }, missing: [] })
    const file = join(userData, 'plugins.settings.json')
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ 'kit-ps1': { bios, debug: true, regiao: 'pal' } })
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o077).toBe(0)

    await expect(manager.setSettings('kit-ps1', { regiao: 'br' })).rejects.toThrow(/aceita ntsc-u, ntsc-j, pal/)
    await expect(manager.setSettings('kit-ps1', { iso: 'relativo.iso' })).rejects.toThrow(/caminho completo/)
    await expect(manager.setSettings('kit-ps1', { iso: join(userData, 'nao.iso') })).rejects.toThrow(/não existe/)
    await expect(manager.setSettings('kit-ps1', { jogos: bios })).rejects.toThrow(/pasta/)
    await expect(manager.setSettings('kit-ps1', { debug: 'sim' })).rejects.toThrow(/sim ou não/)
    await expect(manager.setSettings('kit-ps1', { outra: 'x' })).rejects.toThrow(/não tem a configuração outra/)
    await expect(manager.setSettings('nenhum', { a: 'x' })).rejects.toThrow(/não está instalado/)

    expect((await manager.setSettings('kit-ps1', { regiao: null })).values.regiao).toBe('ntsc-u')
  })

  it('leva arquivo e pasta só leitura ao contêiner dos kits, e o resto pela variável', async () => {
    await manager.setSettings('kit-ps1', { bios, jogos: userData, debug: false })
    const [kit] = await manager.kitsFor('vvpost-vvbuilder')
    expect(kit!.config).toEqual({
      mounts: [
        { host: bios, container: '/opt/vvpost-config/kit-ps1/bios' },
        { host: userData, container: '/opt/vvpost-config/kit-ps1/jogos' }
      ],
      env: {
        VVPOST_CONFIG_KIT_PS1_BIOS: '/opt/vvpost-config/kit-ps1/bios',
        VVPOST_CONFIG_KIT_PS1_REGIAO: 'ntsc-u',
        VVPOST_CONFIG_KIT_PS1_DEBUG: 'false',
        VVPOST_CONFIG_KIT_PS1_JOGOS: '/opt/vvpost-config/kit-ps1/jogos'
      }
    })
  })
})

describe('no compose', () => {
  it('nome da variável e caminho no contêiner', () => {
    expect(settingEnvName('kit-ps1', 'bios')).toBe('VVPOST_CONFIG_KIT_PS1_BIOS')
    expect(settingMountPath('kit-ps1', 'bios')).toBe('/opt/vvpost-config/kit-ps1/bios')
  })

  it('só no serviço da imagem dos kits, com $ escapado e a variável que já existia trocada', () => {
    const compose = 'services:\n  worker:\n    image: vvbuilder-kits:abc\n    environment:\n      - A=1\n      - VVPOST_CONFIG_KIT_PS1_REGIAO=velho\n  db:\n    image: postgres\n'
    const out = parse(
      withKitConfig(compose, 'vvbuilder-kits:abc', [{ mounts: [{ host: '/home/v/$bios.bin', container: '/opt/vvpost-config/kit-ps1/bios' }], env: { VVPOST_CONFIG_KIT_PS1_REGIAO: 'pal$' } }])
    ) as { services: Record<string, Record<string, unknown>> }
    expect(out.services['worker']!['volumes']).toEqual([{ type: 'bind', source: '/home/v/$$bios.bin', target: '/opt/vvpost-config/kit-ps1/bios', read_only: true }])
    expect(out.services['worker']!['environment']).toEqual(['A=1', 'VVPOST_CONFIG_KIT_PS1_REGIAO=pal$$'])
    expect(out.services['db']!['volumes']).toBeUndefined()
    expect(withKitConfig(compose, 'vvbuilder-kits:abc', [])).toBe(compose)
  })
})
