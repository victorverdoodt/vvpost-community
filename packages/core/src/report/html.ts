import { locale, t } from '../i18n'
import type { ComparisonEntry, ReportComparison } from './compare'
import { formatDuration, showValue, type ReportFailure, type ReportOutcome, type ReportSummary, type RunReportInput, type RunReportMeta } from './summary'

/** Escapa o que vai no HTML (texto e atributos): tudo que veio da resposta passa por aqui. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

const h = escapeHtml
const ms = (n: number) => formatDuration(n, locale() === 'en' ? '.' : ',')
const envName = (id: string) => id || t('sem ambiente')

// Tema claro e escuro pelo sistema; nada de fora (fonte, script, imagem): o arquivo abre offline e no anexo do e-mail.
// i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1d2330;--muted:#5b6475;--line:#dde1e8;--soft:#f4f6f9;--ok:#1a7f37;--bad:#c62828;--warn:#9a6700;--code:#f0f2f5}
@media (prefers-color-scheme:dark){:root{--bg:#14171d;--fg:#e6e9ef;--muted:#9aa3b2;--line:#2c323d;--soft:#1b1f27;--ok:#4ac26b;--bad:#ff6b6b;--warn:#d4a72c;--code:#20252e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 8px}
.meta{color:var(--muted);font-size:13px}.meta span+span::before{content:" · "}
.verdict{display:inline-block;font-weight:700;padding:2px 10px;border-radius:999px;color:#fff;margin-right:8px}.v-passed{background:var(--ok)}.v-failed,.v-error{background:var(--bad)}.v-canceled{background:var(--warn)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:16px}.card{background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:10px 12px}.card b{display:block;font-size:20px}.card small{color:var(--muted)}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}td.n{text-align:right;font-variant-numeric:tabular-nums}
.o-passed{color:var(--ok)}.o-failed,.o-error,.o-skipped{color:var(--bad)}.o-excluded{color:var(--muted)}
details{border:1px solid var(--line);border-radius:8px;margin:6px 0;background:var(--soft)}summary{cursor:pointer;padding:8px 12px}details>div{padding:0 12px 12px}
code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}pre{background:var(--code);padding:8px;border-radius:6px;white-space:pre-wrap;word-break:break-word;max-height:320px;overflow:auto}
.reason{font-family:ui-monospace,monospace;font-size:12px;color:var(--muted)}
.tag{display:inline-block;font-size:11px;font-weight:600;padding:0 6px;border-radius:999px;border:1px solid currentColor;margin-left:4px}.t-reg{color:var(--bad)}.t-fix{color:var(--ok)}.t-warn{color:var(--warn)}
@media print{details{break-inside:avoid}}
`

const MARK: Record<ReportOutcome, string> = { passed: '✓', failed: '✗', error: '!', excluded: '–', skipped: '↷' }

function outcomeText(o: ReportOutcome): string {
  return { passed: t('passou'), failed: t('falhou'), error: t('erro'), excluded: t('excluído'), skipped: t('pulado') }[o]
}

function verdictText(o: ReportSummary['outcome']): string {
  return { passed: t('PASSOU'), failed: t('FALHOU'), error: t('ERRO DE CONFIGURAÇÃO'), canceled: t('INTERROMPIDO') }[o]
}

function metaLine(input: RunReportInput, meta: RunReportMeta): string {
  const parts = [
    new Date(input.startedAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    meta.profile && t('perfil {name}', { name: meta.profile.name ? `${meta.profile.name} (${meta.profile.id})` : meta.profile.id }),
    meta.filter && t('filtro {filter}', { filter: meta.filter }),
    meta.git?.branch && t('branch {branch}', { branch: meta.git.branch }),
    meta.git?.commit && t('commit {commit}', { commit: meta.git.commit.slice(0, 12) }),
    meta.version && `VVPost ${meta.version}`
  ].filter((x): x is string => !!x)
  return parts.map((p) => `<span>${h(p)}</span>`).join('')
}

function failureBlock(f: ReportFailure, open: boolean): string {
  const rows = f.assertions
    .map((a) => `<tr><td><code>${h(a.target)}</code></td><td>${h(a.operator)}</td><td><code>${h(showValue(a.expected))}</code></td><td><code>${h(showValue(a.actual))}</code></td><td>${h(a.message)}</td></tr>`)
    .join('')
  const table = rows
    ? `<div class="scroll"><table><thead><tr><th>${h(t('alvo'))}</th><th>${h(t('operador'))}</th><th>${h(t('esperado'))}</th><th>${h(t('recebido'))}</th><th>${h(t('mensagem'))}</th></tr></thead><tbody>${rows}</tbody></table></div>`
    : ''
  // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
  return `<details${open ? ' open' : ''}><summary><span class="o-${f.outcome}">${MARK[f.outcome]}</span> <b>${h(f.label)}</b> <span class="meta">${h(envName(f.environmentId))} · ${h(ms(f.durationMs))}</span></summary><div>
${f.request ? `<p><code>${h(f.request)}</code></p>` : ''}<p>${h(f.message)}</p>${table}${f.bodyPreview ? `<p class="meta">${h(t('Começo do corpo da resposta'))}</p><pre>${h(f.bodyPreview)}</pre>` : ''}</div></details>`
}

function entryRow(e: ComparisonEntry, detail: string): string {
  // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
  return `<tr><td><code>${h(e.label)}</code></td><td>${h(envName(e.environmentId))}</td><td>${detail}</td></tr>`
}

const change = (e: ComparisonEntry) =>
  `<span class="o-${e.before ?? 'excluded'}">${h(e.before ? outcomeText(e.before) : '—')}</span> → <span class="o-${e.after ?? 'excluded'}">${h(e.after ? outcomeText(e.after) : '—')}</span>`

/** A seção de regressões: o que piorou primeiro, depois o que melhorou e o resto. */
function comparisonSection(c: ReportComparison): string {
  const b = c.baseline
  const ref = [
    b.label,
    b.startedAt !== undefined && new Date(b.startedAt).toISOString().replace('T', ' ').slice(0, 19) + ' UTC',
    b.git?.commit && t('commit {commit}', { commit: b.git.commit.slice(0, 12) })
  ].filter((x): x is string => !!x)
  const table = (title: string, cls: string, list: ComparisonEntry[], detail: (e: ComparisonEntry) => string) =>
    list.length
      ? `<h3><span class="tag ${cls}">${h(title)}</span> ${list.length}</h3><div class="scroll"><table><thead><tr><th>${h(t('Teste'))}</th><th>${h(t('Ambiente'))}</th><th>${h(t('Detalhe'))}</th></tr></thead><tbody>${list.map((e) => entryRow(e, detail(e))).join('')}</tbody></table></div>`
      : ''
  const why = (e: ComparisonEntry) => `${change(e)}${e.reason ? ` <span class="reason">${h(e.reason)}</span>` : ''}${e.message ? `<br><small>${h(e.message)}</small>` : ''}`
  const counts = [
    [t('Regressões'), c.regressions.length],
    [t('Corrigidos'), c.fixed.length],
    [t('Instáveis'), c.flaky.length],
    [t('Ficaram mais lentos'), c.slower.length],
    [t('Novos'), c.added.length],
    [t('Removidos'), c.removed.length],
    [t('Continuam falhando'), c.stillFailing.length]
  ] as const
  // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
  return `<h2>${h(t('Comparação com a referência'))}</h2>
<p class="meta">${ref.map((x) => `<span>${h(x)}</span>`).join('') || h(t('execução anterior'))}</p>
<div class="cards">${counts.map(([k, v]) => `<div class="card"><small>${h(k)}</small><b>${v}</b></div>`).join('')}</div>
${c.regressions.length ? '' : `<p class="o-passed">${h(t('Nenhuma regressão.'))}</p>`}
${table(t('Regressões'), 't-reg', c.regressions, why)}
${table(t('Corrigidos'), 't-fix', c.fixed, change)}
${table(t('Instáveis'), 't-warn', c.flaky, (e) => h(t('alternou {n} vezes nas últimas execuções', { n: e.flips ?? 0 })))}
${table(t('Ficaram mais lentos'), 't-warn', c.slower, (e) => `${h(ms(e.beforeMs ?? 0))} → <b>${h(ms(e.afterMs ?? 0))}</b>`)}
${table(t('Novos'), '', c.added, (e) => `<span class="o-${e.after}">${h(outcomeText(e.after!))}</span>`)}
${table(t('Removidos'), '', c.removed, (e) => `<span class="o-${e.before}">${h(outcomeText(e.before!))}</span>`)}
${table(t('Continuam falhando'), 't-reg', c.stillFailing, why)}`
}

/** O relatório em HTML: um arquivo só, sem script nem recurso de fora, para ler e mandar para alguém. `expand` abre as falhas (para o PDF). */
export function htmlReport(input: RunReportInput, summary: ReportSummary, meta: RunReportMeta = {}, options: { expand?: boolean } = {}): string {
  const title = meta.title ?? t('Relatório de execução')
  const envs = summary.environments
  const s = summary.totals
  const cards = [
    [t('Testes'), `${s.passed}/${s.tests - s.excluded}`, t('passaram')],
    [t('Falhas'), String(s.failed + s.error), s.error ? t('{n} com erro', { n: s.error }) : ''],
    [t('Asserções'), `${summary.assertions.passed}/${summary.assertions.passed + summary.assertions.failed}`, t('passaram')],
    [t('Duração'), ms(summary.durations.totalMs), `p50 ${ms(summary.durations.p50Ms)} · p95 ${ms(summary.durations.p95Ms)}`],
    ...(s.excluded ? [[t('Excluídos'), String(s.excluded), t('pelo filtro')]] : [])
  ]
  const envRows = envs
    .map(
      (e) =>
        `<tr><th>${h(envName(e.environmentId))}</th><td class="n">${e.scenarios.passed}</td><td class="n">${e.scenarios.failed + e.scenarios.error}</td><td class="n">${e.flows.success}</td><td class="n">${e.flows.failed + e.flows.skipped}</td><td class="n">${e.excluded}</td><td class="n">${e.assertions.passed}/${e.assertions.passed + e.assertions.failed}</td><td class="n">${h(ms(e.durationMs))}</td><td class="n">${h(ms(e.p50Ms))}</td><td class="n">${h(ms(e.p95Ms))}</td></tr>`
    )
    .join('')
  const comparison = meta.comparison
  const regressed = new Set(comparison?.regressions.map((e) => e.key))
  const flaky = new Set(comparison?.flaky.map((e) => e.key))
  const matrixHead = envs.map((e) => `<th>${h(envName(e.environmentId))}</th>`).join('')
  // Falhas primeiro na matriz também: quem abre o arquivo vê o que quebrou sem rolar.
  const bad = (r: ReportSummary['tests'][number]) => Object.values(r.results).some((c) => c.outcome !== 'passed' && c.outcome !== 'excluded')
  const ordered = [...summary.tests].sort((a, b) => Number(bad(b)) - Number(bad(a)))
  const matrixRows = ordered
    .map((r) => {
      const cells = envs
        .map((e) => {
          const c = r.results[e.environmentId]
          // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
          if (!c) return '<td class="o-excluded">·</td>'
          const status = c.status !== undefined ? ` ${c.status}` : ''
          const key = `${r.key}${e.environmentId ? `@${e.environmentId}` : ''}`
          const tags = `${regressed.has(key) ? `<span class="tag t-reg">${h(t('regrediu'))}</span>` : ''}${flaky.has(key) ? `<span class="tag t-warn">${h(t('instável'))}</span>` : ''}`
          // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
          return `<td class="o-${c.outcome}" title="${h(outcomeText(c.outcome))}">${MARK[c.outcome]}${h(status)} <span class="meta">${c.outcome === 'excluded' ? '' : h(ms(c.durationMs))}</span>${tags}</td>`
        })
        .join('')
      // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
      return `<tr><td>${h(r.kind === 'flow' ? t('fluxo') : t('cenário'))}</td><td><code>${h(r.label)}</code></td>${cells}</tr>`
    })
    .join('')
  const failures = summary.failureGroups
    .map((g) => `<h3><span class="reason">${h(g.reason)}</span> · ${h(t('{n} falha', { n: g.failures.length, plural: '{n} falhas' }))}</h3>${g.failures.map((f) => failureBlock(f, options.expand === true)).join('\n')}`)
    .join('\n')
  const slowest = summary.slowest
    .map((x) => `<tr><td><code>${h(x.label)}</code></td><td>${h(envName(x.environmentId))}</td><td class="n">${h(ms(x.durationMs))}</td></tr>`)
    .join('')
  const config = summary.configErrors.length ? `<h2>${h(t('Erros de configuração'))}</h2><ul>${summary.configErrors.map((e) => `<li>${h(e)}</li>`).join('')}</ul>` : ''
  // i18n-ignore-next-line: marcação HTML; o texto entra pelo t().
  return `<!doctype html>
<html lang="${locale() === 'en' ? 'en' : 'pt-BR'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta name="generator" content="${h(meta.version ? `VVPost ${meta.version}` : 'VVPost')}">
<title>${h(title)}</title>
<style>${STYLE}</style>
</head>
<body><main>
<h1>${h(title)}</h1>
<p><span class="verdict v-${summary.outcome}">${h(verdictText(summary.outcome))}</span><span class="meta">${metaLine(input, meta)}</span></p>
<div class="cards">${cards.map(([k, v, x]) => `<div class="card"><small>${h(k!)}</small><b>${h(v!)}</b><small>${h(x!)}</small></div>`).join('')}</div>
<h2>${h(t('Por ambiente'))}</h2>
<div class="scroll"><table><thead><tr><th>${h(t('Ambiente'))}</th><th>${h(t('Cenários ok'))}</th><th>${h(t('Cenários com falha'))}</th><th>${h(t('Fluxos ok'))}</th><th>${h(t('Fluxos com falha'))}</th><th>${h(t('Excluídos'))}</th><th>${h(t('Asserções'))}</th><th>${h(t('Duração'))}</th><th>p50</th><th>p95</th></tr></thead><tbody>${envRows}</tbody></table></div>
${config}
${comparison ? comparisonSection(comparison) : ''}
${summary.failureGroups.length ? `<h2>${h(t('Falhas'))}</h2>\n${failures}` : `<h2>${h(t('Falhas'))}</h2><p class="o-passed">${h(t('Nenhuma falha.'))}</p>`}
<h2>${h(t('Testes × ambientes'))}</h2>
<div class="scroll"><table><thead><tr><th>${h(t('Tipo'))}</th><th>${h(t('Teste'))}</th>${matrixHead}</tr></thead><tbody>${matrixRows}</tbody></table></div>
${slowest ? `<h2>${h(t('Mais lentos'))}</h2><div class="scroll"><table><thead><tr><th>${h(t('Teste'))}</th><th>${h(t('Ambiente'))}</th><th>${h(t('Duração'))}</th></tr></thead><tbody>${slowest}</tbody></table></div>` : ''}
</main></body>
</html>
`
}
