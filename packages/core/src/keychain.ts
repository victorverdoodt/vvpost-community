import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { nativeKeyring } from './native-keyring'
import { t } from './i18n'

/**
 * Onde fica a chave do cofre local (vault.ts): no cofre do sistema, para que o arquivo cifrado
 * sozinho não sirva para nada. É uma chave por usuário do sistema, a mesma no app, no CLI e no
 * servidor MCP, que rodam em Node; por isso o acesso é pelas ferramentas do sistema, sem módulo
 * nativo:
 *
 * - macOS: Keychain, pelo `security`;
 * - Windows: Gerenciador de Credenciais (protegido pelo DPAPI do usuário), por módulo nativo
 *   (native-keyring.ts), sem abrir processo. Sem o módulo, o DPAPI pelo PowerShell, como era antes;
 *   uma chave que já estava no DPAPI passa para o Gerenciador de Credenciais na primeira leitura;
 * - Linux: Secret Service (GNOME Keyring, KWallet), pelo `secret-tool` da libsecret.
 *
 * Sem cofre do sistema (Linux sem libsecret, contêiner), a chave fica num arquivo só do dono na
 * pasta do cofre, fora do projeto. `VVPOST_VAULT_KEY` (base64, 32 bytes) dá a chave direto, e
 * `VVPOST_VAULT_KEYSTORE=file` força o arquivo (testes, CI).
 */
export type KeyStoreKind = 'env' | 'macos-keychain' | 'windows-credential' | 'windows-dpapi' | 'libsecret' | 'file'

export interface VaultKey {
  key: Buffer
  kind: KeyStoreKind
  /** Impressão da chave, gravada no cofre: outra chave não é confundida com cofre vazio. */
  id: string
}

const SERVICE = 'vvpost'
const ACCOUNT = 'vault-key'
const TIMEOUT_MS = 20_000

/** O cofre do sistema não está disponível aqui: vale o arquivo. */
class Unavailable extends Error {}

interface Backend {
  kind: KeyStoreKind
  /** A chave guardada, ou null se ainda não há uma. */
  get(): Promise<Buffer | null>
  set(key: Buffer): Promise<void>
  remove?(): Promise<void>
}

function run(cmd: string, args: string[], input?: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof execFile>
    try {
      child = execFile(cmd, args, { encoding: 'utf8', timeout: TIMEOUT_MS, windowsHide: true }, (err, stdout, stderr) => {
        const e = err as (NodeJS.ErrnoException & { code?: unknown }) | null
        if (e && (e.code === 'ENOENT' || e.code === 'EACCES')) return reject(new Unavailable(t('{cmd} não encontrado', { cmd })))
        if (e && typeof e.code !== 'number') return reject(new Unavailable(e.message))
        resolve({ code: e ? (e.code as unknown as number) : 0, stdout, stderr })
      })
    } catch (err) {
      // O Node lança na hora, sem passar pelo callback, quando o sistema recusa criar o processo com um
      // erro fora da lista conhecida: no Windows, "spawn UNKNOWN" (antivírus ou política que bloqueia o
      // PowerShell, por exemplo). Sem processo, o cofre do sistema não está disponível: vale o arquivo.
      return reject(new Unavailable(t('{cmd} não abriu: {message}', { cmd, message: (err as Error).message })))
    }
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(input ?? '')
  })
}

const decode = (text: string): Buffer | null => {
  const key = Buffer.from(text.trim(), 'base64')
  return key.length === 32 ? key : null
}

const macos: Backend = {
  kind: 'macos-keychain',
  async get() {
    const r = await run('security', ['find-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-w'])
    if (r.code === 44) return null // não achou
    if (r.code !== 0) throw new Unavailable(r.stderr.trim())
    return decode(r.stdout)
  },
  async set(key) {
    const r = await run('security', ['add-generic-password', '-s', SERVICE, '-a', ACCOUNT, '-l', t('VVPost: chave do cofre local'), '-U', '-w', key.toString('base64')])
    if (r.code !== 0) throw new Unavailable(r.stderr.trim())
  }
}

const libsecret: Backend = {
  kind: 'libsecret',
  async get() {
    const r = await run('secret-tool', ['lookup', 'service', SERVICE, 'account', ACCOUNT])
    // Sem o item, o secret-tool sai com 1 e nada no stderr; sem D-Bus ou sem keyring, explica no stderr.
    if (r.code !== 0) {
      if (r.stderr.trim()) throw new Unavailable(r.stderr.trim())
      return null
    }
    return decode(r.stdout)
  },
  async set(key) {
    const r = await run('secret-tool', ['store', '--label', t('VVPost: chave do cofre local'), 'service', SERVICE, 'account', ACCOUNT], key.toString('base64'))
    if (r.code !== 0) throw new Unavailable(r.stderr.trim() || t('secret-tool store falhou'))
  }
}

/**
 * O PowerShell do Windows pelo caminho completo: não depende do PATH que o app herdou nem acha
 * um `powershell.exe` de outra pasta antes do do sistema.
 */
const powershellExe = (env: NodeJS.ProcessEnv) => {
  const root = env['SystemRoot'] ?? env['SYSTEMROOT'] ?? env['windir']
  return root ? win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell.exe'
}

const powershell = (env: NodeJS.ProcessEnv, script: string, input: string) =>
  run(powershellExe(env), ['-NoProfile', '-NonInteractive', '-Command', `Add-Type -AssemblyName System.Security; ${script}`], input)

function dpapi(dir: string, env: NodeJS.ProcessEnv): Backend {
  const file = join(dir, 'vault.key.dpapi')
  return {
    kind: 'windows-dpapi',
    async get() {
      const blob = await readFile(file, 'utf8').catch(() => null)
      if (blob === null) return null
      const r = await powershell(
        env,
        "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,'CurrentUser'))",
        blob
      )
      if (r.code !== 0) throw new Error(t('A chave do cofre não abriu com o DPAPI deste usuário: {x1}', { x1: r.stderr.trim() }))
      return decode(r.stdout)
    },
    async set(key) {
      const r = await powershell(
        env,
        "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser'))",
        key.toString('base64')
      )
      if (r.code !== 0) throw new Unavailable(r.stderr.trim())
      await writeAtomic(file, `${r.stdout.trim()}\n`)
    }
  }
}

/** Gerenciador de Credenciais do Windows pelo módulo nativo. */
const windowsCredential: Backend = {
  kind: 'windows-credential',
  async get() {
    const m = nativeKeyring()
    if (!m) throw new Unavailable(t('o módulo do cofre do Windows não carregou'))
    let text: string | null
    try {
      text = new m.Entry(SERVICE, ACCOUNT).getPassword()
    } catch (err) {
      throw new Unavailable((err as Error).message)
    }
    return text ? decode(text) : null
  },
  async set(key) {
    const m = nativeKeyring()
    if (!m) throw new Unavailable(t('o módulo do cofre do Windows não carregou'))
    try {
      new m.Entry(SERVICE, ACCOUNT).setPassword(key.toString('base64'))
    } catch (err) {
      throw new Unavailable((err as Error).message)
    }
  }
}

function keyFile(dir: string): Backend {
  const file = join(dir, 'vault.key')
  return {
    kind: 'file',
    async get() {
      const text = await readFile(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
        if (err.code === 'ENOENT') return null
        throw err
      })
      return text === null ? null : decode(text)
    },
    async set(key) {
      await writeAtomic(file, `${key.toString('base64')}\n`)
    },
    async remove() {
      await rm(file, { force: true })
    }
  }
}

async function writeAtomic(file: string, text: string): Promise<void> {
  await mkdir(join(file, '..'), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(tmp, text, { mode: 0o600 })
  await chmod(tmp, 0o600).catch(() => undefined)
  await rename(tmp, file)
}

export const keyId = (key: Buffer) => createHash('sha256').update('vvpost-vault').update(key).digest('hex').slice(0, 16)

/** Os cofres do sistema desta plataforma, do preferido ao último antes do arquivo. */
function backendsFor(dir: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Backend[] {
  if (env['VVPOST_VAULT_KEYSTORE'] === 'file') return []
  if (platform === 'darwin') return [macos]
  if (platform === 'win32') return [windowsCredential, dpapi(dir, env)]
  return [libsecret]
}

/**
 * A chave guardada, ou uma nova guardada agora. Duas criações ao mesmo tempo ficam com a que foi
 * gravada. Uma chave de outro lugar (`older`, na ordem) passa para este cofre em vez de nascer
 * outra: a do DPAPI de antes do módulo nativo, ou a do arquivo de quando o cofre do sistema não
 * estava disponível (uma sessão SSH, antes de instalar a libsecret). A cópia em arquivo some
 * depois de adotada; a do DPAPI fica, para quem ainda lê por ele (um CLI sem o módulo nativo).
 */
async function getOrCreate(backend: Backend, older: Backend[] = []): Promise<Buffer> {
  const found = await backend.get()
  if (found) return found
  let adopted: Buffer | null = null
  let from: Backend | undefined
  for (const b of older) {
    adopted = await b.get().catch(() => null)
    if (adopted) {
      from = b
      break
    }
  }
  await backend.set(adopted ?? randomBytes(32))
  const stored = await backend.get()
  if (!stored) throw new Unavailable(t('a chave gravada não voltou na leitura'))
  if (adopted && stored.equals(adopted)) await from?.remove?.()
  return stored
}

async function load(dir: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Promise<VaultKey> {
  const given = env['VVPOST_VAULT_KEY']
  if (given) {
    const key = decode(given)
    if (!key) throw new Error(t('VVPOST_VAULT_KEY precisa ser 32 bytes em base64.'))
    return { key, kind: 'env', id: keyId(key) }
  }
  const file = keyFile(dir)
  const backends = backendsFor(dir, env, platform)
  for (const [i, backend] of backends.entries()) {
    try {
      const key = await getOrCreate(backend, [...backends.slice(i + 1), file])
      return { key, kind: backend.kind, id: keyId(key) }
    } catch (err) {
      if (!(err instanceof Unavailable)) throw err
    }
  }
  const key = await getOrCreate(file)
  return { key, kind: 'file', id: keyId(key) }
}

const cache = new Map<string, Promise<VaultKey>>()

/** A chave do cofre deste usuário, lida uma vez por processo (e por pasta do cofre). */
export function vaultKey(dir: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<VaultKey> {
  const cacheKey = `${dir}\0${env['VVPOST_VAULT_KEY'] ?? ''}\0${env['VVPOST_VAULT_KEYSTORE'] ?? ''}`
  let p = cache.get(cacheKey)
  if (!p) {
    p = load(dir, env, platform)
    p.catch(() => cache.delete(cacheKey))
    cache.set(cacheKey, p)
  }
  return p
}

/** Para testes: esquece as chaves lidas. */
export function clearVaultKeyCache(): void {
  cache.clear()
}
