import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verify } from 'node:crypto'
import type { PluginIndex, PluginIndexEntry, PluginIndexVersion } from '@vvpost/schemas'
import { validatePluginIndex, validatePluginIndexEntry } from '@vvpost/schemas'
import { t } from '../i18n'
import type { PluginCatalogSource } from '../types'
import { asConditional, checkRegistryUrl, compareVersions, defaultConditionalFetcher, defaultFetcher, RegistryError, type ConditionalFetcher, type Fetcher } from './registry'
import { satisfiesVersion } from './requirements'
import { pluginGitEnv } from './git-auth'
import { publicKeyObject } from './signature'
import { PQ_ALGORITHM, pqVerify } from './pq'
import { pluginPolicy, sourcePolicyDenial } from '../policy/plugins'

/**
 * Catálogo de plugins: as fontes (o índice da Comunidade e os que a pessoa acrescenta) e a leitura de
 * cada índice. Um índice é o index.json publicado (com o index.sig.json da curadoria ao lado) ou o
 * próprio repositório Git do índice (plugins/<id>.json), para índices privados, com as credenciais do
 * git da pessoa.
 */

/** O índice da Comunidade (victorverdoodt/vvpost-plugins). VVPOST_PLUGIN_INDEX_URL aponta para um espelho. */
export const COMMUNITY_INDEX_URL = 'https://victorverdoodt.github.io/vvpost-plugins/index.json'
/**
 * Chave da curadoria que assina o index.json da Comunidade (o segredo INDEX_SIGNING_KEY do
 * vvpost-plugins). O índice na URL padrão precisa vir assinado por ela; um espelho
 * (VVPOST_PLUGIN_INDEX_URL) tem a assinatura conferida, mas não esta chave exigida.
 */
export const COMMUNITY_INDEX_KEY: string | undefined = 'NDhSU3qpF1UiN/+CDCvABxEW0j1CyFhXDvFk07kiyjU='
/**
 * Chave ML-DSA-65 da curadoria, que acompanha a COMMUNITY_INDEX_KEY (o bloco ML-DSA do segredo
 * INDEX_SIGNING_KEY_PQ, impressão digital e751:15f5:be92:2ab2:ac62:dc18:cd7a:b187). O index.json da Comunidade
 * precisa trazer a assinatura pós-quântica dela, e cada plugin assinado pela Ed25519 da curadoria (os oficiais) também:
 * as 102 versões publicadas antes dela foram co-assinadas em 09/12 (scripts/reassinar.mjs do vvpost-plugins).
 */
export const COMMUNITY_INDEX_KEY_PQ: string | undefined =
  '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'

/** A pública ML-DSA-65 que precisa acompanhar uma Ed25519 fixada: a da curadoria, ou a que o índice declara (publicKeyPq). */
export function pinnedPqFor(publicKey: string | undefined, declared?: string): string | undefined {
  if (publicKey && publicKey === COMMUNITY_INDEX_KEY && COMMUNITY_INDEX_KEY_PQ) return COMMUNITY_INDEX_KEY_PQ
  return declared
}

/** O repositório do índice da Comunidade: os plugins oficiais moram em official/<id> dele. */
export const COMMUNITY_REPOSITORY = 'https://github.com/victorverdoodt/vvpost-plugins'

/**
 * Plugin oficial do catálogo (mantido pela equipe do VVPost em official/<id> do vvpost-plugins): o índice
 * veio assinado pela chave fixada, o código é desse repositório e cada versão é assinada pela mesma chave.
 * Um espelho ou uma fonte da pessoa nunca marca um plugin como oficial.
 */
export function isTeamPlugin(entry: PluginIndexEntry, indexSignature: LoadedIndex['indexSignature']): boolean {
  return (
    indexSignature === 'pinned' &&
    !!COMMUNITY_INDEX_KEY &&
    entry.publicKey === COMMUNITY_INDEX_KEY &&
    entry.repository === COMMUNITY_REPOSITORY &&
    entry.versions.every((v) => v.path === `official/${entry.id}`)
  )
}

const INDEX_CONTEXT = 'vvpost-plugin-index:v1\n'
const INDEX_CONTEXT_PQ = 'vvpost-plugin-index:ml-dsa-65:v1\n'
const MAX_INDEX_BYTES = 5 * 1024 * 1024
const MAX_SIGNATURE_BYTES = 4 * 1024 * 1024
/** Um README maior que isto não é mostrado (a aba mostra o link do repositório). */
export const MAX_README_BYTES = 512 * 1024
/** As versões do Plugin SDK que este VVPost carrega. */
export const SUPPORTED_API_VERSIONS = [1]

export function communitySource(env: NodeJS.ProcessEnv = process.env): { name: string; url: string; builtin: true } {
  return { name: t('Comunidade'), url: env['VVPOST_PLUGIN_INDEX_URL'] || COMMUNITY_INDEX_URL, builtin: true }
}

/**
 * Fontes na ordem da aba: a Comunidade, as da organização (política do Enterprise, com cadeado) e as da pessoa. A
 * política desliga a Comunidade ou as fontes da pessoa, também com cadeado.
 */
export function catalogSources(state: { sources: { name: string; url: string }[]; disabledSources: string[] }, env: NodeJS.ProcessEnv = process.env): PluginCatalogSource[] {
  const community = communitySource(env)
  const policy = pluginPolicy()
  const org = (policy?.sources ?? []).map((s) => ({ name: s.name, url: s.url, builtin: false, enabled: true, locked: t('fonte da {source}', { source: policy!.source }) }))
  const orgUrls = new Set(org.map((s) => s.url))
  const others = [community, ...state.sources.filter((s) => !orgUrls.has(s.url)).map((s) => ({ ...s, builtin: false }))].filter((s) => !orgUrls.has(s.url) || s.builtin)
  const rest = others.map((s): PluginCatalogSource => {
    const denial = sourcePolicyDenial(s)
    return denial ? { ...s, enabled: false, locked: denial } : { ...s, enabled: !state.disabledSources.includes(s.url) }
  })
  return [rest[0]!, ...org, ...rest.slice(1)]
}

/** Um índice publicado por HTTPS (termina em .json) ou um repositório Git de índice. */
export function sourceKind(url: string): 'http' | 'git' {
  return /^https?:\/\/[^?#]+\.json([?#].*)?$/i.test(url) ? 'http' : 'git'
}

export function checkSourceUrl(url: string, allowLocal = process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1'): string {
  const text = url.trim()
  if (sourceKind(text) === 'http') return checkRegistryUrl(text).toString()
  if (/^https:\/\/[^\s@]+$/.test(text) || /^git@[A-Za-z0-9.-]+:[^\s]+$/.test(text)) return text
  if (allowLocal && text && !text.startsWith('-')) return text
  throw new RegistryError(t('fonte recusada: {url} (use o index.json por https:// ou o repositório do índice por https:// ou git@)', { url: text }))
}

/**
 * Uma rodada da matriz noturna (`vvpost plugin index compat`): o compat.json ao lado do index.json, fora dele para o
 * índice assinado continuar valendo nos VVPost que não conhecem o campo.
 */
export interface IndexCompatibilityRun {
  vvpost: string
  channel: 'release' | 'next'
  checkedAt: string
  /** id@versão: ok, ou o motivo da falha. */
  results: Record<string, string>
  skipped?: Record<string, string>
}

const MAX_COMPAT_BYTES = 1024 * 1024

/** As rodadas válidas do compat.json; o que não tiver o formato fica de fora (é informativo, não bloqueia nada). */
export function parseCompatibility(bytes: Buffer | null): IndexCompatibilityRun[] {
  if (!bytes || bytes.length > MAX_COMPAT_BYTES) return []
  let doc: unknown
  try {
    doc = JSON.parse(bytes.toString('utf8'))
  } catch {
    return []
  }
  const runs = (doc as { compatibility?: unknown })?.compatibility
  if (!Array.isArray(runs)) return []
  const texts = (o: unknown) => !!o && typeof o === 'object' && Object.values(o).every((v) => typeof v === 'string')
  return runs.filter(
    (r): r is IndexCompatibilityRun =>
      !!r && typeof r.vvpost === 'string' && (r.channel === 'release' || r.channel === 'next') && typeof r.checkedAt === 'string' && texts(r.results) && (r.skipped === undefined || texts(r.skipped))
  )
}

export interface LoadedIndex {
  index: PluginIndex
  /** A matriz noturna da fonte (compat.json), quando ela publica uma. */
  compatibility: IndexCompatibilityRun[]
  indexSignature: 'pinned' | 'valid' | 'unsigned'
  /** A assinatura do autor de uma versão (signatures/<id>/<versão>.sig.json), ou null. */
  signatureOf(id: string, version: string): Promise<Buffer | null>
  /** O README da versão que o índice publica (readmes/<id>/<versão>.md), ou null. */
  readmeOf(id: string, version: string): Promise<Buffer | null>
  /** Veio da cópia em disco (sem rede ou no modo `cache`): quando ela foi baixada. */
  cachedAt?: string
  /** Por que a rede não serviu e a cópia em disco entrou no lugar. */
  offline?: string
  dispose(): Promise<void>
}

/**
 * De onde ler o índice. `network`: só da rede (instalar pede a lista de revogações de agora). `prefer-network`: da rede,
 * revalidando a cópia em disco pelo ETag, e a cópia quando a rede falha. `cache`: só a cópia em disco, sem rede
 * (a aba abre com ela e revalida depois).
 */
export type IndexMode = 'network' | 'prefer-network' | 'cache'

/** A fonte ainda não tem cópia em disco (modo `cache`). */
export class IndexNotCachedError extends RegistryError {}

export interface LoadOptions {
  fetcher?: Fetcher
  /** Download condicional do index.json (padrão: o fetcher, sem ETag; sem fetcher, o da rede com ETag). */
  conditionalFetcher?: ConditionalFetcher
  /** Pasta da cópia em disco desta fonte (index.json, index.sig.json, meta.json). Sem ela, nada fica guardado. */
  cacheDir?: string
  mode?: IndexMode
  /** Chave da curadoria que precisa ter assinado o index.json. */
  pinnedKey?: string
  /** Pública ML-DSA-65 da curadoria que precisa ter assinado o index.json junto com a Ed25519. */
  pinnedKeyPq?: string
  name?: string
  allowLocal?: boolean
}

/**
 * Confere o index.sig.json: a Ed25519 (`signature`) e, quando vem, a ML-DSA-65 (`pq`, sobre a mesma
 * pública Ed25519 e os mesmos bytes). O VVPost antigo ignora o `pq`; com a pública ML-DSA fixada, ele é exigido.
 */
function checkIndexSignature(bytes: Buffer, sigText: Buffer | null, pinnedKey: string | undefined, pinnedKeyPq?: string): 'pinned' | 'valid' | 'unsigned' {
  if (!sigText) {
    if (pinnedKey) throw new RegistryError(t('o índice não está assinado, e a fonte exige a assinatura da curadoria'))
    return 'unsigned'
  }
  let sig: { version?: number; algorithm?: string; publicKey?: string; signature?: string; pq?: { algorithm?: string; publicKey?: string; signature?: string } }
  try {
    sig = JSON.parse(sigText.toString('utf8')) as typeof sig
  } catch {
    throw new RegistryError(t('index.sig.json não é JSON'))
  }
  if (sig.version !== 1 || sig.algorithm !== 'ed25519' || typeof sig.publicKey !== 'string' || typeof sig.signature !== 'string') throw new RegistryError(t('index.sig.json num formato desconhecido'))
  let ok = false
  try {
    ok = verify(null, Buffer.concat([Buffer.from(INDEX_CONTEXT), bytes]), publicKeyObject(sig.publicKey), Buffer.from(sig.signature, 'base64'))
  } catch {
    ok = false
  }
  if (!ok) throw new RegistryError(t('a assinatura do índice não confere'))
  if (pinnedKey && sig.publicKey !== pinnedKey) throw new RegistryError(t('o índice foi assinado por outra chave, não pela da curadoria'))
  if (sig.pq !== undefined) {
    const pq = sig.pq
    if (!pq || pq.algorithm !== PQ_ALGORITHM || typeof pq.publicKey !== 'string' || typeof pq.signature !== 'string') throw new RegistryError(t('a assinatura pós-quântica do índice está num formato desconhecido'))
    const message = Buffer.concat([Buffer.from(`${INDEX_CONTEXT_PQ}${sig.publicKey}\n`), bytes])
    if (!pqVerify(pq.publicKey, message, pq.signature)) throw new RegistryError(t('a assinatura pós-quântica (ML-DSA-65) do índice não confere'))
    if (pinnedKeyPq && pq.publicKey !== pinnedKeyPq) throw new RegistryError(t('o índice traz a assinatura pós-quântica de outra chave, não a da curadoria'))
  } else if (pinnedKeyPq) {
    throw new RegistryError(t('o índice não traz a assinatura pós-quântica (ML-DSA-65) que a curadoria exige'))
  }
  return pinnedKey ? 'pinned' : 'valid'
}

function parseIndex(bytes: Buffer, where: string): PluginIndex {
  let doc: unknown
  try {
    doc = JSON.parse(bytes.toString('utf8'))
  } catch (err) {
    throw new RegistryError(t('{where}: JSON inválido ({message})', { where, message: (err as Error).message }))
  }
  const result = validatePluginIndex(doc)
  if (!result.ok) throw new RegistryError(`${where}: ${result.issues.slice(0, 3).map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}`)
  return result.value
}

async function git(args: string[], cwd?: string): Promise<string> {
  // A conta do GitHub entrada no VVPost, quando há (git-auth.ts); senão, as credenciais da máquina.
  const auth = await pluginGitEnv()
  return new Promise((resolvePromise, reject) => {
    execFile('git', args, { cwd, env: { ...process.env, ...auth, GIT_TERMINAL_PROMPT: '0' }, windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new RegistryError(t('git: {message}', { message: (stderr || err.message).trim().split('\n').slice(-2).join(' ') }))) : resolvePromise(stdout)
    )
  })
}

interface CacheMeta {
  url: string
  fetchedAt: string
  etag?: string
  lastModified?: string
  /** Índice Git: o commit lido. */
  commit?: string
}

interface CachedIndex {
  meta: CacheMeta
  bytes: Buffer
  sig: Buffer | null
  compat?: Buffer | null
}

async function readCache(dir: string | undefined, url: string): Promise<CachedIndex | null> {
  if (!dir) return null
  try {
    const meta = JSON.parse(await readFile(join(dir, 'meta.json'), 'utf8')) as CacheMeta
    if (meta?.url !== url || typeof meta.fetchedAt !== 'string') return null
    const bytes = await readFile(join(dir, 'index.json'))
    const sig = await readFile(join(dir, 'index.sig.json')).catch(() => null)
    const compat = await readFile(join(dir, 'compat.json')).catch(() => null)
    return { meta, bytes, sig, compat }
  } catch {
    return null
  }
}

/** Grava a cópia só depois de conferida; meta.json por último, para uma cópia pela metade não valer. */
async function writeCache(dir: string | undefined, entry: CachedIndex): Promise<void> {
  if (!dir) return
  try {
    await mkdir(dir, { recursive: true })
    await rm(join(dir, 'meta.json'), { force: true })
    await writeFile(join(dir, 'index.json'), entry.bytes)
    if (entry.sig) await writeFile(join(dir, 'index.sig.json'), entry.sig)
    else await rm(join(dir, 'index.sig.json'), { force: true })
    if (entry.compat) await writeFile(join(dir, 'compat.json'), entry.compat)
    else await rm(join(dir, 'compat.json'), { force: true })
    const tmp = join(dir, `meta.${process.pid}.json`)
    await writeFile(tmp, JSON.stringify(entry.meta))
    await rename(tmp, join(dir, 'meta.json'))
  } catch {
    // Sem a cópia, a próxima abertura vai à rede: não é motivo para falhar a leitura.
  }
}

const noFile = async (): Promise<Buffer | null> => null

/** Lê o índice de uma fonte. O chamador chama dispose() quando terminar (apaga o clone do índice Git). */
export async function loadIndex(url: string, options: LoadOptions = {}): Promise<LoadedIndex> {
  const allowLocal = options.allowLocal ?? process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1'
  const mode = options.mode ?? 'network'
  checkSourceUrl(url, allowLocal)
  const cached = mode === 'network' ? null : await readCache(options.cacheDir, url)
  if (mode === 'cache' && !cached) throw new IndexNotCachedError(t('a fonte ainda não tem cópia em disco'))
  if (sourceKind(url) === 'http') {
    const fetcher = options.fetcher ?? defaultFetcher
    const remote = {
      signatureOf: (id: string, version: string) => fetcher(new URL(`signatures/${id}/${version}.sig.json`, url).toString(), { maxBytes: MAX_SIGNATURE_BYTES }).catch(() => null),
      readmeOf: (id: string, version: string) => fetcher(new URL(`readmes/${id}/${version}.md`, url).toString(), { maxBytes: MAX_README_BYTES }).catch(() => null),
      dispose: async () => {}
    }
    // A cópia em disco passa pela mesma conferência da assinatura: mexer nela não tira a exigência da chave da curadoria.
    const fromCache = (c: CachedIndex, offline?: string): LoadedIndex => ({
      index: parseIndex(c.bytes, url),
      compatibility: parseCompatibility(c.compat ?? null),
      indexSignature: checkIndexSignature(c.bytes, c.sig, options.pinnedKey, options.pinnedKeyPq),
      ...remote,
      cachedAt: c.meta.fetchedAt,
      ...(offline && { offline })
    })
    if (mode === 'cache') return fromCache(cached!)
    const conditional = options.conditionalFetcher ?? (options.fetcher ? asConditional(options.fetcher) : defaultConditionalFetcher)
    let bytes: Buffer
    let sig: Buffer | null
    let meta: CacheMeta
    try {
      const res = await conditional(url, { maxBytes: MAX_INDEX_BYTES, ...(cached?.meta.etag && { etag: cached.meta.etag }), ...(cached?.meta.lastModified && { lastModified: cached.meta.lastModified }) })
      if (res.notModified && cached) {
        bytes = cached.bytes
        sig = cached.sig
        meta = { ...cached.meta, fetchedAt: new Date().toISOString() }
      } else if (!res.notModified) {
        bytes = res.bytes
        sig = await fetcher(new URL('index.sig.json', url).toString(), { maxBytes: 64 * 1024 }).catch(() => null)
        meta = { url, fetchedAt: new Date().toISOString(), ...(res.etag && { etag: res.etag }), ...(res.lastModified && { lastModified: res.lastModified }) }
      } else throw new RegistryError(t('{url} respondeu 304 sem cópia em disco', { url }))
    } catch (err) {
      if (mode === 'prefer-network' && cached) return fromCache(cached, (err as Error).message)
      throw err
    }
    let indexSignature: ReturnType<typeof checkIndexSignature>
    try {
      indexSignature = checkIndexSignature(bytes, sig, options.pinnedKey, options.pinnedKeyPq)
    } catch (err) {
      // Logo depois de uma publicação, a CDN do GitHub Pages (cache de até 10 min) pode servir o index.json novo com o
      // index.sig.json velho, ou o contrário: lê os dois de novo, passando por cima da CDN, antes de dar o índice por
      // falso. Se ainda não conferir, a cópia em disco (já conferida) vale, com o motivo.
      const fresh = async (name: string, maxBytes: number) => {
        const u = new URL(name, url)
        u.searchParams.set('vvpost', String(Date.now()))
        return fetcher(u.toString(), { maxBytes })
      }
      try {
        const [b2, s2] = await Promise.all([fresh('index.json', MAX_INDEX_BYTES), fresh('index.sig.json', 64 * 1024).catch(() => null)])
        indexSignature = checkIndexSignature(b2, s2, options.pinnedKey, options.pinnedKeyPq)
        bytes = b2
        sig = s2
        delete meta.etag
        delete meta.lastModified
      } catch {
        if (mode === 'prefer-network' && cached) return fromCache(cached, (err as Error).message)
        throw err
      }
    }
    const index = parseIndex(bytes, url)
    // A matriz muda toda noite, à parte do índice: sempre da rede, com a cópia como reserva.
    const compat = (await fetcher(new URL('compat.json', url).toString(), { maxBytes: MAX_COMPAT_BYTES }).catch(() => null)) ?? cached?.compat ?? null
    await writeCache(options.cacheDir, { meta, bytes, sig, compat })
    return { index, compatibility: parseCompatibility(compat), indexSignature, ...remote }
  }
  // Repositório Git do índice: a cópia em disco guarda o índice montado; as assinaturas e os READMEs ficam no clone.
  const fromGitCache = (c: CachedIndex, offline?: string): LoadedIndex => ({
    index: parseIndex(c.bytes, url),
    compatibility: parseCompatibility(c.compat ?? null),
    indexSignature: 'unsigned',
    signatureOf: noFile,
    readmeOf: noFile,
    cachedAt: c.meta.fetchedAt,
    ...(offline && { offline }),
    dispose: async () => {}
  })
  if (mode === 'cache') return fromGitCache(cached!)
  // Só leitura de JSON, sem hooks nem submódulos, com as credenciais do git da pessoa.
  const dir = await mkdtemp(join(tmpdir(), 'vvpost-index-'))
  let head: string
  try {
    await git(['-c', 'core.hooksPath=/dev/null', '-c', `protocol.file.allow=${allowLocal ? 'always' : 'never'}`, '-c', 'protocol.ext.allow=never', 'clone', '-q', '--depth', '1', '--no-recurse-submodules', '--', url, dir])
    head = (await git(['rev-parse', 'HEAD'], dir)).trim()
  } catch (err) {
    await rm(dir, { recursive: true, force: true })
    if (mode === 'prefer-network' && cached) return fromGitCache(cached, (err as Error).message)
    throw err
  }
  try {
    const plugins: PluginIndexEntry[] = []
    const files = (await readdir(join(dir, 'plugins')).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort()
    for (const file of files) {
      let doc: unknown
      try {
        doc = JSON.parse(await readFile(join(dir, 'plugins', file), 'utf8'))
      } catch (err) {
        throw new RegistryError(t('{where}: JSON inválido ({message})', { where: `plugins/${file}`, message: (err as Error).message }))
      }
      const entry = validatePluginIndexEntry(doc)
      if (!entry.ok) throw new RegistryError(`${['plugins', file].join('/')}: ${entry.issues.slice(0, 3).map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}`)
      const { $schema: _schema, ...value } = entry.value
      plugins.push(value as PluginIndexEntry)
    }
    const revokedDoc = JSON.parse(await readFile(join(dir, 'revoked.json'), 'utf8').catch(() => '{}')) as { revoked?: PluginIndex['revoked'] }
    const bytes = Buffer.from(JSON.stringify({ version: 2, name: options.name ?? url, generatedAt: new Date().toISOString(), commit: head, plugins, ...(revokedDoc.revoked?.length && { revoked: revokedDoc.revoked }) }))
    // A matriz de compatibilidade (compat.json na raiz, gravado pela rodada noturna), quando existe.
    const compat = await readFile(join(dir, 'compat.json')).catch(() => null)
    const index = parseIndex(bytes, url)
    await writeCache(options.cacheDir, { meta: { url, fetchedAt: new Date().toISOString(), commit: head }, bytes, sig: null, compat })
    return {
      index,
      compatibility: parseCompatibility(compat),
      indexSignature: 'unsigned',
      signatureOf: async (id, version) => readFile(join(dir, 'signatures', id, `${version}.sig.json`)).catch(() => null),
      readmeOf: async (id, version) => readFile(join(dir, 'readmes', id, `${version}.md`)).then((b) => (b.length > MAX_README_BYTES ? null : b)).catch(() => null),
      dispose: () => rm(dir, { recursive: true, force: true })
    }
  } catch (err) {
    await rm(dir, { recursive: true, force: true })
    throw err
  }
}

/** Por que uma versão não roda neste VVPost (ou null). */
export function incompatibility(v: PluginIndexVersion, appVersion: string | undefined): string | null {
  if (!SUPPORTED_API_VERSIONS.includes(v.apiVersion)) return t('usa o Plugin SDK {apiVersion}, e este VVPost carrega o {supported}', { apiVersion: v.apiVersion, supported: SUPPORTED_API_VERSIONS.join(', ') })
  if (v.vvpost && appVersion && !satisfiesVersion(appVersion.replace(/-.*$/, ''), v.vvpost)) return t('pede o VVPost {range}', { range: v.vvpost })
  return null
}

/** A versão estável mais nova, não retirada, que roda neste VVPost; com `version`, essa (se existir). */
export function pickVersion(entry: PluginIndexEntry, appVersion: string | undefined, version?: string): { version?: PluginIndexVersion; reason?: string } {
  if (version) {
    const exact = entry.versions.find((v) => v.version === version)
    if (!exact) return { reason: t('a fonte não tem {id}@{version}', { id: entry.id, version }) }
    const why = incompatibility(exact, appVersion)
    return why ? { reason: why } : { version: exact }
  }
  const sorted = [...entry.versions].filter((v) => !v.yanked && !v.version.includes('-')).sort((a, b) => compareVersions(b.version, a.version))
  const ok = sorted.find((v) => !incompatibility(v, appVersion))
  if (ok) return { version: ok }
  return { reason: sorted[0] ? incompatibility(sorted[0], appVersion)! : t('nenhuma versão estável') }
}

/** Revogação que vale para a versão (ou null). */
export function revocation(index: PluginIndex, id: string, version: string): string | null {
  const hit = (index.revoked ?? []).find((r) => r.id === id && (r.version === '*' || r.version === version))
  return hit ? hit.reason : null
}

/**
 * O README no commit fixado, direto do repositório, quando o índice não publica o dele: só no GitHub (o
 * raw.githubusercontent.com serve o arquivo de um commit sem clonar). Outros hosts ficam com o link.
 */
/**
 * O que a matriz noturna do índice diz de uma versão: a release do VVPost que a carregou (o selo "testado com") e,
 * se a próxima (a main) quebrou, a versão e o motivo. Vale a rodada mais nova de cada canal.
 */
export function compatibilityOf(runs: readonly IndexCompatibilityRun[], id: string, version: string): { tested?: string; breaksNext?: { vvpost: string; reason: string } } {
  const key = `${id}@${version}`
  const newest = (channel: 'release' | 'next') => runs.filter((c) => c.channel === channel).sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))[0]
  const release = newest('release')
  const next = newest('next')
  const out: { tested?: string; breaksNext?: { vvpost: string; reason: string } } = {}
  if (release?.results[key] === 'ok') out.tested = release.vvpost
  const failed = next?.results[key]
  if (next && failed && failed !== 'ok') out.breaksNext = { vvpost: next.vvpost, reason: failed }
  return out
}

export function rawReadmeUrls(repository: string, commit: string, path?: string): string[] {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(repository)
  if (!m || !/^[0-9a-f]{40}$/.test(commit)) return []
  const base = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${commit}/${path && path !== '.' ? `${path}/` : ''}`
  return ['README.md', 'readme.md', 'README.pt-BR.md'].map((f) => base + f)
}

/**
 * Links e imagens relativos do README apontam para o repositório no commit fixado (o README é lido fora do
 * repositório). Só no GitHub; nos outros hosts o texto fica como está.
 */
export function absoluteReadmeLinks(markdown: string, repository: string, commit: string, path?: string): string {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(repository)
  if (!m) return markdown
  const dir = path && path !== '.' ? `${path}/` : ''
  const blob = `https://github.com/${m[1]}/${m[2]}/blob/${commit}/${dir}`
  const raw = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${commit}/${dir}`
  return markdown.replace(/(!?)\[([^\]\n]*)\]\(([^)\s]+)((?:\s+"[^"\n]*")?)\)/g, (all, bang: string, text: string, href: string, title: string) => {
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(href)) return all
    const clean = href.replace(/^\.\//, '').replace(/^\//, '')
    return `${bang}[${text}](${(bang ? raw : blob) + clean}${title})`
  })
}

/** Busca nos plugins do catálogo: todas as palavras casam; o id e o nome exatos vêm primeiro. */
export function searchCatalogItems<T extends { id: string; name: string; summary: string; author: { name: string }; categories: string[]; contributes: Record<string, string[]>; team?: boolean }>(items: readonly T[], text: string): T[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const scored = items
    .map((item) => {
      const hay = [item.id, item.name, item.summary, item.author.name, ...item.categories, ...Object.values(item.contributes).flat()].join(' ').toLowerCase()
      if (!words.every((w) => hay.includes(w))) return null
      const q = words.join(' ')
      const head = `${item.id} ${item.name}`.toLowerCase()
      const score = (item.id.toLowerCase() === q || item.name.toLowerCase() === q ? 4 : 0) + words.filter((w) => head.includes(w)).length + (item.team ? 0.5 : 0)
      return { item, score }
    })
    .filter((x): x is { item: T; score: number } => x !== null)
  return scored.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id)).map((x) => x.item)
}

export { compareVersions }
