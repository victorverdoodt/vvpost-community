import type { FlowNodeResult, FlowRunReport, HintMatch, ScenarioResult } from '@shared/ipc'
import type { CliRunResult, RunSummary } from './run'
import { locale, t } from '../i18n'

/** Versão do formato do relatório JSON (`--json`). Muda só com quebra de compatibilidade. */
export const JSON_REPORT_VERSION = 1

export function jsonReport(result: CliRunResult, summary: RunSummary): string {
  return `${JSON.stringify({ version: JSON_REPORT_VERSION, ...summary, ...result }, null, 2)}\n`
}

// --- JUnit XML (o formato que GitHub Actions, GitLab, Azure DevOps e Jenkins leem) ---

/** Tira os caracteres que o XML 1.0 não aceita e escapa o resto. */
export function xml(text: string): string {
  return text
    .replace(/[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

const seconds = (ms: number) => (ms / 1000).toFixed(3)
const envLabel = (id: string) => (id ? ` [${id}]` : '')
const iterationLabel = (n: number | undefined) => (n === undefined ? '' : ` #${n}`)

interface Case {
  classname: string
  name: string
  timeMs: number
  failure?: { message: string; detail: string }
  error?: { message: string; detail: string }
  skipped?: string
  output?: string
}

interface Suite {
  name: string
  timeMs: number
  timestamp: number
  cases: Case[]
}

function scenarioCase(connectorId: string, r: ScenarioResult): Case {
  const base: Case = {
    classname: `${connectorId}.${r.endpointId}`,
    name: `${r.scenarioId}${envLabel(r.environmentId)}${iterationLabel(r.iteration)}`,
    timeMs: r.durationMs
  }
  const request = `${r.request.method} ${r.request.url}${r.status !== undefined ? ` → ${r.status}` : ''}`
  if (r.outcome === 'error') {
    const message = r.error ? `${r.error.code}: ${r.error.message}` : t('erro')
    return { ...base, error: { message, detail: `${request}\n${message}` } }
  }
  if (r.outcome === 'failed') {
    const failed = r.assertions.filter((a) => !a.passed)
    const lines = failed.map((a) => `${a.target} ${a.operator}: ${a.message}`)
    return {
      ...base,
      failure: { message: lines[0] ?? t('asserção falhou'), detail: [request, ...lines].join('\n') },
      ...(r.bodyPreview && { output: r.bodyPreview })
    }
  }
  return base
}

/** Dica viva: o título e a seção da documentação, para abrir no editor. */
const hintLine = (h: HintMatch) => t('dica: {title} ({doc})', { title: h.title, doc: h.doc })

/** flow.<id>, ou flow.<id>.<caso> na execução de um caso do fluxo. */
const flowLabel = (report: FlowRunReport) => `flow.${report.flowId}${report.case ? `.${report.case.id}` : ''}`

function nodeCase(label: string, environmentId: string, n: FlowNodeResult, expectedError?: string): Case {
  const base: Case = { classname: `${label}${envLabel(environmentId)}`, name: n.name, timeMs: n.durationMs }
  const output = n.logs || undefined
  if (n.status === 'skipped') return { ...base, skipped: n.reason ?? t('pulado') }
  if (n.status === 'error' && n.name !== expectedError) {
    const message = n.error ? `${n.error.code}: ${n.error.message}` : t('erro')
    const request = n.request ? `${n.request.method} ${n.request.url}\n` : ''
    return { ...base, failure: { message, detail: `${request}${message}` }, ...(output && { output }) }
  }
  return { ...base, ...(output && { output }) }
}

function suites(result: CliRunResult): Suite[] {
  const out: Suite[] = []
  for (const report of result.scenarios) {
    const cases = report.results.map((r) => scenarioCase(report.connectorId, r))
    if (report.error !== undefined) {
      cases.push({ classname: report.connectorId, name: t('configuração'), timeMs: 0, error: { message: report.error, detail: report.error } })
    }
    out.push({ name: `scenarios.${report.connectorId}`, timeMs: report.durationMs, timestamp: report.startedAt, cases })
  }
  for (const { report, environmentId } of result.flows) {
    const label = flowLabel(report)
    const cases = report.results.map((n) => nodeCase(label, environmentId, n, report.case?.expectedError))
    if (report.skipped) cases.push({ classname: `${label}${envLabel(environmentId)}`, name: 'dependsOn', timeMs: 0, skipped: `${report.skipped.code}: ${report.skipped.message}` })
    if (report.case?.failures.length) {
      const message = report.case.failures.join('\n')
      cases.push({ classname: `${label}${envLabel(environmentId)}`, name: t('caso {name}', { name: report.case.name }), timeMs: 0, failure: { message: report.case.failures[0]!, detail: message } })
    }
    if (report.error !== undefined) {
      cases.push({
        classname: `${label}${envLabel(environmentId)}`,
        name: t('configuração'),
        timeMs: 0,
        error: { message: report.error, detail: report.error }
      })
    }
    out.push({ name: `${label}${envLabel(environmentId)}`, timeMs: report.durationMs, timestamp: report.startedAt, cases })
  }
  // Tirados pelo filtro (--exclude-tag, --skip, ou dependência de um tirado): skipped, para o CI mostrar que não rodaram.
  if (result.excluded?.length) {
    out.push({
      name: 'excluded',
      timeMs: 0,
      timestamp: result.startedAt,
      cases: result.excluded.map((e) => ({
        classname: e.kind === 'scenario' ? `${e.connector}.${e.id.slice(0, e.id.indexOf('/'))}` : `flow.${e.id.replace('#', '.')}`,
        name: e.kind === 'scenario' ? e.id.slice(e.id.indexOf('/') + 1) : e.id,
        timeMs: 0,
        skipped: e.reason
      }))
    })
  }
  return out
}

export function junitReport(result: CliRunResult): string {
  const all = suites(result)
  const count = (s: Suite[], pick: (c: Case) => unknown) => s.reduce((n, x) => n + x.cases.filter(pick).length, 0)
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuites name="vvpost" tests="${count(all, () => true)}" failures="${count(all, (c) => c.failure)}" errors="${count(all, (c) => c.error)}" skipped="${count(all, (c) => c.skipped)}" time="${seconds(result.durationMs)}">`
  ]
  for (const suite of all) {
    const attrs = [
      `name="${xml(suite.name)}"`,
      `tests="${suite.cases.length}"`,
      `failures="${suite.cases.filter((c) => c.failure).length}"`,
      `errors="${suite.cases.filter((c) => c.error).length}"`,
      `skipped="${suite.cases.filter((c) => c.skipped).length}"`,
      `time="${seconds(suite.timeMs)}"`,
      `timestamp="${new Date(suite.timestamp).toISOString().slice(0, 19)}"`
    ]
    lines.push(`  <testsuite ${attrs.join(' ')}>`)
    for (const c of suite.cases) {
      const open = `    <testcase classname="${xml(c.classname)}" name="${xml(c.name)}" time="${seconds(c.timeMs)}"`
      const body: string[] = []
      if (c.failure) body.push(`      <failure message="${xml(c.failure.message)}">${xml(c.failure.detail)}</failure>`)
      if (c.error) body.push(`      <error message="${xml(c.error.message)}">${xml(c.error.detail)}</error>`)
      if (c.skipped) body.push(`      <skipped message="${xml(c.skipped)}"/>`)
      if (c.output) body.push(`      <system-out>${xml(c.output)}</system-out>`)
      lines.push(body.length ? `${open}>\n${body.join('\n')}\n    </testcase>` : `${open}/>`)
    }
    lines.push('  </testsuite>')
  }
  lines.push('</testsuites>', '')
  return lines.join('\n')
}

// --- Saída para o terminal ---

export interface PrettyOptions {
  color: boolean
  /** Só falhas e o resumo. */
  quiet: boolean
}

const ms = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', locale() === 'en' ? '.' : ',')} s` : `${Math.round(n)} ms`)

export function prettyReport(result: CliRunResult, summary: RunSummary, options: PrettyOptions): string {
  const paint = (code: string) => (text: string) => (options.color ? `\x1b[${code}m${text}\x1b[0m` : text)
  const green = paint('32')
  const red = paint('31')
  const yellow = paint('33')
  const dim = paint('2')
  const bold = paint('1')
  const out: string[] = []

  for (const issue of result.issues) out.push(yellow(t('aviso: {file}: {message} (ignorado)', { file: issue.file, message: issue.message })))
  // Requisições a https sem verificar o certificado do servidor (tls.insecure, insecureTls, --insecure).
  const insecure =
    result.scenarios.reduce((n, r) => n + r.results.filter((x) => x.insecureTls).length, 0) +
    result.flows.reduce((n, f) => n + f.report.results.filter((x) => x.insecureTls).length, 0)
  if (insecure) out.push(yellow(t('aviso: {n} requisição sem verificar o certificado TLS do servidor (tls.insecure, insecureTls ou --insecure)', { n: insecure, plural: 'aviso: {n} requisições sem verificar o certificado TLS do servidor (tls.insecure, insecureTls ou --insecure)' })))
  if (result.issues.length || insecure) out.push('')

  for (const report of result.scenarios) {
    const { passed, failed, error } = report.totals
    const iterations = report.data
      ? report.data.name
        ? t('{n} iterações de {file}', { n: report.data.iterations, file: report.data.name })
        : t('{n} iterações', { n: report.data.iterations })
      : ''
    const data = iterations ? `, ${iterations}` : ''
    out.push(bold(t('Cenários · {id}', { id: report.connectorId })) + dim(` (${passed + failed + error}${data}, ${ms(report.durationMs)})`))
    if (report.error !== undefined) out.push(`  ${red('✗')} ${red(report.error)}`)
    for (const r of report.results) {
      if (options.quiet && r.outcome === 'passed') continue
      const mark = r.outcome === 'passed' ? green('✓') : r.outcome === 'failed' ? red('✗') : red('!')
      const env = r.environmentId ? `${dim(r.environmentId)} ` : ''
      const status = r.status !== undefined ? ` ${r.status}` : ''
      const iteration = r.iteration !== undefined ? `${dim(`#${r.iteration}`)} ` : ''
      out.push(`  ${mark} ${iteration}${env}${r.endpointId}/${r.scenarioId}${dim(`${status} · ${ms(r.durationMs)}`)}`)
      // A URL como foi montada: mostra a codificação dos pathParams (um %E0 que virou %25E0, por exemplo).
      if (r.outcome !== 'passed' && r.request?.url) out.push(`      ${dim(`${r.request.method} ${r.request.url}`)}`)
      if (r.error) out.push(`      ${red(`${r.error.code}: ${r.error.message}`)}`)
      for (const a of r.assertions) if (!a.passed) out.push(`      ${red(`${a.target} ${a.operator}: ${a.message}`)}`)
      for (const h of r.hints ?? []) out.push(`      ${hintLine(h)}`)
    }
    out.push('')
  }

  for (const { report, environmentId, file } of result.flows) {
    const mark = report.outcome === 'success' ? green('✓') : report.skipped ? dim('-') : red('✗')
    const env = environmentId ? ` [${environmentId}]` : ''
    const caseName = report.case ? ` · ${t('caso {name}', { name: report.case.name })}` : ''
    const nodes = t('{n} nó', { n: report.results.length, plural: '{n} nós' })
    out.push(`${bold(`${t('Fluxo · {id}', { id: report.flowId || file })}${caseName}${env}`)} ${mark}${dim(` (${nodes}, ${ms(report.durationMs)})`)}`)
    if (report.error !== undefined) out.push(`  ${red(report.error)}`)
    if (report.skipped) out.push(`  ${dim(`${report.skipped.code}: ${report.skipped.message}`)}`)
    const expected = report.case?.expectedError
    for (const n of report.results) {
      const unexpected = n.status === 'error' && n.name !== expected
      if (options.quiet && !unexpected) continue
      const nodeMark = n.status === 'success' ? green('✓') : n.status === 'skipped' ? dim('-') : unexpected ? red('✗') : dim('✓')
      const detail = n.status === 'skipped' ? ` · ${n.reason ?? t('pulado')}` : ` · ${ms(n.durationMs)}${unexpected || n.status !== 'error' ? '' : ` · ${t('erro esperado')}`}`
      const python = n.python ? ` · Python ${n.python}` : ''
      out.push(`  ${nodeMark} ${n.name}${dim(detail + python)}`)
      if (n.status === 'error' && n.request) out.push(`      ${dim(`${n.request.method} ${n.request.url}`)}`)
      if (n.error) out.push(`      ${(unexpected ? red : dim)(`${n.error.code}: ${n.error.message}`)}`)
      for (const h of n.hints ?? []) out.push(`      ${hintLine(h)}`)
    }
    for (const f of report.case?.failures ?? []) out.push(`  ${red('✗')} ${red(f)}`)
    out.push('')
  }

  if (result.excluded?.length && !options.quiet) {
    out.push(bold(t('Excluídos pelo filtro')) + dim(` (${result.excluded.length})`))
    for (const e of result.excluded) out.push(`  ${dim('-')} ${e.kind === 'scenario' ? `${e.connector}/${e.id}` : e.id}${dim(` · ${e.reason}`)}`)
    out.push('')
  }

  const parts: string[] = []
  const s = summary.scenarios
  if (result.scenarios.length) {
    parts.push(
      [
        t('{n} cenário passou', { n: s.passed, plural: '{n} cenários passaram' }),
        s.failed && red(t('{n} falhou', { n: s.failed, plural: '{n} falharam' })),
        s.error && red(t('{n} com erro', { n: s.error }))
      ]
        .filter(Boolean)
        .join(', ')
    )
  }
  if (result.flows.length) {
    parts.push(
      [
        t('{n} fluxo ok', { n: summary.flows.success, plural: '{n} fluxos ok' }),
        summary.flows.failed && red(t('{n} falhou', { n: summary.flows.failed, plural: '{n} falharam' })),
        summary.flows.skipped && t('{n} pulado por dependência', { n: summary.flows.skipped, plural: '{n} pulados por dependência' })
      ]
        .filter(Boolean)
        .join(', ')
    )
  }
  const verdict = {
    passed: green(t('PASSOU')),
    failed: red(t('FALHOU')),
    error: red(t('ERRO DE CONFIGURAÇÃO')),
    canceled: yellow(t('INTERROMPIDO'))
  }[summary.outcome]
  if (result.excluded?.length) parts.push(dim(t('{n} excluído pelo filtro', { n: result.excluded.length, plural: '{n} excluídos pelo filtro' })))
  out.push(`${bold(verdict)} · ${parts.join(' · ')} · ${ms(result.durationMs)}`)
  return `${out.join('\n')}\n`
}
