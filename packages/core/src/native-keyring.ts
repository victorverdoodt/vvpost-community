import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

/**
 * O cofre do sistema por módulo nativo (@napi-rs/keyring), sem abrir processo: no Windows, o
 * Gerenciador de Credenciais (protegido pelo DPAPI do usuário). O PowerShell não precisa existir
 * nem estar liberado.
 *
 * O módulo vem de um destes lugares, nesta ordem:
 * - no app instalado, `resources/native/keyring.node` (o electron-builder copia o binário do
 *   Windows para lá; o app não leva node_modules);
 * - no pacote npm do CLI e no repositório, o `@napi-rs/keyring` do node_modules.
 *
 * Sem nenhum dos dois (outra arquitetura, binário apagado), null: o keychain segue para o
 * PowerShell e, depois, para o arquivo.
 */
export interface KeyringEntry {
  getPassword(): string | null
  setPassword(password: string): void
}

export interface KeyringModule {
  Entry: new (service: string, account: string) => KeyringEntry
}

let loaded: KeyringModule | null | undefined
let override: KeyringModule | null | undefined

const isModule = (m: unknown): m is KeyringModule => typeof (m as KeyringModule | null)?.Entry === 'function'

function tryLoad(): KeyringModule | null {
  const req = createRequire(import.meta.url)
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const candidates: string[] = []
  if (resources) {
    const packaged = join(resources, 'native', 'keyring.node')
    if (existsSync(packaged)) candidates.push(packaged)
  }
  candidates.push('@napi-rs/keyring')
  for (const id of candidates) {
    try {
      const m: unknown = req(id)
      if (isModule(m)) return m
    } catch {
      // Sem binário para esta plataforma, ou bloqueado: tenta o próximo.
    }
  }
  return null
}

/** O módulo nativo do cofre do sistema, ou null se não carrega aqui. Carregado uma vez por processo. */
export function nativeKeyring(): KeyringModule | null {
  if (override !== undefined) return override
  if (loaded === undefined) loaded = tryLoad()
  return loaded
}

/** Para testes: troca o módulo nativo (null = indisponível; undefined volta ao real). */
export function setNativeKeyringForTests(m: KeyringModule | null | undefined): void {
  override = m
}
