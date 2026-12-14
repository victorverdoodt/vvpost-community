import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute } from 'node:path'
import type { PluginSetting } from '@vvpost/schemas'
import { t } from '../i18n'

/**
 * As configurações dos plugins (contributes.settings): o que a pessoa escolhe nesta máquina, fora do workspace, num
 * arquivo ao lado do estado dos plugins. file e folder são caminhos desta máquina (a BIOS e a ROM do kit de PS1).
 */

export type SettingValue = string | boolean
export type SettingValues = Record<string, SettingValue>

/** O nome da variável de uma configuração no contêiner: VVPOST_CONFIG_<PLUGIN>_<ID>, em maiúsculas. */
export function settingEnvName(pluginId: string, id: string): string {
  return `VVPOST_CONFIG_${pluginId}_${id}`.toUpperCase().replace(/[^A-Z0-9_]/g, '_')
}

/** Onde o arquivo ou a pasta de uma configuração aparece no contêiner. */
export function settingMountPath(pluginId: string, id: string): string {
  return `/opt/vvpost-config/${pluginId}/${id}` // i18n-ignore
}

export async function readAllSettings(file: string): Promise<Record<string, SettingValues>> {
  try {
    const doc = JSON.parse(await readFile(file, 'utf8')) as unknown
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return {}
    const out: Record<string, SettingValues> = {}
    for (const [plugin, values] of Object.entries(doc as Record<string, unknown>)) {
      if (!values || typeof values !== 'object' || Array.isArray(values)) continue
      out[plugin] = Object.fromEntries(Object.entries(values as Record<string, unknown>).filter((e): e is [string, SettingValue] => typeof e[1] === 'string' || typeof e[1] === 'boolean'))
    }
    return out
  } catch {
    return {}
  }
}

export async function writeAllSettings(file: string, all: Record<string, SettingValues>): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const clean = Object.fromEntries(Object.entries(all).filter(([, v]) => Object.keys(v).length))
  await writeFile(file, `${JSON.stringify(clean, null, 2)}\n`, { mode: 0o600 })
}

/** O valor de cada configuração: o escolhido, senão o default. */
export function effectiveSettings(fields: readonly PluginSetting[], saved: SettingValues | undefined): SettingValues {
  const out: SettingValues = {}
  for (const f of fields) {
    const v = saved?.[f.id] ?? f.default
    if (v !== undefined && v !== '') out[f.id] = v
  }
  return out
}

/** As obrigatórias sem valor. */
export function missingSettings(fields: readonly PluginSetting[], values: SettingValues): string[] {
  return fields.filter((f) => f.required && values[f.id] === undefined).map((f) => f.id)
}

/**
 * Confere uma mudança contra os campos do manifesto e devolve os valores novos. null tira o valor. file e folder
 * precisam ser caminhos absolutos que existem nesta máquina, do tipo certo.
 */
export async function applySettings(fields: readonly PluginSetting[], saved: SettingValues | undefined, change: Record<string, SettingValue | null>): Promise<SettingValues> {
  const next: SettingValues = { ...(saved ?? {}) }
  for (const [id, value] of Object.entries(change)) {
    const field = fields.find((f) => f.id === id)
    if (!field) throw new Error(t('o plugin não tem a configuração {id}', { id }))
    if (value === null) {
      delete next[id]
      continue
    }
    if (field.type === 'boolean') {
      if (typeof value !== 'boolean') throw new Error(t('{id} é sim ou não', { id }))
    } else if (typeof value !== 'string') throw new Error(t('{id} é um texto', { id }))
    else if (value.length > 4096) throw new Error(t('{id} passa de 4096 caracteres', { id }))
    else if (field.type === 'select' && !(field.options ?? []).includes(value)) throw new Error(t('{id} aceita {list}', { id, list: (field.options ?? []).join(', ') }))
    else if (field.type === 'file' || field.type === 'folder') {
      if (!isAbsolute(value)) throw new Error(t('{id} precisa de um caminho completo desta máquina', { id }))
      const info = await stat(value).catch(() => null)
      if (!info || (field.type === 'file' ? !info.isFile() : !info.isDirectory())) throw new Error(field.type === 'file' ? t('{id}: o arquivo {path} não existe', { id, path: value }) : t('{id}: a pasta {path} não existe', { id, path: value }))
    }
    next[id] = value
  }
  return next
}
