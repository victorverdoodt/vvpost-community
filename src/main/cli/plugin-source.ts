import { execFile } from 'node:child_process'
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { PluginIndexEntry, PluginIndexVersion, PluginManifest } from '@vvpost/schemas'
import { validatePluginIndexEntry } from '@vvpost/schemas'
import { buildPlugin, canonicalPackage, contributesSummary, fetchPluginSource } from '@vvpost/core/plugins/source-build'
import { readManifest } from '@vvpost/core/plugins/manager'
import { probePlugin } from '@vvpost/core/plugins/probe'
import { signPluginDir, SIGNATURE_FILE, verifyPluginDir, type SignatureFile } from '@vvpost/core/plugins/signature'
import type { Io } from './index'
import { t } from '../i18n'

/**
 * `vvpost plugin build` e `vvpost plugin check-entry`: o lado do catálogo de plugins. O autor monta o
 * plugin como o VVPost vai montar e recebe o `artifactSha256` e a entrada do índice; o CI do índice
 * busca o commit de cada versão, monta, e confere hash, manifesto e assinatura contra a entrada.
 */

interface SourceValues {
  key?: string
  out?: string
  json?: string
  signatures?: string
}

export const gitOut = (cwd: string, args: string[]): Promise<string | null> =>
  new Promise((done) => execFile('git', ['-C', cwd, ...args], { windowsHide: true }, (err, stdout) => done(err ? null : stdout.trim())))

export interface CheckoutBuild {
  manifest: PluginManifest
  /** O commit montado; null quando a pasta tem mudanças fora de um commit (ou não é um repositório). */
  commit: string | null
  /** A raiz do repositório Git, se houver. */
  root: string | null
  /** A pasta do plugin no repositório (monorepo); vazia na raiz. */
  sub: string
  dir: string
  files: number
  installScripts: string[]
  /** A assinatura gravada (com a chave). */
  signature?: SignatureFile
  version: PluginIndexVersion
}

/**
 * Monta o plugin de `src` em `out` como o índice e quem instala montam: num repositório sem mudanças, a
 * partir do commit (sem o fim de linha do core.autocrlf, sem arquivos fora do Git); fora disso, da pasta.
 * Com a chave, assina. Devolve a versão para o índice.
 */
export async function buildFromCheckout(src: string, out: string, keyPem?: string): Promise<CheckoutBuild> {
  const root = await gitOut(src, ['rev-parse', '--show-toplevel'])
  const dirty = root ? await gitOut(src, ['status', '--porcelain', '--', '.']) : null
  const commit = root && dirty === '' ? await gitOut(src, ['rev-parse', 'HEAD']) : null
  // --show-prefix, e não um relative(): no Windows o tmpdir pode vir no nome curto (RUNNER~1).
  const sub = root ? ((await gitOut(src, ['rev-parse', '--show-prefix'])) ?? '').replace(/\/$/, '') : ''
  let work: string | undefined
  let from = src
  if (root && commit) {
    work = await mkdtemp(join(tmpdir(), 'vvpost-build-'))
    from = await fetchPluginSource({ repository: resolve(root), commit, ...(sub && { path: sub }) }, join(work, 'src'), { allowLocal: true })
  }
  let built: Awaited<ReturnType<typeof buildPlugin>>
  try {
    built = await buildPlugin(from, out)
  } finally {
    if (work) await rm(work, { recursive: true, force: true })
  }
  const { manifest } = built
  let signature: SignatureFile | undefined
  if (keyPem) {
    signature = await signPluginDir(out, keyPem, manifest)
    await writeFile(join(out, SIGNATURE_FILE), `${JSON.stringify(signature, null, 2)}\n`)
  }
  const pkg = await canonicalPackage(out)
  const version: PluginIndexVersion = {
    version: manifest.version,
    ...(commit && { commit }),
    ...(sub && { path: sub }),
    build: built.recipe,
    apiVersion: manifest.apiVersion,
    ...(manifest.engines?.vvpost && { vvpost: manifest.engines.vvpost }),
    artifactSha256: pkg.sha256,
    ...(manifest.permissions && { permissions: manifest.permissions }),
    contributes: contributesSummary(manifest)
  } as PluginIndexVersion
  return { manifest, commit, root, sub, dir: out, files: pkg.files.length, installScripts: built.installScripts, ...(signature && { signature }), version }
}

/** `vvpost plugin build [pasta]`: monta, assina (com --key) e mostra a versão para o índice. */
export async function pluginBuild(io: Io, target: string | undefined, values: SourceValues): Promise<number> {
  const src = resolve(io.cwd, target ?? '.')
  const out = resolve(io.cwd, values.out ?? 'vvpost-build')
  const b = await buildFromCheckout(src, out, values.key ? await readFile(resolve(io.cwd, values.key), 'utf8') : undefined)
  const { manifest, version } = b
  if (values.json === '-') {
    io.stdout(`${JSON.stringify({ id: manifest.id, dir: out, files: b.files, installScripts: b.installScripts, version }, null, 2)}\n`)
    return 0
  }
  io.stdout(
    `${t('Montado: {plugin} em {dir} (receita {recipe}, {n} arquivos)', { plugin: `${manifest.id}@${manifest.version}`, dir: out, recipe: version.build ?? '', n: b.files })}\n` +
      `artifactSha256: ${version.artifactSha256}\n` +
      (values.key ? `${t('Assinado: {file}', { file: join(out, SIGNATURE_FILE) })}\n` : '') +
      (b.installScripts.length ? `${t('Scripts de instalação que não rodaram: {names}', { names: b.installScripts.join(', ') })}\n` : '') +
      (b.commit ? '' : `${t('Sem commit: faça o commit e rode de novo para a entrada do índice ter o commit.')}\n`) +
      `${t('Versão para plugins/{id}.json no índice:', { id: manifest.id })}\n${JSON.stringify(version, null, 2)}\n`
  )
  return 0
}

export interface VersionCheck {
  version: string
  ok: boolean
  problems: string[]
  artifactSha256?: string
  installScripts?: string[]
  /** Com `probe`: o plugin montado carregou num processo isolado e exportou o que o manifesto declara. */
  loaded?: boolean
}

/** Monta uma versão da entrada a partir do commit e confere contra o que a entrada declara. */
export async function checkIndexVersion(entry: PluginIndexEntry, v: PluginIndexVersion, signaturesDir: string | undefined, options: { allowLocal?: boolean; probe?: boolean } = {}): Promise<VersionCheck> {
  const problems: string[] = []
  const work = await mkdtemp(join(tmpdir(), 'vvpost-entry-'))
  try {
    const src = await fetchPluginSource({ repository: entry.repository, commit: v.commit, path: v.path }, join(work, 'src'), options)
    const built = await buildPlugin(src, join(work, 'out'))
    const m = built.manifest
    const differ = (field: string, declared: unknown, actual: unknown) => {
      if (!isDeepStrictEqual(declared ?? null, actual ?? null)) problems.push(t('{field}: a entrada diz {declared}, o manifesto no commit diz {actual}', { field, declared: JSON.stringify(declared ?? null), actual: JSON.stringify(actual ?? null) }))
    }
    differ('id', entry.id, m.id)
    differ('version', v.version, m.version)
    differ('apiVersion', v.apiVersion, m.apiVersion)
    differ('vvpost', v.vvpost, m.engines?.vvpost)
    if (v.build) differ('build', v.build, built.recipe)
    differ('permissions', v.permissions, m.permissions)
    differ('contributes', v.contributes ?? {}, contributesSummary(m))
    const pkg = await canonicalPackage(built.dir)
    if (pkg.sha256 !== v.artifactSha256) problems.push(t('o pacote montado tem SHA-256 {actual}, a entrada diz {declared}: a montagem não reproduziu', { actual: pkg.sha256, declared: v.artifactSha256 }))
    if (entry.publicKey) {
      const sigFile = signaturesDir ? join(signaturesDir, entry.id, `${v.version}.sig.json`) : null
      if (!sigFile || !(await stat(sigFile).catch(() => null))) problems.push(t('a entrada tem publicKey, mas falta a assinatura signatures/{id}/{version}.sig.json', { id: entry.id, version: v.version }))
      else {
        await copyFile(sigFile, join(built.dir, SIGNATURE_FILE))
        const check = await verifyPluginDir(built.dir, m)
        if (check.status !== 'valid') problems.push(t('assinatura: {reason}', { reason: check.status === 'invalid' ? check.reason : t('sem assinatura') }))
        else if (check.publicKey !== entry.publicKey) problems.push(t('a versão foi assinada por {fingerprint}, não pela publicKey da entrada', { fingerprint: check.fingerprint }))
      }
    }
    let loaded: boolean | undefined
    if (options.probe) {
      const read = await readManifest(built.dir)
      const probe = 'error' in read ? { ok: false, problems: [read.error] } : await probePlugin(built.dir, read.entry, read.manifest)
      loaded = probe.ok
      problems.push(...probe.problems)
    }
    return { version: v.version, ok: problems.length === 0, problems, artifactSha256: pkg.sha256, installScripts: built.installScripts, ...(loaded !== undefined && { loaded }) }
  } catch (err) {
    return { version: v.version, ok: false, problems: [...problems, (err as Error).message] }
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}

/** `vvpost plugin check-entry <entry.json> [versão...]`: o que o CI do índice roda em cada PR. */
export async function pluginCheckEntry(io: Io, target: string | undefined, versions: string[], values: SourceValues): Promise<number> {
  if (!target) throw new Error(`check-entry: ${t('informe o arquivo da entrada (plugins/<id>.json)')}`)
  const file = resolve(io.cwd, target)
  let doc: unknown
  try {
    doc = JSON.parse(await readFile(file, 'utf8'))
  } catch (err) {
    throw new Error(`${file}: ${(err as Error).message}`)
  }
  const valid = validatePluginIndexEntry(doc)
  if (!valid.ok) {
    io.stdout(`${valid.issues.map((i) => `${target}${i.path}: ${i.message}`).join('\n')}\n`)
    return 1
  }
  const entry = valid.value
  const unknown = versions.filter((v) => !entry.versions.some((x) => x.version === v))
  if (unknown.length) throw new Error(t('a entrada não tem a versão {version}', { version: unknown.join(', ') }))
  const chosen = entry.versions.filter((v) => (versions.length ? versions.includes(v.version) : !v.yanked))
  const signatures = values.signatures ? resolve(io.cwd, values.signatures) : undefined
  const allowLocal = process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1'
  const results: VersionCheck[] = []
  for (const v of chosen) results.push(await checkIndexVersion(entry, v, signatures, { allowLocal }))
  if (values.json === '-') io.stdout(`${JSON.stringify({ id: entry.id, ok: results.every((r) => r.ok), versions: results }, null, 2)}\n`)
  else {
    for (const r of results) {
      io.stdout(r.ok ? `${entry.id}@${r.version}: ${t('confere ({sha})', { sha: r.artifactSha256 ?? '' })}\n` : `${entry.id}@${r.version}:\n${r.problems.map((p) => `  - ${p}`).join('\n')}\n`)
    }
  }
  return results.every((r) => r.ok) ? 0 : 1
}
