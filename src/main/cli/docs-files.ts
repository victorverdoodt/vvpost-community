import { existsSync, statSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost docs files é a mesma nos dois idiomas (os exemplos são o que importa).
export const DOCS_FILES_HELP = `vvpost docs files: gera os arquivos do repositório a partir do projeto (repository no vvpost.docs.json).
Cada .md da pasta repository.pages sai no mesmo caminho a partir da raiz do repositório, com as diretivas no lugar e os
diagramas Mermaid como imagem (SVG ou PNG em repository.assets, com o código numa seção recolhida). Guia em docs/documentation.md.
  vvpost docs files --workspace vvpost          grava o que mudou e tira o que a fonte não gera mais
  vvpost docs files --workspace vvpost --check  só confere: sai com 1 e lista os arquivos fora de dia (para o CI)
  vvpost docs files --workspace vvpost --adopt  traz para a fonte a edição feita à mão num arquivo gerado (um merge,
                                                uma página sem diretiva nem diagrama); a tradução editada junto com a
                                                página nativa fica marcada como em dia
Opções: --workspace <pasta>, --project <id>, --check, --adopt, --json -.
Desenhar um diagrama novo precisa do executável do VVPost (o app ou o Electron do código-fonte; VVPOST_ELECTRON troca);
o --check não desenha: confere o nome da imagem, que leva o hash do código do diagrama.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  check: { type: 'boolean' },
  adopt: { type: 'boolean' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

type Change = { path: string; change: 'created' | 'updated' | 'removed'; kind: 'page' | 'diagram' | 'manifest' }

/** vvpost docs files: os .md e as imagens do repositório saem do projeto VVPost; --check confere no CI. */
export async function docsFilesCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: false, strict: true })
  } catch (err) {
    io.stderr(`vvpost docs files: ${(err as Error).message}\n${t('Use vvpost docs files --help para ver as opções.')}\n`)
    return 2
  }
  const { values } = parsed
  if (values.help) {
    io.stdout(DOCS_FILES_HELP)
    return 0
  }
  if (values.json !== undefined && values.json !== '-') {
    io.stderr(`vvpost docs files: ${t('--json só aceita "-" (stdout)')}\n`)
    return 2
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost docs files: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  const found = workspaceFor(folder)
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost docs files: ${(err as Error).message}\n`)
    return 2
  }
  const [{ loadWorkspace }, { loadFlows }, docs, repo] = await Promise.all([
    import('@vvpost/core/connectors/workspace'),
    import('@vvpost/core/flows/workspace'),
    import('@vvpost/core/docs'),
    import('@vvpost/core/docs/repo-files')
  ])
  const project = await docs.loadDocsProject(dir)
  if (project.configIssues.length) {
    for (const i of project.configIssues) io.stderr(`${t('erro:')} ${i.file}: ${i.message}\n`)
    return 2
  }
  let plan: import('@vvpost/core/docs/repo-files').RepoFilesPlan
  try {
    const ws = await loadWorkspace(dir)
    plan = await repo.planRepoFiles(ws, await loadFlows(dir), project.config, { projectName: project.config.title ?? basename(dir) })
  } catch (err) {
    io.stderr(`vvpost docs files: ${(err as Error).message}\n`)
    return 2
  }
  for (const d of plan.diagnostics) io.stderr(`${d.severity === 'error' ? t('erro:') : t('aviso:')} ${d.file}${d.line > 1 ? `:${d.line}` : ''}: ${d.message}\n`)
  const errors = plan.diagnostics.filter((d) => d.severity === 'error').length
  const { root, assets } = plan.settings
  const at = (rel: string) => join(root, ...rel.split('/'))
  const manifestPath = `${assets}/${repo.REPO_FILES_MANIFEST}`
  const previous = await readManifest(at(manifestPath))
  const manifest = `${JSON.stringify(repo.repoFilesManifest(plan.files), null, 2)}\n`

  const changes: Change[] = []
  const toRender: { id: string; source: string }[] = []
  for (const f of plan.files) {
    const current = await readFile(at(f.path), f.kind === 'page' ? 'utf8' : undefined).catch(() => null)
    if (f.kind === 'page') {
      if (current !== f.text) changes.push({ path: f.path, change: current === null ? 'created' : 'updated', kind: 'page' })
    } else if (current === null) {
      changes.push({ path: f.path, change: 'created', kind: 'diagram' })
      toRender.push({ id: f.path, source: f.diagram ?? '' })
    }
  }
  const planned = new Set(plan.files.map((f) => f.path))
  for (const old of previous) {
    if (!planned.has(old) && old !== manifestPath && existsSync(at(old))) changes.push({ path: old, change: 'removed', kind: old.endsWith('.md') ? 'page' : 'diagram' })
  }
  const manifestNow = await readFile(at(manifestPath), 'utf8').catch(() => null)
  if (manifestNow !== manifest) changes.push({ path: manifestPath, change: manifestNow === null ? 'created' : 'updated', kind: 'manifest' })

  const report = (ok: boolean) => {
    if (values.json === '-') io.stdout(`${JSON.stringify({ root, check: !!values.check, ok, files: plan.files.length, changes, diagnostics: plan.diagnostics }, null, 2)}\n`)
  }
  if (values.adopt) return adopt(plan, dir, at, io)
  if (values.check) {
    const ok = !changes.length && !errors
    report(ok)
    if (values.json !== '-') {
      for (const c of changes) io.stdout(`${c.change === 'removed' ? t('sobrando') : c.change === 'created' ? t('faltando') : t('fora de dia')}: ${c.path}\n`)
      io.stdout(
        ok
          ? `${t('{n} arquivo(s) do repositório em dia com o projeto', { n: plan.files.length })}\n`
          : `${t('{n} arquivo(s) fora de dia: rode vvpost docs files --workspace {ws} e faça o commit', { n: changes.length, ws: values.workspace ?? '.' })}\n`
      )
    }
    return ok ? 0 : 1
  }
  if (errors) {
    io.stderr(`vvpost docs files: ${t('{n} erro(s) nas páginas; nada foi gravado', { n: errors })}\n`)
    report(false)
    return 1
  }

  let images: { id: string; data: Uint8Array }[] = []
  if (toRender.length) {
    if (plan.settings.diagrams === 'code') throw new Error('unreachable')
    const { renderDiagramsInSubprocess } = await import('../docs/print-spawn')
    const rendered = await renderDiagramsInSubprocess(toRender, plan.settings.diagrams)
    if (!rendered) {
      io.stderr(`vvpost docs files: ${t('{n} diagrama(s) novo(s) precisam do executável do VVPost para virar imagem (o app instalado, o Electron do código-fonte ou VVPOST_ELECTRON); nada foi gravado', { n: toRender.length })}\n`)
      for (const d of toRender) io.stderr(`  ${d.id}\n`)
      return 2
    }
    images = rendered
    const missing = toRender.filter((d) => !images.some((i) => i.id === d.id))
    if (missing.length) {
      io.stderr(`vvpost docs files: ${t('o Mermaid não desenhou {n} diagrama(s); confira o código', { n: missing.length })}\n`)
      for (const d of missing) io.stderr(`  ${d.id}\n`)
      return 1
    }
  }
  const byPath = new Map(images.map((i) => [i.id, plan.settings.diagrams === 'svg' ? new TextEncoder().encode(withBackground(new TextDecoder().decode(i.data))) : i.data]))
  for (const f of plan.files) {
    const c = changes.find((x) => x.path === f.path)
    if (!c) continue
    await mkdir(dirname(at(f.path)), { recursive: true })
    await writeFile(at(f.path), f.kind === 'page' ? f.text! : byPath.get(f.path)!)
  }
  for (const c of changes.filter((x) => x.change === 'removed')) await rm(at(c.path), { force: true })
  await mkdir(dirname(at(manifestPath)), { recursive: true })
  await writeFile(at(manifestPath), manifest)
  report(true)
  if (values.json !== '-') {
    for (const c of changes) io.stdout(`${c.change === 'removed' ? t('removido') : c.change === 'created' ? t('criado') : t('atualizado')}: ${c.path}\n`)
    io.stdout(`${t('{n} arquivo(s) do repositório gerados pelo projeto, {changed} mudaram', { n: plan.files.length, changed: changes.length })}\n`)
  }
  return 0
}

/**
 * --adopt: o arquivo gerado foi editado à mão (um merge da main, outra pessoa) e a fonte ficou para trás. Só a página
 * que sai igual à fonte (sem diretiva nem diagrama) volta, sem a linha de origem; a outra é listada para editar a
 * fonte à mão. A tradução adotada junto com a nativa ganha a marca nova.
 */
async function adopt(plan: import('@vvpost/core/docs/repo-files').RepoFilesPlan, dir: string, at: (rel: string) => string, io: Io): Promise<number> {
  const [{ stampTranslation, isStaleTranslation }, { parseTranslation, stripTranslationMark, translationSource }] = await Promise.all([
    import('@vvpost/core/docs/translation-mark'),
    import('@vvpost/core/docs/languages')
  ])
  const adopted = new Map<string, string>()
  let manual = 0
  for (const f of plan.files) {
    if (f.kind !== 'page') continue
    const disk = await readFile(at(f.path), 'utf8').catch(() => null)
    if (disk === null || disk === f.text) continue
    const sourcePath = join(dir, ...f.source.split('/'))
    const source = await readFile(sourcePath, 'utf8')
    const banner = /^<!-- Generated by VVPost from [^\n]*-->\n/
    const body = stripTranslationMark(source).replace(/\r\n?/g, '\n')
    if ((f.text ?? '').replace(banner, '') !== body) {
      io.stderr(`${t('edite a fonte à mão (tem diretiva ou diagrama):')} ${f.source} (${f.path})\n`)
      manual++
      continue
    }
    adopted.set(f.source, disk.replace(banner, ''))
  }
  for (const [source, text] of adopted) {
    const tr = parseTranslation(source)
    const current = await readFile(join(dir, ...source.split('/')), 'utf8')
    let next = text
    if (tr && translationSource(current)) {
      const native = adopted.get(tr.native) ?? (await readFile(join(dir, ...tr.native.split('/')), 'utf8'))
      const before = await readFile(join(dir, ...tr.native.split('/')), 'utf8')
      // Editada junto com a nativa (ou a nativa não mudou e a marca estava em dia): em dia com a nativa nova.
      next = adopted.has(tr.native) || !isStaleTranslation(current, before) ? stampTranslation(text, native, source) : `${/^<!--[^\n]*-->\n/.exec(current)?.[0] ?? ''}${text}`
    }
    await writeFile(join(dir, ...source.split('/')), next)
    io.stdout(`${t('adotado:')} ${source}\n`)
  }
  io.stdout(`${t('{n} página(s) trazida(s) para a fonte; rode vvpost docs files para regenerar', { n: adopted.size })}\n`)
  return manual ? 1 : 0
}

// i18n-ignore-next-line: a ajuda é a mesma nos dois idiomas.
export const DOCS_TRANSLATED_HELP = `vvpost docs translated <tradução.md>...: marca a tradução como em dia com a página nativa de agora
(depois de conferir o texto), sem o app nem o MCP. Ex.: vvpost docs translated --workspace vvpost docs/repo/docs/cli.pt-BR.md
Opções: --workspace <pasta>, --project <id>.
`

/** vvpost docs translated: a marca de tradução em dia (markTranslationCurrent), a mesma do app e do MCP. */
export async function docsTranslatedCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: { workspace: { type: 'string' }, project: { type: 'string' }, help: { type: 'boolean', short: 'h' } }, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost docs translated: ${(err as Error).message}\n`)
    return 2
  }
  if (parsed.values.help || !parsed.positionals.length) {
    ;(parsed.values.help ? io.stdout : io.stderr)(DOCS_TRANSLATED_HELP)
    return parsed.values.help ? 0 : 2
  }
  const folder = resolve(io.cwd, parsed.values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  const found = workspaceFor(folder)
  const projectId = parsed.values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost docs translated: ${(err as Error).message}\n`)
    return 2
  }
  const [{ loadWorkspace }, { markTranslationCurrent }] = await Promise.all([import('@vvpost/core/connectors/workspace'), import('@vvpost/core/docs/translations')])
  const ws = await loadWorkspace(dir)
  for (const file of parsed.positionals) {
    try {
      const r = await markTranslationCurrent(ws, file.split('\\').join('/'))
      io.stdout(`${t('em dia com {native}:', { native: r.native })} ${r.file}\n`)
    } catch (err) {
      io.stderr(`vvpost docs translated: ${(err as Error).message}\n`)
      return 2
    }
  }
  return 0
}

async function readManifest(path: string): Promise<string[]> {
  try {
    const json = JSON.parse(await readFile(path, 'utf8')) as { files?: unknown }
    return Array.isArray(json.files) ? json.files.filter((f): f is string => typeof f === 'string' && !f.startsWith('/') && !f.split('/').includes('..')) : []
  } catch {
    return []
  }
}

/** Fundo branco no SVG: o diagrama do Mermaid é transparente e some no tema escuro do GitHub. */
function withBackground(svg: string): string {
  const root = /^<svg\b[^>]*>/.exec(svg)?.[0]
  if (!root) return svg
  const fixed = /\bstyle="/.test(root) ? root.replace(/\bstyle="/, 'style="background-color:#ffffff;') : root.replace(/>$/, ' style="background-color:#ffffff">')
  return fixed + svg.slice(root.length)
}
