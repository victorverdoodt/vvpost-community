import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { packageVersion, syncVersion } from '../scripts/set-version.mjs'
import { VVPOST_VERSION } from '../src/main/version'

const root = join(__dirname, '..')
const FILES = ['package.json', 'package-lock.json', 'packages/cli/package.json', 'README.md', 'vvpost/docs/repo/README.md', 'README.pt-BR.md', 'vvpost/docs/repo/README.pt-BR.md', 'site/index.html', 'site/pt-BR/index.html']

describe('versão do VVPost', () => {
  let tmp: string | undefined
  afterEach(() => tmp && rmSync(tmp, { recursive: true, force: true }))

  it('README, site, pacote do CLI e lock citam a versão do package.json', () => {
    // Falhou? Rode npm run version:set <versão> (scripts/set-version.mjs).
    expect(syncVersion(root, packageVersion(root))).toEqual([])
  })

  it('o CLI e o MCP usam a versão do package.json', () => {
    expect(VVPOST_VERSION).toBe(packageVersion(root))
  })

  it('version:set troca a versão em todos os arquivos, links de download incluídos', () => {
    tmp = mkdtempSync(join(tmpdir(), 'vvpost-versao-'))
    for (const file of FILES) cpSync(join(root, file), join(tmp, file), { recursive: true })
    expect(syncVersion(tmp, '9.8.7-rc.1', { write: true })).toEqual(FILES)
    expect(syncVersion(tmp, '9.8.7-rc.1')).toEqual([])
    const site = readFileSync(join(tmp, 'site/index.html'), 'utf8')
    expect(site).toContain('releases/download/v9.8.7-rc.1/VVPost-9.8.7-rc.1-win-x64.exe')
    expect(site).toContain('"softwareVersion":"9.8.7-rc.1"')
    expect(site).not.toContain(packageVersion(root))
    expect(readFileSync(join(tmp, 'README.pt-BR.md'), 'utf8')).toContain('(`v9.8.7-rc.1`, ainda beta)')
  })

  it('recusa versão fora do formato', () => {
    expect(() => syncVersion(root, 'v1.2')).toThrow('versão inválida')
  })
})
