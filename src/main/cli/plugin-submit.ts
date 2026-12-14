import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { PluginIndexEntry, PluginManifest } from '@vvpost/schemas'
import { validatePluginIndexEntry } from '@vvpost/schemas'
import { contributesSummary } from '@vvpost/core/plugins/source-build'
import type { Io } from './index'
import { buildFromCheckout, gitOut } from './plugin-source'
import { t } from '../i18n'

/**
 * `vvpost plugin submit`: o autor manda uma versão para o índice num comando só. Monta o plugin do commit
 * como o índice monta, assina com a chave do autor, escreve a entrada (nova ou com a versão no fim), o
 * owners (na primeira vez) e a assinatura, e abre o pull request no índice pelo `gh` do autor, num fork.
 * Com --index-dir, só escreve num checkout do índice que a pessoa já tem (e ela abre o PR); com --dry-run,
 * só mostra os arquivos.
 */

export const COMMUNITY_INDEX_REPO = 'victorverdoodt/vvpost-plugins'

interface SubmitValues {
  key?: string
  index?: string
  'index-dir'?: string
  'dry-run'?: boolean
  github?: string
  license?: string
  summary?: string
  json?: string
}

type Category = NonNullable<PluginIndexEntry['categories']>[number]

const ID_CATEGORY: Record<string, Category> = {
  adapters: 'protocolo',
  nodes: 'no',
  exporters: 'documentacao',
  publishers: 'documentacao',
  extractors: 'documentacao',
  iconPacks: 'diagramas',
  kits: 'kit'
}

/** As categorias do índice pelo que o plugin contribui (o autor ajusta na entrada, se quiser). */
export function categoriesOf(manifest: PluginManifest): Category[] {
  // A ferramenta abre pontos para outros (extensionPoints); o kit compõe ferramentas (extends) ou só traz kits.
  const c = manifest.contributes
  const graph: Category[] = [...(c.extensionPoints?.length ? ['ferramenta'] : []), ...(c.extends && Object.keys(c.extends).length ? ['kit'] : [])]
  const found = new Set<Category>([...graph, ...Object.keys(contributesSummary(manifest)).map((k) => ID_CATEGORY[k] ?? (graph.length ? '' : 'outro'))].filter(Boolean))
  return [...(found.size ? found : new Set<Category>(['outro']))].slice(0, 5)
}

/** https:// do repositório pelo remoto do Git (git@github.com:a/b.git vira https://github.com/a/b). */
export function httpsRepository(remote: string): string | null {
  const text = remote.trim()
  const ssh = /^git@([A-Za-z0-9.-]+):([^\s]+?)(?:\.git)?$/.exec(text)
  if (ssh) return `https://${ssh[1]}/${ssh[2]}`
  const https = /^https:\/\/(?:[^@/\s]+@)?([^\s]+?)(?:\.git)?\/?$/.exec(text)
  return https ? `https://${https[1]}` : null
}

function run(cmd: string, args: string[], cwd?: string): Promise<string> {
  return new Promise((done, fail) =>
    execFile(cmd, args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (err, stdout, stderr) => {
      if ((err as NodeJS.ErrnoException | null)?.code === 'ENOENT') fail(new Error(t('{cmd} não foi encontrado', { cmd })))
      else if (err) fail(new Error(`${cmd} ${args[0]}: ${(stderr || err.message).trim().split('\n').slice(-3).join(' ')}`))
      else done(stdout.trim())
    })
  )
}

async function readJson<T>(file: string): Promise<T | null> {
  const text = await readFile(file, 'utf8').catch(() => null)
  return text === null ? null : (JSON.parse(text) as T)
}

async function licenseOf(src: string, root: string | null): Promise<string | null> {
  for (const dir of [src, root].filter((d): d is string => !!d)) {
    const pkg = await readJson<{ license?: unknown }>(join(dir, 'package.json')).catch(() => null)
    if (typeof pkg?.license === 'string' && pkg.license.trim()) return pkg.license.trim()
  }
  return null
}

export interface SubmitFiles {
  id: string
  version: string
  /** Caminho no índice → conteúdo. */
  files: Record<string, string>
  firstSubmission: boolean
}

/**
 * A entrada nova (ou a existente com a versão no fim), o owners na primeira vez e a assinatura. Recusa a
 * versão repetida, a troca de chave e a troca de repositório: essas pedem um PR à mão, com o mantenedor.
 */
export function submitFiles(input: {
  existing: PluginIndexEntry | null
  manifest: PluginManifest
  version: PluginIndexEntry['versions'][number]
  repository: string
  publicKey: string
  signature: string
  login: string
  license: string | null
  summary?: string
}): SubmitFiles {
  const { existing, manifest, version } = input
  const id = manifest.id
  let entry: PluginIndexEntry
  if (existing) {
    if (existing.versions.some((v) => v.version === version.version)) throw new Error(t('{id}@{version} já está no índice: versões publicadas não mudam; suba a versão no manifesto', { id, version: version.version }))
    if (existing.publicKey && existing.publicKey !== input.publicKey) throw new Error(t('a chave não é a que o índice tem para {id}: troca de chave é um PR à mão, revisado pela curadoria', { id }))
    if (existing.repository !== input.repository) throw new Error(t('o repositório {repository} não é o do índice ({indexed}): troca de repositório é um PR à mão, revisado pela curadoria', { repository: input.repository, indexed: existing.repository }))
    entry = { ...existing, versions: [...existing.versions, version] }
  } else {
    const summary = input.summary ?? manifest.description
    if (!summary) throw new Error(t('falta o resumo: ponha description no vvpost-plugin.json ou use --summary'))
    if (!input.license) throw new Error(t('falta a licença: ponha license no package.json ou use --license (o índice da Comunidade só aceita código aberto)'))
    const categories = categoriesOf(manifest)
    entry = {
      $schema: 'https://vvpost.dev/schemas/v1/plugin-index-entry.json',
      id,
      name: manifest.name,
      summary: summary.slice(0, 200),
      author: { name: manifest.author ?? input.login, github: input.login },
      repository: input.repository,
      ...(manifest.homepage?.startsWith('https://') && { homepage: manifest.homepage }),
      license: input.license,
      ...(categories.length && { categories }),
      publicKey: input.publicKey,
      versions: [version]
    } as PluginIndexEntry
  }
  const valid = validatePluginIndexEntry(entry)
  if (!valid.ok) throw new Error(`${['plugins', `${id}.json`].join('/')}: ${valid.issues.slice(0, 3).map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}`)
  const files: Record<string, string> = {
    [`plugins/${id}.json`]: `${JSON.stringify(entry, null, 2)}\n`,
    [`signatures/${id}/${version.version}.sig.json`]: input.signature
  }
  if (!existing) files[`owners/${id}.json`] = `${JSON.stringify({ id, maintainers: [input.login] }, null, 2)}\n`
  return { id, version: version.version, files, firstSubmission: !existing }
}

async function writeInto(dir: string, files: Record<string, string>): Promise<void> {
  for (const [rel, text] of Object.entries(files)) {
    const file = join(dir, ...rel.split('/'))
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, text)
  }
}

/** `vvpost plugin submit [pasta] --key <arquivo.key>`. */
export async function pluginSubmit(io: Io, target: string | undefined, values: SubmitValues): Promise<number> {
  if (!values.key) throw new Error(`submit: ${t('informe --key <arquivo.key> (a chave do autor que assina as versões)')}`)
  const gh = io.env['VVPOST_GH'] || 'gh'
  const indexRepo = values.index ?? COMMUNITY_INDEX_REPO
  const src = resolve(io.cwd, target ?? '.')
  const work = await mkdtemp(join(tmpdir(), 'vvpost-submit-'))
  try {
    const built = await buildFromCheckout(src, join(work, 'out'), await readFile(resolve(io.cwd, values.key), 'utf8'))
    if (!built.commit || !built.root) throw new Error(t('submit monta do commit: faça o commit das mudanças da pasta do plugin e rode de novo'))
    const remote = await gitOut(src, ['remote', 'get-url', 'origin'])
    const repository = remote ? httpsRepository(remote) : null
    if (!repository) throw new Error(t('o repositório precisa de um remoto origin público (https:// ou git@) para o índice buscar o commit'))
    const pushed = await gitOut(src, ['branch', '-r', '--contains', built.commit])
    if (!pushed) io.stderr(`${t('Aviso: o commit {commit} não está em nenhum branch remoto conhecido; faça o push antes, ou o CI do índice não o acha.', { commit: built.commit.slice(0, 12) })}\n`)
    const offline = !!values['index-dir'] || !!values['dry-run']
    const login = values.github ?? (await run(gh, ['api', 'user', '--jq', '.login']).catch((err: Error) => (offline ? null : Promise.reject(err))))
    // A versão do índice com o commit (e a pasta, num monorepo).
    const version = built.version as PluginIndexEntry['versions'][number]
    const indexDir = values['index-dir'] ? resolve(io.cwd, values['index-dir']) : join(work, 'index')
    if (!values['index-dir'] && !values['dry-run']) await run('git', ['clone', '-q', '--depth', '1', `https://github.com/${indexRepo}`, indexDir])
    const existing = await readJson<PluginIndexEntry>(join(indexDir, 'plugins', `${built.manifest.id}.json`)).catch(() => null)
    const owner = login ?? existing?.author.github
    if (!owner) throw new Error(t('informe --github <login> (quem mantém o plugin no índice)'))
    const prepared = submitFiles({
      existing,
      manifest: built.manifest,
      version,
      repository,
      publicKey: built.signature!.publicKey,
      signature: `${JSON.stringify(built.signature, null, 2)}\n`,
      login: owner,
      license: values.license ?? (await licenseOf(src, built.root)),
      ...(values.summary && { summary: values.summary })
    })
    const summary = { id: prepared.id, version: prepared.version, commit: built.commit, artifactSha256: version.artifactSha256, firstSubmission: prepared.firstSubmission, files: Object.keys(prepared.files) }
    if (values['dry-run']) {
      io.stdout(values.json === '-' ? `${JSON.stringify({ ...summary, contents: prepared.files }, null, 2)}\n` : Object.entries(prepared.files).map(([f, text]) => `--- ${f}\n${text}`).join('\n'))
      return 0
    }
    await writeInto(indexDir, prepared.files)
    if (values['index-dir']) {
      io.stdout(
        values.json === '-'
          ? `${JSON.stringify({ ...summary, indexDir }, null, 2)}\n`
          : `${t('Escrito em {dir}: {files}', { dir: indexDir, files: summary.files.join(', ') })}\n${t('Faça o commit e abra o pull request no índice.')}\n`
      )
      return 0
    }
    // O PR pelo gh do autor: fork do índice (se ainda não houver), branch com os arquivos, PR para a main.
    await run(gh, ['repo', 'fork', indexRepo, '--clone=false'])
    const name = indexRepo.split('/')[1]
    const branch = `${prepared.id}-${prepared.version}`.replace(/[^A-Za-z0-9._-]/g, '-')
    const g = (...args: string[]) => run('git', ['-c', 'commit.gpgsign=false', ...args], indexDir)
    await g('checkout', '-q', '-b', branch)
    await g('add', '--', ...Object.keys(prepared.files))
    await g('commit', '-q', '-m', `${prepared.id}@${prepared.version}`)
    await g('push', '-q', `https://github.com/${login}/${name}`, `HEAD:refs/heads/${branch}`)
    const body = [
      prepared.firstSubmission ? t('Primeira submissão de {id} (revisão da curadoria).', { id: prepared.id }) : t('Versão {version} de {id}.', { version: prepared.version, id: prepared.id }),
      '',
      `- ${t('Repositório')}: ${repository}`,
      `- commit: ${built.commit}`,
      `- artifactSha256: ${version.artifactSha256}`,
      `- ${t('Rede')}: ${JSON.stringify(version.permissions?.network ?? [])}${version.permissions?.connectorCredentials ? `, ${t('recebe as credenciais do conector')}` : ''}`,
      '',
      t('Aberto por vvpost plugin submit.')
    ].join('\n')
    const url = await run(gh, ['pr', 'create', '--repo', indexRepo, '--head', `${login}:${branch}`, '--base', 'main', '--title', `${prepared.id}@${prepared.version}`, '--body', body])
    io.stdout(values.json === '-' ? `${JSON.stringify({ ...summary, pullRequest: url }, null, 2)}\n` : `${t('Pull request aberto: {url}', { url })}\n`)
    return 0
  } finally {
    await rm(work, { recursive: true, force: true })
  }
}
