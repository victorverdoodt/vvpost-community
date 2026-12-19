import { freshSecurity } from '../plugins/security-status'
// Apenas a projeção pública do relatório. Nunca incorporar texto livre, comandos ou evidência bruta.
interface Finding {
  id: string
  severity: string
  rule: string
  category: string
  review: string
  reviewedAt?: string
  reason?: string
  mapped?: string[]
  triage?: {
    agent: string
    profile: string
    thread: number
    recommendation?: { decision: string; confidence: string; duplicate?: string }
  }
  job?: {
    job: number
    status: string
    at: string
    agent?: string
    commit?: string
    tests?: { name: string; passed: boolean; skipped: boolean }[]
    proof?: { status: string; at: string }
  }
  file: string
  line: number
  tags: string[]
  source: string
}
interface SecurityReport {
  trend?: {
    at: string
    event: string
    active: number
    high: number
    tested: number
    total: number
    exceptions: number
    status: string
  }[]
  archive?: Finding[]
  coverage?: { tested: number; total: number; reviewed: number; findings: number }
  compliance?: { passed: number; failed: number; pending: number }
  requirements?: { label: string; source: string; status: string; at?: string }[]
  exceptions?: { id: string; owner: string; reason: string; until: string; active: boolean }[]
  policy: { preset: string; threshold?: string }
  gate: { status: string; blocked: number }
  findings: Finding[]
  evidence: { db?: number; source: string; at: string; checks?: { name: string; passed: boolean }[] }[]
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
  const r = freshSecurity((input ?? {}) as SecurityReport)
  if (
    !r?.gate ||
    !r.policy ||
    !Array.isArray(r.findings) ||
    !Array.isArray(r.history) ||
    !Array.isArray(r.evidence) ||
    r.findings.length > 500
  )
    throw Error('Relatório indisponível. Importe uma análise no VVPost Security ou forneça docs/security.json com snapshot.')
  if (!r.evidence.length && !['requirements', 'coverage', 'compliance', 'history', 'trend'].includes(arg))
    throw Error('Nenhum relatório de segurança registrado neste projeto.')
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
  if (arg === 'coverage' && r.coverage) {
    const c = r.coverage
    return table(
      ['Controles medidos', 'Controles previstos', 'Achados revisados', 'Achados'],
      [[c.tested, c.total, c.reviewed, c.findings]],
    )
  }
  if (arg === 'compliance' && r.compliance) {
    const c = r.compliance
    return table(['Atendidos', 'Com falha', 'Pendentes'], [[c.passed, c.failed, c.pending]])
  }
  if (arg === 'requirements' && r.requirements)
    return table(
      ['Requisito', 'Fonte', 'Resultado', 'Data UTC'],
      r.requirements.map((x) => [x.label, x.source, x.status, x.at]),
    )
  if (arg === 'exceptions')
    return table(
      ['ID', 'Responsável', 'Motivo', 'Até UTC', 'Ativa'],
      (r.exceptions ?? []).map((x) => [x.id, x.owner, x.reason, x.until, x.active ? 'sim' : 'não']),
    )
  if (arg === 'triage')
    return table(
      ['ID', 'Agente', 'Perfil', 'Conversa', 'Parecer', 'Confiança', 'Duplicado de'],
      rows
        .filter((x) => x.triage)
        .map(({ id, triage: t }) => [
          id,
          t?.agent,
          t?.profile,
          t?.thread,
          t?.recommendation?.decision,
          t?.recommendation?.confidence,
          t?.recommendation?.duplicate,
        ]),
    )
  const trace = (items: Finding[]) =>
    table(
      ['ID', 'Execução', 'Agente', 'Estado', 'Commit', 'Testes', 'Revalidação', 'Data UTC'],
      items
        .filter((x) => x.job)
        .map(({ id, job: j }) => [
          id,
          j?.job,
          j?.agent,
          j?.status,
          j?.commit,
          j?.tests?.map((t) => t.name + ' ' + (t.skipped ? 'skipped' : t.passed ? 'passed' : 'failed')).join(' / '),
          j?.proof?.status,
          j?.proof?.at,
        ]),
    )
  if (arg === 'trace') return trace([...rows, ...(r.archive ?? [])])
  if (arg === 'trend')
    return table(
      ['Data UTC', 'Evento', 'Ativos', 'Altos, críticos ou sem nível', 'Controles', 'Exceções', 'Política'],
      (r.trend || [])
        .slice(0, 180)
        .map((e) => [e.at, e.event, e.active, e.high, e.tested + '/' + e.total, e.exceptions, e.status]),
    )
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
    const refs = rows.flatMap((x) => [
      ...x.tags.map((tag) => [tag, 'declarada', x.id, x.rule, x.review]),
      ...(x.mapped ?? []).map((tag) => [tag, 'OWASP 2021 via CWE', x.id, x.rule, x.review]),
    ])
    return refs.length
      ? table(['Referência', 'Origem', 'ID', 'Regra', 'Revisão'], refs)
      : 'Sem referências declaradas pelas fontes.'
  }
  const id = /^(?:finding|evidence) ([a-f0-9]{24})$/.exec(arg)?.[1]
  if (arg !== 'findings' && !id)
    throw Error(
      'Use security summary, trend, coverage, compliance, requirements, exceptions, trace, triage, policy, controls, references, history, changes, findings, finding <id> ou evidence <id>.',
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
