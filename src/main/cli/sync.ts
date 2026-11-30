import { resolve } from 'node:path'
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
  const code = !report.ok ? 2 : failed ? 1 : 0
  if (values.json === '-') {
    io.stdout(`${JSON.stringify(report, null, 2)}\n`)
    return code
  }
  for (const e of report.errors) io.stderr(`vvpost: ${e.message}\n`)
  io.stdout(text(report, apply, !!values.check))
  return code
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
