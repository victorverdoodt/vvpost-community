import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { clearVaultKeyCache, keyId, vaultKey } from '@vvpost/core/keychain'
import { nativeKeyring, setNativeKeyringForTests, type KeyringModule } from '@vvpost/core/native-keyring'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  setNativeKeyringForTests(undefined)
  clearVaultKeyCache()
})
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-chave-'))
  dirs.push(d)
  return d
}

/** Um Gerenciador de Credenciais em memória, no lugar do módulo nativo. */
function fakeKeyring(store = new Map<string, string>(), { fail = false } = {}): KeyringModule & { store: Map<string, string> } {
  class Entry {
    constructor(
      private service: string,
      private account: string
    ) {}
    getPassword() {
      if (fail) throw new Error('Gerenciador de Credenciais indisponível')
      return store.get(`${this.service}/${this.account}`) ?? null
    }
    setPassword(password: string) {
      if (fail) throw new Error('Gerenciador de Credenciais indisponível')
      store.set(`${this.service}/${this.account}`, password)
    }
  }
  return { Entry, store }
}

// Um caminho com byte nulo faz o execFile lançar na hora, como o "spawn UNKNOWN" do Windows quando
// o PowerShell é bloqueado: o erro não passa pelo callback.
const NO_POWERSHELL = { SystemRoot: 'C:\\Win\0dows' }

describe('chave do cofre no Windows', () => {
  it('fica no Gerenciador de Credenciais pelo módulo nativo, sem PowerShell, e é a mesma na próxima abertura', async () => {
    const dir = tmp()
    const native = fakeKeyring()
    setNativeKeyringForTests(native)
    const key = await vaultKey(dir, NO_POWERSHELL, 'win32')
    expect(key.kind).toBe('windows-credential')
    expect(native.store.get('vvpost/vault-key')).toBe(key.key.toString('base64'))
    expect(existsSync(join(dir, 'vault.key'))).toBe(false)
    clearVaultKeyCache()
    expect((await vaultKey(dir, NO_POWERSHELL, 'win32')).id).toBe(key.id)
  })

  it('uma chave em arquivo passa para o Gerenciador de Credenciais e o arquivo some', async () => {
    const dir = tmp()
    const old = Buffer.alloc(32, 3)
    writeFileSync(join(dir, 'vault.key'), `${old.toString('base64')}\n`)
    setNativeKeyringForTests(fakeKeyring())
    const key = await vaultKey(dir, NO_POWERSHELL, 'win32')
    expect(key).toMatchObject({ kind: 'windows-credential', id: keyId(old) })
    expect(existsSync(join(dir, 'vault.key'))).toBe(false)
  })

  it('regressão: sem o módulo nativo e com o PowerShell bloqueado (spawn UNKNOWN), cai na chave em arquivo sem erro', async () => {
    const dir = tmp()
    setNativeKeyringForTests(null)
    const key = await vaultKey(dir, NO_POWERSHELL, 'win32')
    expect(key.kind).toBe('file')
    expect(existsSync(join(dir, 'vault.key'))).toBe(true)
    clearVaultKeyCache()
    expect((await vaultKey(dir, NO_POWERSHELL, 'win32')).id).toBe(key.id)
  })

  it('Gerenciador de Credenciais que dá erro também cai no arquivo', async () => {
    const dir = tmp()
    setNativeKeyringForTests(fakeKeyring(new Map(), { fail: true }))
    expect((await vaultKey(dir, NO_POWERSHELL, 'win32')).kind).toBe('file')
  })
})

describe('módulo nativo', () => {
  it('carrega o @napi-rs/keyring do node_modules', () => {
    expect(typeof nativeKeyring()?.Entry).toBe('function')
  })
})
