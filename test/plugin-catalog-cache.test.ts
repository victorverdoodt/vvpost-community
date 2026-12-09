import { execFileSync } from 'node:child_process'
import { sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { IndexNotCachedError, loadIndex } from '@vvpost/core/plugins/catalog'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { createConditionalFetcher, type ConditionalFetcher, type Fetcher } from '@vvpost/core/plugins/registry'
import { generateSigningKey } from '@vvpost/core/plugins/signature'

/**
 * Catálogo de plugins, fase 4 do plano: a cópia do índice em disco. A aba abre com ela sem rede, a leitura pela rede
 * revalida pelo ETag (304 não baixa de novo), a rede fora devolve a cópia com o aviso, e instalar lê sempre o índice
 * de agora.
 */

const URL_INDEX = 'https://espelho.vvpost.test/index.json'
const OFFICIAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins')

let userData: string
let served: Map<string, { body: Buffer; etag?: string }>
let offline: boolean
let calls: { url: string; etag?: string; status: number }[]

/** O que a origem serve quando o pedido passa por cima da CDN (com a query): a CDN pode estar com o arquivo velho. */
let origin: Map<string, Buffer>
const fetcher: Fetcher = async (url) => {
  if (offline) throw new Error(`sem rede: ${url}`)
  const behind = url.includes('?') ? origin.get(url.split('?')[0]!) : undefined
  if (behind) return behind
  const hit = served.get(url.split('?')[0]!)
  if (!hit) throw new Error(`404 ${url}`)
  return hit.body
}
/** Um servidor com ETag: If-None-Match igual dá 304. */
const conditional: ConditionalFetcher = async (url, { etag }) => {
  if (offline) throw new Error(`sem rede: ${url}`)
  const hit = served.get(url)
  if (!hit) throw new Error(`404 ${url}`)
  if (etag && hit.etag === etag) {
    calls.push({ url, etag, status: 304 })
    return { notModified: true }
  }
  calls.push({ url, ...(etag && { etag }), status: 200 })
  return { bytes: hit.body, ...(hit.etag && { etag: hit.etag }) }
}

const plugin = (id: string) => ({
  id,
  name: id,
  summary: 'Um plugin.',
  author: { name: 'Acme' },
  repository: 'https://github.com/acme/x',
  license: 'MIT',
  versions: [{ version: '1.0.0', commit: 'a'.repeat(40), apiVersion: 1, artifactSha256: 'b'.repeat(64) }]
})

function serve(ids: string[], etag: string, signer = generateSigningKey()): void {
  const body = Buffer.from(JSON.stringify({ version: 2, name: 'Comunidade', generatedAt: '2026-12-01T00:00:00Z', plugins: ids.map(plugin) }))
  const signature = sign(null, Buffer.concat([Buffer.from('vvpost-plugin-index:v1\n'), body]), signer.privateKeyPem).toString('base64')
  served.set(URL_INDEX, { body, etag })
  served.set(new URL('index.sig.json', URL_INDEX).toString(), { body: Buffer.from(JSON.stringify({ version: 1, algorithm: 'ed25519', publicKey: signer.publicKey, signature })) })
}

const manager = () =>
  new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200, fetcher, conditionalFetcher: conditional, appVersion: '1.4.0' })

const previousIndexUrl = process.env['VVPOST_PLUGIN_INDEX_URL']
beforeEach(() => {
  process.env['VVPOST_PLUGIN_INDEX_URL'] = URL_INDEX
  userData = mkdtempSync(join(tmpdir(), 'vvpost-pcache-'))
  served = new Map()
  origin = new Map()
  offline = false
  calls = []
})
afterEach(() => {
  if (previousIndexUrl === undefined) delete process.env['VVPOST_PLUGIN_INDEX_URL']
  else process.env['VVPOST_PLUGIN_INDEX_URL'] = previousIndexUrl
  rmSync(userData, { recursive: true, force: true })
})

describe('cópia do índice em disco', () => {
  it('a primeira leitura guarda; a seguinte manda o ETag e o 304 usa a cópia', async () => {
    serve(['acme-um'], '"v1"')
    const m = manager()
    const first = await m.browseCatalog()
    expect(first[0]).toMatchObject({ indexSignature: 'valid', plugins: [{ id: 'acme-um' }] })
    expect(first[0]!.cachedAt).toBeUndefined()
    const second = await m.browseCatalog()
    expect(second[0]!.plugins.map((p) => p.id)).toEqual(['acme-um'])
    expect(calls.map((c) => c.status)).toEqual([200, 304])
    expect(calls[1]!.etag).toBe('"v1"')

    serve(['acme-um', 'acme-dois'], '"v2"')
    const third = await m.browseCatalog()
    expect(third[0]!.plugins.map((p) => p.id).sort()).toEqual(['acme-dois', 'acme-um'])
    expect(calls.at(-1)).toMatchObject({ status: 200, etag: '"v1"' })
    await m.shutdown()
  })

  it('só do disco, sem rede: a fonte guardada aparece e a que nunca foi lida vem marcada', async () => {
    serve(['acme-um'], '"v1"')
    const m = manager()
    const cold = await m.browseCatalog({ cached: true })
    expect(cold[0]).toMatchObject({ notCached: true, plugins: [] })
    expect(calls).toEqual([])
    await m.browseCatalog()
    offline = true
    const started = performance.now()
    const warm = await m.browseCatalog({ cached: true })
    expect(performance.now() - started).toBeLessThan(300)
    expect(warm[0]).toMatchObject({ indexSignature: 'valid', plugins: [{ id: 'acme-um' }] })
    expect(warm[0]!.cachedAt).toMatch(/^\d{4}-/)
    expect(warm[0]!.offline).toBeUndefined()
    await m.shutdown()
  })

  it('rede fora: a leitura devolve a cópia com o motivo; sem cópia, o erro', async () => {
    serve(['acme-um'], '"v1"')
    const m = manager()
    offline = true
    const none = await m.browseCatalog()
    expect(none[0]!.error).toMatch(/sem rede/)
    offline = false
    await m.browseCatalog()
    offline = true
    const stale = await m.browseCatalog()
    expect(stale[0]).toMatchObject({ plugins: [{ id: 'acme-um' }] })
    expect(stale[0]!.offline).toMatch(/sem rede/)
    expect(stale[0]!.error).toBeUndefined()
    await m.shutdown()
  })

  it('instalar não aceita a cópia: a lista de revogações tem de ser a de agora', async () => {
    serve(['acme-um'], '"v1"')
    const m = manager()
    await m.browseCatalog()
    offline = true
    const preview = await m.previewFromCatalog(URL_INDEX, 'acme-um')
    expect(preview.canInstall).toBe(false)
    expect(preview.problems[0]).toMatch(/sem rede/)
    await m.shutdown()
  })

  it('a cópia passa pela conferência da chave fixada: mexer nela não vale', async () => {
    serve(['acme-um'], '"v1"')
    const cacheDir = join(userData, 'idx')
    const curator = JSON.parse(served.get(new URL('index.sig.json', URL_INDEX).toString())!.body.toString()) as { publicKey: string }
    await loadIndex(URL_INDEX, { fetcher, conditionalFetcher: conditional, cacheDir, mode: 'prefer-network', pinnedKey: curator.publicKey })
    writeFileSync(join(cacheDir, 'index.json'), JSON.stringify({ version: 2, name: 'Falsa', generatedAt: '2026-12-01T00:00:00Z', plugins: [plugin('acme-falso')] }))
    await expect(loadIndex(URL_INDEX, { cacheDir, mode: 'cache', pinnedKey: curator.publicKey })).rejects.toThrow(/assinatura do índice não confere/)
    await expect(loadIndex(URL_INDEX, { cacheDir: join(userData, 'vazio'), mode: 'cache' })).rejects.toBeInstanceOf(IndexNotCachedError)
  })

  it('logo depois de publicar, a CDN com a assinatura velha: lê de novo por cima dela; sem conferir, fica a cópia', async () => {
    const curator = generateSigningKey()
    const sigUrl = new URL('index.sig.json', URL_INDEX).toString()
    serve(['acme-um'], '"v1"', curator)
    const m = manager()
    await m.browseCatalog()
    // Publicou o v2: o index.json novo já chegou à CDN, a assinatura ainda é a do v1.
    const staleSig = served.get(sigUrl)!.body
    serve(['acme-um', 'acme-dois'], '"v2"', curator)
    origin.set(URL_INDEX, served.get(URL_INDEX)!.body)
    origin.set(sigUrl, served.get(sigUrl)!.body)
    served.set(sigUrl, { body: staleSig })
    const fresh = await m.browseCatalog()
    expect(fresh[0]!.error).toBeUndefined()
    expect(fresh[0]!.plugins.map((p) => p.id).sort()).toEqual(['acme-dois', 'acme-um'])
    // Nem a origem confere (um índice falso): a cópia conferida fica, com o motivo, e o falso não é guardado.
    serve(['acme-falso'], '"v3"', curator)
    served.set(sigUrl, { body: staleSig })
    origin.clear()
    const kept = await m.browseCatalog()
    expect(kept[0]!.plugins.map((p) => p.id).sort()).toEqual(['acme-dois', 'acme-um'])
    expect(kept[0]!.offline).toMatch(/assinatura do índice não confere/)
    await m.shutdown()
  })

  it('remover a fonte apaga a cópia dela', async () => {
    serve([], '"v1"')
    const other = 'https://acme.vvpost.test/index.json'
    served.set(other, { body: Buffer.from(JSON.stringify({ version: 2, name: 'Acme', generatedAt: '2026-12-01T00:00:00Z', plugins: [] })), etag: '"a"' })
    const m = manager()
    await m.addSource(other, 'Acme')
    await m.browseCatalog()
    expect(readdirSync(join(userData, 'plugins.indexes'))).toHaveLength(2)
    await m.removeSource(other)
    expect(readdirSync(join(userData, 'plugins.indexes'))).toHaveLength(1)
    await m.shutdown()
  })
})

describe('índice num repositório Git', () => {
  it('guarda o índice montado e o mostra quando o clone falha', async () => {
    const dir = join(userData, 'indice-git')
    mkdirSync(join(dir, 'plugins'), { recursive: true })
    writeFileSync(join(dir, 'plugins', 'acme-um.json'), JSON.stringify(plugin('acme-um')))
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir })
    git('init', '-q', '-b', 'main')
    git('add', '-A')
    git('commit', '-q', '-m', 'i')
    const url = pathToFileURL(dir).href
    serve([], '"v1"')
    const m = new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200, fetcher, conditionalFetcher: conditional, allowLocalSources: true })
    await m.addSource(url, 'Acme')
    rmSync(dir, { recursive: true, force: true })
    const cached = (await m.browseCatalog({ cached: true })).find((l) => l.source.name === 'Acme')!
    expect(cached.plugins.map((p) => p.id)).toEqual(['acme-um'])
    const stale = (await m.browseCatalog()).find((l) => l.source.name === 'Acme')!
    expect(stale.plugins.map((p) => p.id)).toEqual(['acme-um'])
    expect(stale.offline).toMatch(/git/)
    await m.shutdown()
  })
})

describe('download condicional', () => {
  it('manda If-None-Match e If-Modified-Since e entende o 304', async () => {
    const seen: Record<string, string>[] = []
    const fake = (async (_url: string, init?: RequestInit) => {
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>))
      seen.push(headers)
      if (headers['if-none-match'] === '"x"') return new Response(null, { status: 304 })
      return new Response('{"ok":1}', { status: 200, headers: { etag: '"x"', 'last-modified': 'Mon, 07 Dec 2026 10:00:00 GMT' } })
    }) as typeof fetch
    const get = createConditionalFetcher(fake)
    const first = await get('https://x.test/index.json', { maxBytes: 1024 })
    expect(first).toMatchObject({ etag: '"x"', lastModified: 'Mon, 07 Dec 2026 10:00:00 GMT' })
    expect(!first.notModified && first.bytes.toString()).toBe('{"ok":1}')
    expect(await get('https://x.test/index.json', { maxBytes: 1024, etag: '"x"', lastModified: 'Mon, 07 Dec 2026 10:00:00 GMT' })).toEqual({ notModified: true })
    expect(seen[1]).toMatchObject({ 'if-none-match': '"x"', 'if-modified-since': 'Mon, 07 Dec 2026 10:00:00 GMT' })
  })
})
