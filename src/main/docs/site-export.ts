import { basename, join } from 'node:path'
import type { DocDiagnostic } from '@vvpost/core/docs'
import type { DocsExporter, ExportFolder, exportToFolder } from '@vvpost/core/docs/export'
import type { PublishTarget } from '@vvpost/schemas'
import { t } from '../i18n'

export type FolderExportResult = Awaited<ReturnType<typeof exportToFolder>>

/**
 * A documentação num site (ou no formato de um exportador de plugin) dentro de uma pasta: o
 * mesmo caminho do `vvpost docs export` e do `export_docs { format: "site" }` do MCP. Escolhe o
 * destino do vvpost.publish.json, monta o pacote pela estrutura (já pelo Secret Sanitizer),
 * desenha os diagramas quando há o executável do VVPost e grava com a página Mudanças.
 */
export interface SiteExportOptions {
  exporters: DocsExporter[]
  generator: string
  target?: string | undefined
  /** A pasta de saída já resolvida; sem ela, o destination do destino, relativo ao workspace. */
  folder?: ExportFolder | undefined
  label?: string | undefined
  force?: boolean | undefined
  /** Por que um destino de publicador não exporta para pasta (o que fazer em vez disso). */
  remoteHint: string
  /** Como se escolhe o destino nesta superfície (--target no CLI, target no MCP). */
  targetOption: string
}

export interface SiteExportResult {
  target: PublishTarget
  exporter: DocsExporter
  folder: ExportFolder
  result: FolderExportResult
  diagnostics: DocDiagnostic[]
  /** Diagramas que foram como código Mermaid (sem imagem nem o mermaid.min.js), e por quê. */
  warnings: string[]
  /** Com traduções, cada idioma além do nativo, na subpasta /<idioma>/. */
  languages?: SiteLanguage[]
  nativeLanguage?: string
}

export interface SiteLanguage {
  lang: string
  folder: ExportFolder
  result: FolderExportResult
}

export async function exportDocsSite(dir: string, options: SiteExportOptions): Promise<SiteExportResult> {
  const [{ loadWorkspace }, { loadFlows }, publish, exp, docs] = await Promise.all([
    import('@vvpost/core/connectors/workspace'),
    import('@vvpost/core/flows/workspace'),
    import('@vvpost/core/docs/publish'),
    import('@vvpost/core/docs/export'),
    import('@vvpost/core/docs')
  ])
  const { exporters } = options
  const loaded = await publish.loadPublishConfig(dir)
  if (loaded.issues.length) throw new SiteConfigError(loaded.issues.map((i) => `${i.file}: ${i.message}`).join('; '))
  let target: PublishTarget
  if (loaded.config) {
    const exportable = loaded.config.targets.filter((tt) => exporters.some((e) => e.id === tt.provider))
    if (options.target) {
      const found = loaded.config.targets.find((tt) => tt.id === options.target)
      if (!found) throw new SiteConfigError(t('destino "{target}" não existe em {PUBLISH_CONFIG_FILE}', { target: options.target, PUBLISH_CONFIG_FILE: publish.PUBLISH_CONFIG_FILE }))
      if (!exportable.includes(found)) throw new SiteConfigError(t('o destino "{id}" é do publicador {provider}, que não exporta para uma pasta: {remoteHint}', { id: found.id, provider: found.provider, remoteHint: options.remoteHint }))
      target = found
    } else if (exportable.length === 1) target = exportable[0]!
    else if (exportable.length) {
      throw new SiteConfigError(t('{PUBLISH_CONFIG_FILE} tem {length} destinos exportáveis; escolha com {targetOption} ({x4})', { PUBLISH_CONFIG_FILE: publish.PUBLISH_CONFIG_FILE, length: exportable.length, targetOption: options.targetOption, x4: exportable.map((tt) => tt.id).join(', ') }))
    } else throw new SiteConfigError(t('{PUBLISH_CONFIG_FILE} não tem destino com o provider {x2}', { PUBLISH_CONFIG_FILE: publish.PUBLISH_CONFIG_FILE, x2: exporters.map((e) => e.id).join(' ou ') }))
  } else {
    if (options.target) throw new SiteConfigError(t('{PUBLISH_CONFIG_FILE} não existe; sem ele, a exportação usa a estrutura de partida (sem {targetOption})', { PUBLISH_CONFIG_FILE: publish.PUBLISH_CONFIG_FILE, targetOption: options.targetOption }))
    target = publish.starterPublishConfig('html', 'dist/site').targets[0]!
    // Sem o documento do projeto, a página de cima só agrupa os guias e a referência.
    if ((await docs.loadDocsProject(dir)).source === null) {
      const root = target.structure[0] as { page: string; source?: string }
      delete root.source
      root.page = 'Documentação' // i18n-ignore: o site exportado fica no idioma do projeto
    }
  }
  const exporter = exporters.find((e) => e.id === target.provider)!

  const [ws, flows] = await Promise.all([loadWorkspace(dir), loadFlows(dir)])
  const base = { projectName: basename(dir), generator: options.generator }
  const { bundle, diagnostics } = await publish.buildPublishBundle(ws, flows, target, base)
  const warnings: string[] = []
  const mermaidScript = await drawDiagrams(bundle, exporter, warnings)

  const folder = options.folder ?? (await exp.workspaceExportFolder(dir, target.destination))
  const exportOptions = {
    ...(options.label && { release: options.label.trim() }),
    ...(options.force && { force: true }),
    ...(mermaidScript && { mermaidScript })
  }

  // Vários idiomas (pagina.<idioma>.md): o site html sai com o nativo na raiz e cada tradução em
  // /<idioma>/, com o seletor e o hreflang em cada página. Os exportadores de plugin ficam no nativo.
  const project = await docs.loadDocsProject(dir)
  const native = docs.normalizeLanguage(project.config.language ?? '') ?? docs.DEFAULT_DOCS_LANGUAGE
  const listed = await docs.listDocsFiles(dir)
  const translated = exporter.id === 'html' ? docs.translatedLanguages([...listed.markdown.map((f) => f.file), ...listed.diagrams], native) : []
  const languages: SiteLanguage[] = []
  const bundles = [{ lang: native, bundle, prefix: '' }]
  if (translated.length) {
    for (const lang of translated) {
      const built = await publish.buildPublishBundle(ws, flows, target, { ...base, lang })
      diagnostics.push(...built.diagnostics.filter((d) => !diagnostics.some((x) => x.file === d.file && x.line === d.line && x.message === d.message)))
      await drawDiagrams(built.bundle, exporter, warnings)
      bundles.push({ lang, bundle: built.bundle, prefix: `${lang}/` })
    }
    const files = bundles.map((b) => Object.fromEntries(exp.siteFiles(b.bundle.nodes)))
    bundles.forEach((b, i) => {
      // Da raiz de um idioma até a de outro: o nativo está em ../ e cada tradução em ../<idioma>/.
      const up = b.prefix ? '../' : ''
      b.bundle.languages = {
        current: b.lang,
        name: docs.languageName(b.lang),
        alternates: bundles.flatMap((o, j) => (j === i ? [] : [{ lang: o.lang, name: docs.languageName(o.lang), prefix: `${up}${o.prefix}`, files: files[j]! }]))
      }
    })
  }
  // O nativo primeiro: a pasta precisa ser uma exportação do VVPost antes de ganhar as subpastas.
  const result = await exp.exportToFolder(bundle, exporter, folder, exportOptions)
  if (translated.length) {
    for (const b of bundles.slice(1)) {
      const sub = { dir: join(folder.dir, b.lang), label: `${folder.label}/${b.lang}`, ...(folder.path && { path: `${folder.path}/${b.lang}` }) }
      const r = await exp.exportToFolder(b.bundle, exporter, sub, exportOptions)
      languages.push({ lang: b.lang, folder: sub, result: r })
    }
  }
  return { target, exporter, folder, result, diagnostics, warnings, ...(languages.length && { languages, nativeLanguage: native }) }
}

/**
 * Desenha os diagramas do pacote quando há o executável do VVPost; o que ficou sem imagem o site
 * html desenha no navegador, com o mermaid.min.js que esta função devolve.
 */
async function drawDiagrams(bundle: import('@vvpost/core/docs/publish').PublishBundle, exporter: DocsExporter, warnings: string[]): Promise<string | undefined> {
  const publish = await import('@vvpost/core/docs/publish')
  const pending = publish.pendingDiagrams(bundle)
  if (pending.length && bundle.target.diagrams !== 'code') {
    const { renderDiagramsInSubprocess } = await import('./print-spawn')
    const drawn = await renderDiagramsInSubprocess(pending, bundle.target.diagrams === 'svg' ? 'svg' : 'png').catch((err: Error) => {
      warnings.push(t('os diagramas não viraram imagem ({message})', { message: err.message }))
      return []
    })
    for (const d of drawn ?? []) {
      const asset = bundle.assets.find((a) => a.id === d.id && a.diagram !== undefined)
      if (asset) asset.data = d.data
    }
  }
  let mermaidScript: string | undefined
  if (publish.pendingDiagrams(bundle).length && bundle.target.diagrams !== 'code') {
    mermaidScript = exporter.id === 'html' ? ((await (await import('./mermaid-script')).loadMermaidScript()) ?? undefined) : undefined
    const message = t('sem o executável do VVPost (o app ou VVPOST_ELECTRON) nem o mermaid.min.js, os diagramas vão como código Mermaid')
    if (!mermaidScript && !warnings.includes(message)) warnings.push(message)
  }
  return mermaidScript
}

/** Configuração que impede a exportação (destino, vvpost.publish.json): o CLI sai com 2. */
export class SiteConfigError extends Error {}

/** Páginas do resultado por desfecho, sem as arquivadas no total. */
export function siteTally(result: FolderExportResult) {
  const count = (o: string) => result.items.filter((i) => i.outcome === o && i.kind === 'page').length
  return {
    pages: result.items.filter((i) => i.kind === 'page' && i.outcome !== 'archived').length,
    created: count('created'),
    updated: count('updated'),
    unchanged: count('unchanged'),
    archived: count('archived')
  }
}
