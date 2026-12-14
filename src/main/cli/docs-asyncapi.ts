import { existsSync, statSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { stringify as toYaml } from 'yaml'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost docs asyncapi é a mesma nos dois idiomas (os exemplos são o que importa).
export const DOCS_ASYNCAPI_HELP = `vvpost docs asyncapi: o AsyncAPI 3.0 da mensageria lida do código (filas e tópicos, quem publica, quem consome
e os campos de cada mensagem pela declaração do tipo), o mesmo modelo do {{> events}}.
  vvpost docs asyncapi                      em YAML na saída
  vvpost docs asyncapi --out asyncapi.yaml  grava o arquivo (.json grava em JSON)
  vvpost docs asyncapi --json -             em JSON na saída
Importe o arquivo no catálogo (vvpost import asyncapi.yaml): os canais do Kafka viram endpoints do plugin Kafka.
Opções: --workspace <pasta>, --project <id>, --title <texto>, --version <texto>, --out <arquivo>, --json -.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  title: { type: 'string' },
  version: { type: 'string' },
  out: { type: 'string' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

export async function docsAsyncApiCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: false, strict: true })
  } catch (err) {
    io.stderr(`vvpost docs asyncapi: ${(err as Error).message}\n${t('Use vvpost docs asyncapi --help para ver as opções.')}\n`)
    return 2
  }
  const { values } = parsed
  if (values.help) {
    io.stdout(DOCS_ASYNCAPI_HELP)
    return 0
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost docs asyncapi: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  const found = workspaceFor(folder)
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost docs asyncapi: ${(err as Error).message}\n`)
    return 2
  }
  const asJson = values.json === '-' || /\.json$/i.test(values.out ?? '')
  const built = await asyncApiText(dir, { ...(values.title && { title: values.title }), ...(values.version && { version: values.version }), json: asJson })
  if (!built) {
    io.stderr(`vvpost docs asyncapi: ${t('nenhuma fila ou tópico no código do repositório')}\n`)
    return 1
  }
  const { doc, text } = built
  if (values.out && values.out !== '-') {
    const path = resolve(io.cwd, values.out)
    await writeFile(path, text, 'utf8')
    io.stdout(`${t('AsyncAPI gravado em {path}: {n} canais', { path, n: Object.keys(doc['channels'] as object).length })}\n`)
  } else io.stdout(text)
  return 0
}

/**
 * O AsyncAPI da mensageria do código, em YAML ou JSON: o mesmo do terminal e do botão Exportar AsyncAPI da aba Backend.
 * null quando o código não tem fila nem tópico.
 */
export async function asyncApiText(dir: string, options: { title?: string; version?: string; json?: boolean } = {}): Promise<{ doc: Record<string, unknown>; text: string; channels: number } | null> {
  const [{ workspaceMessaging }, { buildAsyncApi }] = await Promise.all([import('@vvpost/core/docs/facts/docs'), import('@vvpost/core/docs/facts/channels')])
  const { model, schemas, root } = await workspaceMessaging({ dir })
  if (!model.channels.some((c) => c.producers.length || c.consumers.length)) return null
  const doc = buildAsyncApi(model, schemas, { title: options.title ?? basename(root), ...(options.version && { version: options.version }) })
  const text = options.json ? `${JSON.stringify(doc, null, 2)}\n` : toYaml(doc, { lineWidth: 0 })
  return { doc, text, channels: Object.keys(doc['channels'] as object).length }
}
