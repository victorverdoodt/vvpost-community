import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { chmod, mkdir, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { vaultKey, type KeyStoreKind } from './keychain'
import { defaultUserDataDir } from './paths'
import { SECRETS_FILE } from './secrets'
import { t } from './i18n'
import { replaceFile } from './replace-file'

/**
 * Cofre local de segredos: os valores reais das variáveis isSecret, um objeto
 * { [id do ambiente]: { [variável]: valor } } por pasta de workspace (ou de projeto). Fica fora
 * da pasta do projeto, na pasta do cofre do usuário (`<userData>/vault`, ou `VVPOST_VAULT_DIR`),
 * cifrado com AES-256-GCM; a chave fica no cofre do sistema (keychain.ts). Nenhum backup, sync
 * ou `git add -f` da pasta do projeto leva os valores, e o arquivo sozinho não abre.
 *
 * O formato antigo, `.vvpost/secrets.local.json` em texto puro dentro do projeto, migra sozinho
 * na primeira leitura: os valores entram no cofre (vencendo os que já estavam) e o arquivo é
 * apagado.
 */
export type SecretsStore = Record<string, Record<string, string>>

/** O arquivo antigo, em texto puro dentro do projeto. Só a migração e o leak guard o procuram. */
export const LEGACY_SECRETS_FILE = SECRETS_FILE

/** Nome do cofre para quem lê uma mensagem. */
export const VAULT_LABEL = 'cofre local'

interface VaultFile {
  vault: 1
  /** Pasta do workspace, para achar o cofre de uma pasta movida. Não é segredo. */
  dir: string
  keyStore: KeyStoreKind
  keyId: string
  iv: string
  tag: string
  data: string
}

const keyStoreLabel = (): Record<KeyStoreKind, string> => ({
  env: 'VVPOST_VAULT_KEY',
  'macos-keychain': t('Keychain do macOS'),
  'windows-credential': t('Gerenciador de Credenciais do Windows'),
  'windows-dpapi': t('DPAPI do Windows'),
  libsecret: 'Secret Service (libsecret)',
  file: t('arquivo de chave da pasta do cofre')
})

export class VaultError extends Error {}

/** Pasta dos cofres e da chave em arquivo: fora de qualquer projeto. */
export function vaultDir(env: NodeJS.ProcessEnv = process.env): string {
  return env['VVPOST_VAULT_DIR'] ?? join(defaultUserDataDir(env), 'vault')
}

async function canonical(dir: string): Promise<string> {
  return realpath(dir).catch(() => resolve(dir))
}

/** O arquivo do cofre de uma pasta de workspace. */
export async function vaultFile(dir: string, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const id = createHash('sha256').update(await canonical(dir)).digest('hex').slice(0, 32)
  return join(vaultDir(env), `${id}.vault.json`)
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** Só strings, sem chaves de protótipo: o que vale como cofre. */
function clean(value: unknown): SecretsStore {
  const out: SecretsStore = {}
  if (!isObject(value)) return out
  for (const [env, vars] of Object.entries(value)) {
    if (UNSAFE_KEYS.has(env) || !isObject(vars)) continue
    const entry: Record<string, string> = {}
    for (const [name, v] of Object.entries(vars)) if (!UNSAFE_KEYS.has(name) && typeof v === 'string') entry[name] = v
    out[env] = entry
  }
  return out
}

const decoded = new Map<string, { mtimeMs: number; size: number; store: SecretsStore }>()

async function readEncrypted(file: string, env: NodeJS.ProcessEnv): Promise<SecretsStore> {
  const info = await stat(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null
    throw err
  })
  if (!info) return {}
  const hit = decoded.get(file)
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return structuredClone(hit.store)
  let doc: VaultFile
  try {
    doc = JSON.parse(await readFile(file, 'utf8')) as VaultFile
  } catch (err) {
    throw new VaultError(t('O cofre local ({file}) não é um JSON válido: {message}', { file, message: (err as Error).message }))
  }
  if (doc?.vault !== 1) throw new VaultError(t('O cofre local ({file}) está num formato desconhecido.', { file }))
  const key = await vaultKey(vaultDir(env), env)
  if (key.id !== doc.keyId) {
    throw new VaultError(
      t('O cofre local desta pasta foi cifrado com a chave do {x2}, que não está disponível ', { x2: keyStoreLabel()[doc.keyStore] ?? doc.keyStore }) +
        t('aqui (agora vale a do {x1}). Rode no mesmo usuário e sessão em que o cofre foi criado.', { x1: keyStoreLabel()[key.kind] })
    )
  }
  let store: SecretsStore
  try {
    const decipher = createDecipheriv('aes-256-gcm', key.key, Buffer.from(doc.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(doc.tag, 'base64'))
    decipher.setAAD(Buffer.from(`vvpost-vault:${doc.dir}`))
    const plain = Buffer.concat([decipher.update(Buffer.from(doc.data, 'base64')), decipher.final()])
    store = clean(JSON.parse(plain.toString('utf8')))
  } catch {
    throw new VaultError(t('O cofre local ({file}) não abriu: o arquivo foi alterado ou está corrompido.', { file }))
  }
  decoded.set(file, { mtimeMs: info.mtimeMs, size: info.size, store })
  return structuredClone(store)
}

async function writeEncrypted(dir: string, file: string, store: SecretsStore, env: NodeJS.ProcessEnv): Promise<void> {
  const key = await vaultKey(vaultDir(env), env)
  const where = await canonical(dir)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key.key, iv)
  cipher.setAAD(Buffer.from(`vvpost-vault:${where}`))
  const data = Buffer.concat([cipher.update(JSON.stringify(store), 'utf8'), cipher.final()])
  const doc: VaultFile = {
    vault: 1,
    dir: where,
    keyStore: key.kind,
    keyId: key.id,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  }
  await mkdir(vaultDir(env), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  await writeFile(tmp, `${JSON.stringify(doc)}\n`, { mode: 0o600 })
  await chmod(tmp, 0o600).catch(() => undefined)
  await replaceFile(tmp, file)
  decoded.delete(file)
}

/** Uma escrita por vez em cada cofre, neste processo: duas gravações seguidas não se perdem. */
const queues = new Map<string, Promise<unknown>>()
function serialized<T>(file: string, task: () => Promise<T>): Promise<T> {
  const next = (queues.get(file) ?? Promise.resolve()).then(task, task)
  queues.set(
    file,
    next.catch(() => undefined)
  )
  return next
}

/**
 * Leva o `.vvpost/secrets.local.json` da pasta para o cofre e apaga o arquivo, depois de
 * conferir que o cofre gravado abre com os valores. Arquivo que não é um objeto JSON fica onde
 * está, com o erro.
 */
async function migrateLegacy(dir: string, file: string, env: NodeJS.ProcessEnv): Promise<void> {
  const legacy = join(dir, LEGACY_SECRETS_FILE)
  let text: string
  try {
    text = await readFile(legacy, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
    throw err
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new VaultError(t('{LEGACY_SECRETS_FILE} não é um JSON válido ({message}); corrija para ele migrar para o cofre local.', { LEGACY_SECRETS_FILE, message: (err as Error).message }))
  }
  if (!isObject(parsed)) throw new VaultError(`${LEGACY_SECRETS_FILE} ${t('deve ser um objeto { "<id do ambiente>": { "VAR": "valor" } }.')}`)
  const store = await readEncrypted(file, env)
  for (const [envId, vars] of Object.entries(clean(parsed))) store[envId] = { ...store[envId], ...vars }
  await writeEncrypted(dir, file, store, env)
  const check = await readEncrypted(file, env)
  if (JSON.stringify(check) !== JSON.stringify(store)) throw new VaultError(t('O cofre local não confirmou a migração; {LEGACY_SECRETS_FILE} foi mantido.', { LEGACY_SECRETS_FILE }))
  await unlink(legacy)
}

/**
 * Seção do cofre com os destinos aprovados de cada segredo: "<ambiente>\n<VAR>" → origens em JSON
 * (["https://api.loja.com"]). Fica cifrada junto com os valores: quem só escreve na pasta do projeto
 * não muda para onde a chave pode ir. "#" não cabe num id de ambiente, então não colide com nenhum.
 */
export const DESTINATIONS_SCOPE = '#destinos'

/** "<ambiente>\n<VAR>" → origens para onde o valor do segredo pode ir. */
export type Destinations = Record<string, string[]>

export const destinationKey = (environmentId: string, variable: string): string => `${environmentId}\n${variable}`

function parseDestinations(section: Record<string, string> | undefined): Destinations {
  const out: Destinations = {}
  for (const [key, text] of Object.entries(section ?? {})) {
    try {
      const list: unknown = JSON.parse(text)
      if (Array.isArray(list)) out[key] = list.filter((o): o is string => typeof o === 'string')
    } catch {
      // Entrada ilegível: o segredo fica como se nunca tivesse destino aprovado.
    }
  }
  return out
}

/**
 * Seção do cofre com os segredos que o VVPost gerou (`vvpost secrets gen`): "<ambiente>\n<VAR>" → JSON
 * { format, at, fingerprint }. A marca só vale enquanto o valor gravado for o gerado (a impressão digital
 * confere): quem grava outro valor por qualquer caminho (app, `secrets set`, a API do motor) tira a marca
 * sem precisar saber dela. Fica cifrada com o resto; nenhuma leitura de valores a devolve.
 */
export const GENERATED_SCOPE = '#gerados'

/** Como um segredo gerado foi feito. Nunca traz o valor. */
export interface GeneratedMark {
  /** Receita: hex, base64url, password ou uuid. */
  format: string
  /** Quando foi gerado (ISO). */
  at: string
  /** sha256 do valor, 16 hex: confere que o valor de agora ainda é o gerado. */
  fingerprint: string
}

/** A impressão digital de um valor para a marca de gerado. */
export const secretFingerprint = (value: string): string => createHash('sha256').update(`vvpost-gerado:${value}`).digest('hex').slice(0, 16)

/** Tira do cofre lido as seções internas ("#destinos", "#gerados", "#motor"): "#" não cabe num id de ambiente. */
function withoutScopes(store: SecretsStore): SecretsStore {
  for (const key of Object.keys(store)) if (key.startsWith('#')) delete store[key]
  return store
}

/** As marcas de gerado que ainda valem (o valor gravado é o gerado), por "<ambiente>\n<VAR>". */
function parseGenerated(section: Record<string, string> | undefined, store: SecretsStore): Record<string, GeneratedMark> {
  const out: Record<string, GeneratedMark> = {}
  for (const [key, text] of Object.entries(section ?? {})) {
    const [envId, variable] = key.split('\n')
    const value = envId !== undefined && variable !== undefined ? store[envId]?.[variable] : undefined
    if (value === undefined) continue
    try {
      const mark = JSON.parse(text) as Partial<GeneratedMark>
      if (typeof mark.format === 'string' && typeof mark.at === 'string' && mark.fingerprint === secretFingerprint(value)) out[key] = { format: mark.format, at: mark.at, fingerprint: mark.fingerprint }
    } catch {
      // Marca ilegível: o segredo fica como gravado pela pessoa.
    }
  }
  return out
}

/**
 * Seção do cofre com o token com que um contêiner desta máquina lê o Secret Engine (`containers` no
 * `.vvpost/secrets-engine.json`; o worker do VVBuilder no modo local). Cifrado com o resto e fora de toda leitura de
 * valores: só o `vvpost secrets engine-token` mostra.
 */
export const ENGINE_SCOPE = '#motor'
const CONTAINER_TOKEN = 'conteineres'

/** O token dos contêineres do cofre da pasta; cria um na primeira vez e troca com `rotate`. */
export async function engineContainerToken(dir: string, options: { rotate?: boolean } = {}, env: NodeJS.ProcessEnv = process.env): Promise<string> {
  const current = (await readRaw(dir, env))[ENGINE_SCOPE]?.[CONTAINER_TOKEN]
  if (current && !options.rotate) return current
  let token = ''
  await updateVault(
    dir,
    (store) => {
      const section = store[ENGINE_SCOPE] ?? {}
      if (!section[CONTAINER_TOKEN] || options.rotate) section[CONTAINER_TOKEN] = randomBytes(32).toString('base64url')
      token = section[CONTAINER_TOKEN]
      store[ENGINE_SCOPE] = section
    },
    env
  )
  return token
}

/** Os valores do cofre da pasta (migrando o arquivo antigo, se houver). Sem cofre, {}. */
export async function readVault(dir: string, env: NodeJS.ProcessEnv = process.env): Promise<SecretsStore> {
  return withoutScopes(await readRaw(dir, env))
}

/** Os valores e os destinos aprovados de cada segredo, numa leitura só. */
export async function readVaultDestinations(dir: string, env: NodeJS.ProcessEnv = process.env): Promise<{ secrets: SecretsStore; destinations: Destinations }> {
  const store = await readRaw(dir, env)
  const destinations = parseDestinations(store[DESTINATIONS_SCOPE])
  return { secrets: withoutScopes(store), destinations }
}

/** Os valores, os destinos e as marcas de gerado que ainda valem, numa leitura só. */
export async function readVaultGenerated(
  dir: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ secrets: SecretsStore; destinations: Destinations; generated: Record<string, GeneratedMark> }> {
  const store = await readRaw(dir, env)
  const destinations = parseDestinations(store[DESTINATIONS_SCOPE])
  const section = store[GENERATED_SCOPE]
  const secrets = withoutScopes(store)
  return { secrets, destinations, generated: parseGenerated(section, secrets) }
}

/**
 * Grava um valor gerado com a marca, e os destinos dele quando ainda não tem nenhum, numa escrita só.
 * Marcas que não valem mais (o valor mudou ou sumiu) saem na mesma escrita.
 */
export async function writeGeneratedSecret(
  dir: string,
  entry: { environmentId: string; variable: string; value: string; format: string; destinations: readonly string[] },
  env: NodeJS.ProcessEnv = process.env
): Promise<void> {
  const key = destinationKey(entry.environmentId, entry.variable)
  await updateVault(
    dir,
    (store) => {
      ;(store[entry.environmentId] ??= {})[entry.variable] = entry.value
      const section = store[GENERATED_SCOPE] ?? {}
      section[key] = JSON.stringify({ format: entry.format, at: new Date().toISOString(), fingerprint: secretFingerprint(entry.value) })
      const valid = parseGenerated(section, withoutScopes({ ...store }))
      for (const k of Object.keys(section)) if (!valid[k]) delete section[k]
      store[GENERATED_SCOPE] = section
      const destinations = store[DESTINATIONS_SCOPE] ?? {}
      if (destinations[key] === undefined) destinations[key] = JSON.stringify([...new Set(entry.destinations)].sort())
      store[DESTINATIONS_SCOPE] = destinations
    },
    env
  )
}

/** Muda os destinos aprovados no cofre da pasta e devolve o que ficou gravado. */
export async function updateVaultDestinations(
  dir: string,
  change: (destinations: Destinations) => void,
  env: NodeJS.ProcessEnv = process.env
): Promise<Destinations> {
  let next: Destinations = {}
  await updateVault(
    dir,
    (store) => {
      next = parseDestinations(store[DESTINATIONS_SCOPE])
      change(next)
      const section: Record<string, string> = {}
      for (const [key, list] of Object.entries(next)) if (!UNSAFE_KEYS.has(key)) section[key] = JSON.stringify([...new Set(list)].sort())
      if (Object.keys(section).length) store[DESTINATIONS_SCOPE] = section
      else delete store[DESTINATIONS_SCOPE]
    },
    env
  )
  return next
}

async function readRaw(dir: string, env: NodeJS.ProcessEnv): Promise<SecretsStore> {
  const file = await vaultFile(dir, env)
  // Sem o arquivo antigo, a leitura não espera a fila: carregar o workspace fica rápido.
  const legacy = await stat(join(dir, LEGACY_SECRETS_FILE)).catch(() => null)
  if (!legacy) return readEncrypted(file, env)
  return serialized(file, async () => {
    await migrateLegacy(dir, file, env)
    return readEncrypted(file, env)
  })
}

/** Muda o cofre da pasta e devolve o que ficou gravado. */
export async function updateVault(
  dir: string,
  change: (store: SecretsStore) => void,
  env: NodeJS.ProcessEnv = process.env
): Promise<SecretsStore> {
  const file = await vaultFile(dir, env)
  return serialized(file, async () => {
    await migrateLegacy(dir, file, env)
    const store = await readEncrypted(file, env)
    change(store)
    const next = clean(store)
    await writeEncrypted(dir, file, next, env)
    return next
  })
}

/** Onde está o cofre da pasta e onde fica a chave, para a interface (sem nenhum valor). */
export async function vaultInfo(dir: string, env: NodeJS.ProcessEnv = process.env): Promise<{ file: string; keyStore: string }> {
  const key = await vaultKey(vaultDir(env), env)
  return { file: await vaultFile(dir, env), keyStore: keyStoreLabel()[key.kind] }
}
