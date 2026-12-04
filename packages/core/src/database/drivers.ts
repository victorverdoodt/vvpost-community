import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeZip } from '../plugins/archive'
import type { PluginManager } from '../plugins/manager'
import { defaultFetcher, sha256Hex, type Fetcher } from '../plugins/registry'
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
    version: '1.2.0',
    file: 'vvpost-driver-postgres-1.2.0.zip',
    sha256: '2dc3d15b30536734584056ce7fc56a1f8163380761331a4fa0d3bf91f5ae06cc',
    license: 'Apache-2.0'
  },
  {
    engine: 'mysql',
    protocol: 'mysql',
    plugin: 'vvpost-driver-mysql',
    version: '1.0.0',
    file: 'vvpost-driver-mysql-1.0.0.zip',
    sha256: '3f7866f9712431bb5cb231bc6de200842dd7d70bb3f285ebb370910201e00854',
    license: 'Apache-2.0'
  },
  {
    engine: 'sqlserver',
    protocol: 'sqlserver',
    plugin: 'vvpost-driver-sqlserver',
    version: '1.0.0',
    file: 'vvpost-driver-sqlserver-1.0.0.zip',
    sha256: '0940955dffd36598a0f843392ec321480b5a3b2d50c3158fb35e8870c4613232',
    license: 'Apache-2.0'
  },
  {
    engine: 'oracle',
    protocol: 'oracle',
    plugin: 'vvpost-driver-oracle',
    version: '1.0.0',
    file: 'vvpost-driver-oracle-1.0.0.zip',
    sha256: 'bccbbf02fbe0b0b8216841acccdb166b700b243006852e40c2ccd4259e33411f',
    // O node-oracledb (modo thin) vai empacotado no driver: Apache-2.0 ou UPL-1.0.
    license: 'Apache-2.0'
  },
  {
    engine: 'mongodb',
    protocol: 'mongodb',
    plugin: 'vvpost-driver-mongodb',
    version: '1.0.0',
    file: 'vvpost-driver-mongodb-1.0.0.zip',
    sha256: 'd9f23a47d61575bfd28b3290c9d49e78dae8d15a462bf28997ea749dab59fe4b',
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
}

/**
 * Baixa, confere e instala o driver oficial. Devolve o que foi instalado; lança com a mensagem para
 * a pessoa (rede, hash, prévia recusada). Já instalado na mesma versão: não baixa de novo.
 */
export async function installDriver(manager: PluginManager, driver: OfficialDriver, options: InstallDriverOptions): Promise<{ installed: boolean; version: string }> {
  const catalog = await manager.catalog()
  const current = catalog.plugins.find((p) => p.id === driver.plugin)
  if (current && current.version === driver.version) return { installed: false, version: current.version }
  const base = options.baseUrl ?? driversBaseUrl()
  const url = new URL(driver.file, base.endsWith('/') ? base : `${base}/`).toString()
  const fetcher = options.fetcher ?? defaultFetcher
  let data: Buffer
  try {
    data = await fetcher(url, { maxBytes: MAX_DRIVER_BYTES, ...(options.signal && { signal: options.signal }) })
  } catch (err) {
    throw new Error(t('não baixou o driver {plugin} de {url}: {message}', { plugin: `${driver.plugin}@${driver.version}`, url, message: (err as Error).message }))
  }
  if (sha256Hex(data) !== driver.sha256) {
    throw new Error(t('o pacote baixado de {url} não confere com o SHA-256 do driver {plugin}: nada foi instalado', { url, plugin: `${driver.plugin}@${driver.version}` }))
  }
  await mkdir(options.stagingDir, { recursive: true })
  const file = join(options.stagingDir, `${randomUUID()}.zip`)
  await writeFile(file, data)
  try {
    const preview = await manager.previewArchive(file, { kind: 'registry', location: url, registry: base })
    if (!preview.canInstall || preview.plugin?.id !== driver.plugin || preview.plugin.version !== driver.version) {
      throw new Error(t('o driver {plugin} não pôde ser instalado: {problems}', { plugin: driver.plugin, problems: preview.problems.join('; ') || t('pacote diferente do esperado') }))
    }
    await manager.install(preview.id)
    return { installed: true, version: driver.version }
  } finally {
    await rm(file, { force: true })
  }
}
