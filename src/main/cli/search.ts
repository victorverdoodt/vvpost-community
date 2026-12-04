import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { createSecretSanitizer } from '@vvpost/core/sanitizer'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { mapUnits, searchUnits, workspaceUnits, type UnitKind } from '@vvpost/core/search'
import { t } from '../i18n'
import { workspaceFor } from './call'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost search é a mesma nos dois idiomas (os exemplos são o que importa).
export const SEARCH_HELP = `vvpost search: busca por relevância nas páginas da documentação e no catálogo, tudo local.
  vvpost search "cancelar pedido"              as seções e os objetos mais pertinentes, com a linha que casa
  vvpost search "POST /pedidos" --kind endpoint
  vvpost search --focus endpoint:loja/criar-pedido --focus docs/pedidos.md
                                               o que está ligado a eles (o mapa do grafo de citações)
Opções: --workspace <pasta>, --project <id>, --limit <n> (padrão 8), --kind <section|endpoint|schema|connector|flow|fact>
(repetível), --focus <id> (repetível), --budget <caracteres do mapa> (padrão 3000), --json - (em JSON).
Busca por sentido (opcional, local, desligada até instalar): --install-semantic baixa o runtime e o EmbeddingGemma
(~700 MB, com checksum; termos em ai.google.dev/gemma/terms), --uninstall-semantic apaga, --no-semantic busca sem ela,
--index indexa o workspace sem buscar (com --json -, o andamento em uma linha JSON por passo).
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  limit: { type: 'string' },
  kind: { type: 'string', multiple: true },
  focus: { type: 'string', multiple: true },
  budget: { type: 'string' },
  json: { type: 'string' },
  'install-semantic': { type: 'boolean' },
  'uninstall-semantic': { type: 'boolean' },
  'no-semantic': { type: 'boolean' },
  index: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }
} as const

export async function searchCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost search: ${(err as Error).message}\n${t('Use vvpost search --help para ver as opções.')}\n`)
    return 2
  }
  const { values, positionals } = parsed
  const query = positionals.join(' ').trim()
  if (values['install-semantic'] || values['uninstall-semantic']) {
    const semantic = await import('../search/semantic')
    try {
      if (values['uninstall-semantic']) semantic.uninstallSemantic(io.env)
      else await semantic.installSemantic(io.env, (line) => io.stderr(`${line}\n`))
    } catch (err) {
      io.stderr(`vvpost search: ${(err as Error).message}\n`)
      return 1
    }
    io.stdout(`${semantic.semanticDir(io.env)}\n`)
    return 0
  }
  if (values.help || (!query && !values.focus?.length && !values.index)) {
    io.stdout(SEARCH_HELP)
    return values.help ? 0 : 2
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost search: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  const found = workspaceFor(folder)
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost search: ${(err as Error).message}\n`)
    return 2
  }
  const json = values.json === '-'
  if (values.index) return indexCommand(dir, json, io)
  const [ws, flows] = await Promise.all([loadWorkspace(dir), loadFlows(dir)])
  const units = await workspaceUnits(dir, ws, flows.flows)
  // Os trechos das páginas vão para o terminal: um segredo do projeto escrito numa página sai mascarado.
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  const out = (text: string) => io.stdout(sanitizer.text(text))
  if (!query) {
    const map = mapUnits(units, values.focus!, Number(values.budget ?? 3000))
    if (json) out(`${JSON.stringify(map, null, 2)}\n`)
    else {
      if (map.unknown.length) io.stderr(`vvpost search: ${t('não achei: {ids}', { ids: map.unknown.join(', ') })}\n`)
      for (const m of map.map) out(`${m.id}  ${m.title}\n`)
      if (map.more) out(`${t('… e mais {n}', { n: map.more })}\n`)
    }
    return map.focus.length ? 0 : 1
  }
  const similarity = values['no-semantic'] ? null : await import('../search/semantic').then((s) => s.semanticSimilarity(io.env, dir, units, query))
  const result = searchUnits(units, query, { limit: Number(values.limit ?? 8), ...(values.kind?.length && { kinds: values.kind as UnitKind[] }), ...(similarity && { similarity }) })
  if (json) {
    out(`${JSON.stringify(result, null, 2)}\n`)
    return result.hits.length ? 0 : 1
  }
  result.hits.forEach((h, i) => {
    out(`${i + 1}. ${h.id}${h.kind === 'section' && h.line && h.line > 1 ? `:${h.line}` : ''}  ${h.title}\n`)
    if (h.snippet) out(`   ${h.snippet}\n`)
    if (h.supersededBy !== undefined) out(`   ${h.supersededBy ? t('substituído por {id}', { id: h.supersededBy }) : t('substituído')}\n`)
  })
  if (result.related.length) out(`${t('Ligado aos resultados:')} ${result.related.map((r) => r.id).join(', ')}\n`)
  if (!result.hits.length) io.stderr(`vvpost search: ${t('nada casou com "{query}"', { query })}\n`)
  return result.hits.length ? 0 : 1
}

/**
 * `vvpost search --index`: monta o índice (as unidades e, com a busca por sentido instalada, os vetores que faltam) e
 * sai. O app roda isto ao abrir o workspace, num processo à parte, e mostra o andamento na barra de status.
 */
async function indexCommand(dir: string, json: boolean, io: Io): Promise<number> {
  const step = (p: { phase: string; done?: number; total?: number; units?: number; semantic?: boolean; message?: string }) =>
    json ? io.stdout(`${JSON.stringify(p)}\n`) : io.stderr(`${p.phase}${p.total ? ` ${p.done}/${p.total}` : ''}\n`)
  try {
    step({ phase: 'reading' })
    const [ws, flows] = await Promise.all([loadWorkspace(dir), loadFlows(dir)])
    const units = await workspaceUnits(dir, ws, flows.flows)
    searchUnits(units, 'vvpost', { related: 0 })
    const semantic = await import('../search/semantic')
    const on = semantic.semanticEnabled(io.env)
    if (on) await semantic.warmSemantic(io.env, dir, units, (p) => p.phase !== 'ready' && step(p))
    step({ phase: 'ready', units: units.length, semantic: on })
    return 0
  } catch (err) {
    step({ phase: 'error', message: (err as Error).message })
    return 1
  }
}
