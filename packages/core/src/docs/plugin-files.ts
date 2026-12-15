import { readFile, realpath, stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { DocsError } from './build'
import { PLUGIN_REF } from './extends'
import { pluginDocFolders } from './plugin-folders'

export { pluginDocFolders, setPluginDocFolders } from './plugin-folders'

/**
 * Arquivos de documentação dos plugins (contributes.docFiles), citados como `plugin:<id>/<caminho>`: o design, as
 * páginas-base do `extends:`, os trechos do `{{> include}}`, os blocos vivos do `{{> widget}}`, os modelos de documento
 * e os rulesets do `extends` do lint. Só leitura, só dentro da pasta que o plugin traz, e só com o plugin ligado.
 * De onde vêm as pastas: plugin-folders.ts.
 */

export const isPluginPath = (rel: string): boolean => rel.startsWith('plugin:')

/** O arquivo de um plugin no disco: dentro da pasta que ele traz, pelo caminho real (link para fora não vale). */
export async function pluginFilePath(rel: string, folders?: Record<string, string>): Promise<string> {
  const [, id, inner] = PLUGIN_REF.exec(rel) ?? []
  if (!id || !inner) throw new DocsError(`"${rel}": use plugin:<id do plugin>/<caminho>`)
  const given = (folders ?? (await pluginDocFolders()))[id]
  // O caminho real da pasta também: no Windows o nome curto (RUNNER~1) e o longo da mesma pasta não se comparam.
  const root = given && (await realpath(given).catch(() => given))
  if (!root) throw new DocsError(`"${rel}": o plugin ${id} não está instalado e ligado, ou não traz arquivos de documentação (contributes.docFiles)`)
  const parts = inner.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..')) throw new DocsError(`"${rel}": caminho inválido dentro do plugin`)
  const path = await realpath(join(root, ...parts)).catch((err: NodeJS.ErrnoException) => {
    throw Object.assign(new DocsError(`"${rel}" não existe no plugin ${id}`), { code: err.code })
  })
  if (path !== root && !path.startsWith(root + sep)) throw new DocsError(`"${rel}" sai da pasta do plugin ${id}`)
  return path
}

/** O texto de um arquivo de plugin, até `max` bytes. */
export async function readPluginText(rel: string, max = 1024 * 1024): Promise<string> {
  const path = await pluginFilePath(rel)
  const info = await stat(path)
  if (!info.isFile()) throw new DocsError(`"${rel}" não é um arquivo`)
  if (info.size > max) throw new DocsError(`"${rel}" passa de ${max >= 1024 * 1024 ? `${max / 1024 / 1024} MB` : `${Math.round(max / 1024)} KB`}`)
  return readFile(path, 'utf8')
}
