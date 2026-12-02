import { readFile } from 'node:fs/promises'
import { basename, resolve } from 'node:path'
import {
  comparisonCounts,
  formatDuration,
  newFailures,
  summarizeReport,
  testResults,
  type BaselineInfo,
  type ComparisonEntry,
  type ReportComparison,
  type RunReportMeta,
  type TestResultRow
} from '@vvpost/core/report'
import type { CliRunResult } from './run'
import type { HistoryBaseline } from '../history/baseline'
import { locale, t } from '../i18n'

/**
 * Histórico comparado no CLI (etapa 3 do plano de perfis, histórico e relatórios): `--baseline` compara
 * a execução com um relatório JSON salvo (o artefato do job anterior, sem banco) ou com a última execução
 * do mesmo perfil no Histórico (`last`); `vvpost report compare` compara dois relatórios sem rodar nada.
 */

export class BaselineError extends Error {}

/** Um relatório JSON do `vvpost run` (version 1) lido do disco, como o `vvpost report` aceita. */
export async function readRunReport(cwd: string, file: string): Promise<{ result: CliRunResult; meta: RunReportMeta }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(await readFile(resolve(cwd, file), 'utf8'))
  } catch (err) {
    throw new BaselineError(t('não deu para ler {file}: {message}', { file, message: (err as Error).message }))
  }
  const data = parsed as Partial<CliRunResult> & { version?: unknown; meta?: RunReportMeta }
  if (data.version !== 1 || !Array.isArray(data.scenarios) || !Array.isArray(data.flows) || typeof data.startedAt !== 'number') {
    throw new BaselineError(t('{file} não é um relatório JSON do vvpost run (version 1)', { file }))
  }
  const { comparison: _old, ...meta } = data.meta ?? {}
  return {
    result: {
      workspace: data.workspace ?? '',
      startedAt: data.startedAt,
      durationMs: data.durationMs ?? 0,
      environments: data.environments ?? [],
      scenarios: data.scenarios,
      flows: data.flows,
      issues: data.issues ?? [],
      ...(data.excluded && { excluded: data.excluded }),
      canceled: data.canceled ?? false
    },
    meta
  }
}

/** A referência de um arquivo JSON: os resultados por teste e de onde vieram. */
export async function baselineFromFile(cwd: string, file: string): Promise<{ rows: TestResultRow[]; info: BaselineInfo }> {
  const { result, meta } = await readRunReport(cwd, file)
  return {
    rows: testResults(summarizeReport(result)),
    info: {
      label: basename(file),
      startedAt: result.startedAt,
      ...(meta.git && { git: meta.git }),
      ...(meta.profile && { profileId: meta.profile.id })
    }
  }
}

/** A referência `last`: a última execução da mesma seleção no Histórico, e a linha do tempo para os instáveis. */
export async function baselineFromHistory(path: string, selection: string): Promise<HistoryBaseline | null> {
  const [{ openHistoryStore }, { historyBaseline }] = await Promise.all([import('../history/store'), import('../history/baseline')])
  const store = await openHistoryStore(path)
  try {
    return await historyBaseline(store, selection)
  } finally {
    await store.close()
  }
}

export { compareWithBaseline as compareWith } from '@vvpost/core/report'

/**
 * O código de saída com `--fail-on-regression`: 1 só se algo piorou (regressão ou teste novo falhando);
 * falha que já existia na referência não conta. Erro de configuração e interrupção ficam como estão.
 */
export function regressionExitCode(code: number, c: ReportComparison): number {
  if (code !== 1) return code
  return newFailures(c).length ? 1 : 0
}

const ms = (n: number) => formatDuration(n, locale() === 'en' ? '.' : ',')
const env = (e: ComparisonEntry) => (e.environmentId ? ` [${e.environmentId}]` : '')

/** A comparação no terminal: os números e as regressões, corrigidos, instáveis e mais lentos, até 20 de cada. */
export function comparisonText(c: ReportComparison, options: { color?: boolean } = {}): string {
  const paint = (code: number, text: string) => (options.color ? `\x1b[${code}m${text}\x1b[0m` : text)
  const n = comparisonCounts(c)
  const ref = [c.baseline.label, c.baseline.git?.commit && t('commit {commit}', { commit: c.baseline.git.commit.slice(0, 12) })].filter(Boolean).join(', ')
  const out = [
    '',
    t('Comparado com {ref}: {regressions} regressões, {fixed} corrigidos, {slower} mais lentos, {flaky} instáveis, {added} novos, {removed} removidos', {
      ref: ref || t('a referência'),
      ...n
    })
  ]
  const section = (title: string, code: number, list: ComparisonEntry[], line: (e: ComparisonEntry) => string) => {
    if (!list.length) return
    out.push(paint(code, `${title}:`))
    for (const e of list.slice(0, 20)) out.push(`  ${e.label}${env(e)}${line(e)}`)
    if (list.length > 20) out.push(`  ${t('… e mais {n}', { n: list.length - 20 })}`)
  }
  section(t('Regressões'), 31, c.regressions, (e) => (e.reason ? ` · ${e.reason}${e.message ? `: ${e.message.slice(0, 200)}` : ''}` : ''))
  section(t('Corrigidos'), 32, c.fixed, () => '')
  section(t('Instáveis'), 33, c.flaky, (e) => ` · ${t('alternou {n} vezes nas últimas execuções', { n: e.flips ?? 0 })}`)
  section(t('Mais lentos'), 33, c.slower, (e) => ` · ${ms(e.beforeMs ?? 0)} → ${ms(e.afterMs ?? 0)}`)
  return `${out.join('\n')}\n`
}

