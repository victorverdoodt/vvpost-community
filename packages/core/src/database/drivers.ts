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
    version: '1.1.0',
    file: 'vvpost-driver-postgres-1.1.0.zip',
    sha256: '4a1cd68227b6ebe9e2c44a29cf6314a9668eeeb53de7400767b95ceb4d6c80e2',
    license: 'Apache-2.0'
  }
]

/** De onde os pacotes vêm. `VVPOST_DRIVERS_URL` troca (o espelho de uma empresa, um servidor de teste). */
export const DEFAULT_DRIVERS_URL = 'https://raw.githubusercontent.com/victorverdoodt/vvpost-community/main/drivers/pacotes/'

export function driversBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const url = env['VVPOST_DRIVERS_URL']?.trim() || DEFAULT_DRIVERS_URL
  return url.endsWith('/') ? url : `${url}/`
}

/** O driver oficial de um banco ou protocolo (postgres, postgresql). */
export function officialDriver(name: string): OfficialDriver | undefined {
  const key = name.toLowerCase() === 'postgresql' ? 'postgres' : name.toLowerCase()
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
