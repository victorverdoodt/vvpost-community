import { validateDocsConfig, type DocsConfig } from '@vvpost/schemas'
import { loadDocTypes, pageDocType } from './doc-types'
import { PLUGIN_REF } from './extends'
import { readPluginText } from './plugin-files'

/**
 * Saída por tipo de documento (contributes.docTypes[].output): o formato do documento (capa, sumário, numeração,
 * página, cabeçalho, rodapé, cores e design) que um tipo de plugin traz, num .json da pasta de docFiles no formato do
 * vvpost.docs.json. Quando o documento do projeto é uma página do tipo (`type:` no cabeçalho), a visualização, a Página
 * paginada, o PDF e o export_docs saem nesse formato sem copiar nada para o vvpost.docs.json.
 *
 * O que o vvpost.docs.json escreve vale mais, campo a campo do nível de cima (o `page` também campo a campo dentro dele):
 * o tipo dá o padrão, o projeto ajusta. O arquivo do projeto nunca recebe o que veio do tipo.
 */

/** Os campos de formato que um tipo pode trazer; o resto (fonte, idioma, título, versão, logo...) é do projeto. */
export const TYPE_OUTPUT_FIELDS = ['subtitle', 'cover', 'toc', 'numberHeadings', 'page', 'header', 'footer', 'theme', 'design'] as const

export interface TypeOutput {
  /** O formato que vale para a saída: o do tipo com o do projeto por cima. */
  config: DocsConfig
  /** `<plugin>/<tipo>` quando um tipo trouxe formato. */
  type?: string
  /** Os campos que vieram do tipo (o projeto não escreveu). */
  fields: string[]
  /** Problemas do arquivo de saída do tipo: com eles, vale só o modelo do projeto. */
  issues: string[]
}

/** Um caminho do design no arquivo do tipo: relativo à pasta de docFiles do plugin, como os outros do manifesto. */
function pluginPath(pluginId: string, path: string): string {
  return path.startsWith('plugin:') || path.startsWith('/') ? path : `plugin:${pluginId}/${path.replace(/^\.\//, '')}`
}

function resolveDesign(pluginId: string, design: NonNullable<DocsConfig['design']>): NonNullable<DocsConfig['design']> {
  return {
    ...design,
    ...(design.css && { css: pluginPath(pluginId, design.css) }),
    ...(design.cover && { cover: pluginPath(pluginId, design.cover) }),
    ...(design.frame && { frame: pluginPath(pluginId, design.frame) }),
    ...(design.icons && { icons: pluginPath(pluginId, design.icons) }),
    ...(design.fonts && { fonts: design.fonts.map((f) => ({ ...f, file: pluginPath(pluginId, f.file) })) as typeof design.fonts })
  }
}

/** Lê e confere o arquivo de saída de um tipo: só os campos de formato, no schema do vvpost.docs.json. */
export async function readTypeOutput(ref: string): Promise<{ config: DocsConfig; issues: string[] }> {
  const pluginId = PLUGIN_REF.exec(ref)?.[1]
  if (!pluginId) return { config: {}, issues: [`"${ref}": use plugin:<id do plugin>/<caminho>`] }
  let data: unknown
  try {
    data = JSON.parse(await readPluginText(ref, 256 * 1024))
  } catch (err) {
    return { config: {}, issues: [`${ref}: ${(err as Error).message}`] }
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { config: {}, issues: [`${ref}: a saída do tipo precisa ser um objeto no formato do vvpost.docs.json`] }
  const issues: string[] = []
  const picked: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (key === '$schema') continue
    if ((TYPE_OUTPUT_FIELDS as readonly string[]).includes(key)) picked[key] = value
    else issues.push(`${ref}: "${key}" é do projeto, não do tipo (o tipo traz só ${TYPE_OUTPUT_FIELDS.join(', ')}); ignorado`)
  }
  const result = validateDocsConfig(picked)
  if (!result.ok) return { config: {}, issues: [...issues, ...result.issues.map((i) => `${ref}: ${i.path || '/'} ${i.message}`)] }
  const config = result.value
  if (config.design) config.design = resolveDesign(pluginId, config.design)
  return { config, issues }
}

/** O formato do tipo com o do projeto por cima: campo a campo, e o `page` também campo a campo. */
export function mergeTypeOutput(typeConfig: DocsConfig, project: DocsConfig): { config: DocsConfig; fields: string[] } {
  const config: DocsConfig = { ...project }
  const fields: string[] = []
  for (const key of TYPE_OUTPUT_FIELDS) {
    const value = typeConfig[key]
    if (value === undefined) continue
    if (key === 'page' && project.page) {
      const page = { ...(value as NonNullable<DocsConfig['page']>), ...project.page }
      if (JSON.stringify(page) !== JSON.stringify(project.page)) fields.push('page')
      config.page = page
      continue
    }
    if (project[key] !== undefined) continue
    ;(config as Record<string, unknown>)[key] = structuredClone(value)
    fields.push(key)
  }
  return { config, fields }
}

/**
 * O formato de saída do documento do projeto: o do vvpost.docs.json com o padrão do tipo da página por baixo, quando
 * ela é de um tipo de plugin que traz `output`. Sem tipo, sem `output` ou sem os plugins registrados, o próprio modelo.
 */
export async function typeOutputConfig(config: DocsConfig, source: string | null | undefined): Promise<TypeOutput> {
  if (!source) return { config, fields: [], issues: [] }
  const typed = pageDocType(source, await loadDocTypes(source))
  if (!typed?.type.output) return { config, fields: [], issues: [] }
  const { config: typeConfig, issues } = await readTypeOutput(typed.type.output)
  const merged = mergeTypeOutput(typeConfig, config)
  return { config: merged.config, ...(merged.fields.length && { type: `${typed.type.pluginId}/${typed.type.id}` }), fields: merged.fields, issues }
}
