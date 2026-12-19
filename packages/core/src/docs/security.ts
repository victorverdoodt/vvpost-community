// Apenas a projeção pública do relatório. Nunca incorporar texto livre, comandos ou evidência bruta.
interface Finding {
  id: string
  severity: string
  rule: string
  category: string
  review: string
  reviewedAt?: string
  reason?: string
  job?: { job: number; status: string; at: string }
  file: string
  line: number
  tags: string[]
  source: string
}
interface SecurityReport {
  policy: { preset: string; threshold?: string }
  gate: { status: string; blocked: number }
  findings: Finding[]
  evidence: { source: string; at: string; checks?: { name: string; passed: boolean }[] }[]
  history: {
    at: string
    event: string
    value?: string
    total?: number
    added?: number
    removed?: number
    id?: string
    reason?: string
  }[]
}

const clean = (x: unknown) =>
  String(x ?? '')
    .replace(/[^\p{L}\p{N} .:/_-]/gu, ' ')
    .slice(0, 180)
const table = (headers: string[], rows: unknown[][]) =>
  [
    '| ' + headers.join(' | ') + ' |',
    '| ' + headers.map(() => '---').join(' | ') + ' |',
    ...rows.map((row) => '| ' + row.map(clean).join(' | ') + ' |'),
  ].join('\n')

export function securityMarkdown(input: unknown, arg: string): string {
  const r = input as SecurityReport
  if (
    !r?.gate ||
    !r.policy ||
    !Array.isArray(r.findings) ||
    !Array.isArray(r.history) ||
    !Array.isArray(r.evidence) ||
    r.findings.length > 500
  )
    throw Error('Relatório indisponível. Importe uma análise no VVPost Security ou forneça docs/security.json com snapshot.')
  if (!r.evidence.length) throw Error('Nenhum relatório de segurança registrado neste projeto.')
  const rows = r.findings
  const decision =
    'Política **' + clean(r.policy.preset) + '** · ' + clean(r.gate.status) + ' · bloqueios ' + clean(r.gate.blocked)
  if (!arg || arg === 'summary') {
    return [
      decision,
      '',
      table(
        ['Fonte', 'Leitura UTC', 'Achados'],
        r.evidence.map((e) => [e.source, e.at, rows.filter((x) => x.source === e.source).length]),
      ),
    ].join('\n')
  }
  if (arg === 'policy') return decision + ' · limiar ' + clean(r.policy.threshold || '—')
  if (arg === 'history')
    return table(
      ['UTC', 'Evento', 'ID', 'Decisão', 'Motivo', 'Total', 'Ausentes'],
      r.history.slice(0, 50).map((h) => [h.at, h.event, h.id, h.value, h.reason, h.total, h.removed]),
    )
  if (arg === 'changes') {
    const checks = r.history.filter((h) => h.total !== undefined)
    return checks.length
      ? table(
          ['UTC', 'Fonte', 'Total', 'Novos', 'Ausentes'],
          checks.map((h) => [h.at, h.event, h.total, h.added, h.removed]),
        )
      : 'Sem leituras anteriores.'
  }
  if (arg === 'controls') {
    const checks = r.evidence.flatMap((e) =>
      (e.checks || []).map((c) => [e.at, c.name, c.passed === true ? 'passou' : 'falhou']),
    )
    return checks.length ? table(['UTC', 'Controle local', 'Resultado'], checks) : 'Sem controles locais executados.'
  }
  if (arg === 'references') {
    const refs = rows.flatMap((x) => x.tags.map((tag) => [tag, x.id, x.rule, x.review]))
    return refs.length
      ? table(['Referência declarada', 'ID', 'Regra', 'Revisão'], refs)
      : 'Sem referências declaradas pelas fontes.'
  }
  const id = /^(?:finding|evidence) ([a-f0-9]{24})$/.exec(arg)?.[1]
  if (arg !== 'findings' && !id)
    throw Error(
      'Use security summary, policy, controls, references, history, changes, findings, finding <id> ou evidence <id>.',
    )
  const items = id ? rows.filter((x) => x.id === id) : rows
  if (id && !items.length) throw Error('Achado de segurança ausente ou substituído: ' + id)
  if (arg.startsWith('evidence ') && items.length) {
    const item = items[0]!
    const evidence = r.evidence.find((e) => e.source === item.source)
    return table(
      ['ID', 'Fonte', 'Leitura UTC', 'Revisão', 'Motivo', 'Revisado em', 'Execução', 'Estado observado', 'Consulta UTC'],
      [
        [
          item.id,
          item.source,
          evidence?.at,
          item.review,
          item.reason,
          item.reviewedAt,
          item.job?.job,
          item.job?.status,
          item.job?.at,
        ],
      ],
    )
  }
  return items.length
    ? table(
        ['ID', 'Fonte', 'Regra', 'Gravidade', 'Área', 'Local', 'Revisão'],
        items.map((x) => [
          x.id,
          x.source,
          x.rule,
          x.severity,
          x.category,
          clean(x.file) + (x.line ? ':' + clean(x.line) : ''),
          x.review,
        ]),
      )
    : 'Nenhum achado nas fontes registradas.'
}
