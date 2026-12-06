import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/**
 * O núcleo não lê código: o CLI ou o MCP rodados como processo à parte só acham rotas, tabelas e configuração com os
 * extratores oficiais instalados. Monta os oficiais (scripts/build-official-extractors.mjs) na pasta de plugins de um
 * userData próprio e devolve o env que aponta para ele, como `vvpost plugin install --detect --yes` deixaria.
 */
export function officialExtractorsEnv(base: string): { VVPOST_USER_DATA: string } {
  const userData = join(base, 'userdata-extratores')
  const plugins = join(userData, 'plugins')
  if (!existsSync(plugins)) {
    mkdirSync(userData, { recursive: true })
    execFileSync(process.execPath, [join(__dirname, '..', 'scripts', 'build-official-extractors.mjs'), plugins], { stdio: 'pipe' })
  }
  return { VVPOST_USER_DATA: userData }
}
