import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DriverDownloadError,
  findLocalDriver,
  installDriver,
  installDriverFrom,
  localDriverDirs,
  OFFICIAL_DRIVERS,
  officialDriver,
  packPluginDir,
  rememberDriverFolder,
  savedDriverFolders
} from '@vvpost/core/database/drivers'
import { sha256Hex } from '@vvpost/core/plugins/registry'
import { PluginManager } from '@vvpost/core/plugins/manager'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DRIVERS = join(ROOT, 'drivers')

/**
 * O hash fixado no código é o do pacote em drivers/pacotes/, que é o pack da pasta do driver. Mudou o
 * driver: suba a versão no manifesto e no OFFICIAL_DRIVERS e rode com VVPOST_UPDATE_DRIVERS=1, que
 * regrava o .zip e mostra o hash novo.
 */
describe('drivers oficiais', () => {
  it.each(OFFICIAL_DRIVERS.map((d) => [d.plugin, d] as const))('%s: o pacote de drivers/pacotes é o da pasta e confere com o hash do código', async (_, driver) => {
    const dir = join(DRIVERS, driver.plugin)
    const manifest = JSON.parse(readFileSync(join(dir, 'vvpost-plugin.json'), 'utf8')) as { id: string; version: string; contributes: { adapters: { protocol: string; database?: { engine: string } }[] } }
    expect(manifest.id).toBe(driver.plugin)
    expect(manifest.version).toBe(driver.version)
    expect(manifest.contributes.adapters.map((a) => [a.protocol, a.database?.engine])).toEqual([[driver.protocol, driver.engine]])
    const zip = await packPluginDir(dir)
    const dist = join(DRIVERS, 'pacotes', driver.file)
    if (process.env['VVPOST_UPDATE_DRIVERS'] === '1') {
      mkdirSync(dirname(dist), { recursive: true })
      writeFileSync(dist, zip)
      console.log(`${driver.file}: ${sha256Hex(zip)}`)
    }
    expect(sha256Hex(readFileSync(dist)), `${driver.file} desatualizado: rode com VVPOST_UPDATE_DRIVERS=1`).toBe(sha256Hex(zip))
    expect(sha256Hex(zip), `atualize o sha256 de ${driver.plugin} em database/drivers.ts`).toBe(driver.sha256)
  })

  it('acha pelo banco, pelo protocolo e pelo id', () => {
    expect(officialDriver('postgresql')?.plugin).toBe('vvpost-driver-postgres')
    expect(officialDriver('vvpost-driver-postgres')?.engine).toBe('postgres')
    expect(officialDriver('mariadb')?.plugin).toBe('vvpost-driver-mysql')
    expect(officialDriver('mysql')?.protocol).toBe('mysql')
    expect(officialDriver('mssql')?.plugin).toBe('vvpost-driver-sqlserver')
    expect(officialDriver('oracle')?.plugin).toBe('vvpost-driver-oracle')
    expect(officialDriver('mongodb+srv')?.plugin).toBe('vvpost-driver-mongodb')
    expect(officialDriver('db2')).toBeUndefined()
  })
})

describe('instalação sob demanda', () => {
  let userData: string
  let manager: PluginManager
  const driver = OFFICIAL_DRIVERS[0]!
  beforeEach(() => {
    userData = mkdtempSync(join(tmpdir(), 'vvpost-drivers-'))
    manager = new PluginManager({ officialDir: join(userData, 'nenhum'), userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
  })
  afterEach(async () => {
    await manager.shutdown()
    rmSync(userData, { recursive: true, force: true })
  })

  it('baixa do espelho, confere o hash, instala e não baixa de novo', async () => {
    const urls: string[] = []
    const fetcher = async (url: string) => {
      urls.push(url)
      return readFileSync(join(DRIVERS, 'pacotes', driver.file))
    }
    const options = { fetcher, baseUrl: 'https://espelho.example.com/drivers', stagingDir: join(userData, 'staging') }
    expect(await installDriver(manager, driver, options)).toEqual({ installed: true, version: driver.version })
    expect(urls).toEqual([`https://espelho.example.com/drivers/${driver.file}`])
    const installed = (await manager.catalog()).plugins.find((p) => p.id === driver.plugin)
    expect(installed).toMatchObject({ version: driver.version, origin: { kind: 'registry', location: urls[0] } })
    expect((await manager.runner()).find('adapter', 'postgres')).toMatchObject({ pluginId: driver.plugin, contribution: { database: { engine: 'postgres' } } })
    expect(await installDriver(manager, driver, options)).toEqual({ installed: false, version: driver.version })
    expect(urls).toHaveLength(1)
  })

  it('pacote que não confere com o hash do código não é instalado', async () => {
    const fetcher = async () => Buffer.concat([readFileSync(join(DRIVERS, 'pacotes', driver.file)), Buffer.from('x')])
    await expect(installDriver(manager, driver, { fetcher, baseUrl: 'https://espelho.example.com/', stagingDir: join(userData, 'staging') })).rejects.toThrow(
      /não confere com o SHA-256.*nada foi instalado/
    )
    expect((await manager.catalog()).plugins.some((p) => p.id === driver.plugin)).toBe(false)
  })
})

describe('driver de uma pasta local (sem rede)', () => {
  let userData: string
  let manager: PluginManager
  const driver = OFFICIAL_DRIVERS[0]!
  const offline = async () => {
    throw new Error('getaddrinfo ENOTFOUND raw.githubusercontent.com')
  }
  beforeEach(() => {
    userData = mkdtempSync(join(tmpdir(), 'vvpost-drivers-local-'))
    manager = new PluginManager({ officialDir: join(userData, 'nenhum'), userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json') })
  })
  afterEach(async () => {
    await manager.shutdown()
    rmSync(userData, { recursive: true, force: true })
  })

  it('download falhou: instala o pacote achado numa pasta local e diz de onde veio', async () => {
    const folder = join(userData, 'pendrive')
    mkdirSync(folder)
    writeFileSync(join(folder, driver.file), readFileSync(join(DRIVERS, 'pacotes', driver.file)))
    const done = await installDriver(manager, driver, { fetcher: offline, baseUrl: 'https://espelho.example.com/', stagingDir: join(userData, 'staging'), localDirs: [join(userData, 'nao-existe'), folder] })
    expect(done).toEqual({ installed: true, version: driver.version, from: join(folder, driver.file) })
    expect((await manager.catalog()).plugins.find((p) => p.id === driver.plugin)).toMatchObject({ version: driver.version, origin: { kind: 'archive', location: join(folder, driver.file) } })
  })

  it('download falhou e nenhuma pasta tem o pacote: o erro ensina a apontar a pasta', async () => {
    const empty = join(userData, 'vazia')
    mkdirSync(empty)
    const failure = installDriver(manager, driver, { fetcher: offline, baseUrl: 'https://espelho.example.com/', stagingDir: join(userData, 'staging'), localDirs: [empty] })
    await expect(failure).rejects.toBeInstanceOf(DriverDownloadError)
    await expect(failure).rejects.toThrow(/ENOTFOUND.*--from <pasta> ou VVPOST_DRIVERS_DIR.*vazia/s)
  })

  it('aceita a pasta do driver extraída, um .zip renomeado e um clone do repositório', async () => {
    // A pasta do driver (o conteúdo do .zip): o pack dela é o mesmo pacote, conferido pelo hash.
    expect((await findLocalDriver(driver, [join(DRIVERS, driver.plugin)])).found?.location).toBe(join(DRIVERS, driver.plugin))
    // O clone do repositório: acha em drivers/pacotes/.
    expect((await findLocalDriver(driver, [ROOT])).found?.location).toBe(join(DRIVERS, 'pacotes', driver.file))
    const renamed = join(userData, 'downloads')
    mkdirSync(renamed)
    writeFileSync(join(renamed, 'driver (1).zip'), readFileSync(join(DRIVERS, 'pacotes', driver.file)))
    expect((await findLocalDriver(driver, [renamed])).found?.location).toBe(join(renamed, 'driver (1).zip'))
  })

  it('pacote local de outra versão não é instalado e a mensagem diz qual achou', async () => {
    const folder = join(userData, 'velho')
    mkdirSync(folder)
    const old = join(folder, 'vvpost-driver-postgres-1.0.0.zip')
    writeFileSync(old, readFileSync(join(DRIVERS, 'pacotes', 'vvpost-driver-postgres-1.0.0.zip')))
    await expect(installDriverFrom(manager, driver, folder, { stagingDir: join(userData, 'staging') })).rejects.toThrow(/outra versão.*vvpost-driver-postgres-1\.0\.0\.zip/)
    expect((await manager.catalog()).plugins.some((p) => p.id === driver.plugin)).toBe(false)
  })

  it('installDriverFrom instala sem rede e a pasta fica lembrada para a próxima vez', async () => {
    const done = await installDriverFrom(manager, driver, join(DRIVERS, 'pacotes'), { stagingDir: join(userData, 'staging') })
    expect(done).toMatchObject({ installed: true, version: driver.version })
    await rememberDriverFolder(userData, join(DRIVERS, 'pacotes', driver.file))
    expect(await savedDriverFolders(userData)).toEqual([join(DRIVERS, 'pacotes')])
    expect(await localDriverDirs(userData, { VVPOST_DRIVERS_DIR: ['/a', '/b'].join(delimiter) })).toEqual(['/a', '/b', join(DRIVERS, 'pacotes')])
  })
})
