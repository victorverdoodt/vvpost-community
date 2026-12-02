import { execFile } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { htmlReport, markdownReport, newFailures, summarizeReport, testResults, type RunReportMeta } from '@vvpost/core/report'
import { BaselineError, baselineFromFile, compareWith, comparisonText, readRunReport } from './compare'
import { jsonReport, junitReport } from './reporters'
import { summarize, type CliRunResult, type RunSummary } from './run'
import { t } from '../i18n'
import type { Io } from './index'

/** Os arquivos de relatório pedidos (--json, --junit, --html, --markdown); "-" no json é o stdout. */
export interface ReportTargets {
  json?: string
  junit?: string
  html?: string
  markdown?: string
  /** Endereço do HTML publicado (artefato do job): o Markdown aponta para ele. */
  url?: string
}

/**
 * Commit e branch da execução: primeiro o que o CI diz (GitHub Actions, GitLab, Azure DevOps,
 * Jenkins), depois o `git` da pasta. Sem Git, nada; nunca falha a execução por isso.
 */
export async function gitInfo(dir: string, env: NodeJS.ProcessEnv): Promise<RunReportMeta['git'] | undefined> {
  const commit = env['GITHUB_SHA'] ?? env['CI_COMMIT_SHA'] ?? env['BUILD_SOURCEVERSION'] ?? env['GIT_COMMIT']
  const branch = env['GITHUB_HEAD_REF'] || env['GITHUB_REF_NAME'] || env['CI_COMMIT_REF_NAME'] || env['BUILD_SOURCEBRANCHNAME'] || env['GIT_BRANCH']
  const git = (args: string[]) =>
    new Promise<string | undefined>((done) => {
      execFile('git', args, { cwd: dir, timeout: 3000, windowsHide: true }, (err, out) => done(err ? undefined : out.trim() || undefined))
    })
  const c = commit ?? (await git(['rev-parse', 'HEAD']))
  const b = branch ?? (await git(['rev-parse', '--abbrev-ref', 'HEAD']))
  if (!c && !b) return undefined
  return { ...(c && { commit: c }), ...(b && b !== 'HEAD' && { branch: b }) }
}

/** Grava cada formato pedido; o texto passa por `clean` (o Secret Sanitizer) antes do disco. */
export async function writeReports(
  io: Io,
  result: CliRunResult,
  meta: RunReportMeta,
  targets: ReportTargets,
  clean: (text: string) => string = (x) => x,
  summary: RunSummary = summarize(result)
): Promise<void> {
  const write = async (path: string, text: string) => {
    const target = resolve(io.cwd, path)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, clean(text))
  }
  const report = summarizeReport(result)
  if (targets.json === '-') io.stdout(clean(jsonReport(result, summary, meta, report)))
  else if (targets.json !== undefined) await write(targets.json, jsonReport(result, summary, meta, report))
  if (targets.junit !== undefined) await write(targets.junit, junitReport(result, meta))
  if (targets.html !== undefined) await write(targets.html, htmlReport(result, report, meta))
  if (targets.markdown !== undefined) {
    const htmlLink = targets.url ?? (targets.html !== undefined ? basename(targets.html) : undefined)
    await write(targets.markdown, markdownReport(result, report, { ...meta, ...(htmlLink && { htmlLink }) }))
  }
}

/**
 * vvpost report <relatorio.json>: gera HTML, Markdown e JUnit de um JSON já salvo (o artefato de um
 * job antigo), sem rodar nada. O JSON já saiu sanitizado do `vvpost run`.
 */
export async function reportCommand(io: Io, files: string[], targets: ReportTargets, options: { failOnRegression?: boolean; color?: boolean } = {}): Promise<number> {
  if (files[0] === 'compare') return compareReportsCommand(io, files.slice(1), targets, options)
  if (files.length !== 1) {
    io.stderr(`vvpost: ${t('use vvpost report <relatorio.json> --html <arquivo> --markdown <arquivo> --junit <arquivo>')}\n`)
    return 2
  }
  if (targets.json === undefined && targets.junit === undefined && targets.html === undefined && targets.markdown === undefined) {
    io.stderr(`vvpost: ${t('vvpost report: diga o formato com --html, --markdown, --junit ou --json')}\n`)
    return 2
  }
  try {
    const { result, meta } = await readRunReport(io.cwd, files[0]!)
    await writeReports(io, result, meta, targets)
    return 0
  } catch (err) {
    if (!(err instanceof BaselineError)) throw err
    io.stderr(`vvpost: ${err.message}\n`)
    return 2
  }
}

/**
 * vvpost report compare <antes.json> <depois.json>: compara dois relatórios sem rodar nada. A saída de
 * texto (ou --json -) traz as regressões; --html e --markdown geram o relatório de depois com a seção de
 * regressões. --fail-on-regression sai com 1 se algo piorou.
 */
async function compareReportsCommand(io: Io, files: string[], targets: ReportTargets, options: { failOnRegression?: boolean; color?: boolean }): Promise<number> {
  if (files.length !== 2) {
    io.stderr(`vvpost: ${t('use vvpost report compare <antes.json> <depois.json>')}\n`)
    return 2
  }
  try {
    const before = await baselineFromFile(io.cwd, files[0]!)
    const { result, meta } = await readRunReport(io.cwd, files[1]!)
    const comparison = compareWith(before, testResults(summarizeReport(result)))
    if (targets.json !== '-') io.stdout(comparisonText(comparison, { color: !!options.color }).replace(/^\n/, ''))
    await writeReports(io, result, { ...meta, comparison }, targets)
    return options.failOnRegression && newFailures(comparison).length ? 1 : 0
  } catch (err) {
    if (!(err instanceof BaselineError)) throw err
    io.stderr(`vvpost: ${err.message}\n`)
    return 2
  }
}

/** O filtro efetivo da execução, como se lê na linha de comando (perfil e opções já somados). */
export function describeFilter(values: { tag?: string[]; 'exclude-tag'?: string[]; skip?: string[]; filter?: string }): string | undefined {
  const parts = [
    ...(values.tag ?? []).map((x) => `--tag ${x}`),
    ...(values['exclude-tag'] ?? []).map((x) => `--exclude-tag ${x}`),
    ...(values.skip ?? []).map((x) => `--skip ${x}`),
    ...(values.filter?.trim() ? [`--filter "${values.filter.trim()}"`] : [])
  ]
  return parts.length ? parts.join(' ') : undefined
}
