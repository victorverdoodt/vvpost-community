import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearVaultKeyCache, vaultKey } from '@vvpost/core/keychain'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  clearVaultKeyCache()
})

describe('chave do cofre', () => {
  it('regressão: o PowerShell que nem abre (spawn UNKNOWN no Windows) cai na chave em arquivo, sem erro', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-chave-'))
    dirs.push(dir)
    // Um caminho com byte nulo faz o execFile lançar na hora, como o "spawn UNKNOWN" do Windows:
    // o erro não passa pelo callback.
    const key = await vaultKey(dir, { SystemRoot: 'C:\\Win\0dows' }, 'win32')
    expect(key.kind).toBe('file')
    expect(key.key).toHaveLength(32)
    expect(existsSync(join(dir, 'vault.key'))).toBe(true)
    clearVaultKeyCache()
    // A mesma chave na próxima abertura.
    expect((await vaultKey(dir, { SystemRoot: 'C:\\Win\0dows' }, 'win32')).id).toBe(key.id)
  })
})
