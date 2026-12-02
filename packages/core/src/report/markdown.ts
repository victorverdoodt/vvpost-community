import { locale, t } from '../i18n'
import type { ComparisonEntry } from './compare'
import { formatDuration, showValue, type ReportSummary, type RunReportInput, type RunReportMeta } from './summary'

/** O limite do $GITHUB_STEP_SUMMARY é 1 MiB e o do comentário de PR, 65.536 caracteres: fica abaixo dos dois. */
export const MARKDOWN_LIMIT = 64 * 1024
const MAX_FAILURES = 20

const ms = (n: number) => formatDuration(n, locale() === 'en' ? '.' : ',')
const envName = (id: string) => id || t('sem ambiente')

/** Texto numa célula de tabela ou numa linha: sem quebra, sem pipe, sem HTML que o GitHub renderize. */
function cell(text: string, max = 300): string {
  const one = text.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return one.length > max ? `${one.slice(0, max - 1)}…` : one
}

/** Código inline com quantos crases precisar. */
function code(text: string, max = 300): string {
  // Dentro do código o GitHub não interpreta HTML nem Markdown: só a quebra de linha sai.
  const one = text.replace(/\r?\n/g, ' ')
  const value = one.length > max ? `${one.slice(0, max - 1)}…` : one
  const ticks = '`'.repeat((value.match(/`+/g) ?? []).reduce((n, x) => Math.max(n, x.length), 0) + 1)
  return `${ticks}${value.startsWith('`') || value.endsWith('`') ? ` ${value} ` : value}${ticks}`
}

/** O resumo curto para o job do CI e o comentário do PR: totais por ambiente, as 20 primeiras falhas e o link do HTML. */
export function markdownReport(input: RunReportInput, summary: ReportSummary, meta: RunReportMeta = {}): string {
  const icon = { passed: '✅', failed: '❌', error: '⚠️', canceled: '⏹️' }[summary.outcome]
  const verdict = { passed: t('PASSOU'), failed: t('FALHOU'), error: t('ERRO DE CONFIGURAÇÃO'), canceled: t('INTERROMPIDO') }[summary.outcome]
  const s = summary.totals
  const out: string[] = [`## ${icon} ${cell(meta.title ?? t('Relatório de execução'))}: ${verdict}`, '']
  const facts = [
    t('{passed} de {total} testes passaram', { passed: s.passed, total: s.tests - s.excluded }),
    t('{passed} de {total} asserções', { passed: summary.assertions.passed, total: summary.assertions.passed + summary.assertions.failed }),
    `${ms(summary.durations.totalMs)} (p50 ${ms(summary.durations.p50Ms)}, p95 ${ms(summary.durations.p95Ms)})`,
    s.excluded ? t('{n} excluído pelo filtro', { n: s.excluded, plural: '{n} excluídos pelo filtro' }) : '',
    meta.profile ? t('perfil {name}', { name: code(meta.profile.id) }) : '',
    meta.git?.commit ? t('commit {commit}', { commit: code(meta.git.commit.slice(0, 12)) }) : ''
  ].filter(Boolean)
  out.push(facts.join(' · '), '')
  if (meta.htmlLink) out.push(`[${t('Relatório completo (HTML)')}](${meta.htmlLink.replace(/[()\s]/g, encodeURIComponent)})`, '')

  out.push(
    `| ${t('Ambiente')} | ${t('Cenários')} | ${t('Fluxos')} | ${t('Asserções')} | ${t('Duração')} | p95 |`,
    '| --- | ---: | ---: | ---: | ---: | ---: |'
  )
  for (const e of summary.environments) {
    const sc = e.scenarios.passed + e.scenarios.failed + e.scenarios.error
    const fl = e.flows.success + e.flows.failed + e.flows.skipped
    const bad = (n: number) => (n ? ` ❌ ${n}` : '')
    out.push(
      `| ${cell(envName(e.environmentId))} | ${e.scenarios.passed}/${sc}${bad(e.scenarios.failed + e.scenarios.error)} | ${e.flows.success}/${fl}${bad(e.flows.failed + e.flows.skipped)} | ${e.assertions.passed}/${e.assertions.passed + e.assertions.failed} | ${ms(e.durationMs)} | ${ms(e.p95Ms)} |`
    )
  }
  out.push('')

  const c = meta.comparison
  if (c) {
    const ref = [c.baseline.label, c.baseline.git?.commit && t('commit {commit}', { commit: code(c.baseline.git.commit.slice(0, 12)) })].filter(Boolean).join(' · ')
    const counts = [
      t('{n} regressão', { n: c.regressions.length, plural: '{n} regressões' }),
      t('{n} corrigido', { n: c.fixed.length, plural: '{n} corrigidos' }),
      t('{n} mais lento', { n: c.slower.length, plural: '{n} mais lentos' }),
      ...(c.flaky.length ? [t('{n} instável', { n: c.flaky.length, plural: '{n} instáveis' })] : []),
      ...(c.added.length ? [t('{n} novo', { n: c.added.length, plural: '{n} novos' })] : []),
      ...(c.removed.length ? [t('{n} removido', { n: c.removed.length, plural: '{n} removidos' })] : [])
    ]
    out.push(`### ${c.regressions.length ? '🔻' : '✅'} ${t('Comparação com a referência')}`, '', `${ref ? `${cell(ref)}: ` : ''}${counts.join(' · ')}`, '')
    const list = (title: string, entries: ComparisonEntry[], line: (e: ComparisonEntry) => string) => {
      if (!entries.length) return
      out.push(`**${title}**`, '')
      for (const e of entries.slice(0, MAX_FAILURES)) out.push(`- ${code(e.label)} ${t('em')} ${cell(envName(e.environmentId))}${line(e)}`)
      if (entries.length > MAX_FAILURES) out.push(`- ${t('… e mais {n}', { n: entries.length - MAX_FAILURES })}`)
      out.push('')
    }
    list(t('Regressões'), c.regressions, (e) => (e.reason ? ` · ${code(e.reason, 60)}${e.message ? `: ${cell(e.message)}` : ''}` : ''))
    list(t('Corrigidos'), c.fixed, () => '')
    list(t('Instáveis'), c.flaky, (e) => ` · ${t('alternou {n} vezes nas últimas execuções', { n: e.flips ?? 0 })}`)
    list(t('Ficaram mais lentos'), c.slower, (e) => ` · ${ms(e.beforeMs ?? 0)} → ${ms(e.afterMs ?? 0)}`)
  }
  if (summary.configErrors.length) {
    out.push(`### ${t('Erros de configuração')}`, '', ...summary.configErrors.slice(0, MAX_FAILURES).map((e) => `- ${cell(e)}`), '')
  }
  const failures = summary.failureGroups.flatMap((g) => g.failures)
  if (failures.length) {
    out.push(`### ${t('Falhas')} (${failures.length})`, '')
    for (const f of failures.slice(0, MAX_FAILURES)) {
      out.push(`- ${f.outcome === 'error' ? '⚠️' : '❌'} ${code(f.label)} ${t('em')} ${cell(envName(f.environmentId))} · ${code(f.reason, 60)}: ${cell(f.message)}`)
      for (const a of f.assertions.slice(0, 5)) {
        out.push(`  - ${code(`${a.target} ${a.operator}`.trim(), 120)}: ${t('esperado')} ${code(showValue(a.expected), 120)}, ${t('recebido')} ${code(showValue(a.actual), 120)}`)
      }
    }
    if (failures.length > MAX_FAILURES) out.push('', t('… e mais {n} falhas no relatório completo.', { n: failures.length - MAX_FAILURES }))
    out.push('')
  }
  const text = `${out.join('\n')}\n`
  const bytes = (x: string) => new TextEncoder().encode(x).length
  if (bytes(text) <= MARKDOWN_LIMIT) return text
  // Corta em linha inteira, para não quebrar uma tabela ou um código no meio.
  const note = `\n${t('(cortado em 64 KB; veja o relatório completo)')}\n`
  const lines = text.split('\n')
  let size = bytes(note)
  let keep = 0
  while (keep < lines.length && size + bytes(lines[keep]!) + 1 <= MARKDOWN_LIMIT) size += bytes(lines[keep++]!) + 1
  return `${lines.slice(0, keep).join('\n')}\n${note}`
}
