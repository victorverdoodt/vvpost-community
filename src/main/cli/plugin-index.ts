import { execFile } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { PluginIndexEntry } from '@vvpost/schemas'
import { validatePluginIndexEntry } from '@vvpost/schemas'
import { catalogSources, COMMUNITY_INDEX_KEY, COMMUNITY_INDEX_URL, compareVersions, incompatibility, loadIndex, pickVersion, revocation } from '@vvpost/core/plugins/catalog'
import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import type { Io } from './index'
import { checkIndexVersion, type VersionCheck } from './plugin-source'
import { t } from '../i18n'

/**
 * `vvpost plugin index init|check|mirror`: o índice privado de uma organização, num repositório Git com o mesmo layout
 * do vvpost-plugins (plugins/<id>.json, signatures/, readmes/, revoked.json), que o VVPost lê como fonte com as
 * credenciais do git da pessoa.
 * - `init` cria o layout e o CI que chama o workflow reutilizável do vvpost-plugins (que roda o `check`).
 * - `check` confere as entradas e monta, do commit, cada versão nova ou mudada desde `--base` (ou todas, com `--all`);
 *   uma versão já publicada não muda de commit nem de hash.
 * - `mirror` é o espelho da Comunidade: copia para o índice privado as versões escolhidas de um índice de origem
 *   (a Comunidade, conferida pela chave da curadoria), com as assinaturas dos autores e os READMEs; a organização
 *   aprova no PR do próprio índice e desliga a Comunidade pela política.
 */

export interface IndexValues {
  json?: string
  name?: string
  base?: string
  all?: boolean
  from?: string
  'index-dir'?: string
  channel?: string
}

const REUSABLE = 'victorverdoodt/vvpost-plugins/.github/workflows/indice-privado.yml@main'

const git = (cwd: string, args: string[]): Promise<string> =>
  new Promise((done, fail) =>
    execFile('git', ['-C', cwd, ...args], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => (err ? fail(new Error((stderr || err.message).trim())) : done(stdout)))
  )

const json = (data: unknown): string => `${JSON.stringify(data, null, 2)}\n`

// O CI e o README do índice novo ficam em português, como os do vvpost-plugins (são arquivos do repositório, não da interface).
// i18n-ignore-next-line: conteúdo de arquivo.
const WORKFLOW = `name: Validar o índice

# Cada PR: confere as entradas e monta, do commit fixado, cada versão nova ou mudada (vvpost plugin index check).
# Plugins em repositórios privados: crie o segredo PLUGINS_TOKEN com leitura nesses repositórios.
on:
  pull_request:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  validar:
    uses: ${REUSABLE}
    secrets:
      PLUGINS_TOKEN: \${{ secrets.PLUGINS_TOKEN }}
`

// i18n-ignore-next-line: conteúdo de arquivo.
const readmeOf = (name: string): string => `# ${name}

Índice privado de plugins do VVPost, no layout do [vvpost-plugins](https://github.com/victorverdoodt/vvpost-plugins).
O VVPost lê este repositório como fonte, com as credenciais do git de cada pessoa:

\`\`\`sh
vvpost plugin sources add <url deste repositório> --name "${name}"
\`\`\`

- **Plugin da organização:** no repositório do plugin, \`vvpost plugin submit --index-dir <checkout deste índice> --key <arquivo.key>\`
  escreve a entrada, os donos e a assinatura; abra o PR aqui. Plugins privados podem ter licença fechada.
- **Plugin da Comunidade aprovado pela organização (espelho):** \`vvpost plugin index mirror <id>[@versão] --index-dir .\`
  copia a entrada, as assinaturas dos autores e os READMEs, conferidos pela chave da curadoria.
- **Retirar uma versão:** acrescente \`{ "id", "version", "reason" }\` em \`revoked.json\`.

O CI (\`.github/workflows/validar.yml\`) roda \`vvpost plugin index check\` em cada PR. Uma versão publicada não muda
de commit nem de hash.
`

function templateFiles(name: string): Record<string, string> {
  return {
    'plugins/.gitkeep': '',
    'signatures/.gitkeep': '',
    'readmes/.gitkeep': '',
    'revoked.json': json({ revoked: [] }),
    '.github/workflows/validar.yml': WORKFLOW,
    'README.md': readmeOf(name)
  }
}

/** `index init [pasta] [--name <nome>]`: o layout do índice privado numa pasta vazia (ou só com .git). */
async function indexInit(io: Io, dir: string, values: IndexValues): Promise<number> {
  const existing = (await readdir(dir).catch(() => [] as string[])).filter((f) => f !== '.git')
  if (existing.length) throw new Error(t('a pasta {dir} não está vazia: o índice nasce numa pasta nova (ou só com o .git)', { dir }))
  const name = values.name?.trim() || t('Plugins da organização')
  const files = templateFiles(name)
  for (const [file, text] of Object.entries(files)) {
    await mkdir(join(dir, file, '..'), { recursive: true })
    await writeFile(join(dir, file), text)
  }
  if (values.json === '-') io.stdout(json({ dir, files: Object.keys(files) }))
  else {
    io.stdout(`${t('Índice criado em {dir}:', { dir })}\n${Object.keys(files).map((f) => `  ${f}`).join('\n')}\n`)
    io.stdout(`\n${t('Suba para um repositório Git (privado) e acrescente como fonte: vvpost plugin sources add <url> --name "{name}"', { name })}\n`)
  }
  return 0
}

interface IndexEntryFile {
  file: string
  entry?: PluginIndexEntry
  problems: string[]
}

async function readEntries(dir: string): Promise<IndexEntryFile[]> {
  const files = (await readdir(join(dir, 'plugins')).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).sort()
  const out: IndexEntryFile[] = []
  for (const f of files) {
    const file = `plugins/${f}`
    let doc: unknown
    try {
      doc = JSON.parse(await readFile(join(dir, file), 'utf8'))
    } catch (err) {
      out.push({ file, problems: [t('{file}: JSON inválido ({message})', { file, message: (err as Error).message })] })
      continue
    }
    const valid = validatePluginIndexEntry(doc)
    if (!valid.ok) {
      out.push({ file, problems: valid.issues.map((i) => `${file}${i.path}: ${i.message}`) })
      continue
    }
    const entry = valid.value
    const problems = entry.id === f.replace(/\.json$/, '') ? [] : [t('{file}: o id {id} não bate com o nome do arquivo', { file, id: entry.id })]
    out.push({ file, entry, problems })
  }
  return out
}

/**
 * `index check [pasta] [--base <ref>] [--all]`: as entradas valem pelo schema e pelo nome do arquivo, o revoked.json
 * tem o formato, uma versão que já estava na base não mudou de commit nem de hash, e as versões novas ou mudadas (todas,
 * com --all) montam do commit com o hash e a assinatura da entrada.
 */
async function indexCheck(io: Io, dir: string, values: IndexValues): Promise<number> {
  const entries = await readEntries(dir)
  const problems = entries.flatMap((e) => e.problems)
  try {
    const revoked = JSON.parse(await readFile(join(dir, 'revoked.json'), 'utf8')) as { revoked?: unknown }
    if (!Array.isArray(revoked.revoked) || revoked.revoked.some((r) => typeof (r as { id?: unknown }).id !== 'string' || typeof (r as { version?: unknown }).version !== 'string')) {
      problems.push(t('revoked.json: precisa ser {"revoked": [{ "id", "version", "reason" }]}'))
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') problems.push(t('revoked.json: {message}', { message: (err as Error).message }))
  }
  // O que a base já publicava: a versão não muda; o que é novo ou mudou entra na montagem.
  const toBuild: { entry: PluginIndexEntry; version: string }[] = []
  for (const { file, entry } of entries) {
    if (!entry) continue
    let before: PluginIndexEntry | null = null
    if (values.base) {
      const text = await git(dir, ['show', `${values.base}:${file}`]).catch(() => null)
      if (text) {
        const valid = validatePluginIndexEntry(JSON.parse(text))
        before = valid.ok ? valid.value : null
      }
    }
    for (const v of entry.versions) {
      const old = before?.versions.find((x) => x.version === v.version)
      if (old && (old.commit !== v.commit || old.artifactSha256 !== v.artifactSha256 || (old.path ?? '.') !== (v.path ?? '.'))) {
        problems.push(t('{id}@{version}: a versão já publicada não muda de commit nem de hash; publique outra versão', { id: entry.id, version: v.version }))
        continue
      }
      if (values.all ? !v.yanked : values.base ? !old : false) toBuild.push({ entry, version: v.version })
    }
  }
  const allowLocal = process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1'
  const built: (VersionCheck & { id: string })[] = []
  if (!problems.length) {
    for (const { entry, version } of toBuild) {
      const v = entry.versions.find((x) => x.version === version)!
      const r = await checkIndexVersion(entry, v, join(dir, 'signatures'), { allowLocal })
      built.push({ id: entry.id, ...r })
      problems.push(...r.problems.map((p) => `${entry.id}@${r.version}: ${p}`))
    }
  }
  const ok = problems.length === 0
  if (values.json === '-') io.stdout(json({ ok, plugins: entries.filter((e) => e.entry).length, built: built.map(({ id, version, ok: vOk, artifactSha256 }) => ({ id, version, ok: vOk, artifactSha256 })), problems }))
  else {
    for (const b of built) io.stdout(`${`${b.id}@${b.version}`.padEnd(36)} ${b.ok ? t('confere ({sha})', { sha: (b.artifactSha256 ?? '').slice(0, 16) }) : t('não confere')}\n`)
    for (const p of problems) io.stdout(`- ${p}\n`)
    io.stdout(ok ? `${t('Índice ok: {n} plugin(s), {built} versão(ões) montada(s).', { n: entries.length, built: built.length })}\n` : `${t('O índice tem problemas.')}\n`)
  }
  return ok ? 0 : 1
}

/**
 * `index mirror <id>[@versão]... --index-dir <pasta> [--from <fonte>]`: o espelho da Comunidade. Lê o índice de origem
 * pela rede (a Comunidade no endereço padrão só vale assinada pela chave da curadoria), escolhe a versão pedida ou a
 * estável mais nova que roda neste VVPost e a acrescenta à entrada do índice privado, com a assinatura do autor e o
 * README. Versão revogada na origem não entra; versão que já está no espelho com outro commit ou hash é recusada.
 */
async function indexMirror(io: Io, dir: string, specs: string[], values: IndexValues): Promise<number> {
  if (!specs.length) throw new Error(`mirror: ${t('informe os plugins (id ou id@versão)')}`)
  const { VVPOST_VERSION } = await import('../version')
  const options = pluginLocations(io.appDir, defaultUserDataDir(io.env), VVPOST_VERSION)
  const state = JSON.parse(await readFile(options.stateFile, 'utf8').catch(() => '{}')) as { sources?: { name: string; url: string }[]; disabledSources?: string[] }
  const sources = catalogSources({ sources: state.sources ?? [], disabledSources: [] }, io.env)
  const wanted = values.from?.toLowerCase()
  const source = wanted ? sources.find((s) => s.name.toLowerCase() === wanted || s.url === values.from) : sources.find((s) => s.builtin)
  if (!source) throw new Error(t('a fonte {name} não está na lista (vvpost plugin sources)', { name: values.from ?? '?' }))
  const pinnedKey = source.builtin && source.url === COMMUNITY_INDEX_URL ? COMMUNITY_INDEX_KEY : undefined
  const loaded = await loadIndex(source.url, { name: source.name, mode: 'network', allowLocal: process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1', ...(pinnedKey && { pinnedKey }) })
  const report: { id: string; version?: string; status: 'added' | 'present' | 'failed'; reason?: string }[] = []
  try {
    for (const spec of specs) {
      const at = spec.lastIndexOf('@')
      const [id, version] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, undefined]
      const entry = loaded.index.plugins.find((p) => p.id === id)
      if (!entry) {
        report.push({ id, status: 'failed', reason: t('a fonte {name} não tem o plugin {pluginId}', { name: source.name, pluginId: id }) })
        continue
      }
      const picked = pickVersion(entry, VVPOST_VERSION, version)
      if (!picked.version) {
        report.push({ id, status: 'failed', reason: picked.reason ?? '' })
        continue
      }
      const v = picked.version
      const revoked = revocation(loaded.index, id, v.version)
      if (revoked) {
        report.push({ id, version: v.version, status: 'failed', reason: t('a fonte {name} revogou esta versão: {reason}', { name: source.name, reason: revoked }) })
        continue
      }
      const file = join(dir, 'plugins', `${id}.json`)
      const current = await readFile(file, 'utf8').then((text) => validatePluginIndexEntry(JSON.parse(text)), () => null)
      if (current && !current.ok) {
        report.push({ id, version: v.version, status: 'failed', reason: t('plugins/{id}.json do espelho é inválido', { id }) })
        continue
      }
      const mine = current?.ok ? current.value : null
      if (mine && mine.repository !== entry.repository) {
        report.push({ id, version: v.version, status: 'failed', reason: t('o espelho já tem {id} de outro repositório ({repository})', { id, repository: mine.repository }) })
        continue
      }
      const same = mine?.versions.find((x) => x.version === v.version)
      if (same) {
        const equal = same.commit === v.commit && same.artifactSha256 === v.artifactSha256
        report.push(equal ? { id, version: v.version, status: 'present' } : { id, version: v.version, status: 'failed', reason: t('o espelho já tem {id}@{version} com outro commit ou hash', { id, version: v.version }) })
        continue
      }
      // A entrada vem da origem (nome, autor, licença, chave), com as versões que o espelho já aprovou mais a nova.
      const { $schema: _schema, versions: _versions, ...meta } = entry as PluginIndexEntry & { $schema?: string }
      const next = { ...meta, versions: [...(mine?.versions ?? []), v] }
      await mkdir(join(dir, 'plugins'), { recursive: true })
      await writeFile(file, json(next))
      const sig = await loaded.signatureOf(id, v.version)
      if (sig) {
        await mkdir(join(dir, 'signatures', id), { recursive: true })
        await writeFile(join(dir, 'signatures', id, `${v.version}.sig.json`), sig)
      }
      const readme = await loaded.readmeOf(id, v.version)
      if (readme) {
        await mkdir(join(dir, 'readmes', id), { recursive: true })
        await writeFile(join(dir, 'readmes', id, `${v.version}.md`), readme)
      }
      report.push({ id, version: v.version, status: 'added' })
    }
  } finally {
    await loaded.dispose()
  }
  if (values.json === '-') io.stdout(json({ from: { name: source.name, url: source.url, signature: loaded.indexSignature }, plugins: report }))
  else {
    const label = { added: t('acrescentado'), present: t('já está no espelho'), failed: t('falhou') }
    for (const r of report) io.stdout(`${`${r.id}${r.version ? `@${r.version}` : ''}`.padEnd(36)} ${label[r.status]}${r.reason ? `: ${r.reason}` : ''}\n`)
    if (report.some((r) => r.status === 'added')) io.stdout(`\n${t('Confira com vvpost plugin index check --base <branch principal> e abra o PR no índice do espelho.')}\n`)
  }
  return report.some((r) => r.status === 'failed') ? 1 : 0
}

/**
 * `index compat [pasta] [--channel release|next]`: a sonda da matriz noturna. Para cada plugin do índice, monta do
 * commit a versão estável mais nova (fora as retiradas), confere o hash e carrega num processo isolado, como o app
 * carrega, conferindo que exporta o que o manifesto declara. Versão que pede outro VVPost (engines.vvpost ou
 * apiVersion) fica de fora, com o motivo. O JSON é um item de `compatibility` do index.json.
 */
async function indexCompat(io: Io, dir: string, values: IndexValues): Promise<number> {
  const channel = values.channel ?? 'release'
  if (channel !== 'release' && channel !== 'next') throw new Error(t('--channel vale release ou next'))
  const { VVPOST_VERSION } = await import('../version')
  const entries = await readEntries(dir)
  const allowLocal = process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] === '1'
  const results: Record<string, string> = {}
  const skipped: Record<string, string> = {}
  for (const { entry } of entries) {
    if (!entry) continue
    const stable = entry.versions.filter((v) => !v.yanked && !v.version.includes('-'))
    const newest = (stable.length ? stable : entry.versions.filter((v) => !v.yanked)).sort((a, b) => compareVersions(b.version, a.version))[0]
    if (!newest) continue
    const key = `${entry.id}@${newest.version}`
    const why = incompatibility(newest, VVPOST_VERSION)
    if (why) {
      skipped[key] = why
      continue
    }
    const r = await checkIndexVersion(entry, newest, join(dir, 'signatures'), { allowLocal, probe: true })
    results[key] = r.ok ? 'ok' : r.problems.join('; ')
  }
  const report = { vvpost: VVPOST_VERSION, channel, checkedAt: new Date().toISOString(), results, ...(Object.keys(skipped).length && { skipped }) }
  if (values.json === '-') io.stdout(json(report))
  else {
    io.stdout(`${t('VVPost {version} ({channel})', { version: VVPOST_VERSION, channel })}\n`)
    for (const [key, result] of Object.entries(results)) io.stdout(`${key.padEnd(36)} ${result === 'ok' ? t('carrega') : `${t('falhou')}: ${result}`}\n`)
    for (const [key, why] of Object.entries(skipped)) io.stdout(`${key.padEnd(36)} ${t('fora: {reason}', { reason: why })}\n`)
  }
  return Object.values(results).every((r) => r === 'ok') ? 0 : 1
}

export async function pluginIndexCommand(io: Io, args: string[], values: IndexValues): Promise<number> {
  const [action, ...rest] = args
  if (action === 'init') return indexInit(io, resolve(io.cwd, rest[0] ?? '.'), values)
  if (action === 'check') return indexCheck(io, resolve(io.cwd, rest[0] ?? '.'), values)
  if (action === 'compat') return indexCompat(io, resolve(io.cwd, rest[0] ?? '.'), values)
  if (action === 'mirror') return indexMirror(io, resolve(io.cwd, values['index-dir'] ?? '.'), rest, values)
  throw new Error(t('subcomando desconhecido "{sub}"', { sub: `index ${action ?? ''}`.trim() }))
}
