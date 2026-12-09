import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { writeZip } from '../plugins/archive'
import type { PluginManager } from '../plugins/manager'
import type { PluginInfo, PluginOrigin } from '../types'
import { COMMUNITY_INDEX_KEY } from '../plugins/catalog'
import { compareVersions, defaultFetcher, sha256Hex, type Fetcher } from '../plugins/registry'
import { listPluginFiles } from '../plugins/signature'
import { t } from '../i18n'

/**
 * Drivers de banco baixados sob demanda (docs/databases.md). Nenhum vem no instalador: o VVPost
 * conhece cada versão oficial pelo SHA-256 do pacote, fixado aqui no código, baixa o .zip na
 * primeira consulta (ou no `vvpost db drivers --install`) e instala pela mesma prévia dos plugins.
 * Um pacote que não confere com o hash daqui não é instalado, venha de onde vier.
 */

export interface OfficialDriver {
  engine: string
  /** O adapter que o driver contribui (o protocolo do endpoint e do nó). */
  protocol: string
  plugin: string
  version: string
  /** Nome do pacote em drivers/pacotes/ e no espelho. */
  file: string
  sha256: string
  license: string
}

export const OFFICIAL_DRIVERS: readonly OfficialDriver[] = [
  {
    engine: 'postgres',
    protocol: 'postgres',
    plugin: 'vvpost-driver-postgres',
    version: '1.2.1',
    file: 'vvpost-driver-postgres-1.2.1.zip',
    sha256: '855944dcf19511be05edbb1be92d19093e063e6a7cbf52b95d2930bad46ceb2f',
    license: 'Apache-2.0'
  },
  {
    engine: 'mysql',
    protocol: 'mysql',
    plugin: 'vvpost-driver-mysql',
    version: '1.0.1',
    file: 'vvpost-driver-mysql-1.0.1.zip',
    sha256: 'c5f25890867b94bdc2fff7cf8717c1e3d0c25d3bd8a9f9c37eb6a1f06435d63b',
    license: 'Apache-2.0'
  },
  {
    engine: 'sqlserver',
    protocol: 'sqlserver',
    plugin: 'vvpost-driver-sqlserver',
    version: '1.0.1',
    file: 'vvpost-driver-sqlserver-1.0.1.zip',
    sha256: 'bbe073ed4b0e179d4c485f9a39b78e8898899b8d393e630357e346d059111589',
    license: 'Apache-2.0'
  },
  {
    engine: 'oracle',
    protocol: 'oracle',
    plugin: 'vvpost-driver-oracle',
    version: '1.0.1',
    file: 'vvpost-driver-oracle-1.0.1.zip',
    sha256: 'ad740c87839a8d55e8a1e091765271b97bbef28d84dc248e776728dcb765ee83',
    // O node-oracledb (modo thin) vai empacotado no driver: Apache-2.0 ou UPL-1.0.
    license: 'Apache-2.0'
  },
  {
    engine: 'mongodb',
    protocol: 'mongodb',
    plugin: 'vvpost-driver-mongodb',
    version: '1.0.1',
    file: 'vvpost-driver-mongodb-1.0.1.zip',
    sha256: '6bbcbbf62b5c2e276e25aec93ca8c40cfc45fdabf664ea2f643c97c5ff75fbd2',
    // O driver oficial do MongoDB vai empacotado no driver: Apache-2.0.
    license: 'Apache-2.0'
  }
]

/** Outros nomes do mesmo banco (o esquema da baseUrl): o MariaDB fala o protocolo do MySQL. */
const ALIASES: Readonly<Record<string, string>> = { postgresql: 'postgres', mariadb: 'mysql', mssql: 'sqlserver', mongo: 'mongodb', 'mongodb+srv': 'mongodb' }

/** De onde os pacotes vêm. `VVPOST_DRIVERS_URL` troca (o espelho de uma empresa, um servidor de teste). */
export const DEFAULT_DRIVERS_URL = 'https://raw.githubusercontent.com/victorverdoodt/vvpost-community/main/drivers/pacotes/'

export function driversBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env['VVPOST_DRIVERS_URL']?.trim() || DEFAULT_DRIVERS_URL
  return url.endsWith('/') ? url : `${url}/`
}

/** O driver oficial de um banco ou protocolo (postgres, postgresql, mysql, mariadb, sqlserver, mssql, oracle, mongodb, mongodb+srv). */
export function officialDriver(name: string): OfficialDriver | undefined {
  const key = ALIASES[name.toLowerCase()] ?? name.toLowerCase()
  return OFFICIAL_DRIVERS.find((d) => d.engine === key || d.protocol === key || d.plugin === key)
}

/**
 * O driver instalado atende no lugar do fixado no código: a mesma versão, ou uma mais nova da fonte Oficial (os
 * drivers moram em official/<id> do vvpost-plugins, montados e assinados pela curadoria). A mais nova só vale com a
 * assinatura da chave da curadoria conferida: uma pasta ou um .zip qualquer com o mesmo id não passa por oficial.
 */
export function driverUpToDate(driver: OfficialDriver, installed: Pick<PluginInfo, 'version' | 'signature' | 'origin'> | undefined): boolean {
  if (!installed) return false
  if (installed.version === driver.version) return true
  return (
    compareVersions(installed.version, driver.version) > 0 &&
    !!COMMUNITY_INDEX_KEY &&
    installed.origin?.kind === 'catalog' &&
    installed.signature?.status === 'trusted' &&
    installed.signature.publicKey === COMMUNITY_INDEX_KEY
  )
}

/** O .zip de uma pasta de plugin, byte a byte igual ao do `vvpost plugin pack`. */
export async function packPluginDir(dir: string): Promise<Buffer> {
  const files = await listPluginFiles(dir)
  return writeZip(await Promise.all(files.map(async (rel) => ({ path: rel, data: await readFile(join(dir, ...rel.split('/'))) }))))
}

const MAX_DRIVER_BYTES = 20 * 1024 * 1024

export interface InstallDriverOptions {
  fetcher?: Fetcher
  baseUrl?: string
  /** Onde o pacote baixado espera a prévia (padrão: a pasta temporária do sistema). */
  stagingDir: string
  signal?: AbortSignal
  /**
   * Pastas (ou .zip) onde procurar o pacote quando o download falha: as de `VVPOST_DRIVERS_DIR` e as
   * que a pessoa já escolheu (localDriverDirs). O pacote local passa pelo mesmo SHA-256.
   */
  localDirs?: readonly string[]
}

/**
 * Baixa, confere e instala o driver oficial. Devolve o que foi instalado; lança com a mensagem para
 * a pessoa (rede, hash, prévia recusada). Já instalado na mesma versão: não baixa de novo. Sem rede
 * (ou com um proxy que troca o pacote), procura o mesmo pacote nas pastas locais antes de desistir.
 */
export async function installDriver(manager: PluginManager, driver: OfficialDriver, options: InstallDriverOptions): Promise<{ installed: boolean; version: string; from?: string }> {
  const catalog = await manager.catalog()
  const current = catalog.plugins.find((p) => p.id === driver.plugin)
  if (current && driverUpToDate(driver, current)) return { installed: false, version: current.version }
  const base = options.baseUrl ?? driversBaseUrl()
  const url = new URL(driver.file, base.endsWith('/') ? base : `${base}/`).toString()
  const fetcher = options.fetcher ?? defaultFetcher
  let failure: Error
  try {
    const data = await fetcher(url, { maxBytes: MAX_DRIVER_BYTES, ...(options.signal && { signal: options.signal }) })
    if (sha256Hex(data) === driver.sha256) {
      await installPackage(manager, driver, data, options.stagingDir, { kind: 'registry', location: url, registry: base })
      return { installed: true, version: driver.version }
    }
    failure = new Error(t('o pacote baixado de {url} não confere com o SHA-256 do driver {plugin}: nada foi instalado', { url, plugin: `${driver.plugin}@${driver.version}` }))
  } catch (err) {
    failure = new Error(t('não baixou o driver {plugin} de {url}: {message}', { plugin: `${driver.plugin}@${driver.version}`, url, message: (err as Error).message }))
  }
  if (options.signal?.aborted) throw failure
  const local = await findLocalDriver(driver, options.localDirs ?? [])
  if (!local.found) throw new DriverDownloadError(`${failure.message}. ${localHint(driver, local.looked)}`, driver)
  await installPackage(manager, driver, local.found.data, options.stagingDir, { kind: 'archive', location: local.found.location })
  return { installed: true, version: driver.version, from: local.found.location }
}

/** O download falhou e nenhuma pasta local tinha o pacote: a interface oferece escolher a pasta. */
export class DriverDownloadError extends Error {
  readonly code = 'DRIVER_DOWNLOAD_FAILED'
  constructor(message: string, readonly driver: OfficialDriver) {
    super(message)
  }
}

function localHint(driver: OfficialDriver, looked: readonly string[]): string {
  const where = looked.length ? t('Procurado também em: {dirs}.', { dirs: looked.join(', ') }) : ''
  return `${t('Sem rede, aponte uma pasta com o pacote {file} (ou a pasta {plugin} extraída): no app, "Escolher pasta com o driver"; no terminal, --from <pasta> ou VVPOST_DRIVERS_DIR.', { file: driver.file, plugin: driver.plugin })}${where ? ` ${where}` : ''}`
}

/**
 * Instala o driver a partir de uma pasta (ou de um .zip) escolhida pela pessoa, sem rede. Vale o
 * pacote oficial com o nome de sempre, um .zip renomeado e a pasta do driver extraída: tudo é conferido
 * pelo SHA-256 fixado no código, como o download.
 */
export async function installDriverFrom(manager: PluginManager, driver: OfficialDriver, path: string, options: { stagingDir: string }): Promise<{ installed: boolean; version: string; from: string }> {
  const local = await findLocalDriver(driver, [path])
  if (!local.found) {
    const wrong = local.mismatched.length ? ` ${t('Há pacote do driver, mas de outra versão (não confere com o SHA-256 de {plugin}@{version}): {files}.', { plugin: driver.plugin, version: driver.version, files: local.mismatched.join(', ') })}` : ''
    throw new Error(`${t('{path} não tem o pacote {file} nem a pasta {plugin}.', { path: resolve(path), file: driver.file, plugin: driver.plugin })}${wrong}`)
  }
  const catalog = await manager.catalog()
  const current = catalog.plugins.find((p) => p.id === driver.plugin)
  if (current && driverUpToDate(driver, current)) return { installed: false, version: current.version, from: local.found.location }
  await installPackage(manager, driver, local.found.data, options.stagingDir, { kind: 'archive', location: local.found.location })
  return { installed: true, version: driver.version, from: local.found.location }
}

async function installPackage(manager: PluginManager, driver: OfficialDriver, data: Buffer, stagingDir: string, origin: PluginOrigin): Promise<void> {
  await mkdir(stagingDir, { recursive: true })
  const file = join(stagingDir, `${randomUUID()}.zip`)
  await writeFile(file, data)
  try {
    const preview = await manager.previewArchive(file, origin)
    if (!preview.canInstall || preview.plugin?.id !== driver.plugin || preview.plugin.version !== driver.version) {
      throw new Error(t('o driver {plugin} não pôde ser instalado: {problems}', { plugin: driver.plugin, problems: preview.problems.join('; ') || t('pacote diferente do esperado') }))
    }
    await manager.install(preview.id)
  } finally {
    await rm(file, { force: true })
  }
}

export interface LocalDriverSearch {
  found?: { data: Buffer; location: string }
  /** Pastas olhadas (para a mensagem de erro). */
  looked: string[]
  /** Pacotes do driver que existem mas não conferem com o hash (outra versão). */
  mismatched: string[]
}

/** Até quantos .zip de uma pasta são abertos para achar um pacote renomeado. */
const MAX_ZIPS_PER_DIR = 64

/**
 * Procura o pacote do driver em cada caminho: um .zip; numa pasta, o arquivo com o nome oficial,
 * qualquer .zip com o hash certo, a pasta do driver extraída (ou a própria pasta, se for ela) e as
 * subpastas pacotes/ e drivers/pacotes/ (um clone do repositório). Só devolve o que confere com o SHA-256.
 */
export async function findLocalDriver(driver: OfficialDriver, paths: readonly string[]): Promise<LocalDriverSearch> {
  const result: LocalDriverSearch = { looked: [], mismatched: [] }
  const check = async (data: Buffer, location: string): Promise<boolean> => {
    if (sha256Hex(data) === driver.sha256) {
      result.found = { data, location }
      return true
    }
    if (!result.mismatched.includes(location)) result.mismatched.push(location)
    return false
  }
  const kind = async (p: string): Promise<'file' | 'dir' | undefined> => {
    try {
      const s = await stat(p)
      return s.isDirectory() ? 'dir' : s.isFile() ? 'file' : undefined
    } catch {
      return undefined
    }
  }
  const readZip = async (file: string): Promise<Buffer | undefined> => {
    try {
      const s = await stat(file)
      return s.size > MAX_DRIVER_BYTES ? undefined : await readFile(file)
    } catch {
      return undefined
    }
  }
  const pluginId = async (dir: string): Promise<string | undefined> => {
    try {
      return (JSON.parse(await readFile(join(dir, 'vvpost-plugin.json'), 'utf8')) as { id?: string }).id
    } catch {
      return undefined
    }
  }
  const searchDir = async (dir: string): Promise<boolean> => {
    if ((await pluginId(dir)) === driver.plugin) return check(await packPluginDir(dir), dir)
    const named = join(dir, driver.file)
    if ((await kind(named)) === 'file') {
      const data = await readZip(named)
      if (data && (await check(data, named))) return true
    }
    const sub = join(dir, driver.plugin)
    if ((await kind(sub)) === 'dir' && (await pluginId(sub)) === driver.plugin && (await check(await packPluginDir(sub), sub))) return true
    let entries: string[]
    try {
      entries = await readdir(dir)
    } catch {
      return false
    }
    const zips = entries.filter((e) => e.toLowerCase().endsWith('.zip') && e !== driver.file).slice(0, MAX_ZIPS_PER_DIR)
    for (const zip of zips) {
      const file = join(dir, zip)
      const data = await readZip(file)
      if (data && sha256Hex(data) === driver.sha256) return check(data, file)
      // Um pacote do mesmo driver em outra versão: a mensagem diz que existe, mas não serve.
      if (data && zip.startsWith(`${driver.plugin}-`)) result.mismatched.push(file)
    }
    return false
  }
  for (const raw of paths) {
    const path = resolve(raw)
    const what = await kind(path)
    if (!what) continue
    result.looked.push(path)
    if (what === 'file') {
      const data = path.toLowerCase().endsWith('.zip') ? await readZip(path) : undefined
      if (data && (await check(data, path))) return result
      continue
    }
    for (const dir of [path, join(path, 'pacotes'), join(path, 'drivers', 'pacotes'), join(path, 'drivers')]) {
      if (dir !== path && (await kind(dir)) !== 'dir') continue
      if (await searchDir(dir)) return result
    }
  }
  return result
}

/** As pastas de `VVPOST_DRIVERS_DIR` (separadas como o PATH do sistema). */
export function driversDirsFromEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env['VVPOST_DRIVERS_DIR'] ?? '').split(delimiter).map((d) => d.trim()).filter(Boolean)
}

const FOLDERS_FILE = 'driver-folders.json'
const MAX_SAVED_FOLDERS = 8

interface FoldersFile {
  folders: string[]
  /** Bancos que já rodaram pela ponte JDBC: sem o driver oficial, vão direto a ela, sem esperar o download. */
  jdbc: string[]
}

async function readFolders(userDataDir: string): Promise<FoldersFile> {
  try {
    const parsed = JSON.parse(await readFile(join(userDataDir, FOLDERS_FILE), 'utf8')) as { folders?: unknown; jdbc?: unknown }
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((f): f is string => typeof f === 'string' && f.length > 0) : [])
    return { folders: strings(parsed.folders), jdbc: strings(parsed.jdbc) }
  } catch {
    return { folders: [], jdbc: [] }
  }
}

async function writeFolders(userDataDir: string, data: FoldersFile): Promise<void> {
  await mkdir(userDataDir, { recursive: true })
  await writeFile(join(userDataDir, FOLDERS_FILE), `${JSON.stringify(data, null, 2)}\n`)
}

/** As pastas que a pessoa escolheu para os drivers (a mais recente primeiro), em userData. */
export async function savedDriverFolders(userDataDir: string): Promise<string[]> {
  return (await readFolders(userDataDir)).folders
}

/** Lembra a pasta escolhida: a próxima instalação ou atualização sem rede procura nela também. */
export async function rememberDriverFolder(userDataDir: string, path: string): Promise<void> {
  const folder = resolve(path).toLowerCase().endsWith('.zip') || resolve(path).toLowerCase().endsWith('.jar') ? dirname(resolve(path)) : resolve(path)
  const data = await readFolders(userDataDir)
  await writeFolders(userDataDir, { ...data, folders: [folder, ...data.folders.filter((f) => f !== folder)].slice(0, MAX_SAVED_FOLDERS) })
}

/** Os bancos que rodam pela ponte JDBC enquanto o driver oficial não estiver instalado. */
export async function jdbcEngines(userDataDir: string): Promise<string[]> {
  return (await readFolders(userDataDir)).jdbc
}

export async function rememberJdbcEngine(userDataDir: string, engine: string): Promise<void> {
  const data = await readFolders(userDataDir)
  if (data.jdbc.includes(engine)) return
  await writeFolders(userDataDir, { ...data, jdbc: [...data.jdbc, engine] })
}

/** Onde procurar sem rede: VVPOST_DRIVERS_DIR e as pastas já escolhidas. */
export async function localDriverDirs(userDataDir: string, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  return [...new Set([...driversDirsFromEnv(env), ...(await savedDriverFolders(userDataDir))])]
}

/** O nome do arquivo, para as mensagens curtas. */
export function driverSourceLabel(location: string): string {
  return basename(location) || location
}
