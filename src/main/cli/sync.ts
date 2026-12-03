import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { repoRoot } from '@vvpost/core/docs/codemap'
import { isUrl } from '../importers/source'
import { syncSpecSources, type SpecSyncEndpoint, type SpecSyncReport } from '../importers/spec-sync'
import type { Io } from './index'
import { t } from '../i18n'

export interface SyncValues {
  connector?: string[]
  link?: string
  check?: boolean
  'dry-run'?: boolean
  prune?: boolean
  'keep-edits'?: boolean
  'fail-on'?: string
  json?: string
  code?: boolean
  done?: boolean
  since?: string
}

const statusText = (): Record<SpecSyncEndpoint['status'], string> => ({
  new: t('novo'),
  updated: t('mudou na spec'),
  conflict: t('conflito'),
  edited: t('editado aqui'),
  linked: t('vinculado'),
  removed: t('saiu da spec')
})

/**
 * vvpost sync (docs/openapi-sync.md): a spec OpenAPI do código como fonte do contrato. Sem opção,
 * aplica; --check só confere e sai com 1 se houver drift (ou, com --fail-on breaking, só se algo
 * quebrar), para o CI; --link vincula um conector feito à mão a uma spec.
 */
export async function syncCommand(dir: string, io: Io, values: SyncValues): Promise<number> {
  if (values.done) return markDone(dir, io)
  if (values.code || values.since !== undefined) return codeSync(dir, io, values)
  const failOn = values['fail-on'] ?? 'drift'
  if (failOn !== 'drift' && failOn !== 'breaking') {
    io.stderr(`vvpost: ${t('--fail-on {value}: use drift ou breaking', { value: failOn })}\n`)
    return 2
  }
  const connectors = (values.connector ?? []).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean)
  if (values.link !== undefined && connectors.length !== 1) {
    io.stderr(`vvpost: ${t('--link pede o conector a vincular: vvpost sync --link <arquivo | URL> --connector <id>')}\n`)
    return 2
  }
  if (values.link !== undefined && values.check) {
    io.stderr(`vvpost: ${t('--link grava o vínculo; para só ver o plano, use --dry-run')}\n`)
    return 2
  }
  const apply = !values.check && !values['dry-run']
  const report = await syncSpecSources(dir, {
    ...(values.link !== undefined
      ? { link: { connector: connectors[0]!, location: isUrl(values.link) ? values.link : resolve(io.cwd, values.link) } }
      : connectors.length && { connectors }),
    prune: values.prune === true,
    keepEdits: values['keep-edits'] === true,
    apply
  })
  const failed = values.check && report.results.some((r) => (failOn === 'drift' ? r.drift : r.breaking))
  // Sem opção nenhuma, o sync também lê o diff do código (docs/documentation.md#sync-pelo-diff): troca nas páginas o
  // nome que mudou e lista o que sobrou. O --check segue só a spec, para o CI de quem já usa.
  const plain = apply && values.link === undefined && !connectors.length
  const fromCode = plain && inGit(dir) ? await (await import('@vvpost/core/docs/diff-sync')).diffSync(dir) : undefined
  // Sem spec vinculada, o sync pelo diff basta: não é erro.
  const specless = !!fromCode && !report.results.length
  const code = specless ? 0 : !report.ok ? 2 : failed ? 1 : 0
  const mask = fromCode ? await maskerFor(dir) : (s: string) => s
  if (values.json === '-') {
    io.stdout(`${mask(JSON.stringify(fromCode ? { ...report, code: fromCode } : report, null, 2))}\n`)
    return code
  }
  if (!specless) {
    for (const e of report.errors) io.stderr(`vvpost: ${e.message}\n`)
    io.stdout(text(report, apply, !!values.check))
  }
  if (fromCode) io.stdout(mask((await import('@vvpost/core/docs/diff-sync')).diffSyncText(fromCode)))
  return code
}

const inGit = (dir: string) => existsSync(join(repoRoot(dir), '.git'))

/**
 * vvpost sync --code: só o diff do código desde o último sync concluído (ou --since <ref>). Aplica o mecânico e lista o
 * que sobrou; --dry-run só lista; --check sai com 1 se sobrou algo.
 */
async function codeSync(dir: string, io: Io, values: SyncValues): Promise<number> {
  const { diffSync, diffSyncText } = await import('@vvpost/core/docs/diff-sync')
  if (!inGit(dir)) {
    io.stderr(`vvpost: ${t('o sync pelo diff precisa de um repositório Git acima do workspace')}\n`)
    return 2
  }
  let result
  try {
    result = await diffSync(dir, { apply: !values.check && !values['dry-run'], ...(values.since !== undefined && { base: values.since }) })
  } catch (err) {
    io.stderr(`vvpost: ${(err as Error).message}\n`)
    return 2
  }
  // As linhas das páginas citadas vão para o terminal: um segredo do projeto escrito numa página sai mascarado.
  const mask = await maskerFor(dir)
  if (values.json === '-') io.stdout(`${mask(JSON.stringify(result, null, 2))}\n`)
  else io.stdout(mask(diffSyncText(result)))
  return values.check && result.pending.length ? 1 : 0
}

async function maskerFor(dir: string): Promise<(text: string) => string> {
  const [{ createSecretSanitizer }, { loadWorkspace }] = await Promise.all([import('@vvpost/core/sanitizer'), import('@vvpost/core/connectors/workspace')])
  const sanitizer = createSecretSanitizer()
  try {
    sanitizer.addWorkspace(await loadWorkspace(dir))
  } catch {
    // workspace que não carrega: sem os valores dele, como o resto do sync
  }
  return (text) => sanitizer.text(text)
}

/** vvpost sync --done: a documentação está em dia; a próxima comparação parte do commit de agora. */
async function markDone(dir: string, io: Io): Promise<number> {
  const { markDocsSynced, DOCS_BASE_FILE } = await import('@vvpost/core/docs/diff-sync')
  const head = await markDocsSynced(dir)
  if (!head) {
    io.stderr(`vvpost: ${t('--done precisa de um repositório Git com ao menos um commit')}\n`)
    return 2
  }
  io.stdout(`${t('Sync concluído: a próxima comparação parte de {commit} ({file})', { commit: head.slice(0, 7), file: DOCS_BASE_FILE })}\n`)
  return 0
}

function text(report: SpecSyncReport, apply: boolean, check: boolean): string {
  const lines: string[] = []
  const STATUS_TEXT = statusText()
  const label = { schema: 'schema', breaks: t('quebra'), only: t('só no VVPost') }
  const pad = Math.max(13, ...[...Object.values(STATUS_TEXT), ...Object.values(label)].map((l) => l.length + 1))
  for (const r of report.results) {
    lines.push(`${r.connector} ← ${r.location}${r.version ? ` (${r.version})` : ''}`)
    for (const e of r.errors) lines.push(`  ${t('erro')}  ${e.file}: ${e.message}`)
    for (const e of r.endpoints) {
      const fields = e.fields?.length ? `: ${e.fields.join(', ')}` : ''
      const what =
        e.status === 'removed'
          ? e.applied
            ? ` ${t('(apagado)')}`
            : ` ${t('(fica; --prune apaga)')}`
          : e.status === 'new'
            ? ''
            : e.applied
              ? ` ${t('(a spec ganha)')}`
              : ` ${t('(fica a versão do projeto)')}`
      const deps = e.dependents?.length ? ` · ${t('depende dele: {list}', { list: e.dependents.join(', ') })}` : ''
      lines.push(`  ${STATUS_TEXT[e.status].padEnd(pad)} ${`${e.method} ${e.path}`.padEnd(28)} ${e.key}${fields}${what}${deps}`)
    }
    for (const s of r.schemas) {
      const state = s.status === 'new' ? STATUS_TEXT.new : s.status === 'updated' ? STATUS_TEXT.updated : s.applied ? t('editado aqui; a spec ganha') : t('editado aqui; fica')
      lines.push(`  ${label.schema.padEnd(pad)} ${s.name} (${state})`)
    }
    for (const b of r.breaks) lines.push(`  ${label.breaks.padEnd(pad)} ${b.file}: ${b.message}`)
    if (r.onlyInProject.length) lines.push(`  ${label.only.padEnd(pad)} ${r.onlyInProject.join(', ')} ${t('(o sync não mexe)')}`)
    if (r.errors.length) continue
    if (!r.drift && !r.changes.length) lines.push(`  ${t('Em dia com a spec')}`)
    else if (apply) {
      const saved = t('{n} arquivo gravado', { n: r.changes.length, plural: '{n} arquivos gravados' })
      lines.push(`  ${saved}${r.drift && r.endpoints.some((e) => !e.applied) ? `; ${t('o que ficou acima segue diferente da spec')}` : ''}`)
    }
    else {
      const diffs = r.endpoints.filter((e) => e.status !== 'linked' || e.fields?.length).length + r.schemas.length
      lines.push(
        `  ${
          check
            ? t('Drift: {n} diferença com a spec; vvpost sync aplica', { n: diffs, plural: 'Drift: {n} diferenças com a spec; vvpost sync aplica' })
            : t('Mudaria {n} arquivo; vvpost sync aplica', { n: r.changes.length, plural: 'Mudaria {n} arquivos; vvpost sync aplica' })
        }`
      )
    }
  }
  return `${lines.join('\n')}\n`
}
