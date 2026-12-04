import { existsSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import { locale, t } from '../i18n'
import { workspaceFor } from './call'
import { usePluginExtractors } from './plugin-extractors'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost docs coverage é a mesma nos dois idiomas (os exemplos são o que importa).
export const DOCS_COVERAGE_HELP = `vvpost docs coverage: quanto do backend a documentação cita, por tipo de fato (rotas, tabelas, filas, jobs,
configuração, permissões, recursos de IaC, códigos de erro e os tipos que o projeto declara em facts no vvpost.docs.json).
  vvpost docs coverage                      a soma por tipo e os primeiros fatos que nenhuma página cita
  vvpost docs coverage --kind table --limit 50
  vvpost docs coverage --json -             em JSON, com a lista de cada tipo
Citado: conferido pelo validate (citação <tipo>:<nome>, affects:, {{> facts}}, {{> schema}}, {{> events}}, {{> access}}, endpoint do catálogo,
exemplo de resposta). Mencionado: o nome aparece no texto, sem citação. Ausente: nenhuma página nem o catálogo fala dele.
Opções: --workspace <pasta>, --project <id>, --kind <tipo> (repetível), --limit <n> (padrão 5; 0 só a soma),
--min <0 a 100> (sai com 1 se a fração citada do total ficar abaixo), --json -.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  kind: { type: 'string', multiple: true },
  limit: { type: 'string' },
  min: { type: 'string' },
  json: { type: 'string' },
  help: { type: 'boolean', short: 'h' }
} as const

const pct = (n: number, total: number) => {
  const value = (total ? (n / total) * 100 : 100).toFixed(1)
  return `${locale().startsWith('pt') ? value.replace('.', ',') : value}%`
}

export async function docsCoverageCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: false, strict: true })
  } catch (err) {
    io.stderr(`vvpost docs coverage: ${(err as Error).message}\n${t('Use vvpost docs coverage --help para ver as opções.')}\n`)
    return 2
  }
  const { values } = parsed
  if (values.help) {
    io.stdout(DOCS_COVERAGE_HELP)
    return 0
  }
  const limit = values.limit === undefined ? 5 : Number(values.limit)
  const min = values.min === undefined ? undefined : Number(values.min)
  if (!Number.isInteger(limit) || limit < 0 || (min !== undefined && !(min >= 0 && min <= 100))) {
    io.stderr(`vvpost docs coverage: ${t('--limit é um inteiro a partir de 0 e --min vai de 0 a 100')}\n`)
    return 2
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  if (!existsSync(folder) || !statSync(folder).isDirectory()) {
    io.stderr(`vvpost docs coverage: ${t('workspace não encontrado: {folder}', { folder })}\n`)
    return 2
  }
  const found = workspaceFor(folder)
  const projectId = values.project ?? io.env['VVPOST_PROJECT']
  let dir: string
  try {
    dir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost docs coverage: ${(err as Error).message}\n`)
    return 2
  }
  const { workspaceCoverage } = await import('@vvpost/core/docs/facts/workspace-coverage')
  const ws = await loadWorkspace(dir)
  const { referencedWorkspaces } = await import('../workspace/references')
  const references = await referencedWorkspaces(dir)
  const stop = await usePluginExtractors(io)
  const coverage = await workspaceCoverage(ws, { limit, references, ...(values.kind?.length && { kinds: values.kind }) }).finally(stop)
  const ratio = coverage.total.total ? (coverage.total.cited / coverage.total.total) * 100 : 100
  const below = min !== undefined && ratio < min
  for (const issue of coverage.issues ?? []) io.stderr(`${t('aviso:')} vvpost.docs.json: ${issue}\n`)
  for (const s of coverage.suggestions ?? []) io.stderr(`${t('extrator oficial para {title} ({because}): {command}', { title: s.title, because: s.because, command: s.command })}\n`)
  if (values.json === '-') {
    io.stdout(`${JSON.stringify(coverage, null, 2)}\n`)
    return below ? 1 : 0
  }
  if (!coverage.kinds.length) {
    io.stdout(`${t('nenhum fato do backend no código do repositório')}\n`)
    return below ? 1 : 0
  }
  const width = Math.max(...coverage.kinds.map((k) => k.kind.length), 5)
  io.stdout(`${t('tipo').padEnd(width)}  ${t('fatos').padStart(6)}  ${t('citados').padStart(14)}  ${t('mencionados').padStart(11)}  ${t('ausentes').padStart(8)}\n`)
  for (const k of coverage.kinds) {
    io.stdout(`${k.kind.padEnd(width)}  ${String(k.total).padStart(6)}  ${`${k.cited} (${pct(k.cited, k.total)})`.padStart(14)}  ${String(k.mentioned).padStart(11)}  ${String(k.missing).padStart(8)}\n`)
  }
  const sum = coverage.total
  io.stdout(`${t('total').padEnd(width)}  ${String(sum.total).padStart(6)}  ${`${sum.cited} (${pct(sum.cited, sum.total)})`.padStart(14)}  ${String(sum.mentioned).padStart(11)}  ${String(sum.missing).padStart(8)}\n`)
  if (limit > 0) {
    for (const k of coverage.kinds) {
      if (!k.uncovered.length) continue
      io.stdout(`\n${k.kind}:\n`)
      for (const u of k.uncovered) io.stdout(`  ${u.state === 'missing' ? t('ausente') : t('mencionado')}  ${u.name}  ${u.file}:${u.line}\n`)
      const more = k.missing + k.mentioned - k.uncovered.length
      if (more > 0) io.stdout(`  ${t('… e mais {n}', { n: more })}\n`)
    }
  }
  return below ? 1 : 0
}
